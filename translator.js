/*
 * Swanish translator: Kanish to Swanish, rule-based.
 *
 *   import nlp from 'compromise';
 *   import { createTranslator } from './translator.js';
 *   const translator = createTranslator({ nlp, dictionary, grammar });
 *   translator.translate('The kitten jumped up.').text;   // "Þe muser cit jumpode up."
 *
 * dictionary and grammar are dictionary.json and grammar.json, exported from the
 * Swanish sheet. compromise tags the Kanish words (part of speech, tense, root form);
 * clauses, cases, endings and word order are worked out here from grammar.json.
 * Words the dictionary does not have are kept in Kanish and listed in `unknown`.
 */

const PERSON_LABEL = { '1sg': '1st person singular', '3sg': '3rd person singular', pl: '2nd person and plurals' };

// Closed-class Kanish words. compromise mistags some of these, so they are decided here.
const BE_EN = { am: 'present', is: 'present', are: 'present', was: 'past', were: 'past', be: 'base', been: 'pp', being: 'ung' };
const HAVE_EN = { have: 'present', has: 'present', had: 'past', having: 'ung' };
const DO_EN = { do: 'present', does: 'present', did: 'past' };
// Modals not yet in the Grammar tab.
const MODALS_EXTRA = {
  can: { sw: 'can', tense: 'present' }, could: { sw: 'cold', tense: 'past' },
  must: { sw: 'mut', tense: 'present' }, might: { sw: 'migt', tense: 'past' },
};
const COORD_EN = new Set(['and', 'or', 'nor', 'but']);
const REL_EN = new Set(['that', 'who', 'whom', 'which', 'whose']);
const REL_AFTER_AND = /^(who|whom|whose|which)$/;   // "and whose": not that, which may be the conjunction
const WH_EN = new Set(['who', 'whom', 'whose', 'which', 'what', 'when', 'where', 'whence', 'whither', 'why', 'how']);
// Finite forms that never follow another verb of the same clause: "the phones that you have are new"
const FINITE_ONLY_EN = new Set(['is', 'are', 'am', 'was', 'were', 'has', 'does', 'did']);
// "I speak Boka", "written in Boka": after these verbs a name is the language, "Boka (language)"
const DEGREE_EN = /^(almost|nearly|roughly|approximately|only|just|exactly|precisely|even|mostly|mainly|partly|chiefly|largely)$/;
// "the very old man", "the most famous poems": a degree word before an adjective, inside the noun phrase
const DEGREE_ADJ_EN = /^(very|really|most|least|quite|so|too|rather|fairly|pretty)$/;
// "He is considered a poet.", "He was made king.": after these verbs in the passive, the noun is the subject's predicate
const NAMING_EN = new Set(['consider', 'call', 'name', 'elect', 'appoint', 'crown', 'declare', 'deem', 'dub', 'title', 'term', 'label', 'proclaim', 'make']);
const SPEECH_VERBS = /^(speak|write|read|learn|teach|understand|study|translate|talk|say|sing|pray)$/;
// "lies on the floor", "lay down": after these, lie is "lie (down)", not "lie (falsehood)"
const LIE_PLACE = new Set(['down', 'on', 'upon', 'in', 'inside', 'under', 'beneath', 'below', 'beside', 'near', 'at',
  'there', 'here', 'still', 'awake', 'asleep', 'back', 'flat', 'low', 'across', 'along', 'around', 'between', 'among',
  'behind', 'outside', 'ahead', 'open', 'idle', 'empty', 'dead', 'quiet', 'silent', 'together', 'ill', 'sick', 'hidden']);
const SUB_EN = new Set(['if', 'when', 'where', 'whence', 'whither', 'why', 'how', 'because', 'since', 'whether',
  'although', 'though', 'while', 'until', 'till', 'unless', 'as', 'than', 'before', 'after', 'once']);
const MONTHS_EN = /^(january|february|march|april|may|june|july|august|september|october|november|december)$/;
const ARTICLES_EN = { the: { type: 'def' }, a: { type: 'indef' }, an: { type: 'indef' } };
// "that day", "every year", "last week": a time phrase without a preposition is an adverbial
const TIME_DETS_EN = new Set(['this', 'that', 'these', 'those', 'every', 'each', 'last', 'next']);
const TIME_NOUNS_EN = new Set(['day', 'night', 'morning', 'evening', 'afternoon', 'week', 'month', 'year', 'time',
  'hour', 'minute', 'moment', 'winter', 'summer', 'spring', 'autumn', 'season', 'decade', 'century']);
const NOUN_DETS_EN = new Set(['this', 'these', 'those', 'my', 'your', 'his', 'its', 'our', 'their']);   // only a noun follows
const DEMONSTRATIVES_EN = {
  this: { sw: 'þis', number: 'singular' }, these: { sw: 'þis', number: 'plural' },
  that: { sw: 'þat', number: 'singular' }, those: { sw: 'þat', number: 'plural' },
  which: { sw: 'hƿic' },
};
const ADJECTIVE_LIKE = new Set(['other']);   // oþ takes strong endings like an adjective

const POS_WORDS = ['noun', 'adjective', 'adverb', 'preposition', 'conjunction', 'determiner',
  'pronoun', 'article', 'particle', 'phrase', 'name', 'interjection'];
// "away" (Dictionary tab note on frumƿard): hen in an exclamation (Go hen!), frumƿard otherwise
const BY_MOOD = { away: { exclaim: 'hen', plain: 'frumƿard' } };
// The Forms column's labels (note on the Dictionary tab's Forms header) that the translator uses.
// The other standard labels (1st sg., past pl., acc., dat., gen., poss., gen. pl.) are for readers:
// be, haf, pronouns, articles and determiners come from the Grammar tab.
const FORM_LABELS = { past: 'past', 'past participle': 'pastParticiple', progressive: 'presentParticiple',
  '3rd sg.': 'present3sg', 'pl.': 'plural', 'dat. pl.': 'dativePlural' };

// anglish: the Online Anglish Dictionary's english_to_anglish.json, for Kanish words the sheet doesn't have
export function createTranslator({ nlp, dictionary, grammar, anglish }) {
  const L = buildLexicon(dictionary, grammar);
  const infinitives = new Map();
  // born -> bear, gone -> go: compromise conjugates irregular Kanish verbs
  L.infinitive = w => {
    if (!infinitives.has(w)) infinitives.set(w, normWord(nlp(w).tag('Verb').verbs().toInfinitive().text()));
    return infinitives.get(w);
  };
  const participles = new Map();
  // Can this form be a past participle? (set, walked, sung)
  L.participleForm = w => {
    if (!participles.has(w)) {
      const c = nlp(L.infinitive(w) || w).tag('Verb').verbs().conjugate()[0] || {};
      participles.set(w, w === normWord(c.Participle) || w === normWord(c.PastTense));
    }
    return participles.get(w);
  };
  // men -> man: compromise leaves "men's" as men
  L.singular = w => EN_PLURALS[w] || normWord(nlp(w).tag('Plural').nouns().toSingular().text());
  // lost alone stays "lost" as a plain verb; read as a past tense it gives lose
  L.pastInfinitive = w => normWord(nlp(w).tag('PastTense').verbs().toInfinitive().text());
  // Which form of the verb `inf` the Kanish word is: lost -> past, broken -> pp, losing -> ung
  L.verbFormOf = (w, inf) => {
    const c = nlp(inf).tag('Verb').verbs().conjugate()[0] || {};
    // walked, pleased: one form for both; the caller decides by the word's use
    if (w === normWord(c.PastTense)) return c.Participle ? 'past' : 'pastpp';
    if (w === normWord(c.Participle)) return 'pp';
    if (w === normWord(c.Gerund)) return 'ung';
    if (w === normWord(c.PresentTense)) return '3sg';
    return null;
  };
  // Kanish words the sheet doesn't have at all: the Online Anglish Dictionary's words for them
  if (anglish) L.fromAnglish = addAnglish(L, anglish);
  return {
    // prefs: the reader's choices, Kanish word -> Swanish word ({ soon: 'hyinglic' })
    translate(text, { prefs } = {}) {
      L.prefs = new Map(prefs || []);
      const doc = nlp(String(text || ''));
      doc.compute('root');
      const json = doc.json({ terms: { normal: true, root: true, implicit: true } });
      // names: words the text writes with a capital inside a sentence; "Maarv is old" then opens with one
      L.names = new Set(json.flatMap(s => s.terms.slice(1).filter(x => /^\p{Lu}/u.test(x.text || '')).map(x => normWord(x.text))));
      const sentences = json.map(s => translateSentence(s, L));
      return {
        text: sentences.map(s => s.swanish).join(' '),
        sentences,
        unknown: [...new Set(sentences.flatMap(s => s.unknown))],
      };
    },
  };
}

/* ---------- Lexicon ---------- */

function splitTop(s) {
  // Split on commas that are not inside parentheses.
  const out = [];
  let depth = 0, cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function parseForms(s) {
  // "geed (past), gegon (past participle). gung (progressive present)", "gedon (past participle)  dode (past)"
  const f = {};
  let pending = [];
  for (const m of (s || '').matchAll(/\(([^)]*)\)|([^(),;.]+)/g)) {
    if (m[2]) { if (m[2].trim()) pending.push(m[2].trim()); continue; }
    for (const label of m[1].split(',').map(x => x.trim())) {
      const key = FORM_LABELS[label];
      if (key && !f[key] && pending.length) f[key] = pending[0];
    }
    pending = [];
  }
  return f;
}

function parseEntry(raw) {
  const type = (raw.type || '').toLowerCase();
  const pos = new Set(POS_WORDS.filter(p => new RegExp(`\\b${p}\\b`).test(type)));
  const verbClass = /strong verb/.test(type) ? 'strong' : /weak verb/.test(type) ? 'weak' : null;
  if (verbClass) pos.add('verb');
  const variants = raw.swanish.split(/\s*,\s*/).filter(Boolean);
  let sw = variants[0], infinitive = variants[0];
  // "cumen, cum": infinitive and stem
  if (verbClass && variants.length === 2 && variants[0] === variants[1] + 'en') {
    sw = variants[1]; infinitive = variants[0];
  }
  const glosses = [], verbOnly = new Set(), qualified = new Set(), quals = new Map(), capital = new Set();
  for (let g of splitTop(raw.kanish || '')) {
    const raw0 = g, q = /\(/.test(g);   // "count (title)": that sense only, never the verb "count"
    g = g.replace(/\([^)]*\)/g, '').trim();
    if (/^\p{Lu}/u.test(g)) capital.add(g.toLowerCase());   // "Yule" (Geƿl, the day) beside "yule" (geƿl)
    g = g.toLowerCase();
    if (q && g) { qualified.add(g); quals.set(g, raw0.match(/\(([^)]*)\)/)[1].trim().toLowerCase()); }
    if (verbClass && !/^tot./.test(sw) && /^to\s+/.test(g)) {   // "to last": last; totdo keeps "to do"
      g = g.replace(/^to\s+/, '');
      verbOnly.add(g);   // only the verb: "the last king" is not duren
    }
    if (g) glosses.push(g);
  }
  // notes "informal slang" (Gƿerees) or "Other name for Miþvan" (Aftergeƿl): offered, but the plain word comes first
  const informal = /\b(informal|slang)\b|^other name for\b/i.test(raw.notes || '');
  return { sw, infinitive, variants, pos, verbClass, forms: parseForms(raw.forms), glosses, verbOnly, qualified, quals, informal, capital };
}

const SPELLING_PAIRS = [['grey', 'gray'], ['plough', 'plow'], ['mould', 'mold'], ['programme', 'program'],
  ['aluminium', 'aluminum'], ['sceptic', 'skeptic'], ['sceptical', 'skeptical'], ['jewellery', 'jewelry'],
  ['pyjamas', 'pajamas'], ['cosy', 'cozy'], ['moustache', 'mustache'], ['ageing', 'aging'], ['mum', 'mom']];
const SPELLING_RULES = [
  [/^([a-z]{2,})our(s|ed|ing|ful|able|ably|ite|ites|less|er|ers)?$/, '$1or$2'],      // colour, color
  [/^([a-z]{2,})or(s|ed|ing|ful|able|ably|ite|ites|less|er|ers)?$/, '$1our$2'],
  [/^([a-z]{2,})is(e|es|ed|ing|er|ers|ation|ations)$/, '$1iz$2'],                     // organise, organize
  [/^([a-z]{2,})iz(e|es|ed|ing|er|ers|ation|ations)$/, '$1is$2'],
  [/^([a-z]{2,})ys(e|es|ed|ing)$/, '$1yz$2'],                                          // analyse, analyze
  [/^([a-z]{2,})yz(e|es|ed|ing)$/, '$1ys$2'],
  [/^([a-z]{2,}[^aeiou])re(s)?$/, '$1er$2'],                                           // centre, center
  [/^([a-z]{2,}[^aeiou])er(s)?$/, '$1re$2'],
  [/^([a-z]{2,})ence(s)?$/, '$1ense$2'],                                               // defence, defense
  [/^([a-z]{2,})ense(s)?$/, '$1ence$2'],
  [/^([a-z]{3,}[aeiou])ll(ed|ing|er|ers)$/, '$1l$2'],                                  // travelled, traveled
  [/^([a-z]{3,}[aeiou])l(ed|ing|er|ers)$/, '$1ll$2'],
  [/^([a-z]+)dgement(s)?$/, '$1dgment$2'],                                              // judgement, judgment
  [/^([a-z]+)dgment(s)?$/, '$1dgement$2'],
  [/^([a-z]{3,})ogue(s)?$/, '$1og$2'],                                                  // catalogue, catalog
  [/^([a-z]{3,})og(s)?$/, '$1ogue$2'],
  [/^([a-z]+)ward$/, '$1wards'],                                                        // toward, towards
];
export function spellingVariants(w) {
  if (!/^[a-z]+$/.test(w)) return [];
  const out = new Set();
  for (const [b, a] of SPELLING_PAIRS) { if (w === b) out.add(a); if (w === a) out.add(b); }
  for (const [re, to] of SPELLING_RULES) if (re.test(w)) out.add(w.replace(re, to));
  out.delete(w);
  return [...out];
}

function buildLexicon(dictionary, grammar) {
  const byKanish = new Map();
  const phrases = new Set();
  const add = (key, e) => {
    if (!byKanish.has(key)) byKanish.set(key, []);
    byKanish.get(key).push(e);
    if (key.includes(' ') && !(e.verbClass && /^to /.test(key))) phrases.add(key);   // "to do" is tot + do, not totdo
    // compromise splits "non-self-governing" into three words
    if (key.includes('-')) add(key.replace(/-/g, ' '), e);
  };
  for (const raw of dictionary.entries) {
    const e = parseEntry(raw);
    // "þrakin, forþfill": two verbs for one meaning; each conjugates on its own and offers the other
    const split = e.verbClass && e.variants.length > 1 && e.sw === e.variants[0]
      ? e.variants.map((v, i) => ({ ...e, sw: v, infinitive: v, variants: [v], forms: i ? {} : e.forms }))
      : [e];
    for (const x of split) for (const g of x.glosses) add(g, x);
  }
  // Prepositions from the grammar, with the case each governs.
  const prepCase = new Map();
  for (const p of grammar.prepositions.list) {
    prepCase.set(p.preposition, p.case);
    const known = (byKanish.get(p.meaning) || []).some(e => e.pos.has('preposition'));
    if (!known) add(p.meaning, { sw: p.preposition, infinitive: p.preposition, variants: [p.preposition],
      pos: new Set(['preposition']), verbClass: null, forms: {}, glosses: [p.meaning] });
  }
  // Pronouns: Kanish form -> row of the pronoun table and the slots it can fill.
  const slots = ['nominative', 'accusative', 'dative', 'genitive', 'possessive'];
  const pronouns = new Map();
  grammar.pronouns.forEach(row => {
    const label = row.person.toLowerCase();
    const person = label.startsWith('1st person singular') ? '1sg'
      : /plural|2nd/.test(label) ? 'pl' : '3sg';
    const interrogative = label.startsWith('interrogative');
    row.kanish.split('/').map(s => s.trim().toLowerCase()).forEach((w, k) => {
      if (!pronouns.has(w)) pronouns.set(w, { row, person, interrogative, slots: [] });
      pronouns.get(w).slots.push(slots[k]);
    });
  });
  // Modals: Kanish word -> Swanish form and tense.
  const modals = new Map();
  for (const tenses of Object.values(grammar.verbs.modals)) {
    for (const [tense, m] of Object.entries(tenses)) modals.set(m.kanish, { sw: m.form, tense, kanish: m.kanish });
  }
  // Several entries for one Kanish word: the entry that gives it as an earlier meaning comes first
  // (stop "stop" before lin "cease, stop"); an informal or slang entry after a plain one at the same place;
  // otherwise the sheet's order.
  const rank = (e, k) => {
    const i = e.glosses.findIndex(g => g === k || g.replace(/-/g, ' ') === k);
    return i < 0 ? Infinity : i + (e.informal ? 0.5 : 0);
  };
  for (const [k, list] of byKanish) list.sort((a, b) => rank(a, k) - rank(b, k));
  // British and American spellings: colour finds color, toward finds towards.
  for (const [k, list] of [...byKanish]) {
    for (const v of spellingVariants(k)) if (!byKanish.has(v)) byKanish.set(v, list);
  }
  // Entries listing several forms ("cumen, cum", "gay, yes"): each form shows the others as alternatives.
  const variantsOf = new Map();
  for (const list of byKanish.values()) {
    for (const e of list) if (e.variants.length > 1) for (const v of e.variants) variantsOf.set(v, e.variants);
  }
  // Quantifiers and other undeclined determiners from the dictionary.
  const quantifiers = new Map();
  for (const [k, list] of byKanish) {
    const e = list.find(x => x.pos.has('determiner') && !grammar.determiners.demonstratives[x.sw] && x.sw !== 'oþ');
    if (e) quantifiers.set(k, e);
  }
  // the calendar's months and days with their other names (Numbers and calendar tab), by Kanish word: mithalvan
  const calendar = new Set((grammar.calendar?.months || []).flatMap(m => [m.name, m.other]).filter(Boolean));
  const months = new Set([...byKanish].filter(([, list]) => list.some(e => calendar.has(e.sw))).map(([k]) => k));
  const numberList = grammar.numbers?.list || [];
  const numbers = { cardinal: new Map(numberList.map(x => [x.value, x.cardinal])),
    ordinal: new Map(numberList.map(x => [x.value, x.ordinal])) };
  return {
    byKanish, prepCase, pronouns, modals, quantifiers, grammar, variantsOf, numbers, months, fromAnglish: new Set(),
    phrases: [...phrases].map(p => p.split(' ')).sort((a, b) => b.length - a.length),
  };
}

/* ---------- Words from the Online Anglish Dictionary ---------- */

// The sheet's source line: a word not in the sheet comes from the Online Anglish Dictionary
// (https://pure-english.github.io/dictionary/). Only nouns, verbs (weak), adjectives and adverbs,
// and never a word the grammar handles itself (pronouns, numbers, be, have, will, ...).
const ANGLISH_POS = [[/Noun/, 'noun'], [/Verb/, 'weak verb'], [/Adjective/, 'adjective'], [/Adverb/, 'adverb']];
const GRAMMAR_WORDS_EN = new Set(('a an the this that these those am is are was were be been being have has had having '
  + 'do does did done doing not no yes can could will would shall should may might must i me my mine you your yours '
  + 'he him his she her hers it its we us our ours they them their theirs who whom whose which what where when why how '
  + 'there here if because although though while until unless since whether and or but nor so then than as of to in on '
  + 'at by for with from up down out off over under about into onto upon all some any each every both either neither '
  + 'none other another such own same more most less least much many few very too also only just even still yet '
  + 'already again ever never always often well').split(' '));

// Where the Kanish word stands among an entry's meanings ("a computer, a calculator": computer is first), and how many
function glossAt(definitions, key) {
  const gl = String(definitions || '').toLowerCase().replace(/\([^)]*\)/g, '').split(/[,;᛫]/)
    .map(g => g.trim().replace(/^(a|an|the|to)\s+/, ''));
  return [gl.indexOf(key), gl.length];
}

// The Swanish spelling of an Anglish word: its Anglish spelling (sennigt, efentide), but qu as the sheet writes it
// (quell, not cƿell), and the affix table's endings when what comes before is a word itself: findung, kinglic, needfol
function anglishSpelling(word, spelling, known) {
  const w = word.toLowerCase();
  let s = (spelling || word).toLowerCase();
  if (/qu/.test(w)) s = s.replace(/cƿ/g, 'qu');
  let m;
  if ((m = w.match(/^(.{3,})ing$/)) && /ing$/.test(s) && [m[1], m[1] + 'e', m[1].replace(/(.)\1$/, '$1')].some(t => known.has(t))) {
    s = s.replace(/ing$/, 'ung');
  } else if ((m = w.match(/^(.{3,})ly$/)) && /ly$/.test(s) && [m[1], m[1].replace(/i$/, 'y')].some(t => known.has(t))) {
    s = s.replace(/ly$/, 'lic');
  } else if ((m = w.match(/^(.{3,})ful$/)) && /ful$/.test(s) && known.has(m[1])) {
    s = s.replace(/ful$/, 'fol');
  }
  return s;
}

