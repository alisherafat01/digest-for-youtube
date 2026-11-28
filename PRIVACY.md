# Privacy policy: Digest for YouTube

_Last updated: November 17, 2026_

Digest for YouTube is a browser extension that summarizes YouTube videos from their subtitles using an AI service that **you** choose and pay for (or use for free) with **your own** API key. The extension has no servers of its own and collects no analytics.

## What is stored, and where

Everything is kept in your browser's extension storage (`chrome.storage.local`) on your computer:

- your settings: the AI service address, your API key, the model names, summary language, and the model lists loaded from your AI service;
- the summaries you have generated, so that opening them again is instant.

Nothing is synced to other devices and nothing is sent to the developer. Removing the extension, or clicking **Clear saved summaries** in its settings, deletes this data.

## What is sent, and to whom

Only when you click **Summary** on a video:

1. **To YouTube (youtube.com):** the video ID, to read the video's public details (title, channel, description, length) and its subtitles. These requests are made without your YouTube cookies.
2. **To the AI service you configured** (for example Google Gemini, OpenAI or OpenRouter): the video's title, channel name, length, the beginning of its description and the subtitle text, together with your API key for authentication. That service's own privacy policy applies to this data.

The extension does not read your browsing history, does not access other websites, and does not send your personal information anywhere else.

## Permissions

- **storage**: keeps your settings and saved summaries.
- **youtube.com**: adds the Summary button to thumbnails and reads video details and subtitles.
- **generativelanguage.googleapis.com**: the default AI service (Google Gemini).
- **Other https sites (optional)**: requested only when you choose another AI service, and only for that service's address.

## Contact

Questions or concerns: open an issue in the project's GitHub repository.
