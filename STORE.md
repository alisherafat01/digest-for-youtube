# Chrome Web Store checklist

Everything needed to publish Digest for YouTube, with text you can paste into the developer dashboard.

## 1. Developer account

- Register at the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) with a Google account. There is a one-time **US$5** registration fee, paid by card through Google Payments.
- Google requires the developer to be in a country where Google Payments and the developer program are available, and to verify an email address. Trader/non-trader status (EU Digital Services Act) is asked during setup; a hobby project is usually "non-trader".

## 2. Package

```bash
powershell -ExecutionPolicy Bypass -File scripts/package.ps1
```

Upload `dist/digest-for-youtube-<version>.zip`. Increase `version` in `manifest.json` for every new upload.

## 3. Store listing

- **Name:** Digest for YouTube. The store rejects names that look like official YouTube products; "… for YouTube" is the accepted pattern. Don't use the YouTube logo or its red play button in the icon or images.
- **Summary (≤ 132 chars):** A Summary button on every YouTube thumbnail: get the idea of a video in seconds, from its subtitles, with your own AI key.
- **Description:** adapt the Features and Set up sections of README.md.
- **Category:** Productivity (or Education).
- **Language:** English (Persian is included as a second locale).
- **Icon:** `icons/icon-128.png`.
- **Screenshots:** at least 1, ideally 3–5, **1280×800** (or 640×400) PNG/JPEG. For example: the panel with a summary, an entertainment video's intro, the settings popup, and the chips on the home page.
- **Small promo tile:** 440×280 PNG/JPEG (required).
- **Marquee promo tile:** 1400×560 (optional).

## 4. Privacy tab

- **Single purpose:** Summarizes YouTube videos from their subtitles using an AI service chosen by the user.
- **Permission justifications:**
  - `storage`: Saves the user's settings (AI service, API key, model, language) and the summaries they generated, so they open instantly.
  - Host `https://www.youtube.com/*`: Adds the Summary button to video thumbnails and reads the selected video's public details and subtitles when the user clicks it.
  - Host `https://generativelanguage.googleapis.com/*`: The default AI service (Google Gemini) that writes the summary.
  - Optional host `https://*/*`: Requested at runtime only for the single AI service address the user enters (e.g. OpenAI, OpenRouter or a self-hosted API), so the extension can send it the subtitles to summarize.
- **Remote code:** No, I am not using remote code. All JavaScript is in the package.
- **Data usage:** tick **Authentication information** (the user's API key, stored locally and sent only to the AI service they chose) and **Website content** (video subtitles and details, sent to that AI service to create the summary). Certify that data is not sold, not used for unrelated purposes and not used for creditworthiness.
- **Privacy policy URL:** a public link to `PRIVACY.md`, e.g. `https://github.com/alisherafat01/digest-for-youtube/blob/main/PRIVACY.md`. GitHub Pages works too.

## 5. Review

- Reviews usually take from a few days to a few weeks. Broad host permissions (`https://*/*`, even optional) can mean a longer, manual review; the justification above explains why it is needed.
- The extension reads subtitles through YouTube's internal app API, which YouTube does not document. It is the same approach many transcript tools use, but YouTube's terms discourage automated access, so a takedown request is possible. Keep the GitHub version as a fallback.
- After approval, every update goes through review again.