const IRREGULAR_EN = { men: 'man', women: 'woman', children: 'child', feet: 'foot', teeth: 'tooth', mice: 'mouse',
  geese: 'goose', oxen: 'ox', lice: 'louse', people: 'person', better: 'good', best: 'good', worse: 'bad', worst: 'bad' };

// Is the Kanish word a form the translator makes from a sheet word? men (man), days (day), lived (live),
// greater (great), quickly (quick), twofold (two). Or a verb whose participle the sheet has on its own:
// locate, beside located (gelegen, an adjective)
function formOfSheetWord(L, sheet, key, labels) {
  const has = (k, pos) => (sheet.get(k) || []).some(e => !pos || e.pos.has(pos));
  if (IRREGULAR_EN[key] && has(IRREGULAR_EN[key])) return true;
  const m = key.match(/^(.+)fold$/);
  if (m && m[1] in EN_NUM) return true;
  for (const r of enRoots(key).slice(1)) {
    if (has(r, 'noun') && L.singular(key) === r) return true;
    if (has(r, 'verb') && L.verbFormOf(key, r)) return true;
  }
  const adj = /Adjective|Adverb/.test(labels);
  const bases = b => [b, b + 'e', b.replace(/(.)\1$/, '$1'), b.replace(/i$/, 'y')];
  const cmp = key.match(/^(.{2,}?)(?:er|est)$/), ly = key.match(/^(.{2,})ly$/);
  if (adj && cmp && bases(cmp[1]).some(b => has(b, 'adjective'))) return true;
  if (adj && ly && [...bases(ly[1]), ly[1] + 'le'].some(b => has(b, 'adjective'))) return true;
  if (/Verb/.test(labels) && [key + 'd', key + 'ed', key.replace(/(.)$/, '$1$1') + 'ed'].some(k => has(k))) return true;
  return false;
}

// Adds the Anglish words for each Kanish word the sheet has nowhere (no key for it, and not a form of a sheet word),
// best fit first: the entry that gives the Kanish word as an earlier meaning, then the one with fewer meanings.
// Returns those Kanish words.
function addAnglish(L, anglish) {
  const byKanish = L.byKanish, sheet = new Map(byKanish);
  const known = new Set(Object.keys(anglish));
  for (const byPos of Object.values(anglish)) for (const list of Object.values(byPos)) for (const o of list) known.add(String(o.anglish_word).toLowerCase());
  for (const list of byKanish.values()) for (const e of list) known.add(e.sw.toLowerCase());
  const grammarWord = k => GRAMMAR_WORDS_EN.has(k) || L.pronouns.has(k) || L.modals.has(k) || k in EN_NUM || k in EN_SCALE
    || k in EN_ORD || !!ordValue(k) || SUB_EN.has(k) || COORD_EN.has(k) || WH_EN.has(k);
  const keys = new Set();
  for (const [key, byPos] of Object.entries(anglish)) {
    if (!/^[a-z]+$/.test(key) || sheet.has(key) || grammarWord(key) || !byPos || typeof byPos !== 'object') continue;
    if (formOfSheetWord(L, sheet, key, Object.keys(byPos).join(' '))) continue;
    const list = [], seen = new Set();
    for (const [label, opts] of Object.entries(byPos)) {
      const types = ANGLISH_POS.filter(([re]) => re.test(label)).map(([, t]) => t);
      if (!types.length || !Array.isArray(opts)) continue;
      const fit = opts.map((o, n) => ({ o, n, at: glossAt(o.definitions, key) }))
        .filter(x => x.at[0] >= 0 && /^[a-z]+$/i.test(x.o.anglish_word || ''));
      fit.sort((a, b) => a.at[0] - b.at[0] || a.at[1] - b.at[1] || a.n - b.n);
      for (const { o } of fit) {
        const sw = anglishSpelling(o.anglish_word, o.anglish_spelling, known);
        for (const type of types) {
          if (seen.has(sw + '|' + type)) continue;
          seen.add(sw + '|' + type);
          list.push({ ...parseEntry({ swanish: sw, kanish: key, type }), anglish: true });
        }
      }
    }
    if (list.length) { byKanish.set(key, list); keys.add(key); }
  }
  return keys;
}

// sense: the gloss's qualifier the context asks for ("down" for "lie (down)"), unless the reader chose;
// cased: how the Kanish word was written ('lower' yule, 'upper' Yule inside a sentence), for glosses that differ only so
function lookup(L, keys, pos, sense, cased) {
  // the sheet first: "greater" is great + -er before the Anglish dictionary's sƿiþer
  return lookupIn(L, keys, pos, sense, cased, false) || (L.fromAnglish.size ? lookupIn(L, keys, pos, sense, cased, true) : null);
}
function lookupIn(L, keys, pos, sense, cased, anglish) {
  for (const k of keys) {
    if (!k) continue;
    const list = L.byKanish.get(k);
    if (!list || L.fromAnglish.has(k) !== anglish) continue;
    const ok = pos ? list.filter(e => pos.some(p => e.pos.has(p))) : [...list];
    // the page sends the pick in lower case: Usartiscƿifman comes as usartiscƿifman
    const pref = L.prefs?.get(k)?.toLowerCase();
    const at = pref ? ok.findIndex(e => [e.sw, ...e.variants].some(v => v.toLowerCase() === pref)) : -1;
    if (at > 0) ok.unshift(...ok.splice(at, 1));   // the reader chose this one
    // "I went to Semungo": the country, not Semungo (man) or Semungo (language), which sort before it;
    // those come when the context asks (sense, or genNP for "a Semungo")
    if (at < 0) {
      const side = e => /^(man|woman|language)$/.test(e.quals?.get(k) || '');
      const plain = ok.filter(e => !side(e));
      if (plain.length && plain.length < ok.length) ok.splice(0, ok.length, ...plain, ...ok.filter(side));
    }
    const s = sense && at < 0 ? ok.findIndex(e => e.quals?.get(k) === sense) : -1;
    if (s > 0) ok.unshift(...ok.splice(s, 1));
    if (cased && at < 0 && s < 0) {
      const fits = e => !!e.capital?.has(k) === (cased === 'upper');
      if (ok.some(fits) && !ok.every(fits)) ok.splice(0, ok.length, ...ok.filter(fits), ...ok.filter(e => !fits(e)));
    }
    if (ok.length) return { entry: ok[0], key: k, alts: ok.slice(1).map(e => e.sw) };
  }
  return null;
}

/* ---------- Tokens ---------- */

function normWord(s) {
  const w = (s || '').toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{M}\p{N}'-]/gu, '');   // \p{M}: रसनभूमि keeps its vowel signs
  return w;
}

// Possible root forms of an inflected Kanish word: shining -> shine, stopped -> stop, plays -> play.
// noun: no past-tense root, "the bed" is not be
function enRoots(word, noun) {
  const out = [word];
  const add = s => { if (s && s.length > 1 && !out.includes(s)) out.push(s); };
  for (const [re, fix] of [[/^(.+)ing$/, ''], [/^(.+)ed$/, ''], [/^(.+)es$/, ''], [/^(.+)s$/, '']]) {
    if (noun && re.source === '^(.+)ed$') continue;
    const m = word.match(re);
    if (!m) continue;
    const b = m[1] + fix;
    add(b);
    add(b + 'e');
    if (/(.)\1$/.test(b)) add(b.slice(0, -1));
    if (/i$/.test(b)) add(b.slice(0, -1) + 'y');
  }
  return out;
}

// compromise marks "rain" plural before "are"; only a changed or -s form is plural.
function isPlural(t) {
  return t.tags.has('Plural') && (t.root !== t.word || /s$/.test(t.word));
}

// "books", "rules": a lexical verb in the -s form of the present, which only a singular subject takes
function presentSg(t) {
  return !!t && !t.be && !t.have && !t.do && !t.modal && t.tags.has('PresentTense') && /[^s]s$/.test(t.word);
}

