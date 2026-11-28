// Service worker: talks to the language model. The content script sends the video's metadata and
// subtitles over a port; this file sorts the video into fun / learn, summarizes learn videos from
// the subtitles and caches results. Any OpenAI-compatible /chat/completions endpoint works,
// including Gemini's own (generativelanguage.googleapis.com/v1beta/openai). No video is ever
// sent to the model, so cheap text models are enough.
importScripts("shared.js");

const { t, getSettings, languageName, trimSlash, originPattern, usableCache, CACHE_PREFIX, CACHE_VERSION } = ytds;
const TRANSCRIPT_CHARS = 150000; // about 2.5 hours of speech
const RETRYABLE = [408, 429, 500, 502, 503, 504];

class UserError extends Error {
  constructor(message, action) {
    super(message);
    this.action = action; // "options" -> the panel offers a button that opens the settings
  }
}

async function request(url, { method = "POST", headers = {}, payload } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 180_000);
  try {
    const r = await fetch(url, {
      method,
      headers: payload ? { "content-type": "application/json", ...headers } : headers,
      body: payload ? JSON.stringify(payload) : undefined,
      signal: ctrl.signal,
    });
    return { status: r.status, ok: r.ok, text: await r.text() };
  } catch (e) {
    return { status: 0, ok: false, text: e.name === "AbortError" ? "timeout" : "network" };
  } finally {
    clearTimeout(timer);
  }
}

function apiMessage(text) {
  try {
    const j = JSON.parse(text);
    const e = Array.isArray(j) ? j[0]?.error : j.error;
    return String(e?.message || e || text).slice(0, 200);
  } catch {
    return String(text).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
  }
}

// Lenient JSON: many models wrap JSON in ``` fences or add a sentence around it.
function parseJsonLoose(text) {
  try {
    return JSON.parse(text);
  } catch {}
  const m = String(text).match(/\{[\s\S]*\}/);
  if (m) return JSON.parse(m[0]);
  throw new Error("not json");
}

function authHeaders(s) {
  const headers = { Authorization: `Bearer ${s.apiKey}` };
  if (/^https:\/\/api\.anthropic\.com\//.test(trimSlash(s.baseUrl) + "/")) {
    // Anthropic: x-api-key for /models, and it rejects requests that carry an Origin
    // (extension pages do) unless browser access is acknowledged.
    headers["x-api-key"] = s.apiKey;
    headers["anthropic-version"] = "2023-06-01";
    headers["anthropic-dangerous-direct-browser-access"] = "true";
  }
  return headers;
}

async function checkConfig(s) {
  const origin = originPattern(trimSlash(s.baseUrl));
  if (!origin || !s.apiKey) throw new UserError(t("errNotConfigured"), "options");
  if (!String(s.model || "").trim()) throw new UserError(t("errNoModel"), "options");
  // a server outside the manifest needs the optional host permission granted in the popup
  if (chrome.permissions?.contains && !(await chrome.permissions.contains({ origins: [origin] }))) {
    throw new UserError(t("errNoAccess", new URL(s.baseUrl).host), "options");
  }
}

