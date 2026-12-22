import { socialEnabled } from './social-access.js';
import { accountListMode } from './account-access.js';
/* Chat v1 configuration and shared constants. The feature is off unless CHAT_ENABLED is "true" or "allowlist" and both the
   D1 binding and the ChatHub Durable Object binding exist; with any of them missing the public config answers
   enabled:false and no chat route does any work. The numbers below are the owner's v1 scope (TASK DS-25) or explicit
   refinements marked ASSUMPTION; no gameplay balance value lives here.

   Storage contract: D1 keeps the last CHAT.history messages of a channel for CHAT.retainMs (7 days). The Durable
   Object keeps a small cache of the same messages so an ordinary read costs no D1 row; D1 stays the source of truth. */
export const CHAT = Object.freeze({
  version: 'chat-v1-20261031-1',
  protocol: 1,
  hubName: 'chat-v1',
  // global: player chat. moments: server-written event cards. club and group are closed v1 frameworks: the channel,
  // its rights and its history exist, but nobody may write there until clans and matchmaking exist (no personal chat).
  channels: Object.freeze([
    Object.freeze({ id: 'global', write: true, serverOnly: false, locked: false }),
    Object.freeze({ id: 'moments', write: false, serverOnly: true, locked: false }),
    Object.freeze({ id: 'club', write: false, serverOnly: false, locked: true }),
    Object.freeze({ id: 'group', write: false, serverOnly: false, locked: true })
  ]),
  writable: Object.freeze(['global']),
  maxChars: 200,
  history: 200,
  retainMs: 7 * 24 * 60 * 60 * 1000,
  readLimit: 50,
  readMax: 100,
  // One accepted message per 3 s, and at most 20 attempts per 10 min (a refused attempt counts too: the limit is
  // about load, not about success).
  gapMs: 3000,
  windowMs: 10 * 60 * 1000,
  windowMax: 20,
  minRuns: 3,
  reportReasons: Object.freeze(['spam', 'abuse', 'link', 'other']),
  reportsPerHour: 5,
  // Admission budgets (security review F1, DRAFT values for the owner). Reads and pulses share one per-account budget,
  // GG reactions and posts have separate account budgets; all are charged BEFORE the shared queue. Posts retain
  // their persistent posting limiter too. Account refusals never consume the aggregate allowance, so an
  // over-budget request costs no storage, D1 or queue slot. The open panel polls about 8 times a minute (js/net/chat.js
  // POLL_OPEN_MS), so 60 leaves room for several tabs. queueMax bounds the requests waiting in the one shared object.
  admission: Object.freeze({ windowMs: 60 * 1000, readMax: 60, ggMax: 20, postMax: 20, queueMax: 256, accountsMax: 50000, aggregateMax: 6000 }),
  // Online counter and cadence (spec v2, P1/P5). The client marker cv=2 is sent on every GET of the current client; a
  // GET without it is a cached older tab and is answered before any hub call. Presence lives in hub memory plus a
  // snapshot in the hub's own storage (1.46, owner-approved P1 change): salted 12-hex uid hashes only, never D1, never returned.
  clientMarker: '2',
  presenceTtlMs: 150 * 1000,
  presenceWarmMs: 60 * 1000,
  presenceMax: 20000,
  // The same normalized text from the same account inside this window is refused (cheap spam guard).
  duplicateMs: 30 * 1000,
  reportMaxAgeMs: 7 * 24 * 60 * 60 * 1000,
  // Moments are detected from tables the server already owns; the scan runs on the hub alarm, so a card can appear
  // up to this long after the event.
  momentScanMs: 10 * 60 * 1000,
  momentMinGapMs: 60 * 1000,
  momentPerScan: 20,
  pruneMs: 60 * 60 * 1000,
  // The weekly region table and today's Daily table are the two "number one" sources of v1. Shiny/legendary pulls are
  // computed on the client and are deliberately not published.
  momentRegions: Object.freeze(['kanto', 'johto', 'hoenn', 'sinnoh', 'unova', 'kalos', 'alola', 'galar', 'paldea']),
  regionNames: Object.freeze({ kanto: 'Kanto', johto: 'Johto', hoenn: 'Hoenn', sinnoh: 'Sinnoh', unova: 'Unova', kalos: 'Kalos', alola: 'Alola', galar: 'Galar', paldea: 'Paldea' })
});

