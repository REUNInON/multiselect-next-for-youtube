# Chrome Web Store & Firefox AMO — Store Listing Copy

Copy-paste text for the **Chrome Web Store Developer Dashboard** and **Firefox Add-ons (AMO)** forms.

---

## 1. Basics

| Field | Value |
| :--- | :--- |
| Name | `MultiSelect Next for YouTube` |
| Category (Chrome) | **Productivity → Tools** (or *Workflow & Planning*) |
| Category (Firefox) | **Tabs / Other** → pick *Other* or *Photos, Music & Videos* |
| Language | English (default) + Turkish (additional) |
| Homepage URL | `https://github.com/REUNInON/multiselect-next-for-youtube` |
| Support URL | `https://github.com/REUNInON/multiselect-next-for-youtube/issues` |
| Privacy Policy URL | `https://github.com/REUNInON/multiselect-next-for-youtube/blob/main/PRIVACY.md` |
| License (Firefox) | MIT License |

---

## 2. Chrome Web Store — Privacy Practices tab

**Single purpose description:**
> Lets users select multiple videos on YouTube pages and perform bulk playlist management actions (add, move, reorder, remove, filter, deduplicate, export/import).

**`storage` justification:**
> Used only via chrome.storage.local to save user preferences (interface language, floating button visibility, delete confirmation, onboarding status) and temporary video IDs in the extension's copy/paste clipboard. No data leaves the browser.

**Host permission (`https://www.youtube.com/*`) justification:**
> Required to show selection checkboxes and the bulk-action toolbar on YouTube video lists and playlists, and to perform the playlist edits the user requests directly on youtube.com using their existing session.

**Remote code:**
> No, I am not using remote code. All JavaScript is included in the package.

**Data usage:**
> Do not tick any data category. Tick all three certification checkboxes (not sold, not used for unrelated purposes, not used for creditworthiness).

---

## 3. Short description (Summary)

**English (123 chars, limit 132):**
```text
Select multiple YouTube videos at once to bulk add, move, remove, reorder, filter, deduplicate, and export/import playlists.
```

**Türkçe (120 chars):**
```text
YouTube videolarını topluca seçin; playlistlere ekleyin, taşıyın, kaldırın, sıralayın, filtreleyin ve dışa/içe aktarın.
```

---

## 4. Detailed description

### English

```text
Manage your YouTube playlists and Watch Later queue in seconds instead of clicking menus one video at a time.

MultiSelect Next for YouTube is a fast, lightweight, open-source extension built for YouTube's current interface.

KEY FEATURES
• Bulk selection across YouTube: Playlists, Watch Later, Liked Videos, Home, Subscriptions, Channels, Search results, and the watch-page playlist panel.
• Keyboard & mouse controls: click cards to select, Shift+Click for a range, Ctrl+A to select all loaded videos, Esc to clear, Alt+M to toggle the mode.
• Batch playlist actions: add or move dozens of videos at once, create a new playlist from your selection, bulk-remove items, or move them to the top or bottom.
• Copy, Cut & Paste between playlists and tabs.
• Filtering with optional RegEx: by title, channel name, and minimum/maximum duration.
• Duplicate finder and "Load All" for long playlists.
• Export & import: back up playlists as URLs, CSV, or JSON, and import lists of links or video IDs into any of your playlists.
• Unobtrusive: hide the floating button anytime; it also disappears automatically in fullscreen.
• 6 languages (English, Deutsch, Français, Türkçe, Italiano, Español) and automatic Dark/Light theme.

PRIVACY-FIRST & OPEN SOURCE
No tracking, no analytics, no external servers. Everything runs in your browser with your own YouTube session. Source code: https://github.com/REUNInON/multiselect-next-for-youtube

YouTube is a trademark of Google LLC. This extension is an independent open-source project and is not affiliated with or endorsed by YouTube or Google.
```

### Türkçe

