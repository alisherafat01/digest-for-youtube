// Shared by the popup, the content scripts and the service worker (importScripts).
// Exposes globalThis.ytds.
(() => {
  "use strict";

  // Presets only fill the base URL (and, for Gemini, models that work on its free tier).
  const PRESETS = {
    gemini: {
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
      model: "gemini-3.5-flash-lite",
      fallbacks: "gemini-3.5-flash",
      keyUrl: "https://aistudio.google.com/apikey",
      keyHint: "AIza…",
    },
    anthropic: {
      name: "Anthropic (Claude)",
      baseUrl: "https://api.anthropic.com/v1", // Anthropic's OpenAI-compatible endpoint
      model: "claude-haiku-5-5",
      keyUrl: "https://console.anthropic.com/settings/keys",
      keyHint: "sk-ant-…",
    },
    openai: { name: "OpenAI", baseUrl: "https://api.openai.com/v1", keyUrl: "https://platform.openai.com/api-keys", keyHint: "sk-…" },
    openrouter: { name: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", keyUrl: "https://openrouter.ai/keys", keyHint: "sk-or-…" },
    deepseek: { name: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", keyUrl: "https://platform.deepseek.com/api_keys", keyHint: "sk-…" },
    groq: { name: "Groq", baseUrl: "https://api.groq.com/openai/v1", keyUrl: "https://console.groq.com/keys", keyHint: "gsk_…" },
    custom: { baseUrl: "", keyHint: "" },
  };

  // Summary languages offered in the popup (ISO 639-1).
  const LANGUAGES = ["en", "fa", "ar", "tr", "ur", "hi", "bn", "es", "pt", "fr", "de", "it", "nl", "ru", "uk", "pl", "id", "vi", "ja", "ko", "zh"];

  const DEFAULTS = {
    baseUrl: PRESETS.gemini.baseUrl,
    apiKey: "",
    model: PRESETS.gemini.model,
    fallbacks: PRESETS.gemini.fallbacks,
    language: "", // empty = the browser's language
  };

  const LONG_SECONDS = 3600; // longer videos ask for confirmation before summarizing
  const RTL_LANGUAGES = ["fa", "ar", "ur", "he", "ps", "ckb", "sd", "yi"];
  const isRtl = (code) => RTL_LANGUAGES.includes(String(code || "").split("-")[0].toLowerCase());

  const uiLanguage = () => globalThis.chrome?.i18n?.getUILanguage?.() || "en";

  function defaultLanguage() {
    const base = uiLanguage().split("-")[0].toLowerCase();
    return LANGUAGES.includes(base) ? base : "en";
  }

  // Older versions stored a free-text language name such as "فارسی".
  function normalizeLanguage(value) {
    if (LANGUAGES.includes(value)) return value;
    if (/فارسی|persian|farsi/i.test(String(value || ""))) return "fa";
    return defaultLanguage();
  }

  async function getSettings() {
    const s = { ...DEFAULTS, ...(await chrome.storage.local.get(Object.keys(DEFAULTS))) };
    s.language = normalizeLanguage(s.language);
    return s;
  }

  // chrome.i18n with an English fallback (the key itself) where i18n is missing, e.g. in Node tests.
  function t(key, subs) {
    const list = subs === undefined ? undefined : [].concat(subs).map(String);
    return globalThis.chrome?.i18n?.getMessage?.(key, list) || key;
  }

  function languageName(code, inLanguage = "en") {
    try {
      return new Intl.DisplayNames([inLanguage], { type: "language" }).of(code) || code;
    } catch {
      return code;
    }
  }

  // Cache entries carry v (format version) and lang (summary language). Reused only when in the
  // current language; skipped "long" (old versions) and "notranscript" from before v2 (a
  // download failure could be stored as "no subtitles") are redone.
  const CACHE_VERSION = 2;
  function usableCache(cached, language, force, mode = "brief") {
    if (!cached) return false;
    if (mode === "detailed" && !cached.detail) return false;
    if (cached.skipped === "long") return false;
    if (cached.skipped === "notranscript" && !(cached.v >= CACHE_VERSION)) return false;
    if (cached.lang && cached.lang !== language) return false;
    return Boolean(cached.summary || !force);
  }

  const trimSlash = (s) => String(s || "").trim().replace(/\/+$/, "");

  function originPattern(baseUrl) {
    try {
      const u = new URL(baseUrl);
      return u.protocol === "https:" ? `${u.origin}/*` : null;
    } catch {
      return null;
    }
  }

  globalThis.ytds = {
    PRESETS,
    LANGUAGES,
    DEFAULTS,
    CACHE_PREFIX: "sum:",
    LONG_SECONDS,
    isRtl,
    CACHE_VERSION,
    usableCache,
    uiLanguage,
    defaultLanguage,
    normalizeLanguage,
    getSettings,
    t,
    languageName,
    trimSlash,
    originPattern,
  };
})();