// One chat request that must answer with JSON. Tries the main model, then the fallbacks;
// a model that returns 429 (out of quota) is skipped for an hour.
async function chatJson(s, prompt, onStatus) {
  await checkConfig(s);
  const base = trimSlash(s.baseUrl);
  const candidates = [
    ...new Set([s.model, ...String(s.fallbacks || "").split(",")].map((m) => m.trim()).filter(Boolean)),
  ];
  const { rateLimited = {} } = await chrome.storage.session.get("rateLimited");
  let models = candidates.filter((m) => !(rateLimited[m] > Date.now()));
  if (!models.length) models = candidates.slice(-1);

  const failures = [];
  for (const [i, model] of models.entries()) {
    let r;
    let parsed = null;
    // a reply that isn't valid JSON is usually a one-off: ask the same model once more
    for (let attempt = 0; attempt < 2 && !parsed; attempt++) {
      r = await request(`${base}/chat/completions`, {
        headers: authHeaders(s),
        payload: { model, messages: [{ role: "user", content: prompt }] },
      });
      if (!r.ok) break;
      try {
        const j = JSON.parse(r.text);
        const content = j.choices?.[0]?.message?.content;
        const text = Array.isArray(content) ? content.map((p) => p.text || "").join("") : String(content || "");
        parsed = { data: parseJsonLoose(text), model, tokens: j.usage?.prompt_tokens };
      } catch {}
    }
    if (parsed) return parsed;
    if (r.ok) {
      failures.push(`${model}: ${t("failNotJson")}`);
    } else if (r.status === 401 || (/api[ _-]?key/i.test(r.text) && [400, 403].includes(r.status))) {
      throw new UserError(t("errBadKey", r.status), "options");
    } else if (r.status === 402) {
      throw new UserError(t("errNoCredit"), "options");
    } else if (r.status === 403 && (/<html/i.test(r.text) || /location is not supported/i.test(r.text))) {
      // e.g. Google's plain HTML 403 for requests from a blocked region
      throw new Error(t("errBlocked"));
    } else if (r.status === 404) {
      failures.push(`${model}: ${t("failNotFound")}`);
    } else {
      if (r.status === 429) {
        rateLimited[model] = Date.now() + 3600_000;
        await chrome.storage.session.set({ rateLimited });
      }
      failures.push(`${model}: ${r.status || t(r.text === "timeout" ? "failTimeout" : "failNetwork")}`);
      if (r.status && !RETRYABLE.includes(r.status)) {
        throw new Error(t("errService", [r.status, apiMessage(r.text)]));
      }
    }
    if (i < models.length - 1) onStatus?.(t("statusFallback", [model, models[i + 1]]));
  }
  throw new Error(t("errAllFailed", failures.join(", ")));
}

