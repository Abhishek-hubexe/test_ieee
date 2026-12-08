import crypto from "node:crypto";
import { qrTokenPngBuffer } from "../lib/qr-png.js";

/**
 * ============================================================================
 * VULCAN '26 — ZERO-TRUST VERCEL SERVERLESS API ROUTER (Node.js + Supabase)
 * ============================================================================
 */

const PASS_TTL_SECONDS = 10 * 24 * 60 * 60;
const SESSION_TTL_SECONDS = 3600;
const MAX_JSON_BODY_BYTES = 16 * 1024;
const MAX_CONFIG_BODY_BYTES = 1024 * 1024;
const MAX_STORED_ENROLLMENTS = 5000;
const RATE_BUCKET_MAX_KEYS = 2000;

const EVENT_ALLOWLIST = {
  hackathon: "Hackathon",
  robotics: "Robotics",
  "artificial-intelligence": "Artificial Intelligence",
  "web-development": "Web Development",
  "coding-competition": "Coding Competition",
  "circuit-design": "Circuit Design",
  "technical-quiz": "Technical Quiz",
  "project-exhibition": "Project Exhibition",
};

const EVENT_DEFAULT_TEAM_BOUNDS = {
  hackathon: [2, 4],
  robotics: [2, 4],
  "artificial-intelligence": [1, 3],
  "web-development": [1, 2],
  "coding-competition": [1, 2],
  "circuit-design": [1, 2],
  "technical-quiz": [2, 2],
  "project-exhibition": [1, 4],
};

const YEAR_ALLOWLIST = ["1st Year", "2nd Year", "3rd Year", "4th Year", "Postgraduate"];
const STATUS_ALLOWLIST = ["Enrolled", "Approved", "Checked In"];
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const DEFAULT_LINKS = {
  contactEmail: "contact@vulcan26.org",
  instagram: "",
  linkedin: "",
  youtube: "",
  facebook: "",
  collegeWebsite: "",
  registrationUrl: "",
  googleMaps: "",
  github: "",
  x: "",
};

const RATE_BUCKETS = new Map();
const CB_STATE = { failures: 0, openUntil: 0 };
const CB_FAILURE_THRESHOLD = 5;
const CB_COOLDOWN_MS = 30_000;

function getSupabaseConfig() {
  const url = (process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const key = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    ""
  ).trim();
  return { url, key, enabled: Boolean(url && key) };
}

function getSecrets() {
  return {
    adminPasscode: (process.env.ADMIN_PASSCODE || "").trim(),
    signingSecret: (process.env.PASS_SIGNING_SECRET || "").trim(),
  };
}

function logEvent(level, event, meta = {}) {
  try {
    const clean = {};
    for (const [k, v] of Object.entries(meta)) {
      if (/(pass|secret|token|cookie|auth|api_?key|gemini|service_role)/i.test(k)) {
        clean[k] = "[REDACTED]";
      } else {
        clean[k] = v;
      }
    }
    const line = JSON.stringify({ ts: new Date().toISOString(), level, event, ...clean });
    if (level === "error" || level === "warn") console.error(line);
    else console.log(line);
  } catch {
    // Non-fatal logging guard
  }
}

function constantTimeEqual(a, b) {
  const ha = crypto.createHash("sha256").update(String(a || "")).digest();
  const hb = crypto.createHash("sha256").update(String(b || "")).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function clientIp(request) {
  const fwd = request.headers.get("x-forwarded-for") || request.headers.get("x-real-ip") || "unknown";
  return fwd.split(",")[0].trim() || "unknown";
}

function rateLimited(bucketKey, limit, windowSec) {
  const now = Date.now();
  const cutoff = now - windowSec * 1000;

  if (RATE_BUCKETS.size > RATE_BUCKET_MAX_KEYS) {
    for (const [k, stamps] of RATE_BUCKETS.entries()) {
      if (!stamps.length || stamps[stamps.length - 1] < cutoff) RATE_BUCKETS.delete(k);
    }
    if (RATE_BUCKETS.size > RATE_BUCKET_MAX_KEYS) RATE_BUCKETS.clear();
  }

  const prev = RATE_BUCKETS.get(bucketKey) || [];
  const active = prev.filter((t) => t >= cutoff);
  if (active.length >= limit) {
    RATE_BUCKETS.set(bucketKey, active);
    return true;
  }
  active.push(now);
  RATE_BUCKETS.set(bucketKey, active);
  return false;
}

function buildAllowedOrigins(request) {
  const set = new Set(["http://localhost:8080", "http://127.0.0.1:8080"]);
  const host = (request.headers.get("x-forwarded-host") || request.headers.get("host") || "").trim().toLowerCase();
  if (host) {
    const proto = (request.headers.get("x-forwarded-proto") || "https").split(",")[0].trim();
    set.add(`${proto}://${host}`);
  }
  if (process.env.VERCEL_URL) set.add(`https://${process.env.VERCEL_URL}`);
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    set.add(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
  }
  const extra = (process.env.PUBLIC_ORIGIN || process.env.ALLOWED_ORIGINS || "").split(",");
  for (const raw of extra) {
    const s = raw.trim().replace(/\/+$/, "");
    if (s) set.add(s);
  }
  return set;
}

function validOrigin(request) {
  const origin = (request.headers.get("origin") || "").trim();
  if (!origin) return true;
  return buildAllowedOrigins(request).has(origin);
}

function baseHeaders(request, isCorsOrigin = true) {
  const h = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    "X-Permitted-Cross-Domain-Policies": "none",
  });
  const origin = (request.headers.get("origin") || "").trim();
  if (isCorsOrigin && origin && buildAllowedOrigins(request).has(origin)) {
    h.set("Access-Control-Allow-Origin", origin);
    h.set("Access-Control-Allow-Credentials", "true");
    h.set("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
    h.set("Access-Control-Allow-Headers", "Content-Type, X-CSRF-Token");
    h.set("Vary", "Origin");
  }
  return h;
}

function jsonResponse(request, status, payload, extraHeaders = {}) {
  const h = baseHeaders(request);
  for (const [k, v] of Object.entries(extraHeaders)) h.set(k, v);
  return new Response(JSON.stringify(payload), { status, headers: h });
}

function sanitizeText(val, maxLen = 120) {
  if (typeof val !== "string") return null;
  const cleaned = val.replace(/[\x00-\x1F\x7F]/g, "").trim();
  if (!cleaned || cleaned.length > maxLen) return null;
  return cleaned;
}

function sanitizeConfigNode(node, depth = 0) {
  if (depth > 6) return null;
  if (Array.isArray(node)) {
    return node.slice(0, 60).map((item) => sanitizeConfigNode(item, depth + 1));
  }
  if (node && typeof node === "object") {
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      if (FORBIDDEN_KEYS.has(k) || k.length > 64) continue;
      out[k] = sanitizeConfigNode(v, depth + 1);
    }
    return out;
  }
  if (typeof node === "string") {
    const cleaned = node.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "");
    if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(cleaned)) {
      return cleaned.slice(0, 220000);
    }
    return cleaned.slice(0, 1800);
  }
  if (typeof node === "number" || typeof node === "boolean" || node === null) {
    return node;
  }
  return null;
}

function validHttpUrl(val) {
  if (!val) return true;
  if (val.length > 600) return false;
  try {
    const u = new URL(val);
    return (u.protocol === "http:" || u.protocol === "https:") && Boolean(u.hostname);
  } catch {
    return false;
  }
}

