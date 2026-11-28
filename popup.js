// Settings page: the toolbar popup, the options page, and the settings view inside the summary
// panel (?embed=1&theme=light|dark). Every change is saved right away.
const { PRESETS, LANGUAGES, t, languageName, uiLanguage, trimSlash, originPattern, getSettings } = ytds;
const $ = (id) => document.getElementById(id);
const BUILT_IN_ORIGINS = ["https://generativelanguage.googleapis.com/*"]; // host_permissions in the manifest
const FIELDS = ["baseUrl", "apiKey", "model", "fallbacks", "language"];
let keysByBase = {}; // the key of each service, kept when switching presets
let modelsByBase = {}; // model lists loaded from each service

// ---------- page setup ----------
const params = new URLSearchParams(location.search);
if (params.has("embed")) document.documentElement.dataset.embed = "";
if (["light", "dark"].includes(params.get("theme"))) document.documentElement.dataset.theme = params.get("theme");
document.documentElement.lang = uiLanguage();
document.documentElement.dir = t("@@bidi_dir") === "rtl" ? "rtl" : "ltr";
document.title = t("actionTitle");
for (const el of document.querySelectorAll("[data-i18n]")) el.textContent = t(el.dataset.i18n);
for (const el of document.querySelectorAll("[data-i18n-title]")) el.title = el.ariaLabel = t(el.dataset.i18nTitle);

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
  let granted = BUILT_IN_ORIGINS.includes(origin);
  if (!granted) {
    try {
      granted = await chrome.permissions.request({ origins: [origin] });
    } catch {
      granted = false;
    }
  }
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

// ---------- model combobox ----------
// Clicking anywhere on the field opens the full list (also when a model is already chosen);
// typing filters it; arrows + Enter pick; Escape or clicking elsewhere closes it.
const combo = {
  input: $("model"),
  list: $("modelList"),
  filter: "",
  active: -1,

  models() {
    return modelsByBase[trimSlash($("baseUrl").value)] || [];
  },
  isOpen() {
    return !this.list.classList.contains("hidden");
  },
  visible() {
    const f = this.filter.toLowerCase();
    return this.models().filter((m) => !f || m.toLowerCase().includes(f));
  },
  render() {
    const items = this.visible();
    this.list.textContent = "";
    if (!items.length) {
      const li = document.createElement("li");
      li.className = "empty";
      li.textContent = this.models().length ? "—" : t("modelsLoading");
      this.list.append(li);
    }
    items.forEach((m, i) => {
      const li = document.createElement("li");
      li.role = "option";
      li.id = `model-opt-${i}`;
      li.textContent = m;
      li.dataset.value = m;
      li.setAttribute("aria-selected", String(m === this.input.value.trim()));
      if (i === this.active) li.classList.add("active");
      this.list.append(li);
    });
    this.input.setAttribute("aria-activedescendant", this.active >= 0 ? `model-opt-${this.active}` : "");
    this.list.querySelector(".active, [aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  },
  open() {
    this.filter = "";
    this.active = this.visible().indexOf(this.input.value.trim());
    this.list.classList.remove("hidden");
    this.input.setAttribute("aria-expanded", "true");
    this.render();
  },
  close() {
    this.list.classList.add("hidden");
    this.input.setAttribute("aria-expanded", "false");
    this.active = -1;
  },
  pick(value) {
    this.input.value = value;
    this.close();
    scheduleSave();
  },
  // load the service's list when there is none yet (needs a click, for the permission prompt)
  async ensure() {
    if (this.models().length) return true;
    const s = readForm();
    if (!originPattern(s.baseUrl)) return say(t("needHttps"), "err"), false;
    if (!s.apiKey) return say(t("statusNeedsKey"), "err"), false;
    if (!(await requestAccess(s))) return false;
    $("modelsMsg").textContent = t("modelsLoading");
    const r = await chrome.runtime.sendMessage({ type: "listModels", settings: s });
    if (!r?.ok) {
      $("modelsMsg").textContent = t("modelsFailed", r?.message || "—");
      return false;
    }
    modelsByBase[s.baseUrl] = r.models;
    chrome.storage.local.set({ modelsByBase });
    $("modelsMsg").textContent = t("modelsLoaded", r.models.length.toLocaleString(uiLanguage()));
    return true;
  },
  async toggleFromClick() {
    if (this.isOpen()) return this.close();
    if (this.models().length || (await this.ensure())) this.open();
  },
};

combo.input.addEventListener("mousedown", () => {
  // without a key there is nothing to load yet: let the user type a name instead
  if (!combo.isOpen() && (combo.models().length || $("apiKey").value.trim())) combo.toggleFromClick();
});
$("modelToggle").addEventListener("mousedown", (e) => {
  e.preventDefault(); // keep focus in the input
  combo.input.focus();
  combo.toggleFromClick();
});
combo.input.addEventListener("input", () => {
  combo.filter = combo.input.value.trim();
  combo.active = -1;
  if (combo.models().length) {
    combo.list.classList.remove("hidden");
    combo.input.setAttribute("aria-expanded", "true");
    combo.render();
  }
});
combo.input.addEventListener("keydown", (e) => {
  const items = combo.visible();
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (!combo.isOpen()) return combo.toggleFromClick();
    const step = e.key === "ArrowDown" ? 1 : -1;
    combo.active = Math.max(0, Math.min(items.length - 1, combo.active + step));
    combo.render();
  } else if (e.key === "Enter" && combo.isOpen() && items[combo.active]) {
    e.preventDefault();
    combo.pick(items[combo.active]);
  } else if (e.key === "Escape" && combo.isOpen()) {
    e.preventDefault();
    combo.close();
  }
});
combo.list.addEventListener("mousedown", (e) => {
  e.preventDefault(); // don't blur the input
  const li = e.target.closest("li[data-value]");
  if (li) combo.pick(li.dataset.value);
});
document.addEventListener("mousedown", (e) => {
  if (combo.isOpen() && !e.target.closest(".combo-box, .combo-list")) combo.close();
});
combo.input.addEventListener("blur", () => setTimeout(() => combo.close(), 150));

// ---------- other events ----------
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
  combo.close();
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
  ({ keysByBase = {}, modelsByBase = {} } = await chrome.storage.local.get(["keysByBase", "modelsByBase"]));
  for (const id of FIELDS) $(id).value = s[id] ?? "";
  $("preset").value = presetFor(s.baseUrl);
  showPreset();
  refreshState(s);
})();
