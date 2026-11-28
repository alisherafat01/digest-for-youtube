<p align="center"><img src="icons/icon-128.png" width="96" alt=""></p>

<h1 align="center">Digest for YouTube</h1>

<p align="center">A <b>Summary</b> button on every YouTube thumbnail. One click gives you the idea of a video in 2–3 sentences and its key points, and one more click gives you everything it covers, point by point, made from the video's subtitles by the AI model you choose.</p>

<p align="center"><a href="README.fa.md">فارسی</a></p>

---

## Features

- **Summary chip on every thumbnail**: home, search, subscriptions, the watch-page sidebar and playlists, plus a **Summary** button under the title of the video you're watching. You don't have to open the video.
- **Short or detailed**: a short summary by default (2–3 sentences and the key takeaways). Click **Detailed summary** for the whole content point by point: if the speaker goes through 10 tips or experiences, you get all 10. Both versions are saved.
- **Learning vs. entertainment**: educational, technical and news videos get a summary and key points. Series, comedy, music and vlogs get a one-line intro, because they're meant to be watched; a **Summarize anyway** button is always there.
- **Works with any AI model**: Google Gemini (free tier), Anthropic Claude, OpenAI, OpenRouter, DeepSeek, Groq or any OpenAI-compatible API. Only subtitle text is sent, so cheap, fast models are enough: a 5-minute video costs about 1,500 input tokens.
- **Uses the video's spoken language**: picks manual subtitles first, then auto-generated ones in the original language (ignoring auto-dubbed tracks), and summarizes in the language you choose (21 languages).
- **Instant repeat views**: summaries are saved in your browser, and chips turn green (summarized) or orange (intro only).
- **One panel**: the summary and the settings open in the same side panel (⚙ switches between them). Click anywhere outside it, or press Esc, to close it.
- **Right-to-left aware**: Persian, Arabic and Urdu summaries are shown right-to-left, even in an English interface.
- **Light and dark** to match YouTube; English and Persian interface.
- **Private by design**: no servers, no analytics, and your API key stays in your browser. See [PRIVACY.md](PRIVACY.md).

## Install

### From GitHub (developer mode)

1. Download the code: **Code → Download ZIP** on this page and unzip it, or `git clone` the repository.
2. Open `chrome://extensions` in Chrome (or `edge://extensions` in Edge, `brave://extensions` in Brave).
3. Turn on **Developer mode** (top-right corner).
4. Click **Load unpacked** and select the unzipped folder, the one that contains `manifest.json`.
5. Pin the extension: click the puzzle-piece icon in the toolbar, then the pin next to **Digest for YouTube**.

Chrome may show a "developer mode extensions" notice at startup; that is expected for extensions installed this way. To update, download the new version, replace the folder, and click ↻ on the extension's card in `chrome://extensions`.

### From the Chrome Web Store

Not published yet.

## Set up

1. Open settings: click ⚙ in the summary panel on YouTube, or click the extension's toolbar icon.
2. Choose an **AI service** and paste your **API key**. Settings link to the page where you can create a key.
3. Pick a **model**: click the model field to open the list of models your service offers, or type a name.
4. Choose the **summary language**, then click **Test connection**.
5. Open YouTube and click **Summary** on any thumbnail.

Changes are saved automatically. If you choose a service other than Gemini, settings ask once for permission to reach that service's address.

**Free option:** create a Google Gemini key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey) and keep the default models (`gemini-3.5-flash-lite`, falling back to `gemini-3.5-flash`). The free tier has daily limits; when the main model is busy or out of quota, the fallback models are tried in turn.

| Service | Base URL (filled in for you) |
|---|---|
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta/openai` |
| Anthropic (Claude) | `https://api.anthropic.com/v1` |
| OpenAI | `https://api.openai.com/v1` |
| OpenRouter | `https://openrouter.ai/api/v1` |
| DeepSeek | `https://api.deepseek.com/v1` |
| Groq | `https://api.groq.com/openai/v1` |
| Other | any OpenAI-compatible base URL (`/chat/completions` is appended) |

**Claude:** a Claude.ai Pro or Max subscription does not include API access. Create an API key (billed separately, pay as you go) at [console.anthropic.com](https://console.anthropic.com/settings/keys), choose **Anthropic (Claude)** and use a light model such as `claude-haiku-5-5`. Claude models are also available through OpenRouter.

## How it works

1. When you click **Summary**, the extension asks YouTube for the video's details and subtitle tracks the way YouTube's mobile app does. The subtitle links on the normal watch page only work for the player itself, which is why most transcript extensions only work on the video that is playing. This approach works from any thumbnail and needs no YouTube login.
2. It picks the best track (manual subtitles in the spoken language first) and downloads the text.
3. It sends the title, description and subtitles to your AI service in a single request. The model decides whether the video is for learning or entertainment and writes the summary and key points as JSON.
4. Videos longer than an hour ask for confirmation first, since they take longer and use more tokens.
5. Videos without subtitles and live streams only get a one-line intro from the title and description. If a video has subtitles but YouTube refuses them for a moment (this happens on busy shared IPs, such as VPNs), you get an error with **Try again** instead.

## Limitations

- Videos without any subtitles (manual or auto-generated) cannot be summarized.
- The extension relies on undocumented YouTube behavior that may change. If summaries stop working after a YouTube update, please open an issue.
- Summary quality depends on the model and on the subtitles; auto-generated subtitles can contain errors.

## Development

There is no build step: the extension is plain JavaScript (Manifest V3).

| File | What it does |
|---|---|
| `manifest.json` | Manifest V3; English is the default locale |
| `shared.js` | Defaults, service presets, languages, translation helper |
| `youtube.js` | Reads video details and subtitles from YouTube |
| `content.js`, `content.css` | Thumbnail chips and the summary panel (Shadow DOM) |
| `background.js` | AI requests, fallback models, prompts, cache |
| `popup.html`, `popup.js` | Settings: the toolbar popup, the options page and the settings view in the panel |
| `_locales/` | Interface text (`en`, `fa`) |
| `icons/` | Extension icons; regenerate with `dev/make-icons.html` |
| `dev/` | Test pages with a fake YouTube and AI service (not part of the extension) |
| `scripts/package.ps1` | Builds the Chrome Web Store zip into `dist/` |

**Try the UI without YouTube or an API key:**

```bash
python -m http.server 8765
```

Then open `http://localhost:8765/dev/mock-youtube.html` (thumbnails and panel) or `http://localhost:8765/dev/mock-popup.html` (settings). Add `?ui=fa` for the Persian interface.

**Add an interface language:** copy `_locales/en/messages.json` to `_locales/<code>/messages.json` and translate the `message` values.

**Package for the Chrome Web Store:**

```bash
powershell -ExecutionPolicy Bypass -File scripts/package.ps1
```

## License

[MIT](LICENSE)

Not affiliated with, endorsed by or sponsored by YouTube or Google. YouTube is a trademark of Google LLC.
