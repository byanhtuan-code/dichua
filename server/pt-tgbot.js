// Game bot webhook (1.15b): POST /api/tg/bot in Pages Functions for the game bot (TG_BOT_TOKEN, the same bot as the
// Mini App sign-in in server/pt-telegram.js). It answers /start (with or without a payload), /play, /about and the
// "About the game" button with the game banner, a short description and a "Play" button that opens the Mini App.
//
// Variables (Cloudflare secrets, never in the repository): TG_BOT_TOKEN and TG_BOT_WEBHOOK_SECRET. Telegram sends the
// secret in X-Telegram-Bot-Api-Secret-Token (setWebhook secret_token); a request without the exact value gets 401.
// Telegram always gets 200 at once for a checked request: the reply is sent in waitUntil, so a slow or failing Bot API
// never makes Telegram resend the update. Nothing about chats or users is stored.
//
// Texts come from the game catalogs (tgbot.* keys, server/tgbot-text.js) in the user's Telegram language, else English.
import { sameText, TG_API } from './admin-bot.js';
import { tokenOk } from './pt-telegram.js';
import { envStr } from './env.js';
import TEXT from './tgbot-text.js';

export const BOT_USERNAME = 'poketidegame';
export const PLAY_URL = 'https://poketide.com/';
// The bot banner; for now the game's og image. A dedicated banner from the artist replaces this path.
export const BANNER_URL = 'https://poketide.com/assets/icons/og-1200x630.png';
export const ABOUT_DATA = 'about';
export const LANGS = ['en', 'es', 'pt-BR', 'ru', 'fr', 'de', 'zh', 'zh-Hant', 'ja', 'tr'];
// Telegram allows A-Z a-z 0-9 _ - in a secret token, 1 to 256 characters; a short one is refused as a setup mistake.
export const secretOk = s => typeof s === 'string' && /^[A-Za-z0-9_-]{16,256}$/.test(s);
// The characters Telegram allows in a startapp parameter.
const PAYLOAD = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_BODY = 64 * 1024;

const plain = (status, text) => new Response(text, { status, headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });

/* Telegram's language_code (IETF tag such as "ru", "pt-br", "zh-hans") to one of the game languages, else English. */
export function langOf(code) {
  const c = String(code || '').toLowerCase();
  if (/^pt(-|$)/.test(c)) return 'pt-BR';
  // 31.10: Taiwan, Hong Kong, Macau and an explicit Hant tag read the Traditional catalog, like the game itself.
  if (/^zh-(hant|tw|hk|mo)(-|$)/.test(c)) return 'zh-Hant';
  const base = c.split('-')[0];
  return LANGS.includes(base) ? base : 'en';
}
export function text(lang, key, texts = TEXT) {
  const v = (texts[lang] && texts[lang][key]) ?? (texts.en && texts.en[key]);
  if (v === undefined) throw Error('Missing bot text: ' + key);
  return v;
}

/* "/start@poketidegame link_42" -> { cmd: 'start', arg: 'link_42' }; null for ordinary text or another bot's command. */
export function parseCommand(s) {
  const m = /^\/([A-Za-z0-9_]{1,32})(?:@([A-Za-z0-9_]{1,64}))?(?:\s+([\s\S]*))?$/.exec(String(s || '').trim());
  if (!m || (m[2] && m[2].toLowerCase() !== BOT_USERNAME)) return null;
  return { cmd: m[1].toLowerCase(), arg: (m[3] || '').trim() };
}

/* The "Play" button: the Mini App itself, or its t.me link with startapp so a /start payload reaches the Mini App. */
export function playButton(lang, payload = '', texts = TEXT) {
  const label = text(lang, 'tgbot.play', texts);
  return PAYLOAD.test(payload)
    ? { text: label, url: `https://t.me/${BOT_USERNAME}?startapp=${payload}` }
    : { text: label, web_app: { url: PLAY_URL } };
}

/* The Bot API calls for one update, as [method, body] pairs; [] for anything the bot does not answer.
   texts is for tests (a stand-in for the translated catalogs). */
export function replies(update, texts = TEXT) {
  const msg = update && update.message, cb = update && update.callback_query;
  const from = (msg && msg.from) || (cb && cb.from);
  const chat = (msg && msg.chat) || (cb && cb.message && cb.message.chat);
  if (!from || from.is_bot || !chat || chat.type !== 'private') return [];
  const lang = langOf(from.language_code), chat_id = chat.id, t = key => text(lang, key, texts), play = payload => playButton(lang, payload, texts);
  const photo = (captionKey, rows) => ['sendPhoto', { chat_id, photo: BANNER_URL, caption: t(captionKey), reply_markup: { inline_keyboard: rows } }];
  const about = () => photo('tgbot.about', [[play()]]);
  if (cb) {
    const out = [['answerCallbackQuery', { callback_query_id: cb.id }]];
    if (cb.data === ABOUT_DATA) out.push(about());
    return out;
  }
  if (!msg || typeof msg.text !== 'string') return [];
  const c = parseCommand(msg.text);
  if (!c && msg.text.trim().startsWith('/')) return [];         // A command for another bot.
  if (c && c.cmd === 'start') return [photo('tgbot.start', [[play(c.arg)], [{ text: t('tgbot.aboutButton'), callback_data: ABOUT_DATA }]])];
  if (c && c.cmd === 'about') return [about()];
  // /play, any other command and plain text get the "Play" button.
  return [['sendMessage', { chat_id, text: t('tgbot.playText'), reply_markup: { inline_keyboard: [[play()]] } }]];
}

/* Entry point. waitUntil comes from the Pages context; without it (tests) the replies are awaited before the answer.
   Options are for tests: a fake Telegram (fetchImpl, apiBase), stand-in texts and a log sink. */
export async function handleGameBot(request, env, { waitUntil = null, fetchImpl = globalThis.fetch, apiBase = TG_API, texts = TEXT, log = console.error } = {}) {
  const token = envStr(env, 'TG_BOT_TOKEN'), secret = envStr(env, 'TG_BOT_WEBHOOK_SECRET');
  if (!tokenOk(token) || !secretOk(secret)) return plain(404, 'Not found');
  if (request.method !== 'POST') return plain(405, 'Method not allowed');
  if (!sameText(request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '', secret)) return plain(401, 'Unauthorized');
  const raw = await request.text();
  let update = null;
  if (raw.length <= MAX_BODY) try { update = JSON.parse(raw); } catch { update = null; }
  const calls = update ? replies(update, texts) : [];
  if (calls.length) {
    // Workers' fetch throws "Illegal invocation" when called as a method of another object; keep a plain wrapper.
    const doFetch = (...args) => fetchImpl(...args);
    const work = (async () => {
      for (const [method, body] of calls) {
        try {
          const r = await doFetch(`${apiBase}/bot${token}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
          const j = r && r.json ? await r.json().catch(() => null) : null;
          if (!j || !j.ok) log(`tg bot ${method} failed: ${(j && j.description) || (r && r.status)}`);
        } catch (e) { log(`tg bot ${method} failed: ${e && e.message || e}`); }
      }
    })();
    if (typeof waitUntil === 'function') waitUntil(work); else await work;
  }
  return plain(200, 'ok');      // Always 200 for a checked request, so Telegram does not resend the update.
}
