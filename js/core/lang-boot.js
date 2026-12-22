/* Picks the interface language before the game bundle runs and loads only that language file; English is part of the bundle and is the fallback for every key.
   Order: ?lang= in the address, the saved choice (localStorage ps.lang), the Telegram user language inside the Telegram Mini App,
   the /es/ /pt/ /ru/ /fr/ /de/ path prefix, the browser language, then English.
   A saved manual choice always wins over automatic detection; any ja-* or tr-* variant maps to ja or tr.
   Traditional Chinese is the one exception: zh-TW, zh-HK, zh-MO and zh-Hant(-*) map to zh-Hant, while zh-CN, zh-SG,
   zh-Hans and a bare zh keep Simplified Chinese. A save made before the split holds zh and is never migrated.
   Turkish has no path prefix (like zh and ja): it comes from ?lang=tr, the saved choice, Telegram or the browser.
   A language listed in DRAFT is still being translated: only ?lang= reaches it; the saved choice, Telegram, the
   browser and the language menus skip it.
   It also decides whether the page runs as a Telegram Mini App (?tg=1, Telegram launch parameters or a Telegram referrer)
   and only then loads Telegram's script, ahead of the bundle; the ordinary site never requests it. See js/core/tg.js.
   This file is not bundled: it must run before the deferred bundle so the chosen catalog is registered first. */
(function () {
  var TG_SDK = 'https://telegram.org/js/telegram-web-app.js';
  /* 27.10 (owner): a page in a frame runs only for this site and the Telegram web clients, the same list as the
     frame-ancestors header in _headers. That header stops other sites' frames in every current browser; this check covers
     a copy of the page that arrived without it (a proxy, an old cached copy, an old browser). Every ancestor counts, so a
     Telegram frame inside someone else's page is refused too; with no ancestor list and no referrer the header decides.
     Decided here, before anything else loads: no Telegram script and no Telegram mark, js/main.js starts nothing (no
     save, cloud, run or service worker) and shows the way to the official site, js/ui/coop-entry.js asks the server nothing. */
  var FRAME_PARENTS = ['https://web.telegram.org', 'https://webk.telegram.org', 'https://weba.telegram.org'];
  window.PT_FOREIGN_FRAME = (function () {
    var framed;
    try { framed = window.self !== window.top; } catch (e) { framed = true; }
    if (!framed) return false;
    var ok = function (origin) { return origin === location.origin || FRAME_PARENTS.indexOf(origin) >= 0; };
    var ancestors = location.ancestorOrigins ? Array.prototype.slice.call(location.ancestorOrigins) : [];
    if (ancestors.length) { for (var i = 0; i < ancestors.length; i++) if (!ok(ancestors[i])) return true; return false; }
    var parent = '';
    try { parent = document.referrer ? new URL(document.referrer).origin : ''; } catch (e) { parent = ''; }
    return !!parent && !ok(parent);
  })();
  var tg = false;
  if (!window.PT_FOREIGN_FRAME) try {
    var ref = document.referrer ? new URL(document.referrer).hostname : '';
    tg = /(^|[?&])tg=1(&|$)/.test(location.search) || /[#&]tgWebApp(Data|Version|Platform)=/.test(location.hash) ||
      /(^|\.)(t\.me|telegram\.org|telegram\.me)$/.test(ref);
    // A reload inside Telegram (language change, update) may lose the address parameters; the tab remembers.
    if (tg) sessionStorage.setItem('pt.tg', '1'); else tg = sessionStorage.getItem('pt.tg') === '1';
  } catch (e) { /* Ignored. */ }
  window.PT_TG = tg;
  /* The Telegram user language: the stand-in or the loaded Telegram object first, then the launch data in the address. */
  function tgLang() {
    try {
      var u = window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initDataUnsafe && window.Telegram.WebApp.initDataUnsafe.user;
      if (u && u.language_code) return u.language_code;
      var data = new URLSearchParams(location.hash.slice(1)).get('tgWebAppData');
      var user = data && new URLSearchParams(data).get('user');
      return user ? JSON.parse(user).language_code : null;
    } catch (e) { return null; }
  }
  var LANGS = ['en', 'es', 'pt-BR', 'ru', 'fr', 'de', 'zh', 'zh-Hant', 'ja', 'tr', 'it', 'vi'];
  // Release flag: remove a code here once its catalog is fully translated (tests/i18n.test.mjs green).
  var DRAFT = [];
  // Catalog owner of a CJK subset; other languages never request CJK bytes.
  var FONTS = { zh: 'cjk-zh', 'zh-Hant': 'cjk-zh-Hant', ja: 'cjk-ja' };
  var PATHS = { en: 'en', es: 'es', pt: 'pt-BR', ru: 'ru', fr: 'fr', de: 'de' };
  function norm(v) {
    if (!v) return null;
    var s = String(v).trim().replace('_', '-').toLowerCase();
    if (s === 'pt' || s.indexOf('pt-') === 0) return 'pt-BR';
    // Taiwan, Hong Kong, Macau and an explicit Hant tag take Traditional Chinese; every other zh-* keeps Simplified.
    if (s === 'zh-hant' || /^zh-hant-/.test(s) || /^zh-(tw|hk|mo)(-|$)/.test(s)) return 'zh-Hant';
    var base = s.split('-')[0];
    return base !== 'pt' && LANGS.indexOf(base) >= 0 ? base : null;
  }
  /* Automatic sources never pick a language that is still a draft. */
  function ready(v) { var l = norm(v); return l && DRAFT.indexOf(l) < 0 ? l : null; }
  var lang = null;
  try { lang = norm(new URLSearchParams(location.search).get('lang')); } catch (e) { /* Ignored. */ }
  if (!lang) { try { lang = ready(localStorage.getItem('ps.lang')); } catch (e) { /* Ignored. */ } }
  if (!lang && tg) lang = ready(tgLang());
  if (!lang) { var m = /^\/(en|es|pt|ru|fr|de)(\/|$)/.exec(location.pathname); if (m) lang = PATHS[m[1]]; }
  // Mac dinh Tieng Viet cho nguoi choi moi
  lang = lang || 'vi';
  window.PT_LANG = lang;
  window.PT_LANGS = LANGS;
  window.PT_DRAFT_LANGS = DRAFT;
  window.PT_LOCALES = window.PT_LOCALES || {};
  document.documentElement.lang = lang;
  // Same family as DOM and canvas text, but no CJK bytes are requested for other languages.
  if (FONTS[lang]) document.write('<link rel="stylesheet" href="assets/fonts/' + FONTS[lang] + '.css">');
  // Deferred like the bundle and written before it, so Telegram's object exists when the game starts.
  if (tg && !(window.Telegram && window.Telegram.WebApp)) document.write('<script defer src="' + TG_SDK + '"><\/script>');
  // A parser-inserted deferred script keeps its place in document order, ahead of the bundle.
  if (lang !== 'en') document.write('<script defer src="js/data/lang-' + lang + '.js"><\/script>');
})();
