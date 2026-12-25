/**
 * Hifz Sathi — Main Application Controller
 * Bilingual Urdu (RTL) / English (LTR) Quran Recitation Mistake Checker
 */
(function () {
  'use strict';

  const QURAN = window.QURAN_DATA || [];
  const Matcher = window.QuranMatcher;
  const I18N = window.I18N;

  const POPULAR_SURAH_IDS = [1, 112, 113, 114, 108, 103, 109, 67, 36];
  const HISTORY_KEY = 'hifz_sathi_history_v1';
  const PREFS_KEY = 'hifz_sathi_prefs_v1';

  // ---- Application State ----
  const state = {
    lang: 'ur',
    theme: 'light',
    scriptMode: 'uthmani', // 'uthmani' | 'simple'
    strictness: 'flexible', // 'flexible' | 'strict'
    fontSize: 32,
    hifzMode: false,
    filterType: 'all',
    searchQuery: '',
    surahId: 1,
    fromAyah: 1,
    toAyah: 7,
    expectedTokens: [],
    lastResult: null,
    isRecording: false,
    finalTranscript: '',
    interimTranscript: '',
    recognition: null,
    audioStream: null,
    audioCtx: null,
    meterRaf: null,
    qariAudio: null,
    revealedPeek: new Set(),
    hasChecked: false,
  };

  // Load saved preferences
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    if (saved.lang === 'ur' || saved.lang === 'en') state.lang = saved.lang;
    if (saved.theme === 'light' || saved.theme === 'dark') state.theme = saved.theme;
    if (saved.scriptMode === 'uthmani' || saved.scriptMode === 'simple') state.scriptMode = saved.scriptMode;
    if (saved.strictness === 'flexible' || saved.strictness === 'strict') state.strictness = saved.strictness;
    if (typeof saved.fontSize === 'number') state.fontSize = Math.max(22, Math.min(48, saved.fontSize));
  } catch (_) {}

  function savePrefs() {
    try {
      localStorage.setItem(
        PREFS_KEY,
        JSON.stringify({
          lang: state.lang,
          theme: state.theme,
          scriptMode: state.scriptMode,
          strictness: state.strictness,
          fontSize: state.fontSize,
        })
      );
    } catch (_) {}
  }

  function t(key) {
    return I18N[state.lang][key] !== undefined ? I18N[state.lang][key] : key;
  }

  function el(id) {
    return document.getElementById(id);
  }

  function getSurah(id) {
    return QURAN.find((s) => s.id === id) || QURAN[0];
  }

  function getSelectedAyahs() {
    const s = getSurah(state.surahId);
    if (!s) return [];
    const from = Math.max(1, Math.min(state.fromAyah, s.count));
    const to = Math.max(from, Math.min(state.toAyah, s.count));
    return s.ayahs.filter((a) => a.n >= from && a.n <= to);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function cleanSurahAr(name) {
    return String(name || '').replace(/^سُورَةُ\s+/, '').trim();
  }

  // ---- Notice Helper ----
  function showNotice(msg, isError) {
    const box = el('noticeBanner');
    if (!msg) {
      box.classList.remove('visible');
      box.textContent = '';
      return;
    }
    box.textContent = msg;
    box.style.background = isError ? 'var(--danger-bg)' : 'var(--amber-bg)';
    box.style.borderColor = isError ? 'var(--danger-border)' : 'var(--amber-border)';
    box.style.color = isError ? 'var(--danger)' : 'var(--amber)';
    box.classList.add('visible');
  }

  // ---- Apply Theme & Language ----
  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
    el('btnTheme').textContent = state.theme === 'dark' ? '☀️' : '🌙';
    el('btnTheme').title = state.theme === 'dark' ? t('themeLight') : t('themeDark');
  }

  function applyFontSize() {
    document.documentElement.style.setProperty('--quran-size', state.fontSize + 'px');
  }

  function applyLanguage() {
    const dict = I18N[state.lang];
    document.documentElement.lang = dict.lang;
    document.documentElement.dir = dict.dir;

    el('txtAppName').textContent = dict.appName;
    el('txtAppTagline').textContent = dict.appTagline;
    el('btnLang').textContent = dict.langSwitch;
    if (el('btnInstall')) el('btnInstall').textContent = dict.installBtn;
    if (el('linkPrivacy')) el('linkPrivacy').textContent = dict.privacyPolicy;
    el('btnHelp').textContent = dict.helpBtn;
    el('txtSurahsTitle').textContent = dict.surahsTitle;
    el('surahSearch').placeholder = dict.searchPlaceholder;
    el('filterAll').textContent = dict.allSurahs;
    el('filterMeccan').textContent = dict.meccan;
    el('filterMedinan').textContent = dict.medinan;
    el('txtQuickLabel').textContent = dict.quickSurahs + ':';
    el('txtFromAyah').textContent = dict.fromAyah;
    el('txtToAyah').textContent = dict.toAyah;
    el('txtBtnRecord').textContent = state.isRecording ? dict.btnStopRecite : dict.btnStartRecite;
    el('txtBtnReset').textContent = dict.btnReset;
    el('txtBtnHide').textContent = state.hifzMode ? dict.btnShowMode : dict.btnHideMode;
    el('txtBtnDemo').textContent = dict.btnDemo;
    el('scriptUthmani').textContent = dict.btnScriptUthmani;
    el('scriptSimple').textContent = dict.btnScriptSimple;
    el('strictFlex').textContent = dict.strictFlexible;
    el('strictStrict').textContent = dict.strictStrict;
    el('legCorrect').textContent = dict.legendCorrect;
    el('legClose').textContent = dict.legendClose;
    el('legSub').textContent = dict.legendSub;
    el('legMissed').textContent = dict.legendMissed;
    el('legOrder').textContent = dict.legendOrder;
    el('txtResultsTitle').textContent = dict.resultsTitle;
    el('lblAccuracy').textContent = dict.accuracy;
    el('lblCorrect').textContent = dict.correct;
    el('lblSub').textContent = dict.substituted;
    el('lblMissed').textContent = dict.missed;
    el('txtMistakesTitle').textContent = dict.mistakesTitle;
    el('txtHeardTitle').textContent = dict.heardTitle;
    el('txtManualTitle').textContent = dict.manualInputTitle;
    el('manualInput').placeholder = dict.manualInputPlaceholder;
    el('btnManualCheck').textContent = dict.btnManualCheck;
    el('txtBismillahNote').textContent = dict.bismillahNote;
    el('txtHistoryTitle').textContent = dict.historyTitle;
    el('btnClearHistory').textContent = dict.clearHistory;
    el('txtNoteTitle').textContent = dict.noteTitle + ':';
    el('txtNoteBody').textContent = dict.noteBody;
    el('mushafHifzNote').textContent = dict.hifzHint;
    el('helpTitle').textContent = dict.helpTitle;
    el('btnCloseHelpBottom').textContent = dict.closeBtn;
    el('helpSteps').innerHTML = dict.helpSteps.map((s) => `<li>${escapeHtml(s)}</li>`).join('');

    if (!state.isRecording && !state.hasChecked) {
      el('statusText').textContent = dict.idleStatus;
    } else if (state.isRecording) {
      el('statusText').textContent = dict.listeningStatus;
    } else if (state.hasChecked) {
      el('statusText').textContent = dict.checkedStatus;
    }

    updateTranscriptBox();
    renderSurahHeader();
    renderQuickChips();
    renderSurahList();
    renderMistakesAndStats();
    renderHistory();
  }

  // ---- Render Quick Surah Chips ----
  function renderQuickChips() {
    const container = el('quickChips');
    container.innerHTML = '';
    for (const id of POPULAR_SURAH_IDS) {
      const s = getSurah(id);
      if (!s) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quick-chip' + (s.id === state.surahId ? ' active' : '');
      btn.textContent = state.lang === 'ur' ? cleanSurahAr(s.ar) : `${s.id}. ${s.en}`;
      btn.addEventListener('click', () => selectSurah(s.id));
      container.appendChild(btn);
    }
  }

  // ---- Render All 114 Surahs Sidebar ----
  function renderSurahList() {
    const container = el('surahList');
    const q = state.searchQuery.trim().toLowerCase();
    const filtered = QURAN.filter((s) => {
      if (state.filterType !== 'all' && s.type !== state.filterType) return false;
      if (!q) return true;
      return (
        String(s.id) === q ||
        String(s.id).includes(q) ||
        s.ar.includes(q) ||
        s.en.toLowerCase().includes(q) ||
        s.tr.toLowerCase().includes(q)
      );
    });

    const frag = document.createDocumentFragment();
    for (const s of filtered) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'surah-item' + (s.id === state.surahId ? ' active' : '');
      const typeLabel = s.type === 'Meccan' ? t('meccan') : t('medinan');
      btn.innerHTML = `
        <span class="surah-num">${s.id}</span>
        <span class="surah-meta">
          <span class="surah-name-ar">${escapeHtml(s.ar)}</span>
          <span class="surah-sub">${escapeHtml(s.en)} · ${escapeHtml(typeLabel)}</span>
        </span>
        <span class="surah-count">${s.count} ${escapeHtml(t('ayahsWord'))}</span>
      `;
      btn.addEventListener('click', () => {
        selectSurah(s.id);
        closeMobileSidebar();
      });
      frag.appendChild(btn);
    }
    container.innerHTML = '';
    container.appendChild(frag);
  }

  // ---- Select Surah & Populate Ayah Range ----
  function selectSurah(id) {
    stopRecording(true);
    state.surahId = id;
    const s = getSurah(id);
    if (!s) return;
    state.fromAyah = 1;
    // Keep very long surahs usable on first open (still selectable up to full surah!)
    state.toAyah = s.count > 40 ? 15 : s.count;

    populateRangeSelects(s);
    resetSession();
    renderSurahHeader();
    renderQuickChips();
    renderSurahList();
  }

  function populateRangeSelects(s) {
    const fromSel = el('fromAyahSelect');
    const toSel = el('toAyahSelect');
    fromSel.innerHTML = '';
    toSel.innerHTML = '';
    for (let i = 1; i <= s.count; i++) {
      const o1 = document.createElement('option');
      o1.value = String(i);
      o1.textContent = String(i);
      if (i === state.fromAyah) o1.selected = true;
      fromSel.appendChild(o1);

      const o2 = document.createElement('option');
      o2.value = String(i);
      o2.textContent = String(i);
      if (i === state.toAyah) o2.selected = true;
      toSel.appendChild(o2);
    }
  }

  function renderSurahHeader() {
    const s = getSurah(state.surahId);
    if (!s) return;
    el('currentSurahAr').textContent = s.ar;
    const typeLabel = s.type === 'Meccan' ? t('meccan') : t('medinan');
    el('currentSurahEn').textContent = `${s.id}. ${s.en} (${typeLabel}) · ${s.count} ${t('ayahsWord')}`;

    // Show Bismillah header above Surah when starting at Ayah 1 (for Surahs except Fatihah & Tawbah)
    const bismillahEl = el('mushafBismillah');
    bismillahEl.style.display = s.hasBismillah && state.fromAyah === 1 ? 'block' : 'none';
  }

  // ---- Build Tokens & Render Mushaf ----
  function rebuildTokens() {
    const ayahs = getSelectedAyahs();
    state.expectedTokens = Matcher.tokenizeAyahs(ayahs, state.scriptMode);
  }

  function renderMushaf() {
    const container = el('mushafText');
    const words = state.lastResult ? state.lastResult.words : state.expectedTokens;
    const lastIdx = state.lastResult ? state.lastResult.lastMatchedIndex : -1;

    el('mushafHifzNote').classList.toggle('visible', state.hifzMode);

    if (!words.length) {
      container.innerHTML = '';
      return;
    }

    const frag = document.createDocumentFragment();
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      const next = words[i + 1];

      const span = document.createElement('span');
      span.className = 'q-word';
      span.dataset.idx = String(w.index);
      span.id = `qword-${w.index}`;

      const status = w.status || 'pending';
      if (status !== 'pending') {
        span.classList.add(`status-${status}`);
      } else if (state.isRecording && i === lastIdx + 1) {
        span.classList.add('expected-cursor');
      }

      if (state.hifzMode && status === 'pending' && !state.revealedPeek.has(w.index)) {
        span.classList.add('hifz-hidden');
      }

      span.textContent = w.display;
      if (w.waqf) {
        const waqf = document.createElement('span');
        waqf.className = 'q-waqf';
        waqf.textContent = w.waqf;
        span.appendChild(waqf);
      }

      span.addEventListener('click', (e) => onWordClick(w, span, e));
      frag.appendChild(span);
      frag.appendChild(document.createTextNode(' '));

      // End-of-ayah circular marker (clickable to play Qari audio!)
      if (!next || next.ayahNum !== w.ayahNum) {
        const marker = document.createElement('span');
        marker.className = 'ayah-end';
        marker.title = `${t('listen')} — ${t('ayahLabel')} ${w.ayahNum}`;
        marker.textContent = String(w.ayahNum);
        marker.addEventListener('click', () => playAyahAudio(w.globalAyah, w.ayahNum));
        frag.appendChild(marker);
        frag.appendChild(document.createTextNode(' '));
      }
    }

    container.innerHTML = '';
    container.appendChild(frag);
  }

  function onWordClick(word, domEl, event) {
    // If Hifz mode is on and word is hidden, toggle peek first
    if (state.hifzMode && (!word.status || word.status === 'pending')) {
      if (state.revealedPeek.has(word.index)) {
        state.revealedPeek.delete(word.index);
      } else {
        state.revealedPeek.add(word.index);
      }
      domEl.classList.toggle('hifz-hidden', !state.revealedPeek.has(word.index));
      return;
    }

    // Otherwise show detail tooltip if word has status info
    if (!word.status || word.status === 'pending') return;
    showWordTooltip(word, event);
  }

  function showWordTooltip(word, event) {
    const tip = el('wordTooltip');
    let html = `<div style="font-weight:700;margin-bottom:4px;">${escapeHtml(t('ayahLabel'))} ${word.ayahNum}</div>`;
    html += `<div><strong>${escapeHtml(t('correctWordWas'))}</strong> <span class="mw-ar mw-expected">${escapeHtml(word.display)}</span></div>`;
    if (word.heard && word.status !== 'correct') {
      html += `<div style="margin-top:4px;"><strong>${escapeHtml(t('youRecited'))}</strong> <span class="mw-ar mw-heard">${escapeHtml(word.heard)}</span></div>`;
    }
    if (word.status === 'missed') {
      html += `<div class="mistake-hint">${escapeHtml(t('missedHint'))}</div>`;
    } else if (word.status === 'close') {
      html += `<div class="mistake-hint">${escapeHtml(t('closeHint'))}</div>`;
    } else if (word.status === 'out_of_order') {
      html += `<div class="mistake-hint">${escapeHtml(t('orderHint'))}</div>`;
    }

    tip.innerHTML = html;
    tip.classList.add('visible');

    const pad = 12;
    const rect = event.target.getBoundingClientRect();
    let top = rect.bottom + 8;
    let left = Math.min(window.innerWidth - 290, Math.max(pad, rect.left));
    if (top + 140 > window.innerHeight) top = Math.max(pad, rect.top - 120);
    tip.style.top = top + 'px';
    tip.style.left = left + 'px';
  }

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.q-word') && !e.target.closest('#wordTooltip')) {
      el('wordTooltip').classList.remove('visible');
    }
  });

  // ---- Recitation Checking ----
  function evaluateText(rawText, isFinal) {
    if (!state.expectedTokens.length) rebuildTokens();
    const res = Matcher.alignRecitation(state.expectedTokens, rawText, {
      strictness: state.strictness,
      isFinal,
      surahId: state.surahId,
      startsAtFirstAyah: state.fromAyah === 1,
    });
    state.lastResult = res;
    if (isFinal) {
      state.hasChecked = true;
      el('statusDot').className = 'status-dot checked';
      el('statusText').textContent = t('checkedStatus');
      saveToHistory(res);
    }
    renderMushaf();
    renderMistakesAndStats();
  }

  function updateTranscriptBox() {
    const box = el('heardTranscript');
    const combined = (state.finalTranscript + ' ' + state.interimTranscript).trim();
    if (!combined) {
      box.classList.add('empty');
      box.textContent = t('heardPlaceholder');
    } else {
      box.classList.remove('empty');
      box.textContent = combined;
    }
  }

  // ---- Mistakes Report & Stats ----
  function renderMistakesAndStats() {
    const res = state.lastResult;
    if (!res) {
      el('statAccuracy').textContent = '—';
      el('statCorrect').textContent = '0';
      el('statSub').textContent = '0';
      el('statMissed').textContent = '0';
      el('mistakesList').innerHTML = `<div style="font-size:13px;color:var(--muted);padding:10px 2px;">${escapeHtml(t('idleStatus'))}</div>`;
      return;
    }

    const s = res.stats;
    el('statAccuracy').textContent = s.evaluated > 0 ? s.accuracy + '%' : '—';
    el('statCorrect').textContent = String(s.correct);
    el('statSub').textContent = String(s.substituted + s.outOfOrder);
    el('statMissed').textContent = String(s.missed);

    const list = el('mistakesList');
    if (res.mistakes.length === 0 && s.evaluated > 0) {
      list.innerHTML = `
        <div class="success-box">
          <strong>✅ ${escapeHtml(t('noMistakes'))}</strong>
          <span>${escapeHtml(t('noMistakesSub'))}</span>
        </div>`;
      return;
    }

    const typeLabels = {
      substituted: t('substituted'),
      missed: t('missed'),
      extra: t('extra'),
      close: t('close'),
      out_of_order: t('outOfOrder'),
    };
    const typeHints = {
      missed: t('missedHint'),
      extra: t('extraHint'),
      close: t('closeHint'),
      out_of_order: t('orderHint'),
      substituted: '',
    };

    const frag = document.createDocumentFragment();
    for (const m of res.mistakes) {
      const card = document.createElement('div');
      card.className = `mistake-item type-${m.type}`;
      const wordsHtml = [
        m.expected
          ? `<span>${escapeHtml(t('correctWordWas'))} <span class="mw-ar mw-expected">${escapeHtml(m.expected)}</span></span>`
          : '',
        m.heard
          ? `<span>${escapeHtml(t('youRecited'))} <span class="mw-ar mw-heard">${escapeHtml(m.heard)}</span></span>`
          : '',
      ]
        .filter(Boolean)
        .join('');

      card.innerHTML = `
        <div class="mistake-info">
          <div class="mistake-badge-row">
            <span class="mistake-type-badge badge-${m.type}">${escapeHtml(typeLabels[m.type] || m.type)}</span>
            <span class="mistake-ayah-tag">${escapeHtml(t('ayahLabel'))} ${m.ayahNum}</span>
          </div>
          <div class="mistake-words">${wordsHtml}</div>
          ${typeHints[m.type] ? `<div class="mistake-hint">${escapeHtml(typeHints[m.type])}</div>` : ''}
        </div>
        <div class="mistake-actions">
          <button type="button" class="btn btn-sm btn-locate">${escapeHtml(t('tapToLocate'))}</button>
          <button type="button" class="btn btn-sm btn-listen">🔊 ${escapeHtml(t('listen'))}</button>
        </div>
      `;

      card.querySelector('.btn-locate').addEventListener('click', () => spotlightWord(m.wordIndex));
      card.querySelector('.btn-listen').addEventListener('click', () => playAyahAudio(m.globalAyah, m.ayahNum));
      frag.appendChild(card);
    }

    list.innerHTML = '';
    list.appendChild(frag);
  }

  function spotlightWord(idx) {
    const node = el(`qword-${idx}`);
    if (!node) return;
    node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    node.classList.add('spotlight');
    setTimeout(() => node.classList.remove('spotlight'), 2200);
  }

  // ---- Qari Audio Player (Alafasy via Islamic Network CDN) ----
  function playAyahAudio(globalAyah, ayahNum) {
    if (!globalAyah) return;
    if (state.qariAudio) {
      state.qariAudio.pause();
      state.qariAudio = null;
    }
    const url = `https://cdn.islamic.network/quran/audio/128/ar.alafasy/${globalAyah}.mp3`;
    const audio = new Audio(url);
    state.qariAudio = audio;
    el('statusText').textContent = `${t('playingAudio')} (${t('ayahLabel')} ${ayahNum})`;
    audio.play().catch(() => {
      showNotice(t('audioError'), true);
    });
    audio.addEventListener('ended', () => {
      if (!state.isRecording) {
        el('statusText').textContent = state.hasChecked ? t('checkedStatus') : t('idleStatus');
      }
    });
  }

  // ---- Web Speech API Live Microphone ----
  const SpeechRecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition;

  async function startAudioMeter() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      state.audioStream = stream;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      state.audioCtx = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const bars = el('audioMeter').querySelectorAll('span');

      function tick() {
        if (!state.isRecording) return;
        analyser.getByteFrequencyData(data);
        bars.forEach((b, idx) => {
          const val = data[idx * 2] || 0;
          const h = Math.max(4, Math.round((val / 255) * 18));
          b.style.height = h + 'px';
        });
        state.meterRaf = requestAnimationFrame(tick);
      }
      tick();
    } catch (_) {
      // Meter is optional visual feedback; SpeechRecognition handles permission error
    }
  }

  function stopAudioMeter() {
    if (state.meterRaf) cancelAnimationFrame(state.meterRaf);
    state.meterRaf = null;
    if (state.audioStream) {
      state.audioStream.getTracks().forEach((tr) => tr.stop());
      state.audioStream = null;
    }
    if (state.audioCtx) {
      state.audioCtx.close().catch(() => {});
      state.audioCtx = null;
    }
    el('audioMeter')
      .querySelectorAll('span')
      .forEach((b) => (b.style.height = '4px'));
  }

  function startRecording() {
    showNotice('');
    if (!SpeechRecognitionCtor) {
      showNotice(t('micUnsupported'), false);
      return;
    }

    state.finalTranscript = '';
    state.interimTranscript = '';
    state.lastResult = null;
    state.hasChecked = false;
    state.isRecording = true;

    el('btnRecord').className = 'btn btn-danger';
    el('txtBtnRecord').textContent = t('btnStopRecite');
    el('statusDot').className = 'status-dot listening';
    el('statusText').textContent = t('listeningStatus');
    updateTranscriptBox();
    renderMushaf();

    const recognition = new SpeechRecognitionCtor();
    recognition.lang = 'ar-SA';
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          state.finalTranscript += (state.finalTranscript ? ' ' : '') + transcript.trim();
        } else {
          interim += transcript;
        }
      }
      state.interimTranscript = interim.trim();
      updateTranscriptBox();

      const combined = (state.finalTranscript + ' ' + state.interimTranscript).trim();
      if (combined) {
        evaluateText(combined, false);
      }
    };

    recognition.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        showNotice(t('micDenied'), true);
        stopRecording(true);
      } else if (event.error === 'no-speech') {
        // Ignore brief silence; auto-restart handles continuity
      }
    };

    recognition.onend = () => {
      // Automatically keep listening if user hasn't clicked Stop yet
      if (state.isRecording) {
        try {
          recognition.start();
        } catch (_) {}
      }
    };

    state.recognition = recognition;
    try {
      recognition.start();
      startAudioMeter();
    } catch (err) {
      showNotice(t('micDenied'), true);
      stopRecording(true);
    }
  }

  function stopRecording(skipEvaluate) {
    const wasRecording = state.isRecording;
    state.isRecording = false;
    if (state.recognition) {
      try {
        state.recognition.onend = null;
        state.recognition.stop();
      } catch (_) {}
      state.recognition = null;
    }
    stopAudioMeter();

    el('btnRecord').className = 'btn btn-primary';
    el('txtBtnRecord').textContent = t('btnStartRecite');

    const combined = (state.finalTranscript + ' ' + state.interimTranscript).trim();
    if (wasRecording && !skipEvaluate && combined) {
      el('manualInput').value = combined;
      evaluateText(combined, true);
    } else if (!state.hasChecked) {
      el('statusDot').className = 'status-dot';
      el('statusText').textContent = t('idleStatus');
    }
  }

  // ---- Interactive Error Demo Simulator ----
  function runDemo() {
    stopRecording(true);
    rebuildTokens();
    const toks = state.expectedTokens.map((w) => w.norm);
    if (toks.length < 4) return;

    // Build a realistic recitation with 3 clear mistakes:
    // 1. Skip a word near the start
    // 2. Substitute a word in the middle
    // 3. Add one extra word
    const demoWords = toks.slice();
    const skipIdx = Math.min(2, demoWords.length - 2);
    const subIdx = Math.min(Math.floor(demoWords.length / 2), demoWords.length - 1);
    const substitute = demoWords[subIdx] === 'العظيم' ? 'الكريم' : 'العظيم';
    demoWords[subIdx] = substitute;
    demoWords.splice(Math.min(demoWords.length, 4), 0, 'يا');
    demoWords.splice(skipIdx, 1);

    const demoText = demoWords.join(' ');
    state.finalTranscript = demoText;
    state.interimTranscript = '';
    el('manualInput').value = demoText;
    updateTranscriptBox();
    showNotice(t('demoLoaded'), false);
    evaluateText(demoText, true);
  }

  // ---- Reset Session ----
  function resetSession() {
    stopRecording(true);
    showNotice('');
    state.finalTranscript = '';
    state.interimTranscript = '';
    state.lastResult = null;
    state.hasChecked = false;
    state.revealedPeek.clear();
    el('manualInput').value = '';
    el('statusDot').className = 'status-dot';
    el('statusText').textContent = t('idleStatus');
    rebuildTokens();
    updateTranscriptBox();
    renderMushaf();
    renderMistakesAndStats();
  }

  // ---- Local Practice History ----
  function loadHistory() {
    try {
      return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    } catch (_) {
      return [];
    }
  }

  function saveToHistory(res) {
    if (!res || res.stats.evaluated === 0) return;
    const s = getSurah(state.surahId);
    const items = loadHistory();
    items.unshift({
      surahId: state.surahId,
      surahAr: s ? cleanSurahAr(s.ar) : '',
      surahEn: s ? s.en : '',
      from: state.fromAyah,
      to: state.toAyah,
      accuracy: res.stats.accuracy,
      mistakes: res.mistakes.length,
      date: new Date().toISOString().slice(0, 10),
    });
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, 15)));
    } catch (_) {}
    renderHistory();
  }

  function renderHistory() {
    const container = el('historyList');
    const items = loadHistory();
    if (!items.length) {
      container.innerHTML = `<div style="font-size:12.5px;color:var(--muted);padding:4px 0;">${escapeHtml(t('historyEmpty'))}</div>`;
      return;
    }
    container.innerHTML = items
      .map(
        (it) => `
      <div class="history-item">
        <span>
          <strong>${escapeHtml(state.lang === 'ur' ? it.surahAr : it.surahEn)}</strong>
          (${it.from}–${it.to})
          <span style="color:var(--muted);font-size:11px;">· ${escapeHtml(it.date)}</span>
        </span>
        <span class="history-score">${it.accuracy}%</span>
      </div>`
      )
      .join('');
  }

  // ---- Mobile Sidebar Helpers ----
  function openMobileSidebar() {
    el('surahSidebar').classList.add('open');
    el('sidebarBackdrop').classList.add('visible');
  }
  function closeMobileSidebar() {
    el('surahSidebar').classList.remove('open');
    el('sidebarBackdrop').classList.remove('visible');
  }

  // ---- Event Wiring ----
  function wireEvents() {
    el('btnLang').addEventListener('click', () => {
      state.lang = state.lang === 'ur' ? 'en' : 'ur';
      savePrefs();
      applyLanguage();
    });

    el('btnTheme').addEventListener('click', () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      savePrefs();
      applyTheme();
    });

    el('btnMobileMenu').addEventListener('click', openMobileSidebar);
    el('btnCloseSidebar').addEventListener('click', closeMobileSidebar);
    el('sidebarBackdrop').addEventListener('click', closeMobileSidebar);

    el('surahSearch').addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      renderSurahList();
    });

    document.querySelectorAll('.filter-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.filter-tab').forEach((x) => x.classList.remove('active'));
        tab.classList.add('active');
        state.filterType = tab.dataset.filter;
        renderSurahList();
      });
    });

    el('fromAyahSelect').addEventListener('change', (e) => {
      state.fromAyah = Number(e.target.value);
      if (state.toAyah < state.fromAyah) {
        state.toAyah = state.fromAyah;
        el('toAyahSelect').value = String(state.toAyah);
      }
      renderSurahHeader();
      resetSession();
    });

    el('toAyahSelect').addEventListener('change', (e) => {
      state.toAyah = Number(e.target.value);
      if (state.fromAyah > state.toAyah) {
        state.fromAyah = state.toAyah;
        el('fromAyahSelect').value = String(state.fromAyah);
      }
      renderSurahHeader();
      resetSession();
    });

    el('btnRecord').addEventListener('click', () => {
      if (state.isRecording) stopRecording(false);
      else startRecording();
    });

    el('btnReset').addEventListener('click', resetSession);
    el('btnDemo').addEventListener('click', runDemo);

    el('btnHideMode').addEventListener('click', () => {
      state.hifzMode = !state.hifzMode;
      el('btnHideMode').classList.toggle('btn-soft-active', state.hifzMode);
      el('txtBtnHide').textContent = state.hifzMode ? t('btnShowMode') : t('btnHideMode');
      renderMushaf();
    });

    el('scriptUthmani').addEventListener('click', () => {
      state.scriptMode = 'uthmani';
      el('scriptUthmani').classList.add('active');
      el('scriptSimple').classList.remove('active');
      savePrefs();
      rebuildTokens();
      if (state.hasChecked && state.finalTranscript) evaluateText(state.finalTranscript, true);
      else renderMushaf();
    });

    el('scriptSimple').addEventListener('click', () => {
      state.scriptMode = 'simple';
      el('scriptSimple').classList.add('active');
      el('scriptUthmani').classList.remove('active');
      savePrefs();
      rebuildTokens();
      if (state.hasChecked && state.finalTranscript) evaluateText(state.finalTranscript, true);
      else renderMushaf();
    });

    el('strictFlex').addEventListener('click', () => {
      state.strictness = 'flexible';
      el('strictFlex').classList.add('active');
      el('strictStrict').classList.remove('active');
      savePrefs();
      if (state.hasChecked && state.finalTranscript) evaluateText(state.finalTranscript, true);
    });

    el('strictStrict').addEventListener('click', () => {
      state.strictness = 'strict';
      el('strictStrict').classList.add('active');
      el('strictFlex').classList.remove('active');
      savePrefs();
      if (state.hasChecked && state.finalTranscript) evaluateText(state.finalTranscript, true);
    });

    el('fontDown').addEventListener('click', () => {
      state.fontSize = Math.max(22, state.fontSize - 3);
      savePrefs();
      applyFontSize();
    });

    el('fontUp').addEventListener('click', () => {
      state.fontSize = Math.min(48, state.fontSize + 3);
      savePrefs();
      applyFontSize();
    });

    el('btnManualCheck').addEventListener('click', () => {
      const txt = el('manualInput').value.trim();
      if (!txt) return;
      stopRecording(true);
      showNotice('');
      state.finalTranscript = txt;
      state.interimTranscript = '';
      updateTranscriptBox();
      evaluateText(txt, true);
    });

    el('btnClearHistory').addEventListener('click', () => {
      try {
        localStorage.removeItem(HISTORY_KEY);
      } catch (_) {}
      renderHistory();
    });

    // Help Modal
    el('btnHelp').addEventListener('click', () => el('helpModal').classList.add('visible'));
    el('btnCloseHelp').addEventListener('click', () => el('helpModal').classList.remove('visible'));
    el('btnCloseHelpBottom').addEventListener('click', () => el('helpModal').classList.remove('visible'));
    el('helpModal').addEventListener('click', (e) => {
      if (e.target === el('helpModal')) el('helpModal').classList.remove('visible');
    });
  }

  // ---- Init ----
  function init() {
    if (!QURAN.length) {
      showNotice('Quran dataset failed to load. Please ensure data/quran_data.js is present.', true);
      return;
    }

    applyTheme();
    applyFontSize();
    el('scriptUthmani').classList.toggle('active', state.scriptMode === 'uthmani');
    el('scriptSimple').classList.toggle('active', state.scriptMode === 'simple');
    el('strictFlex').classList.toggle('active', state.strictness === 'flexible');
    el('strictStrict').classList.toggle('active', state.strictness === 'strict');

    const s = getSurah(state.surahId);
    populateRangeSelects(s);
    rebuildTokens();
    wireEvents();
    applyLanguage();
    renderMushaf();
    setupPWA();
  }

  // ---- PWA Install & Offline Service Worker ----
  let deferredInstallPrompt = null;

  function setupPWA() {
    const installBtn = el('btnInstall');
    if (installBtn) {
      window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferredInstallPrompt = e;
        installBtn.style.display = 'inline-flex';
      });

      installBtn.addEventListener('click', async () => {
        if (!deferredInstallPrompt) return;
        deferredInstallPrompt.prompt();
        try {
          await deferredInstallPrompt.userChoice;
        } catch (_) {}
        deferredInstallPrompt = null;
        installBtn.style.display = 'none';
      });

      window.addEventListener('appinstalled', () => {
        deferredInstallPrompt = null;
        installBtn.style.display = 'none';
      });
    }

    if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
