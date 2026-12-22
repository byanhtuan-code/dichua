/* First-login gift campaigns (owner task P1 #6). Data only: the patch window lives here as ISO timestamps, never in
   code, and a claim is open only inside [startsAt, endsAt) of the server clock. Several campaigns may be active at
   once; each is claimed once per account and the next one stays available after that. GIFT_ENABLED is off by default,
   so a deployment that copies these files shows no plaque and refuses every claim until the owner turns it on.
   The item is a stored Universal Mega Stone token: it follows the Limited mechanics (choose any of the seven forms) and
   needs no C8 release. */
import { envStr } from './env.js';

/* Only items the client knows how to store. A campaign with an unknown item is ignored, never guessed. */
export const GIFT_ITEMS = Object.freeze(['universal-mega-stone']);

export const GIFT_CAMPAIGNS = Object.freeze([
  Object.freeze({
    // The owner sets the real window at release: 14 days from the patch date.
    id: 'mega-mode-2026-11-07',
    startsAt: '2026-11-07T00:00:00.000Z',
    endsAt: '2026-11-21T00:00:00.000Z',
    item: 'universal-mega-stone',
    count: 1,
    titleKey: 'campaignGift.campaign.megaMode.title',
    textKey: 'campaignGift.campaign.megaMode.text',
    itemKey: 'campaignGift.item.universalMegaStone'
  }),
  Object.freeze({
    // T104 (owner 25.11, 1.49): one Universal Mega Stone for every signed-in player, the same path as the Mega mode gift.
    // Owner 25.11 (ledger seq 1180): a 30-day window. INT sets the real window at the 1.49 prod release:
    // startsAt = the prod date (00:00 UTC), endsAt = 30 days later. The id is the stored token id (gift:mega-149) and
    // never changes once shipped.
    id: 'mega-149',
    startsAt: '2026-11-26T00:00:00.000Z',
    endsAt: '2026-12-26T00:00:00.000Z',
    item: 'universal-mega-stone',
    count: 1,
    titleKey: 'campaignGift.campaign.release149.title',
    textKey: 'campaignGift.campaign.release149.text',
    itemKey: 'campaignGift.item.universalMegaStone'
  })
]);

export function giftEnabled(env = {}) {
  return envStr(env, 'GIFT_ENABLED').toLowerCase() === 'true';
}

/* A clean public view of one campaign, or null when the entry is unusable. Nothing here is account data. */
export function campaignView(campaign) {
  if (!campaign || typeof campaign !== 'object') return null;
  const id = typeof campaign.id === 'string' ? campaign.id.trim() : '';
  if (!/^[a-z0-9][a-z0-9-]{1,63}$/.test(id)) return null;
  if (!GIFT_ITEMS.includes(campaign.item)) return null;
  const count = campaign.count;
  if (!Number.isSafeInteger(count) || count < 1 || count > 99) return null;
  if (typeof campaign.titleKey !== 'string' || !campaign.titleKey || typeof campaign.textKey !== 'string' || !campaign.textKey) return null;
  if (typeof campaign.itemKey !== 'string' || !campaign.itemKey) return null;
  if (!Number.isFinite(Date.parse(campaign.startsAt)) || !Number.isFinite(Date.parse(campaign.endsAt))) return null;
  if (Date.parse(campaign.endsAt) <= Date.parse(campaign.startsAt)) return null;
  return Object.freeze({
    id, item: campaign.item, count,
    titleKey: campaign.titleKey, textKey: campaign.textKey, itemKey: campaign.itemKey
  });
}

export function campaignById(id, campaigns = GIFT_CAMPAIGNS) {
  return (Array.isArray(campaigns) ? campaigns : []).find(campaign => campaignView(campaign) && campaign.id === id) || null;
}

export function campaignOpen(campaign, now = Date.now()) {
  if (!campaignView(campaign)) return false;
  return now >= Date.parse(campaign.startsAt) && now < Date.parse(campaign.endsAt);
}
