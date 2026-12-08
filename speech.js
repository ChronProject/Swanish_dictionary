// Reads Swanish aloud. Each word gets its IPA from the dictionary; a word the dictionary has only as a
// headword ("lendode", "gelegen", "Boken") is built from the headword and its ending, and anything else
// is read by the spelling rules. The IPA is turned into eSpeak NG phonemes and spoken by eSpeak NG
// (espeak/, GPL-3.0, from github.com/echogarden-project/espeak-ng-emscripten, cut down to English).

/* ---------- IPA for a Swanish word ---------- */

const VOWELS = 'aeiouy';
const isVowel = ch => !!ch && VOWELS.includes(ch);

// Endings, longest first: [spelling, IPA]
const ENDINGS = [['este', 'əstə'], ['est', 'əst'], ['ode', 'ɔːdə'], ['od', 'ɔːd'], ['ung', 'ʌŋ'], ['ere', 'ərə'],
  ['en', 'ən'], ['em', 'əm'], ['es', 'əs'], ['er', 'ər'], ['e', 'ə'], ['s', 's']];

const clean = ipa => (ipa || '').replace(/[/\[\]]/g, '').trim();
const unstress = ipa => ipa.replace(/[ˈˌ]/g, '');

export function swanishIpa(dictionary) {
  const known = new Map();
  for (const e of [...dictionary.entries, ...(dictionary.affixes || [])]) {
    const word = (e.swanish || e.affix || '').toLowerCase().trim();
    if (word && e.ipa && !known.has(word)) known.set(word, clean(e.ipa));
  }

  // "lendode" is lend + ode; "lufung" is lufe + ung, the e dropped; "gelendod" is ge + lend + od
  function fromHeadword(word) {
    for (const prefix of ['', 'ge']) {
      if (prefix && !word.startsWith(prefix)) continue;
      const rest = word.slice(prefix.length);
      for (const [end, endIpa] of [['', ''], ...ENDINGS]) {
        if (prefix && !['od', 'en', ''].includes(end)) continue;
        if (!rest.endsWith(end) || rest.length - end.length < 2) continue;
        const stem = rest.slice(0, rest.length - end.length);
        if (!prefix && !end) continue;   // that is the word itself
        for (const [form, dropE] of [[stem, false], [stem + 'e', true]]) {
          let ipa = known.get(form);
          if (!ipa) continue;
          if (dropE && /^[aeiou]/.test(end)) ipa = ipa.replace(/ə$/, '');
          if (prefix) ipa = 'jəˈ' + unstress(ipa);
          else if (!/ˈ/.test(ipa)) ipa = 'ˈ' + ipa;   // "lend" + "ode": the stem's syllable carries the stress
          return ipa + endIpa;
        }
      }
    }
    return null;
  }

  // "Afanlandforbondiscemeanƿealþ": dictionary words one after another; the first carries the stress
  function compound(word, depth = 0) {
    if (depth > 3) return null;
    for (let k = word.length - 3; k >= 3; k--) {
      const head = word.slice(0, k), tail = word.slice(k);
      const a = known.get(head) || (head.endsWith('e') && known.get(head.slice(0, -1)) && known.get(head.slice(0, -1)) + 'ə');
      if (!a) continue;
      const b = known.get(tail) || fromHeadword(tail) || compound(tail, depth + 1);
      // "lent" + "monþ": neither has a stress mark of its own, so the compound gets one
      if (b) return (depth ? unstress(a) : /ˈ/.test(a) ? a : 'ˈ' + a) + unstress(b);
    }
    return null;
  }

  const ipaOf = word => {
    const w = word.toLowerCase();
    return known.get(w) || fromHeadword(w) || compound(w) || spell(w);
  };
  ipaOf.phrase = words => known.get(words.join(' ').toLowerCase()) || null;   // "fe km", "bi þe tide þat"
  return ipaOf;
}