export const CHANNEL_IDS = Object.freeze(CHAT.channels.map(c => c.id));

export function channelOf(id) { return CHAT.channels.find(c => c.id === id) || null; }

/* The flag alone. Config uses it to explain a half-configured install as disabled instead of failing every request. */
export function chatFlag(env = {}) { return socialEnabled(env, 'CHAT'); }

/* The online counter and the pulse route: a second default-off flag on top of chat itself. The Pages handler decides
   and passes the answer to the hub with each call, so the hub has no flag of its own to mirror. */
export function chatOnline(env = {}) {
  return chatEnabled(env) && String(env && env.CHAT_ONLINE != null ? env.CHAT_ONLINE : '').trim().toLowerCase() === 'true';
}

export function chatAvatars(env = {}) {
  return chatEnabled(env) && String(env.CHAT_AVATARS ?? '').trim().toLowerCase() === 'true';
}

/* Everything the feature needs at runtime. A missing DO binding is a deployment mistake, not a reason to expose a
   route that would fail halfway. */
export function chatEnabled(env = {}) { return chatFlag(env) && !!env.DB && !!env.CHAT_HUB; }

/* Can this install serve chat at all, regardless of bindings? The alarm of the Durable Object asks this before it
   generates Moments: a chat that is switched off, or an allowlist mode with no valid list, must not write new cards.
   The worker's own env must mirror the Pages flag and list; see workers/chat/wrangler.toml.example. */
export function chatRuntimeEnabled(env = {}) {
  if (!socialEnabled(env, 'CHAT')) return false;
  if (String(env.CHAT_ENABLED ?? '').trim().toLowerCase() !== 'allowlist') return true;
  return accountListMode(env.CHAT_ALLOWLIST, 'closed') === 'list';
}

/* B04 preparation: the Telegram moderation commands are off unless the owner turns this flag on. The actions also
   require a tg_<id> actor, so the bot path stays the only caller even though adminAction is shared with /admin. */
export function chatModBot(env = {}) {
  return String(env && env.CHAT_MOD_BOT != null ? env.CHAT_MOD_BOT : '').trim().toLowerCase() === 'true';
}

/* Reasons a signed-in account cannot post. The client shows a localized sentence for each code and never invents one. */
export function postReason({ uid = null, profile = null, runs = 0 } = {}) {
  if (!uid) return 'signed-out';
  if (!profile || !profile.nick) return 'profile-required';
  if (profile.banned) return 'banned';
  if (profile.muted) return 'muted';
  if (Number(runs) < CHAT.minRuns) return 'runs-required';
  return null;
}

/* GET /api/chat/config. No account data beyond the public nick; uid and e-mail never leave the server. With the flag
   off the answer is only {enabled:false}: no channels, limits or account fields are exposed. */
export function chatConfigValue(env, { signedIn = false, nick = '', runs = 0, canPost = false, reason = null, unread = null, online = false } = {}) {
  const enabled = chatEnabled(env);
  const base = { enabled, version: CHAT.version, protocol: CHAT.protocol };
  if (!enabled) return base;
  return {
    ...base,
    channels: CHAT.channels.map(c => ({ ...c })),
    limits: { maxChars: CHAT.maxChars, gapSeconds: CHAT.gapMs / 1000, windowCount: CHAT.windowMax, windowSeconds: CHAT.windowMs / 1000 },
    history: { messages: CHAT.history, days: CHAT.retainMs / 86400000, readLimit: CHAT.readLimit },
    me: { signedIn: !!signedIn, nick: signedIn ? String(nick).slice(0, 32) : '', canPost: !!canPost, runs: Number(runs) || 0, need: CHAT.minRuns, reason: reason || null },
    // The count is live presence from the hub (CHAT_ONLINE); with the flag off the field stays null. The field is
    // present and empty instead of an invented number.
    online: online ? { pulseSeconds: 60 } : null,
    ...(chatAvatars(env) ? { avatars: true } : {}),
    reports: { reasons: [...CHAT.reportReasons] },
    ...(unread ? { unread } : {})
  };
}
