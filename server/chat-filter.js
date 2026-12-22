/* Chat v1 text rules: length, control characters, links and mass mentions, and the list-based profanity replacement for
   the twelve interface languages. This module is pure: the Durable Object calls it, tests call it directly, and the
   client never runs a second copy of the rules.

   What this is: a v1 guard against casual abuse, not a security boundary. Links are refused, not made clickable; the
   profanity list is deliberately conservative (whole words, a few CJK phrases) and every message carries a report
   button as the real backstop. Obfuscation that this module does not catch (for example letters separated by spaces)
   is a documented limitation, not a silent promise. */
import { CHAT } from './chat-config.js';

const ZERO_WIDTH = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g;
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;
const MAX_RAW = 4096;

export function charLength(text) { return [...String(text)].length; }

/* Trim, one line, no control or bidi characters, at most CHAT.maxChars code points. */
export function cleanText(raw) {
  if (typeof raw !== 'string') return { ok: false, code: 'bad-body' };
  if (raw.length > MAX_RAW) return { ok: false, code: 'too-long' };
  let text = raw.replace(/\r\n?/g, '\n').replace(/[\t\n]+/g, ' ').replace(CONTROL, ' ').replace(ZERO_WIDTH, '');
  text = text.replace(/\s+/g, ' ').trim();
  if (!text) return { ok: false, code: 'empty' };
  if (charLength(text) > CHAT.maxChars) return { ok: false, code: 'too-long' };
  return { ok: true, text };
}

/* ---------- links and mentions ---------- */

const TLDS = 'com|net|org|info|biz|xyz|online|site|store|shop|club|app|dev|link|me|tv|io|gg|co|uk|us|de|fr|es|it|br|tr|vn|jp|cn|tw|hk|ru|su|kz|by|ua|рф';
const DOMAIN = new RegExp(`(^|[^\\p{L}\\p{N}])((?:[\\p{L}\\p{N}](?:[\\p{L}\\p{N}-]{0,61}[\\p{L}\\p{N}])?\\.)+(?:${TLDS}))(?=$|[^\\p{L}\\p{N}])`, 'iu');

/* Returns 'link', 'mention' or null. Message texts are stored as plain text and never rendered as HTML links, so this
   is a spam rule, not an XSS rule: escaping is done by the client. */