// The spelling rules, for words the dictionary doesn't have in any form.
export function spell(word) {
  const s = word.toLowerCase().replace(/ǣ/g, 'ee').replace(/w/g, 'ƿ').replace(/[^a-zþƿðæ]/g, '');
  const units = [];   // { ipa, vowel, letter }
  const at = k => s[k] || '';
  const vowelAt = k => isVowel(at(k));
  // not "better", "gelloƿ": a doubled consonant after be, ge belongs to the stem
  const prefix = /^(ge|be)[^aeiouy]/.test(s) && s[2] !== s[3] && /[aeiouy]/.test(s.slice(2)) ? 2
    : /^un/.test(s) && !/^under/.test(s) && /[aeiouy]/.test(s.slice(2)) ? 2 : 0;
  for (let i = 0; i < s.length;) {
    const c = s[i], two = s.slice(i, i + 2), three = s.slice(i, i + 3);
    const C = (ipa, n = 1) => { units.push({ ipa, vowel: false }); i += n; };
    const V = (ipa, n = 1, letter = c) => { units.push({ ipa, vowel: true, letter }); i += n; };
    if (three === 'sch') { C('ʃ', 3); continue; }
    if (two === 'sc' || two === 'sh') { C('ʃ', 2); continue; }
    if (two === 'ch') { C('ç', 2); continue; }
    if (two === 'th') { C('θ', 2); continue; }
    if (two === 'ph') { C('f', 2); continue; }
    if (two === 'gh') { C('ɡ', 2); continue; }   // eight: like g before t
    if (two === 'dg') { C('dʒ', 2); continue; }
    if (two === 'ck' || two === 'cc') { C('k', 2); continue; }
    if (two === 'ng') { C('ŋ', 2); continue; }
    if (two === 'nk') { C('ŋk', 2); continue; }
    if (two === 'qu') { C('kw', 2); continue; }
    if (c === 'g') {
      if (i === 0 && prefix && two === 'ge') { units.push({ ipa: 'j', vowel: false }); i++; continue; }
      // g is j before e, i, y (gife, begin, agen), but not before the ending -isc (Amargisc)
      const soft = 'eiy'.includes(at(i + 1)) && at(i + 1) && !/^is[ck]/.test(s.slice(i + 1));
      C(at(i + 1) === 'g' ? 'ɡ' : soft ? 'j' : 'ɡ', at(i + 1) === 'g' ? 2 : 1);
      continue;
    }
    if (c === 'c') { C('eiy'.includes(at(i + 1)) && at(i + 1) || i === s.length - 1 ? 'tʃ' : 'k'); continue; }
    if (c === 'þ' || c === 'ð') { C(i && vowelAt(i - 1) && vowelAt(i + 1) ? 'ð' : 'θ'); continue; }
    if (c === 'ƿ') { C('w'); continue; }
    if (c === 'x') { C('ks'); continue; }
    if (c === 'y') {
      if (i && 'ae'.includes(at(i - 1))) { i++; continue; }   // taken with ey, ay
      if (vowelAt(i + 1) && at(i + 1) !== 'y') { C('j'); continue; }   // you, Kupenyisc
      V(i === s.length - 1 && units.some(u => u.vowel) ? 'ʏ' : 'iː');
      continue;
    }
    if (!isVowel(c)) {
      if (c === at(i + 1)) { i++; continue; }   // a double consonant is one
      C(c === 'æ' ? 'æ' : c);
      continue;
    }
    // vowels
    if (two === 'ee') { V('eː', 2); continue; }
    if (two === 'ea') { V('ɛɑ', 2); continue; }
    if (two === 'ei' || two === 'ey') { V('ɛi', 2); continue; }
    if (two === 'ie') { V('iː', 2); continue; }
    if (two === 'oo') { V('ʊ', 2); continue; }
    if (two === 'oa') { V('ɔɑ', 2); continue; }
    if (two === 'oi' || two === 'oy') { V('ɔɪ', 2); continue; }
    if (two === 'ou' || two === 'au') { V('aʊ', 2); continue; }
    if (two === 'ai' || two === 'ay' || two === 'ae') { V('eɪ', 2); continue; }
    if (two === 'aa') { V('ɑː', 2); continue; }
    if (two === 'uu') { V('uː', 2); continue; }
    if (c === 'a') { V('ɑː'); continue; }
    if (c === 'o') { V(two === 'on' && at(i + 2) === 'g' ? 'ɒ' : 'ɔː'); continue; }   // among, anlong
    // abute, dune, nue: u before a final e (after one consonant at most) is aʊ; not buge, þuge
    if (c === 'u') { V(/^u[^aeiouyg]?e$/.test(s.slice(i)) ? 'aʊ' : 'ʌ'); continue; }
    // -isc, -isk, -lic, -ic: i; elsewhere ɪ
    if (c === 'i') { V(/^i(s[ck]|c)/.test(s.slice(i)) && /^(i(s[ck]|c))(m[aæ]n|ƿifman|e[ns]?|a)?$/.test(s.slice(i)) ? 'i' : 'ɪ'); continue; }
    V('ɛ', 1, c);
  }
  const vowels = units.filter(u => u.vowel);
  // a final e after another vowel is ə; þe, ne, be keep ɛ
  const last = units[units.length - 1];
  if (last?.vowel && last.letter === 'e' && last.ipa === 'ɛ' && vowels.length > 1) last.ipa = 'ə';
  // the stressed vowel: the first, or the first after ge-, be-, un-
  let stressed = vowels[0];
  if (prefix && vowels.length > 1) stressed = vowels[1];
  // an unstressed e is ə, unless two consonants close its syllable (anent, anlet keep ɛ)
  for (const [k, u] of units.entries()) {
    if (u === stressed || !u.vowel || u.letter !== 'e' || u.ipa !== 'ɛ') continue;
    const after = units.slice(k + 1);
    const closed = after.length && !after[0].vowel && (!after[1] || !after[1].vowel) && !(after.length === 1)
      && !(after[0].ipa === 'r' || (after[0].ipa === 'n' && !/^[td]/.test(after[1]?.ipa || '')));   // broþerhood, efenlic
    if (!closed || (prefix && k < 2)) u.ipa = 'ə';
  }
  // the stress mark opens the stressed syllable: at the start, or before its consonants (bl, br, st ...)
  const ONSETS = /^(bl|br|kl|kr|dr|fl|fr|ɡl|ɡr|pl|pr|tr|θr|ʃr|sk|sp|st|sw|tw|kw|dw|θw|hw|kn|sl|sm|sn)$/;
  const s0 = units.indexOf(stressed);
  let mark = -1;
  if (vowels.length > 1 && stressed) {
    if (stressed === vowels[0]) mark = 0;
    else {
      mark = s0;
      while (mark > 0 && !units[mark - 1].vowel && (mark === s0 || ONSETS.test(units[mark - 1].ipa + units[mark].ipa))) mark--;
      if (mark === s0 - 2 && !ONSETS.test(units[s0 - 2].ipa + units[s0 - 1].ipa)) mark = s0 - 1;
    }
  }
  return units.map((u, k) => (k === mark ? 'ˈ' : '') + u.ipa).join('');
}