function makeToken(t) {
  const word = normWord(t.implicit || t.normal || t.text);
  if (!word) return null;
  const tags = new Set(t.tags);
  if (word === 'worth' && tags.has('Verb')) {        // compromise reads "it is worth it" as a verb
    for (const x of [...tags]) if (/Verb|Tense|Infinitive/.test(x)) tags.delete(x);
    tags.add('Adjective');
  }
  // kitten's, kittens'; compromise doesn't always tag "eggs'"
  const possessive = (tags.has('Possessive') && (/'s?$/.test(word) || /^['’]/.test(t.post || '')))
    || (tags.has('Plural') && /s$/.test(word) && /^['’]/.test(t.post || ''));
  if (possessive) tags.add('Possessive');
  const base = possessive ? word.replace(/'s?$/, '') : word;
  let root = t.implicit ? word : normWord(t.root || base) || base;
  if (root === base && EN_PLURALS[base]) {   // irregular plurals compromise doesn't know
    root = EN_PLURALS[base];
    tags.delete('Uncountable'); tags.add('Plural');
  } else if (root === base && /..men$/.test(base) && !EN_MEN_NOT_PLURAL.test(base)) {   // Kanishmen -> Kanishman
    root = base.replace(/men$/, 'man');
    tags.delete('Uncountable'); tags.delete('Singular'); tags.add('Plural');
  }
  const post = t.post || '';
  const text = (t.implicit || t.text || '').replace(/[^\p{L}\p{M}\p{N}'’-]/gu, '').replace(/['’]s?$/, possessive ? '' : '$&');
  return { word: base, root, tags, text: text || base, raw: (t.text || '').trim(), possessive,
    comma: post.includes(','), semi: /[;:]/.test(post), colon: post.includes(':'), paren: t.paren,
    hyphen: post.trim() === '-', end: (post.match(/[.!?]/) || [null])[0] };
}

const EN_PLURALS = { lice: 'louse' };
// Kanishmen, fishermen -> -man; these end in -men but are no plural
const EN_MEN_NOT_PLURAL = /^(abdo|acu|albu|a|agno|bitu|car|ceru|cogno|cycla|dol|fora|ger|grava|hy|lu|no|o|praeno|regi|ru|se|speci|sta|teg|ye)men$/;

const RECIPROCALS = [['each', 'other'], ['one', 'another']];
// State titles that join the country's name in one compound: Kingdom of Kanland -> Kanlandkingric
const STATE_TITLES = new Set(['kingdom', 'republic', 'commonwealth', 'empire', 'duchy', 'archduchy', 'principality',
  'federation', 'confederation', 'realm', 'sultanate', 'emirate', 'khanate', 'caliphate', 'tsardom']);

// "Republic of New Cona": the title, "of" and the capitalised name, as one token
// "Federal Republic of Afanagi": capitalised adjectives before the title join too, with -e: Afanlandforbondiscemeanƿealþ;
// not "a new republic of Afanagi"
function stateCompound(toks, i, L) {
  const stop = p => p.possessive || p.comma || p.semi || p.end;
  const adjs = [];
  let a = i;
  for (let x; adjs.length < 3 && toks[a] && !STATE_TITLES.has(toks[a].word) && !stop(toks[a]) && /^\p{Lu}/u.test(toks[a].text)
    && (x = lookup(L, [toks[a].word], ['adjective'])); a++) adjs.push(x);
  const t = toks[a], of = toks[a + 1];
  if (!t || !STATE_TITLES.has(t.word) || t.comma || t.semi || t.end || !of || of.word !== 'of' || of.comma || of.end) return null;
  let j = a + 2;
  // "republic of mellumren": written in lower case, a name the dictionary knows (one or more words) joins too
  const nameRun = k => {
    for (let n = 4; n >= 1; n--) {
      const ws = toks.slice(k, k + n);
      if (ws.length === n && !ws.slice(0, -1).some(stop) && lookup(L, [ws.map(p => p.word).join(' ')], ['name'])) return n;
    }
    return /^\p{Lu}/u.test(toks[k].text) ? 1 : 0;
  };
  while (toks[j]) {
    const n = nameRun(j);
    if (!n) break;
    j += n;
    if (stop(toks[j - 1])) break;
  }
  const title = j > a + 2 && lookup(L, [t.word], ['noun']);
  if (!title) return null;
  const parts = toks.slice(a + 2, j), last = toks[j - 1];
  const whole = lookup(L, [parts.map(p => p.word).join(' ')], ['name']);
  const name = whole ? whole.entry.sw.replace(/ /g, '-')
    : parts.map(p => { const n = lookup(L, [p.word], ['name']); return n ? n.entry.sw : p.text.replace(/['’]s?$/, ''); }).join('-');
  const key = [...toks.slice(i, a).map(p => p.word), t.word, 'of', ...parts.map(p => p.word)].join(' ');
  return { length: j - i, tok: { ...t, word: key, root: key, head: t.word, text: toks.slice(i, j).map(p => p.text).join(' '),
    phrase: true, compound: name + adjs.map(x => suffix(x.entry.sw, 'e')).join('') + title.entry.sw, tags: new Set(['Noun', 'ProperNoun', 'Singular']),
    possessive: last.possessive, comma: last.comma, semi: last.semi, colon: last.colon, paren: last.paren, hyphen: last.hyphen, end: last.end } };
}

// "Powles' Island": the token is powles, possessive; the dictionary's phrase has the apostrophe
const asWritten = (t, w) => t.word === w || (t.possessive && /'s?$/.test(w) && w.replace(/'s?$/, '') === t.word);

// "By the time I arrived", "even though", "as soon as": compromise tags a conjunction of several words;
// it is one subordinator. Not "that if", "because when": two whole subordinators side by side
function mergeConjunctions(toks, L) {
  const out = [];
  for (let i = 0; i < toks.length;) {
    let j = i;
    while (j < toks.length && toks[j].tags.has('Conjunction') && !COORD_EN.has(toks[j].word) && !toks[j].phrase
      && (j === i || (!toks[j - 1].comma && !toks[j - 1].end && !toks[j - 1].semi))) j++;
    const parts = toks.slice(i, j), words = parts.map(p => p.word);
    if (parts.length >= 2 && (words.some(w => !SUB_EN.has(w) && w !== 'that') || /^as (if|though)$/.test(words.join(' ')))) {
      const last = parts[parts.length - 1], key = words.join(' ');
      out.push({ ...parts[0], word: key, root: key, text: parts.map(p => p.text).join(' '), tags: new Set(['Conjunction']),
        subPhrase: true, parts, possessive: false, comma: last.comma, semi: last.semi, colon: last.colon, paren: last.paren,
        hyphen: last.hyphen, end: last.end });
      i = j;
      continue;
    }
    const t = toks[i++];
    // a conjunction the dictionary has as a phrase: "by the time"; the parser still wants a clause after it
    if (t.phrase && lookup(L, [t.word], ['conjunction'])) t.subPhrase = true;   // "I stay in case it rains": untagged
    out.push(t);
  }
  return out;
}

const LAST_ADJ_AFTER = new Set(['the', 'a', 'an', 'this', 'that', 'these', 'those', 'my', 'your', 'his', 'her', 'its',
  'our', 'their', 'whose', 'every', 'each', 'any', 'no', 'some', 'very']);

function mergePhrases(toks, L) {
  const out = [];
  for (let i = 0; i < toks.length;) {
    const rec = RECIPROCALS.find(p => p.every((w, k) => toks[i + k] && toks[i + k].word === w));
    if (rec) {
      const last = toks[i + 1];
      out.push({ ...toks[i], word: rec.join(' '), root: rec.join(' '), text: toks[i].text + ' ' + last.text,
        tags: new Set(), reciprocal: true, possessive: false, comma: last.comma, semi: last.semi, colon: last.colon, paren: last.paren, hyphen: last.hyphen, end: last.end });
      i += 2;
      continue;
    }
    // "Two Hetland Islanders": the phrase's last word may be in the plural
    const plural = (t, w) => !/s$/.test(w) && (t.word === w + 's' || t.word === w + 'es');
    let hit = L.phrases.find(p => p.every((w, k) => toks[i + k]
      && (asWritten(toks[i + k], w) || toks[i + k].root === w || (k === p.length - 1 && plural(toks[i + k], w)))));
    // "the last year of the war", "his last month": last is the adjective, not gestergere
    const before = toks[i - 1];
    if (hit && hit[0] === 'last' && before && (before.possessive || LAST_ADJ_AFTER.has(before.word))) hit = null;
    // "He came in 1992", "came in May": a date after the particle makes it the preposition, not "come in" (incum)
    const after = hit && toks[i + hit.length];
    if (after && lookup(L, [hit[hit.length - 1]], ['preposition'])
      && (after.tags.has('Date') || after.tags.has('Value') || MONTHS_EN.test(after.word))) hit = null;
    if (!hit) {
      const state = stateCompound(toks, i, L);
      if (state) { out.push(state.tok); i += state.length; continue; }
      out.push(toks[i++]);
      continue;
    }
    const parts = toks.slice(i, i + hit.length);
    const last = parts[parts.length - 1];
    const key = hit.join(' ');
    // The inflected word carries the tense: "feared water", "self-hated" (a hyphenated word inflects at its end)
    const src = parts.find((p, k) => !asWritten(p, hit[k])) || (parts.every(p => p.tags.has('Hyphenated')) ? last : parts[0]);
    const pl = last.word !== hit[hit.length - 1] && (plural(last, hit[hit.length - 1]) || last.tags.has('Plural'));
    out.push({ ...parts[0], tags: pl ? new Set([...[...src.tags].filter(x => x !== 'Singular'), 'Plural']) : src.tags,
      word: pl ? parts.map(p => p.word).join(' ') : key, root: key, head: src.word, text: parts.map(p => p.text).join(' '), phrase: true, parts,
      possessive: last.possessive, comma: last.comma, semi: last.semi, colon: last.colon, paren: last.paren, hyphen: last.hyphen, end: last.end });   // the Elisian Sea's
    i += hit.length;
  }
  return out;
}

/* ---------- Numbers (Numbers and calendar tab) ---------- */

const EN_NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const EN_SCALE = { hundred: 100, thousand: 1000, million: 1e6, billion: 1e9 };
const EN_ORD = { first: 1, second: 2, third: 3, fifth: 5, eighth: 8, ninth: 9, twelfth: 12 };

// fourth, sixteenth, twentieth, hundredth
function ordValue(w) {
  if (EN_ORD[w]) return EN_ORD[w];
  const m = w.match(/^(.+?)(ie)?th$/);
  if (!m) return null;
  const base = m[2] ? m[1] + 'y' : m[1];
  return EN_NUM[base] || EN_SCALE[base] || null;
}

// 345 -> 3, 100, 40, 5: the parts of the compound in order; 100 and 1000 alone have no "oon"
function numberParts(n) {
  const out = [];
  for (const s of [1e9, 1e6, 1000, 100]) {
    if (n < s) continue;
    const m = Math.floor(n / s);
    if (m > 1) out.push(...numberParts(m));
    out.push(s);
    n %= s;
  }
  if (n >= 20) { out.push(Math.floor(n / 10) * 10); n %= 10; }
  if (n > 0) out.push(n);
  return out;
}

// Numbers join into one word like compound nouns: þrehundredfoƿertifif; an ordinal changes only its last part
function swNumber(n, ordinal, L) {
  const parts = numberParts(n);
  const words = parts.map((v, k) => (ordinal && k === parts.length - 1 ? L.numbers.ordinal : L.numbers.cardinal).get(v));
  return parts.length && words.every(Boolean) ? words.join('') : null;
}

// 350897 as the parts of its Swanish word, for the speaker: þre hundred fifti þousund eight hundred nineti seven;
// as an ordinal only the last part changes: 21. tƿenti first
export function numberWords(n, grammar, ordinal = false) {
  const list = grammar.numbers?.list || [];
  const cardinal = new Map(list.map(x => [x.value, x.cardinal])), ordinals = new Map(list.map(x => [x.value, x.ordinal]));
  const parts = numberParts(n);
  const words = parts.map((v, k) => (ordinal && k === parts.length - 1 ? ordinals : cardinal).get(v));
  return words.length && words.every(Boolean) ? words : null;
}

function numberToken(parts, info, L) {
  const last = parts[parts.length - 1];
  // written numerals stay; an ordinal numeral takes a full stop (Numbers tab note): 20th -> 20.
  const sw = info.digits ? info.digits + (info.ordinal ? '.' : '') : swNumber(info.value, info.ordinal, L);
  const key = parts.map(p => p.word).join(' ');
  return { word: key, root: key, tags: new Set(['Value', info.ordinal ? 'Ordinal' : 'Cardinal']),
    text: parts.map(p => p.text).join(' '), possessive: false, comma: last.comma, semi: last.semi, colon: last.colon, paren: last.paren, hyphen: last.hyphen, end: last.end,
    number: { ...info, sw } };
}

// "three hundred and forty-five", "twenty-first", "a hundred", "1992", "20th": one token each
function groupNumbers(toks, L) {
  const out = [];
  for (let i = 0; i < toks.length;) {
    const t = toks[i];
    if (t.phrase || t.reciprocal) { out.push(t); i++; continue; }
    const dOrd = t.word.match(/^(\d+)(st|nd|rd|th)$/);
    if (dOrd || (/^\d+$/.test(t.word) && t.tags.has('Value'))) {
      out.push(numberToken([t], { value: +(dOrd ? dOrd[1] : t.word), ordinal: !!dOrd, digits: dOrd ? dOrd[1] : t.raw || t.word }, L));
      i++;
      continue;
    }
    const isNum = x => x && x.tags.has('Value') && !x.phrase && (EN_NUM[x.word] || EN_SCALE[x.word] || ordValue(x.word));
    let k = i;
    if ((t.word === 'a' || t.word === 'an') && !t.comma && EN_SCALE[toks[i + 1]?.word]) k++;   // a hundred
    const run = [];
    while (isNum(toks[k])) {
      const x = toks[k++];
      run.push(x);
      if (!EN_NUM[x.word] && !EN_SCALE[x.word]) break;   // an ordinal ends the number
      if (x.comma || x.semi || x.end) break;
      if (toks[k]?.word === 'and' && run.some(r => EN_SCALE[r.word]) && isNum(toks[k + 1])) k++;   // hundred and five
    }
    if (!run.length) { out.push(t); i++; continue; }   // "no one" is nay oon (UDHR tab)
    let total = 0, cur = 0, ordinal = false;
    for (const x of run) {
      const v = EN_NUM[x.word] || EN_SCALE[x.word] || ordValue(x.word);
      if (!EN_NUM[x.word] && !EN_SCALE[x.word]) ordinal = true;
      if (v >= 1000) { total += (cur || 1) * v; cur = 0; }
      else if (v === 100) cur = (cur || 1) * 100;
      else cur += v;
    }
    out.push(numberToken(toks.slice(i, k), { value: total + cur, ordinal }, L));
    i = k;
  }
  return out;
}

// "ten times", "two-fold": one word with the suffix -fold (Affix section): tenfold, tƿeinfold
function foldNumbers(toks, L) {
  const out = [];
  for (let i = 0; i < toks.length; i++) {
    const a = toks[i], b = toks[i + 1];
    // compromise does not read "two" in "two-fold" as a number
    const hyph = !a.number && b?.word === 'fold' && a.tags.has('Hyphenated') && (EN_NUM[a.word] || EN_SCALE[a.word]);
    const sw = a.number ? !a.number.ordinal && a.number.sw : hyph && swNumber(hyph, false, L);
    if (!sw || a.comma || a.semi || a.end || !b || (b.word !== 'times' && b.word !== 'fold')) {
      out.push(a);
      continue;
    }
    const adj = b.word === 'fold' && !b.comma && !b.end && !!toks[i + 2]?.tags.has('Noun');   // "a two-fold rise"
    out.push({ word: a.word + 'fold', root: a.word + 'fold', tags: new Set([adj ? 'Adjective' : 'Adverb']),
      text: a.text + (/-$/.test(a.text) ? '' : ' ') + b.text, possessive: false, comma: b.comma, semi: b.semi, colon: b.colon, paren: b.paren, end: b.end,
      number: { ...(a.number || { value: hyph }), sw: sw + 'fold' } });
    i++;
  }
  return out;
}

function classify(t, L) {
  const w = t.word;
  t.be = BE_EN[w] || null;
  t.have = HAVE_EN[w] || null;
  t.do = DO_EN[w] || null;
  t.modal = L.modals.get(w) || MODALS_EXTRA[w] || null;
  t.neg = w === 'not';
  t.pron = L.pronouns.get(w) || null;
  t.coord = COORD_EN.has(w);
  t.prepEntry = lookup(L, [w], ['preposition']);
  const closed = t.be || t.have || t.do || t.modal || t.neg || t.pron || t.coord
    || ARTICLES_EN[w] || DEMONSTRATIVES_EN[w] || L.quantifiers.has(w);
  const entries = L.byKanish.get(w) || (t.phrase && L.byKanish.get(t.root)) || [];   // "hetland islanders": the phrase's key
  // "a city located in Boka": the dictionary has located only as an adjective (gelegen), with no verb "locate",
  // so it is never a finite verb ("I saw that a city located ...")
  if (!t.phrase && !closed && t.tags.has('PastTense') && entries.some(e => e.pos.has('adjective'))
    && !lookup(L, [L.infinitive(w), L.pastInfinitive(w), ...enRoots(w)].filter(x => x && x !== w), ['verb'])) {
    t.tags = new Set([...t.tags].filter(x => x !== 'PastTense'));
    t.tags.add('Participle');
  }
  // Words the dictionary only knows as function words (soon, tomorrow, up) are not nouns or verbs.
  // "next" is an adjective and an adverb: not function-only
  // "seen" is the particle of "gescitlic seen", but in "have seen" the participle of behold
  const verbParticiple = t.tags.has('Participle') && !closed && L.infinitive(w) !== w && !!lookup(L, [L.infinitive(w)], ['verb']);
  const functionOnly = !verbParticiple && entries.length && entries.every(e =>
    ['adverb', 'phrase', 'particle', 'preposition', 'conjunction'].some(p => e.pos.has(p))
    && !['noun', 'verb', 'adjective'].some(p => e.pos.has(p)));
  const tag = x => t.tags.has(x);
  if (t.compound) {
    t.isNoun = true; t.isVerb = false; t.isAdj = false; t.isAdv = false;
  } else if (t.phrase) {
    const e = (t.tags.has('Plural') && t.word !== t.root && entries.find(x => x.pos.has('noun'))) || entries[0];   // "two New Conans": the people
    t.isNoun = e.pos.has('noun') || e.pos.has('name');
    t.isVerb = e.pos.has('verb');
    t.isAdj = e.pos.has('adjective');
    t.isAdv = !t.isNoun && !t.isVerb && !t.isAdj;
  } else if (/^(yesterday|today|tonight)$/.test(w)) {   // time words used as adverbs
    t.isNoun = false; t.isVerb = false; t.isAdj = false; t.isAdv = true;
  } else {
    t.isNoun = !closed && !functionOnly && tag('Noun') && !tag('Pronoun') && !tag('Value');
    t.isVerb = !closed && !functionOnly && tag('Verb') && !tag('Particle');
    t.isAdj = !closed && !functionOnly && (tag('Adjective') || tag('Value') || ADJECTIVE_LIKE.has(w));
    t.isNumber = tag('Value');
    t.isAdv = !closed && !t.prepEntry && (tag('Adverb') || entries.some(e => e.pos.has('adverb') || e.pos.has('phrase')));
  }
  t.isParticle = !t.phrase && !verbParticiple && (tag('Particle') || entries.some(e => e.pos.has('particle')));
}

/* ---------- Parser: Kanish clause structure ---------- */

class Parser {
  constructor(toks, L) { this.t = toks; this.i = 0; this.L = L; }
  get done() { return this.i >= this.t.length; }
  peek(k = 0) { return this.t[this.i + k]; }
  next() { return this.t[this.i++]; }

  // --- word tests ---
  isAux(t) { return !!(t && (t.be || t.have || t.do || t.modal)); }
  isVerbTok(t) { return !!(t && (this.isAux(t) || (t.isVerb && !t.isParticle && !t.prepEntry))); }
  isFinite(t) {
    if (!t) return false;
    if (t.be) return t.be === 'present' || t.be === 'past';
    if (t.have) return t.have !== 'ung';
    if (t.do || t.modal) return true;
    return t.isVerb && !t.isParticle && !t.prepEntry && !t.isNoun
      && (t.tags.has('PastTense') || t.tags.has('PresentTense')) && !t.tags.has('Gerund');
  }
  isNounTok(t) { return !!(t && t.isNoun && !t.pron); }
  isAdjTok(t) { return !!(t && t.isAdj && !t.isNoun); }
  // "the bright new sun": compromise read bright as an adverb, but the dictionary only has the adjective
  adjOnly(t) {
    return !!(t && t.tags.has('Adverb') && lookup(this.L, [t.word], ['adjective']) && !lookup(this.L, [t.word], ['adverb']));
  }
  // "very old", "most famous", "widely known" before a noun: the degree word belongs to the adjective
  degreeAdjAt(i) {
    const t = this.t[i], a = this.t[i + 1], prev = this.t[i - 1];
    if (!t || !a || t.comma || t.coord || t.pron) return false;
    // "well-known": compromise may read the first half as a noun
    const hyphened = t.hyphen && lookup(this.L, [t.word], ['adverb']) && !lookup(this.L, [t.word], ['noun', 'adjective']);
    if (!hyphened && (t.isAdj || !(t.isAdv || t.tags.has('Adverb')))) return false;
    if (!hyphened && !DEGREE_ADJ_EN.test(t.word) && !(/ly$/.test(t.word) && !DEGREE_EN.test(t.word))) return false;
    // "Most old people sleep.": without a determiner, most is the quantifier
    if (/^(most|least)$/.test(t.word) && !(prev && (ARTICLES_EN[prev.word] || prev.possessive || prev.pron?.slots.includes('genitive')))) return false;
    return (this.isAdjTok(a) || this.adjOnly(a) || this.degreeAdjAt(i + 1)) && !a.isNumber && !(a.comma && !this.isAdjTok(this.t[i + 2])) && this.nominalAt(i + 1);
  }
  nominalAt(i) {
    // An adjective run ending in a noun, or a noun.
    for (let k = i; k < this.t.length; k++) {
      const t = this.t[k];
      if (this.isNounTok(t) || t.reciprocal) return true;
      if (this.degreeAdjAt(k)) continue;
      // "no one"; "of 200, Afanagi": a number before a comma is the noun
      if (t.isNumber && (t.comma || t.semi || (!this.isNounTok(this.t[k + 1]) && !this.isAdjTok(this.t[k + 1])))) return true;
      if (this.isAdjTok(t) && t.comma && !this.isAdjTok(this.t[k + 1])) return false;   // "independent, trust"
      if (this.isAdjTok(t) || (t.coord && t.word !== 'but')) continue;
      return false;
    }
    return false;
  }
  detAt(i) {
    const t = this.t[i];
    if (!t) return null;
    if (ARTICLES_EN[t.word]) return ARTICLES_EN[t.word];
    const nominal = this.nominalAt(i + 1);
    if (t.pron && t.pron.slots.includes('genitive')) {
      const alwaysDet = !t.pron.slots.some(s => s === 'nominative' || s === 'accusative' || s === 'possessive');
      return nominal || alwaysDet ? { type: 'poss', pron: t.pron } : null;
    }
    if (DEMONSTRATIVES_EN[t.word]) {
      const d = DEMONSTRATIVES_EN[t.word];
      if (nominal) return { type: 'dem', ...d };
      if ((t.word === 'that' && !this.thatAlone(i)) || t.word === 'which') return null;
      return { type: 'dem', ...d, alone: true };
    }
    const q = this.L.quantifiers.get(t.word);
    if (q) return { type: 'quant', entry: q };
    return null;
  }
  // "that" standing for a thing: "about that", "With that, she left.", "I like that."
  // Not the "that" of "He said that the king died" or "in that he was right".
  thatAlone(i) {
    const t = this.t[i], prev = this.t[i - 1];
    if (t.comma || t.semi || t.end || !this.t[i + 1]) return true;
    // the subject: "That means war.", "What does that mean?", "Is that the king?"; not "It is that he left"
    if ((!prev || prev.end || prev.semi) && this.isFinite(this.t[i + 1])) return true;
    if (prev && this.isAux(prev) && !prev.comma && !this.npThenFinite(i + 1)) return true;
    const clauseAfter = ['in', 'except', 'save'].includes(prev?.word);   // only these take a "that" clause
    return !!(prev && prev.prepEntry && !prev.comma && !(clauseAfter && this.npThenFinite(i + 1)));
  }
  startsNP(i) {
    const t = this.t[i];
    if (!t) return false;
    if (t.pron) return !t.pron.interrogative;
    if (t.reciprocal) return true;
    if (this.detAt(i)) return true;
    if (this.isNounTok(t)) return true;
    if (this.isAdjTok(t) && this.nominalAt(i)) return true;
    if (this.degreeAdjAt(i)) return true;   // "really big houses"
    return !!lookup(this.L, [t.word], ['pronoun']) && !t.be;
  }
  // Does an NP start at i and a finite verb follow it?
  npThenFinite(i) {
    if (!this.startsNP(i)) return false;
    const save = this.i;
    this.i = i;
    const np = this.parseNP({ subject: true, probe: true });
    const t = this.peek();
    // a finite verb, or the subjunctive be of "whether it be"; a comma before it ends a list item instead
    const ok = !!np && !this.t[this.i - 1].comma && (this.isFinite(t) || (t && t.be === 'base'));
    this.i = save;
    return ok;
  }
  subordinatorAt(i) {
    const t = this.t[i];
    if (!t || !(SUB_EN.has(t.word) || t.subPhrase)) return false;
    return this.npThenFinite(i + 1);
  }
  adverbAt(i) {
    const t = this.t[i];
    if (t && t.isAdj && !t.comma && this.nominalAt(i + 1)) return false;   // "Next year is old": next is the noun's
    return !!(t && t.isAdv && !t.isParticle && !this.isVerbTok(t) && !t.coord);
  }
  // Where the next finite verb from i is
  finiteFrom(i) {
    let j = i;
    while (j < this.t.length && !this.isFinite(this.t[j])) j++;
    return j;
  }
  // Is there a finite verb between i and the end of the clause?
  finiteAhead(i) {
    for (let k = i; k < this.t.length; k++) {
      const t = this.t[k];
      if (SUB_EN.has(t.word) || t.subPhrase || t.word === 'that' || t.coord) return false;
      if (this.isFinite(t)) return true;
      if (t.comma) return false;
    }
    return false;
  }
  // Retag a word compromise read as a noun or adjective: "the rain stops", "was shining".
  // The dictionary verb whose past participle t is: considered → consider
  participleKey(t) {
    return [this.L.infinitive(t.word), this.L.pastInfinitive(t.word), ...enRoots(t.word)]
      .find(k => k && k !== t.word && /^(pp|pastpp)$/.test(this.L.verbFormOf(t.word, k) || '') && lookup(this.L, [k], ['verb'])) || null;
  }
  asVerb(t, tense) {
    t.isNoun = false; t.isAdj = false; t.isVerb = true;
    t.tags = new Set([...t.tags].filter(x => x !== 'Noun' && x !== 'Plural' && x !== 'Adjective'));
    t.tags.add('Verb');
    if (tense) t.tags.add(tense);
    const hit = lookup(this.L, enRoots(t.word), ['verb']);
    if (hit) t.root = hit.key;
  }
  // "dignity and rights": compromise read the noun as a verb
  asNoun(t) {
    t.isVerb = false; t.isAdj = false; t.isNoun = true;
    t.tags = new Set([...t.tags].filter(x => !/Verb|Tense|Infinitive/.test(x)));
    t.tags.add('Noun');
    if (/s$/.test(t.word)) { t.tags.add('Plural'); t.root = t.word.replace(/s$/, ''); }
  }
  nounReadable(t) {
    return !!(t && t.isVerb && !t.ingPhrase && !this.isAux(t) && lookup(this.L, enRoots(t.word), ['noun']));
  }
  // "race, colour, sex": a list item compromise read as a verb
  listNounAt(i) {
    const t = this.t[i];
    return this.nounReadable(t) && (t.comma || !!t.end || !this.startsNP(i + 1));
  }

  // --- sentence and clauses ---
  parseTop(question) {
    const clauses = [];
    const tag = question ? this.tagAt() : -1;
    if (tag > 0) {   // "Good day, is it not?": what comes before the question keeps statement order
      clauses.push(...new Parser(this.t.slice(0, tag), this.L).parseTop(false));
      this.i = tag;
    }
    let prev = this.parseMain(question, null);
    clauses.push({ clause: prev });
    while (!this.done) {
      const start = this.i;
      const t = this.peek();
      if (t.coord) {
        this.i++;
        const shared = this.isVerbTok(this.peek()) && !this.startsNP(this.i);
        prev = this.parseMain(question, shared ? prev : null);
        clauses.push({ conj: t, clause: prev });
      } else if (this.t[this.i - 1]?.comma && t.isVerb && t.tags.has('Gerund') && /ing$/.test(t.word) && !this.isAux(t)) {
        // "Maarv is one city, dating back to 2300": a participle phrase, no clause of its own; stem + -ung
        const c = { kind: 'main', front: [], rest: [], question };
        c.rest = [{ kind: 'raw', tok: this.next() }, ...this.parseRest(c, {})];
        prev = c;
        clauses.push({ clause: c });
      } else if (this.t[this.i - 1]?.comma && this.isVerbTok(t) && !this.startsNP(this.i)) {
        prev = this.parseMain(question, prev);   // "Walk, run, jump!": the verb shares the clause before it
        clauses.push({ clause: prev });
      } else {
        prev = this.parseMain(question, null);
        clauses.push({ clause: prev });
      }
      if (this.i === start) clauses.push({ clause: { kind: 'main', raw: this.next(), rest: [], front: [] } });
    }
    return clauses;
  }

  parseMain(question, shared) {
    const c = { kind: 'main', front: [], rest: [], question };
    if (shared) {   // "... and should act ...": the subject is the previous clause's
      c.elided = true;
      c.sharedWith = shared;
      c.chain = this.parseChain();
      c.rest = this.parseRest(c, {});
      return c;
    }
    if (this.interjectionAt(this.i)) c.interjection = this.next();   // "Yes, it is better."
    if (this.peek()?.word === 'let' && this.peek(1)?.word === 'us') {   // "let's go"
      this.i += 2;
      c.imperative = true; c.letUs = true;
      c.chain = this.parseChain();
      c.rest = this.parseRest(c, {});
      return c;
    }
    if (!question && this.questionAt(this.i)) question = c.question = true;   // "Are you dead."
    if (question && this.peek()?.prepEntry && WH_EN.has(this.peek(1)?.word)) {   // "With whom did she walk?"
      const prep = this.next();
      c.wh = this.parseWh();
      c.wh.prep = prep;
    }
    if (question && !c.wh && this.peek()?.word && WH_EN.has(this.peek().word)) c.wh = this.parseWh();
    if (!question && this.infSubjectAt(this.i)) {   // "To sing is good.": the infinitive is the subject
      this.i++;
      if (!this.isVerbTok(this.peek())) this.asVerb(this.peek(), 'Infinitive');   // compromise read "walk" as a noun
      const inf = { kind: 'inf', rest: [] };
      inf.chain = this.parseChain();
      inf.rest = this.parseRest(inf, { stopAtVerb: true });
      c.subject = { kind: 'np', inf, pps: [], number: 'singular', person: '3sg' };
      c.chain = this.parseChain();
      c.rest = this.parseRest(c, {});
      return c;
    }
    if (!question && !c.wh && this.ingSubjectAt(this.i)) {   // "Being old is hard.": the -ing phrase is the subject
      const ing = { kind: 'main', front: [], rest: [], question: false };
      ing.rest = [{ kind: 'raw', tok: this.next() }, ...this.parseRest(ing, { stopAtVerb: true })];
      c.subject = { kind: 'np', ing, pps: [], number: 'singular', person: '3sg' };
      c.chain = this.parseChain();
      c.rest = this.parseRest(c, {});
      return c;
    }
    if (!c.wh) {
      for (;;) {
        const t = this.peek();
        if (!t) break;
        // "Constituting a mainland territory of ..., Kanland is bordered": a participle phrase takes the first place
        if (!c.front.length && !question && (t.isVerb || t.be || t.have) && /ing$/.test(t.word) && (!this.isAux(t) || t.be === 'ung' || t.have === 'ung')) {
          let k = this.i;
          while (this.t[k] && !this.t[k].comma && !this.t[k].end && !this.t[k].semi) k++;
          const n = this.t[k + 1];
          if (this.t[k]?.comma && n && !/ing$/.test(n.word) && this.npThenFinite(k + 1)) {
            const sub = new Parser(this.t.slice(this.i, k + 1), this.L);
            sub.i = 1;
            const ph = { kind: 'main', front: [], rest: [], question: false };
            // "Having seen him, ...": hafung hin geseen, the participle last
            const pp = t.have === 'ung' && sub.peek()?.isVerb && sub.peek().tags.has('PastTense') ? sub.next() : null;
            if (pp) { sub.asVerb(pp, 'Participle'); ph.perfectPP = pp; }
            ph.rest = [{ kind: 'raw', tok: t }, ...sub.parseRest(ph, {})];
            c.front.push({ kind: 'ing', clause: ph });
            this.i = k + 1;
            continue;
          }
        }
        if (this.subordinatorAt(this.i)) {
          const save = this.i;
          const sub = this.parseSub({ fronted: true });
          if (!this.done) { c.front.push({ kind: 'sub', clause: sub }); continue; }
          this.i = save;   // nothing follows: "Once wild animals lived here" has an adverb, not a clause
          c.front.push({ kind: 'adv', tok: this.next() });
          continue;
        }
        if (this.adverbAt(this.i)) { c.front.push({ kind: 'adv', tok: this.next() }); continue; }
        if (t.prepEntry && !question && this.startsNP(this.i + 1)) { c.front.push(this.parsePP({ subject: true })); continue; }
        // "After eating dinner, we slept.": the -ing phrase up to the comma takes the first place
        if (t.prepEntry && !question && !t.comma && this.gerundAt(this.i + 1)) {
          let k = this.i + 1;
          while (this.t[k] && !this.t[k].comma && !this.t[k].end && !this.t[k].semi) k++;
          if (this.t[k]?.comma && this.npThenFinite(k + 1)) {
            const sub = new Parser(this.t.slice(this.i, k + 1), this.L);
            c.front.push(sub.parsePP({}));
            this.i = k + 1;
            continue;
          }
        }
        // "At last we arrived": a preposition with an adjective alone takes the first place
        const a = this.peek(1);
        if (t.prepEntry && !question && a && !a.isNumber && !this.isVerbTok(a) && lookup(this.L, [a.word], ['adjective'])
          && this.npThenFinite(this.i + 2)) {
          c.front.push({ kind: 'adjpp', prep: this.next(), adj: this.next() });
          continue;
        }
        if (this.timeNPAt(this.i) && this.npThenFinite(this.i + this.timeNPAt(this.i))) {   // "That day the king said no."
          const f = this.parseTimeNP();
          if (f) { c.front.push(f); continue; }
        }
        break;
      }
    }
    const t = this.peek();
    if (!t) return c;
    // "Race, colour, sex and language.": a list opens the clause, though compromise reads race as a verb
    if (t.comma && this.commaRunAt(this.i + 1) && this.nounReadable(t) && !lookup(this.L, enRoots(t.word), ['verb'])) this.asNoun(t);
    if (question && !c.wh && this.isAux(t)) {                 // Has the sun shone?
      const fin = this.next();
      const negFirst = this.peek()?.neg ? !!this.next() : false;   // "Hasn't the sun shone?"
      c.subject = this.parseNP({ subject: true, afterBe: !!fin.be, afterDo: !!(fin.do || fin.modal) });
      c.chain = this.parseChain(fin, negFirst);
    } else if (c.wh && c.wh.np && !c.wh.prep && !(this.isAux(t) && this.startsNP(this.i + (this.peek(1)?.neg ? 2 : 1)))) {   // Which kitten jumped?
      c.subject = c.wh.np; c.whSubject = true;
      c.chain = this.parseChain();
    } else if (c.wh && !c.wh.np && !this.isAux(t) && this.isFinite(t) && this.startsNP(this.i + 1)) {   // Whither goes the king?
      const fin = this.next();
      c.subject = this.parseNP({ subject: true });
      c.chain = this.parseChain(fin);
    } else if (c.wh && this.isAux(t)) {                       // When will the rain stop?
      const fin = this.next();
      const negFirst = this.peek()?.neg ? !!this.next() : false;   // "When didn't the kitten jump?"
      c.subject = this.parseNP({ subject: true, afterBe: !!fin.be, afterDo: !!(fin.do || fin.modal) });
      c.chain = this.parseChain(fin, negFirst);
    } else if ((!c.front.length || this.afterFrontComma()) && !c.wh && this.imperativeAt(this.i)) {   // Go away!
      c.imperative = true;
      c.chain = this.parseChain();
    } else {
      c.subject = this.parseNP({ subject: true });
      // "The king, who is old, sleeps.": after the comma compromise read sleeps as a noun; it is the verb
      const v = this.peek();
      if (v && this.t[this.i - 1]?.comma && v.isNoun && !v.pron && !this.isVerbTok(v)
        && ((v.tags.has('Plural') && /s$/.test(v.word)) || (c.subject?.number === 'plural' && !v.tags.has('Plural')))
        && lookup(this.L, enRoots(v.word), ['verb']) && !this.finiteAhead(this.i + 1)) this.asVerb(v, 'PresentTense');
      // "The king that day said no.": the time phrase goes after the verb
      if (this.timeNPAt(this.i) && this.isFinite(this.t[this.i + this.timeNPAt(this.i)])) c.preTime = this.parseTimeNP();
      c.chain = this.parseChain();
    }
    c.rest = this.parseRest(c, {});
    // "Here comes the king", "There lies the book": the subject follows the verb
    if (!c.subject && !c.wh && !question && !c.imperative && c.front.length && c.chain && !c.chain.empty
      && c.rest[0]?.kind === 'np') c.subject = c.rest.shift();
    if (c.preTime) c.rest.unshift(c.preTime);
    return c;
  }

  // "Being old is hard", "Singing songs is fun": an -ing word with its own object or complement, then the verb
  gerundAt(i) {
    const t = this.t[i];
    if (!t || !/ing$/.test(t.word) || t.phrase) return false;
    return t.be === 'ung' || t.have === 'ung' || (t.isVerb && t.tags.has('Gerund') && !this.isAux(t));
  }
  ingSubjectAt(i) {
    const t = this.t[i], n = this.t[i + 1];
    if (!t || !n || t.comma || !/ing$/.test(t.word) || this.isFinite(n)) return false;
    const ing = t.be === 'ung' || t.have === 'ung' || (t.isVerb && t.tags.has('Gerund') && !this.isAux(t));
    return ing && this.finiteAhead(i + 1);
  }
  infSubjectAt(i) {
    const v = this.t[i + 1];
    if (this.t[i]?.word !== 'to' || !v || v.pron || this.t[i].comma) return false;
    const verb = this.isVerbTok(v) || (!!lookup(this.L, enRoots(v.word), ['verb']) && !this.detAt(i + 1));
    return verb && this.finiteAhead(i + 2);
  }

  // How many words a time phrase at i has (0 for none): "that day", "the following day", "the next day"
  timeNPAt(i) {
    const t = this.t[i], n = this.t[i + 1];
    if (!t || !n || t.comma) return 0;
    const timeNoun = x => !!x && (TIME_NOUNS_EN.has(x.word) || TIME_NOUNS_EN.has(x.word.replace(/s$/, '')));
    if (t.word === 'the' && n.phrase && n.word.split(' ').some(w => TIME_NOUNS_EN.has(w))) return 2;   // the following day
    if (t.word === 'the' && ['next', 'last'].includes(n.word) && !n.comma && timeNoun(this.t[i + 2])) return 3;   // the next day
    return TIME_DETS_EN.has(t.word) && timeNoun(n) ? 2 : 0;
  }
  // determiner and noun only: "that day", not "that day kings"
  parseTimeNP() {
    const len = this.timeNPAt(this.i);
    const sub = new Parser(this.t.slice(this.i, this.i + len), this.L);
    const np = sub.parseSimpleNP({ probe: true });
    if (!np || sub.i !== len) return null;
    this.i += len;
    return { kind: 'time', np, last: this.t[this.i - 1] };
  }

  // Where a question starts after a comma when the words before it are no question:
  // "It is a good day, isn't it?", "John, are you coming?". Not "When it rains, will you stay?"
  tagAt() {
    const from = this.interjectionAt(0) ? 1 : 0;   // "Yes, is it?"
    if (this.questionOrderAt(from) || this.subordinatorAt(from)
        || WH_EN.has(this.t[from]?.word) || (this.t[from]?.prepEntry && WH_EN.has(this.t[from + 1]?.word))) return -1;
    for (let k = from; k < this.t.length - 1; k++) if (this.t[k].comma && this.questionOrderAt(k + 1)) return k + 1;
    return -1;
  }
  // "is it", "isn't it", "where is the king"; not a relative clause like ", who is old,"
  questionOrderAt(i) {
    let t = this.t[i];
    if (WH_EN.has(t?.word)) t = this.t[++i];
    return this.isAux(t) && this.startsNP(i + (this.t[i + 1]?.neg ? 2 : 1));
  }

  // "Yes," or "No," before a clause: set apart by its comma, outside the clause's word order
  interjectionAt(i) {
    const t = this.t[i];
    if (!t || !t.comma || !this.t[i + 1]) return false;
    if (t.tags.has('Expression') || lookup(this.L, [t.word], ['interjection'])) return true;
    // "Right, I see.", "Good, we walked.": an adjective set off at the start is a reply word.
    // Not "Red, blue and green", nor adverbs that take the first place ("Next, we walked.").
    // The dictionary decides: compromise reads "Right," as an imperative.
    const adj = x => !!x && !x.isNumber && !!lookup(this.L, [x.word], ['adjective']);
    const n = this.t[i + 1];
    return i === 0 && adj(t) && !lookup(this.L, [t.word], ['adverb', 'verb']) && !n.isAdj && !adj(n) && !n.coord;
  }

  // Question word order without a question mark: "Are you dead.", "When will the rain stop."
  questionAt(i) {
    const t = this.t[i];
    if (!t) return false;
    if (t.prepEntry && WH_EN.has(this.t[i + 1]?.word)) return true;
    if (WH_EN.has(t.word)) {
      const n = this.t[i + 1];
      const j = this.t[i + 2]?.neg ? i + 3 : i + 2;
      return (this.isAux(n) && this.startsNP(j)) || (t.word === 'who' && this.isFinite(n));
    }
    const j = this.t[i + 1]?.neg ? i + 2 : i + 1;   // "Isn't the sun shining."
    if (!this.isAux(t) || !this.startsNP(j)) return false;
    if (t.be === 'ung' || t.have === 'ung') return false;   // "Being a king, ..." is no question
    // "Have a doll!", "Do the work!" are commands; "Have you walked", "Do you play" are questions
    if (['have', 'do', 'be'].includes(t.word)) return !!this.t[j].pron?.slots.includes('nominative');
    return true;
  }

  // "When I go, (please) follow me": the command starts after the fronted clause's comma
  afterFrontComma() {
    const p = this.t[this.i - 1];
    return !!p && (p.comma || (!!p.forced && !!this.t[this.i - 2]?.comma));
  }

  imperativeAt(i) {
    const t = this.t[i];
    if (!t) return false;
    if (t.word === 'be' || t.word === 'have') return true;   // "Be happy!", "Have a doll!"
    if (t.do && this.t[i + 1]?.neg) return true;
    return t.isVerb && !t.isNoun && (t.tags.has('Imperative') || (t.tags.has('Infinitive') && !this.startsNP(i)));
  }

  parseWh() {
    const t = this.peek();
    const d = this.detAt(this.i);
    if (d && (t.word === 'which' || t.word === 'whose')) {
      const np = this.parseNP({ subject: true, noRel: true });
      return { np };
    }
    this.i++;
    if (t.pron) return { np: { kind: 'np', pron: t.pron, tok: t, pps: [], number: 'singular', person: '3sg' } };
    if (t.word === 'what') return { np: { kind: 'np', unknownTok: t, pps: [], number: 'singular', person: '3sg' } };
    const d2 = this.peek();
    // "How many phones do you have?": the question word goes with many or much and its noun phrase
    if (t.word === 'how' && (d2?.word === 'many' || d2?.word === 'much')) {
      if (!this.isAux(this.peek(1)) && this.startsNP(this.i + 1)) return { how: t, np: this.parseNP({ subject: true, noRel: true }) };
      return { adv: t, degree: this.next() };   // "How many do you have?", "How much is it?"
    }
    // "How old is the house?": the adjective or adverb belongs to the question word
    if (t.word === 'how' && d2 && (d2.isAdj || d2.isAdv) && !d2.isNoun && !this.isVerbTok(d2) && !this.isNounTok(this.peek(1))) {
      return { adv: t, degree: this.next() };
    }
    return { adv: t };
  }

  parseSub(opts) {
    const c = { kind: 'sub', front: [], rest: [] };
    const outer = this.fronted;
    if (opts.fronted) this.fronted = true;   // the main clause has yet to come
    if (opts.zeroThat) c.zeroThat = true; else c.conjTok = this.next();
    c.subject = this.parseNP({ subject: true });
    c.chain = this.parseChain();
    c.rest = this.parseRest(c, { fronted: opts.fronted, stopAtVerb: opts.stopAtVerb });
    this.fronted = outer;
    return c;
  }

  // A pronoun and its finite verb: where a clause can start without a comma ("he will laugh")
  pronClauseAt(i) {
    return !!this.t[i]?.pron?.slots.includes('nominative') && !this.t[i].comma && this.isFinite(this.t[i + 1]);
  }
  pronClauseAfter(i) {
    for (let k = i; k < this.t.length; k++) {
      if (this.pronClauseAt(k)) return true;
      if (this.t[k].end) return false;
    }
    return false;
  }
  commaAhead(i) {
    for (let k = i; k < this.t.length; k++) {
      if (this.t[k].comma || this.t[k].semi) return true;
      if (this.t[k].end) return false;
    }
    return false;
  }

  parseChain(pre = null, neg = false) {
    const toks = pre ? [pre] : [];
    const advs = [];
    for (;;) {
      const t = this.peek();
      if (!t) break;
      const last = toks[toks.length - 1];
      // "When I can, help me": the comma ends the chain; not "He was, sadly, killed"
      if (last?.comma && this.t[this.i - 1] === last && !this.adverbAt(this.i)) break;
      if (t.neg) {
        if (last && !this.isAux(last)) break;   // "who sang not walk": not belongs to what follows
        neg = true; this.i++; continue;
      }
      // "go find", "come play": the second verb is an infinitive
      if (last && !last.comma && !this.isAux(last) && ['go', 'come'].includes(last.root) && toks.length && !t.tags.has('PastTense')
        && !t.tags.has('Gerund') && !t.prepEntry && !t.isParticle
        // "He came last.": an adjective with nothing after it is not "to last"
        && !((t.isAdj || t.isAdv || lookup(this.L, [t.word], ['adjective', 'adverb'])) && !this.startsNP(this.i + 1))
        && (t.isVerb && t.tags.has('Infinitive') || (lookup(this.L, [t.word], ['verb']) && !lookup(this.L, [t.word], ['noun'])))) {
        this.asVerb(t, 'Infinitive');
        toks.push(this.next());
        continue;
      }
      if (last && !this.isAux(last)) break;
      if (last && FINITE_ONLY_EN.has(t.word)) break;   // "that you have are new": are is the main clause's
      if (this.adverbAt(this.i)) {   // "often shout", "will soon stop"
        let k = this.i;
        while (this.adverbAt(k) || this.t[k]?.neg) k++;
        if (this.isVerbTok(this.t[k])) { advs.push(this.next()); continue; }
      }
      if (last && last.be && /ing$/.test(t.word) && !this.isVerbTok(t) && !t.prepEntry) {
        this.asVerb(t, 'Gerund');
        toks.push(this.next());
        continue;
      }
      // "He was considered old.": compromise read the participle as an adjective; with more after it, it is the
      // passive, and the participle goes to the end
      if (last && last.be && this.isAdjTok(t) && !t.comma && !t.end && this.peek(1) && !this.peek(1).coord
        && !lookup(this.L, [t.word], ['adjective']) && this.participleKey(t)) {
        this.asVerb(t, 'PastTense');
        toks.push(this.next());
        continue;
      }
      if (last && (last.modal || last.do) && !this.isVerbTok(t) && !t.prepEntry
        && lookup(this.L, [t.word, t.root, ...enRoots(t.word)], ['verb'])) {   // "can jump", "did not jump"
        this.asVerb(t, 'Infinitive');
        toks.push(this.next());
        continue;
      }
      if (this.isVerbTok(t) && !(t.isNoun && toks.length === 0 && !t.isVerb)) { toks.push(this.next()); continue; }
      break;
    }
    if (!toks.length) return neg ? { toks: [], neg, advs, empty: true } : null;
    return this.analyzeChain(toks, neg, advs);
  }

  analyzeChain(toks, neg, advs) {
    const ch = { toks, neg, advs, modal: null, tense: 'present', perfect: false, progressive: false, passive: false };
    const first = toks[0];
    if (first.modal) { ch.modal = first.modal; ch.tense = first.modal.tense; }
    else if (first.do && toks.length > 1) ch.tense = first.do;
    else if (first.be) ch.tense = first.be === 'past' ? 'past' : 'present';
    else if (first.have) ch.tense = first.have === 'past' ? 'past' : 'present';
    else ch.tense = first.tags.has('PastTense') ? 'past' : 'present';
    for (let j = 0; j + 1 < toks.length; j++) {
      const a = toks[j], b = toks[j + 1];
      if (a.have) ch.perfect = true;
      else if (a.be) {
        if (b.tags.has('Gerund') || /ing$/.test(b.word)) ch.progressive = true;
        else ch.passive = true;
      }
    }
    ch.main = toks[toks.length - 1];
    const lead = toks.find((t, j) => j < toks.length - 1 && !this.isAux(t));
    if (lead) ch.lead = lead;   // "go find": go is inflected, find is the infinitive
    if (first.word === 'can' && neg) { ch.modal = this.L.modals.get('cannot'); ch.neg = false; }   // can not: cannas
    return ch;
  }

  parseRest(c, opts) {
    const items = [];
    const copula = c.chain && c.chain.main && c.chain.main.be && !c.chain.progressive && !c.chain.passive;
    // Each phrase records whether a comma came before it and which word it ends on.
    let s = this.i, n0 = 0;
    const mark = () => {
      for (let k = n0; k < items.length; k++) {
        items[k].afterComma = !!(this.t[s - 1] && this.t[s - 1].comma);
        items[k].last = this.t[this.i - 1];
      }
      n0 = items.length; s = this.i;
    };
    while (!this.done) {
      mark();
      const t = this.peek();
      const prev = this.t[this.i - 1];
      if (prev && prev.comma && (opts.fronted || opts.rel) && (items.length || c.chain)) break;
      // "If you see the king he will laugh": with no comma, the fronted clause (and any clause inside it,
      // "If you see the book he wanted we go") ends where the last pronoun and its verb start the main clause
      if (this.fronted && c.chain && this.pronClauseAt(this.i)
        && !this.commaAhead(this.i) && !this.pronClauseAfter(this.i + 2)) break;
      // After a comma in a main clause: another verb ("Walk, run, jump!", "She sang, danced") or a new clause
      // ("She sang, she danced.") starts a clause of its own
      if (prev && prev.comma && c.kind === 'main' && c.chain && !opts.fronted && !opts.rel
        && ((!items.length && prev === c.chain.toks[c.chain.toks.length - 1] && this.isVerbTok(t) && !this.startsNP(this.i)
          && !t.isParticle && !t.prepEntry) || this.npThenFinite(this.i))) break;
      // "a country located in Therundia and whose territory ...": the second relative clause is the noun's, parseNP's
      if (t.coord && opts.rel && REL_AFTER_AND.test(this.peek(1)?.word || '')) break;
      if (t.coord) {
        // "that the kitten jumps and plays": the second verb shares the clause's subject and stays verb-final
        // not "that he was swimming and singing": the participle goes with the first
        const ing = this.peek(1)?.tags.has('Gerund') && /ing$/.test(this.peek(1).word);
        if ((c.kind === 'sub' || c.kind === 'rel') && c.chain && !ing && this.isVerbTok(this.peek(1)) && !this.startsNP(this.i + 1)) {
          const conj = this.next();
          const vp = { kind: c.kind, elided: true, sharedWith: c, rest: [], front: [] };
          vp.chain = this.parseChain();
          vp.rest = this.parseRest(vp, opts);
          items.push({ kind: 'vp', conj, clause: vp });
          continue;
        }
        if (this.clauseAfterCoord(this.i + 1)) break;
        items.push({ kind: 'conj', tok: this.next() });
        continue;
      }
      if (opts.stopAtVerb && this.isFinite(t)) break;
      // "Is the kitten that she held happy?": the adjective is the main clause's
      if (opts.stopAtAdj && (this.isAdjTok(t) || ADJECTIVE_LIKE.has(t.word)) && !c.chain?.main?.be) break;
      // "the kitten that the woman holds plays": the plural-looking noun is the main clause's verb
      // "Those that self-hate walk": after a plural antecedent, without the -s
      if (opts.stopAtVerb && opts.rel && !items.length && t.isNoun
        && ((t.tags.has('Plural') && /s$/.test(t.word)) || (c.antecedent?.number === 'plural' && !t.tags.has('Plural')))
        && lookup(this.L, enRoots(t.word), ['verb']) && !this.finiteAhead(this.i + 1)) {
        this.asVerb(t, 'PresentTense');
        break;
      }
      if (t.neg) {
        // "the woman who sang not walk": Kanish puts not after a lexical verb only in the main clause
        if ((opts.rel || c.kind === 'sub') && c.chain && c.chain.toks.length === 1 && !this.isAux(c.chain.toks[0])) break;
        if (c.chain) c.chain.neg = true; this.i++; continue;
      }
      if (t.word === 'to' && this.isVerbTok(this.peek(1)) && !this.startsNP(this.i + 1)) {
        this.i++;
        const inf = { kind: 'inf', rest: [] };
        inf.chain = this.parseChain();
        inf.rest = this.parseRest(inf, { stopAtVerb: opts.stopAtVerb });
        items.push({ kind: 'inf', clause: inf });
        continue;
      }
      if (this.subordinatorAt(this.i)) { items.push({ kind: 'sub', clause: this.parseSub({}) }); continue; }
      // "He said that war is bad": after the verb, that + a clause is the conjunction, not "that war"
      if (t.word === 'that' && (!this.detAt(this.i) || (c.chain && !items.length)) && this.npThenFinite(this.i + 1)) {
        this.i++;
        items.push({ kind: 'sub', clause: this.parseSub({ zeroThat: true, stopAtVerb: opts.stopAtVerb }) });
        continue;
      }
      if (t.isParticle && !this.startsNP(this.i + 1) && !this.degreeBeforeNP(this.i + 1)) { items.push({ kind: 'particle', tok: this.next() }); continue; }
      if (t.prepEntry) { items.push(this.parsePP({ stopAtVerb: opts.stopAtVerb })); continue; }
      if (this.startsNP(this.i)) {
        // "I hope the rain stops": a clause without "that"
        // not "him is old": an object pronoun cannot start the clause
        // nor "To walk home is good": that verb is the outer clause's
        // "I told the man you were here": also after an object, when a pronoun starts the clause
        const first = !items.length || (items.length === 1 && items[0].kind === 'np' && this.pronClauseAt(this.i));
        if (c.chain && !copula && !c.chain.passive && first && !(t.pron && !t.pron.slots.includes('nominative'))
          && this.npThenFinite(this.i) && (!opts.stopAtVerb || this.finiteAhead(this.finiteFrom(this.i) + 1))) {
          items.push({ kind: 'sub', clause: this.parseSub({ zeroThat: true, stopAtVerb: opts.stopAtVerb }) });
          continue;
        }
        // "The king who is old sleeps": the adjective is the relative clause's, sleeps the main clause's verb
        if (opts.stopAtVerb && opts.rel && c.chain?.main?.be && !items.length && this.isAdjTok(t) && !t.comma) {
          let k = this.i + 1;   // "old and wise sleeps"
          while (!this.t[k - 1].comma && (this.isAdjTok(this.t[k]) || (this.t[k]?.coord && this.isAdjTok(this.t[k + 1])))) k++;
          const v = this.t[k];
          if (v && !this.t[k - 1].comma && v.isNoun && !v.pron
            && ((v.tags.has('Plural') && /s$/.test(v.word)) || (c.antecedent?.number === 'plural' && !v.tags.has('Plural')))
            && lookup(this.L, enRoots(v.word), ['verb']) && !this.finiteAhead(k + 1)) {
            while (this.i < k) items.push({ kind: this.peek().coord ? 'conj' : 'adj', tok: this.next() });
            this.asVerb(v, 'PresentTense');
            break;
          }
        }
        const np = this.parseNP({ stopAtVerb: opts.stopAtVerb });
        if (np) { items.push(np); continue; }
      }
      if (this.isAdjTok(t) || ADJECTIVE_LIKE.has(t.word)) { items.push({ kind: 'adj', tok: this.next() }); continue; }
      if (t.isAdv || t.isParticle) { items.push({ kind: 'adv', tok: this.next() }); continue; }
      // "who was singing and dancing came": dancing is the relative clause's, came the main clause's
      const coordIng = items.at(-1)?.kind === 'conj' && t.tags.has('Gerund') && /ing$/.test(t.word);
      if (opts.stopAtVerb && this.isVerbTok(t) && !coordIng) break;
      items.push({ kind: 'raw', tok: this.next() });
    }
    mark();
    return items;
  }

  clauseAfterCoord(i) {
    const t = this.t[i];
    if (!t) return false;
    // "I like swimming and singing": the participle goes with the first, it opens no clause
    if (this.isVerbTok(t) && t.tags.has('Gerund') && /ing$/.test(t.word)) return false;
    if (this.isVerbTok(t) && !this.startsNP(i)) return true;
    return this.npThenFinite(i);
  }

  // "to almost every town", "back to roughly 2300": a degree adverb between the preposition and its noun
  degreeBeforeNP(i) {
    const t = this.t[i];
    return !!t && DEGREE_EN.test(t.word) && !t.comma && this.startsNP(i + 1);
  }
  parsePP(opts) {
    const p = this.next();
    const degree = this.degreeBeforeNP(this.i) ? this.next() : null;
    // "known for writing poems", "without saying a word": the -ing phrase is the preposition's object and stays
    // with it (for ƿritung leeþs), up to the next verb
    if (!p.comma && this.gerundAt(this.i)) {
      const ing = { kind: 'main', front: [], rest: [], question: false };
      ing.rest = [{ kind: 'raw', tok: this.next() }, ...this.parseRest(ing, { stopAtVerb: true })];
      return { kind: 'pp', prep: p, degree, ing };
    }
    if (!this.startsNP(this.i)) return { kind: 'particle', tok: p };
    let np = this.parseNP({ stopAtVerb: opts.stopAtVerb || opts.subject, preVerbal: opts.subject, ppPrep: p.word });
    // "by Swanders to the north, Rystokia to the west, and the Gulf to the east": each noun has its own
    // phrase, and all of them stay with the first preposition
    const q = this.peek();
    if (np && !opts.noPairs && !opts.subject && q?.prepEntry && q.word !== 'of' && q.word !== p.word && this.startsNP(this.i + 1)) {
      const save = this.i;
      const items = [{ ...np, tailPPs: [this.parsePP({ stopAtVerb: opts.stopAtVerb, noPairs: true })] }], seps = [];
      for (;;) {
        const s = this.i;
        const comma = !!this.t[this.i - 1]?.comma;
        const conj = this.peek()?.coord && this.peek().word !== 'but' ? this.next() : null;
        if ((!comma && !conj) || !this.startsNP(this.i)) { this.i = s; break; }
        const nx = this.parseNP({ stopAtVerb: opts.stopAtVerb, ppPrep: p.word });
        if (!nx || this.peek()?.word !== q.word || !this.startsNP(this.i + 1)) { this.i = s; break; }
        items.push({ ...nx, tailPPs: [this.parsePP({ stopAtVerb: opts.stopAtVerb, noPairs: true })] });
        seps.push(conj ? { conj, comma } : ',');
      }
      if (items.length > 1) np = { kind: 'np', coord: items, seps, pps: [], number: 'plural', person: 'pl' };
      else this.i = save;
    }
    return { kind: 'pp', prep: p, np, degree };
  }

  parseNP(opts = {}) {
    let np = this.parseSimpleNP(opts);
    if (!np) return null;
    for (;;) {   // "of" phrases belong to the noun; so do all phrases before the verb
      const t = this.peek();
      if (!t || !t.prepEntry || !this.startsNP(this.i + 1)) break;
      if (t.word !== 'of' && !opts.subject) break;
      if (this.t[this.i - 1]?.comma) break;
      np.pps.push(this.parsePP({ subject: opts.subject, stopAtVerb: opts.stopAtVerb }));
    }
    // "Afanagi, commonly known as Afanagi, is a country": the other name goes with the noun
    {
      let j = this.i;
      const adv = this.t[j]?.isAdv && this.t[j + 1]?.word === 'known as' ? this.t[j++] : null;
      if (this.t[j]?.word === 'known as' && this.startsNP(j + 1)) {
        const save = this.i, commaBefore = !!this.t[save - 1]?.comma;
        this.i = j + 1;
        const other = this.parseSimpleNP({ ...opts, subject: false });
        if (other) np.appos = { adv, tok: this.t[j], np: other, commaBefore, commaAfter: !!this.t[this.i - 1]?.comma };
        else this.i = save;
      }
    }
    // "Kanland, officially the Kanish Republic(,) is a country": another name for the subject, before its verb
    if (opts.subject && !np.appos && this.t[this.i - 1]?.comma && np.nouns?.length) {
      const save = this.i;
      let j = this.i;
      const adv = this.t[j]?.isAdv && !this.t[j].comma && !this.isVerbTok(this.t[j]) ? this.t[j++] : null;
      if (this.detAt(j) && this.startsNP(j)) {
        this.i = j;
        const other = this.parseSimpleNP({ ...opts, subject: false });
        const commaAfter = !!this.t[this.i - 1]?.comma;
        if (other && this.isFinite(this.peek())) np.appos = { adv, tok: null, np: other, commaBefore: true, commaAfter };
        else this.i = save;
      }
    }
    if (!opts.noRel) {
      const rel = this.tryRel(np, opts);
      if (rel) np.rel = rel;
    }
    // "the rights set forth in this Declaration": a participle phrase after a noun that is not the subject
    const p = this.peek();
    // after the subject only when the verb follows the phrase: "A city located in Boka is big"
    const subjectOk = opts.subject && !opts.probe && !np.pron && np.nouns?.length && p && this.t[this.i + 1]?.prepEntry && this.startsNP(this.i + 2);
    if (!np.rel && (subjectOk || (!opts.subject && !opts.preVerbal && !opts.stopAtVerb)) && !opts.probe
      && p && p.isVerb && !this.isAux(p) && !p.isNoun
      && (p.tags.has('PastTense') || p.tags.has('Participle') || this.L.participleForm(p.head || p.word))
      && !this.startsNP(this.i + 1)) {
      const save = this.i;
      const c = { kind: 'part', rest: [] };
      const v = this.next();
      c.chain = { toks: [v], neg: false, advs: [], tense: 'past', main: v };
      c.rest = this.parseRest(c, { rel: true, stopAtVerb: opts.subject });
      if (opts.subject && !this.isFinite(this.peek())) this.i = save;
      else np.participle = c;
    }
    // "a country located in Therundia and whose territory is big": a second relative clause, joined by and
    const cj = this.peek();
    if ((np.participle || np.rel) && cj?.coord && REL_AFTER_AND.test(this.peek(1)?.word || '')) {
      const save = this.i;
      this.i++;
      const rel = this.tryRel(np, opts);
      if (rel) np.rel2 = { conj: cj, clause: rel }; else this.i = save;
    }
    if (!opts.noCoord) np = this.tryCoord(np, opts);
    return np;
  }

  parseSimpleNP(opts) {
    const start = this.i;
    const t = this.peek();
    if (!t) return null;
    const np = { kind: 'np', det: null, adjs: [], nouns: [], pps: [], number: 'singular', person: '3sg' };
    if (t.pron && !this.detAt(this.i)) {
      this.i++;
      const independent = t.pron.slots.length === 1 && t.pron.slots[0] === 'possessive';
      return { kind: 'np', pron: t.pron, tok: t, pps: [], independent, person: t.pron.person,
        number: t.pron.person === 'pl' ? 'plural' : 'singular' };
    }
    if (!t.pron && !ARTICLES_EN[t.word]) {
      const lp = lookup(this.L, [t.word], ['pronoun']);
      if (lp) { this.i++; return { kind: 'np', lexPron: lp, tok: t, pps: [], number: 'singular', person: '3sg' }; }
    }
    let det = this.detAt(this.i);
    if (det) {
      np.det = det; np.detTok = this.next();
      const inner = det.type === 'quant' ? this.detAt(this.i) : null;
      if (inner && (inner.type === 'def' || inner.type === 'poss' || (inner.type === 'dem' && !inner.alone))) {
        // "all the rights": all þem rigten; "all their forms": all þer scapen
        np.preQuant = { det, tok: np.detTok };
        det = np.det = inner; np.detTok = this.next();
      }
      const a = this.peek();
      if (a && this.isAdjTok(a) && (!this.nominalAt(this.i + 1) || (a.comma && !this.isAdjTok(this.peek(1)))) && lookup(this.L, [a.word, a.root], ['noun'])) {
        this.asNoun(a);   // "of any kind": compromise read the noun as an adjective
      } else if (a && det.type === 'def' && this.isAdjTok(a) && !a.isNumber && !this.nominalAt(this.i + 1)
        && lookup(this.L, [a.word, a.root], ['adjective'])
        && (this.peek(1)?.word === 'of' || (this.isFinite(this.peek(1)) && !this.isAux(this.peek(1))))) {
        this.asNoun(a);   // "The last of them left.", "The last arrived.": the adjective is the head
        a.adjHead = true;
      }
      if ((det.type === 'quant' && !this.nominalAt(this.i)) || det.alone) {
        np.pronominal = true;
        if (det.type === 'quant') { np.number = 'plural'; np.person = 'pl'; }
        if (det.number) { np.number = det.number; np.person = det.number === 'plural' ? 'pl' : '3sg'; }
        return np;
      }
    }
    if (this.peek()?.reciprocal) {   // each other, one another
      return { kind: 'np', reciprocal: true, tok: this.next(), pps: [], number: 'singular', person: '3sg' };
    }
    for (;;) {   // adjectives, with "and", "or" or commas between them
      const a = this.peek();
      if (!a) break;
      if (this.degreeAdjAt(this.i)) {   // þe feel ferne man
        const prev = np.adjs[np.adjs.length - 1];
        const degs = [];
        while (this.degreeAdjAt(this.i)) degs.push(this.next());   // þe most ƿell-cooþen leeþs
        np.adjs.push({ tok: this.next(), degs, sep: prev && prev.tok.comma ? ',' : null });
        continue;
      }
      if ((this.isAdjTok(a) || ADJECTIVE_LIKE.has(a.word) || this.adjOnly(a)) && !(a.isNumber && a.comma) && !(a.comma && !this.isAdjTok(this.peek(1))) && this.nominalAt(this.i + 1)) {
        const prev = np.adjs[np.adjs.length - 1];
        np.adjs.push({ tok: this.next(), sep: prev && prev.tok.comma ? ',' : null });
        continue;
      }
      if (a.coord && np.adjs.length && this.isAdjTok(this.peek(1)) && this.nominalAt(this.i + 1)) {
        this.i++;
        np.adjs.push({ tok: this.next(), sep: a });
        continue;
      }
      break;
    }
    // "no one"; "a population of 200, Afanagi is": the number stands alone before a comma
    if (this.peek()?.isNumber && (this.peek().comma || !this.nominalAt(this.i + 1))) np.nouns.push(this.next());
    while (!np.nouns.length || !np.nouns[0].isNumber) {
      const p = this.peek();
      if (!this.isNounTok(p)) break;
      // "Does that help?", "These help.": this or that stands alone when the clause ends on a word that can be its verb
      if (!np.nouns.length && !np.adjs.length && det?.type === 'dem' && (p.end || p.comma || !this.peek(1))
        && (opts.afterDo || (opts.subject && !opts.probe && !this.finiteAhead(this.i)))
        && lookup(this.L, [p.word, ...enRoots(p.word)], ['verb'])) {
        this.asVerb(p, 'Infinitive');
        np.pronominal = true;
        np.number = det.number || 'singular'; np.person = np.number === 'plural' ? 'pl' : '3sg';
        return np;
      }
      // "the rain stops": a plural-looking noun after the head is the verb when no other verb follows,
      // or when the dictionary only has it as a verb ("whose mother sings are"); not after a count (three Kanland books)
      if (np.nouns.length && opts.subject && p.tags.has('Plural') && /s$/.test(p.word) && !p.counted
        && (p.comma || p.end || !this.finiteAhead(this.i + 1)
          || (lookup(this.L, enRoots(p.word), ['verb']) && !lookup(this.L, [p.word, ...enRoots(p.word)], ['noun'])))) {
        this.asVerb(p, 'PresentTense');
        break;
      }
      // "Three ships sail to Avanta": after a plural noun, a singular word the dictionary has as a verb is the verb
      // when no other verb follows
      if (np.nouns.length && opts.subject && isPlural(np.nouns[np.nouns.length - 1]) && !np.nouns[np.nouns.length - 1].comma
        && !isPlural(p) && !p.tags.has('ProperNoun') && !this.finiteAhead(this.i + 1)
        && lookup(this.L, [p.word, ...enRoots(p.word)], ['verb'])) {
        this.asVerb(p, 'PresentTense');
        break;
      }
      // "is the kitten playing": after an inverted be, an -ing verb ends the subject
      if (np.nouns.length && opts.afterBe && /ing$/.test(p.word)
        && lookup(this.L, [p.root, ...enRoots(p.word)], ['verb'])) {
        this.asVerb(p, 'Gerund');
        break;
      }
      // "didn't the kitten jump": after an inverted do or modal, a word the dictionary only has as a verb ends the subject
      if (np.nouns.length && opts.afterDo && lookup(this.L, [p.word, ...enRoots(p.word)], ['verb'])
        && !lookup(this.L, [p.word, p.root, ...enRoots(p.word)], ['noun'])) {
        this.asVerb(p, 'Infinitive');
        break;
      }
      const n = this.next();
      np.nouns.push(n);
      if (n.possessive || n.comma) break;
      // "The arms race began": a present-tense word right before a past or -s verb is a noun of the subject
      const v = this.peek(), w = this.peek(1);
      if (opts.subject && v && !v.tags.has('PastTense') && !/ing$/.test(v.word) && this.nounReadable(v)
        && w && (w.tags.has('PastTense') || presentSg(w)) && this.isFinite(w) && !this.isAux(w)) this.asNoun(v);
      if (this.isFinite(this.peek()) && !this.isNounTok(this.peek(1))) break;
    }
    if (!np.nouns.length) { this.i = start; return null; }
    const head = np.nouns[np.nouns.length - 1];
    // "two Quanese", "two sheep": a cardinal above one makes the phrase plural when the noun has no plural ending
    const many = np.adjs.some(a => a.tok.number && !a.tok.number.ordinal && a.tok.number.value > 1 && !/fold$/.test(a.tok.word));   // not "two-fold"
    // "two Boka"; not "an estimated 2001 population", "the 2001 population": a year after an article
    // "Three of the poets are old.": a count above one before "of" is plural
    const countOf = head.isNumber && np.nouns.length === 1 && head.number && !head.number.ordinal && head.number.value > 1 && this.peek()?.word === 'of';
    np.number = det && det.number ? det.number : isPlural(head) || (many && !det) || countOf ? 'plural' : 'singular';
    np.person = np.number === 'plural' ? 'pl' : '3sg';
    if (head.possessive && !opts.probe) {   // "the kitten's table": the kitten is the possessor
      const owned = this.parseSimpleNP({ ...opts, afterGenitive: true });
      if (owned) { owned.genitive = np; return owned; }
      np.genitiveAlone = true;   // "It's the mouse's.": the genitive stands on its own
    }
    return np;
  }

  tryRel(np, opts) {
    let k = this.i, prep = null;
    const t = this.t[k];
    if (!t) return null;
    if (t.prepEntry && ['which', 'whom'].includes(this.t[k + 1]?.word)) { prep = t; k++; }
    const r = this.t[k];
    if (!r) return null;
    if (!REL_EN.has(r.word)) return prep ? null : this.tryZeroRel(np, opts);
    // "Those that walk are old", "I saw those that walk": compromise read the verb after the relative word as a noun
    const v = this.t[k + 1], after = this.t[k + 2];
    if (!prep && np.pronominal && v && v.isNoun && !v.pron && !v.possessive && lookup(this.L, [v.word, ...enRoots(v.word)], ['verb'])
      && (v.comma || v.end || !after || (opts.subject && this.isFinite(after) && !this.finiteAhead(k + 3)))) {
      this.asVerb(v, 'PresentTense');
    }
    if (r.word === 'that' && this.detAt(k)) {
      // "The man that war killed was old", "I told the man that war is bad": not "that war" when a clause follows;
      // after the subject, only when the main clause still has its verb ("The king that day said no" keeps "that day")
      if (!this.npThenFinite(k + 1)) return null;
      if (opts.subject && !this.finiteAhead(this.finiteFrom(k + 1) + 1)) return null;
    }
    if (r.word === 'whose') return prep ? null : this.tryWhose(np, k, opts);
    const subjRel = !prep && this.isFinite(this.t[k + 1]);
    if (!subjRel && !this.npThenFinite(k + 1)) return null;
    this.i = k + 1;
    const c = { kind: 'rel', antecedent: np, prep, rest: [] };
    if (subjRel) { c.relRole = 'subject'; c.chain = this.parseChain(); }
    else { c.subject = this.parseNP({ subject: true, noRel: true }); c.chain = this.parseChain(); }
    c.rest = this.parseRest(c, { rel: true, stopAtVerb: opts.subject || opts.stopAtVerb, stopAtAdj: opts.afterBe });
    if (prep) c.relCase = this.L.prepCase.get(lookup(this.L, [prep.word], ['preposition'])?.entry.sw) || 'dative';
    else if (subjRel) c.relCase = 'nominative';
    else {
      const s = c.rest.findIndex(x => x.kind === 'particle' && x.tok.prepEntry);
      if (s >= 0) {
        c.stranded = c.rest.splice(s, 1)[0].tok;
        c.relCase = this.L.prepCase.get(c.stranded.prepEntry.entry.sw) || 'dative';
      } else c.relCase = 'accusative';
      // "the fact that war is bad": nothing is missing from the clause, so that is the conjunction þat
      if (r.word === 'that' && c.rest.some(x => ['np', 'adj', 'sub', 'inf'].includes(x.kind))) c.complement = true;
    }
    return c;
  }

  // "the phones you have": a relative clause without that, its subject a pronoun and the noun its object
  tryZeroRel(np, opts) {
    const k = this.i;
    if (!np.nouns?.length || this.t[k - 1]?.comma || !this.pronClauseAt(k)) return null;
    const s = this.t[k];
    this.i = k + 1;
    const c = { kind: 'rel', antecedent: np, rest: [], zero: true };
    c.subject = { kind: 'np', pron: s.pron, tok: s, pps: [], independent: false, person: s.pron.person,
      number: s.pron.person === 'pl' ? 'plural' : 'singular' };
    c.chain = this.parseChain();
    c.rest = this.parseRest(c, { rel: true, stopAtVerb: opts.subject || opts.stopAtVerb, stopAtAdj: opts.afterBe });
    // Nothing is missing from "I saw the man he was old" or "I told the man you saw the king": no relative clause
    const ch = c.chain;
    const full = !ch || (ch.main?.be && !ch.passive && !ch.progressive) || c.rest.some(x => ['np', 'adj', 'sub', 'inf'].includes(x.kind));
    // The clause around the noun still needs its verb: not "Every day you walk to school",
    // nor "If you see the king he will laugh", where "he will laugh" is the main clause
    const outerVerb = opts.subject || opts.stopAtVerb ? this.isFinite(this.peek())
      : !this.fronted || this.commaAhead(this.i) || this.pronClauseAfter(this.i);
    if (full || !outerVerb) { this.i = k; return null; }
    const st = c.rest.findIndex(x => x.kind === 'particle' && x.tok.prepEntry);
    if (st >= 0) {   // "the house he lives in"
      c.stranded = c.rest.splice(st, 1)[0].tok;
      c.relCase = this.L.prepCase.get(c.stranded.prepEntry.entry.sw) || 'dative';
    } else c.relCase = 'accusative';
    return c;
  }

  // "the kitten whose mother sang": þat in the genitive, then the owned noun
  tryWhose(np, k, opts) {
    const save = this.i;
    this.i = k + 1;
    const owned = this.parseSimpleNP({ subject: true, afterGenitive: true });
    if (!owned) { this.i = save; return null; }
    owned.relGenitive = true;
    const c = { kind: 'rel', antecedent: np, rest: [], whose: owned, relCase: 'genitive' };
    if (this.isFinite(this.peek())) { c.relRole = 'subject'; c.whoseCase = 'nominative'; }
    else { c.subject = this.parseNP({ subject: true, noRel: true }); c.whoseCase = 'accusative'; }
    c.chain = this.parseChain();
    c.rest = this.parseRest(c, { rel: true, stopAtVerb: opts.subject || opts.stopAtVerb, stopAtAdj: opts.afterBe });
    const s = c.rest.findIndex(x => x.kind === 'particle' && x.tok.prepEntry);
    if (s >= 0) {   // "whose mother she walked with"
      c.stranded = c.rest.splice(s, 1)[0].tok;
      c.whoseCase = this.L.prepCase.get(c.stranded.prepEntry.entry.sw) || 'dative';
    }
    return c;
  }

  // Commas right before and from i on: "Race, colour, sex" has two around colour
  commaRunAt(i) {
    let n = 0;
    for (let k = i - 1; k >= 0 && this.t[k].comma; k--) n++;
    for (let k = i; k < this.t.length && this.t[k].comma; k++) n++;
    return n >= 2;
  }

  tryCoord(np, opts) {
    const items = [np], seps = [], ends = [this.i];
    for (;;) {
      const save = this.i;
      const prev = this.t[this.i - 1];
      const t = this.peek();
      if (!t) break;
      // A word read as a verb is a list noun in a subject only when commas come more than once:
      // "Race, colour, sex and language"
      const listy = () => !opts.subject || seps.filter(s => s === ',').length >= 2 || this.commaRunAt(this.i);
      let sep;
      if (t.coord && t.word !== 'but') {
        // "onto the table, and the woman shouted": a clause, not a second noun
        if (!opts.subject && !opts.preVerbal && this.npThenFinite(this.i + 1)) break;
        sep = t; this.i++;
      }
      else if (prev && prev.comma && (this.startsNP(this.i) || (listy() && this.listNounAt(this.i)))) sep = ',';
      else break;
      if (listy() && !this.startsNP(this.i) && this.listNounAt(this.i)) this.asNoun(this.peek());
      if (!this.startsNP(this.i)) { this.i = save; break; }
      const nx = this.parseNP({ ...opts, noCoord: true });
      if (!nx || (!opts.subject && this.isFinite(this.peek()))) { this.i = save; break; }
      // "a pen to her and a cup to them": the same preposition again, so the list is of whole phrases
      if (opts.ppPrep && this.peek()?.word === opts.ppPrep) { this.i = save; break; }
      items.push(nx); seps.push(sep); ends.push(this.i);
    }
    // A list ends with the item after its "and" or "or", or has commas more than once ("X, Y, Z").
    // "After the rain, we walked", "The king and the queen, we saw": the comma ends the phrase.
    const lastCoord = seps.findLastIndex(s => s !== ',');
    let keep = items.length;
    if (lastCoord >= 0) keep = lastCoord + 2;
    else if (seps.length < 2) keep = 1;
    if (keep < items.length) { items.length = keep; seps.length = keep - 1; this.i = ends[keep - 1]; }
    if (items.length === 1) return np;
    return { kind: 'np', coord: items, seps, pps: [], number: 'plural', person: 'pl' };
  }
}

/* ---------- Generator: Swanish ---------- */

function suffix(stem, ending) {
  if (!ending) return stem;
  // lufe + ung: lufung; not be + ung, where the e is the only vowel: beung
  if (/e$/.test(stem) && /^[aeiouy]/.test(ending) && /[aeiouy]/.test(stem.slice(0, -1))) stem = stem.slice(0, -1);
  return stem + ending;
}
// "bigger", "greatest": the comparative and superlative of an adjective. After a short i, e or u the last
// consonant doubles (big: bigger, ƿet: ƿetter), else intervocalic g would read /j/.
// Not when the dictionary has the form itself: better, best
function compare(stem, tok, key) {
  const end = tok.tags.has('Superlative') ? 'est' : tok.tags.has('Comparative') ? 'er' : null;
  if (!end || key === tok.word) return stem;
  if (/^[^aeiouyƿ]*[ieu][bdgklmnprt]$/.test(stem)) stem += stem.slice(-1);
  return suffix(stem, end);
}

class Gen {
  constructor(L) { this.L = L; this.G = L.grammar; }

  w(text, tok, alts) {
    const pref = tok && this.L.prefs.get(tok.choiceKey);
    if (pref && (this.L.variantsOf.get(text) || []).includes(pref)) text = pref;
    const others = (this.L.variantsOf.get(text) || []).filter(v => v !== text);
    const all = [...new Set([...others, ...(alts || [])])].filter(v => v !== text);
    // "the Savat Sea": a word written with a capital beside another is part of a name, Savat See
    if (tok?.nameRun) text = text.charAt(0).toUpperCase() + text.slice(1);
    return { w: text, kanish: tok ? tok.text : undefined, alts: all.length ? all : undefined,
      key: all.length && tok ? tok.choiceKey : undefined, paren: tok?.paren,
      anglish: !!tok && this.L.fromAnglish.has(tok.choiceKey) };   // from the Online Anglish Dictionary
  }
  // A word that fits no phrase ("yes", a trailing "the"): its dictionary entry, if it has one
  anyWord(tok) {
    const hit = this.lex(tok, null, [tok.word, tok.root, ...enRoots(tok.word)]);
    return hit ? this.w(hit.entry.sw, tok, hit.alts) : this.unknown(tok);
  }
  // A word the dictionary has only as another part of speech is still translated ("the southwestern": þe suþƿeston);
  // callers try the right part of speech first.
  unknown(tok, text) {
    if (!text && tok.number?.sw) return this.w(tok.number.sw, tok);   // "He came second": secounde
    // an ordinal is not the noun of the same spelling: "the second king" is not braid
    if (!text && !tok.tags.has('ProperNoun') && !tok.tags.has('Ordinal')) {
      // also the infinitive, for irregular forms: "is lost" reaches los through "lose"
      // only for a word that can be a verb form: "the shell" is no past of "shall"
      const infs = tok.isNoun && !tok.isVerb ? [] : [this.L.infinitive(tok.word), this.L.pastInfinitive(tok.word)]
        .filter(v => v && v !== tok.word && this.L.verbFormOf(tok.word, v));
      let hit = lookup(this.L, [tok.word, tok.root, ...enRoots(tok.word, tok.isNoun && !tok.isVerb), ...infs], undefined, tok.sense);
      // a verb form takes the verb among the word's entries: "pleased" is gequeemod, not kindlic askode
      if (hit && !hit.entry.verbClass && hit.key !== tok.word && this.L.verbFormOf(tok.word, hit.key))
        hit = lookup(this.L, [hit.key], ['verb']) || hit;
      if (hit && !tok.isVerb && hit.entry.verbOnly?.has(hit.key)) hit = null;   // "to last" is no adjective
      // "He counts": not earl, the noun "count (title)"
      if (hit && tok.isVerb && !tok.isNoun && !hit.entry.pos.has('verb') && hit.entry.qualified?.has(hit.key)) hit = null;
      if (hit) {
        tok.choiceKey = hit.key;
        // a verb reached through one of its forms gives the Swanish form of the same kind: lost -> lost
        const form = hit.entry.verbClass && hit.key !== tok.word ? this.L.verbFormOf(tok.word, hit.key) : null;
        if (form) {
          const v = { kind: 'lex', entry: hit.entry, alts: hit.alts, tok };
          const adj = form === 'pastpp' && (tok.isAdj || tok.tags.has('Adjective'));   // "was pleased": gequeemod
          return adj ? this.verbForm(v, 'pp')
            : form === 'past' || form === 'pastpp' ? this.verbForm(v, 'finite', 'past', '3sg')
            : form === '3sg' ? this.verbForm(v, 'finite', 'present', '3sg') : this.verbForm(v, form);
        }
        return this.w(hit.entry.sw, tok, hit.alts);
      }
      // "tenfold", "two-fold": the number with the suffix -fold (Affix section): tenfold, tƿeinfold
      const fold = tok.word.match(/^([a-z]+)-?fold$/);
      const n = fold && (EN_NUM[fold[1]] || EN_SCALE[fold[1]]);
      const sw = n && swNumber(n, false, this.L);
      if (sw) return this.w(sw + 'fold', tok);
    }
    // a word written with a capital is a name (Maarv, PKE, Central): kept as written, not marked unknown;
    // the sentence's first word only when compromise reads a name or it is all capitals
    // a word in another script (रसनभूमि) is a name too
    if (!/\p{Script=Latin}/u.test(tok.text) && /\p{L}/u.test(tok.text)) return { w: text || tok.text, kanish: tok.text, paren: tok.paren };
    if (/^\p{Lu}/u.test(tok.text) && !tok.pron
      && (!tok.first || tok.tags.has('ProperNoun') || /^\p{Lu}{2,}$/u.test(tok.text) || this.L.names?.has(tok.word)))
      return { w: text || tok.text, kanish: tok.text, paren: tok.paren };
    return { w: text || (tok.tags.has('ProperNoun') ? tok.text : tok.word), kanish: tok.text, unk: true, paren: tok.paren };
  }
  // "please": kindlic askode when it opens the sentence, queem elsewhere; the other one is offered too,
  // and the reader's pick holds for please in the same place
  pleaseChoice(front) {
    const list = this.L.byKanish.get('please') || [];
    const order = front ? ['phrase', 'interjection'] : ['interjection', 'phrase'];
    const entries = [...new Set(order.map(p => list.find(x => x.pos.has(p))).filter(Boolean))];
    if (!entries.length) return null;
    const key = front ? 'please (at the start)' : 'please (in the sentence)';
    const pref = this.L.prefs.get(key)?.toLowerCase();
    const entry = entries.find(e => e.sw.toLowerCase() === pref) || entries[0];
    return { entry, key, alts: entries.filter(e => e !== entry).map(e => e.sw) };
  }
  lex(tok, pos, keys) {
    if (tok?.forced) {   // queem inside the clause
      const hit = this.pleaseChoice(false) || { entry: tok.forced, key: tok.word, alts: [] };
      tok.choiceKey = hit.key;
      return hit;
    }
    if (tok?.month) return null;   // "in May": kept as written
    if (tok?.tags?.has('Ordinal')) pos = (pos || POS_WORDS).filter(p => p !== 'noun');   // "came second": not braid
    // "yule" is geƿl, "Yule" inside the sentence is Geƿl; the first word of a sentence says nothing
    const text = tok?.text || '';
    const cased = /^\p{Ll}/u.test(text) ? 'lower' : /^\p{Lu}/u.test(text) && !tok.first ? 'upper' : null;
    const hit = lookup(this.L, keys || [tok.word, tok.root], pos, tok?.sense, cased);
    if (hit && tok) tok.choiceKey = hit.key;
    return hit;
  }

  genTop(clauses) {
    const out = [];
    clauses.forEach((x, k) => {
      if (k && x.conj) out.push(...(x.clause.elided ? [] : [{ p: ',' }]), this.conjPiece(x.conj));   // "sang and jumpode"
      else if (k) out.push({ p: ',' });
      if (x.clause.raw) out.push(this.anyWord(x.clause.raw));
      else out.push(...this.genClause(x.clause, 'main'));
    });
    return out;
  }

  conjPiece(tok) {
    const hit = this.lex(tok, ['conjunction'], [tok.word]);
    if (hit) return this.w(hit.entry.sw, tok, hit.alts);
    if (tok.parts) {   // "by the time": bi þe tide, word by word, until the dictionary has the phrase
      const ws = tok.parts.map(p => this.lex(p, null, [p.word, p.root, ...enRoots(p.word)]));
      if (ws.every(Boolean)) return this.w(ws.map(h => h.entry.sw).join(' '), tok);
    }
    return this.unknown(tok);
  }

  personOf(c) {
    if (c.elided) return this.personOf(c.sharedWith);
    if (c.imperative) return 'pl';
    if (c.kind === 'rel' && c.relRole === 'subject') return (c.whose || c.antecedent).person || '3sg';
    if (c.subject) return c.subject.person || '3sg';
    return '3sg';
  }

  verbOf(tok) {
    if (tok.be) return { kind: 'be', tok };
    if (tok.have) return { kind: 'haf', tok };
    if (tok.modal) return { kind: 'modal', modal: tok.modal, tok };
    const keys = tok.phrase ? [tok.word] : [tok.root, this.L.infinitive(tok.word), ...enRoots(tok.word)];
    const hit = this.lex(tok, ['verb'], keys);
    if (hit) return { kind: 'lex', entry: hit.entry, alts: hit.alts, tok };
    const noun = this.lex(tok, ['noun'], keys);   // "raining": the noun rain used as a verb
    if (noun && !noun.entry.qualified?.has(noun.key)) return { kind: 'lex', entry: { ...noun.entry, verbClass: 'weak', forms: {} }, tok, derived: true };
    return { kind: 'unknown', tok };
  }

  verbForm(v, form, tense, person) {
    const G = this.G;
    const table = v.kind === 'be' ? G.verbs.be : v.kind === 'haf' ? G.verbs.haf : null;
    if (table) {
      const row = table[PERSON_LABEL[person]];
      if (form === 'finite') return { w: row[tense], paren: v.tok?.paren };
      if (form === 'pp') return { w: row.pastParticiple };
      const stem = v.kind === 'be' ? 'be' : 'haf';
      return { w: form === 'ung' ? suffix(stem, G.verbs.endings.presentParticiple) : stem };
    }
    if (v.kind === 'modal') return v.modal.sw ? this.modalWord(v.modal, v.tok) : this.unknown(v.tok, v.modal.en);
    if (v.kind === 'unknown') return this.unknown(v.tok);
    const e = v.entry, f = e.forms, E = G.verbs.endings;
    let text;
    switch (form) {
      case 'finite':
        if (tense === 'past') text = f.past || (e.verbClass === 'strong' ? e.sw : suffix(e.sw, E.pastWeak));
        else text = person === '3sg' ? (f.present3sg || suffix(e.sw, E.present3sg)) : e.sw;
        break;
      case 'imp': text = e.sw; break;
      case 'inf': text = e.infinitive || e.sw; break;
      case 'pp': {
        if (f.pastParticiple) { text = f.pastParticiple; break; }
        const pp = e.verbClass === 'strong' ? E.pastParticipleStrong : E.pastParticipleWeak;
        // forþ- is the adverb forþ, not the prefix for-: geforþputod
        const noGe = !/^forþ/.test(e.sw) && G.verbs.noGePrefix.some(p => e.sw.startsWith(p) && e.sw.length > p.length + 2);
        text = (noGe ? '' : pp.prefix) + suffix(e.sw, pp.suffix);
        break;
      }
      case 'ung': text = f.presentParticiple || suffix(e.sw, E.presentParticiple); break;
    }
    return { ...this.w(text, v.tok, v.alts), derived: v.derived || undefined };
  }

  // The Swanish verb group in Kanish order: the first is finite, the rest non-finite.
  renderChain(ch, person, mode) {
    if (!ch || ch.empty) return { finite: null, nonfinite: [] };
    const slots = [];
    let form = mode;
    if (ch.modal) { slots.push({ v: { kind: 'modal', modal: ch.modal, tok: ch.toks[0] }, form }); form = 'inf'; }
    if (ch.perfect) { slots.push({ v: { kind: 'haf' }, form }); form = 'pp'; }
    if (ch.progressive) { slots.push({ v: { kind: 'be' }, form }); form = 'ung'; }
    if (ch.passive) { slots.push({ v: { kind: 'be' }, form }); form = 'pp'; }
    if (ch.lead) { slots.push({ v: this.verbOf(ch.lead), form }); form = 'inf'; }
    const main = ch.main;
    if (!(ch.modal && ch.toks.length === 1)) {   // "won't you?": the modal stands alone
      const mainV = (main.do && ch.toks.length > 1 && main === ch.toks[0]) ? { kind: 'lex' } : this.verbOf(main);
      slots.push({ v: mainV, form });
    }
    // "He cut the rope": compromise reads cut as present, but a 3rd singular present would be "cuts"
    let tense = ch.tense;
    if (mode === 'finite' && person === '3sg' && tense === 'present' && ch.toks.length === 1 && !(main.modal || main.be || main.have || main.do)
      && main.tags.has('PresentTense') && !/s$/.test(main.word)
      && ['past', 'pastpp'].includes(this.L.verbFormOf(main.word, this.L.infinitive(main.word)))) tense = 'past';
    const pieces = slots.map(s => this.verbForm(s.v, s.form, tense, person));
    if (mode === 'inf') return { finite: null, nonfinite: pieces };
    return { finite: pieces[0], nonfinite: pieces.slice(1) };
  }

  // Negation is "not" (Grammar tab); its synonyms (nas) are offered as alternatives.
  // The modal from the Grammar tab, with the dictionary's other words for it ("should": scold, bir)
  modalWord(modal, tok) {
    const k = modal.kanish || tok.word;
    const hit = lookup(this.L, [k], ['verb']);
    const words = [...new Set([modal.sw, ...(hit ? [hit.entry.sw, ...hit.alts] : [])])];
    const pref = this.L.prefs.get(k);
    const first = pref && words.includes(pref) ? pref : modal.sw;
    return this.w(first, { text: tok.text, choiceKey: k }, words.filter(x => x !== first));
  }
  notPiece() {
    const hit = lookup(this.L, ['not'], ['adverb']);
    if (!hit) return { w: 'not' };
    const words = [hit.entry.sw, ...hit.alts];
    const first = this.L.prefs.get('not') || !words.includes('not') ? words[0] : 'not';
    return this.w(first, { text: 'not', choiceKey: 'not' }, words.filter(x => x !== first));
  }

  genClause(c, kind) {
    const vps = c.rest.filter(x => x.kind === 'vp');
    if (vps.length) c = { ...c, rest: c.rest.filter(x => x.kind !== 'vp') };
    const person = this.personOf(c);
    const mode = kind === 'inf' ? 'inf' : c.imperative ? 'imp' : 'finite';
    const vg = this.renderChain(c.chain, person, mode);
    const neg = c.chain && c.chain.neg ? [this.notPiece()] : [];
    const advs = (c.chain ? c.chain.advs : []).map(t => this.genAdv(t));
    const middle = [], particles = [], extra = [];
    this.genRest(c, middle, particles, extra);
    const coordParts = extra.filter(x => x.afterVerb).flat();   // ƿas sƿimung and singung
    const subj = c.subject?.inf ? this.genClause(c.subject.inf, 'inf')   // "To sing is good.": Tot sing is good.
      : c.subject?.ing ? this.genIng(c.subject.ing)   // "Being old is hard.": Beung fern is hard.
      : c.subject && !c.whSubject ? this.genNP(c.subject, 'nominative') : [];
    let out;
    if (kind === 'main') {
      const end = [...neg, ...particles, ...vg.nonfinite, ...coordParts];
      if (c.imperative) {
        const we = c.letUs ? [this.w(this.G.pronouns.find(p => /^we\b/i.test(p.kanish)).forms.nominative)] : [];
        out = [...c.front.flatMap(f => this.genFront(f)), vg.finite, ...we, ...advs, ...middle, ...end];
      } else if (c.wh) {
        out = [...this.genWh(c), vg.finite, ...subj, ...advs, ...middle, ...end];
      } else if (c.question) {
        out = [vg.finite, ...subj, ...c.front.flatMap(f => this.genFront(f)), ...advs, ...middle, ...end];
      } else if (c.elided) {
        out = [vg.finite, ...advs, ...middle, ...end];
      } else if (c.front.length) {
        const [first, ...others] = c.front;
        out = [...this.genFront(first), vg.finite, ...subj, ...others.flatMap(f => this.genFront(f)),
          ...advs, ...middle, ...end];
      } else {
        out = [...subj, vg.finite, ...advs, ...middle, ...end];
      }
    } else if (kind === 'sub') {
      const conj = c.elided ? null : c.zeroThat ? this.w(lookup(this.L, ['that'], ['conjunction']).entry.sw) : this.conjPiece(c.conjTok);
      // rules 6 and 7: not and particles stand directly before the final verb
      out = [conj, ...subj, ...advs, ...middle, ...vg.nonfinite, ...coordParts, ...neg, ...particles, vg.finite];
    } else if (kind === 'rel') {
      const ant = c.antecedent;
      const rel = ant && this.G.determiners.demonstratives['þat'][ant.number || 'singular'][c.relCase];
      const head = c.elided ? [] : c.prep ? [this.prepPiece(c.prep), this.w(rel)]
        : c.complement ? [this.w(lookup(this.L, ['that'], ['conjunction']).entry.sw)] : [this.w(rel)];
      if (c.whose) head.push(...this.genNP(c.whose, c.whoseCase));
      const stranded = c.stranded ? [this.prepPiece(c.stranded)] : [];
      out = [...head, ...subj, ...advs, ...middle, ...stranded, ...vg.nonfinite, ...coordParts, ...neg, ...particles, vg.finite];
    } else {   // infinitive with tot
      const tot = lookup(this.L, ['to'], ['preposition']);
      out = [this.w(tot ? tot.entry.sw : 'to'), ...advs, ...middle, ...neg, ...particles, ...vg.nonfinite];
    }
    for (const v of vps) out.push(this.conjPiece(v.conj), ...this.genClause(v.clause, v.clause.kind));
    for (const x of extra) if (!x.afterVerb) out.push({ p: ',' }, ...x);
    if (c.interjection) out.unshift(this.anyWord(c.interjection), { p: ',' });
    return out.filter(Boolean);
  }

  genWh(c) {
    const whWord = tok => {
      const hit = this.lex(tok, ['adverb', 'conjunction', 'pronoun'], [tok.word]);
      return hit ? this.w(hit.entry.sw, tok) : this.unknown(tok);
    };
    if (c.wh.adv) {
      const out = [whWord(c.wh.adv)];
      if (c.wh.degree) out.push(c.wh.degree.isAdj ? this.genPredAdj(c.wh.degree) : this.anyWord(c.wh.degree));
      return out;
    }
    const how = c.wh.how ? [whWord(c.wh.how)] : [];   // "hoƿ feel fons"
    if (c.whSubject) return [...how, ...this.genNP(c.wh.np, 'nominative')];
    if (c.wh.prep) {
      const kase = this.L.prepCase.get(lookup(this.L, [c.wh.prep.word], ['preposition'])?.entry.sw) || 'dative';
      return [this.prepPiece(c.wh.prep), ...how, ...this.genNP(c.wh.np, kase)];
    }
    const copula = c.chain && c.chain.main && c.chain.main.be && !c.chain.passive && !c.chain.progressive;
    const stranded = c.rest.find(x => x.kind === 'particle' && x.tok.prepEntry);
    const kase = copula ? 'nominative' : stranded ? (this.L.prepCase.get(stranded.tok.prepEntry.entry.sw) || 'dative') : 'accusative';
    return [...how, ...this.genNP(c.wh.np, kase)];
  }

  genIng(c) {
    const middle = [], particles = [], extra = [];
    this.genRest(c, middle, particles, extra);
    const pp = c.perfectPP ? [this.verbForm(this.verbOf(c.perfectPP), 'pp', 'past', '3sg')] : [];
    return [...middle, ...particles, ...pp, ...extra.flatMap(x => [{ p: ',' }, ...x])];
  }
  genFront(f) {
    if (f.kind === 'sub') return [...this.genClause(f.clause, 'sub'), { p: ',' }];
    if (f.kind === 'ing') return [...this.genIng(f.clause), { p: ',' }];   // Framung onen maynland þeedland ...,
    if (f.kind === 'adv') return [this.genAdv(f.tok)];
    if (f.kind === 'pp') return this.genPP(f);
    if (f.kind === 'adjpp') return [this.prepPiece(f.prep), this.genPredAdj(f.adj)];
    if (f.kind === 'time') return this.genNP(f.np, 'accusative');
    return [];
  }

  genRest(c, middle, particles, extra) {
    const items = c.rest || [];
    const ch = c.chain;
    const copula = ch && ch.main && ch.main.be && !ch.progressive && !ch.passive;
    // In a main clause, a phrase set off by a comma goes after the final verb with what follows it
    // ("... geforþputod berigtod, ƿiþute tƿeamung ...").
    let tail = null;
    items.forEach((x, k) => {
      const next = items[k + 1];
      if (!tail && c.kind === 'main' && x.afterComma && x.kind === 'pp' && k > 0) { tail = []; extra.push(tail); }
      // "I was swimming and singing": the second participle follows the first at the end, ƿas sƿimung and singung
      if (!tail && ch?.progressive && x.kind === 'conj' && next?.kind === 'raw' && next.tok.isVerb && /ing$/.test(next.tok.word)) {
        tail = []; tail.afterVerb = true; extra.push(tail);
      }
      const target = tail || middle;
      const prevItem = items[k - 1];
      if (c.imperative && x.afterComma && x.kind === 'np' && k === items.length - 1) target.push({ p: ',' });   // "Sing, kitten!"
      if (prevItem && prevItem.last && prevItem.last.comma && !(tail && tail.length === 0)
        && !['sub', 'inf', 'particle'].includes(x.kind) && (tail || !['sub', 'inf'].includes(prevItem.kind))) {
        target.push({ p: ',' });
      }
      switch (x.kind) {
        case 'np': {
          // "The land is big, bordering the sea": the participle's object, not the predicate
          const ofPart = items.slice(0, k).some(y => y.kind === 'raw' && y.tok.isVerb && /ing$/.test(y.tok.word));
          const ofBeing = items.slice(0, k).some(y => y.kind === 'raw' && y.tok.be);   // "being the main spot": nominative
          const named = ch?.passive && NAMING_EN.has(ch.main.root);   // "Hi is on leeþer beþinkod.": the subject's predicate
          let kase = (copula && !ofPart) || ofBeing || named ? 'nominative' : 'accusative';
          if (!copula && next && next.kind === 'np' && !x.last.comma) kase = 'dative';   // give the kitten the table
          target.push(...this.genNP(x, kase));
          break;
        }
        case 'pp': target.push(...this.genPP(x)); break;
        case 'time': target.push(...this.genNP(x.np, 'accusative')); break;
        case 'adj': target.push(this.genPredAdj(x.tok)); break;
        case 'adv': target.push(this.genAdv(x.tok)); break;
        case 'conj': target.push(this.conjPiece(x.tok)); break;
        case 'particle': particles.push(this.genParticle(x.tok)); break;
        case 'inf':
        case 'sub': {
          const clause = this.genClause(x.clause, x.kind);
          if (tail) tail.push({ p: ',' }, ...clause); else extra.push(clause);
          break;
        }
        default: {
          // "He sat there, singing a song", "including them": the present participle, stem + -ung
          const ing = x.tok.be === 'ung' || x.tok.have === 'ung' || (x.tok.isVerb && !x.tok.phrase && /ing$/.test(x.tok.word));
          const v = ing ? this.verbOf(x.tok) : null;
          target.push(v && v.kind !== 'unknown' ? this.verbForm(v, 'ung') : this.anyWord(x.tok));
        }
      }
    });
  }

  prepPiece(tok) {
    const hit = tok.prepEntry || this.lex(tok, ['preposition'], [tok.word]);
    return hit ? this.w(hit.entry.sw, tok, hit.alts) : this.unknown(tok);
  }

  genPP(pp) {
    if (pp.ing) return [this.prepPiece(pp.prep), ...(pp.degree ? [this.genAdv(pp.degree)] : []), ...this.genIng(pp.ing)];
    const hit = pp.prep.prepEntry;
    const kase = (hit && this.L.prepCase.get(hit.entry.sw)) || 'dative';
    return [this.prepPiece(pp.prep), ...(pp.degree ? [this.genAdv(pp.degree)] : []), ...this.genNP(pp.np, kase)];
  }

  genParticle(tok) {
    const hit = this.lex(tok, ['particle', 'adverb', 'preposition'], [tok.word]);
    if (!hit) return this.unknown(tok);
    const all = [hit.entry.sw, ...hit.alts];
    const m = BY_MOOD[tok.word];
    const mood = m && !this.L.prefs.has(hit.key) && m[this.exclaim ? 'exclaim' : 'plain'];
    const pick = mood && all.includes(mood) ? mood : hit.entry.sw;
    return this.w(pick, tok, all.filter(x => x !== pick));
  }

  genAdv(tok) {
    const hit = this.lex(tok, ['adverb', 'phrase', 'particle', 'conjunction', 'noun', 'verb', 'adjective'], [tok.word]);
    if (hit) return this.w(hit.entry.sw, tok, hit.alts);
    if (/ly$/.test(tok.word)) {   // brightly: torgt + lic
      const base = this.lex(tok, ['adjective'], [tok.root, tok.word.replace(/ily$/, 'y').replace(/ly$/, '')]);
      if (base) return this.w(base.entry.sw + 'lic', tok);
    }
    return this.unknown(tok);
  }

  adjEntry(tok) {
    return this.lex(tok, ['adjective', 'determiner'], [tok.word, tok.root]);
  }

  participleAdj(tok) {
    for (const k of [this.L.infinitive(tok.word), this.L.pastInfinitive(tok.word), ...enRoots(tok.word)]) {
      if (!k || k === tok.word || !/^(pp|pastpp)$/.test(this.L.verbFormOf(tok.word, k) || '')) continue;
      const hit = this.lex(tok, ['verb'], [k]);
      if (hit) return this.verbForm({ kind: 'lex', entry: hit.entry, alts: hit.alts, tok }, 'pp');
    }
    return null;
  }

  genPredAdj(tok) {   // "The house is greater.": greater
    const hit = this.adjEntry(tok);
    return hit ? this.w(compare(hit.entry.sw, tok, hit.key), tok, hit.alts) : this.unknown(tok);
  }

  nounEntry(tok) {
    if (tok.compound) return { entry: { sw: tok.compound, forms: {} }, key: tok.word, alts: [] };
    const plural = isPlural(tok);
    const hit = this.lex(tok, ['noun', 'name'], [tok.word, tok.root, ...enRoots(tok.word)]);   // kittens' -> kitten
    if (!hit) return null;
    // "people" -> folks: the Swanish word is already plural
    const pluralLemma = plural && hit.key === tok.word && tok.root !== tok.word && /s$/.test(hit.entry.sw);
    return { ...hit, pluralLemma };
  }

  nounForm(hit, number, kase) {
    const e = hit.entry, f = e.forms, N = this.G.nouns.endings;
    if (hit.pluralLemma) return kase === 'dative' ? suffix(e.sw.replace(/s$/, ''), N.plural.dative) : e.sw;
    if (number === 'plural') {
      if (kase === 'dative') return f.dativePlural || suffix(e.sw, N.plural.dative);
      // hus -> huses, asc -> asces: after s or sc the plural s takes an e
      const end = N.plural[kase];
      // a plural without s takes one in the genitive: men -> mens, eyren -> eyrens
      if (f.plural) return kase === 'genitive' && !/s$/.test(f.plural) ? f.plural + 's' : f.plural;
      return /(s|sc|x|z)$/.test(e.sw) && /^s/.test(end) ? e.sw + 'e' + end : suffix(e.sw, end);
    }
    return suffix(e.sw, N.singular[kase]);
  }

  genNP(np, kase) {
    if (!np) return [];
    if (np.genitiveAlone) kase = 'genitive';
    const G = this.G;
    if (np.coord) {
      const out = [];
      np.coord.forEach((x, k) => {
        if (k) {
          const s = np.seps[k - 1];
          if (s === ',' || s.comma) out.push({ p: ',' });
          if (s !== ',') out.push(this.conjPiece(s.conj || s));
        }
        out.push(...this.genNP(x, kase));
        if (x.tailPPs && x.coord) for (const pp of x.tailPPs) out.push(...this.genPP(pp));
      });
      return out;
    }
    let out = [];
    if (np.pron) {
      out.push(this.w(np.pron.row.forms[np.independent ? 'possessive' : kase], np.tok));
    } else if (np.lexPron) {
      out.push(this.w(np.lexPron.entry.sw, np.tok, np.lexPron.alts));
    } else if (np.unknownTok) {   // "what": hƿat, when the dictionary has it
      out.push(this.anyWord(np.unknownTok));
    } else if (np.reciprocal) {
      // eac oþ "each other": oþ takes the strong ending (toƿard eac oþem)
      const each = lookup(this.L, ['each'], ['determiner']), other = lookup(this.L, ['other'], ['determiner']);
      if (!each || !other) out.push(this.unknown(np.tok));
      else out.push(this.w(each.entry.sw + ' ' + suffix(other.entry.sw, G.adjectives.declensions.strong.singular[kase]), np.tok));
    } else {
      const number = np.number;
      let decl = 'strong';
      if (np.preQuant) out.push(this.w(np.preQuant.det.entry.sw, np.preQuant.tok));
      if (np.genitive) { out.push(...this.genNP(np.genitive, 'genitive')); decl = 'mixed'; }
      if (np.relGenitive) decl = 'mixed';   // þates ƿild deer, like after a possessive
      else if (np.det) {
        const d = np.det, tok = np.detTok;
        if (d.type === 'def') { out.push(this.w(G.articles.definite[number][kase], tok)); decl = 'weak'; }
        else if (d.type === 'indef') { out.push(this.w(G.articles.indefinite.singular[kase], tok)); decl = 'mixed'; }
        else if (d.type === 'dem') { out.push(this.w(G.determiners.demonstratives[d.sw][number][kase], tok)); decl = 'weak'; }
        else if (d.type === 'poss') { out.push(this.w(d.pron.row.forms.genitive, tok)); decl = 'mixed'; }
        else if (d.type === 'quant') { out.push(this.w(d.entry.sw, tok)); decl = 'strong'; }
      }
      for (const a of np.adjs) {
        if (a.sep) out.push(a.sep === ',' ? { p: ',' } : this.conjPiece(a.sep));
        for (const d of a.degs || []) out.push(this.genAdv(d));
        if (a.tok.number?.sw) {   // a cardinal takes no ending; an ordinal declines like an adjective: þe secounde king
          const n = a.tok.number;
          out.push(this.w(n.ordinal && !n.digits ? suffix(n.sw, G.adjectives.declensions[decl][number][kase]) : n.sw, a.tok));
          continue;
        }
        const hit = a.tok.isNumber ? null : this.adjEntry(a.tok);
        const ending = G.adjectives.declensions[decl][number][kase];
        if (!hit) {
          // "the estimated population": a verb's past participle declines like an adjective, þe geareadode folktale
          const pp = !a.tok.isNumber && this.participleAdj(a.tok);
          out.push(pp ? this.w(suffix(pp.w, ending), a.tok, pp.alts) : this.unknown(a.tok));
          continue;
        }
        const stem = compare(hit.entry.sw, a.tok, hit.key);
        out.push(this.w(suffix(stem, ending), a.tok, hit.alts));
      }
      np.nouns.forEach((n, k) => {
        const head = k === np.nouns.length - 1;
        let hit = this.nounEntry(n);
        // "a Boka", "two Boka": a person, not the country of the same name (Boka (man), not Boken)
        if (hit && hit.entry.pos?.has('name') && !hit.entry.pos.has('noun')
          && (np.det?.type === 'indef' || number === 'plural' || np.adjs.some(a => a.tok.number))) {
          const who = (this.L.byKanish.get(hit.key) || []).find(e => e.pos.has('noun') && /^(man|woman)$/.test(e.quals?.get(hit.key) || ''));
          if (who) hit = { entry: who, key: hit.key, alts: [] };
        }
        // "I speak Quanese", "He is Quanese": bare, the demonym is the language or the adjective;
        // "a Quanese", "two Quanese" are people, the noun "Quanese (man)"
        if (hit && /^(man|woman)$/.test(hit.entry.quals?.get(hit.key) || '') && !np.det && !np.genitive && !np.preQuant
          && !np.adjs.length && number !== 'plural') {
          const adj = lookup(this.L, [hit.key], ['adjective']);
          if (adj) { out.push(this.w(adj.entry.sw, n, adj.alts)); return; }
        }
        const adjHead = !hit && n.adjHead && this.adjEntry(n);
        if (adjHead) { out.push(this.w(compare(adjHead.entry.sw, n, adjHead.key), n, adjHead.alts)); return; }   // þe fernest
        if (!hit) {
          const other = !np.det && !np.genitive && !n.month && !n.tags.has('Ordinal') && lookup(this.L, [n.word, n.root]);   // "trust" is only an adjective
          if (other) { out.push(this.w(other.entry.sw, n, other.alts)); return; }
          const proper = n.tags.has('ProperNoun');
          out.push(this.unknown(n, head && kase === 'genitive' && proper ? n.text + 'es' : undefined));
          return;
        }
        out.push(this.w(head ? this.nounForm(hit, number, kase) : hit.entry.sw, n, hit.alts));
      });
    }
    for (const pp of [...np.pps, ...(np.tailPPs || [])]) out.push(...this.genPP(pp));
    if (np.appos) {   // , meanlic kiþey Afanland,
      const a = np.appos;
      if (a.commaBefore) out.push({ p: ',' });
      if (a.adv) out.push(this.genAdv(a.adv));
      if (a.tok) out.push(this.anyWord(a.tok));
      out.push(...this.genNP(a.np, kase));
      if (a.commaAfter) out.push({ p: ',' });
    }
    if (np.rel) out.push({ p: ',' }, ...this.genClause(np.rel, 'rel'), { p: ',' });
    if (np.participle) {   // verb-final: in þisem oaþ geforþputod
      const middle = [], particles = [], extra = [];
      this.genRest(np.participle, middle, particles, extra);
      out.push(...middle, ...particles, this.verbForm(this.verbOf(np.participle.chain.main), 'pp', 'past', '3sg'));
      for (const x of extra) out.push({ p: ',' }, ...x);
    }
    if (np.rel2) out.push({ p: ',' }, this.conjPiece(np.rel2.conj), ...this.genClause(np.rel2.clause, 'rel'), { p: ',' });
    return out;
  }
}

/* ---------- Sentences ---------- */

// Words and punctuation in output order: { text, punct } or { text, unknown, alts, kanish }.
// "semi-presidential": half-foresitterlic; the hyphen stays when the two words still stand side by side
function segment(pieces, hyphens = new Set()) {
  const segs = [];
  for (const x of pieces) {
    if (!x) continue;
    if (x.p) {
      const last = segs[segs.length - 1];
      if (last && !last.punct) segs.push({ text: x.p, punct: true });
    } else if (x.w) {
      const last = segs[segs.length - 1];
      if (last && !last.punct && hyphens.has(last.kanish + '|' + x.kanish)) segs.push({ text: '-', punct: true, glue: true });
      segs.push({ text: x.w, unknown: !!x.unk, alts: x.alts, kanish: x.kanish, key: x.key, paren: x.paren, anglish: x.anglish });
    }
  }
  while (segs.length && segs[segs.length - 1].punct) segs.pop();
  return segs;
}

// "please" as a request, not the verb ("to please the king", "as you please")
const NOM_PRONOUNS_EN = new Set(['i', 'you', 'we', 'they', 'he', 'she', 'it', 'who']);
function politePlease(part, j) {
  const prev = part[j - 1], next = part[j + 1];
  if (prev?.word === 'to') return false;
  if (!prev || WH_EN.has(prev.word) || prev.comma || part[j].comma) return true;
  if (!next) return !NOM_PRONOUNS_EN.has(prev.word);   // "Help me please"
  return !!(next.isVerb || next.be || next.have || next.do || next.modal);   // "Can I please have a cat"
}

// kindlic askode when please opens the sentence; queem everywhere else
function pleaseEntry(L, front) {
  const list = L.byKanish.get('please') || [];
  return (front ? list.find(x => x.pos.has('phrase')) : list.find(x => x.pos.has('interjection'))) || list[0];
}

// Takes the request word out of the clause when it opens it, follows the question word or ends it;
// inside the clause ("Can I please have a cat") it stays where it is, as queem
function takePlease(part, L) {
  // the verb ("They please the king"): compromise tags every please as an expression
  part.forEach((t, j) => {
    if (t.word !== 'please' || politePlease(part, j)) return;
    t.isVerb = true; t.isAdv = false; t.isNoun = false;
    t.tags.delete('Expression');
    t.tags.add('Verb').add(part[j - 1]?.word === 'to' ? 'Infinitive' : 'PresentTense');
  });
  const k = part.findIndex((t, j) => t.word === 'please' && politePlease(part, j));
  if (k < 0) return null;
  const t = part[k], prev = part[k - 1];
  const comma = t.comma || !!prev?.comma;
  const where = k === 0 ? 'front' : k === 1 && WH_EN.has(prev.word) ? 'afterWh' : k === part.length - 1 ? 'end' : null;
  // "When I go, please don't follow me": the comma before it still ends the fronted clause
  if (!where) {
    t.comma = false;
    t.forced = pleaseEntry(L, false);
    return null;
  }
  if (prev) { prev.comma = false; prev.end = prev.end || t.end; }
  part.splice(k, 1);
  return { tok: t, where, comma };
}

function placePlease(got, { tok, where, comma }, gen, L) {
  const hit = gen.pleaseChoice(where === 'front');
  if (hit) tok.choiceKey = hit.key;
  const word = hit ? gen.w(hit.entry.sw, tok, hit.alts) : gen.unknown(tok);
  if (where === 'front') got.unshift(word, ...(comma ? [{ p: ',' }] : []));
  else if (where === 'afterWh') {
    const at = got.findIndex(x => x.w);
    got.splice(at + 1, 0, ...(comma ? [{ p: ',' }, word, { p: ',' }] : [word]));
  } else got.push(...(comma ? [{ p: ',' }] : []), word);
}

// compromise tags "they self-hate", "those that fear fire" as nouns: a verb phrase is finite unless its tags say otherwise
function untensed(t) {
  if (['PastTense', 'PresentTense', 'Participle', 'Gerund', 'Infinitive'].some(x => t.tags.has(x))) return;
  t.tags = new Set([...[...t.tags].filter(x => !['Noun', 'Singular', 'Plural', 'Uncountable'].includes(x)), 'Verb', 'PresentTense']);
}

function translateSentence(s, L, opts = {}) {
  // "(2 miles)": compromise keeps a bracket beside a digit in the word itself
  s = { ...s, terms: s.terms.map(t => {
    const open = (t.text || '').match(/^[([]+/)?.[0] || '', close = (t.text || '').match(/[)\]]+$/)?.[0] || '';
    if (!open && !close) return t;
    return { ...t, pre: (t.pre || '') + open, post: close + (t.post || ''), text: t.text.slice(open.length, t.text.length - close.length) };
  }) };
  const a = s.terms.findIndex(t => OPEN_BRACKET.test(t.pre || ''));
  const b = a < 0 ? -1 : s.terms.findIndex((t, k) => k >= a && CLOSE_BRACKET.test(t.post || ''));
  if (b >= 0) return bracketed(s, L, a, b, opts);
  let toks = s.terms.map(makeToken).filter(Boolean);
  if (!toks.length) return { kanish: s.text, swanish: '', unknown: [], segments: [] };
  toks.forEach((t, k) => {
    if (!t.possessive) return;
    // "the eggs' colour": what the genitive owns is a noun, though compromise read a verb
    const n = toks[k + 1];
    if (n && n.tags.has('Verb') && !n.tags.has('Noun') && lookup(L, [n.word, ...enRoots(n.word)], ['noun'])) {
      n.tags = new Set([...[...n.tags].filter(x => !/Verb|Tense|Infinitive/.test(x)), 'Noun', 'Singular']);
    }
    // "the men's house": the plural's singular, as for "the men"
    if (!t.tags.has('Plural') || t.root !== t.word || /s$/.test(t.word)) return;
    const one = L.singular(t.word);
    if (one && one !== t.word) t.root = one;
  });
  // "a few kings": few alone, not the article on; compromise reads "a few" as a number
  toks = toks.filter((t, k) => !(t.word === 'a' && !t.comma && toks[k + 1]?.word === 'few'));
  toks = mergeConjunctions(mergePhrases(toks, L), L);
  toks = foldNumbers(groupNumbers(toks, L), L);
  toks.forEach(t => classify(t, L));
  // "in May": a capitalised may inside the sentence is the month, kept as written, not the modal
  toks.forEach((t, k) => {
    if (!t.modal || !k || toks[k - 1].colon || !/^\p{Lu}/u.test(t.text) || !MONTHS_EN.test(t.word)) return;
    t.modal = null; t.month = true; t.isNoun = true; t.isVerb = false; t.isAdj = false; t.isAdv = false;
    t.tags = new Set(['Noun', 'ProperNoun', 'Singular']);
  });
  // "on 3 Mithalvan": the day before a month is the ordinal 3. (Numbers tab note), not þre Miþvanen
  toks.forEach((t, k) => {
    const n = t.number, m = toks[k + 1];
    if (!n || n.ordinal || !/^\d{1,2}$/.test(n.digits || '') || n.value < 1 || n.value > 31 || t.comma || !m) return;
    if (!L.months.has(m.word) && !(MONTHS_EN.test(m.word) && /^\p{Lu}/u.test(m.text))) return;
    t.number = { ...n, ordinal: true, sw: n.digits + '.' };
    t.tags = new Set([...t.tags].filter(x => x !== 'Cardinal')).add('Ordinal');
  });
  // "He has three Kanland books", "Three ships sail": a count above one cannot take the -s verb, so that word is
  // the plural noun; a word after it the dictionary has as a verb is then the verb, when no other verb follows.
  // Not a year: "In 1990 Kanland ships oil"
  const P = new Parser(toks, L);
  toks.forEach((t, k) => {
    const n = t.number;
    if (!n || n.ordinal || n.value < 2 || n.value >= 1000 || t.comma) return;
    let j = k + 1;
    while (toks[j] && (toks[j].isNoun || toks[j].isAdj) && !toks[j].pron && !toks[j].isVerb && !isPlural(toks[j])
      && !toks[j].comma && !toks[j].possessive) j++;
    const q = toks[j], r = toks[j + 1];
    if (!presentSg(q) || q.comma || !P.nounReadable(q)) return;
    P.asNoun(q); q.counted = true;
    if (r && r.isNoun && !r.pron && !isPlural(r) && !q.end && !P.finiteAhead(j + 2)
      && lookup(L, [r.word, ...enRoots(r.word)], ['verb'])) P.asVerb(r, 'PresentTense');
  });
  // "in case of rain", "red by the time.": no clause follows, so the words go back to being a phrase with a
  // preposition; not "known as" (kiþey), which needs no clause
  toks = toks.flatMap((t, k) => {
    if (!t.subPhrase || !t.parts || !lookup(L, [t.parts[0].word], ['preposition']) || new Parser(toks, L).npThenFinite(k + 1)) return [t];
    const parts = t.parts.map(p => ({ ...p }));
    parts.forEach(p => classify(p, L));
    return parts;
  });
  // "Two Ausartans came": compromise reads a proper noun, not a plural; the dictionary has the singular as a noun
  toks.forEach(t => {
    if (!t.isNoun || !t.tags.has('ProperNoun') || t.tags.has('Plural') || !/[^s]s$/.test(t.word) || L.byKanish.has(t.word)) return;
    const sg = t.word.slice(0, -1);
    if (!(L.byKanish.get(sg) || []).some(e => e.pos.has('noun'))) return;
    t.root = sg; t.tags.delete('Singular'); t.tags.add('Plural');
  });
  // every entry the dictionary has for the word is an adjective, or a capitalised one (Ausartan: Usartiscman)
  const adj = e => e.pos.has('adjective');
  const adjOnly = t => {
    const list = L.byKanish.get(t.word) || [];
    return list.some(adj) && list.every(e => adj(e) || /^\p{Lu}/u.test(e.sw));
  };
  // "I saw the Kanish books": compromise reads books as a verb after the demonym. In an object (a verb before it)
  // or after an article it is the noun; "Swanish sounds good" keeps its verb
  toks.forEach((t, k) => {
    const p = toks[k - 1], p2 = toks[k - 2];
    if (!p || !t.isVerb || t.isNoun || t.phrase || p.comma || p.end || !/^\p{Lu}/u.test(p.text) || !p.isNoun || !adjOnly(p)) return;
    let verbBefore = false;
    for (let j = k - 2; j >= 0 && !toks[j].comma && !toks[j].end; j--) {
      if (toks[j].isVerb || toks[j].be || toks[j].have || toks[j].modal) { verbBefore = true; break; }
    }
    const det = p2 && (ARTICLES_EN[p2.word] || DEMONSTRATIVES_EN[p2.word] || p2.possessive || p2.pron?.slots.includes('genitive'));
    if (!verbBefore && !det) return;
    const hit = lookup(L, [t.word, ...enRoots(t.word, true)], ['noun']);
    if (!hit) return;
    t.isVerb = false; t.isNoun = true;
    t.tags = new Set([...[...t.tags].filter(x => !/Verb|Tense|Infinitive|Copula/.test(x)), 'Noun', hit.key !== t.word && /s$/.test(t.word) ? 'Plural' : 'Singular']);
    t.root = hit.key;
  });
  // "Nothing is left", "the food was left there": the participle of leave, not the side ƿinster.
  // "the left hand", "on the left", "turn left" stay the side; "He left" is the verb already
  toks.forEach((t, k) => {
    if (t.word !== 'left' || t.phrase) return;
    const p = toks[k - 1], n = !t.comma && !t.end ? toks[k + 1] : null;
    if (!p || p.comma || p.end || !(p.be || p.have) || (n && n.isNoun && !n.pron)) return;
    t.root = 'leave'; t.isVerb = true; t.isAdj = false; t.isNoun = false;
    t.tags = new Set([...[...t.tags].filter(x => !/Adjective|Noun|Singular|Plural|Tense|Infinitive/.test(x)), 'Verb', 'Participle']);
  });
  // "an estimated 2001 population": a past form between an article and a noun or number is the participle,
  // used as an adjective (compromise reads the verb before a number)
  toks.forEach((t, k) => {
    const p = toks[k - 1], n = toks[k + 1];
    if (!t.isVerb || t.phrase || t.comma || !p || p.comma || !ARTICLES_EN[p.word] || !n) return;
    if (!(t.tags.has('PastTense') || t.tags.has('Participle')) || !(n.isNoun || n.isAdj || n.isNumber)) return;
    t.isVerb = false; t.isAdj = true;
    t.tags = new Set([...[...t.tags].filter(x => !/Verb|Tense|Participle|Infinitive/.test(x)), 'Adjective']);
  });
  // "The town is old, dating back to the war": after a comma, an -ing word that opens a phrase is the participle,
  // not the noun "dating"; not "I like swimming, running and singing", nor a noun the dictionary has ("evening")
  toks.forEach((t, k) => {
    const p = toks[k - 1], n = toks[k + 1];
    if (!p || !p.comma || t.phrase || t.comma || t.end || !/..ing$/.test(t.word)) return;
    if (!n || /^(and|or)$/.test(n.word) || n.be || n.have || n.modal || L.byKanish.has(t.word)) return;   // not "running is good"
    if (t.isVerb) { if (t.tags.has('Gerund')) t.ingPhrase = true; return; }
    const inf = L.infinitive(t.word);
    if (!inf || inf === t.word || !(L.byKanish.get(inf) || []).some(e => e.pos.has('verb') || e.pos.has('noun'))) return;
    t.isVerb = true; t.isNoun = false; t.root = inf; t.ingPhrase = true;
    t.tags = new Set([...[...t.tags].filter(x => !/Noun|Singular|Plural/.test(x)), 'Verb', 'Gerund']);
  });
  // "I speak Boka", "I speak Kanish and Boka", "say it in Boka", "written in Boka": the language, where the
  // dictionary has "Boka (language)" beside the country Boka; not "I went to Boka", "I learned Kanish in Boka"
  toks.forEach((t, k) => {
    if (!t.isNoun || t.phrase || !(L.byKanish.get(t.word) || []).some(e => e.quals?.get(t.word) === 'language')) return;
    const speech = p => p && p.isVerb && [p.root, p.word, L.infinitive(p.word), L.pastInfinitive(p.word)].some(v => v && SPEECH_VERBS.test(v));   // written -> write
    let j = k - 1;
    if (toks[j] && /^(in|into)$/.test(toks[j].word) && !toks[j].comma) {
      j--;
      if (toks[j] && /^(it|this|that|them)$/.test(toks[j].word)) j--;
      if (speech(toks[j])) t.sense = 'language';
      return;
    }
    // back over the other objects of the list and the indirect object: "Kanish and", "fluent", "him"
    while (toks[j] && !toks[j].end && !toks[j].semi && !toks[j].isVerb
      && ((toks[j].isNoun && !toks[j].possessive) || toks[j].isAdj || /^(and|or|him|her|them|me|us|you)$/.test(toks[j].word))) j--;
    if (speech(toks[j]) && !toks[j].end) t.sense = 'language';
  });
  // "The dog lies on the floor", "Here lies the king", "He lay down": lie (down); lay as its past.
  // "He lied", "lie to me": lie (falsehood). Not "lay the book down", "lay eggs".
  toks.forEach((t, k) => {
    if (t.phrase || !/^(lie|lies|lying|lay|lain|lied)$/.test(t.word)) return;
    const n = !t.comma && !t.end ? toks[k + 1] : null, p = toks[k - 1];
    if (t.word === 'lied' || (n && (n.word === 'to' || n.word === 'about'))) { t.sense = 'falsehood'; return; }
    if (!(n && LIE_PLACE.has(n.word)) && !(t.word !== 'lay' && p && !p.comma && (p.word === 'here' || p.word === 'there'))) return;
    t.sense = 'down';
    if (t.word === 'lay' || t.word === 'lain') {
      t.root = 'lie'; t.isVerb = true; t.isNoun = false;
      t.tags = new Set([...[...t.tags].filter(x => !/Tense|Infinitive|Noun|Singular|Plural/.test(x)), 'Verb', t.word === 'lay' ? 'PastTense' : 'Participle']);
    }
  });
  // "I like you", "Do you like music?", "would like", "to like": a preposition the dictionary also has as a verb
  // is the verb after a subject pronoun, a modal, do, not or to, and after a noun when the clause has no other verb;
  // not "sings like a king", "is like a king", "things like that are good"
  toks.forEach((t, k) => {
    if (!t.prepEntry || t.phrase || !lookup(L, [t.word, t.root, ...enRoots(t.word)], ['verb'])) return;
    const p = toks[k - 1];
    if (!p || p.comma) return;
    // "Do you like music?": compromise reads like as a preposition, but the inverted do needs its verb
    const pp = toks[k - 2];
    if (!t.isVerb && !(p.pron?.slots.includes('nominative') && (pp?.do || pp?.modal))) return;
    let verb = !!(p.pron?.slots.includes('nominative') || p.modal || p.do || p.neg || p.word === 'to');
    if (!verb && p.isNoun && !p.possessive) {
      verb = true;
      for (let j = k + 1; j < toks.length && !toks[j - 1].end; j++) {
        const x = toks[j];
        if (x.be || x.have || x.do || x.modal || (x.isVerb && (x.tags.has('PastTense') || x.tags.has('PresentTense')))) { verb = false; break; }
      }
    }
    if (verb) t.prepEntry = null;
  });
  // "Because of that, she shouted.": one preposition, for (because) + ef (of); ef's case, the dative, is genPP's default
  for (let k = 0; k + 1 < toks.length; k++) {
    const a = toks[k], b = toks[k + 1];
    if (a.word !== 'because' || b.word !== 'of' || a.comma) continue;
    const conj = lookup(L, ['because'], ['conjunction']), of = b.prepEntry;
    if (!conj || !of) break;
    toks.splice(k, 2, { ...b, word: 'because of', root: 'because of', text: a.text + ' ' + b.text,
      prepEntry: { ...of, key: 'because of', entry: { ...of.entry, sw: conj.entry.sw + ' ' + of.entry.sw }, alts: [] } });
  }
  // "the southwestern house", "the larboard side": compromise reads the adjective as a noun; every entry the
  // dictionary has for it is an adjective (some also a noun: larbord, "noun, adjective").
  // Capitalised too: "the Ausartan king" is Usartisc, though compromise reads a proper noun; a demonym
  // that is also a noun (Ausartan: Usartiscman, capitalised) is still the adjective before a noun
  // a noun follows, or "and"/"or" and another adjective before it: "the Quanese and Angese kings"
  const beforeNoun = k => {
    const n = toks[k + 1], m = toks[k + 2];
    if (!n) return false;
    if (n.isNoun) return true;
    return /^(and|or)$/.test(n.word) && !!m && !m.comma && (m.isAdj || (m.isNoun && adjOnly(m))) && beforeNoun(k + 2);
  };
  toks.forEach((t, k) => {
    if (!t.isNoun || t.phrase || t.possessive || t.comma || !beforeNoun(k)) return;
    if (!adjOnly(t)) return;
    t.isNoun = false; t.isAdj = true;
    t.tags = new Set([...t.tags].filter(x => !['Noun', 'ProperNoun', 'Singular', 'Plural'].includes(x)));
    t.tags.add('Adjective');
  });
  // "Kanish and Swanish are good": compromise reads the first as an adjective; joined to a noun that ends
  // the phrase, a word the dictionary has only as a capitalised demonym is the language or people, as Swanish is
  toks.forEach((t, k) => {
    const n = toks[k + 1], m = toks[k + 2];
    if (!t.isAdj || t.comma || !n || !/^(and|or)$/.test(n.word) || !m || !m.isNoun || toks[k + 3]?.isNoun) return;
    const list = L.byKanish.get(t.word) || [];
    if (!list.length || !list.every(e => /^\p{Lu}/u.test(e.sw))) return;
    t.isAdj = false; t.isNoun = true;
    t.tags = new Set([...t.tags].filter(x => x !== 'Adjective'));
    ['Noun', 'ProperNoun', 'Singular'].forEach(x => t.tags.add(x));
  });
  // "Self-hate is bad.", "his self-hate": a hyphenated word the dictionary only has as a verb, where a noun goes
  toks.forEach((t, k) => {
    if (!t.phrase || !t.isVerb || t.isNoun) return;
    const prev = toks[k - 1], next = toks[k + 1];
    if (!t.tags.has('Hyphenated')) return untensed(t);
    const finiteNext = !!next && !!(next.be || next.have || next.do || next.modal
      || (next.isVerb && (next.tags.has('PastTense') || next.tags.has('PresentTense'))));
    const det = prev && !prev.comma && (ARTICLES_EN[prev.word] || NOUN_DETS_EN.has(prev.word));
    const start = !prev || prev.comma || prev.semi || prev.word === 'her'
      || (prev.word === 'that' && toks[k - 2]?.isVerb);   // "He said that self-hate grows", not "those that self-hate"
    if (det || (start && finiteNext) || (!prev && t.comma)) { t.isVerb = false; t.isNoun = true; return; }
    untensed(t);
  });
  const end = [...toks].reverse().find(t => t.end)?.end || '.';
  // names: a word written with a capital that does not open the sentence or follow a colon
  toks.forEach((t, k) => { if ((!k && !opts.inner) || toks[k - 1]?.colon) t.first = true; });
  const capd = t => !!t && !t.first && !t.pron && /^\p{Lu}/u.test(t.text);
  toks.forEach((t, k) => { t.nameRun = capd(t) && (capd(toks[k - 1]) || capd(toks[k + 1])); });
  const hyphens = new Set(toks.flatMap((t, k) => t.hyphen && toks[k + 1] ? [t.text + '|' + toks[k + 1].text] : []));
  const parts = [[]], seps = [];
  for (const t of toks) {
    parts[parts.length - 1].push(t);
    if (t.semi) { parts.push([]); seps.push(t.colon ? ':' : ';'); }
  }
  const gen = new Gen(L);
  gen.exclaim = end === '!';
  const pieces = [];
  parts.forEach((part, k) => {
    if (!part.length) return;
    if (k) pieces.push({ p: seps[k - 1] });
    // "transliterated: Rasanbhūmi": a label, the past participle oferstaffod, not the past tense
    const label = part.length === 1 && part[0].colon && part[0].isVerb && gen.participleAdj(part[0]);
    if (label) { pieces.push(gen.w(label.w, part[0], label.alts)); return; }
    const please = takePlease(part, L);
    const got = part.length ? gen.genTop(new Parser(part, L).parseTop(end === '?')) : [];
    if (please) placePlease(got, please, gen, L);
    pieces.push(...got);
  });
  const segments = segment(pieces, hyphens);
  if (segments.length) segments[0].text = segments[0].text.charAt(0).toUpperCase() + segments[0].text.slice(1);
  segments.push({ text: end, punct: true });
  return {
    kanish: s.text,
    swanish: joinSegments(segments),
    unknown: segments.filter(x => x.unknown).map(x => x.kanish || x.text),
    segments,
  };
}

// "Vosenland (ƿiþute overseas þeedlanden), rimung": a space before an opening bracket, none after it
function joinSegments(segs) {
  return segs.map((x, k) => (k && (!x.punct || x.open) && !segs[k - 1].open && !segs[k - 1].glue ? ' ' : '') + x.text).join('');
}

// "Vosennac (without overseas territories), bordering ...": the words in brackets are translated on their own
// and follow the word before the bracket, wherever the sentence puts it
const OPEN_BRACKET = /[([]/, CLOSE_BRACKET = /[)\]]/;
let parenIds = 0;
function bracketed(s, L, a, b, opts) {
  const terms = s.terms.map(t => ({ ...t }));
  const open = terms[a].pre.match(OPEN_BRACKET)[0], close = terms[b].post.match(CLOSE_BRACKET)[0];
  const after = terms[b].post.slice(terms[b].post.indexOf(close) + 1);   // "), " -> ", "
  const inner = terms.slice(a, b + 1);
  inner[0].pre = inner[0].pre.replace(OPEN_BRACKET, '');
  const own = terms[b].post.slice(0, terms[b].post.indexOf(close));   // "(The king came.)": its own full stop
  inner[inner.length - 1].post = own;
  const outer = [...terms.slice(0, a), ...terms.slice(b + 1)];
  const id = ++parenIds;
  if (a > 0) { const host = terms[a - 1]; host.post = host.post.replace(/\s+$/, '') + after; host.paren = id; }
  const inn = translateSentence({ text: inner.map(t => t.text).join(' '), terms: inner }, L, { inner: true });
  const innSegs = inn.segments.slice(0, inn.segments.at(-1)?.punct && !/[.!?]/.test(own) ? -1 : undefined);
  if (innSegs.length && a > 0 && (/^\p{Ll}/u.test(inner[0].text) || inner[0].text === 'I')) innSegs[0].text = innSegs[0].text.charAt(0).toLowerCase() + innSegs[0].text.slice(1);
  const wrapped = [{ text: open, punct: true, open: true }, ...innSegs, { text: close, punct: true }];
  if (!outer.length) return { kanish: s.text, swanish: joinSegments(wrapped), unknown: inn.unknown, segments: wrapped };
  const out = translateSentence({ text: s.text, terms: outer }, L, opts);
  const segs = out.segments;
  let at = a > 0 ? segs.findIndex(x => x.paren === id) + 1 : 0;
  if (a > 0 && !at) at = segs.length - (segs.at(-1)?.punct ? 1 : 0);   // the word went where no mark follows it
  segs.splice(at, 0, ...wrapped);
  return { kanish: s.text, swanish: joinSegments(segs), unknown: [...new Set([...out.unknown, ...inn.unknown])], segments: segs };
}
