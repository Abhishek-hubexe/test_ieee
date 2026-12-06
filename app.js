/**
 * ============================================================================
 * VULCAN '26 — CINEMATIC INTRO & DYNAMIC EDITORIAL APPLICATION
 * ============================================================================
 */

(function () {
  "use strict";

  const BASE = window.DEFAULT_SITE_CONFIG;
  if (!BASE) {
    console.error("DEFAULT_SITE_CONFIG missing. Ensure data.js loads before app.js.");
    return;
  }

  const INTRO_SKIP_KEY = "vulcan_intro_skipped";
  let config = cloneObj(BASE);
  let activeEventCat = "all";
  let activeDay = "all";
  let revealObserver = null;
  let lastFocusedEl = null;
  let introTimers = [];
  let countdownInterval = null;

  const ILLUSTRATIONS = {
    chip: `<svg viewBox="0 0 120 120" fill="none" aria-hidden="true"><rect x="26" y="26" width="68" height="68" rx="8" stroke="currentColor" stroke-width="2.5"/><rect x="40" y="40" width="40" height="40" fill="currentColor"/><rect x="52" y="52" width="16" height="16" stroke="#8F1717" stroke-width="2.5"/><path d="M44 12V26M60 12V26M76 12V26M44 94V108M60 94V108M76 94V108M12 44H26M12 60H26M12 76H26M94 44H108M94 60H108M94 76H108" stroke="currentColor" stroke-width="2.5"/></svg>`,
    satellite: `<svg viewBox="0 0 120 120" fill="none" aria-hidden="true"><circle cx="60" cy="60" r="46" stroke="currentColor" stroke-width="1.5" stroke-dasharray="4 4"/><g transform="rotate(-25 60 60)"><rect x="48" y="42" width="24" height="36" fill="currentColor"/><rect x="14" y="48" width="28" height="22" stroke="currentColor" stroke-width="2"/><rect x="78" y="48" width="28" height="22" stroke="currentColor" stroke-width="2"/><circle cx="60" cy="56" r="4" fill="#8F1717"/></g></svg>`,
    robot: `<svg viewBox="0 0 120 120" fill="none" aria-hidden="true"><line x1="60" y1="14" x2="60" y2="28" stroke="currentColor" stroke-width="2.5"/><circle cx="60" cy="12" r="4" fill="#8F1717"/><rect x="26" y="28" width="68" height="52" rx="10" stroke="currentColor" stroke-width="2.5"/><rect x="36" y="42" width="48" height="18" fill="currentColor"/><circle cx="49" cy="51" r="3.5" fill="#F2F0E9"/><circle cx="71" cy="51" r="3.5" fill="#F2F0E9"/><rect x="38" y="86" width="44" height="20" stroke="currentColor" stroke-width="2.5"/></svg>`,
    terminal: `<svg viewBox="0 0 120 120" fill="none" aria-hidden="true"><rect x="14" y="22" width="92" height="76" stroke="currentColor" stroke-width="2.5"/><line x1="14" y1="40" x2="106" y2="40" stroke="currentColor" stroke-width="2"/><circle cx="26" cy="31" r="2.5" fill="#8F1717"/><path d="M30 56L44 66L30 76" stroke="currentColor" stroke-width="3"/><line x1="52" y1="76" x2="82" y2="76" stroke="#8F1717" stroke-width="3"/></svg>`,
    waveform: `<svg viewBox="0 0 120 120" fill="none" aria-hidden="true"><rect x="14" y="22" width="92" height="76" stroke="currentColor" stroke-width="2.5"/><path d="M22 62H36L44 38L56 84L68 46L76 68L84 56H98" stroke="currentColor" stroke-width="3"/><circle cx="44" cy="38" r="3.5" fill="#8F1717"/><circle cx="56" cy="84" r="3.5" fill="#8F1717"/></svg>`,
  };

  function cloneObj(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function mergeConfig(base, override) {
    if (!override || typeof override !== "object") return base;
    const out = cloneObj(base);
    ["site", "intro", "hero", "about", "video", "footer"].forEach((section) => {
      if (override[section] && typeof override[section] === "object" && !Array.isArray(override[section])) {
        out[section] = Object.assign({}, out[section], override[section]);
      }
    });
    if (override.video && Array.isArray(override.video.chapters) && override.video.chapters.length) {
      out.video.chapters = override.video.chapters;
    }
    if (override.intro && Array.isArray(override.intro.cards) && override.intro.cards.length) {
      out.intro.cards = override.intro.cards;
    }
    if (Array.isArray(override.events) && override.events.length) {
      out.events = override.events;
    }
    if (Array.isArray(override.schedule) && override.schedule.length) {
      out.schedule = override.schedule;
    }
    if (Array.isArray(override.sponsors)) {
      out.sponsors = override.sponsors;
    }
    return out;
  }

  function escapeHtml(val) {
    return String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeExternalUrl(raw) {
    try {
      const parsed = new URL(String(raw || "").trim());
      if (parsed.protocol === "http:" || parsed.protocol === "https:") return parsed.href;
    } catch (_) {
      // Invalid URL
    }
    return "";
  }

  function setText(id, text) {
    const el = document.getElementById(id);
    if (el && text !== undefined) el.textContent = text;
  }

  /* --------------------------------------------------------------------------
     1. 5-Scene Cinematic Intro Controller
     -------------------------------------------------------------------------- */
  function clearIntroTimers() {
    introTimers.forEach((id) => clearTimeout(id));
    introTimers = [];
  }

  function setIntroScene(sceneNum, progressPct, label) {
    const overlay = document.getElementById("cine-intro");
    if (!overlay) return;
    overlay.querySelectorAll(".cine-scene").forEach((el) => {
      el.classList.toggle("is-active", Number(el.getAttribute("data-scene")) === sceneNum);
    });
    const fill = document.getElementById("cine-timeline-fill");
    if (fill) fill.style.width = `${progressPct}%`;
    setText("cine-scene-indicator", label);
  }

  function finishIntro(rememberSkip) {
    clearIntroTimers();
    if (rememberSkip) {
      try {
        sessionStorage.setItem(INTRO_SKIP_KEY, "1");
      } catch (_) {
        // Ignore storage restrictions
      }
    }
    const overlay = document.getElementById("cine-intro");
    if (overlay) {
      overlay.classList.add("is-exiting");
      setTimeout(() => {
        overlay.hidden = true;
      }, 780);
    }
    document.body.classList.remove("intro-active");
    document.querySelectorAll("#home .reveal, #home .reveal-text").forEach((el) => {
      el.classList.add("is-visible");
    });
  }

  function renderIdentityCard(card, idx) {
    const stage = document.getElementById("cine-identity-stage");
    if (!stage || !card) return;
    stage.innerHTML = `
      <div class="identity-card ${idx % 2 === 1 ? "is-dark" : ""}">
        <div>
          <div class="id-card-meta">${escapeHtml(card.category || "")} · ${escapeHtml(card.discipline || "")}</div>
          <h2 class="id-card-title">${escapeHtml(card.title || "")}</h2>
          <p class="id-card-tag">${escapeHtml(card.tagline || "")}</p>
        </div>
        <div class="id-card-illus">${ILLUSTRATIONS[card.illustration] || ILLUSTRATIONS.chip}</div>
      </div>
    `;
  }

  function playIntroSequence(forceReplay) {
    const overlay = document.getElementById("cine-intro");
    if (!overlay) return;

    const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let skipped = false;
    try {
      skipped = sessionStorage.getItem(INTRO_SKIP_KEY) === "1";
    } catch (_) {
      skipped = false;
    }

    if (!forceReplay && (reduced || skipped)) {
      overlay.hidden = true;
      document.body.classList.remove("intro-active");
      document.querySelectorAll("#home .reveal, #home .reveal-text").forEach((el) => {
        el.classList.add("is-visible");
      });
      return;
    }

    clearIntroTimers();
    overlay.querySelectorAll(".cine-scene").forEach((el) => el.classList.remove("is-active"));
    overlay.hidden = false;
    overlay.classList.remove("is-exiting");
    document.body.classList.add("intro-active");
    void overlay.offsetWidth;

    // Hydrate dynamic intro strings
    setText("cine-presents", config.intro.presentsText);
    setText("cine-s3-title", config.site.eventName);
    setText("cine-s3-tagline", config.intro.mainTagline || config.site.tagline);
    setText("cine-s5-org", config.site.collegeName);
    setText("cine-s5-title", config.site.eventName);
    setText("cine-s5-date", config.site.datesLabel);
    setText("cine-s5-tagline", config.site.tagline);

    // Scene 1: Dark Opening (0ms – 3800ms)
    setIntroScene(1, 14, "SCENE 01 / 05 // DARK OPENING");

    // Scene 2: Newspaper Collage Reveal (3800ms – 7800ms)
    introTimers.push(
      setTimeout(() => setIntroScene(2, 32, "SCENE 02 / 05 // NEWSPAPER COLLAGE"), 3800)
    );

    // Scene 3: Main Event Title Diagonal Mask Reveal (7800ms – 11600ms)
    introTimers.push(
      setTimeout(() => setIntroScene(3, 50, "SCENE 03 / 05 // TITLE REVEAL"), 7800)
    );

    // Scene 4: Event Identity Cards Sequence (11600ms – 19100ms, 1500ms per card)
    const cards = Array.isArray(config.intro.cards) && config.intro.cards.length
      ? config.intro.cards
      : BASE.intro.cards;
    introTimers.push(
      setTimeout(() => {
        setIntroScene(4, 62, "SCENE 04 / 05 // EVENT IDENTITY");
        renderIdentityCard(cards[0], 0);
      }, 11600)
    );

    const cardDuration = 1500;
    for (let i = 1; i < cards.length; i += 1) {
      introTimers.push(
        setTimeout(() => {
          const pct = 62 + Math.round(((i + 1) / cards.length) * 24);
          setIntroScene(4, pct, "SCENE 04 / 05 // EVENT IDENTITY");
          renderIdentityCard(cards[i], i);
        }, 11600 + i * cardDuration)
      );
    }

    // Scene 5: Final Event Introduction (19300ms) -> Shutter Wipe into Website (~23.1s total)
    const s5Start = 11600 + cards.length * cardDuration + 200;
    introTimers.push(
      setTimeout(() => setIntroScene(5, 96, "SCENE 05 / 05 // ENTERING ARENA"), s5Start)
    );
    introTimers.push(
      setTimeout(() => finishIntro(false), s5Start + 3800)
    );
  }

  /* --------------------------------------------------------------------------
     2. Hydrate Entire Website from Config
     -------------------------------------------------------------------------- */
  function hydrateSite() {
    document.title = config.site.pageTitle || config.site.eventName;

    setText("nav-logo-letter", config.site.logoLetter || "V");
    setText("footer-logo-letter", config.site.logoLetter || "V");
    setText("nav-brand-code", config.site.brandCode);
    setText("nav-event-name", config.site.eventName);
    setText("footer-event-name", config.site.eventName);

    // Hero
    setText("hero-kicker", config.hero.kicker);
    setText("hero-dates", config.site.datesLabel);
    setText("hero-event-sub", `${config.site.eventName} · ${config.site.tagline}`);
    setText("hero-headline", config.hero.headline);
    setText("hero-description", config.hero.description);
    setText("hero-primary-label", config.hero.primaryCta);
    setText("hero-secondary-label", config.hero.secondaryCta);
    setText("hero-location", config.site.location);
    setText("countdown-date-display", config.site.countdownDisplay);

    // About
    setText("about-eyebrow", config.about.eyebrow);
    setText("about-heading", config.about.heading);
    setText("about-lead", config.about.lead);
    setText("about-vision", config.about.vision);

    const highlightsEl = document.getElementById("about-highlights");
    if (highlightsEl && Array.isArray(config.about.highlights)) {
      highlightsEl.innerHTML = config.about.highlights
        .map(
          (h) => `
            <article class="news-col reveal">
              <span class="news-col-num">${escapeHtml(h.index)}</span>
              <h3>${escapeHtml(h.title)}</h3>
              <p>${escapeHtml(h.text)}</p>
            </article>
          `
        )
        .join("");
    }

    renderEvents(false);
    renderScheduleFilters();
    renderScheduleTimeline(false);
    renderVideoSection();
    renderSponsors();
    populateEventSelect();

    // Footer
    setText("footer-desc", config.footer.shortDescription);
    setText("footer-org", `${config.site.collegeName} · ${config.site.location}`);
    setText("footer-copy", config.site.copyright);

    applyFooterLinks({
      contactEmail: config.site.contactEmail,
      linkedin: "https://linkedin.com",
      instagram: "https://instagram.com",
      github: "https://github.com",
      x: "https://x.com",
    });

    startCountdown();
  }

  function applyFooterLinks(links) {
    const emailLink = document.getElementById("footer-email");
    const email = links && links.contactEmail ? String(links.contactEmail).trim() : "";
    if (emailLink) {
      if (email) {
        emailLink.textContent = email;
        emailLink.href = `mailto:${email}`;
        emailLink.hidden = false;
      } else {
        emailLink.hidden = true;
      }
    }

    const socialMap = [
      { key: "linkedin", label: "LinkedIn", code: "IN" },
      { key: "instagram", label: "Instagram", code: "IG" },
      { key: "github", label: "GitHub", code: "GH" },
      { key: "x", label: "X / Twitter", code: "X" },
    ];

    const socialsEl = document.getElementById("footer-socials");
    if (socialsEl) {
      socialsEl.innerHTML = socialMap
        .map((item) => {
          const href = safeExternalUrl(links ? links[item.key] : "");
          if (!href) return "";
          return `<a class="footer-social-pill" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.label)} (${escapeHtml(item.code)})</a>`;
        })
        .filter(Boolean)
        .join("");
    }
  }

  /* --------------------------------------------------------------------------
     3. Technical Events & Detail Modal
     -------------------------------------------------------------------------- */
  function renderEvents(immediate) {
    const grid = document.getElementById("events-list");
    if (!grid) return;

    const list = Array.isArray(config.events) ? config.events : [];

    grid.innerHTML = list
      .map((ev, idx) => {
        const isDark = idx % 2 === 1;
        const safeImg = safeExternalUrl(ev.imageUrl);
        const mediaMarkup = safeImg
          ? `<img src="${escapeHtml(safeImg)}" alt="${escapeHtml(ev.title)}" loading="lazy" />`
          : ILLUSTRATIONS[ev.illustration] || ILLUSTRATIONS.chip;
        const ruleCount = Array.isArray(ev.rules) ? ev.rules.length : 0;

        return `
          <article class="cine-event-card ${isDark ? "is-dark" : ""} reveal ${immediate ? "is-visible" : ""}">
            <div>
              <div class="ev-card-top">
                <span class="ev-card-num">${escapeHtml(ev.number || String(idx + 1).padStart(2, "0"))}</span>
                <div class="ev-card-media">${mediaMarkup}</div>
              </div>
              <span class="ev-card-cat">${escapeHtml(ev.category)} · ${escapeHtml(ev.tagline || "")}</span>
              <h3 class="ev-card-title">${escapeHtml(ev.title)}</h3>
              <p class="ev-card-desc">${escapeHtml(ev.description)}</p>
            </div>
            <div>
              <div class="ev-card-meta">
                <span class="ev-chip">${escapeHtml(ev.dateTime)}</span>
                <span class="ev-chip">${escapeHtml(ev.venue)}</span>
                <span class="ev-chip">Team: ${escapeHtml(ev.teamSize)}</span>
                <span class="ev-chip">${ruleCount} Rules</span>
              </div>
              <div class="ev-card-actions">
                <button type="button" class="btn ${isDark ? "btn-outline-paper" : "btn-outline"} btn-sm" data-learn-event="${escapeHtml(ev.id)}">
                  Details &amp; Rules
                </button>
                <button type="button" class="btn btn-red btn-sm magnetic" data-magnetic data-reg-event="${escapeHtml(ev.id)}">
                  Register ↗
                </button>
              </div>
            </div>
          </article>
        `;
      })
      .join("");

    // Replace inline style above cleanly without violating strict CSP
    grid.querySelectorAll(".ev-card-actions").forEach((el) => {
      el.removeAttribute("style");
      el.classList.add("modal-cta-row");
    });

    grid.querySelectorAll("[data-learn-event]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-learn-event");
        const ev = config.events.find((x) => x.id === id);
        if (ev) openEventModal(ev, btn);
      });
    });

    grid.querySelectorAll("[data-reg-event]").forEach((btn) => {
      btn.addEventListener("click", () => {
        jumpToRegisterWithEvent(btn.getAttribute("data-reg-event"));
      });
    });
  }

  function jumpToRegisterWithEvent(eventId) {
    const select = document.getElementById("enr-event");
    if (select && eventId) {
      select.value = eventId;
      select.dispatchEvent(new Event("change"));
    }
    const form = document.getElementById("enrollment-form");
    const conf = document.getElementById("enroll-confirmation");
    if (form && conf) {
      form.hidden = false;
      conf.hidden = true;
    }
    const sec = document.getElementById("register");
    if (sec) sec.scrollIntoView({ behavior: "smooth" });
  }

  function openEventModal(ev, trigger) {
    const modal = document.getElementById("event-modal");
    const body = document.getElementById("modal-event-body");
    const closeBtn = document.getElementById("modal-close-btn");
    if (!modal || !body) return;

    lastFocusedEl = trigger || document.activeElement;
    setText("modal-event-num", ev.number || "01");

    const rules = Array.isArray(ev.rules) ? ev.rules : [];
    body.innerHTML = `
      <span class="eyebrow eyebrow-red">${escapeHtml(ev.category)} · ${escapeHtml(ev.tagline || "")}</span>
      <h3 class="modal-title" id="modal-event-title">${escapeHtml(ev.title)}</h3>
      <p class="modal-desc">${escapeHtml(ev.description)}</p>

      <div class="modal-meta-grid">
        <div class="modal-meta-item"><span>Date &amp; Time</span><strong>${escapeHtml(ev.dateTime)}</strong></div>
        <div class="modal-meta-item"><span>Venue</span><strong>${escapeHtml(ev.venue)}</strong></div>
        <div class="modal-meta-item"><span>Team Requirements</span><strong>${escapeHtml(ev.teamSize)}</strong></div>
        <div class="modal-meta-item"><span>Prize Pool</span><strong>${escapeHtml(ev.prizePool || "TBA")}</strong></div>
      </div>

      <span class="eyebrow eyebrow-red">RULES &amp; GUIDELINES (${rules.length})</span>
      <ol class="modal-rules">
        ${rules
          .map(
            (r, i) => `<li><span class="rule-idx">${String(i + 1).padStart(2, "0")}</span><span>${escapeHtml(r)}</span></li>`
          )
          .join("")}
      </ol>

      <div class="modal-cta-row">
        <button type="button" class="btn btn-red btn-sm" id="modal-reg-btn">Register for ${escapeHtml(ev.title)} ↗</button>
        <button type="button" class="btn btn-outline btn-sm" id="modal-dismiss-btn">Close</button>
      </div>
    `;

    document.getElementById("modal-reg-btn")?.addEventListener("click", () => {
      closeEventModal();
      jumpToRegisterWithEvent(ev.id);
    });
    document.getElementById("modal-dismiss-btn")?.addEventListener("click", closeEventModal);

    modal.hidden = false;
    document.body.classList.add("modal-open");
    if (closeBtn) closeBtn.focus();
  }

  function closeEventModal() {
    const modal = document.getElementById("event-modal");
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    document.body.classList.remove("modal-open");
    if (lastFocusedEl && typeof lastFocusedEl.focus === "function") lastFocusedEl.focus();
  }

  /* --------------------------------------------------------------------------
     4. Schedule, Speakers & Optional Sponsors
     -------------------------------------------------------------------------- */
  function renderScheduleFilters() {
    const container = document.getElementById("schedule-day-filters");
    if (!container) return;
    const days = [
      { id: "all", label: "All Days" },
      { id: "day1", label: "Day 01 · Dec 11" },
      { id: "day2", label: "Day 02 · Dec 12" },
    ];
    container.innerHTML = days
      .map(
        (d) => `<button type="button" class="filter-btn ${d.id === activeDay ? "active" : ""}" data-day="${escapeHtml(d.id)}">${escapeHtml(d.label)}</button>`
      )
      .join("");
    container.querySelectorAll("[data-day]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeDay = btn.getAttribute("data-day") || "all";
        container.querySelectorAll("[data-day]").forEach((b) =>
          b.classList.toggle("active", b.getAttribute("data-day") === activeDay)
        );
        renderScheduleTimeline(true);
      });
    });
  }

  function renderScheduleTimeline(immediate) {
    const list = document.getElementById("schedule-timeline");
    if (!list) return;
    const rows = config.schedule.filter((item) => activeDay === "all" || item.day === activeDay);
    list.innerHTML = rows
      .map(
        (item, idx) => `
          <li class="timeline-row reveal ${immediate ? "is-visible" : ""}">
            <span class="timeline-dot" aria-hidden="true"></span>
            <div class="timeline-num">${escapeHtml(item.number || String(idx + 1).padStart(2, "0"))}</div>
            <div class="timeline-when">
              <span class="timeline-day-badge">${escapeHtml(item.dayLabel)}</span>
              <span class="timeline-time">${escapeHtml(item.time)}</span>
              <span class="timeline-cat">${escapeHtml(item.category)}</span>
            </div>
            <div class="timeline-content">
              <h3>${escapeHtml(item.title)}</h3>
              <p>${escapeHtml(item.description)}</p>
              <span class="timeline-loc">LOC // ${escapeHtml(item.location)}</span>
            </div>
          </li>
        `
      )
      .join("");
  }

  /* --------------------------------------------------------------------------
     4b. Interactive Event Video Player & Timestamp Scrubber
     -------------------------------------------------------------------------- */
  let videoRafId = null;

  function formatSec(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }

  function safeVideoUrl(raw) {
    const trimmed = String(raw || "").trim();
    if (!trimmed || trimmed === "demo") return "demo";
    if (trimmed.startsWith("/videos/") && !trimmed.includes("..")) return trimmed;
    return safeExternalUrl(trimmed) || "demo";
  }

  function parseVideoKind(url) {
    if (!url || url === "demo") return { kind: "demo", isVertical: false };
    const isShort = /youtube\.com\/shorts\//i.test(url);
    const yt = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/);
    if (yt) return { kind: "youtube", id: yt[1], isVertical: isShort };
    const vimeo = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
    if (vimeo) return { kind: "vimeo", id: vimeo[1], isVertical: false };
    return { kind: "native", src: url, isVertical: false };
  }

  function ratioKeyToClass(key) {
    switch (key) {
      case "9:16":
        return "ratio-9-16";
      case "4:5":
        return "ratio-4-5";
      case "1:1":
        return "ratio-1-1";
      case "4:3":
        return "ratio-4-3";
      default:
        return "ratio-16-9";
    }
  }

  function detectRatioKey(w, h) {
    if (!w || !h) return "16:9";
    const r = w / h;
    if (r < 0.68) return "9:16";
    if (r < 0.9) return "4:5";
    if (r < 1.15) return "1:1";
    if (r < 1.55) return "4:3";
    return "16:9";
  }

  function applyStageRatio(stage, ratioKey, badgeEl, prefix) {
    const classes = ["ratio-9-16", "ratio-4-5", "ratio-1-1", "ratio-4-3", "ratio-16-9"];
    stage.classList.remove(...classes);
    stage.classList.add(ratioKeyToClass(ratioKey));
    if (badgeEl && prefix) {
      badgeEl.textContent = `${prefix} · ${ratioKey}`;
    }
  }

  function renderVideoSection() {
    const vCfg = config.video || BASE.video;
    if (!vCfg) return;

    setText("video-eyebrow", vCfg.eyebrow || "04 // FILM ARCHIVE");
    setText("video-heading", vCfg.heading || "EVENT REEL & HIGHLIGHTS");
    setText("video-description", vCfg.description || "");
    setText("video-title", vCfg.title || config.site.eventName);

    const stage = document.getElementById("video-stage");
    const controls = document.getElementById("video-controls");
    const playBtn = document.getElementById("video-play-btn");
    const scrubber = document.getElementById("video-scrubber");
    const timeDisplay = document.getElementById("video-time-display");
    const speedBtn = document.getElementById("video-speed-btn");
    const muteBtn = document.getElementById("video-mute-btn");
    const fsBtn = document.getElementById("video-fs-btn");
    const chaptersEl = document.getElementById("video-chapters");
    const badgeEl = document.getElementById("video-source-badge");
    if (!stage || !scrubber || !chaptersEl) return;

    if (videoRafId) {
      cancelAnimationFrame(videoRafId);
      videoRafId = null;
    }

    const chapters = (Array.isArray(vCfg.chapters) && vCfg.chapters.length
      ? vCfg.chapters
      : [{ time: 0, label: "Start" }])
      .slice()
      .sort((a, b) => (Number(a.time) || 0) - (Number(b.time) || 0));

    chaptersEl.innerHTML = chapters
      .map(
        (ch, idx) => `
          <button type="button" class="chapter-btn ${idx === 0 ? "is-active" : ""}" data-ch-time="${Math.max(0, Number(ch.time) || 0)}">
            <span class="chapter-time">${formatSec(ch.time)}</span>
            <span class="chapter-label">${escapeHtml(ch.label)}</span>
          </button>
        `
      )
      .join("");

    function highlightChapter(currSec) {
      let activeIdx = 0;
      const t = Number(currSec) || 0;
      chapters.forEach((ch, idx) => {
        if (t + 0.25 >= (Number(ch.time) || 0)) activeIdx = idx;
      });
      chaptersEl.querySelectorAll(".chapter-btn").forEach((btn, idx) => {
        btn.classList.toggle("is-active", idx === activeIdx);
      });
    }

    const configuredRatio = String(vCfg.aspectRatio || "auto").trim();
    const resolvedUrl = safeVideoUrl(vCfg.videoUrl);
    const parsed = parseVideoKind(resolvedUrl);

    if (parsed.kind === "native") {
      const initialRatio = configuredRatio !== "auto" ? configuredRatio : "16:9";
      applyStageRatio(stage, initialRatio, badgeEl, "EVENT FILM");
      if (controls) controls.hidden = false;

      stage.innerHTML = `
        <video id="native-event-video" preload="metadata" playsinline src="${escapeHtml(parsed.src)}"></video>
        <div class="cinema-play-overlay" id="cinema-play-overlay">
          <button type="button" class="cinema-big-play" aria-label="Play video">▶</button>
        </div>
      `;

      const videoEl = document.getElementById("native-event-video");
      const overlay = document.getElementById("cinema-play-overlay");
      const speeds = [1, 1.5, 2];
      let speedIdx = 0;
      let isScrubbing = false;
      let pendingSeekSec = null;

      function getDuration() {
        return Number.isFinite(videoEl.duration) && videoEl.duration > 0
          ? videoEl.duration
          : Number(vCfg.durationSeconds) > 0
            ? Number(vCfg.durationSeconds)
            : 30;
      }

      function syncUi(overrideTime) {
        const dur = getDuration();
        const cur = typeof overrideTime === "number" ? overrideTime : videoEl.currentTime || 0;
        if (!isScrubbing && dur > 0) {
          scrubber.value = String(Math.round((Math.min(dur, Math.max(0, cur)) / dur) * 1000));
        }
        if (timeDisplay) timeDisplay.textContent = `${formatSec(cur)} / ${formatSec(dur)}`;
        highlightChapter(cur);
      }

      function nativePlayLoop() {
        if (!videoEl || !document.body.contains(videoEl) || videoEl.paused || videoEl.ended) {
          videoRafId = null;
          return;
        }
        syncUi();
        videoRafId = requestAnimationFrame(nativePlayLoop);
      }

      function togglePlay() {
        if (videoEl.paused) {
          videoEl.play().catch(() => {});
        } else {
          videoEl.pause();
        }
      }

      function seekToSeconds(sec) {
        const dur = getDuration();
        const clamped = Math.max(0, Math.min(dur, Number(sec) || 0));
        isScrubbing = false;
        syncUi(clamped);
        if (videoEl.readyState >= 1) {
          pendingSeekSec = null;
          videoEl.currentTime = clamped;
        } else {
          pendingSeekSec = clamped;
        }
      }

      function applyNativeAspect() {
        if (configuredRatio === "auto" && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
          const detected = detectRatioKey(videoEl.videoWidth, videoEl.videoHeight);
          applyStageRatio(stage, detected, badgeEl, "EVENT REEL");
        }
      }

      videoEl.addEventListener("loadedmetadata", () => {
        applyNativeAspect();
        if (pendingSeekSec !== null) {
          const dur = getDuration();
          videoEl.currentTime = Math.max(0, Math.min(dur, pendingSeekSec));
          pendingSeekSec = null;
        }
        syncUi();
      });

      videoEl.addEventListener("canplay", () => {
        if (pendingSeekSec !== null) {
          const dur = getDuration();
          videoEl.currentTime = Math.max(0, Math.min(dur, pendingSeekSec));
          pendingSeekSec = null;
          syncUi();
        }
      });

      videoEl.addEventListener("durationchange", () => syncUi());
      videoEl.addEventListener("timeupdate", () => syncUi());
      videoEl.addEventListener("seeked", () => syncUi());
      videoEl.addEventListener("ended", () => {
        if (playBtn) playBtn.textContent = "PLAY";
        if (overlay) overlay.classList.remove("is-playing");
        if (videoRafId) {
          cancelAnimationFrame(videoRafId);
          videoRafId = null;
        }
        syncUi();
      });
      videoEl.addEventListener("play", () => {
        if (playBtn) playBtn.textContent = "PAUSE";
        if (overlay) overlay.classList.add("is-playing");
        if (!videoRafId) videoRafId = requestAnimationFrame(nativePlayLoop);
      });
      videoEl.addEventListener("pause", () => {
        if (playBtn) playBtn.textContent = "PLAY";
        if (overlay) overlay.classList.remove("is-playing");
        if (videoRafId) {
          cancelAnimationFrame(videoRafId);
          videoRafId = null;
        }
      });

      stage.onclick = togglePlay;
      stage.onkeydown = (e) => {
        if (e.key === " " || e.key === "Enter" || e.key.toLowerCase() === "k") {
          e.preventDefault();
          togglePlay();
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          seekToSeconds((videoEl.currentTime || 0) + 5);
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          seekToSeconds((videoEl.currentTime || 0) - 5);
        } else if (e.key.toLowerCase() === "m") {
          videoEl.muted = !videoEl.muted;
          if (muteBtn) muteBtn.textContent = videoEl.muted ? "UNMUTE" : "MUTE";
        }
      };
      if (playBtn) playBtn.onclick = togglePlay;

      scrubber.onpointerdown = () => { isScrubbing = true; };
      scrubber.ontouchstart = () => { isScrubbing = true; };
      scrubber.oninput = () => {
        isScrubbing = true;
        const dur = getDuration();
        const target = Math.max(0, Math.min(dur, (Number(scrubber.value) / 1000) * dur));
        if (videoEl.readyState >= 1) {
          videoEl.currentTime = target;
        } else {
          pendingSeekSec = target;
        }
        if (timeDisplay) timeDisplay.textContent = `${formatSec(target)} / ${formatSec(dur)}`;
        highlightChapter(target);
      };
      const finishScrub = () => {
        if (!isScrubbing) return;
        const dur = getDuration();
        const target = Math.max(0, Math.min(dur, (Number(scrubber.value) / 1000) * dur));
        isScrubbing = false;
        if (videoEl.readyState >= 1) {
          videoEl.currentTime = target;
        } else {
          pendingSeekSec = target;
        }
        syncUi(target);
      };
      scrubber.onchange = finishScrub;
      scrubber.onpointerup = finishScrub;
      scrubber.ontouchend = finishScrub;

      if (speedBtn) {
        speedBtn.onclick = () => {
          speedIdx = (speedIdx + 1) % speeds.length;
          videoEl.playbackRate = speeds[speedIdx];
          speedBtn.textContent = `${speeds[speedIdx]}x`;
        };
      }
      if (muteBtn) {
        muteBtn.textContent = videoEl.muted ? "UNMUTE" : "MUTE";
        muteBtn.onclick = () => {
          videoEl.muted = !videoEl.muted;
          muteBtn.textContent = videoEl.muted ? "UNMUTE" : "MUTE";
        };
      }
      if (fsBtn) {
        fsBtn.onclick = () => {
          const deck = stage.closest(".cinema-deck");
          if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
          else if (deck && deck.requestFullscreen) deck.requestFullscreen().catch(() => {});
        };
      }

      chaptersEl.querySelectorAll(".chapter-btn").forEach((btn) => {
        btn.onclick = () => {
          const targetSec = Number(btn.getAttribute("data-ch-time")) || 0;
          seekToSeconds(targetSec);
          if (videoEl.paused) videoEl.play().catch(() => {});
        };
      });

      syncUi();
      return;
    }

    if (parsed.kind === "youtube" || parsed.kind === "vimeo") {
      const ratio = configuredRatio !== "auto" ? configuredRatio : parsed.isVertical ? "9:16" : "16:9";
      applyStageRatio(stage, ratio, badgeEl, parsed.kind.toUpperCase());
      if (controls) controls.hidden = true;

      const buildIframeSrc = (startSec, autoplay) => {
        const s = Math.max(0, Math.floor(startSec));
        if (parsed.kind === "youtube") {
          const originParam = encodeURIComponent(window.location.origin);
          return `https://www.youtube-nocookie.com/embed/${parsed.id}?enablejsapi=1&rel=0&origin=${originParam}&start=${s}&autoplay=${autoplay ? 1 : 0}`;
        }
        return `https://player.vimeo.com/video/${parsed.id}?autoplay=${autoplay ? 1 : 0}#t=${s}s`;
      };

      stage.innerHTML = `<iframe id="embed-event-iframe" src="${buildIframeSrc(0, false)}" title="${escapeHtml(vCfg.title)}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen></iframe>`;
      stage.onclick = null;
      stage.onkeydown = null;

      let embedReady = false;
      let pendingEmbedSeek = null;
      const iframeEl = document.getElementById("embed-event-iframe");
      if (iframeEl) {
        iframeEl.addEventListener("load", () => {
          embedReady = true;
          if (pendingEmbedSeek !== null && parsed.kind === "youtube" && iframeEl.contentWindow) {
            iframeEl.contentWindow.postMessage(JSON.stringify({ event: "command", func: "seekTo", args: [pendingEmbedSeek, true] }), "*");
            iframeEl.contentWindow.postMessage(JSON.stringify({ event: "command", func: "playVideo", args: [] }), "*");
            pendingEmbedSeek = null;
          }
        });
      }

      chaptersEl.querySelectorAll(".chapter-btn").forEach((btn) => {
        btn.onclick = () => {
          const t = Math.max(0, Number(btn.getAttribute("data-ch-time")) || 0);
          highlightChapter(t);
          const iframe = document.getElementById("embed-event-iframe");
          if (iframe) {
            if (parsed.kind === "youtube" && embedReady && iframe.contentWindow) {
              iframe.contentWindow.postMessage(JSON.stringify({ event: "command", func: "seekTo", args: [t, true] }), "*");
              iframe.contentWindow.postMessage(JSON.stringify({ event: "command", func: "playVideo", args: [] }), "*");
            } else {
              pendingEmbedSeek = t;
              iframe.src = buildIframeSrc(t, true);
            }
          }
        };
      });
      return;
    }

    // Built-in Interactive Preview Reel (Adapts dynamically to chosen ratio, e.g. 9:16 or 16:9, + timestamp scrubbing)
    const demoRatio = configuredRatio !== "auto" ? configuredRatio : "16:9";
    applyStageRatio(stage, demoRatio, badgeEl, "INTERACTIVE REEL");
    if (controls) controls.hidden = false;

    const canvasDims = {
      "9:16": [540, 960],
      "4:5": [640, 800],
      "1:1": [720, 720],
      "4:3": [800, 600],
      "16:9": [960, 540],
    };
    const [cw, chPx] = canvasDims[demoRatio] || [960, 540];

    stage.innerHTML = `
      <canvas id="cinema-preview-canvas" width="${cw}" height="${chPx}"></canvas>
      <div class="cinema-play-overlay" id="cinema-play-overlay">
        <button type="button" class="cinema-big-play" aria-label="Play event preview reel">▶</button>
      </div>
    `;

    const canvas = document.getElementById("cinema-preview-canvas");
    const overlay = document.getElementById("cinema-play-overlay");
    const ctx = canvas ? canvas.getContext("2d") : null;
    const totalDur = Number(vCfg.durationSeconds) > 0 ? Number(vCfg.durationSeconds) : 30;
    const speeds = [1, 1.5, 2];
    let speedIdx = 0;
    let isPlaying = false;
    let currentTime = 0;
    let lastTs = performance.now();

    function getActiveChapter(sec) {
      let curr = chapters[0];
      const t = Number(sec) || 0;
      chapters.forEach((ch) => {
        if (t + 0.25 >= (Number(ch.time) || 0)) curr = ch;
      });
      return curr;
    }

    function drawReelFrame() {
      if (!ctx || !canvas) return;
      const w = canvas.width;
      const h = canvas.height;
      const portrait = h > w;
      const padX = portrait ? 36 : 64;
      const ch = getActiveChapter(currentTime);

      ctx.fillStyle = "#080808";
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = "rgba(242, 240, 233, 0.08)";
      ctx.lineWidth = 1;
      const offset = (currentTime * 32) % 48;
      for (let x = -48 + offset; x < w; x += 48) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
      }
      for (let y = 0; y < h; y += 48) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      }

      const slashShift = Math.sin(currentTime * 0.8) * 36;
      ctx.fillStyle = "rgba(143, 23, 23, 0.28)";
      ctx.beginPath();
      ctx.moveTo(w * 0.65 + slashShift, 0);
      ctx.lineTo(w * 0.92 + slashShift, 0);
      ctx.lineTo(w * 0.72 + slashShift, h);
      ctx.lineTo(w * 0.45 + slashShift, h);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = "#F2F0E9";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let x = padX; x <= w - padX; x += 8) {
        const wave = Math.sin(x * 0.025 + currentTime * 4.5) * 26 * Math.cos(currentTime * 1.2 + x * 0.005);
        const y = h * 0.72 + wave;
        if (x === padX) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      ctx.fillStyle = "#8F1717";
      ctx.font = `600 ${portrait ? 14 : 16}px 'JetBrains Mono', monospace`;
      ctx.textAlign = "left";
      ctx.fillText(`TIMESTAMP ${formatSec(currentTime)} // CHAPTER`, padX, portrait ? 110 : 86);

      ctx.fillStyle = "#F2F0E9";
      ctx.font = `700 ${portrait ? 44 : 58}px 'Antonio', sans-serif`;
      const label = (ch ? ch.label : vCfg.title).toUpperCase();
      ctx.fillText(label.slice(0, portrait ? 20 : 32), padX, portrait ? 170 : 156);

      ctx.fillStyle = "#D6D3CC";
      ctx.font = `500 ${portrait ? 17 : 20}px 'Space Grotesk', sans-serif`;
      ctx.fillText(`${config.site.eventName} · ${config.site.datesLabel}`, padX, portrait ? 212 : 198);

      ctx.fillStyle = "rgba(242, 240, 233, 0.55)";
      ctx.font = "500 12px 'JetBrains Mono', monospace";
      ctx.fillText("UPLOAD REEL OR PASTE VIDEO LINK IN ADMIN", padX, h - 38);
    }

    function updateUiFromTime() {
      scrubber.value = String(Math.round((currentTime / totalDur) * 1000));
      if (timeDisplay) timeDisplay.textContent = `${formatSec(currentTime)} / ${formatSec(totalDur)}`;
      highlightChapter(currentTime);
      drawReelFrame();
    }

    function tick(now) {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      if (isPlaying) {
        currentTime += dt * speeds[speedIdx];
        if (currentTime >= totalDur) {
          currentTime = 0;
        }
        updateUiFromTime();
        videoRafId = requestAnimationFrame(tick);
      } else {
        videoRafId = null;
      }
    }

    function setPlaying(next) {
      isPlaying = next;
      if (playBtn) playBtn.textContent = isPlaying ? "PAUSE" : "PLAY";
      if (overlay) overlay.classList.toggle("is-playing", isPlaying);
      if (isPlaying) {
        lastTs = performance.now();
        if (!videoRafId) videoRafId = requestAnimationFrame(tick);
      }
    }

    stage.onclick = () => setPlaying(!isPlaying);
    stage.onkeydown = (e) => {
      if (e.key === " " || e.key === "Enter" || e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPlaying(!isPlaying);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        currentTime = Math.min(totalDur, currentTime + 5);
        updateUiFromTime();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        currentTime = Math.max(0, currentTime - 5);
        updateUiFromTime();
      }
    };
    if (playBtn) playBtn.onclick = () => setPlaying(!isPlaying);

    scrubber.oninput = () => {
      currentTime = Math.max(0, Math.min(totalDur, (Number(scrubber.value) / 1000) * totalDur));
      updateUiFromTime();
    };
    scrubber.onchange = () => {
      currentTime = Math.max(0, Math.min(totalDur, (Number(scrubber.value) / 1000) * totalDur));
      updateUiFromTime();
    };

    if (speedBtn) {
      speedBtn.onclick = () => {
        speedIdx = (speedIdx + 1) % speeds.length;
        speedBtn.textContent = `${speeds[speedIdx]}x`;
      };
    }
    if (muteBtn) {
      muteBtn.textContent = "MUTE";
      muteBtn.onclick = () => {
        muteBtn.textContent = muteBtn.textContent === "MUTE" ? "UNMUTE" : "MUTE";
      };
    }
    if (fsBtn) {
      fsBtn.onclick = () => {
        const deck = stage.closest(".cinema-deck");
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        else if (deck && deck.requestFullscreen) deck.requestFullscreen().catch(() => {});
      };
    }

    chaptersEl.querySelectorAll(".chapter-btn").forEach((btn) => {
      btn.onclick = () => {
        currentTime = Math.max(0, Math.min(totalDur, Number(btn.getAttribute("data-ch-time")) || 0));
        updateUiFromTime();
        setPlaying(true);
      };
    });

    updateUiFromTime();
  }

  function renderSponsors() {
    const sec = document.getElementById("sponsors");
    const grid = document.getElementById("sponsors-grid");
    if (!sec || !grid) return;
    const list = Array.isArray(config.sponsors) ? config.sponsors : [];
    if (list.length === 0) {
      sec.hidden = true;
      return;
    }
    sec.hidden = false;
    grid.innerHTML = list
      .map(
        (s) => `
          <div class="sponsor-card">
            <span>${escapeHtml(s.tier || "PARTNER")}</span>
            <strong>${escapeHtml(s.name)}</strong>
          </div>
        `
      )
      .join("");
  }

  /* --------------------------------------------------------------------------
     5. Registration -> Backend API (/api/enroll)
     -------------------------------------------------------------------------- */
  function parseTeamBounds(teamSizeStr) {
    const raw = String(teamSizeStr || "");
    const nums = (raw.match(/\d+/g) || [])
      .map((n) => parseInt(n, 10))
      .filter((n) => Number.isFinite(n) && n >= 1 && n <= 6);
    if (nums.length === 1) {
      return { min: nums[0], max: nums[0], isFixed: true };
    }
    if (nums.length >= 2) {
      const min = Math.min(...nums);
      const max = Math.max(...nums);
      return { min, max, isFixed: min === max };
    }
    if (/solo/i.test(raw)) return { min: 1, max: 1, isFixed: true };
    return { min: 1, max: 4, isFixed: false };
  }

  function populateEventSelect() {
    const select = document.getElementById("enr-event");
    if (!select) return;
    const prev = select.value;
    select.innerHTML =
      `<option value="">Choose a technical event</option>` +
      config.events
        .map(
          (ev) =>
            `<option value="${escapeHtml(ev.id)}">${escapeHtml(ev.title)} (${escapeHtml(ev.teamSize)})</option>`
        )
        .join("");
    if (prev && config.events.some((ev) => ev.id === prev)) {
      select.value = prev;
    }
    select.dispatchEvent(new Event("change"));
  }

  function setupRegistration() {
    const form = document.getElementById("enrollment-form");
    const confirmation = document.getElementById("enroll-confirmation");
    const serverErr = document.getElementById("enroll-server-error");
    const submitBtn = document.getElementById("enroll-submit-btn");
    const eventSelect = document.getElementById("enr-event");
    const membersSelect = document.getElementById("enr-members");
    const membersField = document.getElementById("enr-members-field");
    const teamRow = document.getElementById("enr-team-row");
    const fixedNote = document.getElementById("team-fixed-note");
    const otherWrap = document.getElementById("team-members-wrap");
    const otherGrid = document.getElementById("team-members-fields");
    const otherSub = document.getElementById("team-members-sub");
    if (!form) return;

    function setFieldError(name, msg) {
      const errEl = document.getElementById(`err-${name}`);
      if (errEl) {
        errEl.textContent = msg;
        const field = errEl.closest(".field");
        if (field) field.classList.toggle("has-error", Boolean(msg));
      }
    }

    function readDraftOtherMembers() {
      const draft = {};
      if (!otherGrid) return draft;
      otherGrid.querySelectorAll(".member-card-group").forEach((card) => {
        const idx = card.getAttribute("data-member-idx");
        draft[idx] = {
          fullName: card.querySelector("[data-m-k='fullName']")?.value || "",
          department: card.querySelector("[data-m-k='department']")?.value || "",
          year: card.querySelector("[data-m-k='year']")?.value || "",
          phone: card.querySelector("[data-m-k='phone']")?.value || "",
        };
      });
      return draft;
    }

    function renderOtherMembersFields(teamCount) {
      if (!otherWrap || !otherGrid) return;
      const needed = Math.max(0, (parseInt(teamCount, 10) || 1) - 1);
      if (needed <= 0) {
        otherWrap.hidden = true;
        otherGrid.innerHTML = "";
        return;
      }

      const prevDraft = readDraftOtherMembers();
      if (otherSub) {
        otherSub.textContent = `Enter details for ${needed} additional team member${needed > 1 ? "s" : ""} (Member 2${needed > 1 ? ` – Member ${needed + 1}` : ""}).`;
      }

      const cards = [];
      for (let i = 0; i < needed; i += 1) {
        const mNum = i + 2;
        const saved = prevDraft[String(i)] || {};
        const yearOpts = ["1st Year", "2nd Year", "3rd Year", "4th Year", "Postgraduate"]
          .map((yr) => `<option value="${yr}" ${saved.year === yr ? "selected" : ""}>${yr}</option>`)
          .join("");
        cards.push(`
          <div class="member-card-group" data-member-idx="${i}">
            <div class="member-card-header">
              <strong>MEMBER 0${mNum}</strong>
              <span>CO-PARTICIPANT</span>
            </div>
            <div class="form-row-2">
              <div class="field">
                <label for="m-${i}-name">Member ${mNum} Full Name *</label>
                <input type="text" id="m-${i}-name" data-m-k="fullName" placeholder="Full Name" value="${escapeHtml(saved.fullName || "")}" required />
                <span class="field-error" id="err-m-${i}-fullName"></span>
              </div>
              <div class="field">
                <label for="m-${i}-dept">Department *</label>
                <input type="text" id="m-${i}-dept" data-m-k="department" placeholder="e.g. CSE / ECE" value="${escapeHtml(saved.department || "")}" required />
                <span class="field-error" id="err-m-${i}-department"></span>
              </div>
            </div>
            <div class="form-row-2">
              <div class="field">
                <label for="m-${i}-year">Year *</label>
                <select id="m-${i}-year" data-m-k="year" required>
                  <option value="">Select year</option>
                  ${yearOpts}
                </select>
                <span class="field-error" id="err-m-${i}-year"></span>
              </div>
              <div class="field">
                <label for="m-${i}-phone">Phone Number *</label>
                <input type="tel" id="m-${i}-phone" data-m-k="phone" placeholder="+91 98765 43210" value="${escapeHtml(saved.phone || "")}" required />
                <span class="field-error" id="err-m-${i}-phone"></span>
              </div>
            </div>
          </div>
        `);
      }
      otherGrid.innerHTML = cards.join("");
      otherWrap.hidden = false;
    }

    function getCurrentBounds() {
      const evId = eventSelect ? eventSelect.value : "";
      const ev = config.events.find((x) => x.id === evId);
      if (!ev) return { min: 1, max: 4, isFixed: false };
      return parseTeamBounds(ev.teamSize);
    }

    function syncTeamControls() {
      const bounds = getCurrentBounds();
      if (membersSelect) {
        const prevVal = membersSelect.value;
        const opts = [`<option value="">Select size</option>`];
        for (let n = bounds.min; n <= bounds.max; n += 1) {
          opts.push(`<option value="${n}">${n} Member${n > 1 ? "s" : " (Solo)"}</option>`);
        }
        membersSelect.innerHTML = opts.join("");

        if (bounds.isFixed) {
          membersSelect.value = String(bounds.min);
          if (membersField) membersField.hidden = true;
          if (teamRow) teamRow.classList.add("is-single-col");
          if (fixedNote) {
            fixedNote.textContent =
              bounds.min === 2
                ? "DUO EVENT (2 MEMBERS REQUIRED) — ENTER YOUR TEAMMATE DETAILS BELOW."
                : bounds.min === 1
                  ? "SOLO ENTRY EVENT — SINGLE PARTICIPANT REGISTRATION."
                  : `FIXED TEAM SIZE: ${bounds.min} MEMBERS — ENTER CO-MEMBER DETAILS BELOW.`;
            fixedNote.hidden = false;
          }
          renderOtherMembersFields(bounds.min);
        } else {
          if (membersField) membersField.hidden = false;
          if (teamRow) teamRow.classList.remove("is-single-col");
          if (fixedNote) fixedNote.hidden = true;
          const prevNum = parseInt(prevVal, 10);
          if (Number.isFinite(prevNum) && prevNum >= bounds.min && prevNum <= bounds.max) {
            membersSelect.value = String(prevNum);
          } else if (bounds.min > 1) {
            membersSelect.value = String(bounds.min);
          } else {
            membersSelect.value = "";
          }
          renderOtherMembersFields(parseInt(membersSelect.value || "1", 10) || 1);
        }
      }
      setFieldError("teamMembers", "");
    }

    eventSelect?.addEventListener("change", syncTeamControls);
    membersSelect?.addEventListener("change", () => {
      renderOtherMembersFields(parseInt(membersSelect.value || "1", 10) || 1);
      setFieldError("teamMembers", "");
    });

    syncTeamControls();

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (serverErr) {
        serverErr.hidden = true;
        serverErr.textContent = "";
      }

      const fd = new FormData(form);
      const bounds = getCurrentBounds();
      const rawMembers = bounds.isFixed
        ? String(bounds.min)
        : (fd.get("teamMembers") || "").toString().trim();

      const values = {
        fullName: (fd.get("fullName") || "").toString().trim(),
        email: (fd.get("email") || "").toString().trim(),
        phone: (fd.get("phone") || "").toString().trim(),
        department: (fd.get("department") || "").toString().trim(),
        year: (fd.get("year") || "").toString().trim(),
        eventId: (fd.get("eventId") || "").toString().trim(),
        teamName: (fd.get("teamName") || "").toString().trim(),
        teamMembers: rawMembers,
      };

      const teamCount = parseInt(values.teamMembers || "0", 10);
      let isValid = true;
      [
        ["fullName", values.fullName.length >= 2, "Enter your full name (min 2 chars)."],
        ["email", /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email), "Enter a valid email address."],
        ["phone", /^[+\d\s()-]{7,18}$/.test(values.phone), "Enter a valid phone number."],
        ["department", values.department.length >= 2, "Enter your department."],
        ["year", Boolean(values.year), "Select year of study."],
        ["eventId", Boolean(values.eventId), "Select an event."],
        ["teamName", values.teamName.length >= 2, "Enter a team name (or 'Solo')."],
        ["teamMembers", Number.isFinite(teamCount) && teamCount >= bounds.min && teamCount <= bounds.max, "Select valid team size."],
      ].forEach(([field, ok, msg]) => {
        setFieldError(field, ok ? "" : msg);
        if (!ok) isValid = false;
      });

      const otherMembers = [];
      if (Number.isFinite(teamCount) && teamCount > 1 && otherGrid) {
        for (let i = 0; i < teamCount - 1; i += 1) {
          const card = otherGrid.querySelector(`[data-member-idx="${i}"]`);
          const mData = {
            fullName: (card?.querySelector("[data-m-k='fullName']")?.value || "").trim(),
            department: (card?.querySelector("[data-m-k='department']")?.value || "").trim(),
            year: (card?.querySelector("[data-m-k='year']")?.value || "").trim(),
            phone: (card?.querySelector("[data-m-k='phone']")?.value || "").trim(),
          };
          [
            [`m-${i}-fullName`, mData.fullName.length >= 2, "Enter member's full name."],
            [`m-${i}-department`, mData.department.length >= 2, "Enter department."],
            [`m-${i}-year`, Boolean(mData.year), "Select year."],
            [`m-${i}-phone`, /^[+\d\s()-]{7,18}$/.test(mData.phone), "Enter valid phone number."],
          ].forEach(([fid, ok, msg]) => {
            setFieldError(fid, ok ? "" : msg);
            if (!ok) isValid = false;
          });
          otherMembers.push(mData);
        }
      }

      if (!isValid) return;

      const evObj = config.events.find((ev) => ev.id === values.eventId);
      const payload = {
        ...values,
        eventTitle: evObj ? evObj.title : values.eventId,
        otherMembers,
      };

      if (submitBtn) submitBtn.disabled = true;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10000);

      try {
        const res = await fetch("/api/enroll", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          credentials: "same-origin",
          signal: controller.signal,
        });
        const body = await res.json();
        if (!res.ok || !body.ok) {
          throw new Error(body.error || "Unable to complete registration.");
        }

        const rec = body.enrollment;
        form.hidden = true;
        if (confirmation) {
          const rawIssued = rec.submittedAt || rec.createdAt;
          const issuedDate = rawIssued ? new Date(rawIssued) : new Date();
          const expiresDate = rec.expiresAt
            ? new Date(rec.expiresAt)
            : new Date(issuedDate.getTime() + 10 * 24 * 60 * 60 * 1000);
          const fmtDate = (d) =>
            Number.isNaN(d.getTime())
              ? "10 Days from Issue"
              : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
          const qrToken = String(rec.qrToken || rec.enrollmentId || "");
          const othersList = Array.isArray(rec.otherMembers) ? rec.otherMembers : [];
          const othersHtml = othersList.length
            ? `<div class="pass-members-list"><span>Additional Team Members</span>${othersList
                .map(
                  (m, idx) =>
                    `<div class="pass-member-row"><strong>M${idx + 2}: ${escapeHtml(m.fullName)}</strong> · ${escapeHtml(m.department)} (${escapeHtml(m.year)}) · ${escapeHtml(m.phone)}</div>`
                )
                .join("")}</div>`
            : "";

          confirmation.innerHTML = `
            <div class="pass-header">
              <div>
                <span class="ledger-label">CONFIRMED SYMPOSIUM ARENA PASS · 10-DAY ENTRY QR</span>
                <div class="pass-id">${escapeHtml(rec.enrollmentId)}</div>
              </div>
              <span class="pass-badge">${escapeHtml(rec.status)}</span>
            </div>
            <div class="ticket-layout">
              <div class="ticket-main">
                <div class="pass-details">
                  <div class="pass-kv"><span>Lead Participant</span><strong>${escapeHtml(rec.fullName)}</strong></div>
                  <div class="pass-kv"><span>Event</span><strong>${escapeHtml(rec.eventTitle)}</strong></div>
                  <div class="pass-kv"><span>Team</span><strong>${escapeHtml(rec.teamName)} (${escapeHtml(rec.teamMembers)} Member${Number(rec.teamMembers) > 1 ? "s" : ""})</strong></div>
                  <div class="pass-kv"><span>Dept &amp; Year</span><strong>${escapeHtml(rec.department)} · ${escapeHtml(rec.year)}</strong></div>
                  <div class="pass-kv"><span>Contact</span><strong>${escapeHtml(rec.email)} · ${escapeHtml(rec.phone)}</strong></div>
                </div>
                ${othersHtml}
                <div class="ticket-validity">
                  <div><strong>Issued:</strong> ${escapeHtml(fmtDate(issuedDate))} &nbsp;·&nbsp; <strong>Valid Until:</strong> ${escapeHtml(fmtDate(expiresDate))} (10 Days)</div>
                  <div>Present this QR code to the venue volunteer desk for instant entry verification.</div>
                </div>
                <div class="ticket-actions">
                  <button type="button" class="btn btn-red btn-sm" id="btn-download-ticket">Download Pass (PNG)</button>
                  <button type="button" class="btn btn-ghost btn-sm" id="btn-print-ticket">Print Pass</button>
                  <button type="button" class="btn btn-ghost btn-sm" id="btn-enroll-another">Register Another</button>
                </div>
              </div>
              <div class="ticket-qr-panel">
                <canvas id="ticket-qr-canvas" class="ticket-qr-canvas" width="196" height="196" aria-label="Arena Pass QR Code"></canvas>
                <span class="ticket-qr-caption">SCAN AT VENUE ENTRY<br/>${escapeHtml(rec.enrollmentId)}</span>
              </div>
            </div>
          `;
          confirmation.hidden = false;

          const qrCanvas = document.getElementById("ticket-qr-canvas");
          if (qrCanvas && window.QRCodeGen && typeof window.QRCodeGen.drawToCanvas === "function") {
            window.QRCodeGen.drawToCanvas(qrCanvas, qrToken, 196);
          }

          document.getElementById("btn-download-ticket")?.addEventListener("click", () => {
            const extraRows = othersList.length * 24 + (othersList.length ? 24 : 0);
            const cardCanvas = document.createElement("canvas");
            cardCanvas.width = 860;
            cardCanvas.height = 420 + extraRows;
            const ctx = cardCanvas.getContext("2d");
            if (!ctx) return;

            ctx.fillStyle = "#080808";
            ctx.fillRect(0, 0, cardCanvas.width, cardCanvas.height);
            ctx.strokeStyle = "#F2F0E9";
            ctx.lineWidth = 4;
            ctx.strokeRect(14, 14, cardCanvas.width - 28, cardCanvas.height - 28);

            ctx.fillStyle = "#8F1717";
            ctx.fillRect(16, 16, cardCanvas.width - 32, 54);
            ctx.fillStyle = "#F2F0E9";
            ctx.font = "bold 24px monospace";
            ctx.fillText("VULCAN 2026 · ARENA ENTRY PASS", 34, 51);
            ctx.font = "bold 20px monospace";
            ctx.fillText(String(rec.enrollmentId || ""), 660, 51);

            const qrOffscreen = document.createElement("canvas");
            if (window.QRCodeGen && typeof window.QRCodeGen.drawToCanvas === "function") {
              window.QRCodeGen.drawToCanvas(qrOffscreen, qrToken, 240);
            }
            ctx.fillStyle = "#F2F0E9";
            ctx.fillRect(574, 96, 252, 278);
            ctx.drawImage(qrOffscreen, 580, 102, 240, 240);
            ctx.fillStyle = "#080808";
            ctx.font = "bold 13px monospace";
            ctx.fillText("VALID 10 DAYS · VENUE SCAN", 594, 362);

            const rows = [
              ["LEAD PARTICIPANT", `${rec.fullName} · ${rec.department} (${rec.year})`],
              ["EVENT", rec.eventTitle],
              ["TEAM", `${rec.teamName} (${rec.teamMembers} Member${Number(rec.teamMembers) > 1 ? "s" : ""})`],
              ["CONTACT", `${rec.email} · ${rec.phone}`],
              ["VALIDITY", `${fmtDate(issuedDate)} -> ${fmtDate(expiresDate)} (10 Days)`]
            ];
            let y = 112;
            rows.forEach(([label, val]) => {
              ctx.fillStyle = "#9A9488";
              ctx.font = "bold 12px monospace";
              ctx.fillText(label, 36, y);
              ctx.fillStyle = "#F2F0E9";
              ctx.font = "bold 17px sans-serif";
              ctx.fillText(String(val || "").slice(0, 46), 36, y + 20);
              y += 50;
            });

            if (othersList.length) {
              ctx.fillStyle = "#9A9488";
              ctx.font = "bold 12px monospace";
              ctx.fillText("ADDITIONAL TEAM MEMBERS", 36, y + 4);
              let my = y + 24;
              othersList.forEach((m, idx) => {
                ctx.fillStyle = "#F2F0E9";
                ctx.font = "14px sans-serif";
                ctx.fillText(`M${idx + 2}: ${m.fullName} · ${m.department} (${m.year}) · ${m.phone}`.slice(0, 62), 36, my);
                my += 24;
              });
            }

            const link = document.createElement("a");
            link.download = `VULCAN26-PASS-${String(rec.enrollmentId || "TICKET")}.png`;
            link.href = cardCanvas.toDataURL("image/png");
            link.click();
          });

          document.getElementById("btn-print-ticket")?.addEventListener("click", () => {
            window.print();
          });

          document.getElementById("btn-enroll-another")?.addEventListener("click", () => {
            form.reset();
            syncTeamControls();
            form.hidden = false;
            confirmation.hidden = true;
          });
        }
      } catch (err) {
        if (serverErr) {
          serverErr.textContent = err.name === "AbortError" ? "Request timed out." : err.message;
          serverErr.hidden = false;
        }
      } finally {
        clearTimeout(timeoutId);
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  /* --------------------------------------------------------------------------
     6. Countdown, Remote Config Sync, Artifacts, Constellation & Scroll FX
     -------------------------------------------------------------------------- */
  function startCountdown() {
    if (countdownInterval) clearInterval(countdownInterval);
    const targetMs = new Date(config.site.targetIsoDate).getTime();
    const pad = (n) => String(Math.max(0, n)).padStart(2, "0");

    function update() {
      const diff = Math.max(0, targetMs - Date.now());
      setText("cd-days", pad(Math.floor(diff / 86400000)));
      setText("cd-hours", pad(Math.floor((diff / 3600000) % 24)));
      setText("cd-minutes", pad(Math.floor((diff / 60000) % 60)));
      setText("cd-seconds", pad(Math.floor((diff / 1000) % 60)));
    }
    update();
    countdownInterval = setInterval(update, 1000);
  }

  async function syncRemoteData() {
    if (typeof fetch !== "function" || typeof AbortController !== "function") return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const [cfgRes, linksRes] = await Promise.all([
        fetch("/api/site-config", { credentials: "same-origin", signal: controller.signal }),
        fetch("/api/links", { credentials: "same-origin", signal: controller.signal }),
      ]);
      if (cfgRes.ok) {
        const cfgBody = await cfgRes.json();
        if (cfgBody && cfgBody.ok && cfgBody.config && Object.keys(cfgBody.config).length > 0) {
          config = mergeConfig(BASE, cfgBody.config);
          hydrateSite();
          setupRevealObserver();
        }
      }
      if (linksRes.ok) {
        const linksBody = await linksRes.json();
        if (linksBody && linksBody.ok && linksBody.links) {
          applyFooterLinks(linksBody.links);
        }
      }
    } catch (_) {
      // Keep defaults gracefully
    } finally {
      clearTimeout(timer);
    }
  }

  function setupHeroArtifacts() {
    const field = document.getElementById("hero-artifacts-field");
    const shuffleBtn = document.getElementById("btn-shuffle-artifacts");
    if (!field) return;

    const POOL = [
      { label: "01 // HACKATHON 24H", icon: "chip" },
      { label: "02 // ROBOTICS ARENA", icon: "robot" },
      { label: "03 // EDGE AI TRACK", icon: "waveform" },
      { label: "04 // WEB CRAFT", icon: "terminal" },
      { label: "05 // CIRCUIT DESIGN", icon: "chip" },
      { label: "DEC 11–12 · LIVE", icon: "satellite" },
      { label: "EDITION IV // PRESS", icon: "terminal" },
    ];
    const SLOTS = [
      { x: 64, y: 17 },
      { x: 74, y: 39 },
      { x: 62, y: 56 },
      { x: 75, y: 72 },
    ];

    function renderArtifacts() {
      const chosen = POOL.slice().sort(() => Math.random() - 0.5).slice(0, SLOTS.length);
      field.innerHTML = "";
      chosen.forEach((item, idx) => {
        const slot = SLOTS[idx];
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `hero-artifact${idx % 2 === 1 ? " is-dark" : ""}`;
        btn.setAttribute("tabindex", "-1");
        btn.innerHTML = `${ILLUSTRATIONS[item.icon] || ILLUSTRATIONS.chip}<span>${escapeHtml(item.label)}</span>`;
        btn.style.setProperty("--ax", `${(slot.x + (Math.random() - 0.5) * 4).toFixed(1)}%`);
        btn.style.setProperty("--ay", `${(slot.y + (Math.random() - 0.5) * 4).toFixed(1)}%`);
        btn.style.setProperty("--arot", `${((Math.random() - 0.5) * 6).toFixed(1)}deg`);
        btn.style.setProperty("--adur", `${(5 + Math.random() * 3).toFixed(1)}s`);
        btn.style.setProperty("--adelay", `${(-Math.random() * 2).toFixed(1)}s`);
        btn.addEventListener("click", () => {
          const next = POOL[Math.floor(Math.random() * POOL.length)];
          btn.innerHTML = `${ILLUSTRATIONS[next.icon] || ILLUSTRATIONS.chip}<span>${escapeHtml(next.label)}</span>`;
        });
        field.appendChild(btn);
      });
    }
    renderArtifacts();
    if (shuffleBtn) shuffleBtn.addEventListener("click", renderArtifacts);
  }

  function setupHeroConstellation() {
    const canvas = document.getElementById("hero-constellation");
    const hero = document.getElementById("home");
    if (!canvas || !hero || typeof canvas.getContext !== "function") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const nodes = [];
    let width = 0;
    let height = 0;
    let heroVisible = true;
    let rafId = null;

    function resize() {
      const rect = hero.getBoundingClientRect();
      width = Math.max(300, Math.floor(rect.width));
      height = Math.max(300, Math.floor(rect.height));
      canvas.width = width;
      canvas.height = height;
      if (nodes.length === 0) {
        for (let i = 0; i < 22; i += 1) {
          nodes.push({
            x: Math.random() * width,
            y: Math.random() * height,
            vx: (Math.random() - 0.5) * 0.4,
            vy: (Math.random() - 0.5) * 0.4,
          });
        }
      }
    }

    function step() {
      if (!heroVisible) {
        rafId = null;
        return;
      }
      ctx.clearRect(0, 0, width, height);
      nodes.forEach((n) => {
        n.x += n.vx;
        n.y += n.vy;
        if (n.x < 0 || n.x > width) n.vx *= -1;
        if (n.y < 0 || n.y > height) n.vy *= -1;
      });
      for (let i = 0; i < nodes.length; i += 1) {
        for (let j = i + 1; j < nodes.length; j += 1) {
          const dist = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y);
          if (dist < 140) {
            ctx.strokeStyle = `rgba(8, 8, 8, ${((1 - dist / 140) * 0.14).toFixed(3)})`;
            ctx.beginPath();
            ctx.moveTo(nodes[i].x, nodes[i].y);
            ctx.lineTo(nodes[j].x, nodes[j].y);
            ctx.stroke();
          }
        }
      }
      ctx.fillStyle = "rgba(143, 23, 23, 0.35)";
      nodes.forEach((n) => {
        ctx.beginPath();
        ctx.arc(n.x, n.y, 1.8, 0, Math.PI * 2);
        ctx.fill();
      });
      rafId = requestAnimationFrame(step);
    }

    if ("IntersectionObserver" in window) {
      new IntersectionObserver((entries) => {
        heroVisible = Boolean(entries[0]?.isIntersecting);
        if (heroVisible && !rafId) rafId = requestAnimationFrame(step);
      }).observe(hero);
    }
    window.addEventListener("resize", resize, { passive: true });
    resize();
    rafId = requestAnimationFrame(step);
  }

  function setupRevealObserver() {
    if (!("IntersectionObserver" in window)) {
      document.querySelectorAll(".reveal, .reveal-text").forEach((el) => el.classList.add("is-visible"));
      return;
    }
    if (revealObserver) revealObserver.disconnect();
    revealObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            revealObserver.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: "0px 0px -24px 0px" }
    );
    document.querySelectorAll(".reveal, .reveal-text").forEach((el) => revealObserver.observe(el));
  }

  function setupNavigationAndScroll() {
    const toggle = document.getElementById("menu-toggle");
    const mobileMenu = document.getElementById("mobile-menu");
    if (toggle && mobileMenu) {
      toggle.addEventListener("click", () => {
        const open = !mobileMenu.hidden;
        mobileMenu.hidden = open;
        toggle.setAttribute("aria-expanded", String(!open));
      });
      mobileMenu.querySelectorAll("a").forEach((a) => {
        a.addEventListener("click", () => {
          mobileMenu.hidden = true;
          toggle.setAttribute("aria-expanded", "false");
        });
      });
    }

    document.getElementById("btn-skip-intro")?.addEventListener("click", () => finishIntro(true));
    document.getElementById("modal-close-btn")?.addEventListener("click", closeEventModal);
    document.getElementById("event-modal")?.addEventListener("click", (e) => {
      if (e.target === e.currentTarget) closeEventModal();
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        const overlay = document.getElementById("cine-intro");
        if (overlay && !overlay.hidden) {
          finishIntro(true);
          return;
        }
        closeEventModal();
      }
    });

    const progressBar = document.getElementById("scroll-progress-bar");
    const timelineShell = document.querySelector(".timeline-shell");
    const timelineProgress = document.getElementById("timeline-progress");
    const sections = ["home", "about", "events", "schedule", "videos", "register", "contact"]
      .map((id) => document.getElementById(id))
      .filter(Boolean);

    let ticking = false;
    function onScrollFrame() {
      ticking = false;
      const sy = window.scrollY || 0;
      const docH = document.documentElement.scrollHeight - window.innerHeight;
      if (progressBar) {
        progressBar.style.transform = `scaleX(${docH > 0 ? Math.min(1, Math.max(0, sy / docH)).toFixed(4) : 0})`;
      }

      const pos = sy + 180;
      const nearBottom = window.innerHeight + sy >= document.documentElement.scrollHeight - 40;
      let activeId = sections[0]?.id || "home";
      if (nearBottom && sections.length) activeId = sections[sections.length - 1].id;
      else sections.forEach((s) => { if (s.offsetTop <= pos) activeId = s.id; });
      document.querySelectorAll(".nav-link, .mobile-nav-link").forEach((link) => {
        link.classList.toggle("active", link.getAttribute("data-section") === activeId);
      });

      if (timelineShell && timelineProgress) {
        const tRect = timelineShell.getBoundingClientRect();
        const triggerY = (window.innerHeight || 800) * 0.62;
        const filled = Math.min(1, Math.max(0, (triggerY - tRect.top) / Math.max(1, tRect.height)));
        timelineProgress.style.transform = `scaleY(${filled.toFixed(4)})`;
        timelineShell.querySelectorAll(".timeline-row").forEach((row) => {
          row.classList.toggle("is-passed", row.getBoundingClientRect().top <= triggerY);
        });
      }
    }

    window.addEventListener(
      "scroll",
      () => {
        if (!ticking) {
          ticking = true;
          requestAnimationFrame(onScrollFrame);
        }
      },
      { passive: true }
    );
    onScrollFrame();

    const ring = document.getElementById("cursor-ring");
    if (ring && window.matchMedia("(pointer: fine)").matches) {
      document.addEventListener("mousemove", (e) => {
        ring.classList.add("is-visible");
        ring.style.left = `${e.clientX}px`;
        ring.style.top = `${e.clientY}px`;
      });
      document.addEventListener("mouseleave", () => ring.classList.remove("is-visible"));
    }
  }

  function init() {
    hydrateSite();
    setupRevealObserver();
    setupRegistration();
    setupNavigationAndScroll();
    setupHeroArtifacts();
    setupHeroConstellation();
    playIntroSequence(false);
    syncRemoteData();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
