/* Sign-in, account creation or guest entry. */
G.LoginUI = (() => {
  const $ = G.UI.$;
  let mode = 'login';
  let resumeControls = null;
  function resumePending() {
    const token = {}, controls = ['btn-auth','btn-guest','btn-google','btn-gsi'].map(id => $(id)).filter(Boolean);
    const previous = resumeControls?.previous || controls.map(el => el.disabled);
    resumeControls = { token, previous };
    controls.forEach(el => { el.disabled = true; });
    return terminal => { if (resumeControls?.token !== token || terminal) return; controls.forEach((el,i) => { el.disabled = previous[i]; }); resumeControls = null; };
  }
  const blocked = () => !!resumeControls || G.Coop?.restoreTerminal || G.Coop?.restoreCommitting;

  /* Small language button on the start screen: shows the current code and opens the list of languages, each in its own language. */
  function langPicker() {
    const btn = $('btn-lang'), menu = $('lang-menu'), I = G.I18n;
    if (!btn || !menu) return;
    btn.textContent = I.codes[I.lang];
    btn.title = btn.ariaLabel = G.L('settings.langButton', I.names[I.lang]);
    menu.innerHTML = I.langs.map(l => `<button type="button" role="menuitem" class="${l === I.lang ? 'on' : ''}" data-lang="${l}" lang="${l}">${I.names[l]}</button>`).join('');
    const show = on => { menu.classList.toggle('hidden', !on); btn.setAttribute('aria-expanded', on ? 'true' : 'false'); };
    btn.onclick = e => { e.stopPropagation(); show(menu.classList.contains('hidden')); };
    menu.querySelectorAll('[data-lang]').forEach(b => { b.onclick = () => { show(false); if (b.dataset.lang !== I.lang) I.set(b.dataset.lang); }; });
    document.addEventListener('click', e => { if (!menu.contains(e.target) && e.target !== btn) show(false); });
  }

  function init() {
    if (!G.PROTO.accounts) {
      document.querySelectorAll('#scr-login .tabs, #login-form, #btn-google, #signup-closed, #scr-recover, #btn-logout').forEach(el => el.style.setProperty('display', 'none', 'important'));
    }
    document.querySelectorAll('#scr-login .tab').forEach(t => {
      t.onclick = () => setMode(t.dataset.tab);
    });
    $('login-form').onsubmit = async e => {
      e.preventDefault();
      if (blocked()) return;
      $('login-err').textContent = '';
      $('btn-auth').disabled = true;
      const fn = mode === 'login' ? G.DB.login : G.DB.register;
      const r = await fn($('f-user').value, $('f-pass').value);
      if (blocked()) return;
      $('btn-auth').disabled = false;
      if (!r.ok) { $('login-err').textContent = r.error; return; }
      $('f-pass').value = '';
      G.Flow.afterLogin();
    };
    langPicker();
    $('btn-guest').onclick = () => { if (blocked()) return; G.DB.playAsGuest(); G.Flow.afterLogin(); };
    $('btn-gsi').onclick = () => { if (blocked()) return; if (!G.Cloud.signIn()) G.UI.toast(G.L('cloud.err.disabled'), 4000); };
    $('f-forgot').onclick = e => {
      e.preventDefault();
      $('login-err').textContent = '';
      $('forgot-note').classList.toggle('hidden');
    };
    // Link Google email for account recovery; see offerRecovery.
    $('rec-link').onclick = async () => {
      $('rec-err').textContent = '';
      $('rec-link').disabled = true;
      const r = await G.DB.linkGoogle();
      $('rec-link').disabled = false;
      if (!r.ok) { $('rec-err').textContent = r.error; return; }
      $('scr-recover').classList.add('hidden');
      G.UI.toast(G.L('ui.acd069f7ea'), 4500);
    };
    $('rec-later').onclick = () => $('scr-recover').classList.add('hidden');
    $('rec-never').onclick = () => {
      try { localStorage.setItem('ps.recover.no.' + G.DB.fb.uid, '1'); } catch (e) { /* Ignored. */ }
      $('scr-recover').classList.add('hidden');
    };
    $('btn-google').onclick = async () => {
      if (blocked()) return;
      $('login-err').textContent = '';
      $('btn-google').disabled = true;
      const r = await G.DB.loginWithGoogle();
      if (blocked()) return;
      $('btn-google').disabled = false;
      if (!r.ok) { $('login-err').textContent = r.error; return; }
      G.Flow.afterLogin();
    };
  }

  /* After password sign-in or registration, offer email recovery once per session until linked or dismissed permanently. */
  let offered = false;
  function offerRecovery() {
    if (G.PasswordAccount?.providerPending) void G.PasswordAccount.resumeProvider();
    if (!G.PROTO.accounts || offered || G.DB.mode !== 'cloud' || !G.DB.fb || !G.DB.nameAccount || G.DB.hasGoogle) return;
    try { if (localStorage.getItem('ps.recover.no.' + G.DB.fb.uid)) return; } catch (e) { /* Ignored. */ }
    offered = true;
    $('rec-err').textContent = '';
    $('scr-recover').classList.remove('hidden');
  }

  /* Explain where progress is saved for the current database mode. */
  function modeNote() {
    if (!G.PROTO.accounts) return G.L('local.progress');
    if (G.DB.mode === 'cloud') return G.L('ui.b37748d93f');
    const why = G.DB.localReason === 'file'
      ? G.L('ui.7324cb8c53')
      : G.DB.localReason === 'config'
        ? G.L('ui.8e9535453f')
        : G.L('ui.f02fac815a');
    return why;
  }

  function setMode(m) {
    mode = m;
    document.querySelectorAll('#scr-login .tab').forEach(t => t.classList.toggle('on', t.dataset.tab === m));
    $('btn-auth').textContent = m === 'login' ? G.L('ui.7573ba8515') : G.L('ui.11bd8045a1');
    $('f-pass').autocomplete = m === 'login' ? 'current-password' : 'new-password';
    $('login-err').textContent = '';
    // Check registration capacity only when creating an account; each Worker call counts.
    if (m === 'register' && G.DB.mode === 'cloud' && G.Signups) G.Signups.check().then(applySignups);
  }

  /* Hide registration until next month when the monthly account limit is reached. */
  function applySignups(open) {
    const reg = document.querySelector('#scr-login .tab[data-tab="register"]');
    if (reg) reg.classList.toggle('hidden', !open);
    if (!open && mode === 'register') setMode('login');
    const note = $('signup-closed');
    note.classList.toggle('hidden', open);
    if (!open) note.textContent = G.L('ui.0a259600bc') + G.Signups.nextMonthName() +
      G.L('ui.09e769a774');
    $('btn-google').textContent = open ? G.L('ui.b0c35d34d2') : G.L('ui.0cc96799da');
  }

  /* Google sign-in row: the official button where Google allows it, otherwise an explanation. */
  function cloudRow() {
    const C = G.Cloud, on = C.available;
    $('login-cloud').classList.toggle('hidden', !on || !C.canSignIn);
    $('gsi-text').textContent = G.L('cloud.signInGoogle');
    const note = $('login-cloud-note');
    note.classList.toggle('hidden', !on);
    note.textContent = !on ? '' : C.signedIn && C.inTelegram() ? G.L(C.noteKey) : C.signedIn ? G.L('cloud.noteSignedIn') : C.blockedHere ? G.L(C.noteKey) : G.L('cloud.noteGuest');
    // 1.15.1: the button the Telegram note points to, right under it.
    let link = $('login-link');
    if (!link && G.AccountLink) { link = document.createElement('button'); link.id = 'login-link'; link.type = 'button'; link.className = 'btn small gold'; link.onclick = () => G.AccountLink.start(); note.after(link); }
    if (link) { link.textContent = G.L('link.toBrowser'); link.classList.toggle('hidden', !(on && C.signedIn && C.inTelegram() && C.linkEnabled)); }
    const guest = $('btn-guest');
    if (on) guest.textContent = C.signedIn ? G.L('cloud.play') : G.L('cloud.playGuest');
    if (on) $('login-mode').textContent = '';
    if (G.PasswordAccount) {
      let password = $('w3-11-login-entry');
      if (!password) { password = document.createElement('div');password.id = 'w3-11-login-entry';password.className = 'row wrap';note.after(password); }
      void G.PasswordAccount.mount(password, () => G.Flow.afterLogin(), () => !blocked());
    }
  }

  function open() {
    G.UI.chrome(false);
    G.UI.show('scr-login');
    // When registration is open, check only on account creation. When closed with the tab
    // hidden, recheck using the 30-minute cache so registration can reopen promptly.
    if (G.DB.mode === 'cloud' && G.Signups) {
      if (G.Signups.closed) G.Signups.check().then(applySignups); else applySignups(true);
    }
    if (!G.DB.storageOk) $('login-err').textContent = G.L('ui.b8b01fe939');
    $('btn-google').classList.toggle('hidden', !G.PROTO.accounts || G.DB.mode !== 'cloud');
    $('login-mode').textContent = modeNote();
    cloudRow();
    if (G.PasswordAccount?.providerPending) void G.PasswordAccount.resumeProvider();
    if (G.PROTO.accounts) setTimeout(() => $('f-user').focus(), 50);
  }

  return { init, open, offerRecovery, resumePending, refresh: () => { if (G.UI.isOpen('scr-login')) cloudRow(); } };
})();
