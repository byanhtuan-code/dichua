// Nickname rules: 3-16 letters, digits or _, no reserved words and no swear words (a short English and Russian list,
// matched after folding look-alike characters). Returns null when the nick is fine, otherwise a short reason code.

const RESERVED = ['admin', 'administrator', 'moderator', 'mod', 'poketide', 'support', 'system', 'official', 'staff', 'nintendo', 'pokemon'];
// Roots, matched anywhere in the folded nick. Kept short on purpose: obvious slurs and swearing only.
const ROOTS = [
  'fuck', 'shit', 'bitch', 'cunt', 'pussy', 'whore', 'slut', 'nigg', 'faggot', 'retard', 'nazi', 'hitler', 'porn',
  'хуй', 'хуе', 'хуё', 'хуя', 'пизд', 'ебан', 'ебат', 'ёбан', 'ебал', 'бляд', 'блят', 'сука', 'суки', 'мудак', 'мудил', 'пидор', 'пидар', 'гандон', 'шлюх', 'залуп', 'дроч', 'нацист', 'гитлер'
];
// Latin look-alikes of Cyrillic letters and digit stand-ins, so "xyй" or "fu_ck" do not slip through.
const FOLD = { a: 'а', e: 'е', o: 'о', p: 'р', c: 'с', x: 'х', y: 'у', k: 'к', m: 'м', t: 'т', b: 'в', h: 'н' };
const DIGITS = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', $: 's' };

// Reserved names are compared on a visual skeleton (security review 1.44 F6): compatibility normalization (fullwidth and
// other compatibility forms -> plain letters), lower case, then Cyrillic/Greek letters that look like Latin ones -> Latin.
// Only the whole-name reserved check uses it; ordinary multilingual nicks are not changed or refused by it.
const CONFUSABLE = {
  'а': 'a', 'в': 'b', 'с': 'c', 'ԁ': 'd', 'е': 'e', 'ё': 'e', 'һ': 'h', 'н': 'h', 'і': 'i', 'ї': 'i', 'ј': 'j', 'к': 'k', 'ӏ': 'l',
  'м': 'm', 'о': 'o', 'р': 'p', 'ԛ': 'q', 'ѕ': 's', 'т': 't', 'у': 'y', 'ԝ': 'w', 'х': 'x',
  'α': 'a', 'β': 'b', 'ε': 'e', 'η': 'n', 'ι': 'i', 'κ': 'k', 'ν': 'v', 'ο': 'o', 'ρ': 'p', 'τ': 't', 'υ': 'u', 'χ': 'x'
};
// Capital Greek letters that look like Latin capitals but lower-case to unlike letters (Μ -> μ, Η -> η, Ν -> ν...).
const CONFUSABLE_UPPER = { 'Α': 'a', 'Β': 'b', 'Ε': 'e', 'Ζ': 'z', 'Η': 'h', 'Ι': 'i', 'Κ': 'k', 'Μ': 'm', 'Ν': 'n', 'Ο': 'o', 'Ρ': 'p', 'Τ': 't', 'Υ': 'y', 'Χ': 'x' };
// Review A P3 follow-up: diacritics are stripped (\u00e1dmin, \u0105dmin), and dotless i, small capitals and Latin alpha/script g
// fold to plain letters (adm\u0131n, \u1d00dmin, \u0251dmin). Digit stand-ins fold only for this reserved compare (adm1n, m0d).
const CONFUSABLE_LATIN = {
  '\u0131': 'i', '\u0251': 'a', '\u0261': 'g', '\u0142': 'l', '\u00f8': 'o', '\u0111': 'd', '\u0127': 'h', '\u1d00': 'a', '\u0299': 'b', '\u1d04': 'c', '\u1d05': 'd', '\u1d07': 'e', '\u0262': 'g', '\u029c': 'h',
  '\u026a': 'i', '\u1d0a': 'j', '\u1d0b': 'k', '\u029f': 'l', '\u1d0d': 'm', '\u0274': 'n', '\u1d0f': 'o', '\u1d18': 'p', '\u0280': 'r', '\ua731': 's', '\u1d1b': 't', '\u1d1c': 'u', '\u1d20': 'v',
  '\u1d21': 'w', '\u028f': 'y', '\u1d22': 'z'
};
const skeleton = s => [...[...s.normalize('NFKC')].map(ch => CONFUSABLE_UPPER[ch] || ch).join('').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')]
  .map(ch => CONFUSABLE[ch] || CONFUSABLE_LATIN[ch] || ch).join('');
const RESERVED_DIGITS = [{ 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b' }, { 0: 'o', 1: 'l', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b' }];
const reservedName = nick => {
  const base = skeleton(nick).replace(/_/g, '');
  return [base, ...RESERVED_DIGITS.map(map => base.replace(/[0-9]/g, d => map[d] || d))].some(x => RESERVED.includes(x));
};

function forms(nick) {
  const base = nick.toLowerCase().replace(/[_\s.-]/g, '').replace(/[0-9@$]/g, d => DIGITS[d] || d);
  const cyr = [...base].map(ch => FOLD[ch] || ch).join('');
  const lat = [...base].map(ch => Object.keys(FOLD).find(k => FOLD[k] === ch) || ch).join('');
  return [base, cyr, lat];
}

export function nickProblem(nick) {
  if (typeof nick !== 'string') return 'format';
  if (nick.length < 3 || nick.length > 16) return 'length';
  if (!/^[\p{L}\p{N}_]+$/u.test(nick)) return 'chars';
  const low = nick.toLowerCase();
  if (RESERVED.includes(low.replace(/_/g, '')) || reservedName(nick)) return 'reserved';
  const f = forms(nick);
  if (ROOTS.some(r => f.some(x => x.includes(r)))) return 'words';
  return null;
}

// Free text (clan description): only the swear-word roots apply, after the same look-alike folding. null = fine.
export function textProblem(text) {
  if (typeof text !== 'string') return 'format';
  const f = forms(text);
  return ROOTS.some(r => f.some(x => x.includes(r))) ? 'words' : null;
}