async function listModels(s) {
  const base = trimSlash(s.baseUrl);
  if (!base) throw new Error(t("errNoBase"));
  const r = await request(`${base}/models`, { method: "GET", headers: s.apiKey ? authHeaders(s) : {} });
  if (r.status === 401 || r.status === 403) throw new Error(t("errModelsKey"));
  if (!r.ok) throw new Error(t("errModelsList", r.status || r.text));
  const j = JSON.parse(r.text);
  const items = Array.isArray(j) ? j : j.data || j.models || [];
  return [...new Set(items.map((m) => String(m.id || m.name || m).replace(/^models\//, "")))].sort();
}

// ---------- prompts ----------
const KIND_RULE =
  'kind: "fun" if it is entertainment whose value is in watching it (series, film, comedy, game show, TV show, ' +
  'music, vlog, gaming, sports, challenge, reaction); "learn" if it is educational, scientific, technical, ' +
  "analytical, news or informational, so its ideas can be summarized.";

const jsonOnly = (shape) => `Return only one JSON object of this shape, with no other text:\n${shape}`;

function metaBlock(meta) {
  const desc = (meta.description || "").replace(/https?:\/\/\S+/g, "").trim().slice(0, 600);
  return (
    `Title: ${meta.title}\nChannel: ${meta.channel}\n` +
    (meta.category ? `YouTube category: ${meta.category}\n` : "") +
    `Length: ${Math.round((meta.seconds || 0) / 60)} min\nDescription: ${desc || "-"}`
  );
}

function captionPrompt(meta, lang) {
  return (
    "For the YouTube video below, using only its title, channel and description, give two things:\n" +
    `${KIND_RULE}\n` +
    `caption: one short sentence in ${lang} saying what the video is about. Don't guess details that aren't in the text.\n\n` +
    `${metaBlock(meta)}\n\n` +
    jsonOnly('{"kind": "fun" | "learn", "caption": "..."}')
  );
}

const OPENING_RULE = (lang) =>
  "Its first words must be the subject itself, never a reference to the video, talk or speaker: no " +
  `"This video…", "In this video…", "This talk…", "The speaker…", and no equivalent in ${lang} (in Persian, for ` +
  "example, never start with «این ویدیو», «در این ویدیو» or «این سخنرانی»).";

// The models tend to slip into the subtitles' language (or the English of the examples), so the
// rule is stated up front and repeated at the end.
const LANGUAGE_RULE = (lang) =>
  `LANGUAGE: write caption, summary and every point entirely in ${lang}, including labels, whatever the ` +
  `language of the subtitles. Examples below are in English only to show the format; write them in ${lang}. ` +
  "Names of people, products and technical terms may stay as they are.";

function promptHead(meta, lang, transcript, force) {
  return (
    `${LANGUAGE_RULE(lang)}\n\n` +
    "Read the subtitles of this YouTube video.\n\n" +
    `${metaBlock(meta)}\n\n` +
    `Subtitles (may be auto-generated, unpunctuated and full of errors):\n"""\n${transcript}\n"""\n\n` +
    `${KIND_RULE}\n` +
    "caption: one short sentence saying what the video is about.\n" +
    (force ? "Write summary and points even if it is entertainment.\n" : 'If kind is "fun", set summary to "" and points to [].\n')
  );
}

const promptTail = (lang) =>
  `\nReminder: every text field in ${lang}.\n\n` +
  jsonOnly('{"kind": "fun" | "learn", "caption": "...", "summary": "...", "points": ["..."]}');

// Short (default): the gist and the main takeaways.
function briefPrompt(meta, lang, transcript, force) {
  return (
    promptHead(meta, lang, transcript, force) +
    "summary: two or three sentences that carry the whole idea: the topic, the main argument or finding, and the " +
    `conclusion, so a reader gets it without watching. ${OPENING_RULE(lang)}\n` +
    "points: 3 to 7 key takeaways, one short sentence each. Keep concrete numbers, names, recommendations and " +
    "results. If the video is a list (e.g. 10 tips), give the most important items and say how many there are. " +
    "Only what the subtitles actually say.\n" +
    promptTail(lang)
  );
}

// Detailed (on request): the whole content, so the reader can rely on it instead of watching.
function detailedPrompt(meta, lang, transcript, force) {
  return (
    promptHead(meta, lang, transcript, force) +
    `summary: three to five sentences with the topic, the main argument or finding, and the conclusion. ${OPENING_RULE(lang)}\n` +
    "points: the full content of the video, in order, detailed enough that the reader can rely on it instead of watching:\n" +
    "- Include every distinct idea, step, tip, example, experience, argument, number, name, tool, recommendation and conclusion.\n" +
    "- If the speaker goes through a set of items (e.g. 10 experiences, 5 mistakes, 3 steps), include every one of " +
    "them as its own point, in the same order, with its essential explanation, labeled with its number. Never merge, " +
    "skip or group them.\n" +
    `- Each point is one to three sentences, optionally starting with a short label (in ${lang}) and a colon, ` +
    'like "Mistake 3, stale beans: …".\n' +
    "- Use as many points as the content needs (often 5 to 25). Leave out only greetings, ads or sponsor segments, " +
    "repetition and requests to subscribe.\n" +
    "- Only what the subtitles actually say; add nothing from outside knowledge.\n" +
    promptTail(lang)
  );
}

// Which writing system a text is mostly in, to catch points written in another language.
function script(text) {
  const counts = {
    arabic: (text.match(/[؀-ۿ]/g) || []).length,
    latin: (text.match(/[A-Za-zÀ-ɏ]/g) || []).length,
    cyrillic: (text.match(/[Ѐ-ӿ]/g) || []).length,
    cjk: (text.match(/[぀-ヿ一-鿿가-힯]/g) || []).length,
    indic: (text.match(/[ऀ-෿]/g) || []).length,
  };
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
}

async function summarize(s, meta, lang, transcript, force, mode, status) {
  const build = mode === "detailed" ? detailedPrompt : briefPrompt;
  let prompt = build(meta, lang, transcript, force);
  let out = await chatJson(s, prompt, status);
  const points = Array.isArray(out.data.points) ? out.data.points.join(" ") : "";
  if (out.data.summary && points && script(points) !== script(String(out.data.summary))) {
    // the points came back in another language: ask once more, louder
    prompt += `\n\nIMPORTANT: your previous answer wrote the points in the wrong language. Write ALL points in ${lang}.`;
    out = await chatJson(s, prompt, status);
  }
  const data = out.data;
  const summary = String(data.summary || "").trim();
  return {
    kind: data.kind === "fun" ? "fun" : "learn",
    caption: String(data.caption || "").trim(),
    summary,
    points: summary ? (Array.isArray(data.points) ? data.points : []).map((p) => String(p).trim()).filter(Boolean) : [],
    model: out.model,
    tokens: out.tokens,
  };
}

// Very long subtitles: keep the start and the end (where conclusions usually are).
function clip(text, max = TRANSCRIPT_CHARS) {
  if (text.length <= max) return text;
  const head = Math.floor(max * 0.75);
  return text.slice(0, head) + "\n[…]\n" + text.slice(text.length - (max - head));
}

function excerpt(text, max = 220) {
  const out = (text || "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.includes("http") && !l.startsWith("#"))
    .join(" ");
  return out.length > max ? out.slice(0, max).replace(/\s+\S*$/, "") + "…" : out;
}

// ---------- the job ----------
// mode "brief" (default) fills summary/points; mode "detailed" adds result.detail to the cached result.
async function run({ meta, transcript, track, force, refresh, mode = "brief" }, send) {
  const key = CACHE_PREFIX + meta.id;
  const s = await getSettings();
  await checkConfig(s);
  const status = (text) => send({ type: "status", text });
  const stored = (await chrome.storage.local.get(key))[key];
  const cached = refresh ? null : stored;
  if (usableCache(cached, s.language, force, mode)) {
    send({ type: "done", result: cached, fromCache: true });
    return;
  }

  const lang = languageName(s.language, "en");

  if (mode === "detailed" && transcript) {
    status(t("statusDetailed"));
    const d = await summarize(s, meta, lang, clip(transcript), true, "detailed", status);
    const base = usableCache(stored, s.language, false) && stored.summary ? stored : null;
    const result = base
      ? { ...base }
      : { id: meta.id, title: meta.title, channel: meta.channel, seconds: meta.seconds, lang: s.language,
          v: CACHE_VERSION, kind: d.kind, caption: d.caption, summary: d.summary, points: d.points.slice(0, 7),
          model: d.model, track };
    delete result.skipped;
    result.detail = { summary: d.summary, points: d.points, model: d.model, tokens: d.tokens };
    result.at = Date.now();
    await chrome.storage.local.set({ [key]: result });
    send({ type: "done", result });
    return;
  }

  const result = { id: meta.id, title: meta.title, channel: meta.channel, seconds: meta.seconds, lang: s.language, v: CACHE_VERSION, at: Date.now() };
  let skipped = null;
  if (meta.live) skipped = "live";
  else if (!transcript) skipped = meta.playable && meta.playable !== "OK" ? "private" : "notranscript";

  if (skipped) {
    // no summary: one short request for kind + caption from the title and description
    result.skipped = skipped;
    if (cached?.caption && cached.lang === s.language) {
      Object.assign(result, { kind: cached.kind, caption: cached.caption });
    } else {
      status(t("statusCaption"));
      try {
        const { data, model } = await chatJson(s, captionPrompt(meta, lang), status);
        result.kind = data.kind === "fun" ? "fun" : "learn";
        result.caption = String(data.caption || "").trim();
        result.model = model;
      } catch (e) {
        if (e instanceof UserError) throw e;
        result.caption = excerpt(meta.description);
      }
    }
  } else {
    status(t("statusSummarizing", track?.label || ""));
    const b = await summarize(s, meta, lang, clip(transcript), force, "brief", status);
    Object.assign(result, b, { track });
    if (!result.summary) result.skipped = result.kind === "fun" && !force ? "fun" : "empty";
  }

  await chrome.storage.local.set({ [key]: result });
  send({ type: "done", result });
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "summarize") return;
  let open = true;
  port.onDisconnect.addListener(() => (open = false));
  const send = (m) => open && port.postMessage(m);
  port.onMessage.addListener(async (msg) => {
    if (msg.type !== "start") return; // "ping" messages only keep the worker alive
    try {
      await run(msg, send);
    } catch (e) {
      send({ type: "error", message: e.message || String(e), action: e.action || null });
    }
  });
});

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg.type === "openOptions") {
    // the toolbar popup when the browser allows it, otherwise the options dialog
    Promise.resolve()
      .then(() => chrome.action.openPopup())
      .catch(() => chrome.runtime.openOptionsPage());
  } else if (msg.type === "testProvider") {
    // tests the settings currently in the popup
    chatJson({ ...ytds.DEFAULTS, ...msg.settings }, jsonOnly('{"ok": true}'))
      .then(({ model }) => reply({ ok: true, model }))
      .catch((e) => reply({ ok: false, message: e.message }));
    return true; // async reply
  } else if (msg.type === "listModels") {
    listModels(msg.settings)
      .then((models) => reply({ ok: true, models }))
      .catch((e) => reply({ ok: false, message: e.message }));
    return true;
  } else if (msg.type === "clearCache") {
    chrome.storage.local.get(null).then((all) => {
      const keys = Object.keys(all).filter((k) => k.startsWith(CACHE_PREFIX));
      chrome.storage.local.remove(keys).then(() => reply({ removed: keys.length }));
    });
    return true;
  }
});
