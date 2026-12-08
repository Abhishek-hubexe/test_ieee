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
  let activePage = "home";
  let activeEventCat = "all";
  let activeDay = "all";
  let activePeopleTab = "all";
  let activeGalleryFilter = "All";
  let activeNexusMode = "split";
  let activeLinks = {
    contactEmail: BASE.site?.contactEmail || "contact@vulcan26.org",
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
  let revealObserver = null;
  let lastFocusedEl = null;
  let introTimers = [];
  let countdownInterval = null;
  let stripAnimated = false;
  let videoGalleryEntries = [];
  let videoPreviewObserver = null;
  let activeVideoEntry = null;
  let lightboxState = { list: [], idx: 0, zoom: 1, panX: 0, panY: 0, fullSize: false };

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
    ["site", "navigation", "intro", "hero", "infoStrip", "about", "banner", "gallery", "video", "contact", "signal", "footer"].forEach((section) => {
      if (override[section] && typeof override[section] === "object" && !Array.isArray(override[section])) {
        out[section] = Object.assign({}, out[section] || {}, override[section]);
      }
    });
    if (override.video && Array.isArray(override.video.chapters) && override.video.chapters.length) {
      out.video.chapters = override.video.chapters;
    }
    if (override.intro && Array.isArray(override.intro.cards) && override.intro.cards.length) {
      out.intro.cards = override.intro.cards;
    }
    ["events", "schedule", "sponsors", "whyParticipate"].forEach((k) => {
      if (Array.isArray(override[k]) && (override[k].length || k === "sponsors")) {
        out[k] = override[k];
      }
    });
    if (override.gallery && Array.isArray(override.gallery.items)) {
      out.gallery.items = override.gallery.items;
    }
    if (override.gallery && Array.isArray(override.gallery.videos)) {
      out.gallery.videos = override.gallery.videos;
    }
    if (override.contact && Array.isArray(override.contact.desks) && override.contact.desks.length) {
      out.contact.desks = override.contact.desks;
    }
    if (override.signal && Array.isArray(override.signal.nodes) && override.signal.nodes.length) {
      out.signal.nodes = override.signal.nodes;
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

  function safeMediaImageUrl(raw) {
    const val = String(raw || "").trim();
    if (!val) return "";
    if (val.startsWith("/media/") && !val.includes("..")) return val;
    if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(val)) return val;
    return safeExternalUrl(val);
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

    // Scene 1: Dark Opening (0ms – 2200ms)
    setIntroScene(1, 14, "SCENE 01 / 05 // DARK OPENING");

    // Scene 2: Newspaper Collage Reveal (2200ms – 4700ms)
    introTimers.push(
      setTimeout(() => setIntroScene(2, 32, "SCENE 02 / 05 // NEWSPAPER COLLAGE"), 2200)
    );

    // Scene 3: Main Event Title Diagonal Mask Reveal (4700ms – 7600ms)
    introTimers.push(
      setTimeout(() => setIntroScene(3, 52, "SCENE 03 / 05 // TITLE REVEAL"), 4700)
    );

    // Scene 4: Event Identity Cards Sequence (7600ms – 12100ms, 900ms per card)
    const cards = Array.isArray(config.intro.cards) && config.intro.cards.length
      ? config.intro.cards
      : BASE.intro.cards;
    introTimers.push(
      setTimeout(() => {
        setIntroScene(4, 62, "SCENE 04 / 05 // EVENT IDENTITY");
        renderIdentityCard(cards[0], 0);
      }, 7600)
    );

    const cardDuration = 900;
    for (let i = 1; i < cards.length; i += 1) {
      introTimers.push(
        setTimeout(() => {
          const pct = 62 + Math.round(((i + 1) / cards.length) * 26);
          setIntroScene(4, pct, "SCENE 04 / 05 // EVENT IDENTITY");
          renderIdentityCard(cards[i], i);
        }, 7600 + i * cardDuration)
      );
    }

    // Scene 5: Final Event Introduction (12250ms) -> Shutter Wipe into Website (~15.05s total)
    const s5Start = 7600 + cards.length * cardDuration + 150;
    introTimers.push(
      setTimeout(() => setIntroScene(5, 96, "SCENE 05 / 05 // ENTERING ARENA"), s5Start)
    );
    introTimers.push(
      setTimeout(() => finishIntro(false), s5Start + 2800)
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

    const navCfg = config.navigation || {};
    setText("nav-link-home", navCfg.homeLabel || "Home");
    setText("nav-link-gallery", navCfg.galleryLabel || "Gallery");
    setText("nav-link-contact", navCfg.contactLabel || "Contact");
    setText("nav-register-cta", navCfg.registerLabel || "Register Now");
    setText("mob-link-home", navCfg.homeLabel || "Home");
    setText("mob-link-gallery", navCfg.galleryLabel || "Gallery");
    setText("mob-link-contact", navCfg.contactLabel || "Contact");
    setText("mob-register-cta", navCfg.registerLabel || "Register Now");

    // Hero
    setText("hero-kicker", config.hero.kicker);
    setText("hero-dates", config.site.datesLabel);
    setText("hero-event-sub", `${config.site.eventName} · ${config.site.tagline}`);
    setText("hero-headline", config.hero.headline);
    setText("hero-description", config.hero.description);
    setText("hero-primary-label", config.hero.primaryCta);
    setText("hero-secondary-label", config.hero.secondaryCta);
    setText("hero-location", config.site.location);
    setText("hero-org-name", config.site.collegeName);
    setText("countdown-date-display", config.site.countdownDisplay);

    // Info Strip
    renderInfoStrip();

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
    renderWhyParticipate();
    renderScheduleFilters();
    renderScheduleTimeline(false);
    renderVideoSection();
    renderMediaHub();
    renderPeopleSection();
    renderFinalBanner();
    renderSignalRail();
    renderGalleryView();
    renderContactView();
    populateEventSelect();

    // Footer
    setText("footer-copy", config.site.copyright);

    applyFooterLinks(activeLinks);

    startCountdown();
  }

  function applyFooterLinks(links) {
    if (links && typeof links === "object") {
      activeLinks = Object.assign({}, activeLinks, links);
    }
    const emailLink = document.getElementById("footer-email");
    const email = activeLinks.contactEmail ? String(activeLinks.contactEmail).trim() : "";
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
      { key: "instagram", label: "Instagram", code: "IG" },
      { key: "linkedin", label: "LinkedIn", code: "IN" },
      { key: "youtube", label: "YouTube", code: "YT" },
      { key: "facebook", label: "Facebook", code: "FB" },
      { key: "collegeWebsite", label: "College", code: "WEB" },
      { key: "registrationUrl", label: "Register", code: "REG" },
      { key: "googleMaps", label: "Location Map", code: "MAP" },
      { key: "github", label: "GitHub", code: "GH" },
      { key: "x", label: "X / Twitter", code: "X" },
    ];

    const socialsEl = document.getElementById("footer-socials");
    if (socialsEl) {
      const socialsHtml = socialMap
        .map((item) => {
          const href = safeExternalUrl(activeLinks[item.key]);
          if (!href) return "";
          return `<a class="footer-social-pill" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.label)} (${escapeHtml(item.code)})</a>`;
        })
        .filter(Boolean)
        .join("");
      socialsEl.innerHTML = socialsHtml;
      socialsEl.hidden = !socialsHtml;
    }

    renderContactChannelsAndMap();
  }

  function animateNumericCounter(el, targetNum) {
    if (!el) return;
    const goal = Math.max(0, Number(targetNum) || 0);
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el.textContent = String(goal).padStart(2, "0");
      return;
    }
    const start = performance.now();
    const dur = 750;
    function step(now) {
      const p = Math.min(1, (now - start) / dur);
      const val = Math.round(goal * (1 - Math.pow(1 - p, 3)));
      el.textContent = String(val).padStart(2, "0");
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  function renderInfoStrip() {
    const strip = config.infoStrip || {};
    const eventsCount = Array.isArray(config.events) ? config.events.length : 0;
    setText("strip-dates", config.site.datesLabel);
    setText("strip-venue", config.site.location);
    setText("strip-status", strip.statusLabel || "REGISTRATION OPEN");
    setText("strip-category", strip.categoryLabel || "NATIONAL TECHNICAL SYMPOSIUM");
    const countEl = document.getElementById("strip-events-count");
    if (countEl) {
      countEl.setAttribute("data-target", String(eventsCount));
      if (!stripAnimated) {
        stripAnimated = true;
        animateNumericCounter(countEl, eventsCount);
      } else {
        countEl.textContent = String(eventsCount).padStart(2, "0");
      }
    }
  }

  function renderWhyParticipate() {
    const grid = document.getElementById("why-grid");
    if (!grid) return;
    const items = Array.isArray(config.whyParticipate) ? config.whyParticipate : [];
    grid.innerHTML = items
      .map(
        (item, idx) => `
          <article class="why-card reveal">
            <div class="why-card-top">
              <span class="why-num">${escapeHtml(item.index || String(idx + 1).padStart(2, "0"))}</span>
              <div class="why-illus">${ILLUSTRATIONS[item.illustration] || ILLUSTRATIONS.chip}</div>
            </div>
            <h3>${escapeHtml(item.title)}</h3>
            <span class="why-sub">${escapeHtml(item.subtitle || "")}</span>
            <p>${escapeHtml(item.text || "")}</p>
          </article>
        `
      )
      .join("");
  }

  function renderFinalBanner() {
    const b = config.banner || {};
    setText("banner-eyebrow", b.eyebrow || "07 // TRANSMISSION CLOSING");
    setText("banner-heading", b.heading || "READY TO MAKE YOUR MARK?");
    setText("banner-desc", b.description || "Your ideas deserve a bigger stage. Be part of the experience.");
    setText("banner-cta-label", b.ctaLabel || "REGISTER NOW");
  }

  function renderSignalRail() {
    const sCfg = config.signal || {};
    const rail = document.getElementById("event-signal-rail");
    const nodesEl = document.getElementById("signal-nodes");
    if (!rail || !nodesEl) return;
    if (sCfg.enabled === false) {
      rail.hidden = true;
      return;
    }
    rail.hidden = false;
    setText("signal-rail-title", sCfg.title || "THE EVENT SIGNAL");
    const nodes = Array.isArray(sCfg.nodes) ? sCfg.nodes : [];
    nodesEl.innerHTML = nodes
      .map(
        (n, idx) => `
          <button type="button" class="signal-node-btn ${idx === 0 ? "is-active" : ""}" data-signal-idx="${idx}" data-signal-target="${escapeHtml(n.target || "home")}" data-signal-page="${escapeHtml(n.page || "home")}">
            <span>${escapeHtml(n.code || `SIGNAL 0${idx + 1}`)} — ${escapeHtml(n.label || "")}</span>
            <span class="signal-node-pip" aria-hidden="true"></span>
          </button>
        `
      )
      .join("");

    nodesEl.querySelectorAll(".signal-node-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const pg = btn.getAttribute("data-signal-page") || "home";
        const tgt = btn.getAttribute("data-signal-target") || "home";
        switchPage(pg, tgt === pg ? "" : tgt);
      });
    });
  }

  function openDirectoryModal(kind) {
    const modal = document.getElementById("event-modal");
    const body = document.getElementById("modal-event-body");
    const closeBtn = document.getElementById("modal-close-btn");
    if (!modal || !body) return;
    lastFocusedEl = document.activeElement;

    if (kind === "events") {
      setText("modal-event-num", String(config.events.length).padStart(2, "0"));
      body.innerHTML = `
        <span class="eyebrow eyebrow-red">COMPLETE COMPETITION INDEX</span>
        <h3 class="modal-title" id="modal-event-title">ALL TECHNICAL EVENTS</h3>
        <ol class="modal-rules">
          ${config.events
            .map(
              (ev, i) => `
                <li>
                  <span class="rule-idx">${escapeHtml(ev.number || String(i + 1).padStart(2, "0"))}</span>
                  <div>
                    <strong>${escapeHtml(ev.title)}</strong> · <span class="mono-xs">${escapeHtml(ev.category)}</span>
                    <p>${escapeHtml(ev.dateTime)} · ${escapeHtml(ev.venue)} · Team: ${escapeHtml(ev.teamSize)}</p>
                  </div>
                </li>
              `
            )
            .join("")}
        </ol>
        <div class="modal-cta-row">
          <button type="button" class="btn btn-red btn-sm" id="modal-go-reg-all">Go to Registration Desk →</button>
          <button type="button" class="btn btn-outline btn-sm" id="modal-dismiss-dir">Close</button>
        </div>
      `;
      document.getElementById("modal-go-reg-all")?.addEventListener("click", () => {
        closeEventModal();
        switchPage("home", "register");
      });
    } else {
      setText("modal-event-num", String(config.schedule.length).padStart(2, "0"));
      body.innerHTML = `
        <span class="eyebrow eyebrow-red">MASTER TIMETABLE · DAYS 01 &amp; 02</span>
        <h3 class="modal-title" id="modal-event-title">COMPLETE EVENT SCHEDULE</h3>
        <ol class="modal-rules">
          ${config.schedule
            .map(
              (item, i) => `
                <li>
                  <span class="rule-idx">${escapeHtml(item.number || String(i + 1).padStart(2, "0"))}</span>
                  <div>
                    <strong>${escapeHtml(item.title)}</strong>
                    <p>${escapeHtml(item.dayLabel)} · ${escapeHtml(item.time)} · ${escapeHtml(item.location)}</p>
                  </div>
                </li>
              `
            )
            .join("")}
        </ol>
        <div class="modal-cta-row">
          <button type="button" class="btn btn-outline btn-sm" id="modal-dismiss-dir">Close</button>
        </div>
      `;
    }
    document.getElementById("modal-dismiss-dir")?.addEventListener("click", closeEventModal);
    modal.hidden = false;
    document.body.classList.add("modal-open");
    if (closeBtn) closeBtn.focus();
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
    if (!trimmed || trimmed === "demo") return "";
    if (trimmed.startsWith("/videos/") && !trimmed.includes("..")) return trimmed;
    return safeExternalUrl(trimmed) || "";
  }

  function parseVideoKind(url) {
    if (!url) return { kind: "empty", isVertical: false };
    if (url === "demo") return { kind: "demo", isVertical: false };
    let isShort = /youtube\.com\/shorts\//i.test(url);
    try {
      const u = new URL(url, window.location.origin);
      const host = u.hostname.replace(/^www\./, "").toLowerCase();
      if (host === "youtu.be") {
        const id = u.pathname.replace(/^\/+/, "").split("/")[0];
        if (id && /^[A-Za-z0-9_-]{6,}$/.test(id)) return { kind: "youtube", id, isVertical: false };
      }
      if (host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com" || host === "youtube-nocookie.com") {
        const vParam = u.searchParams.get("v");
        if (vParam && /^[A-Za-z0-9_-]{6,}$/.test(vParam)) return { kind: "youtube", id: vParam, isVertical: isShort };
        const pathMatch = u.pathname.match(/^\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{6,})/);
        if (pathMatch) return { kind: "youtube", id: pathMatch[1], isVertical: isShort };
      }
    } catch (_) {}
    const yt = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/);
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

    setText("video-title", vCfg.title || config.site.eventName);

    const stage = document.getElementById("video-stage");
    const deck = stage?.closest(".cinema-deck");
    const controls = document.getElementById("video-controls");
    const playBtn = document.getElementById("video-play-btn");
    const scrubber = document.getElementById("video-scrubber");
    const timeDisplay = document.getElementById("video-time-display");
    const speedBtn = document.getElementById("video-speed-btn");
    const muteBtn = document.getElementById("video-mute-btn");
    const fsBtn = document.getElementById("video-fs-btn");
    const chaptersEl = document.getElementById("video-chapters");
    const badgeEl = document.getElementById("video-source-badge");
    if (!stage || !scrubber) return;

    if (videoRafId) {
      cancelAnimationFrame(videoRafId);
      videoRafId = null;
    }

    const configuredRatio = String(vCfg.aspectRatio || "auto").trim();
    const resolvedUrl = safeVideoUrl(vCfg.videoUrl);
    const parsed = parseVideoKind(resolvedUrl);
    if (parsed.kind === "empty") {
      if (deck) deck.hidden = true;
      stage.innerHTML = "";
      if (chaptersEl) chaptersEl.innerHTML = "";
      return;
    }
    if (deck) deck.hidden = false;

    const chapters = (Array.isArray(vCfg.chapters) && vCfg.chapters.length
      ? vCfg.chapters
      : [{ time: 0, label: "Start" }])
      .slice()
      .sort((a, b) => (Number(a.time) || 0) - (Number(b.time) || 0));

    if (chaptersEl) chaptersEl.innerHTML = "";

    function highlightChapter() {}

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
          return `https://www.youtube.com/embed/${parsed.id}?rel=0&playsinline=1&start=${s}&autoplay=${autoplay ? 1 : 0}`;
        }
        return `https://player.vimeo.com/video/${parsed.id}?autoplay=${autoplay ? 1 : 0}#t=${s}s`;
      };

      stage.innerHTML = `<iframe id="embed-event-iframe" src="${buildIframeSrc(0, false)}" title="${escapeHtml(vCfg.title)}" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen" allowfullscreen></iframe>`;
      stage.onclick = null;
      stage.onkeydown = null;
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

  function renderPeopleSection(immediate = false) {
    const container = document.getElementById("people-container");
    const tabsEl = document.getElementById("people-tabs");
    if (!container) return;

    if (tabsEl && !tabsEl.dataset.bound) {
      tabsEl.dataset.bound = "1";
      tabsEl.querySelectorAll("[data-people-tab]").forEach((btn) => {
        btn.addEventListener("click", () => {
          activePeopleTab = btn.getAttribute("data-people-tab") || "all";
          tabsEl.querySelectorAll("[data-people-tab]").forEach((b) => {
            const on = b.getAttribute("data-people-tab") === activePeopleTab;
            b.classList.toggle("active", on);
            b.setAttribute("aria-selected", String(on));
          });
          renderPeopleSection(true);
        });
      });
    }

    const p = config.people || {};
    const personGroups = [
      { key: "chiefGuests", title: "CHIEF GUESTS", badge: "DIGNITARY", list: p.chiefGuests || [] },
      { key: "speakers", title: "SPEAKERS", badge: "KEYNOTE", list: p.speakers || [] },
      { key: "judges", title: "JUDGES", badge: "JURY", list: p.judges || [] },
      { key: "mentors", title: "MENTORS", badge: "FLOOR MENTOR", list: p.mentors || [] },
    ];

    const htmlParts = [];
    personGroups.forEach((grp) => {
      if (activePeopleTab !== "all" && activePeopleTab !== grp.key) return;
      if (!grp.list.length) return;
      htmlParts.push(`
        <div>
          <div class="people-group-title">
            <h3>${escapeHtml(grp.title)}</h3>
            <span class="mono-xs">${grp.list.length} FEATURED</span>
          </div>
          <div class="people-group-grid">
            ${grp.list
              .map((person) => {
                const imgSrc = safeMediaImageUrl(person.imageUrl);
                const initials = String(person.name || "V").trim().slice(0, 2).toUpperCase();
                return `
                  <article class="person-card reveal ${immediate ? "is-visible" : ""}">
                    <div class="person-portrait">
                      ${imgSrc ? `<img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(person.name)}" loading="lazy" />` : `<span class="person-monogram">${escapeHtml(initials)}</span>`}
                      <span class="person-role-tag">${escapeHtml(grp.badge)}</span>
                    </div>
                    <div class="person-body">
                      <h4>${escapeHtml(person.name)}</h4>
                      <span class="person-desig">${escapeHtml(person.designation || "")}</span>
                      <p class="person-bio">${escapeHtml(person.bio || "")}</p>
                    </div>
                  </article>
                `;
              })
              .join("")}
          </div>
        </div>
      `);
    });

    container.innerHTML = htmlParts.join("") || `<p class="editorial-sub">Speakers and guests can be added from the Admin Portal.</p>`;
  }

  function renderMediaHub() {
    const anchor = document.getElementById("media-nexus-anchor");
    const branches = document.getElementById("media-nexus-branches");
    const photosGrid = document.getElementById("home-media-photos-grid");
    const videosGrid = document.getElementById("home-media-videos-grid");
    if (!branches || !photosGrid || !videosGrid) return;

    const gCfg = config.gallery || {};
    const photos = (Array.isArray(gCfg.items) ? gCfg.items : []).filter((item) => Boolean(safeMediaImageUrl(item.imageUrl)));
    const videos = (Array.isArray(gCfg.videos) ? gCfg.videos : []).filter((v) => Boolean(safeVideoUrl(v.videoUrl)));
    const hasFeaturedVideo = Boolean(safeVideoUrl(config.video?.videoUrl));
    const totalVideos = (hasFeaturedVideo ? 1 : 0) + videos.length;

    setText("media-nexus-counts", `${photos.length} PHOTOS · ${totalVideos} VIDEOS`);
    setText("branch-photos-count", `${photos.length} FRAME${photos.length === 1 ? "" : "S"}`);
    setText("branch-videos-count", `${totalVideos} REEL${totalVideos === 1 ? "" : "S"}`);

    if (anchor && !anchor.dataset.bound) {
      anchor.dataset.bound = "1";
      anchor.querySelectorAll("[data-nexus-mode]").forEach((tab) => {
        tab.addEventListener("click", () => {
          activeNexusMode = tab.getAttribute("data-nexus-mode") || "split";
          anchor.querySelectorAll("[data-nexus-mode]").forEach((t) => {
            const on = t.getAttribute("data-nexus-mode") === activeNexusMode;
            t.classList.toggle("active", on);
            t.setAttribute("aria-selected", String(on));
          });
          branches.classList.remove("mode-split", "mode-photos", "mode-videos");
          branches.classList.add(`mode-${activeNexusMode}`);
        });
      });
    }

    photosGrid.innerHTML = photos.length
      ? photos
          .map((item, idx) => {
            const imgSrc = safeMediaImageUrl(item.imageUrl);
            return `
              <button type="button" class="nexus-photo-card" data-hub-photo="${idx}">
                <div class="nexus-photo-stage">
                  <img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(item.title || "Symposium still")}" loading="lazy" />
                </div>
                <div class="nexus-photo-meta">
                  <span>${escapeHtml(item.category || "PHOTO")} · ${escapeHtml(item.date || "2026")}</span>
                  <strong>${escapeHtml(item.title || "Untitled Frame")}</strong>
                </div>
              </button>
            `;
          })
          .join("")
      : `<div class="branch-empty">No images added yet.</div>`;

    photosGrid.querySelectorAll("[data-hub-photo]").forEach((btn) => {
      btn.addEventListener("click", () => {
        openGalleryLightbox(photos, Number(btn.getAttribute("data-hub-photo")) || 0);
      });
    });

    if (videos.length === 0) {
      resetVideoEntriesForScope("hub");
      videosGrid.innerHTML = hasFeaturedVideo ? "" : `<div class="branch-empty branch-empty-dark">No videos added yet.</div>`;
    } else {
      mountVideoCardsIntoGrid(videosGrid, videos, "hub");
    }
  }

  /* --------------------------------------------------------------------------
     4c. Gallery View: Dynamic Category Filters, Full-Screen Image Lightbox &
         Continuous-Timestamp Video Gallery (Preserving Live <video> Element)
     -------------------------------------------------------------------------- */
  const GALLERY_CATEGORIES = [
    "All",
    "Previous Events",
    "Workshops",
    "Competitions",
    "Projects",
    "Campus Moments",
    "Behind the Scenes",
    "Videos",
  ];

  function renderGalleryView() {
    const gCfg = config.gallery || {};
    const photosSec = document.getElementById("gallery-photos-section");
    const videosSec = document.getElementById("gallery-videos-section");
    const items = (Array.isArray(gCfg.items) ? gCfg.items : []).filter((x) => Boolean(safeMediaImageUrl(x.imageUrl)));
    const videos = (Array.isArray(gCfg.videos) ? gCfg.videos : []).filter((v) => Boolean(safeVideoUrl(v.videoUrl)));

    if (photosSec) photosSec.hidden = false;
    if (videosSec) videosSec.hidden = false;

    setText("gallery-photo-count", `${items.length} ITEM${items.length === 1 ? "" : "S"}`);

    const photoGrid = document.getElementById("gallery-photo-grid");
    if (photoGrid) {
      photoGrid.innerHTML = items.length
        ? items
            .map((item, idx) => {
              const imgSrc = safeMediaImageUrl(item.imageUrl);
              const layoutCls = item.layout === "tall" ? "layout-tall" : item.layout === "wide" ? "layout-wide" : "";
              return `
                <button type="button" class="masonry-card ${layoutCls}" data-lb-idx="${idx}">
                  <div class="masonry-media">
                    <img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(item.title || item.caption || "Gallery photo")}" loading="lazy" />
                    <span class="masonry-hover-tag">${escapeHtml(item.category || "ARCHIVE")}</span>
                  </div>
                  <div class="masonry-caption">
                    <div class="masonry-meta-row">
                      <span>${escapeHtml(item.date || "2026")}</span>
                      <span>OPEN VIEW ↗</span>
                    </div>
                    <strong>${escapeHtml(item.title || "Untitled Frame")}</strong>
                    <p>${escapeHtml(item.caption || "")}</p>
                  </div>
                </button>
              `;
            })
            .join("")
        : `<div class="branch-empty">No images added yet.</div>`;

      photoGrid.querySelectorAll("[data-lb-idx]").forEach((card) => {
        card.addEventListener("click", () => {
          const i = Number(card.getAttribute("data-lb-idx")) || 0;
          openGalleryLightbox(items, i);
        });
      });
    }

    renderGalleryVideos(videos);
  }

  function applyLightboxTransform() {
    const img = document.getElementById("lb-active-img");
    if (!img) return;
    img.style.setProperty("--lb-zoom", String(lightboxState.zoom));
    img.style.setProperty("--lb-pan-x", `${lightboxState.panX || 0}px`);
    img.style.setProperty("--lb-pan-y", `${lightboxState.panY || 0}px`);
    img.classList.toggle("is-fullsize", lightboxState.fullSize);
    img.classList.toggle("is-zoomed", lightboxState.zoom > 1.01);
  }

  function setLightboxZoom(nextZoom) {
    const clamped = Math.max(0.5, Math.min(4, Number(nextZoom.toFixed(2))));
    lightboxState.zoom = clamped;
    if (clamped <= 1.01) {
      lightboxState.panX = 0;
      lightboxState.panY = 0;
    }
    applyLightboxTransform();
  }

  function renderLightboxSlide() {
    const viewport = document.getElementById("lb-viewport");
    const item = lightboxState.list[lightboxState.idx];
    if (!viewport || !item) return;

    setText("lb-category", item.category || "ARCHIVE");
    setText("lb-caption-title", item.title || "Untitled Plate");
    setText("lb-date", item.date || "");
    setText("lb-caption-desc", item.caption || "");
    setText("lb-counter", `${lightboxState.idx + 1} / ${lightboxState.list.length}`);

    const imgSrc = safeMediaImageUrl(item.imageUrl);
    if (imgSrc) {
      viewport.innerHTML = `<img id="lb-active-img" class="lb-img" src="${escapeHtml(imgSrc)}" alt="${escapeHtml(item.title || "Gallery frame")}" />`;
    } else {
      viewport.innerHTML = `<div class="lb-svg-preview">${ILLUSTRATIONS[item.illustration] || ILLUSTRATIONS.chip}</div>`;
    }
    lightboxState.zoom = 1;
    lightboxState.panX = 0;
    lightboxState.panY = 0;
    lightboxState.fullSize = false;
    applyLightboxTransform();
  }

  function openGalleryLightbox(list, startIndex) {
    const lb = document.getElementById("gallery-lightbox");
    if (!lb || !list.length) return;
    lastFocusedEl = document.activeElement;
    lightboxState.list = list;
    lightboxState.idx = Math.max(0, Math.min(list.length - 1, startIndex));
    renderLightboxSlide();
    lb.hidden = false;
    document.body.classList.add("modal-open");
    document.getElementById("lb-close")?.focus();
  }

  function closeGalleryLightbox() {
    const lb = document.getElementById("gallery-lightbox");
    if (!lb || lb.hidden) return;
    lb.hidden = true;
    document.body.classList.remove("modal-open");
    if (lastFocusedEl && typeof lastFocusedEl.focus === "function") lastFocusedEl.focus();
  }

  function setupGalleryLightboxControls() {
    const lb = document.getElementById("gallery-lightbox");
    if (!lb) return;
    document.getElementById("lb-close")?.addEventListener("click", closeGalleryLightbox);
    document.getElementById("lb-prev")?.addEventListener("click", () => {
      lightboxState.idx = (lightboxState.idx - 1 + lightboxState.list.length) % lightboxState.list.length;
      renderLightboxSlide();
    });
    document.getElementById("lb-next")?.addEventListener("click", () => {
      lightboxState.idx = (lightboxState.idx + 1) % lightboxState.list.length;
      renderLightboxSlide();
    });
    document.getElementById("lb-zoom-in")?.addEventListener("click", () => {
      setLightboxZoom(lightboxState.zoom + 0.35);
    });
    document.getElementById("lb-zoom-out")?.addEventListener("click", () => {
      setLightboxZoom(lightboxState.zoom - 0.35);
    });
    document.getElementById("lb-fit")?.addEventListener("click", () => {
      lightboxState.fullSize = false;
      lightboxState.panX = 0;
      lightboxState.panY = 0;
      setLightboxZoom(1);
    });
    document.getElementById("lb-fullsize")?.addEventListener("click", () => {
      lightboxState.fullSize = true;
      lightboxState.panX = 0;
      lightboxState.panY = 0;
      setLightboxZoom(1);
    });

    const viewport = document.getElementById("lb-viewport");
    if (viewport) {
      viewport.addEventListener("wheel", (e) => {
        e.preventDefault();
        const step = e.deltaY < 0 ? 0.22 : -0.22;
        setLightboxZoom(lightboxState.zoom + step);
      }, { passive: false });

      viewport.addEventListener("dblclick", (e) => {
        if (e.target && e.target.id === "lb-active-img") {
          if (lightboxState.zoom > 1.1) {
            lightboxState.panX = 0;
            lightboxState.panY = 0;
            setLightboxZoom(1);
          } else {
            setLightboxZoom(2.2);
          }
        }
      });

      let dragging = false;
      let dragStartX = 0;
      let dragStartY = 0;
      let basePanX = 0;
      let basePanY = 0;

      viewport.addEventListener("mousedown", (e) => {
        if (lightboxState.zoom <= 1.01 || e.target?.id !== "lb-active-img") return;
        dragging = true;
        dragStartX = e.clientX;
        dragStartY = e.clientY;
        basePanX = lightboxState.panX;
        basePanY = lightboxState.panY;
        e.target.classList.add("is-panning");
      });

      window.addEventListener("mousemove", (e) => {
        if (!dragging) return;
        lightboxState.panX = Math.round(basePanX + (e.clientX - dragStartX));
        lightboxState.panY = Math.round(basePanY + (e.clientY - dragStartY));
        applyLightboxTransform();
      });

      window.addEventListener("mouseup", () => {
        if (!dragging) return;
        dragging = false;
        document.getElementById("lb-active-img")?.classList.remove("is-panning");
      });
    }

    lb.addEventListener("click", (e) => {
      if (e.target === lb || e.target.id === "lb-viewport") closeGalleryLightbox();
    });

    // Touch pinch-to-zoom & swipe navigation on mobile
    let touchStartX = 0;
    let pinchStartDist = 0;
    let pinchStartZoom = 1;
    lb.addEventListener("touchstart", (e) => {
      if (e.touches && e.touches.length === 2) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        pinchStartDist = Math.hypot(dx, dy);
        pinchStartZoom = lightboxState.zoom;
      } else {
        pinchStartDist = 0;
        touchStartX = e.changedTouches?.[0]?.clientX || 0;
      }
    }, { passive: true });
    lb.addEventListener("touchmove", (e) => {
      if (e.touches && e.touches.length === 2 && pinchStartDist > 0) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.hypot(dx, dy);
        setLightboxZoom(pinchStartZoom * (dist / pinchStartDist));
      }
    }, { passive: true });
    lb.addEventListener("touchend", (e) => {
      if (pinchStartDist > 0) {
        if (!e.touches || e.touches.length < 2) pinchStartDist = 0;
        return;
      }
      if (lightboxState.zoom > 1.05) return;
      const dx = (e.changedTouches?.[0]?.clientX || 0) - touchStartX;
      if (Math.abs(dx) > 48 && lightboxState.list.length > 1) {
        lightboxState.idx = dx < 0
          ? (lightboxState.idx + 1) % lightboxState.list.length
          : (lightboxState.idx - 1 + lightboxState.list.length) % lightboxState.list.length;
        renderLightboxSlide();
      }
    }, { passive: true });
  }

  function resetVideoEntriesForScope(scope) {
    videoGalleryEntries = videoGalleryEntries.filter((e) => {
      if (e.scope !== scope) return true;
      if (e.rafId) cancelAnimationFrame(e.rafId);
      return false;
    });
  }

  function refreshVideoPreviewObserver() {
    if (!("IntersectionObserver" in window)) return;
    if (videoPreviewObserver) videoPreviewObserver.disconnect();
    videoPreviewObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((obs) => {
          const match = videoGalleryEntries.find((e) => e.slot === obs.target);
          if (!match || activeVideoEntry === match) return;
          const hiddenView = match.slot.closest(".site-view")?.hidden;
          if (match.parsed.kind === "native" && match.mediaEl) {
            if (obs.isIntersecting && !hiddenView) {
              match.mediaEl.muted = true;
              match.mediaEl.play().catch(() => {});
            } else {
              match.mediaEl.pause();
            }
          }
        });
      },
      { threshold: 0.25 }
    );
    videoGalleryEntries.forEach((e) => videoPreviewObserver.observe(e.slot));
  }

  function mountVideoCardsIntoGrid(grid, videosList, scope) {
    if (!grid) return;
    resetVideoEntriesForScope(scope);
    grid.innerHTML = "";

    if (!videosList.length) {
      grid.innerHTML = `<p class="editorial-sub">No reels added yet. Upload MP4/WebM or link reels in Admin Portal.</p>`;
      return;
    }

    videosList.forEach((vItem, idx) => {
      const resolvedUrl = safeVideoUrl(vItem.videoUrl);
      const parsed = parseVideoKind(resolvedUrl);
      const card = document.createElement("article");
      card.className = "vgal-card";

      const slot = document.createElement("div");
      slot.className = "vgal-preview-slot";
      slot.setAttribute("role", "button");
      slot.setAttribute("tabindex", "0");
      slot.setAttribute("aria-label", `Expand video ${vItem.title || idx + 1}`);

      const badge = document.createElement("span");
      badge.className = "vgal-play-badge";
      badge.textContent = "EXPAND AT CURRENT TIME ↗";

      const body = document.createElement("div");
      body.className = "vgal-card-body";
      body.innerHTML = `
        <div>
          <span class="vgal-cat">${escapeHtml(vItem.category || "VIDEO REEL")} · ${escapeHtml(vItem.durationLabel || "LIVE PREVIEW")}</span>
          <h3>${escapeHtml(vItem.title || "Symposium Film")}</h3>
        </div>
      `;
      const openBtn = document.createElement("button");
      openBtn.type = "button";
      openBtn.className = "btn btn-red btn-sm";
      openBtn.textContent = "Watch";
      body.appendChild(openBtn);

      const entry = {
        scope,
        id: vItem.id || `${scope}-v-${idx}`,
        cfg: vItem,
        parsed,
        slot,
        mediaEl: null,
        isPlaying: true,
        currentTime: 0,
        duration: Number(vItem.durationSeconds) || 30,
        rafId: 0,
        lastTick: performance.now(),
        lastTrackedTs: performance.now(),
      };

      if (parsed.kind === "native") {
        const vid = document.createElement("video");
        vid.src = parsed.src;
        vid.muted = true;
        vid.loop = true;
        vid.playsInline = true;
        vid.preload = "metadata";
        // Match real uploaded video aspect ratio cleanly so portrait/vertical/landscape never clips or bursts
        vid.addEventListener("loadedmetadata", () => {
          if (vid.videoWidth && vid.videoHeight) {
            entry.duration = vid.duration || entry.duration;
          }
        });
        entry.mediaEl = vid;
        slot.appendChild(vid);
      } else if (parsed.kind === "youtube" || parsed.kind === "vimeo") {
        const ifr = document.createElement("iframe");
        ifr.src =
          parsed.kind === "youtube"
            ? `https://www.youtube.com/embed/${parsed.id}?rel=0&playsinline=1&mute=1&autoplay=1&loop=1&playlist=${parsed.id}`
            : `https://player.vimeo.com/video/${parsed.id}?muted=1&autoplay=1&loop=1`;
        ifr.title = vItem.title || "Video preview";
        ifr.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
        ifr.setAttribute("allow", "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen");
        entry.mediaEl = ifr;
        slot.appendChild(ifr);
      } else {
        // High-DPI HD buffer (1280x720) so demo canvas previews never look blurred on retina displays
        const cvs = document.createElement("canvas");
        cvs.width = 1280;
        cvs.height = 720;
        entry.mediaEl = cvs;
        slot.appendChild(cvs);
        const ctx = cvs.getContext("2d");
        const drawPreviewFrame = (now) => {
          const dt = Math.min(0.1, (now - entry.lastTick) / 1000);
          entry.lastTick = now;
          const isHiddenView = Boolean(slot.closest(".site-view")?.hidden);
          if (entry.isPlaying && activeVideoEntry !== entry && !isHiddenView) {
            entry.currentTime = (entry.currentTime + dt) % entry.duration;
          }
          if (ctx && !isHiddenView) {
            ctx.fillStyle = "#080808";
            ctx.fillRect(0, 0, cvs.width, cvs.height);
            ctx.strokeStyle = "rgba(242,240,233,0.12)";
            ctx.lineWidth = 2;
            for (let gx = 80; gx < cvs.width; gx += 80) {
              ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, cvs.height); ctx.stroke();
            }
            const t = entry.currentTime;
            const barX = (t / entry.duration) * cvs.width;
            ctx.fillStyle = "#8F1717";
            ctx.fillRect(0, cvs.height - 10, barX, 10);
            ctx.fillStyle = "#F2F0E9";
            ctx.font = "700 62px Antonio, Impact, sans-serif";
            ctx.fillText(String(vItem.thumbnailCaption || vItem.title || "SYMPOSIUM REEL").toUpperCase().slice(0, 32), 56, 336);
            ctx.fillStyle = "#D6D3CC";
            ctx.font = "600 24px 'JetBrains Mono', monospace";
            ctx.fillText(`TIMECODE // ${formatSec(t)} / ${formatSec(entry.duration)}`, 56, 392);
          }
          if (activeVideoEntry !== entry) {
            entry.rafId = requestAnimationFrame(drawPreviewFrame);
          }
        };
        entry.drawPreviewLoop = () => {
          entry.lastTick = performance.now();
          entry.rafId = requestAnimationFrame(drawPreviewFrame);
        };
        entry.drawPreviewLoop();
      }

      slot.appendChild(badge);
      card.appendChild(slot);
      card.appendChild(body);
      grid.appendChild(card);

      videoGalleryEntries.push(entry);

      const expandHandler = () => expandGalleryVideo(entry);
      slot.addEventListener("click", expandHandler);
      slot.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          expandHandler();
        }
      });
      openBtn.addEventListener("click", expandHandler);
    });

    refreshVideoPreviewObserver();
  }

  function renderGalleryVideos(videosList) {
    const grid = document.getElementById("video-gallery-grid");
    mountVideoCardsIntoGrid(grid, videosList, "gallery");
  }

  function expandGalleryVideo(entry) {
    const modal = document.getElementById("gallery-video-modal");
    const stageSlot = document.getElementById("vlb-stage-slot");
    const playBtn = document.getElementById("vlb-play");
    const timeEl = document.getElementById("vlb-time");
    const scrubber = document.getElementById("vlb-scrubber");
    const muteBtn = document.getElementById("vlb-mute");
    const volSlider = document.getElementById("vlb-volume");
    const fsBtn = document.getElementById("vlb-fs");
    const controlsBar = document.getElementById("vlb-controls");
    if (!modal || !stageSlot) return;

    if (activeVideoEntry && activeVideoEntry !== entry) closeExpandedGalleryVideo();
    lastFocusedEl = document.activeElement;
    activeVideoEntry = entry;

    setText("vlb-category", entry.cfg.category || "VIDEO REEL");
    setText("vlb-title", entry.cfg.title || "Symposium Reel");

    stageSlot.innerHTML = "";

    if (entry.parsed.kind === "native" && entry.mediaEl) {
      // CRITICAL: Move the EXISTING <video> DOM node directly to preserve exact currentTime!
      const vid = entry.mediaEl;
      const preservedTime = vid.currentTime || 0;
      const wasPlaying = !vid.paused;
      if (controlsBar) controlsBar.hidden = false;

      stageSlot.appendChild(vid);
      if (Math.abs((vid.currentTime || 0) - preservedTime) > 0.25 && vid.readyState >= 1) {
        vid.currentTime = preservedTime;
      }
      vid.volume = Number(volSlider?.value || 80) / 100;
      if (wasPlaying || vid.paused) vid.play().catch(() => {});

      const syncVideoModalUi = () => {
        if (activeVideoEntry !== entry) return;
        const dur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : entry.duration;
        const cur = vid.currentTime || 0;
        if (timeEl) timeEl.textContent = `${formatSec(cur)} / ${formatSec(dur)}`;
        if (scrubber) scrubber.value = String(Math.round((cur / dur) * 1000));
        if (playBtn) playBtn.textContent = vid.paused ? "PLAY" : "PAUSE";
        if (muteBtn) muteBtn.textContent = vid.muted ? "MUTED" : "SOUND ON";
      };

      vid.ontimeupdate = syncVideoModalUi;
      vid.onplay = syncVideoModalUi;
      vid.onpause = syncVideoModalUi;

      if (playBtn) {
        playBtn.onclick = () => {
          if (vid.paused) vid.play().catch(() => {});
          else vid.pause();
        };
      }
      if (scrubber) {
        scrubber.oninput = () => {
          const dur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : entry.duration;
          vid.currentTime = (Number(scrubber.value) / 1000) * dur;
          syncVideoModalUi();
        };
      }
      if (volSlider) {
        volSlider.oninput = () => {
          vid.volume = Number(volSlider.value) / 100;
          vid.muted = vid.volume === 0;
          syncVideoModalUi();
        };
      }
      if (muteBtn) {
        muteBtn.onclick = () => {
          vid.muted = !vid.muted;
          syncVideoModalUi();
        };
      }
      if (fsBtn) {
        fsBtn.onclick = () => {
          const card = modal.querySelector(".vlb-card");
          if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
          else if (card && card.requestFullscreen) card.requestFullscreen().catch(() => {});
        };
      }
      syncVideoModalUi();
    } else if (entry.parsed.kind === "youtube" || entry.parsed.kind === "vimeo") {
      // Track elapsed playback offset continuously and move live iframe or carry timestamp
      if (controlsBar) controlsBar.hidden = true;
      const elapsedSec = Math.floor((performance.now() - entry.lastTrackedTs) / 1000) % entry.duration;
      const ifr = entry.mediaEl;
      stageSlot.appendChild(ifr);
      if (entry.parsed.kind === "youtube" && ifr.contentWindow) {
        ifr.contentWindow.postMessage(JSON.stringify({ event: "command", func: "unMute", args: [] }), "*");
        ifr.contentWindow.postMessage(JSON.stringify({ event: "command", func: "seekTo", args: [elapsedSec, true] }), "*");
      }
    } else if (entry.mediaEl) {
      // Demo Canvas Reel: move live canvas directly & keep exact entry.currentTime advancing smoothly!
      if (controlsBar) controlsBar.hidden = false;
      if (entry.rafId) {
        cancelAnimationFrame(entry.rafId);
        entry.rafId = 0;
      }
      const cvs = entry.mediaEl;
      stageSlot.appendChild(cvs);
      const ctx = cvs.getContext("2d");

      const updateDemoUi = () => {
        if (timeEl) timeEl.textContent = `${formatSec(entry.currentTime)} / ${formatSec(entry.duration)}`;
        if (scrubber) scrubber.value = String(Math.round((entry.currentTime / entry.duration) * 1000));
        if (playBtn) playBtn.textContent = entry.isPlaying ? "PAUSE" : "PLAY";
      };

      const renderExpandedFrame = (now) => {
        if (activeVideoEntry !== entry) return;
        const dt = Math.min(0.1, (now - entry.lastTick) / 1000);
        entry.lastTick = now;
        if (entry.isPlaying) {
          entry.currentTime = (entry.currentTime + dt) % entry.duration;
        }
        if (ctx) {
          ctx.fillStyle = "#080808";
          ctx.fillRect(0, 0, cvs.width, cvs.height);
          ctx.strokeStyle = "rgba(242,240,233,0.16)";
          ctx.lineWidth = 1;
          for (let gx = 40; gx < cvs.width; gx += 40) {
            ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, cvs.height); ctx.stroke();
          }
          ctx.fillStyle = "#8F1717";
          ctx.fillRect(0, cvs.height - 8, (entry.currentTime / entry.duration) * cvs.width, 8);
          ctx.fillStyle = "#F2F0E9";
          ctx.font = "700 34px Antonio, Impact, sans-serif";
          ctx.fillText(String(entry.cfg.title || "VULCAN REEL").toUpperCase().slice(0, 34), 32, 160);
          ctx.fillStyle = "#D6D3CC";
          ctx.font = "600 14px 'JetBrains Mono', monospace";
          ctx.fillText(`EXPANDED THEATER // EXACT TIMESTAMP ${formatSec(entry.currentTime)}`, 32, 196);
        }
        updateDemoUi();
        entry.rafId = requestAnimationFrame(renderExpandedFrame);
      };

      if (playBtn) {
        playBtn.onclick = () => {
          entry.isPlaying = !entry.isPlaying;
          updateDemoUi();
        };
      }
      if (scrubber) {
        scrubber.oninput = () => {
          entry.currentTime = (Number(scrubber.value) / 1000) * entry.duration;
          updateDemoUi();
        };
      }
      if (muteBtn) muteBtn.onclick = () => {};
      if (fsBtn) {
        fsBtn.onclick = () => {
          const card = modal.querySelector(".vlb-card");
          if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
          else if (card && card.requestFullscreen) card.requestFullscreen().catch(() => {});
        };
      }
      entry.lastTick = performance.now();
      entry.rafId = requestAnimationFrame(renderExpandedFrame);
    }

    modal.hidden = false;
    document.body.classList.add("modal-open");
  }

  function closeExpandedGalleryVideo() {
    const modal = document.getElementById("gallery-video-modal");
    if (!modal || modal.hidden || !activeVideoEntry) return;
    const entry = activeVideoEntry;
    activeVideoEntry = null;

    if (entry.rafId) {
      cancelAnimationFrame(entry.rafId);
      entry.rafId = 0;
    }

    // Reparent the SAME live media element back into its preview slot without resetting timestamp!
    if (entry.mediaEl && entry.slot) {
      if (entry.parsed.kind === "native") {
        const vid = entry.mediaEl;
        vid.ontimeupdate = null;
        vid.onplay = null;
        vid.onpause = null;
        vid.muted = true;
        const badge = entry.slot.querySelector(".vgal-play-badge");
        entry.slot.insertBefore(vid, badge || null);
        vid.play().catch(() => {});
      } else if (entry.parsed.kind === "youtube" || entry.parsed.kind === "vimeo") {
        const badge = entry.slot.querySelector(".vgal-play-badge");
        entry.slot.insertBefore(entry.mediaEl, badge || null);
      } else {
        const badge = entry.slot.querySelector(".vgal-play-badge");
        entry.slot.insertBefore(entry.mediaEl, badge || null);
        entry.isPlaying = true;
        if (typeof entry.drawPreviewLoop === "function") entry.drawPreviewLoop();
      }
    }

    modal.hidden = true;
    document.body.classList.remove("modal-open");
    if (lastFocusedEl && typeof lastFocusedEl.focus === "function") lastFocusedEl.focus();
  }

  /* --------------------------------------------------------------------------
     4d. Contact View & Validated Real Email Submission (/api/contact)
     -------------------------------------------------------------------------- */
  function renderContactChannelsAndMap() {
    const channelsEl = document.getElementById("contact-channels-grid");
    const cCfg = config.contact || {};

    if (channelsEl) {
      const items = [
        { label: "Instagram", href: safeExternalUrl(activeLinks.instagram) },
        { label: "LinkedIn", href: safeExternalUrl(activeLinks.linkedin) },
        { label: "YouTube", href: safeExternalUrl(activeLinks.youtube) },
        { label: "Facebook", href: safeExternalUrl(activeLinks.facebook) },
        { label: "Official College Website", href: safeExternalUrl(activeLinks.collegeWebsite) },
        { label: "Event Registration Page", href: safeExternalUrl(activeLinks.registrationUrl) },
        { label: "Location Map", href: safeExternalUrl(activeLinks.googleMaps) },
        { label: "GitHub", href: safeExternalUrl(activeLinks.github) },
        { label: "X / Twitter", href: safeExternalUrl(activeLinks.x) },
        {
          label: `Email: ${activeLinks.contactEmail || ""}`,
          href: activeLinks.contactEmail ? `mailto:${activeLinks.contactEmail}` : "",
        },
      ].filter((x) => Boolean(x.href));

      channelsEl.innerHTML = items.length
        ? items
            .map((x) => {
              const isMail = x.href.startsWith("mailto:");
              return `<a href="${escapeHtml(x.href)}" class="channel-pill" ${isMail ? "" : 'target="_blank" rel="noopener noreferrer"'}>${escapeHtml(x.label)} ↗</a>`;
            })
            .join("")
        : `<span class="channel-muted">Configure social &amp; institution links in the Admin Portal.</span>`;
    }

    const address = cCfg.address || config.site.location || "Campus Auditorium";
    setText("contact-venue-address", address);

    const mapWrap = document.getElementById("contact-map-frame-wrap");
    const mapActions = document.getElementById("contact-map-actions");
    const embedUrl = safeExternalUrl(cCfg.mapEmbedUrl);
    const gmUrl = safeExternalUrl(activeLinks.googleMaps || cCfg.googleMapsUrl);
    const fallbackSearchMap = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
    const dirTarget = gmUrl || embedUrl || fallbackSearchMap;

    if (mapWrap) {
      if (embedUrl && /^https:\/\/(www\.openstreetmap\.org\/export\/embed|maps\.google\.com\/maps\?.*output=embed|www\.google\.com\/maps\/embed)/i.test(embedUrl)) {
        mapWrap.innerHTML = `<iframe src="${escapeHtml(embedUrl)}" title="Event Venue Map" loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
      } else {
        mapWrap.innerHTML = `
          <a href="${escapeHtml(dirTarget)}" target="_blank" rel="noopener noreferrer" class="map-fallback-box map-fallback-link">
            <span class="mono-xs map-fallback-tag">VENUE COORDINATES</span>
            <strong class="map-fallback-title">${escapeHtml(address)}</strong>
            <span class="mono-xs map-fallback-cta">CLICK TO OPEN LOCATION IN GOOGLE MAPS ↗</span>
          </a>
        `;
      }
    }

    if (mapActions) {
      mapActions.innerHTML = `
        <a href="${escapeHtml(dirTarget)}" target="_blank" rel="noopener noreferrer" class="btn btn-black btn-sm">Open in Google Maps ↗</a>
        <a href="${escapeHtml(fallbackSearchMap)}" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-sm">Get Directions →</a>
      `;
    }
  }

  function renderContactView() {
    const cCfg = config.contact || {};
    setText("contact-eyebrow", cCfg.eyebrow || "TRANSMISSION DESK // DIRECT LINE");
    setText("contact-page-heading", cCfg.heading || "LET'S START A CONVERSATION.");
    setText("contact-subtext", cCfg.subtext || "Have a question, an idea, or need assistance? We'd love to hear from you.");

    const desksEl = document.getElementById("contact-desks-grid");
    if (desksEl) {
      const desks = Array.isArray(cCfg.desks) ? cCfg.desks : [];
      desksEl.innerHTML = desks
        .map(
          (d) => `
            <article class="contact-desk-card">
              <span class="desk-label">${escapeHtml(d.deskTitle || "ENQUIRY DESK")}</span>
              <strong class="desk-name">${escapeHtml(d.name || "Coordinator")}</strong>
              <span class="desk-role">${escapeHtml(d.designation || "")}</span>
              ${d.email ? `<a class="desk-meta-link" href="mailto:${escapeHtml(d.email)}">${escapeHtml(d.email)}</a>` : ""}
              ${d.phone ? `<a class="desk-meta-link" href="tel:${escapeHtml(String(d.phone).replace(/\s+/g, ""))}">${escapeHtml(d.phone)}</a>` : ""}
            </article>
          `
        )
        .join("");
    }

    renderContactChannelsAndMap();
  }

  function setupContactForm() {
    const form = document.getElementById("contact-enquiry-form");
    if (!form) return;
    const errBanner = document.getElementById("contact-server-error");
    const okBanner = document.getElementById("contact-server-success");
    const submitBtn = document.getElementById("contact-submit-btn");
    let submitting = false;

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (submitting) return;
      if (errBanner) errBanner.hidden = true;
      if (okBanner) okBanner.hidden = true;

      ["fullName", "email", "phone", "organisation", "subject", "message"].forEach((k) => {
        const el = document.getElementById(`err-cf-${k}`);
        if (el) el.textContent = "";
      });

      const payload = {
        fullName: document.getElementById("cf-fullname")?.value.trim() || "",
        email: document.getElementById("cf-email")?.value.trim() || "",
        phone: document.getElementById("cf-phone")?.value.trim() || "",
        organisation: document.getElementById("cf-org")?.value.trim() || "",
        subject: document.getElementById("cf-subject")?.value.trim() || "",
        message: document.getElementById("cf-message")?.value.trim() || "",
        website: document.getElementById("cf-website")?.value.trim() || "",
      };

      const errs = {};
      if (!payload.fullName) errs.fullName = "Full name is required.";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) errs.email = "Enter a valid email address.";
      const digits = payload.phone.replace(/\D/g, "");
      if (digits.length < 7 || digits.length > 16) errs.phone = "Enter a valid 7–16 digit phone number.";
      if (!payload.organisation) errs.organisation = "College or organisation is required.";
      if (!payload.subject) errs.subject = "Subject is required.";
      if (payload.message.length < 10) errs.message = "Message must be at least 10 characters.";

      if (Object.keys(errs).length) {
        Object.entries(errs).forEach(([k, msg]) => {
          const el = document.getElementById(`err-cf-${k}`);
          if (el) el.textContent = msg;
        });
        return;
      }

      submitting = true;
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.querySelector("span").textContent = "Transmitting Message...";
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      try {
        const res = await fetch("/api/contact", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          signal: controller.signal,
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok || !data.delivered) {
          throw new Error(data.error || "Unable to send your enquiry right now.");
        }
        if (okBanner) {
          okBanner.textContent = data.message || "Your enquiry has been sent and delivered.";
          okBanner.hidden = false;
        }
        form.reset();
      } catch (err) {
        if (errBanner) {
          errBanner.textContent = err.name === "AbortError" ? "Request timed out. Please retry." : err.message;
          errBanner.hidden = false;
        }
      } finally {
        clearTimeout(timer);
        submitting = false;
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.querySelector("span").textContent = "Send Message";
        }
      }
    });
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
                <input type="text" id="m-${i}-name" data-m-k="fullName" placeholder="Enter full name" value="${escapeHtml(saved.fullName || "")}" required />
                <span class="field-error" id="err-m-${i}-fullName"></span>
              </div>
              <div class="field">
                <label for="m-${i}-dept">Department *</label>
                <input type="text" id="m-${i}-dept" data-m-k="department" placeholder="Enter department" value="${escapeHtml(saved.department || "")}" required />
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
                <input type="tel" id="m-${i}-phone" data-m-k="phone" placeholder="Enter phone number" value="${escapeHtml(saved.phone || "")}" required />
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
      const timeoutId = setTimeout(() => controller.abort(), 15000);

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
          const qrPassPayload = [
            "VULCAN26 PASS",
            `ID: ${String(rec.enrollmentId || "")}`,
            `NAME: ${String(rec.fullName || "").slice(0, 34)}`,
            `EVENT: ${String(rec.eventTitle || "").slice(0, 28)}`,
            `TEAM: ${String(rec.teamName || "").slice(0, 24)} (${String(rec.teamMembers || "1")})`,
            `VALID: ${fmtDate(expiresDate)}`,
            `VERIFY: ${qrToken}`,
          ].join("\n");
          const othersList = Array.isArray(rec.otherMembers) ? rec.otherMembers : [];
          const othersHtml = othersList.length
            ? `<div class="pass-members-list"><span>Additional Team Members</span>${othersList
                .map(
                  (m, idx) =>
                    `<div class="pass-member-row"><strong>M${idx + 2}: ${escapeHtml(m.fullName)}</strong> · ${escapeHtml(m.department)} (${escapeHtml(m.year)}) · ${escapeHtml(m.phone)}</div>`
                )
                .join("")}</div>`
            : "";

          const passEmail = body.passEmail || {};
          const emailStatusBanner = passEmail.sent
            ? `<div class="pass-email-note is-sent">PASS EMAILED -> Sent with full details &amp; working 10-day QR pass to <strong>${escapeHtml(rec.email)}</strong>.</div>`
            : `<div class="pass-email-note is-pending">EMAIL DISPATCH NOTE: ${escapeHtml(passEmail.reason || "Email provider key not configured yet.")} You can still download your PNG pass below immediately.</div>`;

          confirmation.innerHTML = `
            <div class="pass-header">
              <div>
                <span class="ledger-label">CONFIRMED SYMPOSIUM ARENA PASS · 10-DAY ENTRY QR</span>
                <div class="pass-id">${escapeHtml(rec.enrollmentId)}</div>
              </div>
              <span class="pass-badge">${escapeHtml(rec.status)}</span>
            </div>
            ${emailStatusBanner}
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
            window.QRCodeGen.drawToCanvas(qrCanvas, qrPassPayload, 220);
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
              window.QRCodeGen.drawToCanvas(qrOffscreen, qrPassPayload, 240);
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

  let sectionObserver = null;

  function syncScrollVisibility(viewportHeight) {
    const vh = viewportHeight || window.innerHeight || 800;
    const enterBottom = vh * 0.88;
    const enterTop = vh * 0.10;
    const exitPad = 36;
    const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reduced) {
      document.querySelectorAll(".reveal, .reveal-text").forEach((el) => el.classList.add("is-visible"));
      document.querySelectorAll(".kinetic-sec").forEach((sec) => sec.classList.add("sec-entered"));
      return;
    }

    document.querySelectorAll(".kinetic-sec").forEach((sec) => {
      if (sec.hidden || sec.closest(".site-view")?.hidden) return;
      if (sec.id === "home") {
        sec.classList.add("sec-entered");
        return;
      }
      const rect = sec.getBoundingClientRect();
      if (rect.bottom < -exitPad) {
        sec.classList.remove("sec-entered");
        sec.dataset.scrollOrigin = "top";
      } else if (rect.top > vh + exitPad) {
        sec.classList.remove("sec-entered");
        sec.dataset.scrollOrigin = "bottom";
      } else if (rect.top <= vh * 0.86 && rect.bottom >= vh * 0.12) {
        sec.classList.add("sec-entered");
      }
    });

    let batchIdx = 0;
    document.querySelectorAll(".reveal, .reveal-text").forEach((el) => {
      if (el.closest(".site-view")?.hidden || el.closest("#home")) return;
      const rect = el.getBoundingClientRect();
      if (rect.bottom < -exitPad) {
        if (el.classList.contains("is-visible")) el.classList.remove("is-visible");
        el.dataset.scrollOrigin = "top";
      } else if (rect.top > vh + exitPad) {
        if (el.classList.contains("is-visible")) el.classList.remove("is-visible");
        el.dataset.scrollOrigin = "bottom";
      } else if (!el.classList.contains("is-visible") && rect.top <= enterBottom && rect.bottom >= enterTop) {
        const delayMs = rect.height < 420 ? (batchIdx % 4) * 75 : 0;
        el.style.setProperty("--reveal-delay", `${delayMs}ms`);
        batchIdx += 1;
        el.classList.add("is-visible");
      }
    });
  }

  function setupRevealObserver() {
    const kineticSections = document.querySelectorAll(".kinetic-sec");
    const revealTargets = document.querySelectorAll(".reveal, .reveal-text");
    const vh = window.innerHeight || 800;

    if (!("IntersectionObserver" in window)) {
      revealTargets.forEach((el) => el.classList.add("is-visible"));
      kineticSections.forEach((sec) => sec.classList.add("sec-entered"));
      return;
    }

    if (revealObserver) revealObserver.disconnect();
    revealObserver = new IntersectionObserver(
      () => syncScrollVisibility(window.innerHeight || 800),
      { threshold: [0, 0.1, 0.25], rootMargin: "48px 0px 48px 0px" }
    );
    revealTargets.forEach((el) => {
      if (el.closest(".site-view")?.hidden || el.closest("#home")) return;
      revealObserver.observe(el);
    });

    if (sectionObserver) sectionObserver.disconnect();
    sectionObserver = new IntersectionObserver(
      () => syncScrollVisibility(window.innerHeight || 800),
      { threshold: [0, 0.08], rootMargin: "48px 0px 48px 0px" }
    );
    kineticSections.forEach((sec) => sectionObserver.observe(sec));

    syncScrollVisibility(vh);
  }

  function switchPage(pageName, scrollTargetId = "", skipAnim = false) {
    const targetPage = ["home", "gallery", "contact"].includes(pageName) ? pageName : "home";
    const views = {
      home: document.getElementById("view-home"),
      gallery: document.getElementById("view-gallery"),
      contact: document.getElementById("view-contact"),
    };
    const curtain = document.getElementById("page-curtain");
    const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const commitSwitch = () => {
      activePage = targetPage;
      const isGallery = targetPage === "gallery";
      document.body.classList.toggle("is-gallery-view", isGallery);
      const topNav = document.getElementById("navbar");
      const signalRail = document.getElementById("event-signal-rail");
      if (topNav) topNav.hidden = isGallery;
      if (signalRail) signalRail.hidden = isGallery;

      Object.entries(views).forEach(([name, el]) => {
        if (el) el.hidden = name !== targetPage;
      });
      document.querySelectorAll("[data-page]").forEach((el) => {
        el.classList.toggle("active", el.getAttribute("data-page") === targetPage);
      });
      document.querySelectorAll(".signal-node-btn").forEach((btn) => {
        btn.classList.toggle("is-active", btn.getAttribute("data-signal-page") === targetPage);
      });

      if (scrollTargetId) {
        const tgt = document.getElementById(scrollTargetId);
        if (tgt) tgt.scrollIntoView({ behavior: reduced ? "auto" : "smooth" });
        else window.scrollTo(0, 0);
      } else {
        window.scrollTo({ top: 0, behavior: "auto" });
      }
      setupRevealObserver();
      videoGalleryEntries.forEach((e) => {
        if (e.parsed.kind === "native" && e.mediaEl && e.slot.closest(".site-view")?.hidden) {
          e.mediaEl.pause();
        }
      });
      refreshVideoPreviewObserver();
    };

    if (curtain && !skipAnim && !reduced && activePage !== targetPage) {
      curtain.classList.add("is-closing");
      setTimeout(() => {
        commitSwitch();
        curtain.classList.remove("is-closing");
      }, 240);
    } else {
      commitSwitch();
    }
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

    document.querySelectorAll("[data-page]").forEach((link) => {
      link.addEventListener("click", (e) => {
        e.preventDefault();
        const pg = link.getAttribute("data-page") || "home";
        switchPage(pg);
        try {
          if (`#${pg}` !== window.location.hash) {
            history.pushState(null, "", `#${pg}`);
          }
        } catch (_) {}
      });
    });

    window.addEventListener("hashchange", () => {
      const h = (window.location.hash || "").replace(/^#/, "");
      if (h === "gallery" || h === "contact") {
        switchPage(h, "", true);
      } else if (["about", "events", "schedule", "media-hub", "register"].includes(h)) {
        switchPage("home", h, true);
      } else {
        switchPage("home", "", true);
      }
    });

    const handleRegisterJump = (e) => {
      const extReg = safeExternalUrl(activeLinks.registrationUrl || config.banner?.ctaUrl);
      if (extReg) {
        e.preventDefault();
        window.open(extReg, "_blank", "noopener,noreferrer");
        return;
      }
      e.preventDefault();
      switchPage("home", "register");
    };
    document.getElementById("nav-register-cta")?.addEventListener("click", handleRegisterJump);
    document.getElementById("mob-register-cta")?.addEventListener("click", handleRegisterJump);
    document.getElementById("footer-register-link")?.addEventListener("click", handleRegisterJump);
    document.getElementById("banner-cta")?.addEventListener("click", handleRegisterJump);
    document.getElementById("hero-secondary-cta")?.addEventListener("click", handleRegisterJump);
    document.getElementById("hero-primary-cta")?.addEventListener("click", (e) => {
      e.preventDefault();
      switchPage("home", "about");
    });

    document.querySelectorAll("[data-goto-page]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const pg = btn.getAttribute("data-goto-page") || "gallery";
        const fil = btn.getAttribute("data-filter");
        renderGalleryView();
        switchPage(pg, fil === "Videos" ? "gallery-videos-section" : "");
        try {
          if (`#${pg}` !== window.location.hash) {
            history.pushState(null, "", `#${pg}`);
          }
        } catch (_) {}
      });
    });

    document.getElementById("btn-view-all-events")?.addEventListener("click", () => openDirectoryModal("events"));
    document.getElementById("btn-view-full-schedule")?.addEventListener("click", () => openDirectoryModal("schedule"));
    document.getElementById("back-to-top-link")?.addEventListener("click", (e) => {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });

    document.getElementById("btn-skip-intro")?.addEventListener("click", () => finishIntro(true));
    document.getElementById("modal-close-btn")?.addEventListener("click", closeEventModal);
    document.getElementById("event-modal")?.addEventListener("click", (e) => {
      if (e.target === e.currentTarget) closeEventModal();
    });
    document.getElementById("vlb-close")?.addEventListener("click", closeExpandedGalleryVideo);
    document.getElementById("gallery-video-modal")?.addEventListener("click", (e) => {
      if (e.target === e.currentTarget) closeExpandedGalleryVideo();
    });

    setupGalleryLightboxControls();

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        const overlay = document.getElementById("cine-intro");
        if (overlay && !overlay.hidden) {
          finishIntro(true);
          return;
        }
        closeExpandedGalleryVideo();
        closeGalleryLightbox();
        closeEventModal();
      } else {
        const lb = document.getElementById("gallery-lightbox");
        if (lb && !lb.hidden) {
          if (e.key === "ArrowLeft") document.getElementById("lb-prev")?.click();
          else if (e.key === "ArrowRight") document.getElementById("lb-next")?.click();
          else if (e.key === "+" || e.key === "=") document.getElementById("lb-zoom-in")?.click();
          else if (e.key === "-") document.getElementById("lb-zoom-out")?.click();
        }
      }
    });

    const initialHash = (window.location.hash || "").replace(/^#/, "");
    if (initialHash === "gallery" || initialHash === "contact") {
      switchPage(initialHash, "", true);
    } else if (["about", "events", "schedule", "media-hub", "register"].includes(initialHash)) {
      switchPage("home", initialHash, true);
    }

    const progressBar = document.getElementById("scroll-progress-bar");
    const timelineShell = document.querySelector(".timeline-shell");
    const timelineProgress = document.getElementById("timeline-progress");
    const heroSection = document.getElementById("home");
    const pageWrapper = document.querySelector(".page-wrapper");
    const kineticSections = Array.from(document.querySelectorAll(".kinetic-sec"));
    const prefersReducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const homeSections = ["home", "about", "events", "why-participate", "schedule", "media-hub", "people", "register"]
      .map((id) => document.getElementById(id))
      .filter(Boolean);

    let smoothSy = window.scrollY || 0;
    let lastTargetSy = smoothSy;
    let currentSkew = 0;
    let smoothRafId = 0;

    function runSmoothScrollLoop() {
      smoothRafId = 0;
      const targetSy = window.scrollY || 0;
      const vh = window.innerHeight || 800;
      const docH = document.documentElement.scrollHeight - vh;

      // Exponential smoothing for buttery 60-120fps physics
      const deltaSy = targetSy - lastTargetSy;
      lastTargetSy = targetSy;
      smoothSy += (targetSy - smoothSy) * 0.16;

      if (progressBar) {
        progressBar.style.transform = `scaleX(${docH > 0 ? Math.min(1, Math.max(0, smoothSy / docH)).toFixed(4) : 0})`;
      }

      if (!prefersReducedMotion) {
        const desiredSkew = Math.max(-2.4, Math.min(2.4, deltaSy * 0.05));
        currentSkew += (desiredSkew - currentSkew) * 0.18;
        if (pageWrapper) {
          pageWrapper.style.setProperty("--scroll-skew", Math.abs(currentSkew) < 0.01 ? "0" : currentSkew.toFixed(3));
        }

        if (heroSection && activePage === "home") {
          const heroH = Math.max(360, heroSection.offsetHeight || vh);
          const heroExit = Math.min(1, Math.max(0, smoothSy / heroH));
          heroSection.style.setProperty("--hero-exit", heroExit.toFixed(4));
        }

        kineticSections.forEach((sec) => {
          if (sec.hidden || sec.closest(".site-view")?.hidden) return;
          if (sec.id !== "home") {
            const rect = sec.getBoundingClientRect();
            const centerOffset = (rect.top + Math.min(rect.height, vh) * 0.5 - vh * 0.5) / vh;
            const clamped = Math.max(-1, Math.min(1, centerOffset));
            sec.style.setProperty("--sec-shift", clamped.toFixed(3));
          }
        });

        syncScrollVisibility(vh);
      }

      if (activePage === "home") {
        const pos = smoothSy + 180;
        let currentId = "home";
        homeSections.forEach((s) => {
          if (s.offsetTop <= pos) currentId = s.id;
        });
        document.querySelectorAll(".signal-node-btn").forEach((btn) => {
          const tgt = btn.getAttribute("data-signal-target");
          btn.classList.toggle("is-active", tgt === currentId);
        });
      }

      if (timelineShell && timelineProgress) {
        const tRect = timelineShell.getBoundingClientRect();
        const triggerY = vh * 0.62;
        const filled = Math.min(1, Math.max(0, (triggerY - tRect.top) / Math.max(1, tRect.height)));
        timelineProgress.style.transform = `scaleY(${filled.toFixed(4)})`;
        timelineShell.querySelectorAll(".timeline-row").forEach((row) => {
          row.classList.toggle("is-passed", row.getBoundingClientRect().top <= triggerY);
        });
      }

      const settled = Math.abs(targetSy - smoothSy) < 0.35 && Math.abs(currentSkew) < 0.015;
      if (!settled && !prefersReducedMotion) {
        smoothRafId = requestAnimationFrame(runSmoothScrollLoop);
      }
    }

    window.addEventListener(
      "scroll",
      () => {
        if (!smoothRafId) {
          smoothRafId = requestAnimationFrame(runSmoothScrollLoop);
        }
      },
      { passive: true }
    );
    runSmoothScrollLoop();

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
    if ("scrollRestoration" in history) {
      history.scrollRestoration = "manual";
    }
    const h = (window.location.hash || "").replace(/^#/, "");
    if (!["about", "events", "schedule", "media-hub", "register"].includes(h)) {
      window.scrollTo({ top: 0, behavior: "auto" });
    }
    hydrateSite();
    setupRevealObserver();
    setupRegistration();
    setupContactForm();
    setupNavigationAndScroll();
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