/* ---------- IPA to eSpeak NG phonemes ---------- */

const ESPEAK = [['tʃ', 'tS'], ['dʒ', 'dZ'], ['ɑː', 'A:'], ['ɔː', 'O:'], ['iː', 'i:'], ['uː', 'u:'], ['eː', 'e:'], ['oː', 'o:'],
  ['ɛː', 'E:'], ['eɪ', 'eI'], ['aʊ', 'aU'], ['aɪ', 'aI'], ['ɔɪ', 'OI'], ['ɛi', 'EI'], ['ɑ', 'a'], ['ɔ', 'O'], ['ɪ', 'I'],
  ['ə', '@'], ['ɛ', 'E'], ['ʌ', 'V'], ['ʊ', 'U'], ['ɒ', '0'], ['ʏ', 'I'], ['æ', 'a'], ['ʃ', 'S'], ['ʒ', 'Z'], ['θ', 'T'],
  ['ð', 'D'], ['ŋ', 'N'], ['ɡ', 'g'], ['ç', 'C'], ['ˈ', "'"], ['ˌ', ','], ['̩', '-'], ['ː', ':']];
const PLAIN = new Set('abdefhijklmnoprstuvwxz'.split(''));

export function ipaToEspeak(ipa) {
  let out = '';
  for (let i = 0; i < ipa.length;) {
    const hit = ESPEAK.find(([k]) => ipa.startsWith(k, i));
    if (hit) { out += hit[1]; i += hit[0].length; continue; }
    const ch = ipa[i++];
    if (PLAIN.has(ch)) out += ch;
    else if (/\s/.test(ch)) out += ' ';
  }
  return out.replace(/\s+/g, ' ').trim();
}

