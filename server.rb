#!/usr/bin/env ruby
# =============================================================================
# VULCAN '26 — HARDENED HTTP SERVER & ZERO-TRUST ENROLLMENT API
# =============================================================================

require "webrick"
require "json"
require "securerandom"
require "openssl"
require "time"
require "uri"
require "net/http"
require "fileutils"
require "digest"
require "base64"
require "cgi"
require_relative "lib/qr_png"
begin
  require "net/smtp"
rescue LoadError
  nil
end

ROOT_DIR = File.expand_path(__dir__)

def load_dotenv(path)
  return unless File.file?(path)

  begin
    File.chmod(0o600, path)
  rescue StandardError
    nil
  end

  File.readlines(path, encoding: "UTF-8").each do |line|
    clean = line.strip
    next if clean.empty? || clean.start_with?("#")
    next unless (m = clean.match(/\A([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\z/))

    key = m[1]
    val = m[2].strip
    if (val.start_with?("\"") && val.end_with?("\"")) || (val.start_with?("'") && val.end_with?("'"))
      val = val[1...-1]
    end
    ENV[key] = val if ENV[key].to_s.empty? && !val.empty?
  end
rescue StandardError
  nil
end

load_dotenv(File.join(ROOT_DIR, ".env"))

DATA_FILE = File.join(ROOT_DIR, "enrollments.json")
EXCEL_SHEET_FILE = File.join(ROOT_DIR, "registrations-sheet.csv")
LINKS_FILE = File.join(ROOT_DIR, "links.json")
CONFIG_FILE = File.join(ROOT_DIR, "site-config.json")
ENQUIRIES_FILE = File.join(ROOT_DIR, "enquiries.json")
SECRET_FILE = File.join(ROOT_DIR, ".pass-secret")
ADMIN_PASS_FILE = File.join(ROOT_DIR, ".admin-passcode")
VIDEOS_DIR = File.join(ROOT_DIR, "videos")
MEDIA_DIR = File.join(ROOT_DIR, "media")
PORT = Integer(ENV.fetch("PORT", "8080"))
PASS_TTL_SECONDS = 10 * 24 * 60 * 60 # 10-day ticket validity
SUPABASE_URL = ENV.fetch("SUPABASE_URL", "").strip.chomp("/")
SUPABASE_SECRET_KEY = ENV.fetch("SUPABASE_SERVICE_ROLE_KEY", ENV.fetch("SUPABASE_SECRET_KEY", "")).strip

# Resource & Security Bounds
MAX_URI_BYTES = 4096
MAX_HEADERS_BYTES = 16 * 1024
MAX_JSON_BODY_BYTES = 16 * 1024 # 16 KB hard limit for public/auth API JSON payloads
MAX_CONFIG_BODY_BYTES = 1024 * 1024 # 1 MB limit for full CMS config (gallery, people, events, schedule)
MAX_VIDEO_UPLOAD_BYTES = 50 * 1024 * 1024 # 50 MB hard cap for video uploads
MAX_IMAGE_UPLOAD_BYTES = 8 * 1024 * 1024 # 8 MB hard cap for gallery photo uploads
MAX_CONCURRENT_REQUESTS = 64
MAX_STORED_ENROLLMENTS = 5000
SESSION_TTL_SECONDS = 3600 # 1 hour
MAX_ACTIVE_SESSIONS = 50
RATE_BUCKET_MAX_KEYS = 2000

EXTRA_ORIGINS = ENV.fetch("PUBLIC_ORIGIN", ENV.fetch("ALLOWED_ORIGINS", ""))
                   .split(",")
                   .map(&:strip)
                   .reject(&:empty?)

ALLOWED_ORIGINS = ([
  "http://localhost:#{PORT}",
  "http://127.0.0.1:#{PORT}",
  "http://[::1]:#{PORT}"
] + EXTRA_ORIGINS).uniq.freeze

EXTRA_HOSTS = EXTRA_ORIGINS.map do |o|
  u = URI.parse(o)
  u.host ? (u.port == u.default_port ? u.host.downcase : "#{u.host.downcase}:#{u.port}") : nil
rescue URI::InvalidURIError
  nil
end.compact

ALLOWED_HOSTS = ([
  "localhost:#{PORT}",
  "127.0.0.1:#{PORT}",
  "[::1]:#{PORT}"
] + EXTRA_HOSTS).uniq.freeze

PUBLIC_STATIC_FILES = {
  "/" => { file: "index.html", type: "text/html; charset=utf-8" },
  "/index.html" => { file: "index.html", type: "text/html; charset=utf-8" },
  "/styles.css" => { file: "styles.css", type: "text/css; charset=utf-8" },
  "/data.js" => { file: "data.js", type: "application/javascript; charset=utf-8" },
  "/qr.js" => { file: "qr.js", type: "application/javascript; charset=utf-8" },
  "/app.js" => { file: "app.js", type: "application/javascript; charset=utf-8" },
  "/admin" => { file: "admin.html", type: "text/html; charset=utf-8" },
  "/admin.html" => { file: "admin.html", type: "text/html; charset=utf-8" },
  "/admin.css" => { file: "admin.css", type: "text/css; charset=utf-8" },
  "/admin.js" => { file: "admin.js", type: "application/javascript; charset=utf-8" }
}.freeze

EVENT_ALLOWLIST = {
  "hackathon" => "Hackathon",
  "robotics" => "Robotics",
  "artificial-intelligence" => "Artificial Intelligence",
  "web-development" => "Web Development",
  "coding-competition" => "Coding Competition",
  "circuit-design" => "Circuit Design",
  "technical-quiz" => "Technical Quiz",
  "project-exhibition" => "Project Exhibition"
}.freeze

EVENT_DEFAULT_TEAM_BOUNDS = {
  "hackathon" => [2, 4],
  "robotics" => [2, 4],
  "artificial-intelligence" => [1, 3],
  "web-development" => [1, 2],
  "coding-competition" => [1, 2],
  "circuit-design" => [1, 2],
  "technical-quiz" => [2, 2],
  "project-exhibition" => [1, 4]
}.freeze

YEAR_ALLOWLIST = [
  "1st Year",
  "2nd Year",
  "3rd Year",
  "4th Year",
  "Postgraduate"
].freeze

STATUS_ALLOWLIST = ["Enrolled", "Approved", "Checked In"].freeze

DEFAULT_LINKS = {
  "contactEmail" => "contact@vulcan26.org",
  "instagram" => "",
  "linkedin" => "",
  "youtube" => "",
  "facebook" => "",
  "collegeWebsite" => "",
  "registrationUrl" => "",
  "googleMaps" => "",
  "github" => "",
  "x" => ""
}.freeze

STORE_MUTEX = Mutex.new
LINKS_MUTEX = Mutex.new
CONFIG_MUTEX = Mutex.new
ENQUIRY_MUTEX = Mutex.new
RATE_MUTEX = Mutex.new
SESSION_MUTEX = Mutex.new
CONCURRENCY_MUTEX = Mutex.new

ACTIVE_SESSIONS = {} # token => { csrf: String, expires_at: Integer }
RATE_BUCKETS = {}    # key => [timestamps]
$active_requests = 0

# -----------------------------------------------------------------------------
# Structured Redacted JSON Logging
# -----------------------------------------------------------------------------
REDACTED_KEY_RE = /(pass|secret|token|cookie|auth|api_?key|gemini|service_role|credential)/i.freeze
SECRET_VALUE_RE = /\b(sb_secret_[A-Za-z0-9_-]+|AQ\.[A-Za-z0-9_-]+|AIza[A-Za-z0-9_-]+|ghp_[A-Za-z0-9]+|github_pat_[A-Za-z0-9_]+)\b/.freeze

def scrub_secret_text(str)
  out = str.to_s.gsub(SECRET_VALUE_RE, "[REDACTED]")
  [SUPABASE_SECRET_KEY, ENV["GEMINI_API_KEY"].to_s].each do |sec|
    out = out.gsub(sec, "[REDACTED]") unless sec.empty?
  end
  out
end

def redact_hash(obj)
  return scrub_secret_text(obj) if obj.is_a?(String)
  return obj unless obj.is_a?(Hash)

  obj.each_with_object({}) do |(k, v), acc|
    if k.to_s.match?(REDACTED_KEY_RE)
      acc[k] = "[REDACTED]"
    elsif v.is_a?(Hash)
      acc[k] = redact_hash(v)
    elsif v.is_a?(String)
      acc[k] = scrub_secret_text(v)
    else
      acc[k] = v
    end
  end
end

def log_event(level, event, meta = {})
  entry = {
    ts: Time.now.utc.iso8601,
    level: level,
    event: event
  }.merge(redact_hash(meta))
  $stdout.puts(JSON.generate(entry))
  $stdout.flush
rescue StandardError
  # Logging must never crash a request thread
end

# -----------------------------------------------------------------------------
# Secret File Bootstrap (Zero Hardcoded Credentials in Code)
# -----------------------------------------------------------------------------
def load_or_create_secret_file(env_key, file_path, hex_bytes: 32)
  env_val = ENV[env_key].to_s.strip
  return env_val unless env_val.empty?

  if File.exist?(file_path)
    begin
      File.chmod(0o600, file_path)
    rescue StandardError
      nil
    end
    existing = File.read(file_path, encoding: "UTF-8").strip
    return existing unless existing.empty?
  end

  generated = SecureRandom.hex(hex_bytes)
  File.open(file_path, "w", 0o600, encoding: "UTF-8") { |f| f.write(generated) }
  generated
end

PASS_SIGNING_SECRET = load_or_create_secret_file("PASS_SIGNING_SECRET", SECRET_FILE, hex_bytes: 32)
ADMIN_PASSCODE = load_or_create_secret_file("ADMIN_PASSCODE", ADMIN_PASS_FILE, hex_bytes: 16)

def compute_pass_hmac(enrollment_id, exp_unix)
  OpenSSL::HMAC.hexdigest("SHA256", PASS_SIGNING_SECRET, "#{enrollment_id}|#{exp_unix}")[0, 24]
end

def build_qr_token(enrollment_id, exp_unix)
  sig = compute_pass_hmac(enrollment_id, exp_unix)
  "VULCAN26|#{enrollment_id}|#{exp_unix}|#{sig}"
end

def valid_signed_qr_token?(token_str)
  parts = token_str.to_s.strip.split("|")
  return false unless parts.length == 4 && parts[0] == "VULCAN26" && parts[1].match?(/\AVL26-\d{4}\z/)

  exp_unix = Integer(parts[2], 10)
  return false if exp_unix < Time.now.to_i

  expected_sig = compute_pass_hmac(parts[1], exp_unix)
  constant_time_equal?(parts[3], expected_sig)
rescue ArgumentError
  false
end

# -----------------------------------------------------------------------------
# Security Helpers: Constant-Time Compare, Sanitization, Headers & CORS
# -----------------------------------------------------------------------------
def constant_time_equal?(a, b)
  return false unless a.is_a?(String) && b.is_a?(String)

  a_bytes = a.b
  b_bytes = b.b
  return false unless a_bytes.bytesize == b_bytes.bytesize && a_bytes.bytesize > 0

  OpenSSL.fixed_length_secure_compare(a_bytes, b_bytes)
rescue StandardError
  diff = 0
  a_bytes.bytes.zip(b_bytes.bytes) { |x, y| diff |= (x ^ y) }
  diff.zero?
end

def sanitize_text(val, max_len)
  return nil unless val.is_a?(String)

  cleaned = val.encode("UTF-8", invalid: :replace, undef: :replace, replace: "")
  # Strip ASCII control chars & zero-width chars
  cleaned = cleaned.gsub(/[\x00-\x1F\x7F]/, "").strip
  return nil if cleaned.empty? || cleaned.length > max_len

  cleaned
end

def apply_security_headers(res, is_html: false, allow_camera: false)
  res["Server"] = "edge"
  res["X-Content-Type-Options"] = "nosniff"
  res["X-Frame-Options"] = "DENY"
  res["Referrer-Policy"] = "strict-origin-when-cross-origin"
  res["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
  res["X-Permitted-Cross-Domain-Policies"] = "none"
  res["Permissions-Policy"] = allow_camera ? "camera=(self), microphone=(), geolocation=()" : "camera=(), microphone=(), geolocation=()"
  res["Cross-Origin-Opener-Policy"] = "same-origin"
  res["Cross-Origin-Resource-Policy"] = "same-origin"
  if is_html
    res["Content-Security-Policy"] = [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data: https:",
      "media-src 'self' https: blob:",
      "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com https://www.openstreetmap.org https://maps.google.com https://www.google.com",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
      "form-action 'self'"
    ].join("; ")
  end
end

def apply_cors_headers(req, res)
  origin = req["Origin"].to_s.strip
  return if origin.empty?

  if ALLOWED_ORIGINS.include?(origin)
    res["Access-Control-Allow-Origin"] = origin
    res["Access-Control-Allow-Credentials"] = "true"
    res["Access-Control-Allow-Methods"] = "GET, POST, PATCH, DELETE, OPTIONS"
    res["Access-Control-Allow-Headers"] = "Content-Type, X-CSRF-Token"
    res["Vary"] = "Origin"
  end
end

def valid_origin_and_host?(req)
  host = req["Host"].to_s.strip.downcase
  return false unless ALLOWED_HOSTS.include?(host)

  origin = req["Origin"].to_s.strip
  return true if origin.empty? && req.request_method == "GET"

  # On state-changing methods, if Origin header is present it must be allowlisted
  return ALLOWED_ORIGINS.include?(origin) unless origin.empty?

  # Allow same-host non-browser CLI/health calls when Host is valid and Origin is absent
  true
end

def json_response(req, res, status, payload)
  res.status = status
  res["Content-Type"] = "application/json; charset=utf-8"
  res["Cache-Control"] = "no-store"
  apply_security_headers(res, is_html: false)
  apply_cors_headers(req, res)
  res.body = JSON.generate(payload)
end

# -----------------------------------------------------------------------------
# Multi-Tier Sliding-Window Rate Limiter & Concurrency Guard
# -----------------------------------------------------------------------------
def client_ip(req)
  (req.peeraddr[3] || "unknown").to_s
rescue StandardError
  "unknown"
end

def rate_limited?(bucket_key, limit:, window_sec:)
  now = Process.clock_gettime(Process::CLOCK_MONOTONIC)
  cutoff = now - window_sec

  RATE_MUTEX.synchronize do
    if RATE_BUCKETS.size > RATE_BUCKET_MAX_KEYS
      RATE_BUCKETS.delete_if { |_k, stamps| stamps.empty? || stamps.last < cutoff }
      RATE_BUCKETS.shift if RATE_BUCKETS.size > RATE_BUCKET_MAX_KEYS
    end

    stamps = (RATE_BUCKETS[bucket_key] ||= [])
    stamps.reject! { |t| t < cutoff }
    return true if stamps.length >= limit

    stamps << now
    false
  end
end

def with_concurrency_and_errors(req, res)
  acquired = false
  CONCURRENCY_MUTEX.synchronize do
    if $active_requests >= MAX_CONCURRENT_REQUESTS
      return json_response(req, res, 503, { ok: false, error: "Server busy. Please retry shortly." })
    end
    $active_requests += 1
    acquired = true
  end

  if req.unparsed_uri.to_s.bytesize > MAX_URI_BYTES
    return json_response(req, res, 414, { ok: false, error: "Request URI too long" })
  end

  header_bytes = req.raw_header.sum { |line| line.to_s.bytesize }
  if header_bytes > MAX_HEADERS_BYTES
    return json_response(req, res, 431, { ok: false, error: "Request headers exceed limit" })
  end

  if req.request_method == "OPTIONS"
    unless valid_origin_and_host?(req)
      return json_response(req, res, 403, { ok: false, error: "Forbidden origin or host" })
    end
    apply_security_headers(res)
    apply_cors_headers(req, res)
    res.status = 204
    res.body = ""
    return
  end

  unless valid_origin_and_host?(req)
    return json_response(req, res, 403, { ok: false, error: "Forbidden origin or host" })
  end

  if rate_limited?("global", limit: 600, window_sec: 60)
    return json_response(req, res, 429, { ok: false, error: "Too many requests globally" })
  end

  yield
rescue StandardError => e
  log_event("error", "unhandled_request_exception", { error_class: e.class.name, path: req.path })
  json_response(req, res, 500, { ok: false, error: "Internal server error" })
ensure
  if acquired
    CONCURRENCY_MUTEX.synchronize { $active_requests = [$active_requests - 1, 0].max }
  end
end

# -----------------------------------------------------------------------------
# Strict JSON Body Parser (Byte Cap + Object Check + Prototype Key Guard)
# -----------------------------------------------------------------------------
FORBIDDEN_KEYS = %w[__proto__ constructor prototype].freeze
class PayloadTooLargeError < StandardError; end

def read_capped_body(req, max_bytes)
  content_len = req["Content-Length"].to_i
  raise PayloadTooLargeError if content_len > max_bytes

  buf = +""
  buf.force_encoding(Encoding::BINARY)
  req.body do |chunk|
    next if chunk.nil? || chunk.empty?
    if buf.bytesize + chunk.bytesize > max_bytes
      raise PayloadTooLargeError
    end
    buf << chunk.b
  end
  buf
end

def parse_strict_json(req, allowed_keys:, max_bytes: MAX_JSON_BODY_BYTES)
  ctype = req["Content-Type"].to_s.split(";", 2).first.to_s.strip.downcase
  unless ctype == "application/json"
    return [nil, "Content-Type must be application/json", 415]
  end

  raw = read_capped_body(req, max_bytes).force_encoding("UTF-8")
  unless raw.valid_encoding?
    return [nil, "Invalid UTF-8 payload", 400]
  end

  return [nil, "Empty request body", 400] if raw.strip.empty?

  parsed = JSON.parse(raw)
  return [nil, "JSON body must be an object", 400] unless parsed.is_a?(Hash)

  if allowed_keys
    bad_keys = parsed.keys.select { |k| FORBIDDEN_KEYS.include?(k.to_s) || !allowed_keys.include?(k.to_s) }
    unless bad_keys.empty?
      return [nil, "Unexpected or forbidden fields in request", 400]
    end
  end

  [parsed, nil, nil]
rescue PayloadTooLargeError
  [nil, "Payload exceeds #{max_bytes} byte limit", 413]
rescue JSON::ParserError
  [nil, "Malformed JSON payload", 400]
end

# -----------------------------------------------------------------------------
# Supabase PostgREST Client & Atomic JSON Fallback Persistence
# -----------------------------------------------------------------------------
SETTINGS_CACHE_TTL = 5
SETTINGS_CACHE = {
  "links" => { ts: 0, value: nil },
  "site_config" => { ts: 0, value: nil },
  "contact_enquiries" => { ts: 0, value: nil }
}.freeze

CB_MUTEX = Mutex.new
CB_STATE = { failures: 0, open_until: 0.0 }
CB_FAILURE_THRESHOLD = 5
CB_COOLDOWN_SECONDS = 30

def supabase_enabled?
  !SUPABASE_URL.empty? && !SUPABASE_SECRET_KEY.empty?
end

def circuit_open?
  now = Process.clock_gettime(Process::CLOCK_MONOTONIC)
  CB_MUTEX.synchronize { CB_STATE[:open_until] > now }
end

def record_cb_success
  CB_MUTEX.synchronize do
    CB_STATE[:failures] = 0
    CB_STATE[:open_until] = 0.0
  end
end

def record_cb_failure
  now = Process.clock_gettime(Process::CLOCK_MONOTONIC)
  CB_MUTEX.synchronize do
    CB_STATE[:failures] += 1
    if CB_STATE[:failures] >= CB_FAILURE_THRESHOLD
      CB_STATE[:open_until] = now + CB_COOLDOWN_SECONDS
      log_event("warn", "supabase_circuit_opened", { cooldown_sec: CB_COOLDOWN_SECONDS })
    end
  end
end

def decode_http_body(res)
  raw = res.body.to_s
  enc = res["Content-Encoding"].to_s.downcase
  if enc.include?("gzip") || raw.byteslice(0, 2) == "\x1F\x8B".b
    require "stringio"
    Zlib::GzipReader.new(StringIO.new(raw)).read
  else
    raw
  end
rescue StandardError
  res.body.to_s
end

def supabase_request(method, path, payload = nil, prefer: nil)
  return nil unless supabase_enabled?
  return nil if circuit_open?

  uri = URI.parse("#{SUPABASE_URL}#{path}")
  klass = {
    "GET" => Net::HTTP::Get,
    "POST" => Net::HTTP::Post,
    "PATCH" => Net::HTTP::Patch,
    "DELETE" => Net::HTTP::Delete
  }[method]
  return nil unless klass

  max_attempts = method == "GET" ? 2 : 1
  attempt = 0

  while attempt < max_attempts
    attempt += 1
    begin
      res = Net::HTTP.start(
        uri.host,
        uri.port,
        use_ssl: uri.scheme == "https",
        open_timeout: 4,
        read_timeout: 5
      ) do |http|
        req = klass.new(uri.request_uri)
        req["apikey"] = SUPABASE_SECRET_KEY
        req["Authorization"] = "Bearer #{SUPABASE_SECRET_KEY}" unless SUPABASE_SECRET_KEY.start_with?("sb_secret_")
        req["Accept"] = "application/json"
        req["Accept-Encoding"] = "identity"
        req["Content-Type"] = "application/json" if payload
        req["Prefer"] = prefer if prefer
        req.body = JSON.generate(payload) if payload
        http.request(req)
      end

      if res.is_a?(Net::HTTPSuccess)
        record_cb_success
        decoded = decode_http_body(res)
        return decoded.strip.empty? ? {} : JSON.parse(decoded)
      end

      if res.code.to_i >= 500 && attempt < max_attempts
        sleep(0.15 + rand * 0.15)
        next
      end

      record_cb_failure if res.code.to_i >= 500
      return nil
    rescue StandardError => e
      if attempt < max_attempts
        sleep(0.15 + rand * 0.15)
        next
      end
      record_cb_failure
      log_event("warn", "supabase_request_failed", { method: method, path: path, error_class: e.class.name })
      return nil
    end
  end
  nil
end

def enrollment_to_row(r)
  {
    "enrollment_id" => r["enrollmentId"],
    "full_name" => r["fullName"],
    "email" => r["email"],
    "phone" => r["phone"],
    "college" => r["college"] || "Host Campus",
    "department" => r["department"],
    "year" => r["year"],
    "event_id" => r["eventId"],
    "event_title" => r["eventTitle"],
    "team_name" => r["teamName"],
    "team_members" => r["teamMembers"].to_s,
    "other_members" => r["otherMembers"].is_a?(Array) ? r["otherMembers"] : [],
    "status" => r["status"] || "Enrolled",
    "submitted_at" => r["submittedAt"],
    "expires_at" => r["expiresAt"],
    "qr_token" => r["qrToken"],
    "checked_in_at" => r["checkedInAt"]
  }
end

def row_to_enrollment(row)
  out = {
    "enrollmentId" => row["enrollment_id"],
    "fullName" => row["full_name"],
    "email" => row["email"],
    "phone" => row["phone"],
    "college" => row["college"] || "Host Campus",
    "department" => row["department"],
    "year" => row["year"],
    "eventId" => row["event_id"],
    "eventTitle" => row["event_title"],
    "teamName" => row["team_name"],
    "teamMembers" => row["team_members"].to_s,
    "otherMembers" => row["other_members"].is_a?(Array) ? row["other_members"] : [],
    "status" => row["status"] || "Enrolled",
    "submittedAt" => row["submitted_at"],
    "expiresAt" => row["expires_at"],
    "qrToken" => row["qr_token"]
  }
  out["checkedInAt"] = row["checked_in_at"] if row["checked_in_at"]
  out
end

def upsert_enrollment_supabase(record)
  return false unless supabase_enabled? && record.is_a?(Hash)

  res = supabase_request(
    "POST",
    "/rest/v1/enrollments?on_conflict=enrollment_id",
    enrollment_to_row(record),
    prefer: "resolution=merge-duplicates,return=minimal"
  )
  !res.nil?
end

def delete_enrollment_supabase(id)
  return false unless supabase_enabled? && id

  res = supabase_request("DELETE", "/rest/v1/enrollments?enrollment_id=eq.#{URI.encode_www_form_component(id)}")
  !res.nil?
end

def supabase_connection_status
  return "not_configured" if SUPABASE_URL.empty?
  return "missing_service_role_key" if SUPABASE_SECRET_KEY.empty?

  res = supabase_request("GET", "/rest/v1/site_settings?select=key&limit=1")
  res ? "connected" : "unreachable"
end

def read_json_file(path, fallback)
  return fallback.dup unless File.exist?(path)

  raw = File.read(path, encoding: "UTF-8")
  return fallback.dup if raw.strip.empty?

  parsed = JSON.parse(raw)
  parsed.is_a?(fallback.class) ? parsed : fallback.dup
rescue JSON::ParserError, StandardError
  fallback.dup
end

def atomic_write_json(path, data)
  tmp = "#{path}.tmp.#{Process.pid}.#{Thread.current.object_id}"
  File.open(tmp, "w", 0o600, encoding: "UTF-8") do |f|
    f.write(JSON.pretty_generate(data))
    f.flush
    f.fsync
  end
  File.rename(tmp, path)
ensure
  File.delete(tmp) if tmp && File.exist?(tmp)
end

def read_enrollments
  if supabase_enabled?
    rows = supabase_request("GET", "/rest/v1/enrollments?select=*&order=submitted_at.desc&limit=500")
    if rows.is_a?(Array)
      mapped = rows.map { |r| row_to_enrollment(r) }
      return mapped
    end
  end
  read_json_file(DATA_FILE, [])
end

def csv_safe_cell(val)
  s = val.to_s.gsub(/[\r\n]+/, " ")
  s = "'#{s}" if s.lstrip.match?(/\A[=+\-@]/)
  "\"#{s.gsub('"', '""')}\""
end

def write_enrollments_sheet(list)
  headers = [
    "Pass ID", "Status", "Lead Name", "Email", "Phone", "College",
    "Department", "Year", "Event ID", "Event Title", "Team Name",
    "Team Size", "Co-Participants", "Submitted At", "Valid Until (10 Days)",
    "Checked In At", "QR Verification Token"
  ]
  lines = [headers.map { |h| csv_safe_cell(h) }.join(",")]
  Array(list).each do |r|
    next unless r.is_a?(Hash)
    others = Array(r["otherMembers"]).each_with_index.map do |m, i|
      "M#{i + 2}: #{m['fullName']} (#{m['department']}, #{m['year']}, #{m['phone']})"
    end.join("; ")
    others = "Solo / Lead Only" if others.empty?
    row = [
      r["enrollmentId"], r["status"] || "Enrolled", r["fullName"], r["email"],
      r["phone"], r["college"], r["department"], r["year"], r["eventId"],
      r["eventTitle"], r["teamName"], r["teamMembers"] || "1", others,
      r["submittedAt"], r["expiresAt"], r["checkedInAt"] || "", r["qrToken"]
    ]
    lines << row.map { |c| csv_safe_cell(c) }.join(",")
  end
  tmp = "#{EXCEL_SHEET_FILE}.tmp.#{Process.pid}.#{SecureRandom.hex(4)}"
  File.open(tmp, "w", 0o600, encoding: "UTF-8") do |f|
    f.write("\uFEFF#{lines.join("\n")}\n")
    f.flush
    f.fsync
  end
  File.rename(tmp, EXCEL_SHEET_FILE)
rescue StandardError
  File.delete(tmp) if defined?(tmp) && tmp && File.exist?(tmp)
end

def sync_excel_webhook(record)
  url = ENV.fetch("EXCEL_WEBHOOK_URL", ENV.fetch("GOOGLE_SHEETS_WEBHOOK_URL", "")).strip
  return if url.empty?

  others = Array(record["otherMembers"]).each_with_index.map do |m, i|
    "M#{i + 2}: #{m['fullName']} (#{m['department']}, #{m['year']}, #{m['phone']})"
  end.join("; ")
  http_post_json(url, {
    "type" => "registration_excel_row",
    "enrollment" => record,
    "row" => {
      "passId" => record["enrollmentId"],
      "status" => record["status"],
      "leadName" => record["fullName"],
      "email" => record["email"],
      "phone" => record["phone"],
      "college" => record["college"],
      "department" => record["department"],
      "year" => record["year"],
      "eventId" => record["eventId"],
      "eventTitle" => record["eventTitle"],
      "teamName" => record["teamName"],
      "teamSize" => record["teamMembers"],
      "coParticipants" => others.empty? ? "Solo / Lead Only" : others,
      "submittedAt" => record["submittedAt"],
      "validUntil" => record["expiresAt"],
      "qrToken" => record["qrToken"]
    }
  })
rescue StandardError
  nil
end

def write_enrollments(list)
  atomic_write_json(DATA_FILE, list)
  write_enrollments_sheet(list)
end

def read_setting_cached(key)
  now = Process.clock_gettime(Process::CLOCK_MONOTONIC)
  entry = SETTINGS_CACHE[key]
  if entry && !entry[:value].nil? && (now - entry[:ts]) < SETTINGS_CACHE_TTL
    return entry[:value]
  end

  if supabase_enabled?
    rows = supabase_request("GET", "/rest/v1/site_settings?key=eq.#{URI.encode_www_form_component(key)}&select=value")
    if rows.is_a?(Array) && rows.first.is_a?(Hash) && rows.first["value"].is_a?(Hash)
      if SETTINGS_CACHE[key]
        SETTINGS_CACHE[key][:value] = rows.first["value"]
        SETTINGS_CACHE[key][:ts] = now
      end
      return rows.first["value"]
    end
  end
  nil
end

def write_setting_remote(key, hash_val)
  now = Process.clock_gettime(Process::CLOCK_MONOTONIC)
  if SETTINGS_CACHE[key]
    SETTINGS_CACHE[key][:value] = hash_val
    SETTINGS_CACHE[key][:ts] = now
  end
  return false unless supabase_enabled?

  res = supabase_request(
    "POST",
    "/rest/v1/site_settings?on_conflict=key",
    { "key" => key, "value" => hash_val, "updated_at" => Time.now.utc.iso8601 },
    prefer: "resolution=merge-duplicates,return=minimal"
  )
  !res.nil?
end

def read_links
  remote = read_setting_cached("links")
  stored = remote.is_a?(Hash) ? remote : read_json_file(LINKS_FILE, {})
  DEFAULT_LINKS.merge(stored.slice(*DEFAULT_LINKS.keys))
end

def write_links(links)
  atomic_write_json(LINKS_FILE, links)
  write_setting_remote("links", links)
end

def valid_http_url?(val)
  return true if val.empty?
  return false if val.length > 600

  uri = URI.parse(val)
  %w[http https].include?(uri.scheme&.downcase) && !uri.host.to_s.strip.empty?
rescue URI::InvalidURIError
  false
end

def read_site_config
  remote = read_setting_cached("site_config")
  return remote if remote.is_a?(Hash)

  read_json_file(CONFIG_FILE, {})
end

def write_site_config(cfg)
  atomic_write_json(CONFIG_FILE, cfg)
  write_setting_remote("site_config", cfg)
end

def read_enquiries
  remote = read_setting_cached("contact_enquiries")
  if remote.is_a?(Hash) && remote["items"].is_a?(Array)
    return remote["items"]
  end
  data = read_json_file(ENQUIRIES_FILE, [])
  data.is_a?(Array) ? data : []
end

def write_enquiries(items)
  trimmed = items.first(500)
  atomic_write_json(ENQUIRIES_FILE, trimmed)
  write_setting_remote("contact_enquiries", { "items" => trimmed })
end

def http_post_json(url_str, payload, headers = {})
  uri = URI.parse(url_str)
  http = Net::HTTP.new(uri.host, uri.port)
  http.use_ssl = uri.scheme == "https"
  http.open_timeout = 5
  http.read_timeout = 8
  req = Net::HTTP::Post.new(uri.request_uri)
  req["Accept-Encoding"] = "identity"
  req["Content-Type"] = "application/json"
  headers.each { |k, v| req[k] = v }
  req.body = JSON.generate(payload)
  http.request(req)
end

def deliver_contact_email(to_email:, enquiry:)
  subject = "[VULCAN '26 Enquiry] #{enquiry['subject']} — #{enquiry['fullName']}"
  body_text = [
    "New Contact Enquiry Received",
    "----------------------------",
    "Name: #{enquiry['fullName']}",
    "Email: #{enquiry['email']}",
    "Phone: #{enquiry['phone']}",
    "College / Organisation: #{enquiry['organisation']}",
    "Subject: #{enquiry['subject']}",
    "Submitted At: #{enquiry['createdAt']}",
    "",
    "Message:",
    enquiry["message"]
  ].join("\n")

  resend_key = ENV.fetch("RESEND_API_KEY", "").strip
  unless resend_key.empty?
    from_addr = ENV.fetch("CONTACT_FROM_EMAIL", "VULCAN Symposium <onboarding@resend.dev>").strip
    res = http_post_json(
      "https://api.resend.com/emails",
      {
        "from" => from_addr,
        "to" => [to_email],
        "reply_to" => enquiry["email"],
        "subject" => subject,
        "text" => body_text
      },
      { "Authorization" => "Bearer #{resend_key}" }
    )
    return [true, "resend", nil] if res.code.to_i.between?(200, 299)
    return [false, "resend", "Email service rejected request (HTTP #{res.code})."]
  end

  brevo_key = ENV.fetch("BREVO_API_KEY", "").strip
  unless brevo_key.empty?
    from_addr = brevo_sender_email(brevo_key, to_email)
    res = http_post_json(
      "https://api.brevo.com/v3/smtp/email",
      {
        "sender" => { "name" => "VULCAN Event Desk", "email" => from_addr },
        "to" => [{ "email" => to_email }],
        "replyTo" => { "email" => enquiry["email"], "name" => enquiry["fullName"] },
        "subject" => subject,
        "textContent" => body_text
      },
      { "api-key" => brevo_key }
    )
    return [true, "brevo", nil] if res.code.to_i.between?(200, 299)
    return [false, "brevo", brevo_error_reason(res)]
  end

  sendgrid_key = ENV.fetch("SENDGRID_API_KEY", "").strip
  unless sendgrid_key.empty?
    from_addr = ENV.fetch("CONTACT_FROM_EMAIL", to_email).strip
    res = http_post_json(
      "https://api.sendgrid.com/v3/mail/send",
      {
        "personalizations" => [{ "to" => [{ "email" => to_email }] }],
        "from" => { "email" => from_addr, "name" => "VULCAN Event Desk" },
        "reply_to" => { "email" => enquiry["email"], "name" => enquiry["fullName"] },
        "subject" => subject,
        "content" => [{ "type" => "text/plain", "value" => body_text }]
      },
      { "Authorization" => "Bearer #{sendgrid_key}" }
    )
    return [true, "sendgrid", nil] if res.code.to_i.between?(200, 299)
    return [false, "sendgrid", "Email service rejected request (HTTP #{res.code})."]
  end

  smtp_host = ENV.fetch("SMTP_HOST", "").strip
  if !smtp_host.empty? && defined?(Net::SMTP)
    smtp_port = Integer(ENV.fetch("SMTP_PORT", "587"))
    smtp_user = ENV.fetch("SMTP_USER", "").strip
    smtp_pass = ENV.fetch("SMTP_PASS", "").strip
    from_addr = ENV.fetch("CONTACT_FROM_EMAIL", smtp_user.empty? ? to_email : smtp_user).strip
    msg = "From: VULCAN Desk <#{from_addr}>\r\nTo: <#{to_email}>\r\nReply-To: <#{enquiry['email']}>\r\nSubject: #{subject}\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n#{body_text}"
    smtp = Net::SMTP.new(smtp_host, smtp_port)
    smtp.enable_starttls_auto
    smtp.start(ENV.fetch("SMTP_DOMAIN", "localhost"), smtp_user.empty? ? nil : smtp_user, smtp_pass.empty? ? nil : smtp_pass, :login) do |conn|
      conn.send_message(msg, from_addr, to_email)
    end
    return [true, "smtp", nil]
  end

  webhook_url = ENV.fetch("CONTACT_WEBHOOK_URL", "").strip
  unless webhook_url.empty?
    res = http_post_json(webhook_url, { "to" => to_email, "subject" => subject, "enquiry" => enquiry })
    return [true, "webhook", nil] if res.code.to_i.between?(200, 299)
    return [false, "webhook", "Notification webhook rejected request (HTTP #{res.code})."]
  end

  [false, nil, "Email delivery service is not configured. Set RESEND_API_KEY, BREVO_API_KEY, SENDGRID_API_KEY, SMTP_HOST, or CONTACT_WEBHOOK_URL in environment variables."]
rescue StandardError => e
  log_event("error", "contact_email_exception", { error_class: e.class.name })
  [false, nil, "Email delivery connection failed."]
end

def h_esc(val)
  CGI.escapeHTML(val.to_s)
end

def http_get_json(url_str, headers = {})
  uri = URI.parse(url_str)
  http = Net::HTTP.new(uri.host, uri.port)
  http.use_ssl = uri.scheme == "https"
  http.open_timeout = 4
  http.read_timeout = 6
  req = Net::HTTP::Get.new(uri.request_uri)
  req["Accept"] = "application/json"
  req["Accept-Encoding"] = "identity"
  headers.each { |k, v| req[k] = v }
  http.request(req)
end

BREVO_SENDER_MUTEX = Mutex.new
BREVO_SENDER_CACHE = { key_hash: nil, email: nil, expires_at: 0.0 }

def brevo_sender_email(brevo_key, fallback_email)
  explicit = ENV.fetch("CONTACT_FROM_EMAIL", "").strip
  return explicit unless explicit.empty?

  key_hash = Digest::SHA256.hexdigest(brevo_key)
  now = Process.clock_gettime(Process::CLOCK_MONOTONIC)
  BREVO_SENDER_MUTEX.synchronize do
    if BREVO_SENDER_CACHE[:key_hash] == key_hash && BREVO_SENDER_CACHE[:expires_at] > now && BREVO_SENDER_CACHE[:email]
      return BREVO_SENDER_CACHE[:email]
    end
  end

  res = http_get_json("https://api.brevo.com/v3/senders", { "api-key" => brevo_key })
  if res.code.to_i == 200
    parsed = JSON.parse(decode_http_body(res)) rescue {}
    senders = parsed.is_a?(Hash) && parsed["senders"].is_a?(Array) ? parsed["senders"] : []
    active = senders.find { |s| s.is_a?(Hash) && s["active"] && !s["email"].to_s.strip.empty? } ||
             senders.find { |s| s.is_a?(Hash) && !s["email"].to_s.strip.empty? }
    if active
      resolved = active["email"].to_s.strip
      BREVO_SENDER_MUTEX.synchronize do
        BREVO_SENDER_CACHE[:key_hash] = key_hash
        BREVO_SENDER_CACHE[:email] = resolved
        BREVO_SENDER_CACHE[:expires_at] = now + 600.0
      end
      return resolved
    end
  end
  fallback_email
rescue StandardError
  fallback_email
end

def brevo_error_reason(res)
  parsed = JSON.parse(decode_http_body(res)) rescue nil
  msg = parsed.is_a?(Hash) ? parsed["message"].to_s.strip : ""
  return "Brevo HTTP #{res.code}: #{msg}" unless msg.empty?

  "Brevo service returned HTTP #{res.code}."
end

def build_pass_qr_text(record)
  code = record["enrollmentId"].to_s
  exp_str = (Time.parse(record["expiresAt"].to_s).strftime("%d %b %Y") rescue record["expiresAt"].to_s[0, 10])
  [
    "VULCAN26 PASS",
    "ID: #{code}",
    "NAME: #{record['fullName'].to_s[0, 34]}",
    "EVENT: #{record['eventTitle'].to_s[0, 28]}",
    "TEAM: #{record['teamName'].to_s[0, 24]} (#{record['teamMembers']})",
    "VALID: #{exp_str}",
    "VERIFY: #{record['qrToken']}"
  ].join("\n")
end

def deliver_pass_email(record:, cfg:)
  to_email = record["email"].to_s.strip
  return [false, nil, "Missing participant email"] if to_email.empty?

  event_name = cfg.dig("site", "eventName").to_s.strip
  event_name = "VULCAN '26" if event_name.empty?
  venue = cfg.dig("site", "location").to_s.strip
  venue = "Main Auditorium" if venue.empty?
  dates = cfg.dig("site", "datesLabel").to_s.strip
  dates = "DEC 11–12, 2026" if dates.empty?

  code = record["enrollmentId"].to_s
  qr_token = record["qrToken"].to_s
  issued_str = (Time.parse(record["submittedAt"].to_s).strftime("%d %b %Y") rescue record["submittedAt"].to_s[0, 10])
  expires_str = (Time.parse(record["expiresAt"].to_s).strftime("%d %b %Y") rescue record["expiresAt"].to_s[0, 10])
  others = record["otherMembers"].is_a?(Array) ? record["otherMembers"] : []

  qr_pass_payload = build_pass_qr_text(record)
  qr_png_bin = QrPng.encode_png(qr_pass_payload, target_px: 360)
  qr_b64 = Base64.strict_encode64(qr_png_bin)
  filename = "VULCAN26-PASS-#{code}.png"
  subject = "[CLASSIFIED] #{event_name} Pass #{code} — #{record['eventTitle']}"

  members_txt = others.each_with_index.map do |m, i|
    "  M#{i + 2}: #{m['fullName']} | #{m['department']} (#{m['year']}) | #{m['phone']}"
  end.join("\n")

  body_text = [
    "CLASSIFIED // #{event_name} ARENA ENTRY PASS",
    "------------------------------------------------------------",
    "PASS ID   : #{code}",
    "NAME      : #{record['fullName']}",
    "EVENT     : #{record['eventTitle']}",
    "TEAM      : #{record['teamName']} (#{record['teamMembers']} Member(s))",
    "DEPT/YEAR : #{record['department']} · #{record['year']}",
    "VENUE     : #{venue} (#{dates})",
    "VALIDITY  : #{issued_str} -> #{expires_str} (10 DAYS)",
    members_txt.empty? ? nil : "MEMBERS:\n#{members_txt}",
    "",
    "Present the attached QR Pass at the venue gate."
  ].compact.join("\n")

  members_html = if others.empty?
                   ""
                 else
                   rows = others.each_with_index.map do |m, i|
                     "<tr><td style='padding:5px 8px;border-bottom:1px solid #ddd;font-family:monospace;font-size:11px;color:#555;'>M#{i + 2}</td><td style='padding:5px 8px;border-bottom:1px solid #ddd;font-size:12px;'>#{h_esc(m['fullName'])} · #{h_esc(m['department'])} (#{h_esc(m['year'])})</td></tr>"
                   end.join
                   "<table width='100%' cellpadding='0' cellspacing='0' style='margin-top:12px;border:1px solid #080808;background:#ffffff;'>#{rows}</table>"
                 end

  html_body = <<~HTML
    <div style="font-family:'Courier New',Courier,monospace;max-width:560px;margin:0 auto;background:#F2F0E9;color:#080808;border:2px solid #080808;">
      <div style="background:#080808;color:#F2F0E9;padding:16px 20px;border-bottom:4px solid #8F1717;">
        <div style="font-size:10px;letter-spacing:3px;color:#8F1717;font-weight:bold;">CLASSIFIED // #{h_esc(event_name)} CLEARANCE</div>
        <div style="margin-top:4px;font-size:24px;font-weight:bold;letter-spacing:2px;">PASS #{h_esc(code)}</div>
      </div>
      <div style="padding:18px 20px;">
        <div style="text-align:center;background:#ffffff;border:2px solid #080808;padding:16px;margin-bottom:16px;">
          <img src="cid:vulcan-qr" alt="10-Day Arena QR Pass" width="280" height="280" style="display:block;margin:0 auto;max-width:100%;height:auto;" />
          <div style="margin-top:10px;font-size:11px;letter-spacing:2px;color:#080808;font-weight:bold;">GATE SCAN QR · VALID 10 DAYS</div>
        </div>
        <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #080808;background:#ffffff;font-size:12px;">
          <tr><td style="padding:7px 10px;border-bottom:1px solid #e5e2d9;color:#555;width:34%;">PARTICIPANT</td><td style="padding:7px 10px;border-bottom:1px solid #e5e2d9;"><strong>#{h_esc(record['fullName'])}</strong></td></tr>
          <tr><td style="padding:7px 10px;border-bottom:1px solid #e5e2d9;color:#555;">EVENT</td><td style="padding:7px 10px;border-bottom:1px solid #e5e2d9;"><strong>#{h_esc(record['eventTitle'])}</strong></td></tr>
          <tr><td style="padding:7px 10px;border-bottom:1px solid #e5e2d9;color:#555;">TEAM</td><td style="padding:7px 10px;border-bottom:1px solid #e5e2d9;">#{h_esc(record['teamName'])} (#{h_esc(record['teamMembers'])})</td></tr>
          <tr><td style="padding:7px 10px;border-bottom:1px solid #e5e2d9;color:#555;">DEPT / YEAR</td><td style="padding:7px 10px;border-bottom:1px solid #e5e2d9;">#{h_esc(record['department'])} · #{h_esc(record['year'])}</td></tr>
          <tr><td style="padding:7px 10px;border-bottom:1px solid #e5e2d9;color:#555;">VENUE</td><td style="padding:7px 10px;border-bottom:1px solid #e5e2d9;">#{h_esc(venue)} · #{h_esc(dates)}</td></tr>
          <tr><td style="padding:7px 10px;color:#555;">EXPIRES</td><td style="padding:7px 10px;color:#8F1717;font-weight:bold;">#{h_esc(expires_str)} (10 DAYS)</td></tr>
        </table>
        #{members_html}
      </div>
    </div>
  HTML

  resend_key = ENV.fetch("RESEND_API_KEY", "").strip
  unless resend_key.empty?
    from_addr = ENV.fetch("CONTACT_FROM_EMAIL", "#{event_name} <onboarding@resend.dev>").strip
    res = http_post_json(
      "https://api.resend.com/emails",
      {
        "from" => from_addr,
        "to" => [to_email],
        "subject" => subject,
        "text" => body_text,
        "html" => html_body,
        "attachments" => [
          { "filename" => filename, "content" => qr_b64, "content_id" => "vulcan-qr" }
        ]
      },
      { "Authorization" => "Bearer #{resend_key}" }
    )
    return [true, "resend", nil] if res.code.to_i.between?(200, 299)
    return [false, "resend", "Email service returned HTTP #{res.code}."]
  end

  brevo_key = ENV.fetch("BREVO_API_KEY", "").strip
  unless brevo_key.empty?
    fallback_from = (cfg.dig("contact", "receivingEmail") || "contact@vulcan26.org").to_s.strip
    from_addr = brevo_sender_email(brevo_key, fallback_from)
    public_origin = EXTRA_ORIGINS.find { |o| o.start_with?("https://") }.to_s
    qr_block_html = if !public_origin.empty?
                      qr_img_url = "#{public_origin.chomp('/')}/api/pass-qr?token=#{CGI.escape(qr_token)}"
                      "<img src='#{h_esc(qr_img_url)}' alt='10-Day Arena QR Pass' width='280' height='280' style='display:block;margin:0 auto;max-width:100%;height:auto;' />"
                    else
                      "<img src='cid:#{h_esc(filename)}' alt='10-Day Arena QR Pass' width='280' height='280' style='display:block;margin:0 auto;max-width:100%;height:auto;' />"
                    end
    brevo_html = html_body.sub(
      '<img src="cid:vulcan-qr" alt="10-Day Arena QR Pass" width="280" height="280" style="display:block;margin:0 auto;max-width:100%;height:auto;" />',
      qr_block_html
    )
    res = http_post_json(
      "https://api.brevo.com/v3/smtp/email",
      {
        "sender" => { "name" => event_name, "email" => from_addr },
        "to" => [{ "email" => to_email, "name" => record["fullName"] }],
        "subject" => subject,
        "textContent" => body_text,
        "htmlContent" => brevo_html,
        "attachment" => [{ "name" => filename, "content" => qr_b64 }]
      },
      { "api-key" => brevo_key }
    )
    return [true, "brevo", nil] if res.code.to_i.between?(200, 299)
    return [false, "brevo", brevo_error_reason(res)]
  end

  sendgrid_key = ENV.fetch("SENDGRID_API_KEY", "").strip
  unless sendgrid_key.empty?
    from_addr = ENV.fetch("CONTACT_FROM_EMAIL", cfg.dig("contact", "receivingEmail") || "contact@vulcan26.org").strip
    res = http_post_json(
      "https://api.sendgrid.com/v3/mail/send",
      {
        "personalizations" => [{ "to" => [{ "email" => to_email, "name" => record["fullName"] }] }],
        "from" => { "email" => from_addr, "name" => event_name },
        "subject" => subject,
        "content" => [
          { "type" => "text/plain", "value" => body_text },
          { "type" => "text/html", "value" => html_body }
        ],
        "attachments" => [
          { "filename" => filename, "type" => "image/png", "content" => qr_b64, "disposition" => "inline", "content_id" => "vulcan-qr" }
        ]
      },
      { "Authorization" => "Bearer #{sendgrid_key}" }
    )
    return [true, "sendgrid", nil] if res.code.to_i.between?(200, 299)
    return [false, "sendgrid", "Email service returned HTTP #{res.code}."]
  end

  smtp_host = ENV.fetch("SMTP_HOST", "").strip
  if !smtp_host.empty? && defined?(Net::SMTP)
    smtp_port = Integer(ENV.fetch("SMTP_PORT", "587"))
    smtp_user = ENV.fetch("SMTP_USER", "").strip
    smtp_pass = ENV.fetch("SMTP_PASS", "").strip
    from_addr = ENV.fetch("CONTACT_FROM_EMAIL", smtp_user.empty? ? "noreply@vulcan26.org" : smtp_user).strip
    boundary = "VULCAN26_#{SecureRandom.hex(12)}"
    wrapped_b64 = qr_b64.scan(/.{1,76}/).join("\r\n")
    mime_msg = [
      "From: #{event_name} <#{from_addr}>",
      "To: <#{to_email}>",
      "Subject: #{subject}",
      "MIME-Version: 1.0",
      "Content-Type: multipart/related; boundary=\"#{boundary}\"",
      "",
      "--#{boundary}",
      "Content-Type: text/html; charset=UTF-8",
      "Content-Transfer-Encoding: 8bit",
      "",
      html_body,
      "",
      "--#{boundary}",
      "Content-Type: image/png; name=\"#{filename}\"",
      "Content-Transfer-Encoding: base64",
      "Content-ID: <vulcan-qr>",
      "Content-Disposition: inline; filename=\"#{filename}\"",
      "",
      wrapped_b64,
      "",
      "--#{boundary}--"
    ].join("\r\n")

    smtp = Net::SMTP.new(smtp_host, smtp_port)
    smtp.enable_starttls_auto
    smtp.start(ENV.fetch("SMTP_DOMAIN", "localhost"), smtp_user.empty? ? nil : smtp_user, smtp_pass.empty? ? nil : smtp_pass, :login) do |conn|
      conn.send_message(mime_msg, from_addr, to_email)
    end
    return [true, "smtp", nil]
  end

  webhook_url = ENV.fetch("PASS_EMAIL_WEBHOOK_URL", ENV.fetch("CONTACT_WEBHOOK_URL", "")).strip
  unless webhook_url.empty?
    res = http_post_json(webhook_url, {
      "type" => "arena_pass",
      "to" => to_email,
      "subject" => subject,
      "record" => record,
      "qrPngBase64" => qr_b64
    })
    return [true, "webhook", nil] if res.code.to_i.between?(200, 299)
    return [false, "webhook", "Webhook returned HTTP #{res.code}."]
  end

  [false, nil, "Set RESEND_API_KEY, BREVO_API_KEY, SENDGRID_API_KEY, or SMTP_HOST in .env to auto-email QR passes."]
rescue StandardError => e
  log_event("error", "pass_email_exception", { error_class: e.class.name })
  [false, nil, "Failed to send pass email."]
end

def active_event_map
  cfg = CONFIG_MUTEX.synchronize { read_site_config }
  items = cfg["events"]
  if items.is_a?(Array) && !items.empty?
    map = {}
    items.each do |ev|
      next unless ev.is_a?(Hash) && ev["id"].is_a?(String) && ev["title"].is_a?(String)

      map[ev["id"]] = ev["title"]
    end
    return map unless map.empty?
  end
  EVENT_ALLOWLIST
end

def event_team_bounds(event_id)
  cfg = CONFIG_MUTEX.synchronize { read_site_config }
  items = cfg["events"]
  if items.is_a?(Array)
    ev = items.find { |x| x.is_a?(Hash) && x["id"].to_s == event_id }
    if ev && ev["teamSize"].is_a?(String)
      nums = ev["teamSize"].scan(/\d+/).map(&:to_i).select { |n| n.between?(1, 10) }
      return [nums.first, nums.first] if nums.length == 1
      return [nums.min, nums.max] if nums.length >= 2
      return [1, 1] if ev["teamSize"].downcase.include?("solo")
    end
  end
  EVENT_DEFAULT_TEAM_BOUNDS[event_id] || [1, 4]
end

def default_college_name
  cfg = CONFIG_MUTEX.synchronize { read_site_config }
  name = cfg.dig("site", "collegeName").to_s.strip
  name.empty? ? "Host Campus" : name[0, 140]
end

def sanitize_config_node(node, depth = 0)
  return nil if depth > 6

  case node
  when Hash
    out = {}
    node.each do |k, v|
      ks = k.to_s
      next if FORBIDDEN_KEYS.include?(ks) || ks.length > 64

      out[ks] = sanitize_config_node(v, depth + 1)
    end
    out
  when Array
    node.first(60).map { |item| sanitize_config_node(item, depth + 1) }
  when String
    cleaned = node.encode("UTF-8", invalid: :replace, undef: :replace, replace: "").gsub(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/, "")
    if cleaned.match?(/\Adata:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+\/=]+\z/)
      cleaned[0, 220_000]
    else
      cleaned[0, 1800]
    end
  when Integer, Float, TrueClass, FalseClass, NilClass
    node
  else
    nil
  end
end

# -----------------------------------------------------------------------------
# Session Management (HttpOnly Cookie + CSRF + TTL + Max Size Cap)
# -----------------------------------------------------------------------------
def prune_sessions_locked(now)
  ACTIVE_SESSIONS.delete_if { |_tok, meta| meta[:expires_at] <= now }
  while ACTIVE_SESSIONS.size >= MAX_ACTIVE_SESSIONS
    oldest_key, = ACTIVE_SESSIONS.min_by { |_k, v| v[:expires_at] }
    break unless oldest_key

    ACTIVE_SESSIONS.delete(oldest_key)
  end
end

def create_admin_session
  token = SecureRandom.hex(32)
  csrf = SecureRandom.hex(16)
  now = Time.now.to_i
  SESSION_MUTEX.synchronize do
    prune_sessions_locked(now)
    ACTIVE_SESSIONS[token] = { csrf: csrf, expires_at: now + SESSION_TTL_SECONDS }
  end
  [token, csrf]
end

def extract_session_token(req)
  cookie_obj = req.cookies.find { |c| c.name == "vulcan_admin_session" }
  return cookie_obj.value.to_s if cookie_obj && !cookie_obj.value.to_s.empty?

  ""
end

def authorized_admin?(req, require_csrf: false)
  token = extract_session_token(req)
  return false if token.empty?

  now = Time.now.to_i
  session = SESSION_MUTEX.synchronize do
    prune_sessions_locked(now)
    ACTIVE_SESSIONS[token]
  end
  return false unless session

  if require_csrf
    csrf_hdr = req["X-CSRF-Token"].to_s
    return false unless constant_time_equal?(csrf_hdr, session[:csrf])
  end

  if rate_limited?("admin_session:#{token[0, 16]}", limit: 120, window_sec: 60)
    return false
  end

  true
end

def session_cookie_attrs(req, max_age:)
  secure_flag = req["X-Forwarded-Proto"].to_s.downcase == "https" || req.ssl? ? "; Secure" : ""
  "Path=/; HttpOnly; SameSite=Strict; Max-Age=#{max_age}#{secure_flag}"
end

# -----------------------------------------------------------------------------
# WEBrick Server Setup & Hardened Routes
# -----------------------------------------------------------------------------
server = WEBrick::HTTPServer.new(
  Port: PORT,
  MaxClients: 64,
  RequestTimeout: 15,
  Logger: WEBrick::Log.new($stderr, WEBrick::Log::WARN),
  AccessLog: []
)

# Health Liveness Probe (/healthz & /health)
health_handler = proc do |req, res|
  with_concurrency_and_errors(req, res) do
    ip = client_ip(req)
    if rate_limited?("health:#{ip}", limit: 120, window_sec: 60)
      next json_response(req, res, 429, { ok: false, error: "Rate limit exceeded" })
    end
    json_response(req, res, 200, { ok: true, status: "alive", circuitBreakerOpen: circuit_open? })
  end
end

server.mount_proc "/healthz", &health_handler
server.mount_proc "/health", &health_handler

# Readiness Probe (Verifies data directory / Supabase connectivity)
server.mount_proc "/readyz" do |req, res|
  with_concurrency_and_errors(req, res) do
    ip = client_ip(req)
    if rate_limited?("health:#{ip}", limit: 60, window_sec: 60)
      next json_response(req, res, 429, { ok: false, error: "Rate limit exceeded" })
    end
    ready = File.writable?(ROOT_DIR) && (!File.exist?(DATA_FILE) || File.writable?(DATA_FILE))
    sb_status = supabase_connection_status
    if ready
      json_response(req, res, 200, { ok: true, status: "ready", supabase: sb_status, circuitBreakerOpen: circuit_open? })
    else
      json_response(req, res, 503, { ok: false, status: "not_ready", supabase: sb_status })
    end
  end
end

# Public Student Enrollment Endpoint
server.mount_proc "/api/enroll" do |req, res|
  with_concurrency_and_errors(req, res) do
    unless req.request_method == "POST"
      next json_response(req, res, 405, { ok: false, error: "Method not allowed" })
    end

    ip = client_ip(req)
    if rate_limited?("enroll:#{ip}", limit: 12, window_sec: 60)
      next json_response(req, res, 429, { ok: false, error: "Too many enrollment attempts. Wait a minute." })
    end

    allowed_keys = %w[fullName email phone college department year eventId eventTitle teamName teamMembers otherMembers]
    body, err_msg, err_code = parse_strict_json(req, allowed_keys: allowed_keys)
    next json_response(req, res, err_code, { ok: false, error: err_msg }) if err_msg

    full_name = sanitize_text(body["fullName"], 100)
    email = sanitize_text(body["email"], 120)&.downcase
    phone = sanitize_text(body["phone"], 24)
    college = sanitize_text(body["college"], 140) || default_college_name
    department = sanitize_text(body["department"], 100)
    year = sanitize_text(body["year"], 30)
    event_id = sanitize_text(body["eventId"], 40)
    team_name = sanitize_text(body["teamName"], 80)

    event_map = active_event_map
    min_team, max_team = event_id ? event_team_bounds(event_id) : [1, 4]
    raw_tm = sanitize_text(body["teamMembers"], 4)
    raw_tm = min_team.to_s if (!raw_tm || raw_tm.empty?) && min_team == max_team
    team_members = raw_tm

    errors = []
    errors << "fullName" unless full_name && full_name.length >= 2
    errors << "email" unless email && email.match?(/\A[^@\s]+@[^@\s]+\.[^@\s]+\z/)
    errors << "phone" unless phone && phone.match?(/\A[+\d\s()-]{7,20}\z/)
    errors << "department" unless department && department.length >= 2
    errors << "year" unless year && YEAR_ALLOWLIST.include?(year)
    errors << "eventId" unless event_id && event_map.key?(event_id)
    errors << "teamName" unless team_name && team_name.length >= 2

    team_count = team_members.to_i
    unless team_members && team_members.match?(/\A\d+\z/) && team_count.between?(min_team, max_team) && team_count.between?(1, 6)
      errors << "teamMembers"
    end

    sanitized_other_members = []
    if errors.empty? && team_count > 1
      raw_others = body["otherMembers"]
      if !raw_others.is_a?(Array) || raw_others.length != (team_count - 1)
        errors << "otherMembers"
      else
        raw_others.each_with_index do |m, idx|
          unless m.is_a?(Hash) && (m.keys.map(&:to_s) - %w[fullName department year phone]).empty?
            errors << "member#{idx + 2}"
            next
          end
          m_name = sanitize_text(m["fullName"], 100)
          m_dept = sanitize_text(m["department"], 100)
          m_year = sanitize_text(m["year"], 30)
          m_phone = sanitize_text(m["phone"], 24)
          ok_m = m_name && m_name.length >= 2 &&
                 m_dept && m_dept.length >= 2 &&
                 m_year && YEAR_ALLOWLIST.include?(m_year) &&
                 m_phone && m_phone.match?(/\A[+\d\s()-]{7,20}\z/)
          if ok_m
            sanitized_other_members << {
              "fullName" => m_name,
              "department" => m_dept,
              "year" => m_year,
              "phone" => m_phone
            }
          else
            errors << "member#{idx + 2}"
          end
        end
      end
    end

    unless errors.empty?
      next json_response(req, res, 400, { ok: false, error: "Invalid or incomplete fields: #{errors.join(', ')}" })
    end

    record = nil
    capacity_full = false
    STORE_MUTEX.synchronize do
      list = read_enrollments
      if list.length >= MAX_STORED_ENROLLMENTS
        capacity_full = true
      else
        existing_ids = list.each_with_object({}) { |r, h| h[r["enrollmentId"].to_s] = true }
        code = nil
        64.times do
          cand = format("VL26-%04d", SecureRandom.random_number(9000) + 1000)
          unless existing_ids[cand]
            code = cand
            break
          end
        end
        code ||= format("VL26-%06d", SecureRandom.random_number(900_000) + 100_000)
        now_time = Time.now.utc
        exp_time = now_time + PASS_TTL_SECONDS
        qr_token = build_qr_token(code, exp_time.to_i)
        record = {
          "enrollmentId" => code,
          "fullName" => full_name,
          "email" => email,
          "phone" => phone,
          "college" => college,
          "department" => department,
          "year" => year,
          "eventId" => event_id,
          "eventTitle" => event_map[event_id],
          "teamName" => team_name,
          "teamMembers" => team_members,
          "otherMembers" => sanitized_other_members,
          "status" => "Enrolled",
          "submittedAt" => now_time.iso8601,
          "expiresAt" => exp_time.iso8601,
          "qrToken" => qr_token
        }
        list.unshift(record)
        write_enrollments(list)
        upsert_enrollment_supabase(record)
      end
    end

    if capacity_full
      next json_response(req, res, 503, { ok: false, error: "Enrollment capacity reached" })
    end

    cfg_snapshot = CONFIG_MUTEX.synchronize { read_site_config }
    email_sent, email_provider, email_err = deliver_pass_email(record: record, cfg: cfg_snapshot)
    sync_excel_webhook(record)
    log_event("info", "student_enrolled", {
      enrollment_id: record["enrollmentId"],
      event_id: event_id,
      pass_email_sent: email_sent,
      provider: email_provider.to_s
    })
    json_response(req, res, 201, {
      ok: true,
      enrollment: record,
      passEmail: {
        sent: email_sent,
        provider: email_provider.to_s,
        reason: email_err.to_s
      }
    })
  end
end

# Signed 10-Day QR Code PNG Endpoint (/api/pass-qr?token=...)
server.mount_proc "/api/pass-qr" do |req, res|
  with_concurrency_and_errors(req, res) do
    unless %w[GET HEAD].include?(req.request_method)
      next json_response(req, res, 405, { ok: false, error: "Method not allowed" })
    end

    ip = client_ip(req)
    if rate_limited?("pass_qr:#{ip}", limit: 60, window_sec: 60)
      next json_response(req, res, 429, { ok: false, error: "Too many QR image requests." })
    end

    tok = req.query["token"].to_s.strip
    unless valid_signed_qr_token?(tok)
      res.status = 403
      apply_security_headers(res)
      res.body = "Invalid or expired pass token"
      next
    end

    qr_payload = tok
    if (pm = tok.match(/\AVULCAN26\|(VL26-\d{4,6})\|/))
      found = STORE_MUTEX.synchronize { read_enrollments.find { |r| r["enrollmentId"] == pm[1] } }
      qr_payload = build_pass_qr_text(found) if found
    end
    png = QrPng.encode_png(qr_payload, target_px: 360)
    res.status = 200
    res["Content-Type"] = "image/png"
    res["Cache-Control"] = "private, max-age=3600"
    apply_security_headers(res)
    res.body = req.request_method == "HEAD" ? "" : png
  end
end

# Admin Login Endpoint (Strict Rate Limit + Constant-Time Check + HttpOnly Cookie)
server.mount_proc "/api/admin/login" do |req, res|
  with_concurrency_and_errors(req, res) do
    unless req.request_method == "POST"
      next json_response(req, res, 405, { ok: false, error: "Method not allowed" })
    end

    ip = client_ip(req)
    if rate_limited?("admin_login_1m:#{ip}", limit: 5, window_sec: 60) ||
       rate_limited?("admin_login_15m:#{ip}", limit: 15, window_sec: 900)
      next json_response(req, res, 429, { ok: false, error: "Too many login attempts. Try again shortly." })
    end

    body, err_msg, err_code = parse_strict_json(req, allowed_keys: %w[passcode])
    next json_response(req, res, err_code, { ok: false, error: err_msg }) if err_msg

    pass = body["passcode"].is_a?(String) ? body["passcode"] : ""
    if pass.bytesize > 128 || !constant_time_equal?(pass, ADMIN_PASSCODE)
      log_event("warn", "admin_login_failed", { ip: ip })
      next json_response(req, res, 401, { ok: false, error: "Invalid organizer passcode." })
    end

    token, csrf = create_admin_session
    res["Set-Cookie"] = "vulcan_admin_session=#{token}; #{session_cookie_attrs(req, max_age: SESSION_TTL_SECONDS)}"
    log_event("info", "admin_login_success", { ip: ip })
    json_response(req, res, 200, { ok: true, csrfToken: csrf })
  end
end

# Admin Session Check Endpoint
server.mount_proc "/api/admin/session" do |req, res|
  with_concurrency_and_errors(req, res) do
    unless req.request_method == "GET"
      next json_response(req, res, 405, { ok: false, error: "Method not allowed" })
    end

    ip = client_ip(req)
    if rate_limited?("admin_api:#{ip}", limit: 120, window_sec: 60)
      next json_response(req, res, 429, { ok: false, error: "Rate limit exceeded" })
    end

    token = extract_session_token(req)
    now = Time.now.to_i
    session = SESSION_MUTEX.synchronize do
      prune_sessions_locked(now)
      ACTIVE_SESSIONS[token]
    end
    unless session
      next json_response(req, res, 401, { ok: false, error: "Unauthorized" })
    end

    json_response(req, res, 200, { ok: true, csrfToken: session[:csrf] })
  end
end

# Admin Logout Endpoint (Revokes Server Session + Clears Cookie)
server.mount_proc "/api/admin/logout" do |req, res|
  with_concurrency_and_errors(req, res) do
    unless req.request_method == "POST"
      next json_response(req, res, 405, { ok: false, error: "Method not allowed" })
    end

    if authorized_admin?(req, require_csrf: true)
      token = extract_session_token(req)
      SESSION_MUTEX.synchronize { ACTIVE_SESSIONS.delete(token) }
    end
    res["Set-Cookie"] = "vulcan_admin_session=; #{session_cookie_attrs(req, max_age: 0)}"
    json_response(req, res, 200, { ok: true })
  end
end

# Protected Admin Enrollments Servlet (GET with Pagination, PATCH, DELETE + CSRF)
class AdminEnrollmentsServlet < WEBrick::HTTPServlet::AbstractServlet
  def do_OPTIONS(req, res)
    with_concurrency_and_errors(req, res) {}
  end

  def do_GET(req, res)
    with_concurrency_and_errors(req, res) do
      ip = client_ip(req)
      if rate_limited?("admin_api:#{ip}", limit: 120, window_sec: 60)
        return json_response(req, res, 429, { ok: false, error: "Rate limit exceeded" })
      end
      return json_response(req, res, 401, { ok: false, error: "Unauthorized" }) unless authorized_admin?(req)

      params = WEBrick::HTTPUtils.parse_query(req.query_string.to_s)
      page = [[params["page"].to_i, 1].max, 1000].min
      limit = params["limit"].to_i
      limit = 200 if limit <= 0
      limit = [limit, 500].min

      all = STORE_MUTEX.synchronize { read_enrollments }
      total = all.length
      offset = (page - 1) * limit
      slice = all.slice(offset, limit) || []

      json_response(req, res, 200, {
        ok: true,
        enrollments: slice,
        pagination: { page: page, limit: limit, total: total }
      })
    end
  end

  def do_PATCH(req, res)
    with_concurrency_and_errors(req, res) do
      ip = client_ip(req)
      if rate_limited?("admin_api:#{ip}", limit: 120, window_sec: 60)
        return json_response(req, res, 429, { ok: false, error: "Rate limit exceeded" })
      end
      unless authorized_admin?(req, require_csrf: true)
        return json_response(req, res, 401, { ok: false, error: "Unauthorized" })
      end

      body, err_msg, err_code = parse_strict_json(req, allowed_keys: %w[enrollmentId status])
      return json_response(req, res, err_code, { ok: false, error: err_msg }) if err_msg

      id = sanitize_text(body["enrollmentId"], 20)
      status = sanitize_text(body["status"], 24)
      unless id && id.match?(/\AVL26-\d{4,6}\z/) && status && STATUS_ALLOWLIST.include?(status)
        return json_response(req, res, 400, { ok: false, error: "Invalid enrollmentId or status" })
      end

      updated = nil
      STORE_MUTEX.synchronize do
        list = read_enrollments
        item = list.find { |r| r["enrollmentId"] == id }
        if item
          item["status"] = status
          updated = item
          write_enrollments(list)
          upsert_enrollment_supabase(updated)
        end
      end

      if updated
        log_event("info", "enrollment_status_updated", { enrollment_id: id, status: status })
        json_response(req, res, 200, { ok: true, enrollment: updated })
      else
        json_response(req, res, 404, { ok: false, error: "Enrollment not found" })
      end
    end
  end

  def do_DELETE(req, res)
    with_concurrency_and_errors(req, res) do
      ip = client_ip(req)
      if rate_limited?("admin_api:#{ip}", limit: 120, window_sec: 60)
        return json_response(req, res, 429, { ok: false, error: "Rate limit exceeded" })
      end
      unless authorized_admin?(req, require_csrf: true)
        return json_response(req, res, 401, { ok: false, error: "Unauthorized" })
      end

      params = WEBrick::HTTPUtils.parse_query(req.query_string.to_s)
      id = sanitize_text(params["id"], 20)
      unless id && id.match?(/\AVL26-\d{4,6}\z/)
        return json_response(req, res, 400, { ok: false, error: "Invalid enrollment id" })
      end

      removed = false
      STORE_MUTEX.synchronize do
        list = read_enrollments
        before = list.length
        list.reject! { |r| r["enrollmentId"] == id }
        removed = list.length < before
        if removed
          write_enrollments(list)
          delete_enrollment_supabase(id)
        end
      end

      if removed
        log_event("info", "enrollment_deleted", { enrollment_id: id })
        json_response(req, res, 200, { ok: true })
      else
        json_response(req, res, 404, { ok: false, error: "Enrollment not found" })
      end
    end
  end
end

server.mount "/api/admin/enrollments", AdminEnrollmentsServlet

# Protected Venue Gate QR Verification & Auto Check-In Endpoint
server.mount_proc "/api/admin/verify-qr" do |req, res|
  with_concurrency_and_errors(req, res) do
    unless req.request_method == "POST"
      next json_response(req, res, 405, { ok: false, error: "Method not allowed" })
    end

    ip = client_ip(req)
    if rate_limited?("admin_api:#{ip}", limit: 180, window_sec: 60)
      next json_response(req, res, 429, { ok: false, error: "Rate limit exceeded" })
    end

    unless authorized_admin?(req, require_csrf: true)
      next json_response(req, res, 401, { ok: false, error: "Unauthorized" })
    end

    body, err_msg, err_code = parse_strict_json(req, allowed_keys: %w[qrData autoCheckIn])
    next json_response(req, res, err_code, { ok: false, error: err_msg }) if err_msg

    qr_raw = sanitize_text(body["qrData"], 360)
    auto_check_in = body["autoCheckIn"] != false
    unless qr_raw
      next json_response(req, res, 400, { ok: false, verdict: "invalid", error: "QR payload is empty." })
    end

    target_id = nil
    token_exp = nil

    if (m = qr_raw.match(/VULCAN26\|(VL26-\d{4,6})\|(\d{9,12})\|([a-f0-9]{24})/i))
      target_id = m[1].upcase
      token_exp = m[2].to_i
      sig = m[3].downcase
      expected_sig = compute_pass_hmac(target_id, token_exp)
      unless constant_time_equal?(sig, expected_sig)
        log_event("warn", "qr_forged_signature", { enrollment_id: target_id })
        next json_response(req, res, 403, { ok: false, verdict: "invalid", error: "INVALID TICKET SIGNATURE — Possible tampered QR." })
      end
      if Time.now.utc.to_i > token_exp
        log_event("info", "qr_expired", { enrollment_id: target_id })
        next json_response(req, res, 403, { ok: false, verdict: "expired", error: "TICKET EXPIRED — 10-day validity window has ended." })
      end
    elsif (m_id = qr_raw.upcase.match(/(VL26-\d{4,6})/))
      target_id = m_id[1]
    else
      next json_response(req, res, 400, { ok: false, verdict: "invalid", error: "Unrecognized QR format." })
    end

    result_verdict = nil
    result_record = nil
    expired_flag = false

    STORE_MUTEX.synchronize do
      list = read_enrollments
      item = list.find { |r| r["enrollmentId"] == target_id }
      if item
        exp_iso = item["expiresAt"]
        if exp_iso && !exp_iso.to_s.empty?
          begin
            if Time.now.utc > Time.parse(exp_iso.to_s)
              expired_flag = true
            end
          rescue ArgumentError
            # Fallback to token_exp already checked
          end
        end

        unless expired_flag
          if item["status"] == "Checked In"
            result_verdict = "already_checked_in"
          elsif auto_check_in
            item["status"] = "Checked In"
            item["checkedInAt"] = Time.now.utc.iso8601
            write_enrollments(list)
            upsert_enrollment_supabase(item)
            result_verdict = "granted"
          else
            result_verdict = "valid_pending_checkin"
          end
          result_record = item
        end
      end
    end

    if expired_flag
      next json_response(req, res, 403, { ok: false, verdict: "expired", error: "TICKET EXPIRED — 10-day pass validity elapsed." })
    end

    unless result_record
      next json_response(req, res, 404, { ok: false, verdict: "not_found", error: "No registration found for #{target_id}." })
    end

    log_event("info", "qr_verified", { enrollment_id: target_id, verdict: result_verdict })
    msg = case result_verdict
          when "granted" then "VERIFIED & CHECKED IN — Entry Granted"
          when "already_checked_in" then "ALREADY CHECKED IN — Duplicate Scan Alert"
          else "VALID ARENA PASS — Ready for Check-In"
          end
    json_response(req, res, 200, { ok: true, verdict: result_verdict, message: msg, enrollment: result_record })
  end
end

# Public Contact & Social Links Endpoint (Read-Only + Rate Limited)
server.mount_proc "/api/links" do |req, res|
  with_concurrency_and_errors(req, res) do
    unless req.request_method == "GET"
      next json_response(req, res, 405, { ok: false, error: "Method not allowed" })
    end

    ip = client_ip(req)
    if rate_limited?("public_read:#{ip}", limit: 60, window_sec: 60)
      next json_response(req, res, 429, { ok: false, error: "Too many requests" })
    end

    links = LINKS_MUTEX.synchronize { read_links }
    json_response(req, res, 200, { ok: true, links: links })
  end
end

# Protected Admin Contact & Social Links Management
server.mount_proc "/api/admin/links" do |req, res|
  with_concurrency_and_errors(req, res) do
    ip = client_ip(req)
    if rate_limited?("admin_api:#{ip}", limit: 120, window_sec: 60)
      next json_response(req, res, 429, { ok: false, error: "Rate limit exceeded" })
    end

    case req.request_method
    when "GET"
      unless authorized_admin?(req)
        next json_response(req, res, 401, { ok: false, error: "Unauthorized" })
      end
      links = LINKS_MUTEX.synchronize { read_links }
      json_response(req, res, 200, { ok: true, links: links })
    when "POST"
      unless authorized_admin?(req, require_csrf: true)
        next json_response(req, res, 401, { ok: false, error: "Unauthorized" })
      end

      body, err_msg, err_code = parse_strict_json(req, allowed_keys: DEFAULT_LINKS.keys)
      next json_response(req, res, err_code, { ok: false, error: err_msg }) if err_msg

      updated = {}
      errors = []

      email_raw = body.key?("contactEmail") ? body["contactEmail"] : nil
      if email_raw.nil? || !email_raw.is_a?(String)
        errors << "contactEmail"
      else
        cleaned_email = email_raw.encode("UTF-8", invalid: :replace, undef: :replace, replace: "").gsub(/[\x00-\x1F\x7F]/, "").strip
        if !cleaned_email.empty? && (!cleaned_email.match?(/\A[^@\s]+@[^@\s]+\.[^@\s]+\z/) || cleaned_email.length > 120)
          errors << "contactEmail"
        else
          updated["contactEmail"] = cleaned_email
        end
      end

      %w[instagram linkedin youtube facebook collegeWebsite registrationUrl googleMaps github x].each do |key|
        raw = body.key?(key) ? body[key] : ""
        unless raw.is_a?(String)
          errors << key
          next
        end
        cleaned = raw.encode("UTF-8", invalid: :replace, undef: :replace, replace: "").gsub(/[\x00-\x1F\x7F]/, "").strip
        if valid_http_url?(cleaned)
          updated[key] = cleaned
        else
          errors << key
        end
      end

      unless errors.empty?
        next json_response(req, res, 400, { ok: false, error: "Invalid link fields (must be http/https URLs or valid email): #{errors.join(', ')}" })
      end

      LINKS_MUTEX.synchronize { write_links(updated) }
      log_event("info", "admin_links_updated", { keys: updated.keys })
      json_response(req, res, 200, { ok: true, links: updated })
    else
      json_response(req, res, 405, { ok: false, error: "Method not allowed" })
    end
  end
end

# Public Site Configuration Endpoint (Read-Only + Rate Limited)
server.mount_proc "/api/site-config" do |req, res|
  with_concurrency_and_errors(req, res) do
    unless req.request_method == "GET"
      next json_response(req, res, 405, { ok: false, error: "Method not allowed" })
    end

    ip = client_ip(req)
    if rate_limited?("public_read:#{ip}", limit: 60, window_sec: 60)
      next json_response(req, res, 429, { ok: false, error: "Too many requests" })
    end

    cfg = CONFIG_MUTEX.synchronize { read_site_config }
    json_response(req, res, 200, { ok: true, config: cfg })
  end
end

# Protected Admin Site Configuration Endpoint (CMS)
server.mount_proc "/api/admin/site-config" do |req, res|
  with_concurrency_and_errors(req, res) do
    ip = client_ip(req)
    if rate_limited?("admin_api:#{ip}", limit: 120, window_sec: 60)
      next json_response(req, res, 429, { ok: false, error: "Rate limit exceeded" })
    end

    case req.request_method
    when "GET"
      unless authorized_admin?(req)
        next json_response(req, res, 401, { ok: false, error: "Unauthorized" })
      end
      cfg = CONFIG_MUTEX.synchronize { read_site_config }
      json_response(req, res, 200, { ok: true, config: cfg })
    when "POST"
      unless authorized_admin?(req, require_csrf: true)
        next json_response(req, res, 401, { ok: false, error: "Unauthorized" })
      end

      allowed_root_keys = %w[
        site navigation intro hero infoStrip about whyParticipate
        events schedule people speakers sponsors banner gallery video contact signal footer
      ]
      body, err_msg, err_code = parse_strict_json(req, allowed_keys: allowed_root_keys, max_bytes: MAX_CONFIG_BODY_BYTES)
      next json_response(req, res, err_code, { ok: false, error: err_msg }) if err_msg

      sanitized = sanitize_config_node(body)
      CONFIG_MUTEX.synchronize { write_site_config(sanitized) }
      log_event("info", "admin_site_config_updated", { keys: sanitized.keys })
      json_response(req, res, 200, { ok: true, config: sanitized })
    else
      json_response(req, res, 405, { ok: false, error: "Method not allowed" })
    end
  end
end

# Protected Admin Video Upload (Strict Magic-Byte Check + 50MB Cap)
server.mount_proc "/api/admin/upload-video" do |req, res|
  with_concurrency_and_errors(req, res) do
    unless req.request_method == "POST"
      next json_response(req, res, 405, { ok: false, error: "Method not allowed" })
    end

    ip = client_ip(req)
    if rate_limited?("admin_upload:#{ip}", limit: 15, window_sec: 300)
      next json_response(req, res, 429, { ok: false, error: "Too many uploads. Try again shortly." })
    end

    unless authorized_admin?(req, require_csrf: true)
      next json_response(req, res, 401, { ok: false, error: "Unauthorized" })
    end

    content_len = req["Content-Length"].to_i
    if content_len <= 0 || content_len > MAX_VIDEO_UPLOAD_BYTES
      next json_response(req, res, 413, { ok: false, error: "Video must be between 1 byte and 50 MB." })
    end

    raw = begin
      read_capped_body(req, MAX_VIDEO_UPLOAD_BYTES)
    rescue PayloadTooLargeError
      next json_response(req, res, 413, { ok: false, error: "Video must be between 1 byte and 50 MB." })
    end
    if raw.bytesize <= 12 || raw.bytesize > MAX_VIDEO_UPLOAD_BYTES
      next json_response(req, res, 413, { ok: false, error: "Video payload size out of bounds." })
    end

    # Magic-byte verification (never trust client filename or Content-Type)
    is_mp4 = raw.bytesize >= 8 && raw.byteslice(4, 4) == "ftyp".b
    is_webm = raw.bytesize >= 4 && raw.byteslice(0, 4) == "\x1A\x45\xDF\xA3".b
    unless is_mp4 || is_webm
      next json_response(req, res, 400, { ok: false, error: "Unsupported format. Only MP4 and WebM video binaries are permitted." })
    end

    ext = is_mp4 ? ".mp4" : ".webm"
    FileUtils.mkdir_p(VIDEOS_DIR)
    safe_name = "#{SecureRandom.hex(12)}#{ext}"
    dest = File.join(VIDEOS_DIR, safe_name)
    tmp = "#{dest}.tmp.#{Process.pid}"

    begin
      File.binwrite(tmp, raw)
      File.rename(tmp, dest)
    ensure
      File.delete(tmp) if File.exist?(tmp)
    end

    public_url = "/videos/#{safe_name}"
    log_event("info", "admin_video_uploaded", { file: safe_name, bytes: raw.bytesize })
    json_response(req, res, 201, { ok: true, url: public_url })
  end
end

# Protected Admin Gallery Image Upload (PNG / JPEG / WebP Magic-Byte Check + 8MB Cap)
server.mount_proc "/api/admin/upload-image" do |req, res|
  with_concurrency_and_errors(req, res) do
    unless req.request_method == "POST"
      next json_response(req, res, 405, { ok: false, error: "Method not allowed" })
    end

    ip = client_ip(req)
    if rate_limited?("admin_upload:#{ip}", limit: 30, window_sec: 300)
      next json_response(req, res, 429, { ok: false, error: "Too many uploads. Try again shortly." })
    end

    unless authorized_admin?(req, require_csrf: true)
      next json_response(req, res, 401, { ok: false, error: "Unauthorized" })
    end

    content_len = req["Content-Length"].to_i
    if content_len <= 0 || content_len > MAX_IMAGE_UPLOAD_BYTES
      next json_response(req, res, 413, { ok: false, error: "Image must be between 1 byte and 8 MB." })
    end

    raw = begin
      read_capped_body(req, MAX_IMAGE_UPLOAD_BYTES)
    rescue PayloadTooLargeError
      next json_response(req, res, 413, { ok: false, error: "Image must be between 1 byte and 8 MB." })
    end
    if raw.bytesize <= 12 || raw.bytesize > MAX_IMAGE_UPLOAD_BYTES
      next json_response(req, res, 413, { ok: false, error: "Image payload size out of bounds." })
    end

    is_png = raw.bytesize >= 8 && raw.byteslice(0, 8) == "\x89PNG\r\n\x1A\n".b
    is_jpg = raw.bytesize >= 3 && raw.byteslice(0, 3) == "\xFF\xD8\xFF".b
    is_webp = raw.bytesize >= 12 && raw.byteslice(0, 4) == "RIFF".b && raw.byteslice(8, 4) == "WEBP".b
    unless is_png || is_jpg || is_webp
      next json_response(req, res, 400, { ok: false, error: "Unsupported image format. Only PNG, JPEG, or WebP files are allowed." })
    end

    ext = is_png ? ".png" : (is_jpg ? ".jpg" : ".webp")
    FileUtils.mkdir_p(MEDIA_DIR)
    safe_name = "#{SecureRandom.hex(12)}#{ext}"
    dest = File.join(MEDIA_DIR, safe_name)
    tmp = "#{dest}.tmp.#{Process.pid}"

    begin
      File.binwrite(tmp, raw)
      File.rename(tmp, dest)
    ensure
      File.delete(tmp) if File.exist?(tmp)
    end

    public_url = "/media/#{safe_name}"
    log_event("info", "admin_image_uploaded", { file: safe_name, bytes: raw.bytesize })
    json_response(req, res, 201, { ok: true, url: public_url })
  end
end

# Public Contact Form Submission (Real Delivery + Validation + Duplicate/Spam Guard)
server.mount_proc "/api/contact" do |req, res|
  with_concurrency_and_errors(req, res) do
    unless req.request_method == "POST"
      next json_response(req, res, 405, { ok: false, error: "Method not allowed" })
    end

    ip = client_ip(req)
    if rate_limited?("contact_submit:#{ip}", limit: 6, window_sec: 600)
      next json_response(req, res, 429, { ok: false, error: "Too many contact requests. Please wait before trying again." })
    end

    allowed_contact_keys = %w[fullName email phone organisation subject message website]
    body, err_msg, err_code = parse_strict_json(req, allowed_keys: allowed_contact_keys, max_bytes: MAX_JSON_BODY_BYTES)
    next json_response(req, res, err_code, { ok: false, error: err_msg }) if err_msg

    # Honeypot spam check
    unless body["website"].to_s.strip.empty?
      next json_response(req, res, 400, { ok: false, error: "Submission rejected." })
    end

    full_name = sanitize_text(body["fullName"], 100)
    email = sanitize_text(body["email"], 120)&.downcase
    phone = sanitize_text(body["phone"], 28)
    org = sanitize_text(body["organisation"], 140)
    subject = sanitize_text(body["subject"], 160)
    msg_raw = body["message"].is_a?(String) ? body["message"].encode("UTF-8", invalid: :replace, undef: :replace, replace: "").gsub(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/, "").strip : ""

    errors = []
    errors << "Full name is required" unless full_name
    errors << "Valid email address is required" unless email && email.match?(/\A[^@\s]+@[^@\s]+\.[^@\s]+\z/)
    errors << "Valid phone number (7–16 digits) is required" unless phone && phone.gsub(/\D/, "").length.between?(7, 16)
    errors << "College / Organisation is required" unless org
    errors << "Subject is required" unless subject
    errors << "Message must be between 10 and 2000 characters" unless msg_raw.length.between?(10, 2000)

    unless errors.empty?
      next json_response(req, res, 400, { ok: false, error: errors.join(" · ") })
    end

    fp = Digest::SHA256.hexdigest("#{email}|#{subject.downcase}|#{msg_raw.downcase}")
    now_iso = Time.now.utc.iso8601
    dup_detected = false

    cfg = CONFIG_MUTEX.synchronize { read_site_config }
    links = LINKS_MUTEX.synchronize { read_links }
    to_email = ENV.fetch("CONTACT_TO_EMAIL", "").strip
    to_email = cfg.dig("contact", "receivingEmail").to_s.strip if to_email.empty?
    to_email = links["contactEmail"].to_s.strip if to_email.empty?
    to_email = "contact@vulcan26.org" if to_email.empty?

    enquiry = {
      "id" => "ENQ-#{SecureRandom.hex(4).upcase}",
      "fullName" => full_name,
      "email" => email,
      "phone" => phone,
      "organisation" => org,
      "subject" => subject,
      "message" => msg_raw,
      "toEmail" => to_email,
      "fingerprint" => fp,
      "deliveryStatus" => "pending",
      "provider" => "",
      "createdAt" => now_iso
    }

    response_status = 500
    response_payload = { ok: false, error: "Unexpected error" }

    ENQUIRY_MUTEX.synchronize do
      existing = read_enquiries
      cutoff = Time.now.to_i - 600
      dup_detected = existing.any? do |item|
        item["fingerprint"] == fp && (Time.parse(item["createdAt"].to_s).to_i >= cutoff rescue false)
      end
      if dup_detected
        response_status = 409
        response_payload = { ok: false, error: "This exact enquiry was already submitted recently. Please wait before resending." }
      else
        delivered, provider, err_detail = deliver_contact_email(to_email: to_email, enquiry: enquiry)
        enquiry["deliveryStatus"] = delivered ? "delivered" : "failed"
        enquiry["provider"] = provider.to_s
        enquiry["deliveryError"] = err_detail.to_s if err_detail
        write_enquiries([enquiry] + existing)
        if delivered
          log_event("info", "contact_delivered", { id: enquiry["id"], provider: provider })
          response_status = 200
          response_payload = {
            ok: true,
            delivered: true,
            provider: provider,
            referenceId: enquiry["id"],
            message: "Your enquiry was delivered to our team (#{enquiry['id']})."
          }
        else
          log_event("warn", "contact_delivery_failed", { id: enquiry["id"] })
          response_status = 503
          response_payload = {
            ok: false,
            delivered: false,
            error: err_detail || "Unable to deliver email right now.",
            referenceId: enquiry["id"]
          }
        end
      end
    end

    json_response(req, res, response_status, response_payload)
  end
end

# Protected Admin Enquiries List
server.mount_proc "/api/admin/enquiries" do |req, res|
  with_concurrency_and_errors(req, res) do
    unless req.request_method == "GET"
      next json_response(req, res, 405, { ok: false, error: "Method not allowed" })
    end
    unless authorized_admin?(req)
      next json_response(req, res, 401, { ok: false, error: "Unauthorized" })
    end
    items = ENQUIRY_MUTEX.synchronize { read_enquiries }
    json_response(req, res, 200, { ok: true, enquiries: items })
  end
end

# Strict Static File Allowlist Handler (with HTTP 206 Range support for /videos/*)
server.mount_proc "/" do |req, res|
  with_concurrency_and_errors(req, res) do
    unless %w[GET HEAD].include?(req.request_method)
      next json_response(req, res, 405, { ok: false, error: "Method not allowed" })
    end

    clean_path = req.path.to_s
    raw_uri_path = req.unparsed_uri.to_s.split("?", 2).first.to_s
    if clean_path.include?("..") || clean_path.include?("\\") || clean_path.include?("\x00") || raw_uri_path.match?(/%2e|%5c/i)
      res.status = 403
      apply_security_headers(res)
      res.body = "Forbidden"
      next
    end

    # Stream uploaded or local MP4/WebM files with HTTP 206 Range support for timestamp seeking
    if (m = clean_path.match(/\A\/videos\/([A-Za-z0-9_-]{1,64}\.(mp4|webm))\z/))
      video_path = File.expand_path(File.join(VIDEOS_DIR, m[1]))
      unless video_path.start_with?(VIDEOS_DIR + File::SEPARATOR) && File.file?(video_path)
        res.status = 404
        apply_security_headers(res)
        res.body = "Not Found"
        next
      end

      total = File.size(video_path)
      mime = m[2] == "mp4" ? "video/mp4" : "video/webm"
      res["Content-Type"] = mime
      res["Accept-Ranges"] = "bytes"
      res["Cache-Control"] = "public, max-age=300"
      apply_security_headers(res)

      range_hdr = req["Range"].to_s
      if !range_hdr.empty? && (rm = range_hdr.match(/\Abytes=(\d*)-(\d*)\z/))
        start_pos = rm[1].empty? ? 0 : rm[1].to_i
        end_pos = rm[2].empty? ? total - 1 : [rm[2].to_i, total - 1].min
        if start_pos >= total || start_pos > end_pos
          res.status = 416
          res["Content-Range"] = "bytes */#{total}"
          res.body = ""
          next
        end

        chunk_len = end_pos - start_pos + 1
        res.status = 206
        res["Content-Range"] = "bytes #{start_pos}-#{end_pos}/#{total}"
        res["Content-Length"] = chunk_len.to_s
        if req.request_method == "HEAD"
          res.body = ""
        else
          res.body = File.open(video_path, "rb") { |f| f.seek(start_pos); f.read(chunk_len) }
        end
      else
        res.status = 200
        res["Content-Length"] = total.to_s
        res.body = req.request_method == "HEAD" ? "" : File.binread(video_path)
      end
      next
    end

    # Serve uploaded gallery images safely (/media/<hex>.(png|jpg|webp))
    if (im = clean_path.match(/\A\/media\/([A-Za-z0-9_-]{1,64}\.(png|jpg|webp))\z/))
      media_path = File.expand_path(File.join(MEDIA_DIR, im[1]))
      unless media_path.start_with?(MEDIA_DIR + File::SEPARATOR) && File.file?(media_path)
        res.status = 404
        apply_security_headers(res)
        res.body = "Not Found"
        next
      end
      mime = im[2] == "png" ? "image/png" : (im[2] == "jpg" ? "image/jpeg" : "image/webp")
      res.status = 200
      res["Content-Type"] = mime
      res["Cache-Control"] = "public, max-age=300"
      apply_security_headers(res)
      res.body = req.request_method == "HEAD" ? "" : File.binread(media_path)
      next
    end

    entry = PUBLIC_STATIC_FILES[clean_path]
    unless entry
      lower_path = clean_path.downcase
      forbidden = lower_path.end_with?(".json", ".csv", ".xls", ".xlsx", ".rb", ".env", ".key", ".pem", ".sql", ".bak", ".yml", ".yaml") ||
                  lower_path.start_with?("/.") ||
                  lower_path.include?("/.") ||
                  %w[/1 /2 /design /sec /introx /api/2].include?(lower_path)
      status_code = forbidden ? 403 : 404
      res.status = status_code
      res["Content-Type"] = "text/plain; charset=utf-8"
      apply_security_headers(res)
      res.body = status_code == 403 ? "Forbidden" : "Not Found"
      next
    end

    file_path = File.expand_path(File.join(ROOT_DIR, entry[:file]))
    unless file_path.start_with?(ROOT_DIR + File::SEPARATOR) && File.file?(file_path)
      res.status = 404
      apply_security_headers(res)
      res.body = "Not Found"
      next
    end

    res.status = 200
    res["Content-Type"] = entry[:type]
    res["Cache-Control"] = entry[:type].start_with?("text/html") ? "no-store" : "public, max-age=300"
    is_admin_page = %w[/admin /admin.html].include?(clean_path)
    apply_security_headers(res, is_html: entry[:type].start_with?("text/html"), allow_camera: is_admin_page)
    res.body = req.request_method == "HEAD" ? "" : File.binread(file_path)
  end
end

# Graceful Shutdown & Non-Fatal Thread Exception Safeguards
Thread.report_on_exception = false
trap("INT") { log_event("info", "server_shutdown", { signal: "INT" }); server.shutdown }
trap("TERM") { log_event("info", "server_shutdown", { signal: "TERM" }); server.shutdown }

log_event("info", "server_started", { port: PORT, supabase: supabase_connection_status })
server.start
