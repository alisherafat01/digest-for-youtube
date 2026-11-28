// Content script on youtube.com: puts a "Summary" chip on every video thumbnail and a Summary
// button under the title on watch pages, and shows results in a side panel that can switch to
// the settings view. Video details and subtitles come from youtube.js; model calls happen in
// background.js. shared.js and youtube.js are loaded before this file.
(() => {
  "use strict";

  const { t, getSettings, uiLanguage, isRtl, usableCache, LONG_SECONDS, CACHE_PREFIX } = ytds;
  const BTN = "ytds-btn";
  const WATCH_BTN = "ytds-watch-btn";
  const DIR = t("@@bidi_dir") === "rtl" ? "rtl" : "ltr";
  const ICON =
    '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" ' +
    'd="M4 5h16v2H4zm0 4h16v2H4zm0 4h10v2H4zm0 4h7v2H4zm14.5-3l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9z"/></svg>';

  // ---------- helpers ----------
  function videoIdFromHref(href) {
    try {
      const u = new URL(href, location.origin);
      return u.pathname === "/watch" ? u.searchParams.get("v") : null;
    } catch {
      return null;
    }
  }

  function fmtDuration(sec) {
    if (!sec) return "";
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
  }

  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  }

  // "Label: text" -> bold label (the prompt asks for labels on enumerated items)
  function pointHtml(p) {
    const m = String(p).match(/^([^:：\n]{2,70})[:：]\s+([\s\S]+)$/);
    return m ? `<b>${esc(m[1])}:</b> ${esc(m[2])}` : esc(p);
  }

  // ---------- thumbnail chips ----------
  function titleNear(a) {
    const box = a.closest(
      "ytd-rich-item-renderer, ytd-video-renderer, ytd-compact-video-renderer, ytd-grid-video-renderer, " +
        "ytd-playlist-video-renderer, ytd-playlist-panel-video-renderer, yt-lockup-view-model",
    );
    const el = box?.querySelector("#video-title, h3") || box?.querySelector(`[title]:not(.${BTN})`);
    return (el?.getAttribute("title") || el?.textContent || "").trim();
  }

  function swallow(e) {
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
  }

  function makeButton() {
    const b = document.createElement("button");
    b.type = "button";
    b.className = BTN;
    b.title = t("chipTitle");
    b.innerHTML = `${ICON}<span>${esc(t("chipLabel"))}</span>`;
    for (const ev of ["mousedown", "mouseup", "pointerdown", "pointerup", "touchstart", "dblclick"]) {
      b.addEventListener(ev, swallow, true);
    }
    b.addEventListener(
      "click",
      (e) => {
        swallow(e);
        // read the id now: YouTube recycles thumbnail elements for other videos
        const a = b.closest("a");
        const id = a && videoIdFromHref(a.getAttribute("href"));
        if (id) panel.open(id, titleNear(a));
      },
      true,
    );
    return b;
  }

  // the Summary button under the title of the watch page
  function makeWatchButton() {
    const b = document.createElement("button");
    b.type = "button";
    b.className = WATCH_BTN;
    b.title = t("chipTitle");
    b.innerHTML = `${ICON}<span>${esc(t("chipLabel"))}</span>`;
    b.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const id = new URLSearchParams(location.search).get("v");
      const title = document.querySelector("ytd-watch-metadata #title h1, #above-the-fold #title h1")?.textContent?.trim();
      if (id) panel.open(id, title || "");
    });
    return b;
  }

  function placeWatchButton() {
    if (location.pathname !== "/watch") return null;
    const host = document.querySelector("ytd-watch-metadata #title, #above-the-fold #title");
    if (!host) return null;
    return host.querySelector(`:scope > .${WATCH_BTN}`) || host.appendChild(makeWatchButton());
  }

  let scanTimer = 0;
  function scheduleScan() {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(scan, 300);
  }

  async function scan() {
    const ids = new Map(); // id -> [buttons]
    const add = (id, b) => (ids.has(id) ? ids.get(id).push(b) : ids.set(id, [b]));
    for (const a of document.querySelectorAll('a[href*="/watch?v="]')) {
      // only thumbnail links (they hold an image), not titles or channel links
      if (!a.querySelector("img, yt-image, yt-thumbnail-view-model")) continue;
      const id = videoIdFromHref(a.getAttribute("href"));
      if (!id) continue;
      let b = a.querySelector(`:scope > .${BTN}`);
      if (!b) {
        if (getComputedStyle(a).position === "static") a.style.position = "relative";
        b = makeButton();
        a.appendChild(b);
      }
      add(id, b);
    }
    const watchBtn = placeWatchButton();
    const watchId = new URLSearchParams(location.search).get("v");
    if (watchBtn && watchId) add(watchId, watchBtn);
    if (!ids.size) return;
    const { language } = await getSettings();
    const cache = await chrome.storage.local.get([...ids.keys()].map((id) => CACHE_PREFIX + id));
    for (const [id, buttons] of ids) {
      const c = cache[CACHE_PREFIX + id];
      const ok = usableCache(c, language, false);
      const state = panel.loadingId === id ? "loading" : ok ? (c.summary ? "done" : "seen") : "";
      for (const b of buttons) {
        if ((b.dataset.state || "") !== state) b.dataset.state = state;
      }
    }
  }

  function setButtonsState(id, state) {
    for (const a of document.querySelectorAll(`a[href*="v=${CSS.escape(id)}"]`)) {
      const b = a.querySelector(`:scope > .${BTN}`);
      if (b) b.dataset.state = state;
    }
    if (new URLSearchParams(location.search).get("v") === id) {
      const b = document.querySelector(`.${WATCH_BTN}`);
      if (b) b.dataset.state = state;
    }
  }

  // ---------- side panel ----------
  const PANEL_CSS = `
    :host { all: initial; }
    .wrap {
      --bg: #ffffff; --fg: #0f0f0f; --muted: #606060; --line: #e5e5e5; --soft: #f2f2f2;
      --accent: #5b4ce6; --accent-fg: #ffffff; --ok: #1e8e3e; --fun: #b45309; --err: #c5221f;
      --shadow: 0 8px 32px rgba(0,0,0,.18);
      position: fixed; top: 64px; right: 16px; bottom: 16px; width: min(440px, calc(100vw - 32px));
      display: flex; flex-direction: column; text-align: start;
      background: var(--bg); color: var(--fg); border: 1px solid var(--line); border-radius: 16px;
      box-shadow: var(--shadow); z-index: 2147483000; overflow: hidden;
      font: 14px/1.75 "Segoe UI", "Vazirmatn", Roboto, Tahoma, system-ui, sans-serif;
      transform: translateX(calc(100% + 24px)); transition: transform .22s ease;
    }
    .wrap.open { transform: none; }
    .wrap.dark {
      --bg: #212121; --fg: #f1f1f1; --muted: #aaaaaa; --line: #3a3a3a; --soft: #2c2c2c;
      --accent: #9d93ff; --accent-fg: #0f0f0f; --ok: #6dd58c; --fun: #f6b26b; --err: #f28b82;
      --shadow: 0 8px 32px rgba(0,0,0,.6);
    }
    header { display: flex; align-items: center; gap: 4px; padding: 10px 12px 10px 16px; border-bottom: 1px solid var(--line); }
    header .brand { font-weight: 700; font-size: 15px; flex: 1; }
    button { font: inherit; color: inherit; cursor: pointer; }
    .icon { background: none; border: 0; width: 34px; height: 34px; border-radius: 50%; font-size: 18px; line-height: 1; }
    .icon:hover, .icon.on { background: var(--soft); }
    .body { padding: 16px; overflow-y: auto; flex: 1; }
    .settings { flex: 1; border: 0; width: 100%; display: block; background: var(--bg); }
    .wrap.view-settings .body, .wrap.view-settings .actions { display: none; }
    .wrap:not(.view-settings) .settings { display: none; }
    .title { font-size: 16px; font-weight: 700; line-height: 1.5; margin: 0 0 4px; }
    .title a { color: inherit; text-decoration: none; }
    .title a:hover { text-decoration: underline; }
    .meta { color: var(--muted); font-size: 12.5px; margin-bottom: 12px; }
    .badge { display: inline-block; font-size: 12px; font-weight: 700; padding: 1px 10px; border-radius: 999px; margin-bottom: 8px; }
    .badge.learn { background: color-mix(in srgb, var(--ok) 15%, transparent); color: var(--ok); }
    .badge.fun { background: color-mix(in srgb, var(--fun) 15%, transparent); color: var(--fun); }
    .caption { color: var(--muted); margin: 0 0 12px; }
    .summary { font-size: 15px; margin: 0 0 14px; padding: 12px 14px; background: var(--soft); border-radius: 12px; }
    h4 { margin: 0 0 6px; font-size: 13px; color: var(--muted); font-weight: 700; }
    ul { margin: 0 0 12px; padding-inline-start: 20px; }
    li { margin-bottom: 6px; }
    [dir="rtl"] { text-align: right; }
    [dir="ltr"] { text-align: left; }
    .note { padding: 12px 14px; border: 1px dashed var(--line); border-radius: 12px; margin-bottom: 12px; }
    .status { display: flex; gap: 10px; align-items: center; color: var(--muted); padding: 12px 14px; background: var(--soft); border-radius: 12px; margin-bottom: 12px; }
    .spin { width: 16px; height: 16px; flex: none; border: 2px solid var(--line); border-top-color: var(--accent); border-radius: 50%; animation: r .8s linear infinite; }
    @keyframes r { to { transform: rotate(360deg); } }
    .skel { height: 12px; background: var(--soft); border-radius: 6px; margin: 8px 0; animation: p 1.2s ease-in-out infinite; }
    @keyframes p { 50% { opacity: .5; } }
    .error { color: var(--err); padding: 12px 14px; border: 1px solid color-mix(in srgb, var(--err) 40%, transparent); border-radius: 12px; margin-bottom: 12px; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--line); }
    .btn { border: 1px solid var(--line); background: var(--bg); border-radius: 999px; padding: 4px 14px; font-size: 13px; }
    .btn:hover { background: var(--soft); }
    .btn.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); }
    .foot { color: var(--muted); font-size: 11.5px; margin-top: 8px; }
    @media (prefers-reduced-motion: reduce) { .wrap { transition: none; } .spin, .skel { animation: none; } }
  `;

  const panel = {
    host: null,
    root: null,
    wrap: null,
    port: null,
    pingTimer: 0,
    loadingId: null,
    view: "summary",
    last: {}, // the last render() arguments, to come back from the settings view
    current: null, // { id, titleHint, video, longOk }

    ensure() {
      if (this.root) return;
      this.host = document.createElement("div");
      this.host.id = "ytds-panel-host";
      this.root = this.host.attachShadow({ mode: "open" });
      this.root.innerHTML = `<style>${PANEL_CSS}</style>
        <div class="wrap" role="dialog" dir="${DIR}" lang="${esc(uiLanguage())}" aria-label="${esc(t("panelTitle"))}">
          <header>
            <span class="brand">✦ ${esc(t("panelTitle"))}</span>
            <button class="icon" data-act="settings" title="${esc(t("settings"))}" aria-label="${esc(t("settings"))}">⚙</button>
            <button class="icon" data-act="close" title="${esc(t("close"))}" aria-label="${esc(t("close"))}">✕</button>
          </header>
          <div class="body"></div>
          <iframe class="settings" title="${esc(t("settings"))}"></iframe>
          <div class="actions"></div>
        </div>`;
      document.documentElement.appendChild(this.host);
      this.wrap = this.root.querySelector(".wrap");
      this.root.addEventListener("click", (e) => {
        const act = e.target.closest("[data-act]")?.dataset.act;
        if (act) this.action(act);
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && this.isOpen()) this.close();
      });
      // close like a dialog when the user clicks anywhere else on the page
      document.addEventListener(
        "mousedown",
        (e) => {
          if (!this.isOpen()) return;
          const path = e.composedPath();
          if (path.includes(this.host)) return;
          if (path.some((n) => n.classList?.contains(BTN) || n.classList?.contains(WATCH_BTN))) return;
          this.close();
        },
        true,
      );
    },

    isOpen() {
      return Boolean(this.wrap?.classList.contains("open"));
    },

    dark() {
      return document.documentElement.hasAttribute("dark");
    },

    open(id, titleHint) {
      this.ensure();
      this.wrap.classList.toggle("dark", this.dark());
      this.current = { id, titleHint, video: null, longOk: false };
      this.setView("summary", false);
      this.render({ status: t("preparing") });
      requestAnimationFrame(() => this.wrap.classList.add("open"));
      this.start(false, false);
    },

    close() {
      this.wrap?.classList.remove("open");
      this.disconnect();
      if (this.view === "settings") this.setView("summary", false);
    },

    disconnect() {
      clearInterval(this.pingTimer);
      if (this.port) {
        try {
          this.port.disconnect();
        } catch {}
      }
      this.port = null;
      if (this.loadingId) setButtonsState(this.loadingId, "");
      this.loadingId = null;
    },

    // "summary" <-> "settings" inside the same panel
    setView(view, rerender = true) {
      this.view = view;
      this.wrap.classList.toggle("view-settings", view === "settings");
      this.root.querySelector('[data-act="settings"]').classList.toggle("on", view === "settings");
      const frame = this.root.querySelector(".settings");
      if (view === "settings") {
        frame.src = chrome.runtime.getURL(`popup.html?embed=1&theme=${this.dark() ? "dark" : "light"}`);
      } else {
        frame.removeAttribute("src");
        if (!rerender) return;
        // coming back after an error (often a missing key): try again with the new settings
        if (this.last.error && this.current) this.start(false, false);
        else this.render(this.last);
      }
    },

    // mode "brief" (the default short summary) or "detailed" (the whole content, on request)
    async start(force, refresh, mode = "brief") {
      this.disconnect();
      const cur = this.current;
      cur.showDetail = mode === "detailed";
      const settings = await getSettings();
      if (!refresh) {
        // a cached result needs no YouTube request at all
        const key = CACHE_PREFIX + cur.id;
        const cached = (await chrome.storage.local.get(key))[key];
        if (cur !== this.current) return;
        if (usableCache(cached, settings.language, force, mode)) {
          setButtonsState(cur.id, cached.summary ? "done" : "seen");
          this.render({ result: cached, fromCache: true });
          return;
        }
      }
      if (!cur.video) {
        this.render({ status: t("fetchingVideo") });
        try {
          cur.video = await ytdsYouTube.fetchVideo(cur.id, { prefer: settings.language });
        } catch (e) {
          if (cur === this.current) this.render({ error: e.message });
          return;
        }
        if (cur !== this.current) return; // the user clicked another video meanwhile
      }
      const { meta, transcript, track, tracksFound, subtitleError } = cur.video;

      // the video has subtitles but YouTube refused them just now: an error to retry, not "no subtitles"
      if (!transcript && tracksFound > 0) {
        cur.video = null;
        const detail = subtitleError ? `HTTP ${subtitleError}` : subtitleError === 0 ? t("failNetwork") : "—";
        this.render({ error: t("errSubtitlesBlocked", detail) });
        return;
      }
      // long video: ask first, it costs more tokens and time
      if (transcript && meta.seconds > LONG_SECONDS && !cur.longOk) {
        cur.pending = { force, refresh, mode };
        this.render({ confirmLong: true });
        return;
      }
      this.render({ status: transcript ? t("sendingToModel") : t("preparing") });

      this.loadingId = cur.id;
      setButtonsState(cur.id, "loading");
      const port = chrome.runtime.connect({ name: "summarize" });
      this.port = port;
      let finished = false;
      // keep the service worker alive during long model calls
      this.pingTimer = setInterval(() => {
        try {
          port.postMessage({ type: "ping" });
        } catch {}
      }, 20000);
      port.onMessage.addListener((m) => {
        if (port !== this.port) return;
        if (m.type === "status") this.render({ status: m.text });
        else if (m.type === "done") {
          finished = true;
          this.disconnect();
          setButtonsState(cur.id, m.result.summary ? "done" : "seen");
          this.render({ result: m.result, fromCache: m.fromCache });
        } else if (m.type === "error") {
          finished = true;
          this.disconnect();
          this.render({ error: m.message, errorAction: m.action });
        }
      });
      port.onDisconnect.addListener(() => {
        if (port === this.port && !finished) {
          this.disconnect();
          this.render({ error: t("errDisconnected") });
        }
      });
      port.postMessage({ type: "start", meta, transcript, track, force, refresh, mode });
    },

    action(act) {
      const cur = this.current;
      if (act === "close" || act === "cancel") this.close();
      else if (act === "settings") this.setView(this.view === "settings" ? "summary" : "settings");
      else if (act === "force") this.start(true, false);
      else if (act === "retry") {
        if (!cur.video?.transcript) cur.video = null; // ask YouTube again too
        this.start(false, true, cur.showDetail ? "detailed" : "brief");
      } else if (act === "detail") {
        if (this.lastResult?.detail) {
          cur.showDetail = true;
          this.render({ ...this.last, status: null });
        } else this.start(false, false, "detailed");
      } else if (act === "brief") {
        cur.showDetail = false;
        this.render(this.last);
      } else if (act === "confirmLong") {
        cur.longOk = true;
        this.start(cur.pending?.force || false, cur.pending?.refresh || false, cur.pending?.mode || "brief");
      } else if (act === "watch") location.href = `/watch?v=${cur.id}`;
      else if (act === "copy") {
        const r = this.lastResult;
        const v = cur.showDetail && r.detail ? r.detail : r;
        const text = [r.title, v.summary || r.caption, ...(v.points || []).map((p) => "• " + p), `https://www.youtube.com/watch?v=${r.id}`]
          .filter(Boolean)
          .join("\n");
        navigator.clipboard.writeText(text).then(() => {
          const b = this.root.querySelector('[data-act="copy"]');
          if (b) b.textContent = t("btnCopied");
        });
      }
    },

    render(args = {}) {
      this.last = args;
      if (this.view === "settings") return; // shown when the user comes back
      const { status, result, error, errorAction, fromCache, confirmLong } = args;
      const cur = this.current;
      const r = result;
      const m = cur.video?.meta || r;
      const title = m?.title || cur.titleHint || "…";
      const bits = [m?.channel, fmtDuration(m?.seconds), m?.category].filter(Boolean);
      // the summary's own language decides its direction (e.g. a Persian summary in an English UI)
      const textDir = r ? (isRtl(r.lang) ? "rtl" : "ltr") : "auto";
      let html = `
        <p class="title" dir="auto"><a href="/watch?v=${esc(cur.id)}">${esc(title)}</a></p>
        <div class="meta" dir="auto">${esc(bits.join(" · "))}</div>`;
      if (r?.kind) html += `<span class="badge ${r.kind}">${esc(r.kind === "fun" ? t("kindFun") : t("kindLearn"))}</span>`;
      if (r?.caption) html += `<p class="caption" dir="${textDir}">${esc(r.caption)}</p>`;

      if (error) {
        html += `<div class="error">${esc(error)}</div>`;
      } else if (confirmLong) {
        html += `<div class="note">${esc(t("confirmLong", fmtDuration(m?.seconds)))}</div>`;
      } else if (r) {
        // the detailed version when the user asked for it, otherwise the short one
        const v = cur.showDetail && r.detail ? r.detail : r;
        if (v.summary) {
          html += `<h4>${esc(t(v === r ? "summaryHeading" : "detailHeading"))}</h4><p class="summary" dir="${textDir}">${esc(v.summary)}</p>`;
          if (v.points?.length) {
            html += `<h4>${esc(t("pointsHeading"))}</h4><ul dir="${textDir}">${v.points.map((p) => `<li>${pointHtml(p)}</li>`).join("")}</ul>`;
          }
        } else {
          const why = {
            fun: "skipFun",
            live: "skipLive",
            private: "skipPrivate",
            notranscript: "skipNoTranscript",
            empty: "skipEmpty",
          }[r.skipped];
          if (why) html += `<div class="note">${esc(t(why))}</div>`;
        }
        const foot = [
          fromCache ? t("footCache") : "",
          r.track?.label ? t("footSource", r.track.label) : "",
          v.model || r.model,
          v.tokens ? t("footTokens", v.tokens.toLocaleString(uiLanguage())) : "",
        ].filter(Boolean);
        if (foot.length) html += `<div class="foot">${esc(foot.join(" · "))}</div>`;
        this.lastResult = r;
      } else {
        html += `<div class="status"><span class="spin"></span><span>${esc(status || t("working"))}</span></div>
          <div class="skel" style="width:92%"></div><div class="skel" style="width:80%"></div><div class="skel" style="width:60%"></div>`;
      }
      this.root.querySelector(".body").innerHTML = html;

      const button = (act, label, primary = false) =>
        `<button class="btn${primary ? " primary" : ""}" data-act="${act}">${esc(t(label))}</button>`;
      let actions = "";
      if (error) {
        actions += errorAction === "options" ? button("settings", "btnOpenSettings", true) : button("retry", "btnRetry", true);
      } else if (confirmLong) {
        actions += button("confirmLong", "btnSummarize", true) + button("cancel", "btnCancel");
      } else if (r) {
        if (!r.summary && r.skipped === "fun") actions += button("force", "btnForce", true);
        if (r.summary) actions += cur.showDetail && r.detail ? button("brief", "btnBrief") : button("detail", "btnDetailed", true);
        if (r.summary || r.caption) actions += button("copy", "btnCopy");
        if (r.summary || r.skipped === "empty") actions += button("retry", "btnResummarize");
        if (r.skipped === "notranscript") actions += button("retry", "btnRetry");
      }
      if (!location.search.includes(`v=${cur.id}`)) actions += button("watch", "btnWatch");
      this.root.querySelector(".actions").innerHTML = actions;
    },
  };

  // ---------- start ----------
  new MutationObserver(scheduleScan).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener("yt-navigate-finish", scheduleScan);
  scheduleScan();
})();