// A Swanish text as the pieces to speak: { ipa, word } for each word (a number as its Swanish words, part by part),
// { p } for punctuation, { raw } for a number with no Swanish words (3.5). A number is read in Swanish when
// numberWords is given. "3. Miþvan", "þem 25. ef Raþvan": a number with a full stop before a month or a
// lower-case word is an ordinal, read þrite and not þre with a pause (months: the calendar's names).
export function speechPieces(text, ipaOf, numberWords, months = new Set()) {
  const pieces = [];
  const found = [...text.matchAll(/[\p{L}\p{M}]+(?:['’-][\p{L}\p{M}]+)*|\d[\d,.]*\d|\d|[.,;:!?()]/gu)];
  const toks = found.map(m => m[0]);
  for (let i = 0; i < toks.length; i++) {
    const tok = toks[i];
    if (/^[.,;:!?()]$/.test(tok)) { pieces.push({ p: tok === '(' || tok === ')' ? ',' : tok }); continue; }
    if (/^\d/.test(tok)) {
      const n = Number(tok.replace(/,/g, ''));
      const next = toks[i + 2] || '';
      const ordinal = /^\d+$/.test(tok) && toks[i + 1] === '.' && found[i + 1].index === found[i].index + tok.length
        && (months.has(next) || /^[\p{Ll}]/u.test(next));
      const words = Number.isInteger(n) && numberWords?.(n, ordinal);
      if (words) pieces.push(...words.map(w => ({ ipa: ipaOf(w), word: w })));
      else pieces.push({ raw: tok.replace(/,/g, '') });
      if (words && ordinal) i++;   // the full stop is the ordinal's
      continue;
    }
    if (!/[a-zA-Zþƿðæǣ]/.test(tok)) continue;   // other scripts are not read
    // the dictionary's phrases first: "fe km", "bi þe tide þat"
    let n = 0, ipa = null;
    for (let k = 4; k >= 2 && !ipa; k--) {
      const words = toks.slice(i, i + k);
      if (words.length === k && words.every(w => /^[\p{L}\p{M}]+$/u.test(w)) && (ipa = ipaOf.phrase(words))) n = k;
    }
    if (ipa) { pieces.push({ ipa, word: toks.slice(i, i + n).join(' ') }); i += n - 1; continue; }
    for (const w of tok.split(/[-'’]/)) if (w) pieces.push({ ipa: ipaOf(w), word: w });
  }
  return pieces;
}

// eSpeak input: the words as phonemes in [[ ]], the punctuation outside them, so that eSpeak pauses at commas
// and full stops
export function speechText(text, ipaOf, numberWords, months) {
  const parts = [];
  let run = [];
  const flush = () => { if (run.length) parts.push('[[' + run.join(' ') + ']]'); run = []; };
  for (const x of speechPieces(text, ipaOf, numberWords, months)) {
    if (x.ipa) run.push(ipaToEspeak(x.ipa));
    else { flush(); parts.push(x.p || x.raw); }
  }
  flush();
  return parts.join(' ');
}

// The text in IPA, to show under it: /θə ˈmʌsər kɪt …/, with | at a comma and ‖ between sentences
export function ipaText(text, ipaOf, numberWords, months) {
  const out = [];
  for (const x of speechPieces(text, ipaOf, numberWords, months)) {
    if (x.ipa || x.raw) out.push(x.ipa || x.raw);
    else if (out.length && !/^[|‖]$/.test(out.at(-1))) out.push(/[.!?]/.test(x.p) ? '‖' : '|');
  }
  while (/^[|‖]$/.test(out.at(-1) || '')) out.pop();
  return out.length ? `/${out.join(' ')}/` : '';
}

/* ---------- IPA to Kokoro's phoneme symbols ---------- */

// Kokoro writes English diphthongs as one capital letter and the affricates as one symbol; it has no ʏ, and
// its English voices know r only as ɹ and x not at all (as kokoro-js does for English)
const KOKORO = [['tʃ', 'ʧ'], ['dʒ', 'ʤ'], ['eɪ', 'A'], ['aɪ', 'I'], ['aʊ', 'W'], ['ɔɪ', 'Y'], ['oʊ', 'O'], ['əʊ', 'Q'],
  ['r', 'ɹ'], ['x', 'k'], ['g', 'ɡ'], ['ʏ', 'y']];
const KOKORO_VOWELS = 'aeiouyɑɐɒæɔəɛɜɪʊʌᵊAIOQWY';

export function ipaToKokoro(ipa) {
  let s = ipa.replace(/[/[\]]/g, '').trim().replace(/(\S)\u0329/g, 'ᵊ$1');   // syllabic n̩: ᵊn
  for (const [from, to] of KOKORO) s = s.split(from).join(to);
  s = s.replace(new RegExp(`ç(?=[${KOKORO_VOWELS}])`, 'g'), 'hj').replace(/ç/g, 'h');
  // Kokoro puts the stress mark on the vowel: ˈmɪθvɑːn is mˈɪθvɑːn, ˈblʊt is blˈʊt
  return s.replace(new RegExp(`([ˈˌ])([^${KOKORO_VOWELS}ˈˌ\\s]+)`, 'g'), '$2$1');
}

// Words Kokoro leaves unstressed: the articles, pronouns, demonstratives, forms of be and prepositions of the
// Grammar tab, and the dictionary's function words. Any other word of one syllable gets the stress mark Kokoro was
// trained with (kˈɪŋ), which the sheet leaves out.
const FUNCTION_TYPES = /^(article|determiner|preposition|pronoun|conjunction|particle)$/;
export function weakWords(dictionary, grammar) {
  const weak = new Set();
  const leaves = o => (typeof o === 'string' ? [o] : o && typeof o === 'object'
    ? Object.entries(o).flatMap(([k, v]) => (/^(rule|kanish|example|meaning|case|person|notes?)$/.test(k) ? [] : leaves(v))) : []);
  if (grammar) {
    for (const part of [grammar.articles, grammar.pronouns, grammar.determiners?.demonstratives, grammar.verbs?.be, grammar.prepositions?.list]) {
      for (const w of leaves(part)) for (const x of w.toLowerCase().split(/[\s,/]+/)) if (x) weak.add(x);
    }
  }
  for (const e of dictionary.entries) {
    if ((e.type || '').split(/\s*,\s*/).every(t => FUNCTION_TYPES.test(t))) weak.add(e.swanish.toLowerCase());
  }
  return weak;
}

// Kokoro input: the phoneme ids of one sentence at a time (it reads at most 510), with 0 at each end;
// a long sentence is cut at a comma
export function kokoroChunks(pieces, vocab, weak = new Set(), max = 300) {
  const chunks = [];
  let cur = '';
  const cut = () => {
    const ids = [...cur.trim()].map(c => vocab[c]).filter(x => x !== undefined);
    if (/[^\s.,;:!?]/.test(cur)) chunks.push([0, ...ids.slice(0, 508), 0]);
    cur = '';
  };
  for (const x of pieces) {
    if (x.ipa) {
      const stress = x.word && !/\s/.test(x.word) && !/[ˈˌ]/.test(x.ipa) && !weak.has(x.word.toLowerCase());
      const w = ipaToKokoro((stress ? 'ˈ' : '') + x.ipa);
      if (cur.length + w.length > max) cut();
      cur += (cur && !cur.endsWith(' ') ? ' ' : '') + w;
    } else if (x.p) {
      cur = cur.trimEnd() + x.p;
      if (/[.!?;:]/.test(x.p) || cur.length > max / 2) cut(); else cur += ' ';
    }
  }
  cut();
  return chunks;
}

/* ---------- The speaker ---------- */

// Speaks with Kokoro (kokoro/), loaded on the first click; when it can't load, with eSpeak NG (espeak/).
// onStatus('loading') while there is nothing to play yet (the voice loading, the next sentence being made),
// onStatus('speaking') while it plays.
export function createSpeaker({ dictionary, grammar, numberWords, months, base = 'espeak/', voice = 'en', rate = 150,
  kokoro = 'kokoro/', kokoroVoice = 'bf_emma', onStatus = () => {} }) {
  const ipaOf = swanishIpa(dictionary), weak = weakWords(dictionary, grammar);
  let context = null, sources = new Set(), turn = 0, stopped = null;

  /* eSpeak NG */
  let espeak = null;
  async function loadEspeak() {
    if (espeak) return espeak;
    const { default: init } = await import(new URL(base + 'espeak-ng.js', document.baseURI).href);
    const m = await init({ locateFile: f => new URL(base + f, document.baseURI).href });
    const w = new m.eSpeakNGWorker();
    w.set_voice(voice);
    w.set_rate(rate);
    espeak = w;
    return espeak;
  }
  async function speakEspeak(text, run) {
    const w = await loadEspeak();
    if (run !== turn) return;
    const chunks = [];
    let length = 0;
    w.synthesize(speechText(text, ipaOf, numberWords, months), samples => { if (samples?.length) { chunks.push(samples); length += samples.length; } });
    if (!length) return;
    const audio = new Float32Array(length);
    let at = 0;
    for (const c of chunks) { for (let k = 0; k < c.length; k++) audio[at + k] = c[k] / 32768; at += c.length; }
    await play([audio], w.samplerate, run);
  }

  /* Kokoro */
  let worker = null, vocab = null, kokoroLoad = null, kokoroOff = !kokoro, nextId = 0;
  const waiting = new Map();
  function loadKokoro() {
    kokoroLoad ||= (async () => {
      const url = f => new URL(kokoro + f, document.baseURI).href;
      const res = await fetch(url('tokenizer.json'));
      if (!res.ok) throw new Error(`tokenizer.json: ${res.status}`);
      vocab = (await res.json()).model.vocab;
      worker = new Worker(url('worker.js'), { type: 'module' });
      await new Promise((resolve, reject) => {
        worker.onerror = e => reject(new Error(e.message || 'worker.js failed'));
        worker.onmessage = ({ data }) => {
          if (data.type === 'ready') resolve();
          else if (data.type === 'failed') reject(new Error(data.error));
          else waiting.get(data.id)?.(data);
        };
        worker.postMessage({ type: 'load', voice: kokoroVoice });
      });
    })();
    kokoroLoad.catch(() => {});   // reported where it is awaited
    return kokoroLoad;
  }
  async function speakKokoro(text, run) {
    const chunks = kokoroChunks(speechPieces(text, ipaOf, numberWords, months), vocab, weak);
    // all pieces go to the worker at once; each is played as soon as it comes back
    const results = chunks.map(ids => new Promise(resolve => {
      const id = ++nextId;
      waiting.set(id, data => { waiting.delete(id); resolve(data); });
      worker.postMessage({ type: 'say', id, ids, speed: 1 });
    }));
    const audio = (async function* () {
      for (const r of results) {
        const data = await Promise.race([r, stopped]);
        if (run !== turn || !data) return;
        if (data.error) throw new Error(data.error);
        yield data.audio;
      }
    })();
    await play(audio, 24000, run);
  }

  // Plays the pieces of audio one after another, each as soon as it is there; resolves at the end or on stop.
  // onStatus('speaking') while a piece plays, onStatus('loading') while the next one isn't there yet
  async function play(pieces, sampleRate, run) {
    const status = s => { if (run === turn) onStatus(s); };
    let at = 0, last = null, more = true;
    for await (const samples of pieces) {
      if (run !== turn) return;
      const buffer = context.createBuffer(1, samples.length, sampleRate);
      buffer.copyToChannel(samples, 0);
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      at = Math.max(at, context.currentTime + 0.05);
      source.start(at);
      at += buffer.duration;
      sources.add(source);
      last = source;
      status('speaking');
      source.onended = () => { sources.delete(source); if (source === last && more) status('loading'); };
    }
    more = false;
    if (!last || run !== turn || !sources.has(last)) return;
    await Promise.race([new Promise(resolve => { last.onended = resolve; }), stopped]);
    sources.clear();
  }

  let endTurn = null;
  function stop() {
    turn++;
    for (const s of sources) { s.onended = null; try { s.stop(); } catch { /* not started */ } }
    sources.clear();
    if (worker) worker.postMessage({ type: 'cancel' });
    waiting.clear();
    endTurn?.();
    endTurn = null;
  }

  // Resolves when the speech has ended or was stopped
  async function speak(text) {
    stop();
    const run = turn;
    stopped = new Promise(resolve => { endTurn = () => resolve(null); });
    onStatus('loading');   // until the first sound
    context ||= new AudioContext();   // made on the click, so the browser lets it play
    if (context.state === 'suspended') await context.resume();
    if (!kokoroOff) {
      try {
        await Promise.race([loadKokoro(), stopped]);
        if (run !== turn) return;
        return await speakKokoro(text, run);
      } catch (e) {
        console.warn("The Kokoro voice didn't work; eSpeak NG reads instead.", e);
        kokoroOff = true;
        if (run !== turn) return;
      }
    }
    await speakEspeak(text, run);
  }

  return { speak, stop, ipaOf, ipa: text => ipaText(text, ipaOf, numberWords, months),
    speaking: () => sources.size > 0, engine: () => (kokoroOff ? 'espeak' : 'kokoro') };
}
