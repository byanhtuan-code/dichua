/* Password account forms. Transport and save reconciliation are supplied by the session owner. */
G.PasswordUI = (() => {
  let active = null;
  const modes = new Set(['login', 'register', 'reset', 'attach', 'rotate']);
  const text = key => G.L('password.' + key);
  const button = (key, action) => {
    const el = document.createElement('button');el.type = 'button';el.className = 'btn';
    el.textContent = text(key);el.onclick = action;return el;
  };
  function frame(title) {
    const root = document.createElement('section');root.className = 'scr dim w3-11-password';
    root.style.zIndex = '85';root.setAttribute('role', 'dialog');root.setAttribute('aria-modal', 'true');
    const box = document.createElement('div');box.className = 'box';
    const heading = document.createElement('h2');heading.id = 'w3-11-password-title';heading.textContent = text(title);
    // Recovery titles can contain words wider than the mobile panel.
    heading.style.overflowWrap = 'anywhere';
    root.setAttribute('aria-labelledby', heading.id);box.appendChild(heading);root.appendChild(box);
    return {root, box};
  }
  function close() {
    if (!active || active.busy || active.recovery) return false;
    active.dispose();return true;
  }
  function open(mode, submit, onBack = () => {}) {
    if (!modes.has(mode) || typeof submit !== 'function') return false;
    if (active && !close()) return false;
    const previous = document.activeElement, {root, box} = frame(mode);
    const form = document.createElement('form');form.autocomplete = 'on';
    const inputs = {};
    function field(name, key, secret, autocomplete) {
      const label = document.createElement('label');label.className = 'w3-11-field';
      const caption = document.createElement('span');caption.textContent = text(key);
      const input = document.createElement('input');input.name = name;input.type = secret ? 'password' : 'text';
      input.className = 'field';input.required = true;input.autocomplete = autocomplete;
      input.spellcheck = false;input.autocapitalize = 'none';label.append(caption, input);form.appendChild(label);inputs[name] = input;
    }
    if (mode !== 'rotate') field('login', 'loginLabel', false, 'username');
    if (mode === 'reset') field('recoveryCode', 'recoveryLabel', true, 'off');
    const fresh = mode === 'register' || mode === 'reset' || mode === 'attach';
    field('password', fresh ? 'newPassword' : 'passwordLabel', true, fresh ? 'new-password' : 'current-password');
    if (fresh) field('confirmPassword', 'confirmPassword', true, 'new-password');
    if (mode === 'register' || mode === 'reset' || mode === 'rotate' || mode === 'attach') {
      const note = document.createElement('p');note.className = 'sub';note.textContent = text('recoveryWarning');form.appendChild(note);
    }
    const error = document.createElement('p');error.className = 'err';error.setAttribute('role', 'alert');
    const send = button(mode, () => {});send.type = 'submit';send.classList.add('gold');
    const back = button('back', () => { if (close()) onBack(); });
    const controls = document.createElement('div');controls.className = 'row wrap';controls.append(send, back);
    form.append(error, controls);box.appendChild(form);
    const state = {root, busy:false, recovery:false, dispose() {
      for (const input of Object.values(inputs)) input.value = '';
      root.removeEventListener('keydown', trap);root.remove();if (active === state) active = null;
      if (previous?.isConnected) previous.focus();
    }};
    function trap(e) {
      if (e.key === 'Escape') { e.preventDefault();if (close()) onBack(); }
      if (e.key !== 'Tab') return;
      const items = [...root.querySelectorAll('input,button')].filter(el => !el.disabled);
      const edge = e.shiftKey ? items[0] : items[items.length - 1];
      if (document.activeElement === edge) { e.preventDefault();items[e.shiftKey ? items.length - 1 : 0]?.focus(); }
    }
    root.addEventListener('keydown', trap);
    form.onsubmit = async e => {
      e.preventDefault();if (state.busy || active !== state) return;
      error.textContent = '';
      if (fresh) {
        const value = inputs.password.value, length = Array.from(value).length;
        if (length < 8 || length > 256 || new TextEncoder().encode(value).length > 1024) {
          error.textContent = text('requirements');return;
        }
      }
      if (fresh && inputs.password.value !== inputs.confirmPassword.value) { error.textContent = text('mismatch');return; }
      const values = Object.fromEntries(Object.entries(inputs).map(([key, input]) => [key, input.value]));
      state.busy = true;send.disabled = back.disabled = true;
      for (const input of Object.values(inputs)) { if (input.type === 'password') input.value = '';input.disabled = true; }
      try { await submit(values); }
      catch (e) { if (active === state) error.textContent = text('failed'); }
      finally {
        // Credentials exist only for this awaited operation, never in storage, URLs or logs.
        for (const key of Object.keys(values)) values[key] = '';
        state.busy = false;
        if (active === state) { send.disabled = back.disabled = false;for (const input of Object.values(inputs)) input.disabled = false; }
      }
    };
    active = state;document.body.appendChild(root);Object.values(inputs)[0].focus();return true;
  }
  function recovery(code, acknowledge, onComplete = () => {}) {
    if (typeof code !== 'string' || !code || typeof acknowledge !== 'function') return false;
    // A successful response replaces its submitting form without making the code persistent.
    if (active) { if (active.recovery) return false;active.dispose(); }
    const {root, box} = frame('recoveryTitle');
    const warning = document.createElement('p');warning.textContent = text('recoveryWarning');
    const value = document.createElement('textarea');value.className = 'field';value.readOnly = true;value.value = code;
    value.autocomplete = 'off';value.setAttribute('aria-label', text('recoveryLabel'));
    const status = document.createElement('p');status.setAttribute('role', 'status');
    const copy = button('copy', async () => {
      try { await navigator.clipboard.writeText(value.value);status.textContent = text('copied'); }
      catch (e) { value.focus();value.select();status.textContent = text('copyManually'); }
    });
    const saved = document.createElement('label'), check = document.createElement('input');check.type = 'checkbox';
    saved.append(check, document.createTextNode(text('savedCode')));
    const done = button('continue', async () => {
      if (!check.checked || state.busy) return;
      state.busy = true;done.disabled = true;
      try { await acknowledge();state.dispose();await onComplete(); }
      catch (e) { status.textContent = text('failed');state.busy = false;done.disabled = false; }
    });
    done.disabled = true;check.onchange = () => { done.disabled = !check.checked || state.busy; };
    const trap = e => {
      if (e.key === 'Escape') { e.preventDefault();return; }
      if (e.key !== 'Tab') return;
      const items = [value, copy, check, done].filter(el => !el.disabled);
      if (document.activeElement === (e.shiftKey ? items[0] : items[items.length - 1])) {
        e.preventDefault();items[e.shiftKey ? items.length - 1 : 0].focus();
      }
    };
    root.addEventListener('keydown', trap);
    const state = {root, recovery:true, busy:false, dispose() {value.value = '';code = '';root.removeEventListener('keydown', trap);root.remove();if (active === state) active = null;}};
    box.append(warning, value, copy, status, saved, done);active = state;document.body.appendChild(root);value.focus();return true;
  }
  function providerChoice(summaries, choose) {
    if (active && !close()) return false;
    const {root, box} = frame('providerTitle');
    const note = document.createElement('p');note.textContent = text('providerWarning');box.appendChild(note);
    const trap = e => {
      if (e.key === 'Tab' && controls.every(b => !b.disabled)) {
        const index = controls.indexOf(document.activeElement);
        if ((e.shiftKey && index === 0) || (!e.shiftKey && index === controls.length - 1)) {e.preventDefault();controls[e.shiftKey ? controls.length - 1 : 0].focus();}
      }
    };
    const state = {root, busy:false, recovery:false, dispose() {root.removeEventListener('keydown',trap);root.remove();if (active === state) active = null;}};
    const controls = [];
    for (const choice of ['password','provider']) {
      const summary = document.createElement('p');summary.textContent = text(choice === 'password' ? 'passwordProgress' : 'googleProgress') + ': ' + text(summaries[choice]?.hasProgress === true ? 'hasProgress' : 'emptyProgress');
      const pick = button(choice === 'password' ? 'keepPassword' : 'keepGoogle', async () => {
        if (state.busy) return;state.busy = true;controls.forEach(b => b.disabled = true);
        try { await choose(choice); }
        catch (e) { G.UI.toast(text('failed')); }
        finally { state.busy = false;controls.forEach(b => b.disabled = false); }
      });
      controls.push(pick);box.append(summary, pick);
    }
    root.addEventListener('keydown',trap);active = state;document.body.appendChild(root);controls[0].focus();return true;
  }
  return {open, close, recovery, providerChoice, complete() { if (active && !active.recovery) active.dispose(); }};
})();
