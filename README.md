# حِفظ ساتھی — Hifz Sathi

A bilingual (**Urdu RTL** & **English LTR**) web app that listens to your Holy Quran recitation and highlights word-level memorization mistakes in real time.

## Features
- **All 114 Surahs (6,236 Ayahs)** bundled offline in `data/quran_data.js` (`Uthmani` & `Simple` scripts).
- **Live Microphone Recitation** via Web Speech API (`ar-SA`) with animated audio level meter (best on Chrome / Edge / Safari over HTTPS).
- **Smart Arabic Mistake Detection (`arabic-matcher.js`)**:
  - Handles diacritics, Alef variants, `ة/ه`, `ى/ي`, waqf marks, Ta'awwuz & Bismillah prefix stripping, and Uthmani joined/split spellings (`يَٰٓأَيُّهَا` ↔ `يا أيها`).
  - Highlights **Correct**, **Check Pronunciation**, **Wrong Word**, **Missed/Skipped Word**, **Extra Word**, and **Out-of-Order / Swapped Words**.
  - **Flexible / Strict** modes.
- **Hifz Mode (Hide Words)**: Blurs the verses for real memorization practice; tap any word to peek or recite to reveal.
- **Qari Audio Playback**: Click any ayah badge or the **Listen** button next to any mistake to hear Sheikh Mishary Alafasy recite that ayah (`cdn.islamic.network`).
- **Interactive Demo & Manual Text Check**: Test the mistake detector immediately without a microphone.
- **Local Practice History**: Saves recent accuracy scores in `localStorage`.

## How to Run
- **Locally:** Open `index.html` directly in **Google Chrome** or **Microsoft Edge** (or serve the folder with `python3 -m http.server 8000` for microphone permissions).
- **Free Hosting (for mobile microphone access over HTTPS):** Upload this folder to **GitHub Pages**, **Netlify Drop**, or **Vercel** — all have generous free tiers.

## Important Note
AI and speech recognition are helpful **practice companions** for word-level memorization. For Tajweed, Harakaat, and Makharij precision, always recite to a qualified Qari or teacher.

## Run Unit Tests
```bash
node test-matcher.js
```