export function scanLinks(text) {
  const s = String(text).toLowerCase().replace(ZERO_WIDTH, '');
  if (/(?:https?:\/\/|\bwww\.|\bt\.me\/|discord\.(?:gg|com\/invite))/.test(s)) return 'link';
  // Discord-style mass pings and raw mention syntax have no place in an in-game chat.
  if (/(?:^|[\s(])@(?:everyone|here|channel)\b/.test(s) || /<@[!&]?\d{5,}>/.test(s)) return 'mention';
  // [.] / (dot) / spaced dots are the usual way round a plain domain check.
  const dotted = s
    .replace(/\s*[\[({]\s*\.\s*[\])}]\s*/g, '.')
    .replace(/\s*\(\s*dot\s*\)\s*/g, '.')
    .replace(/\s+dot\s+/g, '.')
    .replace(/\s*\.\s*/g, '.');
  if (DOMAIN.test(dotted)) return 'link';
  if (/(?:^|[^\d])\d{1,3}(?:\.\d{1,3}){3}(?:[^\d]|$)/.test(dotted)) return 'link';
  return null;
}

/* ---------- profanity ---------- */

const WORDS = {
  en: ['fuck', 'fucks', 'fucked', 'fucking', 'fucker', 'fuckers', 'motherfucker', 'motherfuckers', 'shit', 'shits', 'shitty',
    'bitch', 'bitches', 'cunt', 'cunts', 'asshole', 'assholes', 'dick', 'dicks', 'bastard', 'bastards', 'slut', 'sluts',
    'whore', 'whores', 'fag', 'fags', 'faggot', 'faggots', 'nigger', 'niggers', 'nigga', 'niggas', 'retard', 'retards'],
  ru: ['хуй', 'хуя', 'хую', 'хуем', 'хуе', 'хуё', 'хуи', 'хуев', 'хуёвый', 'пизда', 'пизды', 'пизде', 'пизду', 'пиздой',
    'пиздец', 'блядь', 'бляди', 'блядина', 'бля', 'блят', 'ебать', 'ебаться', 'ебал', 'ебала', 'ебали', 'ебёт', 'ебет',
    'ебанный', 'ебаный', 'ебанутый', 'еблан', 'мудак', 'мудаки', 'мудила', 'сука', 'суки', 'сучка', 'сучки', 'сучара',
    'гандон', 'залупа', 'нахуй', 'нихуя', 'похуй', 'охуеть', 'охуел'],
  de: ['scheiße', 'scheisse', 'scheiß', 'scheiss', 'fick', 'ficken', 'fickt', 'gefickt', 'arschloch', 'arschloch', 'wichser',
    'hure', 'huren', 'nutte', 'fotze', 'schwanz', 'miststück'],
  es: ['mierda', 'mierdas', 'joder', 'jodete', 'jodido', 'puta', 'putas', 'puto', 'putos', 'cabron', 'cabrona', 'cabrones',
    'coño', 'cojones', 'gilipollas', 'pendejo', 'pendeja', 'pendejos', 'maricon'],
  fr: ['merde', 'merdes', 'putain', 'putains', 'connard', 'connards', 'connasse', 'salope', 'salopes', 'enculé', 'encule',
    'enculer', 'nique', 'niquer', 'niqué', 'fdp', 'bordel', 'bâtard', 'batard'],
  it: ['merda', 'cazzo', 'cazzi', 'puttana', 'puttane', 'stronzo', 'stronza', 'stronzi', 'vaffanculo', 'minchia', 'coglione',
    'coglioni', 'troia', 'porca', 'porco'],
  'pt-BR': ['merda', 'merdas', 'porra', 'caralho', 'caralhos', 'foder', 'fuder', 'foda', 'fodase', 'puta', 'putas', 'puto',
    'buceta', 'bucetas', 'otario', 'otária', 'arrombado', 'arrombada'],
  tr: ['sik', 'siktir', 'siktirgit', 'sikeyim', 'sikerim', 'sikik', 'orospu', 'orospucocugu', 'amk', 'amina', 'amcik',
    'pic', 'yarrak', 'yarram', 'got', 'götveren', 'kahpe'],
  vi: ['địt', 'đụ', 'đụmá', 'cặc', 'lồn', 'đéo', 'đĩ', 'mẹkiếp', 'đmm', 'đm'],
  ja: ['くそ', 'クソ', '死ね', 'きもい', 'ちくしょう'],
  zh: ['操你', '肏你', '傻逼', '他妈的', '妈的', '鸡巴', '王八蛋', '混蛋', '去死', '屌'],
  'zh-Hant': ['操你', '肏你', '傻逼', '他媽的', '媽的', '雞巴', '王八蛋', '混蛋', '去死', '屌']
};

/* Letters that look like Latin ones. Both the dictionary and the message go through this map, so a Cyrillic word and
   its Latin look-alike spelling end up as the same string. */
const HOMO = {
  а: 'a', в: 'b', г: 'r', е: 'e', ё: 'e', к: 'k', м: 'm', н: 'h', о: 'o', п: 'n', р: 'p', с: 'c', т: 't', у: 'y', х: 'x',
  і: 'i', ї: 'i', ј: 'j', ѕ: 's', ԛ: 'q', ԝ: 'w', α: 'a', β: 'b', ε: 'e', η: 'n', ι: 'i', κ: 'k', ο: 'o', ρ: 'p', τ: 't',
  υ: 'u', χ: 'x', ω: 'w'
};
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 6: 'g', 7: 't', 8: 'b', 9: 'g', '@': 'a', $: 's', '!': 'i', '|': 'i' };

function foldChar(ch) {
  const low = ch.toLowerCase();
  return LEET[low] || HOMO[low] || low;
}

/* NFKD, no accents, no punctuation inside a token, homoglyphs and leet folded. */
export function foldWord(word) {
  let out = '';
  for (const ch of String(word).normalize('NFKD').replace(/\p{M}+/gu, '').replace(ZERO_WIDTH, '')) {
    const mapped = foldChar(ch);
    if (/[\p{L}\p{N}]/u.test(mapped)) out += mapped;
  }
  return out;
}

const EXACT = new Set();
const CJK = [];
for (const [lang, list] of Object.entries(WORDS)) {
  for (const word of list) {
    if (['ja', 'zh', 'zh-Hant'].includes(lang) && charLength(word) > 1) CJK.push(word.normalize('NFKD').toLowerCase());
    else EXACT.add(foldWord(word));
  }
}

/* Collapse punctuation between single letters so f.u.c.k is one word for the filter. */
function collapseDots(text) {
  return text.replace(/(?<![\p{L}\p{N}])[\p{L}][.\-_*]+(?=[\p{L}](?![\p{L}\p{N}]))/gu, m => m.replace(/[.\-_*]/g, ''));
}

