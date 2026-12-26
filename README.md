# Eesti 1500 — Offline Estonian Spaced Repetition PWA

A zero-backend, offline-first Progressive Web App for learning **1,500 practical Estonian words and phrases** (A1–B1). Every visitor's spaced repetition progress, streak, and settings are saved locally in their own browser with 1-click JSON export/import.

## Features

- **SM-2 Spaced Repetition (`js/srs.js`)**: Schedules every card with `interval`, `easeFactor`, `nextReviewDate`, and `repetitions`, plus a prioritized **Due Today** smart queue, daily review goal tracker, and study streak counter.
- **4 Study Modes**:
  1. **Smart Flashcards** — Category & CEFR filters, Reverse mode (`EN ↔ ET`), Estonian Linguistic X-Ray tips (`õ/ä/ö/ü`, vowel length, grammar patterns), keyboard shortcuts (`Space`, `1–4`, `S`, `R`), and touch swipe gestures (swipe left = Again, right = Good).
  2. **Rapid Quiz** — Multiple choice with smart same-category distractors, `EN → ET`, `ET → EN`, `Listen → EN`, and `Type Estonian` with an `õ ä ö ü š ž` keypad.
  3. **Sentence Builder** — Tap-to-order Estonian word tiles with plausible distractors and linguistic hints.
  4. **Searchable Phrasebook** — Instant search across English, Estonian, phonetics, and examples, with category/CEFR filters and live SM-2 status badges.
- **Multi-Tier Pronunciation Engine**: Uses `et-EE` Web Speech TTS → `fi-FI` fallback → Web Audio vowel-length phonetic pulse fallback, with `0.7x` / `0.85x` / `1.0x` playback speed control.
- **Offline-First PWA**: Cache-first Service Worker (`sw.js`) and Web App Manifest (`manifest.json`) supporting full offline study and Chrome/Android/iOS "Install App / Add to Home Screen".
- **Versioned Local Storage & Portability (`js/storage.js`)**: Automatically migrates older backups and supports 1-click JSON export/import.

## Project Structure

```text
eesti-1500-pwa/
├── index.html          # Semantic HTML5 shell & PWA metadata
├── css/styles.css      # Light/Dark Nordic theme & mobile-first layout
├── js/
│   ├── srs.js          # SM-2 spaced repetition algorithm & X-Ray analyzer
│   ├── storage.js      # Versioned localStorage persistence & JSON backup
│   └── app.js          # UI router, 4 modes, swipe physics & audio engine
├── data/vocab.js       # All 1,500 Estonian vocabulary entries
├── icons/              # SVG & PNG PWA app icons (192px, 512px, maskable)
├── manifest.json       # Standalone PWA manifest
├── sw.js               # Cache-first offline Service Worker
└── README.md
```

## Run Locally

Service Workers require `http://localhost` or `https://` (not `file://`):

```bash
python3 -m http.server 4173
```

Then open `http://localhost:4173` in your browser.

---

## Deploy Live for Free

No build step or server is required — deploy the `eesti-1500-pwa` folder directly.

### Option 1: Netlify Drop (Fastest — 30 seconds)

1. Open [app.netlify.com/drop](https://app.netlify.com/drop).
2. Drag and drop the entire `eesti-1500-pwa` folder onto the upload zone.
3. Netlify publishes the site immediately over HTTPS (Service Worker and PWA install prompt activate automatically).
4. Optional: claim the site in your free Netlify account to customize the subdomain.

### Option 2: GitHub Pages (Recommended for version control)

1. Create a new GitHub repository (for example, `eesti-1500-pwa`).
2. Push the contents of this folder to the `main` branch:
   ```bash
   git init
   git add .
   git commit -m "Initial Eesti 1500 offline PWA"
   git branch -M main
   git remote add origin https://github.com/<your-username>/eesti-1500-pwa.git
   git push -u origin main
   ```
3. On GitHub, go to **Settings → Pages**.
4. Under **Build and deployment → Source**, select **Deploy from a branch**, pick **`main`** and **`/ (root)`**, then click **Save**.
5. After ~1 minute, your app is live at `https://<your-username>.github.io/eesti-1500-pwa/` with HTTPS, offline caching, and installability ready out of the box (all paths in `index.html`, `manifest.json`, and `sw.js` are relative).

### Option 3: Cloudflare Pages

1. Go to the Cloudflare Dashboard → **Workers & Pages → Create → Pages → Direct Upload** (or connect your GitHub repo).
2. Upload the `eesti-1500-pwa` folder (leave Build command empty and Output directory as `/`).
3. Click **Deploy site** to get a free `*.pages.dev` HTTPS URL.
