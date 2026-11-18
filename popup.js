// Settings popup (toolbar button; also the options page). Every change is saved right away.
const { PRESETS, LANGUAGES, DEFAULTS, t, languageName, uiLanguage, trimSlash, originPattern, getSettings } = ytds;
const $ = (id) => document.getElementById(id);
const BUILT_IN_ORIGINS = ["https://generativelanguage.googleapis.com/*"]; // host_permissions in the manifest
const FIELDS = ["baseUrl", "apiKey", "model", "fallbacks", "maxMinutes", "language"];
let keysByBase = {}; // remembers the key of each service when switching presets

// ---------- static text ----------
document.documentElement.lang = uiLanguage();
document.documentElement.dir = t("@@bidi_dir") === "rtl" ? "rtl" : "ltr";
document.title = t("actionTitle");
for (const el of document.querySelectorAll("[data-i18n]")) el.textContent = t(el.dataset.i18n);
for (const el of document.querySelectorAll("[data-i18n-title]")) el.title = t(el.dataset.i18nTitle);

for (const [key, p] of Object.entries(PRESETS)) {
  const label = key === "gemini" ? t("presetGemini") : key === "custom" ? t("presetCustom") : p.name;
  $("preset").append(new Option(label, key));
}
for (const code of LANGUAGES) {
  const local = languageName(code, uiLanguage());
  const native = languageName(code, code);
  $("language").append(new Option(native && native !== local ? `${local} — ${native}` : local, code));
}

// ---------- helpers ----------
function say(text, kind = "") {
  $("msg").textContent = text;
  $("msg").className = kind;
}

function presetFor(baseUrl) {
  const b = trimSlash(baseUrl);
  return Object.keys(PRESETS).find((k) => k !== "custom" && PRESETS[k].baseUrl === b) || "custom";
}

function readForm() {
  return {
    baseUrl: trimSlash($("baseUrl").value),
    apiKey: $("apiKey").value.trim(),
    model: $("model").value.trim(),
    fallbacks: $("fallbacks").value.split(",").map((m) => m.trim()).filter(Boolean).join(","),
    maxMinutes: Math.max(1, Number($("maxMinutes").value) || DEFAULTS.maxMinutes),
    language: $("language").value,
  };
}

function showPreset() {
  const key = $("preset").value;
  const p = PRESETS[key];
  $("baseRow").classList.toggle("hidden", key !== "custom");
  $("apiKey").placeholder = p.keyHint || "";
  const help = $("keyHelp");
  help.textContent = "";
  if (p.keyUrl) {
    const u = new URL(p.keyUrl);
    const a = document.createElement("a");
    a.href = p.keyUrl;
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = u.host + u.pathname;
    help.append(t("getKey"), " ", a);
  }
}

async function hasAccess(origin) {
  if (!origin) return false;
  return BUILT_IN_ORIGINS.includes(origin) || chrome.permissions.contains({ origins: [origin] });
}

// Must run inside a click handler. The settings are written first: on some systems the
// permission prompt closes the popup.
async function requestAccess(s) {
  const origin = originPattern(s.baseUrl);
  const saving = chrome.storage.local.set({ ...s, keysByBase });
  if (!origin) {
    await saving;
    say(t("needHttps"), "err");
    return false;
  }
  const granted = BUILT_IN_ORIGINS.includes(origin) || (await chrome.permissions.request({ origins: [origin] }));
  await saving;
  if (!granted) say(t("accessDenied"), "err");
  refreshState();
  return granted;
}

async function refreshState(s = readForm()) {
  const origin = originPattern(s.baseUrl);
  const access = await hasAccess(origin);
  let text = t("statusReady");
  let kind = "ok";
  if (!origin) [text, kind] = [s.baseUrl ? t("needHttps") : t("statusNeedsKey"), "warn"];
  else if (!s.apiKey || !s.model) [text, kind] = [t("statusNeedsKey"), "warn"];
  else if (!access) [text, kind] = [t("accessNeeded", new URL(s.baseUrl).host), "warn"];
  $("stateText").textContent = text;
  $("state").className = `state ${kind}`;
  $("allow").classList.toggle("hidden", !origin || access || !s.apiKey || !s.model);
}

let saveTimer = 0;
let savedTimer = 0;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    const s = readForm();
    keysByBase[s.baseUrl] = s.apiKey;
    await chrome.storage.local.set({ ...s, keysByBase });
    $("saved").classList.add("on");
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => $("saved").classList.remove("on"), 1200);
    refreshState(s);
  }, 350);
}

// ---------- events ----------
for (const id of FIELDS) {
  $(id).addEventListener(id === "language" ? "change" : "input", scheduleSave);
}

$("preset").addEventListener("change", () => {
  const before = readForm();
  keysByBase[before.baseUrl] = before.apiKey;
  const key = $("preset").value;
  const p = PRESETS[key];
  if (key !== "custom") $("baseUrl").value = p.baseUrl;
  else if (presetFor(before.baseUrl) !== "custom") $("baseUrl").value = "";
  $("apiKey").value = keysByBase[trimSlash($("baseUrl").value)] || "";
  $("model").value = p.model || "";
  $("fallbacks").value = p.fallbacks || "";
  $("models").textContent = "";
  $("modelsMsg").textContent = "";
  say("");
  showPreset();
  scheduleSave();
  (key === "custom" ? $("baseUrl") : $("apiKey")).focus();
});

$("toggleKey").addEventListener("click", () => {
  const input = $("apiKey");
  const reveal = input.type === "password";
  input.type = reveal ? "text" : "password";
  $("toggleKey").textContent = reveal ? t("hide") : t("show");
});

$("allow").addEventListener("click", () => requestAccess(readForm()));

$("loadModels").addEventListener("click", async () => {
  const s = readForm();
  if (!originPattern(s.baseUrl)) return say(t("needHttps"), "err");
  if (!(await requestAccess(s))) return;
  $("modelsMsg").textContent = t("modelsLoading");
  const r = await chrome.runtime.sendMessage({ type: "listModels", settings: s });
  if (!r?.ok) {
    $("modelsMsg").textContent = t("modelsFailed", r?.message || "—");
    return;
  }
  const list = $("models");
  list.textContent = "";
  for (const id of r.models) list.append(new Option(id, id));
  $("modelsMsg").textContent = t("modelsLoaded", r.models.length.toLocaleString(uiLanguage()));
  $("model").focus();
});

$("test").addEventListener("click", async () => {
  const s = readForm();
  if (!(await requestAccess(s))) return;
  if (!s.apiKey || !s.model) return say(t("statusNeedsKey"), "err");
  say(t("testing"));
  const r = await chrome.runtime.sendMessage({ type: "testProvider", settings: s });
  if (r?.ok) say(t("testOk", r.model), "ok");
  else say(t("testFail", r?.message || "—"), "err");
});

$("clear").addEventListener("click", async () => {
  const r = await chrome.runtime.sendMessage({ type: "clearCache" });
  say(t("cleared", (r?.removed ?? 0).toLocaleString(uiLanguage())), "ok");
});

// ---------- load ----------
(async () => {
  const s = await getSettings();
  ({ keysByBase = {} } = await chrome.storage.local.get("keysByBase"));
  for (const id of FIELDS) $(id).value = s[id] ?? "";
  $("preset").value = presetFor(s.baseUrl);
  showPreset();
  refreshState(s);
})();
