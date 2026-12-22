/* T039 profile showcase (spec ops/specs/SPEC-PROFILE-SHOWCASE-145-20261117.md; owner «ок» with the recommended answers).
 * Flag G.PROFILE_V2, OFF by default: with it off nothing here is called and both profile screens are unchanged.
 * Online profile (own and other players): identity line (title, clan tag and emblem), a showcase of the 3 favourites and
 * up to 3 Mega forms, a shiny counter, statistics as Records / Battle / Collection, and region progress bars. Every
 * number and every Mega comes from the server response (GET /api/profile/<nick>); the page never decides what another
 * player owns. Mega entries exist only when the server published them (PROFILE_MEGAS_ENABLED), and the server publishes
 * a form only when it proves ownership itself. Goals -> Profile (own, editable): 3 Mega slots saved as
 * save.profile.megas = [{form, shiny}] next to profile.favs; the picker lists forms G.MegaForms reports as owned. */
G.ProfileV2 = (() => {
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const t = (key, ...args) => G.L('profileV2.' + key, ...args);
  const enabled = () => G.PROFILE_V2 === true;
  const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
  const SLOTS = 3;
  const variant = shiny => G.L(shiny ? 'goals.fav.shiny' : 'goals.fav.normal');
  const catalog = () => G.MEGA_COLLECTION_CATALOG || G.PLAYER_MEGAS || [];
  const formOf = key => typeof key === 'string' ? catalog().find(m => !m.previewOnly && (m.key || `${m.dex}/f/${m.form}`) === key && G.DEX_BY?.[m.dex]) || null : null;
  const formName = form => G.L('mega.' + form.kind, G.DEX_BY[form.dex].name);
  const regionName = id => (G.Regions?.BY?.[id] || {}).name || id;
  const hidden = key => G.MegaForms?.isHidden?.(key) === true;

  /* What the online profile shows, from the server response only. megas null: the server did not publish the field. */
  function model(d) {
    const stats = d && d.stats || {}, records = Array.isArray(d?.records) ? d.records : [];
    const best = (mode, field) => records.filter(r => r && r.mode === mode && count(r[field]) !== null)
      .reduce((top, r) => !top || r[field] > top[field] ? r : top, null);
    const solo = best('classic', 'time'), coop = best('coop', 'kills');
    return {
      title: typeof d?.title === 'string' ? d.title : '',
      clan: d?.clan && typeof d.clan.name === 'string' && d.clan.name && typeof d.clan.id === 'string' && d.clan.id ? d.clan : null,
      favs: (Array.isArray(d?.favs) ? d.favs : []).filter(f => f && G.DEX_BY?.[f.dex]).slice(0, SLOTS).map(f => ({ dex: f.dex, shiny: f.shiny === true })),
      megas: Array.isArray(d?.megas) ? d.megas.map(m => ({ form: formOf(m && m.form), shiny: m && m.shiny === true })).filter(m => m.form && !hidden(m.form.key)).slice(0, SLOTS) : null,
      shinies: count(stats.shiny),
      records: [['bestSolo', solo ? G.U.mmss(solo.time) + ' · ' + regionName(solo.region) : null],
        ['bestCoopKills', coop ? coop.kills.toLocaleString(G.I18n.locale()) : null], ['duelRating', count(d?.duelRating)]],
      battle: [['runs', count(stats.runs)], ['knockouts', count(stats.kills)], ['bosses', count(d?.bosses)], ['legends', count(d?.legends)]],
      collection: [['species', count(stats.species)], ['shinies', count(stats.shiny)], ['megaCount', count(d?.megaCount)]],
      regions: (Array.isArray(d?.regions) ? d.regions : []).filter(r => r && typeof r.id === 'string' && count(r.owned) !== null && count(r.total))
    };
  }

  const card = (attrs, name, word, shiny) => `<div class="fav-slot pv2-card" role="group" tabindex="0" aria-label="${esc(name + ', ' + word)}" ${attrs}><b>${shiny ? G.Icons.html('shiny', 12) + ' ' : ''}${esc(name)}</b><small class="fav-variant">${esc(word)}</small></div>`;
  const chooseSlot = kind => `<button type="button" class="fav-slot pv2-empty" data-pv2-edit="${kind}">${esc(t('choose'))}</button>`;
  const value = v => v === null || v === undefined ? '—' : typeof v === 'number' ? v.toLocaleString(G.I18n.locale()) : String(v);
  const block = (key, rows) => `<section class="pv2-block" data-pv2-block="${key}"><h4>${esc(t(key))}</h4><dl>${rows.map(([k, v]) => `<div><dt>${esc(t(k))}</dt><dd>${esc(value(v))}</dd></div>`).join('')}</dl></section>`;

  /* The showcase and statistics blocks of the online profile. own: the viewer's own profile (Edit, empty slots). */
  function html(d, { own = false } = {}) {
    const m = model(d), parts = [];
    const id = [];
    if (m.title) id.push(`<span class="prof-title">${esc(m.title)}</span>`);
    if (m.clan) id.push(`<button type="button" class="pv2-clan" data-pv2-clan="${esc(m.clan.id)}" data-pv2-clan-name="${esc(m.clan.name)}" data-pv2-clan-tag="${esc(m.clan.tag || '')}" aria-label="${esc(t('clan', m.clan.name))}"><span data-pv2-emblem="${esc(m.clan.icon)}"></span>${m.clan.tag ? `<b translate="no">[${esc(m.clan.tag)}]</b> ` : ''}<span translate="no">${esc(m.clan.name)}</span></button>`);
    if (own) id.push(`<button type="button" class="btn small" data-pv2-edit="profile">${esc(t('edit'))}</button>`);
    if (id.length) parts.push(`<div class="pv2-id">${id.join('')}</div>`);
    const cards = [];
    for (let i = 0; i < SLOTS; i++) {
      const f = m.favs[i];
      if (f) cards.push(card(`data-pv2-dex="${f.dex}" data-pv2-shiny="${f.shiny ? 1 : 0}"`, G.DEX_BY[f.dex].name, variant(f.shiny), f.shiny));
      else if (own) cards.push(chooseSlot('fav'));
    }
    if (m.megas) for (let i = 0; i < SLOTS; i++) {
      const x = m.megas[i];
      if (x) cards.push(card(`data-pv2-form="${esc(x.form.key)}" data-pv2-shiny="${x.shiny ? 1 : 0}"`, formName(x.form), variant(x.shiny), x.shiny));
      else if (own) cards.push(chooseSlot('mega'));
    }
    parts.push(`<h3>${esc(t('showcase'))}</h3>` + (cards.length ? `<div class="fav-slots view pv2-showcase">${cards.join('')}</div>` : `<p class="sub">${esc(t('emptyOther'))}</p>`));
    if (m.shinies !== null) parts.push(`<p class="pv2-shinies">${G.Icons.html('shiny', 16)} ${esc(t('shinyCount', m.shinies.toLocaleString(G.I18n.locale())))}</p>`);
    parts.push(`<p class="sub">${esc(G.L('online.statsServer'))}</p><div class="pv2-stats" data-stats-source="server">${block('records', m.records)}${block('battle', m.battle)}${block('collection', m.collection)}</div>`);
    if (m.regions.length) parts.push(`<h3>${esc(t('regions'))}</h3><div class="pv2-regions">${m.regions.map(r => {
      const pct = Math.min(100, Math.round(r.owned / r.total * 100));
      return `<div class="pv2-region" data-pv2-region="${esc(r.id)}"><span>${esc(regionName(r.id))}</span><div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="${r.total}" aria-valuenow="${r.owned}" aria-label="${esc(regionName(r.id))}"><i style="width:${pct}%"></i></div><b>${esc(t('regionCount', r.owned, r.total))}</b></div>`;
    }).join('')}</div>`);
    return `<section class="pv2" data-profile-v2>${parts.join('')}</section>`;
  }

  /* Sprites, emblem and buttons after the html above is in the page. */
  function mount(root, { onEdit = null, onClan = null } = {}) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll('[data-pv2-dex]').forEach(node => node.prepend(G.UI.spriteCanvas(+node.dataset.pv2Dex, 120, 100, { scale: 2, lively: true, shiny: node.dataset.pv2Shiny === '1' })));
    root.querySelectorAll('[data-pv2-form]').forEach(node => node.prepend(G.UI.spriteCanvas(node.dataset.pv2Form, 120, 100, { scale: 2, lively: true, shiny: node.dataset.pv2Shiny === '1' })));
    root.querySelectorAll('[data-pv2-emblem]').forEach(node => { const img = G.ClansUI?.emblem?.(node.dataset.pv2Emblem); if (img) { img.width = img.height = 24; img.alt = ''; node.appendChild(img); } });
    root.querySelectorAll('[data-pv2-edit]').forEach(b => { b.onclick = () => onEdit && onEdit(b.dataset.pv2Edit); });
    const clan = root.querySelector('[data-pv2-clan]');
    // The displayed clan (the profile owner's), never the viewer's: id, name and tag go to the caller.
    if (clan) clan.onclick = () => onClan && onClan({ id: clan.dataset.pv2Clan || '', name: clan.dataset.pv2ClanName || '', tag: clan.dataset.pv2ClanTag || '' });
  }

  // ---------- Goals -> Profile: the owner's Mega slots ----------
  /* Forms the shared projection reports as owned (display only; the server decides what is published). */
  function ownedForms(save) {
    let rows = [], region = new Map();
    try { rows = G.MegaForms?.list?.() || []; } catch { rows = []; }
    // A spent A2 region stone stays proof of ownership even with region pools OFF (server/profile-showcase.js accepts it).
    try { region = G.MegaRegion?.ownedForms?.(save) || new Map(); } catch { region = new Map(); }
    return rows.map(r => {
      const won = r && region.get(r.formKey);
      return won && (r.owned !== true || (won.shiny === true && r.shiny !== true)) ? { ...r, owned: true, shiny: r.shiny === true || won.shiny === true } : r;
    }).filter(r => r && r.owned === true && !r.previewOnly && !hidden(r.formKey) && formOf(r.formKey));
  }
  const choice = save => (Array.isArray(save?.profile?.megas) ? save.profile.megas : []).filter(m => m && formOf(m.form)).slice(0, SLOTS);

  /* Adds the Mega slots to the Goals profile editor. commit(): the editor's own save-and-publish. */
  function editor(box, save, { commit, back }) {
    if (!enabled() || !box || !save) return null;
    const host = document.createElement('div');
    host.className = 'pv2-editor';
    host.setAttribute('data-profile-v2-editor', '');
    if (!(G.Server && G.Server.on)) host.insertAdjacentHTML('beforeend', `<p class="sub pv2-unpublished">${esc(t('notPublished'))}</p>`);
    host.insertAdjacentHTML('beforeend', `<h3>${esc(t('megas'))}</h3>`);
    const slots = document.createElement('div');
    slots.className = 'fav-slots';
    const chosen = choice(save);
    for (let i = 0; i < SLOTS; i++) {
      const m = chosen[i], slot = document.createElement('div'), form = m && formOf(m.form);
      slot.className = 'fav-slot';
      slot.dataset.pv2MegaSlot = String(i);
      if (form) {
        slot.appendChild(G.UI.spriteCanvas(form.key, 120, 100, { scale: 2, lively: true, shiny: m.shiny === true }));
        slot.insertAdjacentHTML('beforeend', `<b>${m.shiny === true ? G.Icons.html('shiny', 12) + ' ' : ''}${esc(formName(form))}</b><small class="fav-variant">${esc(variant(m.shiny === true))}</small>`);
      } else slot.textContent = t('choose');
      actionable(slot, form ? formName(form) + ', ' + variant(m.shiny === true) : t('choose'), () => picker(box, save, i, { commit, back }));
      slots.appendChild(slot);
    }
    host.appendChild(slots);
    host.insertAdjacentHTML('beforeend', `<p class="sub">${esc(t('megaVerify'))}</p>`);
    box.appendChild(host);
    return host;
  }
  function actionable(el, label, fn) {
    el.tabIndex = 0; el.setAttribute('role', 'button'); el.setAttribute('aria-label', label); el.onclick = fn;
    el.onkeydown = e => {
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar')) return;
      e.preventDefault(); fn();
    };
  }
  function setSlot(save, i, entry) {
    save.profile = save.profile || { favs: [], title: '' };
    // T039: an edit of the Mega slots decides only the slots; favorites and title stay unset (merge fills them).
    { const s = save; { const u = s.profileUnset === true ? { favs: true, title: true, megas: true } : s.profileUnset; if (u && typeof u === 'object') { delete u.megas; s.profileUnset = Object.keys(u).length ? u : undefined; if (!s.profileUnset) delete s.profileUnset; } } }
    const list = choice(save).map(m => ({ form: m.form, shiny: m.shiny === true }));
    // Swap with the slot that already holds this form; other slots stay where they are.
    if (entry) { const at = list.findIndex(m => m.form === entry.form); const j = Math.min(i, list.length); if (at >= 0 && at !== j) list[at] = list[j]; list[j] = entry; }
    else list.splice(i, 1);
    save.profile.megas = list.filter(Boolean).slice(0, SLOTS);
  }
  function picker(box, save, i, { commit, back }) {
    box.innerHTML = `<div class="row between"><h3>${esc(t('pickTitle', i + 1))}</h3><button type="button" class="btn small ghost" data-pv2-back>${esc(t('back'))}</button></div><div class="grid pv2-mega-grid" data-pv2-grid></div>`;
    box.querySelector('[data-pv2-back]').onclick = back;
    const grid = box.querySelector('[data-pv2-grid]'), owned = ownedForms(save);
    if (choice(save)[i]) {
      const remove = document.createElement('button');
      remove.type = 'button'; remove.className = 'btn small ghost'; remove.textContent = t('remove');
      remove.onclick = () => { setSlot(save, i, null); commit(); back(); };
      grid.before(remove);
    }
    if (!owned.length) { grid.insertAdjacentHTML('beforeend', `<p class="sub">${esc(t('megaNone'))}</p>`); return; }
    for (const row of owned) {
      const form = formOf(row.formKey);
      for (const shiny of row.shiny === true ? [false, true] : [false]) {
        const c = document.createElement('div');
        c.className = 'cell fav-cell';
        c.appendChild(G.UI.spriteCanvas(form.key, 92, 80, { scale: 2, shiny }));
        c.insertAdjacentHTML('beforeend', `<b>${shiny ? G.Icons.html('shiny', 12) + ' ' : ''}${esc(formName(form))}</b><small class="fav-variant">${esc(variant(shiny))}</small>`);
        actionable(c, formName(form) + ', ' + variant(shiny), () => { setSlot(save, i, { form: form.key, shiny }); commit(); back(); });
        grid.appendChild(c);
      }
    }
  }

  return Object.freeze({ enabled, model, html, mount, editor, ownedForms });
})();