async function deliverContactEmail(toEmail, enquiry) {
  const subject = `[VULCAN '26 Enquiry] ${enquiry.subject} — ${enquiry.fullName}`;
  const textBody = [
    "New Contact Enquiry Received",
    "----------------------------",
    `Name: ${enquiry.fullName}`,
    `Email: ${enquiry.email}`,
    `Phone: ${enquiry.phone}`,
    `College / Organisation: ${enquiry.organisation}`,
    `Subject: ${enquiry.subject}`,
    `Submitted At: ${enquiry.createdAt}`,
    "",
    "Message:",
    enquiry.message,
  ].join("\n");

  const resendKey = (process.env.RESEND_API_KEY || "").trim();
  if (resendKey) {
    const fromAddr = (process.env.CONTACT_FROM_EMAIL || "VULCAN Symposium <onboarding@resend.dev>").trim();
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${resendKey}` },
      body: JSON.stringify({ from: fromAddr, to: [toEmail], reply_to: enquiry.email, subject, text: textBody }),
    });
    if (r.ok) return { delivered: true, provider: "resend" };
    return { delivered: false, provider: "resend", error: `Email service rejected request (HTTP ${r.status}).` };
  }

  const brevoKey = (process.env.BREVO_API_KEY || "").trim();
  if (brevoKey) {
    const fromAddr = await brevoSenderEmail(brevoKey, toEmail);
    const r = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "Content-Type": "application/json", "api-key": brevoKey },
      body: JSON.stringify({
        sender: { name: "VULCAN Event Desk", email: fromAddr },
        to: [{ email: toEmail }],
        replyTo: { email: enquiry.email, name: enquiry.fullName },
        subject,
        textContent: textBody,
      }),
    });
    if (r.ok) return { delivered: true, provider: "brevo" };
    return { delivered: false, provider: "brevo", error: await brevoErrorReason(r) };
  }

  const sendgridKey = (process.env.SENDGRID_API_KEY || "").trim();
  if (sendgridKey) {
    const fromAddr = (process.env.CONTACT_FROM_EMAIL || toEmail).trim();
    const r = await fetch("https://api.sendgrid.com/v3/mail/send", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${sendgridKey}` },
      body: JSON.stringify({
        personalizations: [{ to: [{ email: toEmail }] }],
        from: { email: fromAddr, name: "VULCAN Event Desk" },
        reply_to: { email: enquiry.email, name: enquiry.fullName },
        subject,
        content: [{ type: "text/plain", value: textBody }],
      }),
    });
    if (r.ok) return { delivered: true, provider: "sendgrid" };
    return { delivered: false, provider: "sendgrid", error: `Email service rejected request (HTTP ${r.status}).` };
  }

  const webhookUrl = (process.env.CONTACT_WEBHOOK_URL || "").trim();
  if (webhookUrl) {
    const r = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ to: toEmail, subject, enquiry }),
    });
    if (r.ok) return { delivered: true, provider: "webhook" };
    return { delivered: false, provider: "webhook", error: `Notification webhook rejected request (HTTP ${r.status}).` };
  }

  return {
    delivered: false,
    provider: null,
    error: "Email delivery service is not configured. Set RESEND_API_KEY, BREVO_API_KEY, SENDGRID_API_KEY, or CONTACT_WEBHOOK_URL in Vercel Environment Variables.",
  };
}

async function parseStrictJson(request, allowedKeys, maxBytes = MAX_JSON_BODY_BYTES) {
  const lenHdr = Number(request.headers.get("content-length") || "0");
  if (lenHdr > maxBytes) {
    return { error: `Payload exceeds ${maxBytes} byte limit`, status: 413 };
  }
  const ctype = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (ctype !== "application/json") {
    return { error: "Content-Type must be application/json", status: 415 };
  }
  const raw = await request.text();
  if (!raw || Buffer.byteLength(raw, "utf8") === 0) {
    return { error: "Request body is required", status: 400 };
  }
  if (Buffer.byteLength(raw, "utf8") > maxBytes) {
    return { error: `Payload exceeds ${maxBytes} byte limit`, status: 413 };
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { error: "Malformed JSON body", status: 400 };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { error: "JSON body must be an object", status: 400 };
  }
  for (const k of Object.keys(parsed)) {
    if (FORBIDDEN_KEYS.has(k) || !allowedKeys.includes(k)) {
      return { error: `Unsupported or unknown field: ${k}`, status: 400 };
    }
  }
  return { body: parsed };
}

function circuitOpen() {
  return CB_STATE.openUntil > Date.now();
}

