// Read-only projection of the authenticated canonical save. Never grants or mutates rights.
const FORMS = Object.freeze({'571/f/0001':571,'646/f/0001':646,'646/f/0002':646});
const plain = value => !!value && typeof value === 'object' && !Array.isArray(value);
export async function readCanonicalAppearance(db, account) {
  if (typeof account !== 'string' || !account) return null;
  const row = await db.prepare('SELECT save, rev FROM saves WHERE account_id = ?').bind(account).first();
  if (!row || !Number.isSafeInteger(row.rev) || row.rev < 1) return null;
  let save; try { save = JSON.parse(row.save); } catch { return null; }
  if (!plain(save) || !Number.isSafeInteger(save.created) || save.created <= 0) return null;
  const forms = {}, bases = {}, styles = {};
  for (const [key,dex] of Object.entries(FORMS)) {
    const ent = save.scForms?.[key];
    if (plain(ent) && Number.isSafeInteger(ent.at) && ent.at >= 0 && typeof ent.shiny === 'boolean') forms[key] = {at:ent.at,shiny:ent.shiny};
    bases[dex] = plain(save.owned) && Object.hasOwn(save.owned,String(dex));
  }
  for (const dex of ['571','646']) {
    const style = save.scStyle?.[dex];
    if (plain(style) && FORMS[style.form] === Number(dex) && bases[dex] && forms[style.form] && typeof style.shiny === 'boolean' && (!style.shiny || forms[style.form].shiny)) styles[dex] = {form:style.form,shiny:style.shiny};
  }
  // Same owner key as native pt-game handleMe; account identity is never caller-selected.
  const owner = [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('pt-history:v1:'+account)))].map(x=>x.toString(16).padStart(2,'0')).join('').slice(0,32);
  return {schema:'sc-canonical-appearance/1',owner,created:save.created,rev:row.rev,forms,bases,styles};
}
