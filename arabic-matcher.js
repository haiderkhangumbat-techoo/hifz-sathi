/**
 * Hifz Sathi — Arabic Normalization & Quran Recitation Mistake Detection Engine
 * Works in both Browser (window.QuranMatcher) and Node.js (module.exports).
 */
(function (global) {
  'use strict';

  // Standalone waqf / pause / ornamental Quranic signs to skip as recitable tokens
  const WAQF_ONLY_REGEX = /^[\u06D6-\u06ED\u06DE\u06E9\s]+$/;

  // All harakaat, diacritics, maddah, sukun, small signs, tatweel, BOM
  const DIACRITICS_REGEX = /[\uFEFF\u0640\u064B-\u065F\u0670\u06D6-\u06ED]/g;

  // Common ASR / phonetic Arabic letter equivalence groups for fuzzy pronunciation hints
  const PHONETIC_GROUPS = [
    ['ت', 'ط'],
    ['س', 'ص', 'ث'],
    ['ذ', 'ز', 'ظ', 'ض'],
    ['د', 'ض'],
    ['ح', 'ه'],
    ['ق', 'ك'],
    ['ا', 'ع'],
  ];

  const PHONETIC_MAP = {};
  PHONETIC_GROUPS.forEach((group, idx) => {
    group.forEach((ch) => {
      if (!PHONETIC_MAP[ch]) PHONETIC_MAP[ch] = new Set();
      PHONETIC_MAP[ch].add(idx);
    });
  });

  function arePhoneticallyClose(c1, c2) {
    if (c1 === c2) return true;
    const s1 = PHONETIC_MAP[c1];
    const s2 = PHONETIC_MAP[c2];
    if (!s1 || !s2) return false;
    for (const g of s1) {
      if (s2.has(g)) return true;
    }
    return false;
  }

  /**
   * Normalize a single Arabic word for reliable Quran comparison against ASR output.
   */
  function normalizeArabic(text) {
    if (!text) return '';
    return String(text)
      .replace(/[\uFEFF]/g, '')
      // Remove punctuation & Latin/digits noise
      .replace(/[.,!?;:،؛؟"'\(\)\[\]\{\}\-–—_/\\0-9٠-٩]/g, '')
      // Normalize Alef variants (including Alef Wasla ٱ) BEFORE stripping diacritics
      .replace(/[أإآٱٲٳ]/g, 'ا')
      // Normalize Hamza carriers
      .replace(/ؤ/g, 'و')
      .replace(/[ئء]/g, 'ي')
      // Normalize Ta Marbuta & Alef Maksura
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      // Normalize Persian/Urdu keyboard variants if user types manually
      .replace(/ی/g, 'ي')
      .replace(/ک/g, 'ك')
      .replace(/ہ/g, 'ه')
      .replace(/ھ/g, 'ه')
      // Strip diacritics, tatweel, dagger alef, waqf marks
      .replace(DIACRITICS_REGEX, '')
      // Collapse stray standalone alef after lam/ya in Uthmani spellings
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Create a secondary "skeleton" form ignoring optional long alefs (e.g. الرحمن vs الرحمان, مالك vs ملك, هذا vs هاذا, ياأيها vs يايها)
   */
  function skeletonizeArabic(norm) {
    if (!norm) return '';
    // Keep leading alef, remove internal alefs & double letters (shadda/asr variance)
    let out = norm[0];
    for (let i = 1; i < norm.length; i++) {
      const ch = norm[i];
      if (ch === 'ا' && i < norm.length - 1) continue;
      if (ch === 'ي' && norm[i - 1] === 'ي') continue;
      if (ch === 'و' && norm[i - 1] === 'و') continue;
      out += ch;
    }
    return out;
  }

  /**
   * Tokenize an array of Ayah objects into display + comparison word entries.
   * Attaches standalone waqf marks visually to the previous word.
   */
  function tokenizeAyahs(ayahs, scriptMode) {
    const tokens = [];
    for (const ayah of ayahs) {
      const rawText = scriptMode === 'simple' && ayah.c ? ayah.c : ayah.u;
      const parts = rawText.replace(/\uFEFF/g, '').trim().split(/\s+/).filter(Boolean);
      let wordIdxInAyah = 0;

      for (const part of parts) {
        if (WAQF_ONLY_REGEX.test(part)) {
          // Attach pause sign visually to the preceding word in the same ayah
          if (tokens.length > 0 && tokens[tokens.length - 1].ayahNum === ayah.n) {
            tokens[tokens.length - 1].waqf =
              (tokens[tokens.length - 1].waqf ? tokens[tokens.length - 1].waqf + ' ' : '') + part;
          }
          continue;
        }
        const norm = normalizeArabic(part);
        if (!norm) continue;

        tokens.push({
          index: tokens.length,
          ayahNum: ayah.n,
          globalAyah: ayah.g,
          wordInAyah: wordIdxInAyah++,
          display: part,
          waqf: '',
          norm,
          skel: skeletonizeArabic(norm),
        });
      }
    }
    return tokens;
  }

  /**
   * Tokenize raw spoken/typed Arabic text.
   */
  function tokenizeInput(rawText) {
    if (!rawText) return [];
    const cleaned = String(rawText)
      .replace(/\uFEFF/g, '')
      .replace(/[.,!?;:،؛؟"'\(\)\[\]\{\}\-–—_/\\]/g, ' ');
    const parts = cleaned.split(/\s+/).filter(Boolean);
    const out = [];
    for (const p of parts) {
      const norm = normalizeArabic(p);
      if (!norm) continue;
      out.push({
        index: out.length,
        display: p,
        norm,
        skel: skeletonizeArabic(norm),
      });
    }
    return out;
  }

  /**
   * Strip optional Ta'awwuz and Bismillah spoken before a non-Fatihah/non-Tawbah Surah.
   */
  function stripLeadingFormula(spokenTokens, surahId, startsAtFirstAyah) {
    if (!spokenTokens.length) return spokenTokens;
    let i = 0;

    // Optional Ta'awwuz: اعوذ بالله من الشيطان الرجيم
    const TAAWWUZ = ['اعوذ', 'بالله', 'من', 'الشيطان', 'الرجيم'];
    if (spokenTokens.length >= 5) {
      let match = true;
      for (let k = 0; k < 5; k++) {
        if (charSimilarity(spokenTokens[k].skel, skeletonizeArabic(TAAWWUZ[k])) < 0.7) {
          match = false;
          break;
        }
      }
      if (match) i = 5;
    }

    // Optional Bismillah before Surahs 2..114 (except 9) when starting at Ayah 1
    if (surahId !== 1 && surahId !== 9 && startsAtFirstAyah) {
      const BISMILLAH = ['بسم', 'الله', 'الرحمن', 'الرحيم'];
      if (spokenTokens.length - i >= 4) {
        let match = true;
        for (let k = 0; k < 4; k++) {
          if (charSimilarity(spokenTokens[i + k].skel, skeletonizeArabic(BISMILLAH[k])) < 0.7) {
            match = false;
            break;
          }
        }
        if (match) i += 4;
      }
    }

    return i > 0 ? spokenTokens.slice(i) : spokenTokens;
  }

  /**
   * Weighted character-level edit distance (lower cost for phonetic siblings like ض/ظ, ص/س).
   */
  function charDistance(a, b) {
    if (a === b) return 0;
    const m = a.length;
    const n = b.length;
    if (!m) return n;
    if (!n) return m;

    const dp = new Array(m + 1);
    for (let i = 0; i <= m; i++) {
      dp[i] = new Array(n + 1);
      dp[i][0] = i;
    }
    for (let j = 0; j <= n; j++) dp[0][j] = j;

    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        if (a[i - 1] === b[j - 1]) {
          dp[i][j] = dp[i - 1][j - 1];
        } else {
          const subCost = arePhoneticallyClose(a[i - 1], b[j - 1]) ? 0.45 : 1.0;
          dp[i][j] = Math.min(
            dp[i - 1][j] + 1,
            dp[i][j - 1] + 1,
            dp[i - 1][j - 1] + subCost
          );
        }
      }
    }
    return dp[m][n];
  }

  function charSimilarity(a, b) {
    if (!a && !b) return 1;
    if (!a || !b) return 0;
    if (a === b) return 1;
    const maxLen = Math.max(a.length, b.length);
    return Math.max(0, 1 - charDistance(a, b) / maxLen);
  }

  /**
   * Compare a normalized expected word against a spoken word.
   * Returns { kind: 'exact' | 'close' | 'mismatch', score: 0..1 }
   */
  function compareWords(expectedNorm, spokenNorm, strictness) {
    if (expectedNorm === spokenNorm) return { kind: 'exact', score: 1 };

    const expSkel = skeletonizeArabic(expectedNorm);
    const spkSkel = skeletonizeArabic(spokenNorm);
    if (expSkel === spkSkel) {
      // e.g. الرحمن vs الرحمان, ياأيها vs يايها, ملك vs مالك
      return { kind: 'exact', score: 0.98 };
    }

    // Handle leading hamza/alef differences in ASR (e.g., اهدنا vs هدنا or والعصر vs العصر? No, keep و strict!)
    const sim = Math.max(
      charSimilarity(expectedNorm, spokenNorm),
      charSimilarity(expSkel, spkSkel)
    );

    if (strictness === 'strict') {
      if (sim >= 0.85 && Math.min(expSkel.length, spkSkel.length) >= 4) {
        return { kind: 'close', score: sim };
      }
      return { kind: 'mismatch', score: sim };
    }

    // Flexible mode (default): forgiving for typical ASR Arabic speech quirks
    const minLen = Math.min(expSkel.length, spkSkel.length);
    if (sim >= 0.78 && minLen >= 3) {
      return { kind: 'exact', score: sim };
    }
    if (sim >= 0.62 && minLen >= 3) {
      return { kind: 'close', score: sim };
    }
    return { kind: 'mismatch', score: sim };
  }

  /**
   * Align expected target Quran word tokens against spoken word tokens.
   * Uses DP (Needleman-Wunsch style) supporting:
   *  - 1-to-1 match / substitution
   *  - 2-to-1 and 1-to-2 merges (handles Uthmani ياأيها ↔ يا أيها, يابني ↔ يا بني)
   *  - Missed (skipped) words
   *  - Extra spoken words
   *  - Live mode: stops penalizing remaining unrecited words at the end of expected tokens!
   */
  function alignRecitation(expectedTokens, rawSpokenText, options = {}) {
    const strictness = options.strictness || 'flexible';
    const isFinal = options.isFinal !== false; // false during live streaming
    const surahId = options.surahId || 1;
    const startsAtFirstAyah = options.startsAtFirstAyah !== false;

    let spokenTokens = tokenizeInput(rawSpokenText);
    spokenTokens = stripLeadingFormula(spokenTokens, surahId, startsAtFirstAyah);

    const N = expectedTokens.length;
    const M = spokenTokens.length;

    const results = expectedTokens.map((t) => ({
      ...t,
      status: 'pending', // 'pending' | 'correct' | 'close' | 'substituted' | 'missed' | 'out_of_order'
      heard: '',
      similarity: 0,
    }));

    if (M === 0 || N === 0) {
      return {
        words: results,
        spokenTokens,
        mistakes: [],
        extras: [],
        stats: {
          totalExpected: N,
          evaluated: 0,
          correct: 0,
          close: 0,
          substituted: 0,
          missed: 0,
          extra: 0,
          outOfOrder: 0,
          accuracy: 0,
        },
        lastMatchedIndex: -1,
      };
    }

    // Score constants (higher is better)
    const MATCH_SCORE = 3.0;
    const CLOSE_SCORE = 2.0;
    const SUB_PENALTY = -1.6;
    const GAP_EXP_PENALTY = -1.9; // skipped expected word
    const GAP_SPK_PENALTY = -1.5; // extra spoken word
    const MERGE_BONUS = -0.1; // tiny tie-breaker so exact 1-to-1 wins over merges

    // Backpointer codes:
    // 1: 1-to-1 diag, 2: skip expected (missed), 3: skip spoken (extra),
    // 4: 1 expected <- 2 spoken (merge spoken), 5: 2 expected <- 1 spoken (split spoken)
    const dp = Array.from({ length: N + 1 }, () => new Float64Array(M + 1));
    const bt = Array.from({ length: N + 1 }, () => new Uint8Array(M + 1));

    for (let i = 1; i <= N; i++) {
      dp[i][0] = dp[i - 1][0] + GAP_EXP_PENALTY;
      bt[i][0] = 2;
    }
    for (let j = 1; j <= M; j++) {
      dp[0][j] = dp[0][j - 1] + GAP_SPK_PENALTY;
      bt[0][j] = 3;
    }

    for (let i = 1; i <= N; i++) {
      const exp = expectedTokens[i - 1];
      for (let j = 1; j <= M; j++) {
        const spk = spokenTokens[j - 1];

        // 1. 1-to-1 comparison
        const cmp = compareWords(exp.norm, spk.norm, strictness);
        const diagAdd =
          cmp.kind === 'exact'
            ? MATCH_SCORE * cmp.score
            : cmp.kind === 'close'
            ? CLOSE_SCORE * cmp.score
            : SUB_PENALTY;
        let best = dp[i - 1][j - 1] + diagAdd;
        let dir = 1;

        // 2. Skip expected word (missed)
        const skipExp = dp[i - 1][j] + GAP_EXP_PENALTY;
        if (skipExp > best) {
          best = skipExp;
          dir = 2;
        }

        // 3. Skip spoken word (extra)
        const skipSpk = dp[i][j - 1] + GAP_SPK_PENALTY;
        if (skipSpk > best) {
          best = skipSpk;
          dir = 3;
        }

        // 4. 1 expected word matches 2 spoken words joined (e.g., يَٰٓأَيُّهَا ↔ يا أيها)
        // Restricted to exact/skeleton matches so skipped short words (like رب) are never swallowed!
        if (j >= 2) {
          const joinedSpk = spokenTokens[j - 2].norm + spokenTokens[j - 1].norm;
          const mCmp = compareWords(exp.norm, joinedSpk, 'strict');
          if (mCmp.kind === 'exact' && mCmp.score >= 0.95) {
            const val = dp[i - 1][j - 2] + MATCH_SCORE * mCmp.score + MERGE_BONUS;
            if (val > best) {
              best = val;
              dir = 4;
            }
          }
        }

        // 5. 2 expected words match 1 spoken word joined
        if (i >= 2) {
          const joinedExp = expectedTokens[i - 2].norm + exp.norm;
          const sCmp = compareWords(joinedExp, spk.norm, 'strict');
          if (sCmp.kind === 'exact' && sCmp.score >= 0.95) {
            const val = dp[i - 2][j - 1] + MATCH_SCORE * sCmp.score + MERGE_BONUS;
            if (val > best) {
              best = val;
              dir = 5;
            }
          }
        }

        dp[i][j] = best;
        bt[i][j] = dir;
      }
    }

    // In live mode (or partial recitation), find the best endpoint i* <= N that consumes ALL M spoken words
    // so unrecited remaining words at the end stay 'pending' instead of being flagged 'missed'!
    let endI = N;
    if (!isFinal) {
      let bestEndScore = -Infinity;
      for (let i = 1; i <= N; i++) {
        if (dp[i][M] > bestEndScore) {
          bestEndScore = dp[i][M];
          endI = i;
        }
      }
    }

    // Backtrack
    const extras = [];
    const missedIndices = [];
    let i = endI;
    let j = M;
    let lastMatchedIndex = -1;

    while (i > 0 || j > 0) {
      const dir = bt[i][j];
      if (i > 0 && j > 0 && dir === 1) {
        const exp = expectedTokens[i - 1];
        const spk = spokenTokens[j - 1];
        const cmp = compareWords(exp.norm, spk.norm, strictness);
        results[i - 1].heard = spk.display;
        results[i - 1].similarity = cmp.score;
        if (cmp.kind === 'exact') {
          results[i - 1].status = 'correct';
        } else if (cmp.kind === 'close') {
          results[i - 1].status = 'close';
        } else {
          results[i - 1].status = 'substituted';
        }
        if (lastMatchedIndex === -1 && (cmp.kind === 'exact' || cmp.kind === 'close')) {
          lastMatchedIndex = i - 1;
        }
        i--;
        j--;
      } else if (i > 0 && j >= 2 && dir === 4) {
        const exp = expectedTokens[i - 1];
        const combined = spokenTokens[j - 2].display + ' ' + spokenTokens[j - 1].display;
        const cmp = compareWords(exp.norm, spokenTokens[j - 2].norm + spokenTokens[j - 1].norm, strictness);
        results[i - 1].heard = combined;
        results[i - 1].similarity = cmp.score;
        results[i - 1].status = cmp.kind === 'close' ? 'close' : 'correct';
        if (lastMatchedIndex === -1) lastMatchedIndex = i - 1;
        i--;
        j -= 2;
      } else if (i >= 2 && j > 0 && dir === 5) {
        const spk = spokenTokens[j - 1];
        const cmp = compareWords(expectedTokens[i - 2].norm + expectedTokens[i - 1].norm, spk.norm, strictness);
        results[i - 1].heard = spk.display;
        results[i - 2].heard = spk.display;
        results[i - 1].status = cmp.kind === 'close' ? 'close' : 'correct';
        results[i - 2].status = cmp.kind === 'close' ? 'close' : 'correct';
        results[i - 1].similarity = cmp.score;
        results[i - 2].similarity = cmp.score;
        if (lastMatchedIndex === -1) lastMatchedIndex = i - 1;
        i -= 2;
        j--;
      } else if (i > 0 && (j === 0 || dir === 2)) {
        results[i - 1].status = 'missed';
        missedIndices.push(i - 1);
        i--;
      } else if (j > 0 && (i === 0 || dir === 3)) {
        extras.push({
          heard: spokenTokens[j - 1].display,
          norm: spokenTokens[j - 1].norm,
          afterIndex: i - 1,
          ayahNum: i > 0 ? expectedTokens[i - 1].ayahNum : expectedTokens[0].ayahNum,
        });
        j--;
      } else {
        break;
      }
    }

    extras.reverse();

    // Detect out-of-order (transposed/swapped) words:
    // If an extra spoken word matches a nearby missed expected word, tag both as out_of_order!
    const usedExtras = new Set();
    let outOfOrder = 0;
    for (const mIdx of missedIndices) {
      const mTok = results[mIdx];
      for (let eIdx = 0; eIdx < extras.length; eIdx++) {
        if (usedExtras.has(eIdx)) continue;
        const ex = extras[eIdx];
        if (Math.abs(ex.afterIndex - mIdx) <= 6) {
          const cmp = compareWords(mTok.norm, ex.norm, strictness);
          if (cmp.kind === 'exact' || cmp.kind === 'close') {
            mTok.status = 'out_of_order';
            mTok.heard = ex.heard;
            usedExtras.add(eIdx);
            outOfOrder++;
            break;
          }
        }
      }
    }

    const filteredExtras = extras.filter((_, idx) => !usedExtras.has(idx));

    // Also detect directly swapped word pairs (e.g., يلد ↔ يولد) within a 6-word window
    const errIndices = [];
    for (let k = 0; k < results.length; k++) {
      if (results[k].status === 'substituted' || results[k].status === 'close') {
        errIndices.push(k);
      }
    }
    for (let a = 0; a < errIndices.length; a++) {
      const idxA = errIndices[a];
      if (results[idxA].status === 'out_of_order') continue;
      for (let b = a + 1; b < errIndices.length; b++) {
        const idxB = errIndices[b];
        if (idxB - idxA > 6) break;
        if (results[idxB].status === 'out_of_order') continue;
        const heardANorm = normalizeArabic(results[idxA].heard);
        const heardBNorm = normalizeArabic(results[idxB].heard);
        if (
          heardANorm &&
          heardBNorm &&
          compareWords(results[idxB].norm, heardANorm, strictness).kind === 'exact' &&
          compareWords(results[idxA].norm, heardBNorm, strictness).kind === 'exact'
        ) {
          results[idxA].status = 'out_of_order';
          results[idxB].status = 'out_of_order';
          outOfOrder += 2;
          break;
        }
      }
    }

    // Build structured mistakes list in reading order
    const mistakes = [];
    for (const w of results) {
      if (
        w.status === 'substituted' ||
        w.status === 'missed' ||
        w.status === 'close' ||
        w.status === 'out_of_order'
      ) {
        mistakes.push({
          type: w.status,
          wordIndex: w.index,
          ayahNum: w.ayahNum,
          globalAyah: w.globalAyah,
          expected: w.display,
          heard: w.heard || '',
        });
      }
    }
    for (const ex of filteredExtras) {
      mistakes.push({
        type: 'extra',
        wordIndex: Math.max(0, ex.afterIndex),
        ayahNum: ex.ayahNum,
        globalAyah: expectedTokens[Math.max(0, ex.afterIndex)].globalAyah,
        expected: '',
        heard: ex.heard,
      });
    }
    mistakes.sort((a, b) => a.wordIndex - b.wordIndex);

    // Compute stats
    let correct = 0;
    let close = 0;
    let substituted = 0;
    let missed = 0;
    let evaluated = 0;

    for (const w of results) {
      if (w.status === 'pending') continue;
      evaluated++;
      if (w.status === 'correct') correct++;
      else if (w.status === 'close') close++;
      else if (w.status === 'substituted') substituted++;
      else if (w.status === 'missed') missed++;
    }

    const totalPenaltyBase = Math.max(evaluated, 1);
    const weightedScore = correct + close * 0.85;
    const extraPenalty = filteredExtras.length * 0.25;
    const accuracy =
      evaluated === 0
        ? 0
        : Math.max(0, Math.min(100, Math.round(((weightedScore - extraPenalty) / totalPenaltyBase) * 100)));

    return {
      words: results,
      spokenTokens,
      mistakes,
      extras: filteredExtras,
      stats: {
        totalExpected: N,
        evaluated,
        correct,
        close,
        substituted,
        missed,
        extra: filteredExtras.length,
        outOfOrder,
        accuracy,
      },
      lastMatchedIndex,
    };
  }

  const API = {
    normalizeArabic,
    skeletonizeArabic,
    tokenizeAyahs,
    tokenizeInput,
    stripLeadingFormula,
    compareWords,
    alignRecitation,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = API;
  } else {
    global.QuranMatcher = API;
  }
})(typeof window !== 'undefined' ? window : globalThis);
