# Privacy Policy — MultiSelect Next for YouTube

**Last Updated:** December 31, 2026

**MultiSelect Next for YouTube** is a free, open-source browser extension that helps users select multiple videos and organize playlists on YouTube. **We do not collect, store, transmit, or sell any personal data.**

---

## 1. Data Collection

- **No Personal Information Collected:** The extension does not collect names, email addresses, account identifiers, IP addresses, or browsing history.
- **No Analytics or Telemetry:** The extension contains no tracking scripts, third-party analytics SDKs, or telemetry endpoints.
- **No External Servers:** The extension does not operate or communicate with any developer-owned or third-party backend servers.

## 2. How the Extension Works

- **Local Storage Only (`storage` permission):** The following are stored strictly locally inside your own browser via `chrome.storage.local` / `browser.storage.local`:
  - Your preferences (interface language, floating button visibility, delete confirmation toggle, onboarding guide status)
  - Temporary video IDs you copy or cut into the extension's internal playlist clipboard
- **Direct YouTube Requests (`https://www.youtube.com/*`):** When you perform a playlist action (adding, moving, reordering, or removing selected videos, or creating a new playlist), your browser sends the request directly to `https://www.youtube.com` using your existing signed-in YouTube session — identical to performing those actions manually in the YouTube web interface. Your credentials and cookies never leave `youtube.com`.

Uninstalling the extension removes all locally stored data.

## 3. Third-Party Links

The extension popup and guide contain an optional link to **Ko-fi** (`https://ko-fi.com/re0em`) for users who wish to voluntarily support development. Clicking it opens Ko-fi in a new browser tab, governed by Ko-fi's own privacy policy. No data is shared with Ko-fi unless you actively click the link.

## 4. Open Source Transparency

The complete, unminified source code is publicly available under the MIT License:
https://github.com/REUNInON/multiselect-next-for-youtube

## 5. Contact

For questions or concerns about this Privacy Policy, please open an issue:
https://github.com/REUNInON/multiselect-next-for-youtube/issues
