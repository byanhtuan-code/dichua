// Preservation fence for existing Discord-link delivery receipts. No reward is granted here.
const receipts = s => Array.isArray(s && s.campaignGifts) ? [...new Set(s.campaignGifts.filter(id => Number.isSafeInteger(id) && id > 0))] : [];
const got = e => e && typeof e === 'object' ? Number.isSafeInteger(e.got) && e.got >= 0 ? e.got : 1 : 0;
export async function campaignSaveConflict(db, account, next, previous) {
  const old = receipts(previous), ids = receipts(next);
  // Never attach a receipt to an old payload which may have lost the actual reward. The caller must reconcile.
  if (old.some(id => !ids.includes(id))) return true;
  for (const id of ids) {
    const row = await db.prepare("SELECT reward FROM gifts WHERE id = ? AND account_id = ? AND from_admin = 'campaign:discord-link' AND claimed_at IS NOT NULL").bind(id, account).first();
    if (!row) return true;
    const r = JSON.parse(row.reward), mon = r && r.mon;
    if (!mon || !Number.isSafeInteger(mon.dex)) return true;
    const coll = mon.shiny ? 'shiny' : 'owned';
    // Kept copies have monotone got. Recycled copies need not grow got, but an existing receipt must retain its history.
    if (!next[coll] || !next[coll][mon.dex]) return true;
    if (old.includes(id) && got(next[coll][mon.dex]) < got(previous[coll] && previous[coll][mon.dex])) return true;
    if (mon.shiny && (!next.owned || !next.owned[mon.dex] ||
      (old.includes(id) && got(next.owned[mon.dex]) < got(previous.owned && previous.owned[mon.dex])))) return true;
    if (!old.includes(id) && previous && (r.dust || r.t1 || r.t10 || r.egg || r.mons)) return true;
  }
  return false;
}