```text
YouTube playlistlerinizi ve "Daha Sonra İzle" listenizi tek tek menülere tıklamadan saniyeler içinde düzenleyin.

MultiSelect Next for YouTube, YouTube'un güncel arayüzüyle uyumlu, hızlı, hafif ve açık kaynaklı bir toplu seçim eklentisidir.

ÖNE ÇIKAN ÖZELLİKLER
• Her yerde çoklu seçim: Playlistler, Daha Sonra İzle, Beğenilen Videolar, Ana Sayfa, Abonelikler, Kanallar, Arama sonuçları ve izleme sayfasındaki playlist paneli.
• Kısayollar: tıklayarak seçin, Shift+Tık ile aralık seçin, Ctrl+A ile tümünü seçin, Esc ile temizleyin, Alt+M ile modu açıp kapatın.
• Toplu playlist işlemleri: onlarca videoyu tek seferde ekleyin veya taşıyın, seçimden yeni playlist oluşturun, topluca kaldırın, en üste/en alta taşıyın.
• Playlistler ve sekmeler arası Kopyala, Kes ve Yapıştır.
• RegEx destekli filtreleme: başlık, kanal adı, minimum/maksimum süre.
• Tekrar eden videoları bulma ve uzun listeler için "Hepsini Yükle".
• Dışa & İçe Aktar: URL, CSV veya JSON olarak yedekleyin; link ya da video ID listelerini playlistlerinize aktarın.
• Göze batmaz: sağ alttaki butonu istediğiniz zaman gizleyin; tam ekranda otomatik gizlenir.
• 6 dil ve otomatik Koyu/Açık tema.

GİZLİLİK ODAKLI & AÇIK KAYNAK
Veri toplama yok, takip yok, harici sunucu yok. Tüm işlemler kendi YouTube oturumunuzla tarayıcınızda gerçekleşir. Kaynak kod: https://github.com/REUNInON/multiselect-next-for-youtube

YouTube, Google LLC'nin ticari markasıdır. Bu eklenti bağımsız bir açık kaynak projedir; YouTube veya Google ile bağlantılı değildir.
```

---

## 5. Firefox AMO — Notes to Reviewers

Answer **"No"** to *"Do you need to submit source code?"* (nothing is minified, bundled, or transpiled).

```text
This extension uses plain, unminified JavaScript with no bundler, transpiler, or obfuscation. The package files are the human-readable source files. Source repository: https://github.com/REUNInON/multiselect-next-for-youtube

innertube-bridge.js runs in the page's MAIN world only to call YouTube's own web API (youtube.com/youtubei/v1/...) with the user's existing session when the user clicks a playlist action. No data is sent anywhere else.

To test:
1. Sign in to https://www.youtube.com and open a playlist you own (or Watch Later).
2. Click the floating "Multiselect" button at the bottom-right (or press Alt+M).
3. Click video cards (Shift+Click for a range), then use the bottom toolbar to filter, add to playlist, reorder, remove, or export.
```

**Data collection (AMO form):** select *"This add-on does not collect or transmit data"* — matches `data_collection_permissions: { required: ["none"] }` in the Firefox manifest.

---

## 6. Store images (Ready in `store-assets/out/`)

All promotional images and screenshots are pre-rendered at exact store dimensions (regenerate anytime with `npm run assets`):

| Asset | File | Size | Chrome | Firefox |
| :--- | :--- | :--- | :--- | :--- |
| Store icon | `icons/icon128.png` | 128×128 PNG | Required | Taken from package |
| Screenshot 1 | `store-assets/out/01-playlist-multiselect-1280x800.png` | 1280×800 PNG | Required (1–5) | Recommended |
| Screenshot 2 | `store-assets/out/02-add-to-playlist-1280x800.png` | 1280×800 PNG | Recommended | Recommended |
| Screenshot 3 | `store-assets/out/03-filter-and-regex-1280x800.png` | 1280×800 PNG | Recommended | Recommended |
| Screenshot 4 | `store-assets/out/04-light-mode-and-popup-1280x800.png` | 1280×800 PNG | Recommended | Recommended |
| Small promo tile | `store-assets/out/promo-small-440x280.png` | 440×280 PNG | Required | — |
| Marquee tile | `store-assets/out/promo-marquee-1400x560.png` | 1400×560 PNG | Optional | — |
