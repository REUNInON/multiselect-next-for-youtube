# MultiSelect Next for YouTube

An open-source, lightweight **Manifest V3** browser extension for **Chrome** and **Firefox** that brings fast, reliable bulk video selection and playlist management to YouTube's modern UI (both `yt-lockup-view-model` and classic Polymer layouts).

<!-- After publishing, replace with your store links:
[Chrome Web Store](https://chromewebstore.google.com/detail/XXXX) · [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/XXXX/)
-->

---

## ✨ Features

- **Works across YouTube:** Playlists, Watch Later (`WL`), Liked Videos, Home, Subscriptions, Channel pages, Search results, History, and the Watch page sidebar / playlist panel.
- **Fast selection gestures:**
  - Click any video card in Multiselect Mode to toggle selection
  - `Shift + Click` to range-select
  - `Ctrl / Cmd + A` to select all loaded videos
  - `Esc` to clear selection or exit Multiselect Mode
  - `Alt + Click` to use YouTube's native links/menus while staying in Multiselect Mode
- **Batch playlist operations (via YouTube's own InnerTube API):**
  - **Add to playlist** or **create a new playlist** (Private, Unlisted, Public)
  - **Move to another playlist** (adds to destination, removes from current)
  - **Bulk remove** from your playlists / Watch Later — on the playlist page *and* in the watch-page playlist panel (with browser confirmation)
  - **Reorder to Top / Bottom** while preserving relative order
  - **Copy, Cut & Paste** across playlists and tabs
- **Filtering & cleanup:**
  - Filter by **title**, **channel**, **min/max duration** (`2.5`, `2,5` or `2:30`), with optional **RegEx**
  - 4 modes: *Replace*, *Add*, *Filter within selection*, *Remove from selection*
  - **One-click duplicate finder** and **"Load All"** auto-scroll for long playlists
- **Export & import:** URL list, **CSV** (UTF-8 BOM, Excel-friendly), or **JSON**; import URLs, raw video IDs, or previously exported CSV/JSON.
- **Unobtrusive UI:**
  - Floating button can be hidden from the toolbar popup (or the first-run guide)
  - Automatically hidden in fullscreen video playback
  - Matches YouTube's Dark / Light theme
- **6 languages:** System Default, English, Deutsch, Français, Türkçe, Italiano, Español.

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Alt + M` | Toggle Multiselect Mode |
| `Shift + Click` | Select / deselect a range |
| `Ctrl / Cmd + A` | Select all loaded videos (when active) |
| `Esc` | Close dialog, clear selection, or exit mode |
| `Alt + Click` | Pass click through to YouTube's native UI |

> Removing, reordering, and cutting are only available in playlists you can edit (your own playlists and Watch Later). Liked Videos, Mixes, and channel uploads are read-only.

---

## 🚀 Development

Requires **Node.js 18+**. No npm dependencies.

```bash
npm test          # run unit & integration tests
npm run build     # build dist/ folders and store-ready zips
npm run release   # test + build
```

Build output:
- `dist/chrome/` and `dist/multiselect-next-chrome-v<version>.zip` — Chrome Web Store
- `dist/firefox/` and `dist/multiselect-next-firefox-v<version>.zip` — Firefox Add-ons (adds `browser_specific_settings.gecko` + `data_collection_permissions`)

### Load unpacked

- **Chrome / Edge / Brave / Vivaldi:** open `chrome://extensions` → enable **Developer mode** → **Load unpacked** → select this folder (or `dist/chrome`).
- **Firefox 140+:** `npm run build` → open `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** → select `dist/firefox/manifest.json`.

### Project layout

| File | Purpose |
| :--- | :--- |
| `manifest.json` | MV3 manifest (Chrome base; Firefox settings injected at build) |
| `content.js` | UI, selection logic, toolbar, dialogs |
| `core.js` | Pure, unit-tested helpers (parsing, filters, reorder math, import/export) |
| `innertube-bridge.js` | Runs in page context; calls YouTube's InnerTube API |
| `i18n.js` | Translations |
| `popup.*` | Toolbar popup |
| `scripts/build.js` | Dependency-free zip packager |
| `tests/` | `node:test` suites |

---

## 🔒 Privacy

No tracking, no analytics, no external servers. Preferences stay in local browser storage; playlist edits go straight from your browser to `https://www.youtube.com`. See [PRIVACY.md](./PRIVACY.md).

---

## 🤝 Contributing

Issues and pull requests are welcome. YouTube changes its UI often — if something breaks, please open an issue with the page URL type (playlist, watch page, home…) and your browser.

## ☕ Support

If this saves you time, you can support development on [Ko-fi](https://ko-fi.com/re0em).

## 📄 License

[MIT](./LICENSE)

---

*YouTube is a trademark of Google LLC. This is an independent open-source project, not affiliated with or endorsed by YouTube or Google.*
