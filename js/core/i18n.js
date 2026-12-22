/* Localization catalog and compatibility translation. Stable keys resolve through the active language, then English. js/core/lang-boot.js picks the language before the bundle runs and loads its catalog (js/data/lang-<code>.js) into PT_LOCALES. DOM observers, canvas text methods and browser dialogs share the legacy phrase layer for old saved text; user-entered names remain marked translate=no. */
G.I18n = (() => {
  // 31.10 (owner): Traditional Chinese sits right after Simplified Chinese, the same order as the language menus.
  const LANGS = ['en', 'es', 'pt-BR', 'ru', 'fr', 'de', 'zh', 'zh-Hant', 'ja', 'tr', 'it', 'vi'];
  // Languages still being translated (js/core/lang-boot.js DRAFT) stay out of the menus unless already active.
  const DRAFT = (typeof self !== 'undefined' && self.PT_DRAFT_LANGS) || [];
  // Each language is listed by its own name.
  const NAMES = { en: 'English', es: 'Español', 'pt-BR': 'Português (Brasil)', ru: 'Русский', fr: 'Français', de: 'Deutsch', zh: '简体中文', 'zh-Hant': '繁體中文', ja: '日本語', tr: 'Türkçe', it: 'Italiano', vi: 'Tiếng Việt' };
  // Short codes for the start-screen button; ZH-T keeps the two Latin letters of every other badge and cannot be
  // confused with ZH (Simplified).
  const CODES = { en: 'EN', es: 'ES', 'pt-BR': 'PT', ru: 'RU', fr: 'FR', de: 'DE', zh: 'ZH', 'zh-Hant': 'ZH-T', ja: 'JA', tr: 'TR', it: 'IT', vi: 'VI' };
  const locales = Object.create(null);
  function register(language, values) { locales[language] = Object.assign(locales[language] || {}, values); }
  const loaded = (typeof self !== 'undefined' && self.PT_LOCALES) || {};
  for (const code of Object.keys(loaded)) register(code, loaded[code]);
  const wanted = (typeof self !== 'undefined' && self.PT_LANG) || 'vi';
  // A missing or failed catalog falls back to English instead of showing keys.
  const lang = LANGS.includes(wanted) && (wanted === 'en' || locales[wanted]) ? wanted : 'en';
  document.documentElement.lang = lang;
  function text(key, ...args) {
    const value = locales[lang]?.[key] ?? locales.en?.[key];
    if (value === undefined) throw new Error('Missing UI key: ' + key);
    return value.replace(/\{(\d+)\}/g, (_, i) => String(args[+i] ?? ''));
  }
  const KEY = 'ps.lang';
  // Strings already in the active language are never passed through the legacy phrase layer.
  let own = null;
  const ownValues = () => own || (own = new Set(lang === 'en' ? [] : Object.values(locales[lang] || {}).map(v => v.trim())));

  const exact = new Map(), exactLow = new Map();
  let patterns = [], frag = null, fragLow = null, fragMap = new Map();
  const cache = new Map();
  const L = '\\p{L}\\p{N}';
  const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  /* Register compatibility phrase translations. */
  function add(dict) {
    const fr = [];
    for (const [es, en] of Object.entries(dict)) {
      if (!en || es === en) continue;
      if (es.includes('{x}')) {
        const parts = es.split('{x}').map(reEsc);
        patterns.push({ re: new RegExp('^' + parts.join('(.+?)') + '$', 'u'), reI: new RegExp('^' + parts.join('(.+?)') + '$', 'iu'), en });
      } else {
        exact.set(es, en);
        exactLow.set(es.toLowerCase(), en);
        if (es.length >= 4 || /\s/.test(es)) { fr.push(es); fragMap.set(es.toLowerCase(), en); }
      }
    }
    // Use one whole-word expression, matching longer fragments first.
    const all = [...fragMap.keys()].sort((a, b) => b.length - a.length).map(reEsc).join('|');
    frag = all ? new RegExp(`(?<![${L}])(${all})(?![${L}])`, 'giu') : null;
    cache.clear();
  }

  function keepCase(src, en) {
    if (src === src.toUpperCase() && /\p{L}/u.test(src)) return en.toUpperCase();
    return en;
  }

  /* Translate non-padding text into the active language. */
  function t(s) {
    if (lang === 'es' || !s || typeof s !== 'string') return s;
    if (!/\p{L}/u.test(s)) return s;
    const c = cache.get(s);
    if (c !== undefined) return c;
    let r = core(s);
    if (cache.size > 4000) cache.clear();
    cache.set(s, r);
    return r;
  }

  function core(s) {
    // Preserve surrounding whitespace in DOM text nodes.
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
    // Normalize multiline HTML whitespace before matching.
    const lead = m[1], tail = m[3], body = m[2].replace(/\s+/g, ' ');
    if (!body) return s;
    const upper = body === body.toUpperCase() && /\p{L}/u.test(body);
    if (lang !== 'en' && ownValues().has(body)) return s;
    let r = exact.get(body);
    if (r === undefined && upper) { const e = exactLow.get(body.toLowerCase()); if (e !== undefined) r = keepCase(body, e); }
    if (r === undefined) {
      for (const p of patterns) {
        const mm = (upper ? p.reI : p.re).exec(body);
        if (!mm) continue;
        let i = 1;
        r = p.en.replace(/\{x\}/g, () => { const g = mm[i++]; return g === undefined ? '' : core(g); });
        r = keepCase(body, r);
        break;
      }
    }
    // Whole-word fragments would rewrite real words in Latin-script languages.
    if (r === undefined && frag && lang === 'en') {
      r = body.replace(frag, w => keepCase(w, fragMap.get(w.toLowerCase()) || w));
    }
    // Untranslated text is returned untouched, keeping no-break spaces and line breaks.
    return r === undefined ? s : lead + r + tail;
  }

  /* Format text placeholders with runtime arguments. */
  function f(es, ...vals) { let i = 0; return t(es).replace(/\{x\}/g, () => vals[i++]); }

  // ---------------- DOM ----------------
  const ATTRS = ['placeholder', 'title', 'alt', 'aria-label'];
  const skipEl = el => !!(el && el.closest && el.closest('[translate="no"], script, style, code'));

  function doText(n) {
    const p = n.parentElement;
    if (!p || skipEl(p)) return;
    const v = n.nodeValue;
    if (n.__tr === v) return;
    const r = t(v);
    n.__tr = r;
    if (r !== v) n.nodeValue = r;
  }
  function doEl(el) {
    if (skipEl(el)) return;
    if (el.dataset?.i18n && el.textContent !== text(el.dataset.i18n)) el.textContent = text(el.dataset.i18n);
    for (const a of ATTRS) {
      const key = el.getAttribute && el.getAttribute('data-i18n-' + a);
      if (key && el.getAttribute(a) !== text(key)) el.setAttribute(a, text(key));
      const v = el.getAttribute && el.getAttribute(a);
      if (v) { const r = t(v); if (r !== v) el.setAttribute(a, r); }
    }
  }
  function walk(root) {
    if (root.nodeType === 3) { doText(root); return; }
    if (root.nodeType !== 1 || skipEl(root)) return;
    doEl(root);
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let n;
    while ((n = tw.nextNode())) { if (n.nodeType === 3) doText(n); else doEl(n); }
  }

  function startDom() {
    // Map legacy website links to the English pages; Spanish keeps the originals.
    const EN_LINKS = lang === 'es' ? {} : { 'guia/': 'en/guide/', 'pokedex/': 'en/pokedex/' };
    document.querySelectorAll('a[href]').forEach(a => { const h = a.getAttribute('href'); if (EN_LINKS[h]) a.setAttribute('href', EN_LINKS[h]); });
    walk(document.body);
    new MutationObserver(ms => {
      for (const m of ms) {
        if (m.type === 'characterData') doText(m.target);
        else if (m.type === 'attributes') doEl(m.target);
        else m.addedNodes.forEach(walk);
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    document.title = t(document.title);
  }

  // Canvas text and browser dialogs.
  if (lang !== 'es') {
    const P = CanvasRenderingContext2D.prototype;
    for (const k of ['fillText', 'strokeText', 'measureText']) {
      const orig = P[k];
      P[k] = function (s, ...a) { return orig.call(this, typeof s === 'string' ? t(s) : s, ...a); };
    }
    const oc = window.confirm, oa = window.alert;
    window.confirm = s => oc.call(window, t(s));
    window.alert = s => oa.call(window, t(s));
  }

  /* Save the choice and reload; a ?lang= override is removed so the saved choice applies. */
  function set(l) {
    if (!LANGS.includes(l)) return;
    try { localStorage.setItem(KEY, l); } catch (e) { /* Ignored. */ }
    const u = new URL(location.href);
    u.searchParams.delete('lang');
    location.replace(u.toString());
  }

  /* BCP 47 tag for Intl formatting. */
  const locale = () => ({ en: 'en-US', es: 'es-419', 'pt-BR': 'pt-BR', ru: 'ru-RU', fr: 'fr-FR', de: 'de-DE', zh: 'zh-CN', 'zh-Hant': 'zh-TW', ja: 'ja-JP', tr: 'tr-TR', it: 'it-IT', vi: 'vi-VN' })[lang];

  /* Upper case for translated text drawn in capitals. Turkish needs its own rules (i → İ, ı → I); every other
     language keeps the plain conversion it had. */
  const upper = s => (lang === 'tr' ? String(s).toLocaleUpperCase('tr-TR') : String(s).toUpperCase());

  return { lang, langs: LANGS.filter(l => !DRAFT.includes(l) || l === lang), names: NAMES, codes: CODES, locale, upper, add, t, f, set, startDom, walk, register, text };
})();
G.T = G.I18n.t;

G.L = G.I18n.text;
