// Password sessions use the existing sealed cookie; this module only validates credential epochs/aliases.
const accountId = value => typeof value === 'string' && /^(pwd_[a-f0-9]{32}|google_[a-f0-9]{64}|tg_[1-9]\d{0,19})$/.test(value);

export async function passwordAlias(db, account) {
  const seen = new Set();
  // Bound corrupted or cyclic chains. Self aliases record an invalidation timestamp, not another identity.
  for (let hops = 0; hops < 16; hops++) {
    if (!accountId(account) || seen.has(account)) return null;
    seen.add(account);
    const alias = await db.prepare('SELECT target FROM password_aliases WHERE source = ?').bind(account).first();
    let linked = null;
    if (account.startsWith('google_')) {
      try { linked = await db.prepare('SELECT tg_id FROM account_links WHERE google_id = ?').bind(account).first(); }
      catch (error) { if (!/no such table/i.test(String(error?.message))) throw error; }
    }
    const custom = alias && alias.target !== account ? alias.target : null;
    const legacy = linked?.tg_id || null;
    if (legacy && !/^tg_[1-9]\d{0,19}$/.test(legacy)) return null;
    if (custom && legacy && custom !== legacy) return null;
    const next = custom || legacy;
    if (!next) return account;
    account = next;
  }
  return null;
}

export async function passwordSessionAccount(db, session) {
  const canonical = await passwordAlias(db, session.a);
  if (!canonical) return null;
  const row = await db.prepare('SELECT account_id, auth_epoch FROM password_credentials WHERE account_id = ?').bind(canonical).first();
  return row && session.v === row.auth_epoch ? canonical : null;
}