async function supabaseRequest(method, path, payload = null, prefer = null) {
  const sb = getSupabaseConfig();
  if (!sb.enabled || circuitOpen()) return null;

  const headers = {
    apikey: sb.key,
    Accept: "application/json",
  };
  if (!sb.key.startsWith("sb_secret_")) {
    headers.Authorization = `Bearer ${sb.key}`;
  }
  if (payload !== null) headers["Content-Type"] = "application/json";
  if (prefer) headers.Prefer = prefer;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${sb.url}${path}`, {
      method,
      headers,
      body: payload !== null ? JSON.stringify(payload) : undefined,
      signal: controller.signal,
    });
    if (res.ok) {
      CB_STATE.failures = 0;
      CB_STATE.openUntil = 0;
      const text = await res.text();
      return text.trim() ? JSON.parse(text) : {};
    }
    if (res.status >= 500) {
      CB_STATE.failures += 1;
      if (CB_STATE.failures >= CB_FAILURE_THRESHOLD) {
        CB_STATE.openUntil = Date.now() + CB_COOLDOWN_MS;
      }
    }
    logEvent("warn", "supabase_http_error", { method, path, status: res.status });
    return null;
  } catch (err) {
    CB_STATE.failures += 1;
    if (CB_STATE.failures >= CB_FAILURE_THRESHOLD) {
      CB_STATE.openUntil = Date.now() + CB_COOLDOWN_MS;
    }
    logEvent("error", "supabase_fetch_failed", { method, path, error: err?.name || "Error" });
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function rowToEnrollment(row) {
  const out = {
    enrollmentId: row.enrollment_id,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    college: row.college || "Host Campus",
    department: row.department,
    year: row.year,
    eventId: row.event_id,
    eventTitle: row.event_title,
    teamName: row.team_name,
    teamMembers: String(row.team_members || "1"),
    otherMembers: Array.isArray(row.other_members) ? row.other_members : [],
    status: row.status || "Enrolled",
    submittedAt: row.submitted_at,
    expiresAt: row.expires_at,
    qrToken: row.qr_token,
  };
  if (row.checked_in_at) out.checkedInAt = row.checked_in_at;
  return out;
}

function enrollmentToRow(r) {
  return {
    enrollment_id: r.enrollmentId,
    full_name: r.fullName,
    email: r.email,
    phone: r.phone,
    college: r.college || "Host Campus",
    department: r.department,
    year: r.year,
    event_id: r.eventId,
    event_title: r.eventTitle,
    team_name: r.teamName,
    team_members: String(r.teamMembers),
    other_members: Array.isArray(r.otherMembers) ? r.otherMembers : [],
    status: r.status || "Enrolled",
    submitted_at: r.submittedAt,
    expires_at: r.expiresAt,
    qr_token: r.qrToken,
    checked_in_at: r.checkedInAt || null,
  };
}

function computePassHmac(enrollmentId, expUnix, secret) {
  return crypto
    .createHmac("sha256", secret)
    .update(`${enrollmentId}|${expUnix}`)
    .digest("hex")
    .slice(0, 24);
}

function buildQrToken(enrollmentId, expUnix, secret) {
  const sig = computePassHmac(enrollmentId, expUnix, secret);
  return `VULCAN26|${enrollmentId}|${expUnix}|${sig}`;
}

function signSessionToken(csrf, expUnix, secret) {
  const payload = Buffer.from(JSON.stringify({
    sid: crypto.randomBytes(16).toString("hex"),
    csrf,
    exp: expUnix,
  })).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(`ADMIN_SESS|${payload}`).digest("base64url");
  return `${payload}.${sig}`;
}

function validSignedQrToken(tokenStr, secret) {
  const parts = String(tokenStr || "").trim().split("|");
  if (parts.length !== 4 || parts[0] !== "VULCAN26" || !/^VL26-\d{4,6}$/.test(parts[1])) return false;
  const expUnix = Number.parseInt(parts[2], 10);
  if (!Number.isFinite(expUnix) || expUnix < Math.floor(Date.now() / 1000)) return false;
  const expectedSig = computePassHmac(parts[1], expUnix, secret);
  return constantTimeEqual(parts[3], expectedSig);
}

function escapeHtmlEmail(v) {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const BREVO_SENDER_CACHE = { keyHash: "", email: "", expiresAt: 0 };

async function brevoSenderEmail(brevoKey, fallbackEmail) {
  const explicit = (process.env.CONTACT_FROM_EMAIL || "").trim();
  if (explicit) return explicit;
  const keyHash = crypto.createHash("sha256").update(brevoKey).digest("hex");
  const now = Date.now();
  if (BREVO_SENDER_CACHE.keyHash === keyHash && BREVO_SENDER_CACHE.expiresAt > now && BREVO_SENDER_CACHE.email) {
    return BREVO_SENDER_CACHE.email;
  }
  try {
    const r = await fetch("https://api.brevo.com/v3/senders", {
      method: "GET",
      headers: { Accept: "application/json", "api-key": brevoKey },
    });
    if (r.ok) {
      const data = await r.json().catch(() => ({}));
      const senders = Array.isArray(data?.senders) ? data.senders : [];
      const active =
        senders.find((s) => s && s.active && String(s.email || "").trim()) ||
        senders.find((s) => s && String(s.email || "").trim());
      if (active?.email) {
        const resolved = String(active.email).trim();
        BREVO_SENDER_CACHE.keyHash = keyHash;
        BREVO_SENDER_CACHE.email = resolved;
        BREVO_SENDER_CACHE.expiresAt = now + 600_000;
        return resolved;
      }
    }
  } catch {}
  return fallbackEmail;
}

async function brevoErrorReason(res) {
  try {
    const data = await res.json();
    if (data && typeof data.message === "string" && data.message.trim()) {
      return `Brevo HTTP ${res.status}: ${data.message.trim()}`;
    }
  } catch {}
  return `Brevo service returned HTTP ${res.status}.`;
}

function buildPassQrText(record) {
  const code = String(record.enrollmentId || "");
  const expStr = new Date(record.expiresAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  return [
    "VULCAN26 PASS",
    `ID: ${code}`,
    `NAME: ${String(record.fullName || "").slice(0, 34)}`,
    `EVENT: ${String(record.eventTitle || "").slice(0, 28)}`,
    `TEAM: ${String(record.teamName || "").slice(0, 24)} (${record.teamMembers || "1"})`,
    `VALID: ${expStr}`,
    `VERIFY: ${record.qrToken || ""}`,
  ].join("\n");
}

async function deliverPassEmail(record, cfg = {}) {
  const toEmail = String(record.email || "").trim();
  if (!toEmail) return { sent: false, provider: "", reason: "Missing participant email" };

  const eventName = String(cfg?.site?.eventName || "VULCAN '26").trim() || "VULCAN '26";
  const venue = String(cfg?.site?.location || "Main Auditorium").trim() || "Main Auditorium";
  const dates = String(cfg?.site?.datesLabel || "DEC 11–12, 2026").trim() || "DEC 11–12, 2026";
  const code = String(record.enrollmentId || "");
  const qrToken = String(record.qrToken || "");
  const issuedStr = new Date(record.submittedAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  const expiresStr = new Date(record.expiresAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  const others = Array.isArray(record.otherMembers) ? record.otherMembers : [];

  const qrPassPayload = buildPassQrText(record);
  const qrPngBuf = qrTokenPngBuffer(qrPassPayload, 360);
  const qrB64 = qrPngBuf.toString("base64");
  const filename = `VULCAN26-PASS-${code}.png`;
  const subject = `[CLASSIFIED] ${eventName} Pass ${code} — ${record.eventTitle}`;

  const membersTxt = others.map((m, i) => `  M${i + 2}: ${m.fullName} | ${m.department} (${m.year}) | ${m.phone}`).join("\n");
  const bodyText = [
    `CLASSIFIED // ${eventName} ARENA ENTRY PASS`,
    "------------------------------------------------------------",
    `PASS ID   : ${code}`,
    `NAME      : ${record.fullName}`,
    `EVENT     : ${record.eventTitle}`,
    `TEAM      : ${record.teamName} (${record.teamMembers} Member(s))`,
    `DEPT/YEAR : ${record.department} · ${record.year}`,
    `VENUE     : ${venue} (${dates})`,
    `VALIDITY  : ${issuedStr} -> ${expiresStr} (10 DAYS)`,
    membersTxt ? `MEMBERS:\n${membersTxt}` : null,
    "",
    "Present the attached QR Pass at the venue gate.",
  ].filter(Boolean).join("\n");

  const membersHtml = others.length
    ? `<table width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px;border:1px solid #080808;background:#ffffff;">${others
        .map((m, i) => `<tr><td style="padding:5px 8px;border-bottom:1px solid #ddd;font-family:monospace;font-size:11px;color:#555;">M${i + 2}</td><td style="padding:5px 8px;border-bottom:1px solid #ddd;font-size:12px;">${escapeHtmlEmail(m.fullName)} · ${escapeHtmlEmail(m.department)} (${escapeHtmlEmail(m.year)})</td></tr>`)
        .join("")}</table>`
    : "";

  const htmlBody = `
    <div style="font-family:'Courier New',Courier,monospace;max-width:560px;margin:0 auto;background:#F2F0E9;color:#080808;border:2px solid #080808;">
      <div style="background:#080808;color:#F2F0E9;padding:16px 20px;border-bottom:4px solid #8F1717;">
        <div style="font-size:10px;letter-spacing:3px;color:#8F1717;font-weight:bold;">CLASSIFIED // ${escapeHtmlEmail(eventName)} CLEARANCE</div>
        <div style="margin-top:4px;font-size:24px;font-weight:bold;letter-spacing:2px;">PASS ${escapeHtmlEmail(code)}</div>
      </div>
      <div style="padding:18px 20px;">
        <div style="text-align:center;background:#ffffff;border:2px solid #080808;padding:16px;margin-bottom:16px;">
          <img src="cid:vulcan-qr" alt="10-Day Arena QR Pass" width="280" height="280" style="display:block;margin:0 auto;max-width:100%;height:auto;" />
          <div style="margin-top:10px;font-size:11px;letter-spacing:2px;color:#080808;font-weight:bold;">GATE SCAN QR · VALID 10 DAYS</div>
        </div>
        <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #080808;background:#ffffff;font-size:12px;">
          <tr><td style="padding:7px 10px;border-bottom:1px solid #e5e2d9;color:#555;width:34%;">PARTICIPANT</td><td style="padding:7px 10px;border-bottom:1px solid #e5e2d9;"><strong>${escapeHtmlEmail(record.fullName)}</strong></td></tr>
          <tr><td style="padding:7px 10px;border-bottom:1px solid #e5e2d9;color:#555;">EVENT</td><td style="padding:7px 10px;border-bottom:1px solid #e5e2d9;"><strong>${escapeHtmlEmail(record.eventTitle)}</strong></td></tr>
          <tr><td style="padding:7px 10px;border-bottom:1px solid #e5e2d9;color:#555;">TEAM</td><td style="padding:7px 10px;border-bottom:1px solid #e5e2d9;">${escapeHtmlEmail(record.teamName)} (${escapeHtmlEmail(record.teamMembers)})</td></tr>
          <tr><td style="padding:7px 10px;border-bottom:1px solid #e5e2d9;color:#555;">DEPT / YEAR</td><td style="padding:7px 10px;border-bottom:1px solid #e5e2d9;">${escapeHtmlEmail(record.department)} · ${escapeHtmlEmail(record.year)}</td></tr>
          <tr><td style="padding:7px 10px;border-bottom:1px solid #e5e2d9;color:#555;">VENUE</td><td style="padding:7px 10px;border-bottom:1px solid #e5e2d9;">${escapeHtmlEmail(venue)} · ${escapeHtmlEmail(dates)}</td></tr>
          <tr><td style="padding:7px 10px;color:#555;">EXPIRES</td><td style="padding:7px 10px;color:#8F1717;font-weight:bold;">${escapeHtmlEmail(expiresStr)} (10 DAYS)</td></tr>
        </table>
        ${membersHtml}
      </div>
    </div>`;

  try {
    const resendKey = (process.env.RESEND_API_KEY || "").trim();
    if (resendKey) {
      const fromAddr = (process.env.CONTACT_FROM_EMAIL || `${eventName} <onboarding@resend.dev>`).trim();
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${resendKey}` },
        body: JSON.stringify({
          from: fromAddr,
          to: [toEmail],
          subject,
          text: bodyText,
          html: htmlBody,
          attachments: [{ filename, content: qrB64, content_id: "vulcan-qr" }],
        }),
      });
      if (r.ok) return { sent: true, provider: "resend", reason: "" };
      return { sent: false, provider: "resend", reason: `Email service returned HTTP ${r.status}.` };
    }

    const brevoKey = (process.env.BREVO_API_KEY || "").trim();
    if (brevoKey) {
      const fallbackFrom = (cfg?.contact?.receivingEmail || "contact@vulcan26.org").trim();
      const fromAddr = await brevoSenderEmail(brevoKey, fallbackFrom);
      const pubOrigin = (process.env.PUBLIC_ORIGIN || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "")).trim();
      const qrBlock = pubOrigin.startsWith("https://")
        ? `<img src="${escapeHtmlEmail(`${pubOrigin.replace(/\/+$/, "")}/api/pass-qr?token=${encodeURIComponent(qrToken)}`)}" alt="10-Day Arena QR Pass" width="280" height="280" style="display:block;margin:0 auto;max-width:100%;height:auto;" />`
        : `<img src="cid:${escapeHtmlEmail(filename)}" alt="10-Day Arena QR Pass" width="280" height="280" style="display:block;margin:0 auto;max-width:100%;height:auto;" />`;
      const brevoHtml = htmlBody.replace(
        '<img src="cid:vulcan-qr" alt="10-Day Arena QR Pass" width="280" height="280" style="display:block;margin:0 auto;max-width:100%;height:auto;" />',
        qrBlock
      );
      const r = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "Content-Type": "application/json", "api-key": brevoKey },
        body: JSON.stringify({
          sender: { name: eventName, email: fromAddr },
          to: [{ email: toEmail, name: record.fullName }],
          subject,
          textContent: bodyText,
          htmlContent: brevoHtml,
          attachment: [{ name: filename, content: qrB64 }],
        }),
      });
      if (r.ok) return { sent: true, provider: "brevo", reason: "" };
      return { sent: false, provider: "brevo", reason: await brevoErrorReason(r) };
    }

    const sendgridKey = (process.env.SENDGRID_API_KEY || "").trim();
    if (sendgridKey) {
      const fromAddr = (process.env.CONTACT_FROM_EMAIL || cfg?.contact?.receivingEmail || "contact@vulcan26.org").trim();
      const r = await fetch("https://api.sendgrid.com/v3/mail/send", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sendgridKey}` },
        body: JSON.stringify({
          personalizations: [{ to: [{ email: toEmail, name: record.fullName }] }],
          from: { email: fromAddr, name: eventName },
          subject,
          content: [{ type: "text/plain", value: bodyText }, { type: "text/html", value: htmlBody }],
          attachments: [{ filename, type: "image/png", content: qrB64, disposition: "inline", content_id: "vulcan-qr" }],
        }),
      });
      if (r.ok) return { sent: true, provider: "sendgrid", reason: "" };
      return { sent: false, provider: "sendgrid", reason: `Email service returned HTTP ${r.status}.` };
    }

    const webhookUrl = (process.env.PASS_EMAIL_WEBHOOK_URL || process.env.CONTACT_WEBHOOK_URL || "").trim();
    if (webhookUrl) {
      const r = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "arena_pass", to: toEmail, subject, record, qrPngBase64: qrB64 }),
      });
      if (r.ok) return { sent: true, provider: "webhook", reason: "" };
      return { sent: false, provider: "webhook", reason: `Webhook returned HTTP ${r.status}.` };
    }

    return { sent: false, provider: "", reason: "Set RESEND_API_KEY, BREVO_API_KEY, SENDGRID_API_KEY, or PASS_EMAIL_WEBHOOK_URL in Vercel env to auto-email QR passes." };
  } catch (err) {
    logEvent("error", "pass_email_failed", { error: err?.name || "Error" });
    return { sent: false, provider: "", reason: "Failed to dispatch pass email." };
  }
}

