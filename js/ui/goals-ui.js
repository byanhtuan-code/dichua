/* Goals screen with mission, achievement and profile tabs. Missions show progress and reward claims; achievements group medals and individual legendary artwork; profiles show favorites, title and a public preview. G.ProfileUI.show opens another player's profile. */
(() => {
  const $ = G.UI.$;
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = t => (t >= 3600 ? Math.floor(t / 3600) + ':' + G.U.mmss(t % 3600).padStart(5, '0') : G.U.mmss(t));

  // Screen layout.

  G.GoalsUI = (() => {
    let tab = 'missions', cat = 'coleccion';

    function init() {
      document.querySelectorAll('#goals-tabs .tab').forEach(t => {
        t.onclick = () => { tab = t.dataset.tab; render(); };
      });
    }

    function open(t) {
      if (t) tab = t;
      G.UI.show('scr-goals', true);
      G.Progress.ensure(G.DB.save);
      G.Progress.checkAch();
      render();
    }

    function render() {
      document.querySelectorAll('#goals-tabs .tab').forEach(t => t.classList.toggle('on', t.dataset.tab === tab));
      const box = $('goals-body');
      box.innerHTML = '';
      if (tab === 'missions') missions(box);
      else if (tab === 'ach') achievements(box);
      else profile(box);
    }

    // Missions.

    function untilText(kind) {
      const now = new Date();
      // Daily reset is midnight and weekly reset is Monday using the configured calendar convention.
      const end = new Date(now);
      end.setHours(24, 0, 0, 0);
      if (kind === 'w') { const add = (8 - (now.getDay() || 7)) % 7; end.setDate(end.getDate() + add); }
      const mins = Math.max(1, Math.round((end - now) / 60000));
      return mins >= 1440 ? Math.floor(mins / 1440) + G.L('text.981c3e8d2d') + Math.floor(mins % 1440 / 60) + G.L('text.48e6eb23b3')
                          : Math.floor(mins / 60) + G.L('text.db20fc194d') + (mins % 60) + G.L('ui.f4e8a8b4ab');
    }

    function missions(box) {
      const M = G.DB.save.missions;
      const canMutate = !!globalThis.navigator?.locks?.request;
      const refusal = () => G.UI.toast(G.L(globalThis.navigator?.locks?.request ? 'w4.missions.refused' : 'w4.missions.unavailable'));
      if (!canMutate) box.insertAdjacentHTML('beforeend', `<p id="w4-mission-unavailable" class="sub" role="status">${esc(G.L('w4.missions.unavailable'))}</p>`);
      const section = (title, list, weekly) => {
        box.insertAdjacentHTML('beforeend', G.L('ui.ba454f1d4f', title, untilText(weekly ? 'w' : 'd')));
        list.forEach((m, i) => {
          const d = G.MissionDefs.BY[m.id];
          const done = G.Progress.done(m);
          const el = document.createElement('div');
          el.className = 'mission' + (m.claimed ? ' claimed' : done ? ' ready' : '');
          const pct = Math.min(100, m.prog / m.goal * 100);
          el.innerHTML = `
            <div class="m-txt"><b>${esc(G.Progress.text(m))}</b>
              <div class="bar"><i style="width:${pct}%"></i></div>
              <small>${Math.min(m.prog, m.goal).toLocaleString(G.I18n.locale())} / ${m.goal.toLocaleString(G.I18n.locale())}</small></div>
            <div class="m-rw">${G.Progress.rewardText(G.MissionDefs.reward(m))}</div>`;
          const btn = document.createElement('button');
          if (m.claimed) { btn.className = 'btn small'; btn.disabled = true; btn.textContent = G.L('ui.0201df264b'); }
          else if (done) {
            btn.className = 'btn small gold'; btn.textContent = G.L('ui.3d0ae262dc'); btn.dataset.sfx = 'none';
            btn.onclick = async () => {
              try {
                if (await G.Progress.claim(m, weekly)) { G.Audio.sfx('buy'); G.UI.toast(G.L('ui.479e78a3e5')); }
                else refusal();
              } catch { refusal(); }
              finally { render(); }
            };
          } else if (!weekly && !M.rerolled) {
            btn.className = 'btn small ghost'; btn.textContent = G.L('ui.82d4e43df6');
            btn.title = G.L('ui.90886fc824');
            btn.onclick = async () => {
              try { if (!await G.Progress.reroll(i, m)) refusal(); }
              catch { refusal(); }
              finally { render(); }
            };
          } else { btn.className = 'btn small ghost'; btn.disabled = true; btn.textContent = G.L('ui.f9ade367d0'); }
          if (!canMutate && btn.onclick) {
            btn.disabled = true; btn.title = G.L('w4.missions.unavailable');
            btn.setAttribute('aria-describedby', 'w4-mission-unavailable');
          }
          el.appendChild(btn);
          box.appendChild(el);
        });
      };
      section(G.L('w4.missions.daily', G.MissionDefs.DAILY_COUNT), M.daily, false);
      section(G.L('ui.490124c091'), M.weekly, true);
    }

    // Achievements.

    function achievements(box) {
      const s = G.DB.save;
      const all = G.AchDefs.LIST;
      const got = all.filter(a => s.ach && s.ach[a.id]).length;
      const chips = document.createElement('div');
      chips.className = 'filters';
      for (const [k, label] of G.AchDefs.CATS) {
        const list = all.filter(a => a.cat === k);
        const n = list.filter(a => s.ach && s.ach[a.id]).length;
        const b = document.createElement('button');
        b.className = 'chip' + (k === cat ? ' on' : '');
        b.textContent = `${label} ${n}/${list.length}`;
        b.onclick = () => { cat = k; render(); };
        chips.appendChild(b);
      }
      box.insertAdjacentHTML('beforeend', G.L('ui.bae56ba942', got, all.length, G.Progress.titles().length));
      box.appendChild(chips);

      const list = all.filter(a => a.cat === cat && !a.dex);
      const grid = document.createElement('div');
      grid.className = 'ach-grid';
      for (const a of list) grid.appendChild(achCard(a, s));
      box.appendChild(grid);

      // Render each legendary individually, silhouetted until defeated.
      if (cat === 'legendarios') {
        const legs = all.filter(a => a.dex);
        const beaten = legs.filter(a => s.legends && s.legends[a.dex]).length;
        box.insertAdjacentHTML('beforeend', G.L('ui.667d4c6d51', beaten, legs.length));
        const lg = document.createElement('div');
        lg.className = 'leg-grid';
        for (const a of legs) {
          const ok = !!(s.legends && s.legends[a.dex]);
          const c = document.createElement('div');
          c.className = 'leg-cell' + (ok ? ' ok' : '');
          c.title = a.name + (ok ? G.L('ui.0637ffd1b4') : '');
          c.appendChild(G.UI.spriteCanvas(a.dex, 64, 56, { scale: 1, silhouette: !ok, shadow: ok }));
          c.insertAdjacentHTML('beforeend', `<small>${ok ? esc(G.DEX_BY[a.dex].name) : '???'}</small>`);
          lg.appendChild(c);
        }
        box.appendChild(lg);
      }
    }

    function achCard(a, s) {
      const ok = !!(s.ach && s.ach[a.id]);
      const v = Math.min(a.goal, a.value(s));
      const el = document.createElement('div');
      el.className = 'ach' + (ok ? ' ok' : '');
      el.innerHTML = `${G.Icons.html(ok ? 'medal' + a.tier : 'medalOff', 36)}
        <div class="a-txt"><b>${esc(a.name)}</b><small>${esc(a.desc)}</small>
          ${ok ? '' : `<div class="bar"><i style="width:${v / a.goal * 100}%"></i></div>`}
          <div class="a-rw">${ok ? G.L('ui.9704852460') : v.toLocaleString(G.I18n.locale()) + ' / ' + a.goal.toLocaleString(G.I18n.locale())} · ${G.Progress.rewardText(a.reward)}
          ${a.title ? G.L('ui.31a0cbf75d', esc(a.title)) : ''}</div></div>`;
      return el;
    }

    // Favorite picker accessibility: an explicit Normal / Shiny word next to the sprite, and a keyboard-operable target that
    // names the species and the variant. Enter or Space acts once on keydown (no synthesized click for a div role=button).
    const variantLabel = shiny => G.L(shiny ? 'goals.fav.shiny' : 'goals.fav.normal');
    function actionable(el, label, fn) {
      el.tabIndex = 0;
      el.setAttribute('role', 'button');
      el.setAttribute('aria-label', label);
      el.onclick = fn;
      el.onkeydown = e => {
        if (e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar')) return;
        e.preventDefault();
        fn();
      };
    }

    // Edit profile.

    function profile(box) {
      const s = G.DB.save;
      G.TrainerRank?.mountProgress(box, s);
      s.profile = s.profile || { favs: [], title: '' };
      const P = s.profile;
      const edited = () => { { const u = s.profileUnset === true ? { favs: true, title: true, megas: true } : s.profileUnset; if (u && typeof u === 'object') { delete u.title; s.profileUnset = Object.keys(u).length ? u : undefined; if (!s.profileUnset) delete s.profileUnset; } } save(); };   // T039: an edit is a decision, merge must keep it.
      box.insertAdjacentHTML('beforeend', G.L('ui.acc362c716', !G.PROTO.accounts ? G.L('local.profile') : G.DB.online ? G.L('ui.b1a2ba8f44')
        : G.L('ui.277a886e88')));
      // 1.3.9: signed out, the local profile invites to sign in (the online one has the avatar, frames and statistics).
      if (!(G.Server && G.Server.on) && G.Cloud && G.Cloud.canSignIn) {
        const invite = document.createElement('div');
        invite.className = 'profile-signin';
        invite.innerHTML = `<p class="sub">${esc(G.L('online.signInProfile'))}</p><button class="btn gold" id="profile-signin">${esc(G.L('cloud.signInGoogle'))}</button>`;
        invite.querySelector('button').onclick = () => G.Cloud.signIn();
        box.appendChild(invite);
      }
      const favs = document.createElement('div');
      favs.className = 'fav-slots';
      for (let i = 0; i < 3; i++) {
        const f = P.favs[i];
        const slot = document.createElement('div');
        slot.className = 'fav-slot';
        if (f && G.DEX_BY[f.dex]) {
          slot.appendChild(G.UI.spriteCanvas(f.dex, 120, 100, { scale: 2, lively: true, shiny: !!f.shiny }));
          slot.insertAdjacentHTML('beforeend', `<b>${f.shiny ? G.Icons.html('shiny', 12) + ' ' : ''}${esc(G.DEX_BY[f.dex].name)}</b><small class="fav-variant">${esc(variantLabel(!!f.shiny))}</small>`);
          actionable(slot, G.DEX_BY[f.dex].name + ', ' + variantLabel(!!f.shiny), () => pickFav(i));
        } else {
          slot.innerHTML = G.L('ui.73626f64bc');
          actionable(slot, slot.textContent.trim(), () => pickFav(i));
        }
        favs.appendChild(slot);
      }
      box.appendChild(favs);
      // T039 profile showcase (G.PROFILE_V2, OFF): up to three owned Mega forms next to the favourites.
      if (G.ProfileV2 && G.ProfileV2.enabled()) G.ProfileV2.editor(box, s, { commit: save, back: () => { tab = 'profile'; render(); } });

      const titles = G.Progress.titles();
      box.insertAdjacentHTML('beforeend', G.L('ui.5ea71dbfe1'));
      const sel = document.createElement('select');
      sel.className = 'field';
      sel.style.maxWidth = '320px';
      sel.innerHTML = G.L('ui.b72664cf1a') + titles.map(t => `<option ${t === P.title ? 'selected' : ''}>${esc(t)}</option>`).join('');
      sel.onchange = () => { P.title = sel.value; edited(); };
      box.appendChild(sel);
      if (!titles.length) box.insertAdjacentHTML('beforeend', G.L('ui.5ea5e532fe'));

      const prev = document.createElement('button');
      prev.className = 'btn gold'; prev.style.marginTop = '16px';
      prev.textContent = G.L('ui.ead11a3542');
      if (!G.PROTO.accounts) prev.style.display = 'none';
      prev.onclick = () => G.ProfileUI.showData(G.Social.profileData());
      box.appendChild(prev);
    }

    function pickFav(i) {
      const s = G.DB.save;
      const box = $('goals-body');
      box.innerHTML = G.L('ui.19b4e0c414', i + 1);
      $('fav-back').onclick = () => { tab = 'profile'; render(); };
      const fill = q => {
        const g = $('fav-grid');
        g.innerHTML = '';
        const mons = Object.keys(s.owned).map(Number).filter(d => G.DEX_BY[d] && (!q || G.DEX_BY[d].name.toLowerCase().includes(q)));
        for (const d of mons.slice(0, 120)) {
          for (const shiny of G.DB.ownsShiny(d) ? [false, true] : [false]) {
            const c = document.createElement('div');
            c.className = 'cell';
            c.appendChild(G.UI.spriteCanvas(d, 92, 80, { scale: 2, shiny }));
            c.insertAdjacentHTML('beforeend', `<b>${shiny ? G.Icons.html('shiny', 12) + ' ' : ''}${esc(G.DEX_BY[d].name)}</b><small class="fav-variant">${esc(variantLabel(shiny))}</small>`);
            c.classList.add('fav-cell');
            actionable(c, G.DEX_BY[d].name + ', ' + variantLabel(shiny), () => {
              s.profile.favs = (s.profile.favs || []).slice();
              s.profile.favs[i] = { dex: d, shiny };
              s.profile.favs = s.profile.favs.filter(Boolean).slice(0, 3);
              { const u = s.profileUnset === true ? { favs: true, title: true, megas: true } : s.profileUnset; if (u && typeof u === 'object') { delete u.favs; s.profileUnset = Object.keys(u).length ? u : undefined; if (!s.profileUnset) delete s.profileUnset; } }
              save(); tab = 'profile'; render();
            });
            g.appendChild(c);
          }
        }
      };
      $('fav-q').oninput = () => fill($('fav-q').value.trim().toLowerCase());
      fill('');
    }

    function save() {
      G.DB.commit();
      if (G.Social.me) G.Social.publishProfile(true);
      G.Audio.sfx('confirm');
    }

    return { init, open, render };
  })();

  // Public profile.

  G.ProfileUI = (() => {
    function init() {
      $('prof-close').onclick = close;
      $('scr-profile').onclick = e => { if (e.target.id === 'scr-profile') close(); };
    }
    function close() { $('scr-profile').classList.add('hidden'); }

    /* Open another player's profile by uid. */
    async function show(uid) {
      if (!uid) return;
      if (uid === G.Social.uid) { showData(G.Social.profileData()); return; }
      $('prof-body').innerHTML = G.L('ui.93da8ac47d');
      $('scr-profile').classList.remove('hidden');
      const d = await G.Social.getProfile(uid);
      if (!d) { $('prof-body').innerHTML = G.L('ui.516cf80515'); return; }
      showData(d);
    }

    function showData(d) {
      const b = d.best || {};
      const body = $('prof-body');
      body.innerHTML = G.L('ui.80b2fd57a5', esc(d.name || '???'), d.title ? `<span class="prof-title">${esc(d.title)}</span>` : '', fmt(b.solo || 0), fmt(b.group || 0), b.level || 0, (b.bosses || 0).toLocaleString(G.I18n.locale()), b.legends || 0, (b.kills || 0).toLocaleString(G.I18n.locale()), b.medals || 0);
      const favs = $('prof-favs');
      // Read-only view: the same explicit Normal / Shiny word as the editable slots (existing goals.fav.* keys), the sparkle icon stays,
      // and the slot is a named group for assistive technology. No focus, click or key handler: nothing here selects or saves.
      const word = shiny => G.L(shiny ? 'goals.fav.shiny' : 'goals.fav.normal');
      for (const f of (Array.isArray(d.favs) ? d.favs : []).slice(0, 3)) {
        if (!f || typeof f !== 'object' || !Object.prototype.hasOwnProperty.call(G.DEX_BY, f.dex)) continue;
        const slot = document.createElement('div');
        slot.className = 'fav-slot';
        slot.setAttribute('role', 'group');
        slot.setAttribute('aria-label', G.DEX_BY[f.dex].name + ', ' + word(!!f.shiny));
        slot.appendChild(G.UI.spriteCanvas(f.dex, 120, 100, { scale: 2, lively: true, shiny: !!f.shiny }));
        slot.insertAdjacentHTML('beforeend', `<b>${f.shiny ? G.Icons.html('shiny', 12) + ' ' : ''}${esc(G.DEX_BY[f.dex].name)}</b><small class="fav-variant">${esc(word(!!f.shiny))}</small>`);
        favs.appendChild(slot);
      }
      if (!favs.children.length) favs.innerHTML = G.L('ui.a0eebb14ec');
      const med = $('prof-medals');
      for (const id of d.medals || []) {
        const a = G.AchDefs.BY[id];
        if (!a) continue;
        const m = document.createElement('div');
        m.className = 'pm';
        m.title = a.name;
        if (a.dex) m.appendChild(G.UI.spriteCanvas(a.dex, 48, 40, { scale: 1 }));
        else m.innerHTML = G.Icons.html('medal' + a.tier, 36);
        m.insertAdjacentHTML('beforeend', `<small>${esc(a.name)}</small>`);
        med.appendChild(m);
      }
      if (!med.children.length) med.innerHTML = G.L('ui.a406976826');
      $('scr-profile').classList.remove('hidden');
    }

    return { init, show, showData };
  })();
})();
