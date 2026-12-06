/**
 * ============================================================================
 * VULCAN '26 — ADMIN DASHBOARD & DYNAMIC CMS CONTROLLER
 * ============================================================================
 */

(function () {
  "use strict";

  const BASE_CFG = window.DEFAULT_SITE_CONFIG || {};
  let csrfToken = "";
  let allEnrollments = [];
  let cmsConfig = JSON.parse(JSON.stringify(BASE_CFG));
  let pollTimer = null;

  const loginView = document.getElementById("admin-login-view");
  const consoleView = document.getElementById("admin-console-view");
  const loginForm = document.getElementById("admin-login-form");
  const loginError = document.getElementById("admin-login-error");

  function escapeHtml(val) {
    return String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function sanitizeCsvCell(val) {
    const str = String(val ?? "");
    const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
    return `"${safe.replace(/"/g, '""')}"`;
  }

  async function fetchWithTimeout(url, options, timeoutMs = 10000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(
        url,
        Object.assign({ credentials: "same-origin", signal: controller.signal }, options || {})
      );
    } finally {
      clearTimeout(timer);
    }
  }

  function showToast(msg) {
    const toast = document.getElementById("cms-global-status");
    if (!toast) return;
    toast.textContent = msg;
    toast.hidden = false;
    setTimeout(() => {
      toast.hidden = true;
    }, 3200);
  }

  function showLogin(msg) {
    csrfToken = "";
    if (typeof window.__vulcanStopQrCam === "function") window.__vulcanStopQrCam();
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (consoleView) consoleView.hidden = true;
    if (loginView) loginView.hidden = false;
    if (loginError) {
      loginError.textContent = msg || "";
      loginError.hidden = !msg;
    }
  }

  function showConsole() {
    if (loginView) loginView.hidden = true;
    if (consoleView) consoleView.hidden = false;
    fetchEnrollments();
    fetchLinks();
    fetchCmsConfig();
    if (!pollTimer) pollTimer = setInterval(fetchEnrollments, 5000);
  }

  async function apiFetch(url, options) {
    const headers = Object.assign(
      { "Content-Type": "application/json" },
      options && options.headers ? options.headers : {}
    );
    if (csrfToken) headers["X-CSRF-Token"] = csrfToken;
    const res = await fetchWithTimeout(url, Object.assign({}, options, { headers }));
    if (res.status === 401) {
      showLogin("Session expired or unauthorized.");
      throw new Error("Unauthorized");
    }
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Request failed");
    return data;
  }

  /* --------------------------------------------------------------------------
     1. Registrations Roster
     -------------------------------------------------------------------------- */
  async function fetchEnrollments() {
    try {
      const data = await apiFetch("/api/admin/enrollments?page=1&limit=200", { method: "GET" });
      if (!data.ok) return;
      allEnrollments = Array.isArray(data.enrollments) ? data.enrollments : [];
      populateEventFilter();
      renderStats();
      renderTable();
    } catch (_) {
      // Handled gracefully
    }
  }

  function populateEventFilter() {
    const select = document.getElementById("admin-filter-event");
    if (!select) return;
    const current = select.value;
    const titles = Array.from(new Set(allEnrollments.map((r) => r.eventTitle).filter(Boolean)));
    select.innerHTML =
      `<option value="all">All Events</option>` +
      titles.map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join("");
    if (titles.includes(current)) select.value = current;
  }

  function renderStats() {
    const total = allEnrollments.length;
    const members = allEnrollments.reduce((sum, r) => sum + (parseInt(r.teamMembers, 10) || 1), 0);
    const verified = allEnrollments.filter((r) => r.status === "Approved" || r.status === "Checked In").length;
    const pending = allEnrollments.filter((r) => r.status === "Enrolled").length;

    document.getElementById("stat-total").textContent = String(total);
    document.getElementById("stat-members").textContent = String(members);
    document.getElementById("stat-verified").textContent = String(verified);
    document.getElementById("stat-pending").textContent = String(pending);

    const byTrack = {};
    allEnrollments.forEach((r) => {
      const k = r.eventTitle || r.eventId || "Other";
      byTrack[k] = (byTrack[k] || 0) + 1;
    });
    const breakdown = document.getElementById("track-breakdown");
    if (breakdown) {
      const entries = Object.entries(byTrack);
      breakdown.innerHTML = entries.length
        ? entries.map(([t, c]) => `<span class="track-pill">${escapeHtml(t)}: <strong>${c}</strong></span>`).join("")
        : `<span class="track-pill">No registrations yet</span>`;
    }
  }

  function getFilteredEnrollments() {
    const q = (document.getElementById("admin-search")?.value || "").trim().toLowerCase();
    const evFilter = document.getElementById("admin-filter-event")?.value || "all";
    const stFilter = document.getElementById("admin-filter-status")?.value || "all";

    return allEnrollments.filter((r) => {
      const matchEv = evFilter === "all" || r.eventTitle === evFilter;
      const matchSt = stFilter === "all" || r.status === stFilter;
      const hay = [r.enrollmentId, r.fullName, r.email, r.phone, r.college, r.department, r.teamName, r.eventTitle]
        .join(" ")
        .toLowerCase();
      return matchEv && matchSt && (!q || hay.includes(q));
    });
  }

  function renderTable() {
    const tbody = document.getElementById("roster-tbody");
    if (!tbody) return;
    const rows = getFilteredEnrollments();
    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" class="empty-row">NO REGISTRATIONS MATCH THE CURRENT FILTERS.</td></tr>`;
      return;
    }

    tbody.innerHTML = rows
      .map((r) => {
        const statusCls = r.status === "Approved" ? "is-approved" : r.status === "Checked In" ? "is-checked" : "";
        const timeStr = r.submittedAt ? new Date(r.submittedAt).toLocaleString() : "";
        const others = Array.isArray(r.otherMembers) ? r.otherMembers : [];
        const othersHtml = others.length
          ? others
              .map(
                (m, idx) =>
                  `<span class="cell-sub">+M${idx + 2}: ${escapeHtml(m.fullName)} (${escapeHtml(m.department)}, ${escapeHtml(m.year)} · ${escapeHtml(m.phone)})</span>`
              )
              .join("")
          : "";
        return `
          <tr>
            <td><span class="cell-primary">${escapeHtml(r.enrollmentId)}</span><span class="cell-sub">${escapeHtml(timeStr)}</span></td>
            <td><span class="cell-primary">${escapeHtml(r.fullName)}</span><span class="cell-sub">Lead Participant</span></td>
            <td><span>${escapeHtml(r.email)}</span><span class="cell-sub">${escapeHtml(r.phone)}</span></td>
            <td><span class="cell-primary">${escapeHtml(r.department)}</span><span class="cell-sub">${escapeHtml(r.year)}</span></td>
            <td><span class="cell-primary">${escapeHtml(r.eventTitle)}</span><span class="cell-sub">${escapeHtml(r.teamName)} · ${escapeHtml(r.teamMembers)} member(s)</span>${othersHtml}</td>
            <td><span class="status-pill ${statusCls}">${escapeHtml(r.status)}</span></td>
            <td>
              <div class="row-actions">
                <button type="button" class="mini-btn" data-action="status" data-id="${escapeHtml(r.enrollmentId)}" data-status="Approved">Approve</button>
                <button type="button" class="mini-btn" data-action="status" data-id="${escapeHtml(r.enrollmentId)}" data-status="Checked In">Check In</button>
                <button type="button" class="mini-btn" data-action="delete" data-id="${escapeHtml(r.enrollmentId)}">Delete</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");

    tbody.querySelectorAll("[data-action='status']").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await apiFetch("/api/admin/enrollments", {
            method: "PATCH",
            body: JSON.stringify({ enrollmentId: btn.getAttribute("data-id"), status: btn.getAttribute("data-status") }),
          });
          fetchEnrollments();
        } catch (_) {}
      });
    });

    tbody.querySelectorAll("[data-action='delete']").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await apiFetch(`/api/admin/enrollments?id=${encodeURIComponent(btn.getAttribute("data-id"))}`, { method: "DELETE" });
          fetchEnrollments();
        } catch (_) {}
      });
    });
  }

  function exportCsv() {
    const rows = getFilteredEnrollments();
    const headers = ["Enrollment ID", "Lead Name", "Email", "Phone", "Department", "Year", "Event", "Team Name", "Team Size", "Other Members", "Status", "Submitted At"];
    const lines = [headers.join(",")].concat(
      rows.map((r) => {
        const othersText = Array.isArray(r.otherMembers) && r.otherMembers.length
          ? r.otherMembers.map((m) => `${m.fullName} (${m.department}, ${m.year}, ${m.phone})`).join("; ")
          : "None";
        return [r.enrollmentId, r.fullName, r.email, r.phone, r.department, r.year, r.eventTitle, r.teamName, r.teamMembers, othersText, r.status, r.submittedAt]
          .map(sanitizeCsvCell)
          .join(",");
      })
    );
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "vulcan26-registrations.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  /* --------------------------------------------------------------------------
     2. Dynamic CMS Config (Site, Intro, Events, Schedule, Speakers, Sponsors)
     -------------------------------------------------------------------------- */
  async function fetchCmsConfig() {
    try {
      const res = await apiFetch("/api/admin/site-config", { method: "GET" });
      if (res.ok && res.config && Object.keys(res.config).length > 0) {
        cmsConfig = Object.assign(JSON.parse(JSON.stringify(BASE_CFG)), res.config);
      }
    } catch (_) {}
    renderBrandingForm();
    renderEventsEditor();
    renderScheduleEditor();
    renderVideoEditor();
    renderSponsorsEditor();
  }

  async function saveCmsConfig(successLabel) {
    try {
      await apiFetch("/api/admin/site-config", {
        method: "POST",
        body: JSON.stringify(cmsConfig),
      });
      showToast(successLabel || "CMS SAVED & PUBLISHED");
    } catch (err) {
      showToast(err.message || "SAVE FAILED");
    }
  }

  function renderBrandingForm() {
    const setV = (id, val) => { const el = document.getElementById(id); if (el) el.value = val || ""; };
    setV("cfg-eventName", cmsConfig.site.eventName);
    setV("cfg-logoLetter", cmsConfig.site.logoLetter);
    setV("cfg-brandCode", cmsConfig.site.brandCode);
    setV("cfg-collegeName", cmsConfig.site.collegeName);
    setV("cfg-datesLabel", cmsConfig.site.datesLabel);
    setV("cfg-targetIsoDate", cmsConfig.site.targetIsoDate);
    setV("cfg-location", cmsConfig.site.location);
    setV("cfg-tagline", cmsConfig.site.tagline);
    setV("cfg-heroHeadline", cmsConfig.hero.headline);
    setV("cfg-aboutHeading", cmsConfig.about.heading);
    setV("cfg-heroDescription", cmsConfig.hero.description);
    setV("cfg-aboutLead", cmsConfig.about.lead);
    setV("cfg-footerDesc", cmsConfig.footer.shortDescription);

    const cardsWrap = document.getElementById("cms-intro-cards-list");
    if (cardsWrap) {
      cardsWrap.innerHTML = (cmsConfig.intro.cards || [])
        .map(
          (c, i) => `
            <div class="cms-item-card" data-intro-idx="${i}">
              <div class="cms-item-bar"><strong>INTRO CARD ${i + 1}</strong></div>
              <div class="cms-grid-2">
                <div class="cms-field"><label>Category</label><input type="text" data-k="category" value="${escapeHtml(c.category)}" /></div>
                <div class="cms-field"><label>Discipline</label><input type="text" data-k="discipline" value="${escapeHtml(c.discipline)}" /></div>
                <div class="cms-field"><label>Title</label><input type="text" data-k="title" value="${escapeHtml(c.title)}" /></div>
                <div class="cms-field"><label>Tagline</label><input type="text" data-k="tagline" value="${escapeHtml(c.tagline)}" /></div>
              </div>
            </div>
          `
        )
        .join("");
    }
  }

  function renderEventsEditor() {
    const wrap = document.getElementById("cms-events-list");
    if (!wrap) return;
    wrap.innerHTML = (cmsConfig.events || [])
      .map(
        (ev, idx) => `
          <div class="cms-item-card" data-ev-idx="${idx}">
            <div class="cms-item-bar">
              <strong>${escapeHtml(ev.number || String(idx + 1).padStart(2, "0"))} · ${escapeHtml(ev.title)}</strong>
              <div class="row-actions">
                <button type="button" class="mini-btn" data-ev-move="-1" data-idx="${idx}">Up</button>
                <button type="button" class="mini-btn" data-ev-move="1" data-idx="${idx}">Down</button>
                <button type="button" class="mini-btn" data-ev-del="${idx}">Delete</button>
              </div>
            </div>
            <div class="cms-grid-2">
              <div class="cms-field"><label>Event Title</label><input type="text" data-ev-k="title" value="${escapeHtml(ev.title)}" /></div>
              <div class="cms-field"><label>Category</label><input type="text" data-ev-k="category" value="${escapeHtml(ev.category)}" /></div>
              <div class="cms-field"><label>Date &amp; Time</label><input type="text" data-ev-k="dateTime" value="${escapeHtml(ev.dateTime)}" /></div>
              <div class="cms-field"><label>Venue</label><input type="text" data-ev-k="venue" value="${escapeHtml(ev.venue)}" /></div>
              <div class="cms-field"><label>Team Size</label><input type="text" data-ev-k="teamSize" value="${escapeHtml(ev.teamSize)}" /></div>
              <div class="cms-field"><label>Prize Pool</label><input type="text" data-ev-k="prizePool" value="${escapeHtml(ev.prizePool || "")}" /></div>
              <div class="cms-field"><label>Image URL (optional)</label><input type="url" data-ev-k="imageUrl" value="${escapeHtml(ev.imageUrl || "")}" /></div>
            </div>
            <div class="cms-field"><label>Description</label><textarea rows="2" data-ev-k="description">${escapeHtml(ev.description)}</textarea></div>
            <div class="cms-field"><label>Rules (one rule per line)</label><textarea rows="3" data-ev-k="rules">${escapeHtml((ev.rules || []).join("\n"))}</textarea></div>
          </div>
        `
      )
      .join("");

    wrap.querySelectorAll("[data-ev-move]").forEach((btn) => {
      btn.addEventListener("click", () => {
        syncEventsFromDom();
        const i = Number(btn.getAttribute("data-idx"));
        const dir = Number(btn.getAttribute("data-ev-move"));
        const target = i + dir;
        if (target < 0 || target >= cmsConfig.events.length) return;
        const tmp = cmsConfig.events[i];
        cmsConfig.events[i] = cmsConfig.events[target];
        cmsConfig.events[target] = tmp;
        cmsConfig.events.forEach((e, idx) => { e.number = String(idx + 1).padStart(2, "0"); });
        renderEventsEditor();
      });
    });

    wrap.querySelectorAll("[data-ev-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        syncEventsFromDom();
        const i = Number(btn.getAttribute("data-ev-del"));
        cmsConfig.events.splice(i, 1);
        cmsConfig.events.forEach((e, idx) => { e.number = String(idx + 1).padStart(2, "0"); });
        renderEventsEditor();
      });
    });
  }

  function syncEventsFromDom() {
    const cards = document.querySelectorAll("#cms-events-list [data-ev-idx]");
    cards.forEach((card, idx) => {
      const ev = cmsConfig.events[idx];
      if (!ev) return;
      card.querySelectorAll("[data-ev-k]").forEach((input) => {
        const key = input.getAttribute("data-ev-k");
        if (key === "rules") {
          ev.rules = input.value.split("\n").map((s) => s.trim()).filter(Boolean);
        } else {
          ev[key] = input.value.trim();
        }
      });
      if (!ev.id) {
        ev.id = ev.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || `event-${idx + 1}`;
      }
    });
  }

  function renderScheduleEditor() {
    const wrap = document.getElementById("cms-schedule-list");
    if (!wrap) return;
    wrap.innerHTML = (cmsConfig.schedule || [])
      .map(
        (s, idx) => `
          <div class="cms-item-card" data-sch-idx="${idx}">
            <div class="cms-item-bar">
              <strong>SLOT ${String(idx + 1).padStart(2, "0")} · ${escapeHtml(s.title)}</strong>
              <button type="button" class="mini-btn" data-sch-del="${idx}">Delete</button>
            </div>
            <div class="cms-grid-2">
              <div class="cms-field"><label>Title</label><input type="text" data-sch-k="title" value="${escapeHtml(s.title)}" /></div>
              <div class="cms-field"><label>Time</label><input type="text" data-sch-k="time" value="${escapeHtml(s.time)}" /></div>
              <div class="cms-field"><label>Day Key (day1 / day2)</label><input type="text" data-sch-k="day" value="${escapeHtml(s.day)}" /></div>
              <div class="cms-field"><label>Day Label</label><input type="text" data-sch-k="dayLabel" value="${escapeHtml(s.dayLabel)}" /></div>
              <div class="cms-field"><label>Category</label><input type="text" data-sch-k="category" value="${escapeHtml(s.category)}" /></div>
              <div class="cms-field"><label>Location</label><input type="text" data-sch-k="location" value="${escapeHtml(s.location)}" /></div>
            </div>
            <div class="cms-field"><label>Description</label><textarea rows="2" data-sch-k="description">${escapeHtml(s.description)}</textarea></div>
          </div>
        `
      )
      .join("");

    wrap.querySelectorAll("[data-sch-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        syncScheduleFromDom();
        cmsConfig.schedule.splice(Number(btn.getAttribute("data-sch-del")), 1);
        renderScheduleEditor();
      });
    });
  }

  function syncScheduleFromDom() {
    document.querySelectorAll("#cms-schedule-list [data-sch-idx]").forEach((card, idx) => {
      const item = cmsConfig.schedule[idx];
      if (!item) return;
      item.number = String(idx + 1).padStart(2, "0");
      card.querySelectorAll("[data-sch-k]").forEach((el) => {
        item[el.getAttribute("data-sch-k")] = el.value.trim();
      });
    });
  }

  function renderVideoEditor() {
    if (!cmsConfig.video) {
      cmsConfig.video = JSON.parse(JSON.stringify(BASE_CFG.video || { videoUrl: "demo", title: "", description: "", durationSeconds: 30, chapters: [] }));
    }
    const v = cmsConfig.video;
    const setV = (id, val) => { const el = document.getElementById(id); if (el) el.value = val ?? ""; };
    setV("vid-url", v.videoUrl || "demo");
    setV("vid-title", v.title || "");
    setV("vid-aspect", v.aspectRatio || "auto");
    setV("vid-dur", v.durationSeconds || 30);
    setV("vid-desc", v.description || "");

    const wrap = document.getElementById("cms-chapters-list");
    if (!wrap) return;
    const chapters = Array.isArray(v.chapters) ? v.chapters : [];
    wrap.innerHTML = chapters
      .map(
        (ch, idx) => `
          <div class="cms-item-card" data-ch-idx="${idx}">
            <div class="cms-item-bar">
              <strong>CHAPTER ${idx + 1}</strong>
              <button type="button" class="mini-btn" data-ch-del="${idx}">Delete</button>
            </div>
            <div class="cms-grid-2">
              <div class="cms-field"><label>Timestamp (Seconds)</label><input type="number" min="0" data-ch-k="time" value="${Number(ch.time) || 0}" /></div>
              <div class="cms-field"><label>Chapter Label</label><input type="text" data-ch-k="label" value="${escapeHtml(ch.label || "")}" /></div>
            </div>
          </div>
        `
      )
      .join("");

    wrap.querySelectorAll("[data-ch-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        syncVideoFromDom();
        cmsConfig.video.chapters.splice(Number(btn.getAttribute("data-ch-del")), 1);
        renderVideoEditor();
      });
    });
  }

  function syncVideoFromDom() {
    if (!cmsConfig.video) cmsConfig.video = {};
    cmsConfig.video.videoUrl = (document.getElementById("vid-url")?.value || "demo").trim();
    cmsConfig.video.title = (document.getElementById("vid-title")?.value || "").trim();
    cmsConfig.video.aspectRatio = (document.getElementById("vid-aspect")?.value || "auto").trim();
    cmsConfig.video.durationSeconds = Math.max(5, parseInt(document.getElementById("vid-dur")?.value || "30", 10) || 30);
    cmsConfig.video.description = (document.getElementById("vid-desc")?.value || "").trim();

    const list = [];
    document.querySelectorAll("#cms-chapters-list [data-ch-idx]").forEach((card) => {
      const timeVal = parseInt(card.querySelector("[data-ch-k='time']")?.value || "0", 10) || 0;
      const labelVal = (card.querySelector("[data-ch-k='label']")?.value || "").trim();
      if (labelVal) list.push({ time: Math.max(0, timeVal), label: labelVal });
    });
    list.sort((a, b) => a.time - b.time);
    cmsConfig.video.chapters = list;
  }

  function renderSponsorsEditor() {
    const wrap = document.getElementById("cms-sponsors-list");
    if (!wrap) return;
    const list = Array.isArray(cmsConfig.sponsors) ? cmsConfig.sponsors : [];
    wrap.innerHTML = list.length
      ? list
          .map(
            (s, idx) => `
              <div class="cms-item-card" data-spo-idx="${idx}">
                <div class="cms-item-bar">
                  <strong>SPONSOR ${idx + 1}</strong>
                  <button type="button" class="mini-btn" data-spo-del="${idx}">Delete</button>
                </div>
                <div class="cms-grid-2">
                  <div class="cms-field"><label>Sponsor Name</label><input type="text" data-spo-k="name" value="${escapeHtml(s.name)}" /></div>
                  <div class="cms-field"><label>Tier (Title / Gold / Technical)</label><input type="text" data-spo-k="tier" value="${escapeHtml(s.tier)}" /></div>
                </div>
              </div>
            `
          )
          .join("")
      : `<div class="mono-xs">No sponsors added (section stays hidden on public site until you add one).</div>`;

    wrap.querySelectorAll("[data-spo-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        syncSponsorsFromDom();
        cmsConfig.sponsors.splice(Number(btn.getAttribute("data-spo-del")), 1);
        renderSponsorsEditor();
      });
    });
  }

  function syncSponsorsFromDom() {
    if (!Array.isArray(cmsConfig.sponsors)) cmsConfig.sponsors = [];
    document.querySelectorAll("#cms-sponsors-list [data-spo-idx]").forEach((card, idx) => {
      const s = cmsConfig.sponsors[idx];
      if (!s) return;
      card.querySelectorAll("[data-spo-k]").forEach((el) => {
        s[el.getAttribute("data-spo-k")] = el.value.trim();
      });
    });
  }

  /* --------------------------------------------------------------------------
     3. Contact & Social Links
     -------------------------------------------------------------------------- */
  async function fetchLinks() {
    try {
      const data = await apiFetch("/api/admin/links", { method: "GET" });
      if (!data.ok || !data.links) return;
      const setV = (id, val) => { const el = document.getElementById(id); if (el) el.value = val || ""; };
      setV("link-email", data.links.contactEmail);
      setV("link-linkedin", data.links.linkedin);
      setV("link-instagram", data.links.instagram);
      setV("link-github", data.links.github);
      setV("link-x", data.links.x);
    } catch (_) {}
  }

  async function restoreSession() {
    try {
      const res = await fetchWithTimeout("/api/admin/session", { method: "GET" });
      if (!res.ok) return showLogin("");
      const body = await res.json();
      if (body && body.ok && body.csrfToken) {
        csrfToken = body.csrfToken;
        showConsole();
      } else showLogin("");
    } catch (_) {
      showLogin("");
    }
  }

  function init() {
    // Tab switching
    document.querySelectorAll(".admin-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        const target = tab.getAttribute("data-tab");
        if (target !== "scanner" && typeof window.__vulcanStopQrCam === "function") {
          window.__vulcanStopQrCam();
        }
        document.querySelectorAll(".admin-tab").forEach((t) => t.classList.toggle("active", t === tab));
        document.querySelectorAll(".tab-panel").forEach((p) => {
          p.hidden = p.id !== `panel-${target}`;
        });
        if (target === "scanner") {
          document.getElementById("qr-manual-input")?.focus();
        }
      });
    });

    if (loginForm) {
      loginForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const pass = document.getElementById("admin-passcode")?.value || "";
        if (loginError) loginError.hidden = true;
        try {
          const res = await fetchWithTimeout("/api/admin/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ passcode: pass }),
          });
          const body = await res.json();
          if (!res.ok || !body.ok || !body.csrfToken) throw new Error(body.error || "Invalid passcode.");
          csrfToken = body.csrfToken;
          loginForm.reset();
          showConsole();
        } catch (err) {
          if (loginError) {
            loginError.textContent = err.name === "AbortError" ? "Timed out." : err.message;
            loginError.hidden = false;
          }
        }
      });
    }

    document.getElementById("btn-refresh")?.addEventListener("click", () => {
      fetchEnrollments();
      fetchCmsConfig();
      fetchLinks();
    });
    document.getElementById("btn-export-csv")?.addEventListener("click", exportCsv);
    document.getElementById("btn-logout")?.addEventListener("click", async () => {
      try {
        await fetchWithTimeout("/api/admin/logout", {
          method: "POST",
          headers: csrfToken ? { "X-CSRF-Token": csrfToken } : {},
        });
      } catch (_) {}
      showLogin("");
    });

    document.getElementById("admin-search")?.addEventListener("input", renderTable);
    document.getElementById("admin-filter-event")?.addEventListener("change", renderTable);
    document.getElementById("admin-filter-status")?.addEventListener("change", renderTable);

    // Branding / Copy save
    document.getElementById("cms-branding-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const getV = (id) => (document.getElementById(id)?.value || "").trim();
      cmsConfig.site.eventName = getV("cfg-eventName");
      cmsConfig.site.logoLetter = getV("cfg-logoLetter") || "V";
      cmsConfig.site.brandCode = getV("cfg-brandCode");
      cmsConfig.site.collegeName = getV("cfg-collegeName");
      cmsConfig.site.datesLabel = getV("cfg-datesLabel");
      cmsConfig.site.targetIsoDate = getV("cfg-targetIsoDate");
      cmsConfig.site.location = getV("cfg-location");
      cmsConfig.site.tagline = getV("cfg-tagline");
      cmsConfig.hero.headline = getV("cfg-heroHeadline");
      cmsConfig.about.heading = getV("cfg-aboutHeading");
      cmsConfig.hero.description = getV("cfg-heroDescription");
      cmsConfig.about.lead = getV("cfg-aboutLead");
      cmsConfig.footer.shortDescription = getV("cfg-footerDesc");

      document.querySelectorAll("#cms-intro-cards-list [data-intro-idx]").forEach((card, i) => {
        const c = cmsConfig.intro.cards[i];
        if (!c) return;
        card.querySelectorAll("[data-k]").forEach((el) => { c[el.getAttribute("data-k")] = el.value.trim(); });
      });
      saveCmsConfig("SITE & INTRO PUBLISHED");
    });

    // Events add & save
    document.getElementById("btn-add-event")?.addEventListener("click", () => {
      syncEventsFromDom();
      const num = String(cmsConfig.events.length + 1).padStart(2, "0");
      cmsConfig.events.push({
        id: `custom-event-${Date.now()}`,
        number: num,
        category: "Engineering",
        title: "New Technical Event",
        tagline: "Challenge Brief",
        description: "Describe the challenge format and deliverables.",
        imageUrl: "",
        illustration: "chip",
        dateTime: "Dec 12, 01:00 PM",
        venue: "Main Auditorium",
        teamSize: "1 – 3 Members",
        prizePool: "₹15,000",
        rules: ["Follow institutional code of conduct."],
      });
      renderEventsEditor();
    });
    document.getElementById("btn-save-events")?.addEventListener("click", () => {
      syncEventsFromDom();
      saveCmsConfig("EVENTS PUBLISHED");
    });

    // Schedule add & save
    document.getElementById("btn-add-schedule")?.addEventListener("click", () => {
      syncScheduleFromDom();
      cmsConfig.schedule.push({
        number: String(cmsConfig.schedule.length + 1).padStart(2, "0"),
        day: "day1",
        dayLabel: "DAY 01 · DEC 11",
        time: "04:00 PM – 05:00 PM",
        category: "Session",
        title: "New Schedule Session",
        location: "Main Auditorium",
        description: "Session overview.",
      });
      renderScheduleEditor();
    });
    document.getElementById("btn-save-schedule")?.addEventListener("click", () => {
      syncScheduleFromDom();
      saveCmsConfig("SCHEDULE PUBLISHED");
    });

    // Video upload, chapters & save
    document.getElementById("btn-upload-video")?.addEventListener("click", async () => {
      const fileInput = document.getElementById("vid-file-input");
      const statusEl = document.getElementById("vid-upload-status");
      const file = fileInput?.files?.[0];
      if (!file) {
        if (statusEl) statusEl.textContent = "SELECT AN MP4 OR WEBM FILE FIRST.";
        return;
      }
      if (file.size > 50 * 1024 * 1024) {
        if (statusEl) statusEl.textContent = "FILE EXCEEDS 50 MB LIMIT.";
        return;
      }
      if (statusEl) statusEl.textContent = "UPLOADING...";
      try {
        const res = await fetchWithTimeout(
          "/api/admin/upload-video",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/octet-stream",
              "X-CSRF-Token": csrfToken,
            },
            body: file,
          },
          60000
        );
        const body = await res.json();
        if (!res.ok || !body.ok) throw new Error(body.error || "Upload failed");
        const urlInput = document.getElementById("vid-url");
        if (urlInput) urlInput.value = body.url;
        if (statusEl) statusEl.textContent = `UPLOADED -> ${body.url} (CLICK PUBLISH VIDEO)`;
      } catch (err) {
        if (statusEl) statusEl.textContent = err.message || "UPLOAD FAILED";
      }
    });

    document.getElementById("btn-add-chapter")?.addEventListener("click", () => {
      syncVideoFromDom();
      const ch = cmsConfig.video.chapters || (cmsConfig.video.chapters = []);
      const lastTime = ch.length ? Number(ch[ch.length - 1].time) + 8 : 0;
      ch.push({ time: lastTime, label: "New Highlight Chapter" });
      renderVideoEditor();
    });

    document.getElementById("btn-save-video")?.addEventListener("click", () => {
      syncVideoFromDom();
      saveCmsConfig("VIDEO & TIMESTAMPS PUBLISHED");
    });

    // Sponsors add & save
    document.getElementById("btn-add-sponsor")?.addEventListener("click", () => {
      syncSponsorsFromDom();
      cmsConfig.sponsors.push({ name: "NEW PARTNER", tier: "GOLD SPONSOR" });
      renderSponsorsEditor();
    });
    document.getElementById("btn-save-sponsors")?.addEventListener("click", () => {
      syncSponsorsFromDom();
      saveCmsConfig("SPONSORS PUBLISHED");
    });

    // Contact & Social Links save
    const linksForm = document.getElementById("admin-links-form");
    const linksStatus = document.getElementById("links-save-status");
    linksForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(linksForm);
      const payload = {
        contactEmail: (fd.get("contactEmail") || "").toString().trim(),
        linkedin: (fd.get("linkedin") || "").toString().trim(),
        instagram: (fd.get("instagram") || "").toString().trim(),
        github: (fd.get("github") || "").toString().trim(),
        x: (fd.get("x") || "").toString().trim(),
      };
      try {
        const resp = await apiFetch("/api/admin/links", { method: "POST", body: JSON.stringify(payload) });
        if (resp.ok && linksStatus) {
          linksStatus.textContent = "SAVED & LIVE ON SITE";
          linksStatus.hidden = false;
        }
      } catch (err) {
        if (linksStatus) {
          linksStatus.textContent = err.message || "Failed to save links.";
          linksStatus.hidden = false;
        }
      }
    });

    setupQrScanner();
    restoreSession();
  }

  /* --------------------------------------------------------------------------
     5. Venue QR Scanner & Gate Check-In
     -------------------------------------------------------------------------- */
  function setupQrScanner() {
    const camVideo = document.getElementById("qr-cam-video");
    const camPlaceholder = document.getElementById("qr-cam-placeholder");
    const camStatus = document.getElementById("qr-cam-status");
    const btnStartCam = document.getElementById("btn-start-cam");
    const btnStopCam = document.getElementById("btn-stop-cam");
    const fileInput = document.getElementById("qr-file-input");
    const manualForm = document.getElementById("qr-manual-form");
    const manualInput = document.getElementById("qr-manual-input");
    const autoCheckInEl = document.getElementById("qr-auto-checkin");
    const verdictBox = document.getElementById("qr-verdict-box");
    const verdictTitle = document.getElementById("qr-verdict-title");
    const verdictMsg = document.getElementById("qr-verdict-msg");
    const verdictDetails = document.getElementById("qr-verdict-details");
    const scanLogEl = document.getElementById("qr-scan-log");

    let camStream = null;
    let scanTimer = null;
    let detector = null;
    let verifying = false;
    let lastScannedRaw = "";
    let lastScannedAt = 0;
    const scanLogs = [];

    function renderScanLog() {
      if (!scanLogEl) return;
      if (!scanLogs.length) {
        scanLogEl.innerHTML = `<li class="scan-log-empty">No scans recorded in this session yet.</li>`;
        return;
      }
      scanLogEl.innerHTML = scanLogs
        .slice(0, 12)
        .map(
          (item) => `<li class="scan-log-item">
            <span><strong>${escapeHtml(item.label)}</strong> · ${escapeHtml(item.name)}</span>
            <span>${escapeHtml(item.verdict)} · ${escapeHtml(item.time)}</span>
          </li>`
        )
        .join("");
    }

    function pushLog(label, name, verdict) {
      const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
      scanLogs.unshift({ label, name, verdict, time });
      renderScanLog();
    }

    function showVerdict(kind, heading, msg, rec) {
      if (!verdictBox || !verdictTitle || !verdictMsg || !verdictDetails) return;
      verdictBox.className = `verdict-card ${kind}`;
      verdictTitle.textContent = heading;
      verdictMsg.textContent = msg;
      if (!rec) {
        verdictDetails.hidden = true;
        verdictDetails.innerHTML = "";
        return;
      }
      const expText = rec.expiresAt
        ? new Date(rec.expiresAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
        : "10 Days";
      const others = Array.isArray(rec.otherMembers) ? rec.otherMembers : [];
      const othersSummary = others.length
        ? others.map((m) => `${m.fullName} (${m.department})`).join(", ")
        : "Solo / Lead Only";
      verdictDetails.innerHTML = `
        <div class="verdict-kv"><span>Pass ID</span><strong>${escapeHtml(rec.enrollmentId)}</strong></div>
        <div class="verdict-kv"><span>Status</span><strong>${escapeHtml(rec.status)}</strong></div>
        <div class="verdict-kv"><span>Lead Participant</span><strong>${escapeHtml(rec.fullName)} · ${escapeHtml(rec.department)}</strong></div>
        <div class="verdict-kv"><span>Event</span><strong>${escapeHtml(rec.eventTitle)}</strong></div>
        <div class="verdict-kv"><span>Team</span><strong>${escapeHtml(rec.teamName)} (${escapeHtml(rec.teamMembers)})</strong></div>
        <div class="verdict-kv"><span>Co-Members</span><strong>${escapeHtml(othersSummary)}</strong></div>
        <div class="verdict-kv"><span>Valid Until</span><strong>${escapeHtml(expText)}</strong></div>
      `;
      verdictDetails.hidden = false;
    }

    async function verifyToken(rawValue, force) {
      const trimmed = String(rawValue || "").trim();
      if (!trimmed || verifying) return;
      const now = Date.now();
      if (!force && trimmed === lastScannedRaw && now - lastScannedAt < 2500) return;

      lastScannedRaw = trimmed;
      lastScannedAt = now;
      verifying = true;
      const autoCheckIn = autoCheckInEl ? autoCheckInEl.checked : true;

      try {
        const res = await fetchWithTimeout("/api/admin/verify-qr", {
          method: "POST",
          headers: Object.assign(
            { "Content-Type": "application/json" },
            csrfToken ? { "X-CSRF-Token": csrfToken } : {}
          ),
          body: JSON.stringify({ qrData: trimmed, autoCheckIn }),
        });
        if (res.status === 401) {
          showLogin("Session expired or unauthorized.");
          return;
        }
        const data = await res.json();
        const rec = data.enrollment || null;
        if (res.ok && data.ok) {
          if (data.verdict === "granted" || data.verdict === "valid_pending_checkin") {
            const title = data.verdict === "granted" ? "ACCESS GRANTED · CHECKED IN" : "VALID PASS (NOT YET CHECKED IN)";
            showVerdict("verdict-ok", title, data.message || "Pass verified.", rec);
            pushLog(rec ? rec.enrollmentId : trimmed.slice(0, 14), rec ? rec.fullName : "Guest", data.verdict.toUpperCase());
            showToast(data.verdict === "granted" ? `CHECKED IN: ${rec?.enrollmentId || ""}` : "PASS VERIFIED");
            fetchEnrollments();
          } else {
            showVerdict("verdict-warn", "ALREADY CHECKED IN", data.message || "Duplicate scan detected.", rec);
            pushLog(rec ? rec.enrollmentId : trimmed.slice(0, 14), rec ? rec.fullName : "Guest", "DUPLICATE");
          }
        } else {
          const heading = data.verdict === "expired" ? "EXPIRED ARENA PASS" : "INVALID OR UNKNOWN PASS";
          showVerdict("verdict-bad", heading, data.error || "Verification rejected.", rec);
          pushLog(rec ? rec.enrollmentId : trimmed.slice(0, 14), rec ? rec.fullName : "Unknown", (data.verdict || "REJECTED").toUpperCase());
        }
      } catch (err) {
        showVerdict("verdict-bad", "SCAN ERROR", err.message || "Unable to verify QR token.", null);
      } finally {
        verifying = false;
      }
    }

    function stopCamera() {
      if (scanTimer) {
        clearInterval(scanTimer);
        scanTimer = null;
      }
      if (camStream) {
        camStream.getTracks().forEach((t) => t.stop());
        camStream = null;
      }
      if (camVideo) {
        camVideo.srcObject = null;
        camVideo.hidden = true;
      }
      if (camPlaceholder) camPlaceholder.hidden = false;
      if (btnStartCam) btnStartCam.hidden = false;
      if (btnStopCam) btnStopCam.hidden = true;
    }

    window.__vulcanStopQrCam = stopCamera;

    async function ensureDetector() {
      if (detector) return detector;
      if (typeof window.BarcodeDetector !== "function") return null;
      try {
        detector = new window.BarcodeDetector({ formats: ["qr_code"] });
        return detector;
      } catch (_) {
        return null;
      }
    }

    btnStartCam?.addEventListener("click", async () => {
      const det = await ensureDetector();
      if (!det) {
        if (camStatus) {
          camStatus.textContent = "Live camera QR decoding requires Chrome/Edge BarcodeDetector. Use a USB QR scanner or type Pass ID above.";
        }
        manualInput?.focus();
        return;
      }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        if (camStatus) camStatus.textContent = "Camera API unavailable on this origin/browser. Use Pass ID or USB scanner.";
        return;
      }
      try {
        camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (camVideo) {
          camVideo.srcObject = camStream;
          await camVideo.play();
          camVideo.hidden = false;
        }
        if (camPlaceholder) camPlaceholder.hidden = true;
        if (btnStartCam) btnStartCam.hidden = true;
        if (btnStopCam) btnStopCam.hidden = false;
        if (camStatus) camStatus.textContent = "Camera active — hold student QR code inside frame.";

        scanTimer = setInterval(async () => {
          if (!camVideo || camVideo.readyState < 2 || verifying) return;
          try {
            const codes = await det.detect(camVideo);
            if (codes && codes.length && codes[0].rawValue) {
              verifyToken(codes[0].rawValue, false);
            }
          } catch (_) {}
        }, 300);
      } catch (err) {
        if (camStatus) camStatus.textContent = `Camera permission error: ${err.message || "Denied"}`;
        stopCamera();
      }
    });

    btnStopCam?.addEventListener("click", () => {
      stopCamera();
      if (camStatus) camStatus.textContent = "Camera stopped.";
    });

    fileInput?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      fileInput.value = "";
      if (!file) return;
      const det = await ensureDetector();
      if (!det || typeof createImageBitmap !== "function") {
        if (camStatus) camStatus.textContent = "Image QR decoding unsupported in this browser. Paste Pass ID or use Chrome/Edge.";
        return;
      }
      try {
        const bitmap = await createImageBitmap(file);
        const codes = await det.detect(bitmap);
        if (typeof bitmap.close === "function") bitmap.close();
        if (codes && codes.length && codes[0].rawValue) {
          if (camStatus) camStatus.textContent = `Decoded QR from ${file.name}.`;
          await verifyToken(codes[0].rawValue, true);
        } else {
          showVerdict("verdict-bad", "NO QR DETECTED", `Could not find a readable QR code inside ${file.name}.`, null);
        }
      } catch (err) {
        showVerdict("verdict-bad", "IMAGE SCAN FAILED", err.message || "Unable to read image.", null);
      }
    });

    manualForm?.addEventListener("submit", (e) => {
      e.preventDefault();
      const val = manualInput?.value || "";
      if (!val.trim()) return;
      verifyToken(val, true);
      if (manualInput) manualInput.select();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
