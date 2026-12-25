const fs = require('fs');
const path = require('path');
const assert = require('assert');
const M = require('./arabic-matcher.js');

const quran = JSON.parse(fs.readFileSync(path.join(__dirname, 'data/quran.json'), 'utf8'));

function getSurah(id) {
  return quran.find((s) => s.id === id);
}

let passed = 0;
function test(name, fn) {
  fn();
  console.log('✓', name);
  passed++;
}

test('Exact recitation of Surah Al-Fatihah with plain Arabic (no diacritics)', () => {
  const s = getSurah(1);
  const tokens = M.tokenizeAyahs(s.ayahs, 'uthmani');
  const spoken =
    'بسم الله الرحمن الرحيم الحمد لله رب العالمين الرحمن الرحيم مالك يوم الدين إياك نعبد وإياك نستعين اهدنا الصراط المستقيم صراط الذين أنعمت عليهم غير المغضوب عليهم ولا الضالين';
  const res = M.alignRecitation(tokens, spoken, { surahId: 1, startsAtFirstAyah: true, isFinal: true });
  assert.strictEqual(res.mistakes.length, 0, 'Expected 0 mistakes, got: ' + JSON.stringify(res.mistakes));
  assert.strictEqual(res.stats.accuracy, 100);
});

test('Surah Al-Ikhlas WITH leading Ta-awwuz and Bismillah', () => {
  const s = getSurah(112);
  const tokens = M.tokenizeAyahs(s.ayahs, 'uthmani');
  const spoken =
    'أعوذ بالله من الشيطان الرجيم بسم الله الرحمن الرحيم قل هو الله أحد الله الصمد لم يلد ولم يولد ولم يكن له كفوا أحد';
  const res = M.alignRecitation(tokens, spoken, { surahId: 112, startsAtFirstAyah: true, isFinal: true });
  assert.strictEqual(res.mistakes.length, 0, 'Expected 0 mistakes, got: ' + JSON.stringify(res.mistakes));
  assert.strictEqual(res.stats.accuracy, 100);
});

test('Detects substituted word, missed word, and extra word in Surah Al-Fatihah', () => {
  const s = getSurah(1);
  const tokens = M.tokenizeAyahs(s.ayahs, 'uthmani');
  // Misses "رب", substitutes "المستقيم" -> "العظيم", adds extra "يا" before "إياك"
  const spoken =
    'بسم الله الرحمن الرحيم الحمد لله العالمين الرحمن الرحيم مالك يوم الدين يا إياك نعبد وإياك نستعين اهدنا الصراط العظيم صراط الذين أنعمت عليهم غير المغضوب عليهم ولا الضالين';
  const res = M.alignRecitation(tokens, spoken, { surahId: 1, startsAtFirstAyah: true, isFinal: true });
  const types = res.mistakes.map((m) => m.type);
  assert(types.includes('missed'), 'Should detect missed word');
  assert(types.includes('substituted'), 'Should detect substituted word');
  assert(types.includes('extra'), 'Should detect extra word');
  const missed = res.mistakes.find((m) => m.type === 'missed');
  assert.strictEqual(missed.ayahNum, 2, 'Missed رب should be in ayah 2');
  const sub = res.mistakes.find((m) => m.type === 'substituted');
  assert.strictEqual(sub.ayahNum, 6, 'Substituted المستقيم should be in ayah 6');
});

test('Uthmani joined word يَٰٓأَيُّهَا matches spoken split يا أيها (Surah Al-Kafirun 109)', () => {
  const s = getSurah(109);
  const tokens = M.tokenizeAyahs(s.ayahs, 'uthmani');
  const spoken =
    'قل يا أيها الكافرون لا أعبد ما تعبدون ولا أنتم عابدون ما أعبد ولا أنا عابد ما عبدتم ولا أنتم عابدون ما أعبد لكم دينكم ولي دين';
  const res = M.alignRecitation(tokens, spoken, { surahId: 109, startsAtFirstAyah: true, isFinal: true });
  assert.strictEqual(res.mistakes.length, 0, 'Expected 0 mistakes for Al-Kafirun, got: ' + JSON.stringify(res.mistakes));
});

test('Detects out-of-order / swapped adjacent words', () => {
  const s = getSurah(112);
  const tokens = M.tokenizeAyahs(s.ayahs, 'uthmani');
  // Swaps "يلد" and "يولد"
  const spoken = 'قل هو الله أحد الله الصمد لم يولد ولم يلد ولم يكن له كفوا أحد';
  const res = M.alignRecitation(tokens, spoken, { surahId: 112, startsAtFirstAyah: true, isFinal: true });
  assert(res.mistakes.length > 0, 'Expected mistake for swapped words');
  assert(
    res.mistakes.some((m) => m.type === 'substituted' || m.type === 'out_of_order'),
    'Should flag swapped words clearly: ' + JSON.stringify(res.mistakes)
  );
});

test('Live partial recitation (isFinal: false) does not mark unrecited words as missed', () => {
  const s = getSurah(1);
  const tokens = M.tokenizeAyahs(s.ayahs, 'uthmani');
  const spoken = 'بسم الله الرحمن الرحيم الحمد لله رب العالمين';
  const res = M.alignRecitation(tokens, spoken, { surahId: 1, startsAtFirstAyah: true, isFinal: false });
  assert.strictEqual(res.stats.missed, 0, 'Unrecited trailing words should not be missed in live mode');
  assert.strictEqual(res.stats.correct, 8, 'First 8 words should be correct');
  assert.strictEqual(res.words[8].status, 'pending', 'Word 9 should still be pending');
});

test('Strict mode catches phonetic substitution ص/س or ط/ت', () => {
  const cmpStrict = M.compareWords(M.normalizeArabic('الصراط'), M.normalizeArabic('السراط'), 'strict');
  assert.strictEqual(cmpStrict.kind, 'close', 'Strict mode should flag الصراط vs السراط as close/verify');
});

console.log(`\nAll ${passed} tests passed!`);