/* Replace matched words with *** in the original text, preserving everything else. */
export function filterProfanity(text) {
  const source = collapseDots(String(text));
  const parts = [];
  let last = 0, hits = 0;
  const re = /[\p{L}\p{N}]+/gu;
  let m;
  while ((m = re.exec(source))) {
    const folded = foldWord(m[0]);
    if (folded && EXACT.has(folded)) {
      parts.push(source.slice(last, m.index), '***');
      last = m.index + m[0].length;
      hits++;
    }
  }
  parts.push(source.slice(last));
  let out = parts.join('');
  // CJK has no word boundaries in the tokenizer above, so its short list is matched as phrases.
  for (const phrase of CJK) {
    if (!out.includes(phrase)) continue;
    const before = out;
    out = out.split(phrase).join('***');
    if (out !== before) hits++;
  }
  return { text: out, filtered: hits > 0, hits };
}

/* One call for the Durable Object: returns a cleaned message or the refusal code. */
export function prepareMessage(raw, rules = []) {
  const cleaned = cleanText(raw);
  if (!cleaned.ok) return cleaned;
  const abuse = scanLinks(cleaned.text);
  if (abuse) return { ok: false, code: abuse };
  const filtered = filterProfanity(cleaned.text);
  // The owner list runs on the text filterProfanity already normalised once; with no rules it returns that text as is,
  // so a deployment with CHAT_MOD_BOT off (or an empty list) keeps the exact pre-filter output byte for byte.
  const owner = filterRules(filtered.text, rules, { normalized: true });
  return { ok: true, text: owner.text, filtered: filtered.filtered || owner.filtered, hits: filtered.hits + owner.hits };
}

/* ---------- owner list (B04) ---------- */

/* A stored rule is the folded word or phrase: lower case, no accents, no homoglyph tricks. Owner input goes through the
   same folding as a message, so a rule typed in Cyrillic also catches the Latin look-alike spelling. Punctuation only
   separates words; at most five words per rule and 64 characters after folding. */
export function normalizeRule(raw) {
  const parts = String(raw == null ? '' : raw).match(/[\p{L}\p{N}]+/gu) || [];
  if (!parts.length || parts.length > 5) return null;
  const folded = parts.map(foldWord).filter(Boolean);
  if (!folded.length) return null;
  const rule = folded.join(' ');
  return charLength(rule) <= 64 ? rule : null;
}

/* Read the owner list. A deployment without migration 0027 answers an empty list instead of failing every message. */
export async function loadFilterRules(db) {
  if (!db) return [];
  try {
    const out = await db.prepare('SELECT rule FROM chat_filter_rules').all();
    return (out.results || []).map(row => String((row && row.rule) || '')).filter(Boolean);
  } catch (e) {
    if (/no such table/i.test(String(e && e.message))) return [];
    throw e;
  }
}

/* Mask every owner-rule hit. A rule is matched as whole folded tokens, so a multi-word rule matches a contiguous run
   and a single word never matches inside a longer one. Spans are merged, so overlapping rules produce one ***.
   `normalized` means the caller already collapsed dotted single letters (prepareMessage does that once in
   filterProfanity): re-running collapseDots would merge the spans that pass already masked, so it is skipped. */
export function filterRules(text, rules, { normalized = false } = {}) {
  const source = normalized ? String(text) : collapseDots(String(text));
  if (!Array.isArray(rules) || !rules.length) return { text: source, filtered: false, hits: 0 };
  const tokens = [];
  const re = /[\p{L}\p{N}]+/gu;
  let m;
  while ((m = re.exec(source))) tokens.push({ at: m.index, end: m.index + m[0].length, word: foldWord(m[0]) });
  const spans = [];
  for (const raw of rules) {
    const rule = normalizeRule(raw);
    if (!rule) continue;
    const parts = rule.split(' ');
    for (let i = 0; i + parts.length <= tokens.length; i++) {
      let hit = true;
      for (let j = 0; j < parts.length; j++) if (tokens[i + j].word !== parts[j]) { hit = false; break; }
      if (hit) spans.push([tokens[i].at, tokens[i + parts.length - 1].end]);
    }
  }
  if (!spans.length) return { text: source, filtered: false, hits: 0 };
  spans.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged = [];
  for (const span of spans) {
    const last = merged[merged.length - 1];
    if (last && span[0] <= last[1]) last[1] = Math.max(last[1], span[1]);
    else merged.push([span[0], span[1]]);
  }
  let out = '', last = 0;
  for (const [from, to] of merged) { out += source.slice(last, from) + '***'; last = to; }
  return { text: out + source.slice(last), filtered: true, hits: merged.length };
}