function verifySessionCookie(request, requireCsrf = false) {
  const { signingSecret } = getSecrets();
  if (!signingSecret) return null;

  const cookieHdr = request.headers.get("cookie") || "";
  const match = cookieHdr.match(/(?:^|;\s*)vulcan_admin_session=([^;]+)/);
  if (!match) return null;

  const parts = match[1].trim().split(".");
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;

  const expectedSig = crypto
    .createHmac("sha256", signingSecret)
    .update(`ADMIN_SESS|${payloadB64}`)
    .digest("base64url");
  if (!constantTimeEqual(sigB64, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
    const nowSec = Math.floor(Date.now() / 1000);
    if (!parsed || typeof parsed.csrf !== "string" || typeof parsed.exp !== "number" || parsed.exp <= nowSec) {
      return null;
    }
    if (requireCsrf) {
      const csrfHdr = request.headers.get("x-csrf-token") || "";
      if (!constantTimeEqual(csrfHdr, parsed.csrf)) return null;
    }
    if (rateLimited(`admin_sess:${parsed.sid}`, 120, 60)) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function readSetting(key) {
  const rows = await supabaseRequest("GET", `/rest/v1/site_settings?key=eq.${encodeURIComponent(key)}&select=value`);
  if (Array.isArray(rows) && rows[0] && rows[0].value && typeof rows[0].value === "object") {
    return rows[0].value;
  }
  return null;
}

async function writeSetting(key, value) {
  const res = await supabaseRequest(
    "POST",
    "/rest/v1/site_settings?on_conflict=key",
    { key, value, updated_at: new Date().toISOString() },
    "resolution=merge-duplicates,return=minimal"
  );
  return res !== null;
}

async function getActiveEventsInfo() {
  const cfg = await readSetting("site_config");
  const map = { ...EVENT_ALLOWLIST };
  const bounds = { ...EVENT_DEFAULT_TEAM_BOUNDS };
  const collegeName = (cfg?.site?.collegeName || "").trim() || "Host Campus";

  if (Array.isArray(cfg?.events) && cfg.events.length > 0) {
    const customMap = {};
    for (const ev of cfg.events) {
      if (ev && typeof ev.id === "string" && typeof ev.title === "string") {
        customMap[ev.id] = ev.title;
        if (typeof ev.teamSize === "string") {
          const nums = (ev.teamSize.match(/\d+/g) || [])
            .map((n) => parseInt(n, 10))
            .filter((n) => n >= 1 && n <= 10);
          if (nums.length === 1) bounds[ev.id] = [nums[0], nums[0]];
          else if (nums.length >= 2) bounds[ev.id] = [Math.min(...nums), Math.max(...nums)];
          else if (/solo/i.test(ev.teamSize)) bounds[ev.id] = [1, 1];
        }
      }
    }
    if (Object.keys(customMap).length > 0) {
      return { eventMap: customMap, bounds, collegeName };
    }
  }
  return { eventMap: map, bounds, collegeName };
}

function cookieAttributes(maxAge) {
  return `Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age=${maxAge}`;
}

async function handleRequest(request) {
  try {
    if (request.method === "OPTIONS") {
      if (!validOrigin(request)) {
        return jsonResponse(request, 403, { ok: false, error: "Forbidden origin" });
      }
      return new Response(null, { status: 204, headers: baseHeaders(request) });
    }

    if (!validOrigin(request)) {
      return jsonResponse(request, 403, { ok: false, error: "Forbidden origin" });
    }

    const url = new URL(request.url);
    const routeRaw = url.searchParams.get("__route") || url.pathname.replace(/^\/+/, "");
    const route = `/${routeRaw.replace(/^\/+/, "")}`;
    const ip = clientIp(request);

    if (rateLimited(`global:${ip}`, 180, 60)) {
      return jsonResponse(request, 429, { ok: false, error: "Too many requests" });
    }

    // 1. Health & Readiness
    if (route === "/health" || route === "/healthz") {
      return jsonResponse(request, 200, { ok: true, status: "alive", circuitBreakerOpen: circuitOpen() });
    }

    if (route === "/readyz") {
      const sb = getSupabaseConfig();
      let supabaseStatus = "missing_service_role_key";
      if (sb.enabled) {
        const probe = await supabaseRequest("GET", "/rest/v1/site_settings?select=key&limit=1");
        supabaseStatus = probe ? "connected" : "unreachable";
      }
      return jsonResponse(request, 200, {
        ok: true,
        status: "ready",
        supabase: supabaseStatus,
        circuitBreakerOpen: circuitOpen(),
      });
    }

    // 2. Public Student Enrollment
    if (route === "/api/enroll") {
      if (request.method !== "POST") return jsonResponse(request, 405, { ok: false, error: "Method not allowed" });
      if (rateLimited(`enroll:${ip}`, 12, 60)) {
        return jsonResponse(request, 429, { ok: false, error: "Too many enrollment attempts. Wait a minute." });
      }

      const { signingSecret } = getSecrets();
      if (!signingSecret || !getSupabaseConfig().enabled) {
        return jsonResponse(request, 503, { ok: false, error: "Server configuration incomplete" });
      }

      const parsed = await parseStrictJson(request, [
        "fullName",
        "email",
        "phone",
        "college",
        "department",
        "year",
        "eventId",
        "eventTitle",
        "teamName",
        "teamMembers",
        "otherMembers",
      ]);
      if (parsed.error) return jsonResponse(request, parsed.status, { ok: false, error: parsed.error });
      const body = parsed.body;

      const fullName = sanitizeText(body.fullName, 100);
      const emailRaw = sanitizeText(body.email, 120);
      const email = emailRaw ? emailRaw.toLowerCase() : null;
      const phone = sanitizeText(body.phone, 24);
      const department = sanitizeText(body.department, 100);
      const year = sanitizeText(body.year, 30);
      const eventId = sanitizeText(body.eventId, 40);
      const teamName = sanitizeText(body.teamName, 80);

      const { eventMap, bounds, collegeName } = await getActiveEventsInfo();
      const college = sanitizeText(body.college, 140) || collegeName;
      const [minTeam, maxTeam] = bounds[eventId] || [1, 4];
      let rawTm = sanitizeText(body.teamMembers, 4);
      if ((!rawTm || !rawTm.length) && minTeam === maxTeam) rawTm = String(minTeam);

      const errors = [];
      if (!fullName || fullName.length < 2) errors.push("fullName");
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push("email");
      if (!phone || !/^[+\d\s()-]{7,20}$/.test(phone)) errors.push("phone");
      if (!department || department.length < 2) errors.push("department");
      if (!year || !YEAR_ALLOWLIST.includes(year)) errors.push("year");
      if (!eventId || !eventMap[eventId]) errors.push("eventId");
      if (!teamName || teamName.length < 2) errors.push("teamName");

      const teamCount = Number(rawTm);
      if (!rawTm || !/^\d+$/.test(rawTm) || teamCount < minTeam || teamCount > maxTeam || teamCount < 1 || teamCount > 6) {
        errors.push("teamMembers");
      }

      const otherMembers = [];
      if (errors.length === 0 && teamCount > 1) {
        if (!Array.isArray(body.otherMembers) || body.otherMembers.length !== teamCount - 1) {
          errors.push("otherMembers");
        } else {
          body.otherMembers.forEach((m, idx) => {
            if (!m || typeof m !== "object" || Array.isArray(m)) {
              errors.push(`member${idx + 2}`);
              return;
            }
            const mKeysOk = Object.keys(m).every((k) => ["fullName", "department", "year", "phone"].includes(k));
            const mName = sanitizeText(m.fullName, 100);
            const mDept = sanitizeText(m.department, 100);
            const mYear = sanitizeText(m.year, 30);
            const mPhone = sanitizeText(m.phone, 24);
            if (
              mKeysOk &&
              mName &&
              mName.length >= 2 &&
              mDept &&
              mDept.length >= 2 &&
              mYear &&
              YEAR_ALLOWLIST.includes(mYear) &&
              mPhone &&
              /^[+\d\s()-]{7,20}$/.test(mPhone)
            ) {
              otherMembers.push({ fullName: mName, department: mDept, year: mYear, phone: mPhone });
            } else {
              errors.push(`member${idx + 2}`);
            }
          });
        }
      }

      if (errors.length > 0) {
        return jsonResponse(request, 400, { ok: false, error: `Invalid or incomplete fields: ${errors.join(", ")}` });
      }

      const nowMs = Date.now();
      const expMs = nowMs + PASS_TTL_SECONDS * 1000;
      let record = null;
      let saved = null;
      for (let attempt = 0; attempt < 8; attempt++) {
        const candidateCode =
          attempt < 6
            ? `VL26-${String(crypto.randomInt(1000, 10000))}`
            : `VL26-${String(crypto.randomInt(100000, 1000000))}`;
        const dup = await supabaseRequest(
          "GET",
          `/rest/v1/enrollments?enrollment_id=eq.${encodeURIComponent(candidateCode)}&select=enrollment_id&limit=1`
        );
        if (Array.isArray(dup) && dup.length > 0) continue;

        const qrToken = buildQrToken(candidateCode, Math.floor(expMs / 1000), signingSecret);
        record = {
          enrollmentId: candidateCode,
          fullName,
          email,
          phone,
          college,
          department,
          year,
          eventId,
          eventTitle: eventMap[eventId],
          teamName,
          teamMembers: String(teamCount),
          otherMembers,
          status: "Enrolled",
          submittedAt: new Date(nowMs).toISOString(),
          expiresAt: new Date(expMs).toISOString(),
          qrToken,
        };
        saved = await supabaseRequest(
          "POST",
          "/rest/v1/enrollments",
          enrollmentToRow(record),
          "return=minimal"
        );
        if (saved !== null) break;
      }
      if (saved === null || !record) {
        return jsonResponse(request, 503, { ok: false, error: "Database temporarily unavailable" });
      }

      const code = record.enrollmentId;

      const cfgSnapshot = (await readSetting("site_config")) || {};
      const passEmail = await deliverPassEmail(record, cfgSnapshot);
      const sheetWebhook = (process.env.EXCEL_WEBHOOK_URL || process.env.GOOGLE_SHEETS_WEBHOOK_URL || "").trim();
      if (sheetWebhook) {
        const coText = Array.isArray(record.otherMembers) && record.otherMembers.length
          ? record.otherMembers.map((m, i) => `M${i + 2}: ${m.fullName} (${m.department}, ${m.year}, ${m.phone})`).join("; ")
          : "Solo / Lead Only";
        fetch(sheetWebhook, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "registration_excel_row",
            enrollment: record,
            row: {
              passId: record.enrollmentId,
              status: record.status,
              leadName: record.fullName,
              email: record.email,
              phone: record.phone,
              college: record.college,
              department: record.department,
              year: record.year,
              eventId: record.eventId,
              eventTitle: record.eventTitle,
              teamName: record.teamName,
              teamSize: record.teamMembers,
              coParticipants: coText,
              submittedAt: record.submittedAt,
              validUntil: record.expiresAt,
              qrToken: record.qrToken,
            },
          }),
        }).catch(() => {});
      }
      logEvent("info", "student_enrolled", { enrollment_id: code, event_id: eventId, pass_email_sent: passEmail.sent });
      return jsonResponse(request, 201, { ok: true, enrollment: record, passEmail });
    }

    // 2b. Signed 10-Day QR Code PNG Endpoint
    if (route === "/api/pass-qr") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return jsonResponse(request, 405, { ok: false, error: "Method not allowed" });
      }
      if (rateLimited(`pass_qr:${ip}`, 60, 60)) {
        return jsonResponse(request, 429, { ok: false, error: "Too many QR image requests." });
      }
      const { signingSecret } = getSecrets();
      const tok = url.searchParams.get("token") || "";
      if (!signingSecret || !validSignedQrToken(tok, signingSecret)) {
        return new Response("Invalid or expired pass token", {
          status: 403,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            "X-Frame-Options": "DENY",
          },
        });
      }
      let qrPayload = tok;
      const pm = tok.match(/^VULCAN26\|(VL26-\d{4,6})\|/);
      if (pm) {
        const rows = await supabaseRequest("GET", `/rest/v1/enrollments?enrollment_id=eq.${encodeURIComponent(pm[1])}&select=*&limit=1`);
        if (Array.isArray(rows) && rows[0]) {
          qrPayload = buildPassQrText(rowToEnrollment(rows[0]));
        }
      }
      const pngBuf = qrTokenPngBuffer(qrPayload, 360);
      return new Response(request.method === "HEAD" ? null : pngBuf, {
        status: 200,
        headers: {
          "Content-Type": "image/png",
          "Cache-Control": "private, max-age=3600",
          "X-Content-Type-Options": "nosniff",
          "X-Frame-Options": "DENY",
        },
      });
    }

    // 3. Admin Authentication
    if (route === "/api/admin/login") {
      if (request.method !== "POST") return jsonResponse(request, 405, { ok: false, error: "Method not allowed" });
      if (rateLimited(`admin_login_1m:${ip}`, 5, 60) || rateLimited(`admin_login_15m:${ip}`, 15, 900)) {
        return jsonResponse(request, 429, { ok: false, error: "Too many login attempts. Try again shortly." });
      }
      const { adminPasscode, signingSecret } = getSecrets();
      if (!adminPasscode || !signingSecret) {
        return jsonResponse(request, 503, { ok: false, error: "Admin auth env not configured" });
      }

      const parsed = await parseStrictJson(request, ["passcode"]);
      if (parsed.error) return jsonResponse(request, parsed.status, { ok: false, error: parsed.error });
      const pass = typeof parsed.body.passcode === "string" ? parsed.body.passcode : "";
      if (pass.length > 128 || !constantTimeEqual(pass, adminPasscode)) {
        logEvent("warn", "admin_login_failed", { ip });
        return jsonResponse(request, 401, { ok: false, error: "Invalid organizer passcode." });
      }

      const csrf = crypto.randomBytes(16).toString("hex");
      const expUnix = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
      const cookieTok = signSessionToken(csrf, expUnix, signingSecret);

      logEvent("info", "admin_login_success", { ip });
      return jsonResponse(
        request,
        200,
        { ok: true, csrfToken: csrf },
        { "Set-Cookie": `vulcan_admin_session=${cookieTok}; ${cookieAttributes(SESSION_TTL_SECONDS)}` }
      );
    }

    if (route === "/api/admin/session") {
      if (request.method !== "GET") return jsonResponse(request, 405, { ok: false, error: "Method not allowed" });
      const sess = verifySessionCookie(request, false);
      if (!sess) return jsonResponse(request, 401, { ok: false, error: "Unauthorized" });
      return jsonResponse(request, 200, { ok: true, csrfToken: sess.csrf });
    }

    if (route === "/api/admin/logout") {
      if (request.method !== "POST") return jsonResponse(request, 405, { ok: false, error: "Method not allowed" });
      return jsonResponse(
        request,
        200,
        { ok: true },
        { "Set-Cookie": `vulcan_admin_session=; ${cookieAttributes(0)}` }
      );
    }

    // 4. Admin Enrollments Management
    if (route === "/api/admin/enrollments") {
      if (request.method === "GET") {
        if (!verifySessionCookie(request, false)) return jsonResponse(request, 401, { ok: false, error: "Unauthorized" });
        const page = Math.max(1, Math.min(1000, parseInt(url.searchParams.get("page") || "1", 10) || 1));
        const limitRaw = parseInt(url.searchParams.get("limit") || "200", 10) || 200;
        const limit = Math.max(1, Math.min(500, limitRaw));
        const offset = (page - 1) * limit;

        const rows = await supabaseRequest(
          "GET",
          `/rest/v1/enrollments?select=*&order=submitted_at.desc&limit=${limit}&offset=${offset}`
        );
        if (!Array.isArray(rows)) {
          return jsonResponse(request, 503, { ok: false, error: "Unable to load enrollments" });
        }
        return jsonResponse(request, 200, {
          ok: true,
          enrollments: rows.map(rowToEnrollment),
          pagination: { page, limit, total: Math.min(MAX_STORED_ENROLLMENTS, offset + rows.length) },
        });
      }

      if (request.method === "PATCH") {
        if (!verifySessionCookie(request, true)) return jsonResponse(request, 401, { ok: false, error: "Unauthorized" });
        const parsed = await parseStrictJson(request, ["enrollmentId", "status"]);
        if (parsed.error) return jsonResponse(request, parsed.status, { ok: false, error: parsed.error });
        const id = sanitizeText(parsed.body.enrollmentId, 20);
        const status = sanitizeText(parsed.body.status, 24);
        if (!id || !/^VL26-\d{4,6}$/.test(id) || !status || !STATUS_ALLOWLIST.includes(status)) {
          return jsonResponse(request, 400, { ok: false, error: "Invalid enrollmentId or status" });
        }

        const updatedRows = await supabaseRequest(
          "PATCH",
          `/rest/v1/enrollments?enrollment_id=eq.${encodeURIComponent(id)}`,
          { status },
          "return=representation"
        );
        if (!Array.isArray(updatedRows) || updatedRows.length === 0) {
          return jsonResponse(request, 404, { ok: false, error: "Enrollment not found" });
        }
        return jsonResponse(request, 200, { ok: true, enrollment: rowToEnrollment(updatedRows[0]) });
      }

      if (request.method === "DELETE") {
        if (!verifySessionCookie(request, true)) return jsonResponse(request, 401, { ok: false, error: "Unauthorized" });
        const id = sanitizeText(url.searchParams.get("id") || "", 20);
        if (!id || !/^VL26-\d{4,6}$/.test(id)) {
          return jsonResponse(request, 400, { ok: false, error: "Invalid enrollment id" });
        }
        const deleted = await supabaseRequest(
          "DELETE",
          `/rest/v1/enrollments?enrollment_id=eq.${encodeURIComponent(id)}`,
          null,
          "return=representation"
        );
        if (!Array.isArray(deleted) || deleted.length === 0) {
          return jsonResponse(request, 404, { ok: false, error: "Enrollment not found" });
        }
        return jsonResponse(request, 200, { ok: true });
      }

      return jsonResponse(request, 405, { ok: false, error: "Method not allowed" });
    }

    // 5. Gate QR Scanner Verification
    if (route === "/api/admin/verify-qr") {
      if (request.method !== "POST") return jsonResponse(request, 405, { ok: false, error: "Method not allowed" });
      if (!verifySessionCookie(request, true)) return jsonResponse(request, 401, { ok: false, error: "Unauthorized" });

      const { signingSecret } = getSecrets();
      if (!signingSecret) return jsonResponse(request, 503, { ok: false, error: "Signing secret not configured" });

      const parsed = await parseStrictJson(request, ["qrData", "autoCheckIn"]);
      if (parsed.error) return jsonResponse(request, parsed.status, { ok: false, error: parsed.error });

      const qrRaw = sanitizeText(parsed.body.qrData, 360);
      const autoCheckIn = parsed.body.autoCheckIn !== false;
      if (!qrRaw) return jsonResponse(request, 400, { ok: false, verdict: "invalid", error: "QR payload is empty." });

      let targetId = null;
      const m = qrRaw.match(/VULCAN26\|(VL26-\d{4,6})\|(\d{9,12})\|([a-f0-9]{24})/i);
      if (m) {
        targetId = m[1].toUpperCase();
        const tokenExp = parseInt(m[2], 10);
        const expected = computePassHmac(targetId, tokenExp, signingSecret);
        if (!constantTimeEqual(m[3].toLowerCase(), expected)) {
          return jsonResponse(request, 403, { ok: false, verdict: "invalid", error: "INVALID TICKET SIGNATURE — Possible tampered QR." });
        }
        if (Math.floor(Date.now() / 1000) > tokenExp) {
          return jsonResponse(request, 403, { ok: false, verdict: "expired", error: "TICKET EXPIRED — 10-day validity window has ended." });
        }
      } else {
        const mId = qrRaw.toUpperCase().match(/(VL26-\d{4,6})/);
        if (!mId) return jsonResponse(request, 400, { ok: false, verdict: "invalid", error: "Unrecognized QR format." });
        targetId = mId[1];
      }

      const rows = await supabaseRequest("GET", `/rest/v1/enrollments?enrollment_id=eq.${encodeURIComponent(targetId)}&select=*`);
      if (!Array.isArray(rows) || rows.length === 0) {
        return jsonResponse(request, 404, { ok: false, verdict: "not_found", error: `No registration found for ${targetId}.` });
      }

      let record = rowToEnrollment(rows[0]);
      if (record.expiresAt && Date.now() > Date.parse(record.expiresAt)) {
        return jsonResponse(request, 403, { ok: false, verdict: "expired", error: "TICKET EXPIRED — 10-day pass validity elapsed." });
      }

      let verdict = "valid_pending_checkin";
      if (record.status === "Checked In") {
        verdict = "already_checked_in";
      } else if (autoCheckIn) {
        const checkedInAt = new Date().toISOString();
        const upd = await supabaseRequest(
          "PATCH",
          `/rest/v1/enrollments?enrollment_id=eq.${encodeURIComponent(targetId)}`,
          { status: "Checked In", checked_in_at: checkedInAt },
          "return=representation"
        );
        if (Array.isArray(upd) && upd[0]) record = rowToEnrollment(upd[0]);
        verdict = "granted";
      }

      const msg =
        verdict === "granted"
          ? "VERIFIED & CHECKED IN — Entry Granted"
          : verdict === "already_checked_in"
            ? "ALREADY CHECKED IN — Duplicate Scan Alert"
            : "VALID ARENA PASS — Ready for Check-In";
      return jsonResponse(request, 200, { ok: true, verdict, message: msg, enrollment: record });
    }

    // 6. Contact & Social Links
    if (route === "/api/links" || route === "/api/admin/links") {
      if (route === "/api/admin/links") {
        if (request.method === "GET") {
          if (!verifySessionCookie(request, false)) return jsonResponse(request, 401, { ok: false, error: "Unauthorized" });
        } else if (request.method === "POST") {
          if (!verifySessionCookie(request, true)) return jsonResponse(request, 401, { ok: false, error: "Unauthorized" });
          const parsed = await parseStrictJson(request, Object.keys(DEFAULT_LINKS));
          if (parsed.error) return jsonResponse(request, parsed.status, { ok: false, error: parsed.error });

          const updated = {};
          const errs = [];
          const rawEmail = parsed.body.contactEmail;
          if (typeof rawEmail !== "string") {
            errs.push("contactEmail");
          } else {
            const cleanEmail = rawEmail.replace(/[\x00-\x1F\x7F]/g, "").trim();
            if (cleanEmail && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 120)) {
              errs.push("contactEmail");
            } else {
              updated.contactEmail = cleanEmail;
            }
          }
          for (const k of ["instagram", "linkedin", "youtube", "facebook", "collegeWebsite", "registrationUrl", "googleMaps", "github", "x"]) {
            const raw = parsed.body[k] ?? "";
            if (typeof raw !== "string") {
              errs.push(k);
              continue;
            }
            const clean = raw.replace(/[\x00-\x1F\x7F]/g, "").trim();
            if (validHttpUrl(clean)) updated[k] = clean;
            else errs.push(k);
          }
          if (errs.length) {
            return jsonResponse(request, 400, { ok: false, error: `Invalid link fields: ${errs.join(", ")}` });
          }
          await writeSetting("links", updated);
          return jsonResponse(request, 200, { ok: true, links: updated });
        } else {
          return jsonResponse(request, 405, { ok: false, error: "Method not allowed" });
        }
      } else if (request.method !== "GET") {
        return jsonResponse(request, 405, { ok: false, error: "Method not allowed" });
      }

      const stored = (await readSetting("links")) || {};
      const merged = { ...DEFAULT_LINKS };
      for (const k of Object.keys(DEFAULT_LINKS)) {
        if (typeof stored[k] === "string") merged[k] = stored[k];
      }
      return jsonResponse(request, 200, { ok: true, links: merged });
    }

    // 7. Site Config (Public Read + Admin Write)
    if (route === "/api/site-config" || route === "/api/admin/site-config") {
      if (route === "/api/admin/site-config") {
        if (request.method === "GET") {
          if (!verifySessionCookie(request, false)) return jsonResponse(request, 401, { ok: false, error: "Unauthorized" });
        } else if (request.method === "POST") {
          if (!verifySessionCookie(request, true)) return jsonResponse(request, 401, { ok: false, error: "Unauthorized" });
          const parsed = await parseStrictJson(
            request,
            [
              "site", "navigation", "intro", "hero", "infoStrip", "about", "whyParticipate",
              "events", "schedule", "people", "speakers", "sponsors", "banner",
              "gallery", "video", "contact", "signal", "footer",
            ],
            MAX_CONFIG_BODY_BYTES
          );
          if (parsed.error) return jsonResponse(request, parsed.status, { ok: false, error: parsed.error });
          const sanitized = sanitizeConfigNode(parsed.body);
          await writeSetting("site_config", sanitized);
          return jsonResponse(request, 200, { ok: true, config: sanitized });
        } else {
          return jsonResponse(request, 405, { ok: false, error: "Method not allowed" });
        }
      } else if (request.method !== "GET") {
        return jsonResponse(request, 405, { ok: false, error: "Method not allowed" });
      }

      const cfg = (await readSetting("site_config")) || {};
      return jsonResponse(request, 200, { ok: true, config: cfg });
    }

    // 8. Admin Video / Image Upload Notice on Serverless
    if (route === "/api/admin/upload-video") {
      if (request.method !== "POST") return jsonResponse(request, 405, { ok: false, error: "Method not allowed" });
      if (!verifySessionCookie(request, true)) return jsonResponse(request, 401, { ok: false, error: "Unauthorized" });
      return jsonResponse(request, 400, {
        ok: false,
        error: "Direct disk upload is disabled in Vercel serverless hosting. Paste a YouTube, Vimeo, or hosted MP4/WebM URL into Active Video URL and click Publish.",
      });
    }

    if (route === "/api/admin/upload-image") {
      if (request.method !== "POST") return jsonResponse(request, 405, { ok: false, error: "Method not allowed" });
      if (!verifySessionCookie(request, true)) return jsonResponse(request, 401, { ok: false, error: "Unauthorized" });
      return jsonResponse(request, 400, {
        ok: false,
        error: "Serverless image upload fallback active — browser will automatically optimize and embed gallery images or accept hosted HTTPS URLs.",
      });
    }

    // 9. Public Contact Form (Real Delivery + Validation + Duplicate/Spam Guard)
    if (route === "/api/contact") {
      if (request.method !== "POST") return jsonResponse(request, 405, { ok: false, error: "Method not allowed" });
      if (rateLimited(`contact:${ip}`, 6, 600)) {
        return jsonResponse(request, 429, { ok: false, error: "Too many contact requests. Please wait before trying again." });
      }
      const parsed = await parseStrictJson(
        request,
        ["fullName", "email", "phone", "organisation", "subject", "message", "website"],
        MAX_JSON_BODY_BYTES
      );
      if (parsed.error) return jsonResponse(request, parsed.status, { ok: false, error: parsed.error });
      if (String(parsed.body.website || "").trim()) {
        return jsonResponse(request, 400, { ok: false, error: "Submission rejected." });
      }

      const fullName = sanitizeText(parsed.body.fullName, 100);
      const email = sanitizeText(parsed.body.email, 120)?.toLowerCase() || null;
      const phone = sanitizeText(parsed.body.phone, 28);
      const organisation = sanitizeText(parsed.body.organisation, 140);
      const subject = sanitizeText(parsed.body.subject, 160);
      const message = typeof parsed.body.message === "string"
        ? parsed.body.message.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "").trim()
        : "";

      const errs = [];
      if (!fullName) errs.push("Full name is required");
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errs.push("Valid email address is required");
      if (!phone || phone.replace(/\D/g, "").length < 7 || phone.replace(/\D/g, "").length > 16) {
        errs.push("Valid phone number (7–16 digits) is required");
      }
      if (!organisation) errs.push("College / Organisation is required");
      if (!subject) errs.push("Subject is required");
      if (message.length < 10 || message.length > 2000) errs.push("Message must be between 10 and 2000 characters");
      if (errs.length) return jsonResponse(request, 400, { ok: false, error: errs.join(" · ") });

      const fp = crypto.createHash("sha256").update(`${email}|${subject.toLowerCase()}|${message.toLowerCase()}`).digest("hex");
      const storedEnquiries = await readSetting("contact_enquiries");
      const existing = Array.isArray(storedEnquiries?.items) ? storedEnquiries.items : [];
      const cutoff = Date.now() - 600_000;
      const duplicate = existing.some((item) => item?.fingerprint === fp && Date.parse(item?.createdAt || 0) >= cutoff);
      if (duplicate) {
        return jsonResponse(request, 409, {
          ok: false,
          error: "This exact enquiry was already submitted recently. Please wait before resending.",
        });
      }

      const [cfg, links] = await Promise.all([readSetting("site_config"), readSetting("links")]);
      const toEmail =
        (process.env.CONTACT_TO_EMAIL || "").trim() ||
        String(cfg?.contact?.receivingEmail || "").trim() ||
        String(links?.contactEmail || "").trim() ||
        "contact@vulcan26.org";

      const enquiry = {
        id: `ENQ-${crypto.randomBytes(4).toString("hex").toUpperCase()}`,
        fullName,
        email,
        phone,
        organisation,
        subject,
        message,
        toEmail,
        fingerprint: fp,
        deliveryStatus: "pending",
        provider: "",
        createdAt: new Date().toISOString(),
      };

      const delivery = await deliverContactEmail(toEmail, enquiry);
      enquiry.deliveryStatus = delivery.delivered ? "delivered" : "failed";
      enquiry.provider = delivery.provider || "";
      if (delivery.error) enquiry.deliveryError = delivery.error;

      await writeSetting("contact_enquiries", { items: [enquiry, ...existing].slice(0, 500) });

      if (!delivery.delivered) {
        return jsonResponse(request, 503, {
          ok: false,
          delivered: false,
          referenceId: enquiry.id,
          error: delivery.error || "Unable to deliver email right now.",
        });
      }

      return jsonResponse(request, 200, {
        ok: true,
        delivered: true,
        provider: delivery.provider,
        referenceId: enquiry.id,
        message: `Your enquiry was delivered to our team (${enquiry.id}).`,
      });
    }

    // 10. Protected Admin Enquiries List
    if (route === "/api/admin/enquiries") {
      if (request.method !== "GET") return jsonResponse(request, 405, { ok: false, error: "Method not allowed" });
      if (!verifySessionCookie(request, false)) return jsonResponse(request, 401, { ok: false, error: "Unauthorized" });
      const storedEnquiries = await readSetting("contact_enquiries");
      return jsonResponse(request, 200, {
        ok: true,
        enquiries: Array.isArray(storedEnquiries?.items) ? storedEnquiries.items : [],
      });
    }

    return jsonResponse(request, 404, { ok: false, error: "API route not found" });
  } catch (err) {
    logEvent("error", "unhandled_api_error", { error: err?.name || "Error", message: err?.message || "unknown" });
    return jsonResponse(request, 500, { ok: false, error: "Internal server error" });
  }
}

export async function GET(request) { return handleRequest(request); }
export async function POST(request) { return handleRequest(request); }
export async function PATCH(request) { return handleRequest(request); }
export async function DELETE(request) { return handleRequest(request); }
export async function OPTIONS(request) { return handleRequest(request); }
