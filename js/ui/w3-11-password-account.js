/* Same-origin password endpoints; the existing Cloud hook owns all progress reconciliation. */
G.PasswordAccount = (() => {
  const endpoint = '/api/auth/password/';
  const text = key => G.L('password.' + key);
  let registration = null;
  let providerPending = false, providerBusy = false, providerShown = false;
  // This module loads before Cloud captures ordinary Google returns; only the explicit link return is consumed here.
  try {
    const query = new URLSearchParams(location.search);
    if (query.get('login') === 'google' && query.get('status') === 'password-link') {
      providerPending = true;query.delete('login');query.delete('status');
      history.replaceState(history.state, '', location.pathname + (query.size ? '?' + query.toString() : '') + location.hash);
    }
  } catch (e) { /* Normal page loading must not depend on history access. */ }
  const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
  async function registerGuest(values, body) {
    // A browser-local line gets a random operation, never a global fingerprint of its save bytes.
    // Web Locks serialize marker creation AND submission across tabs; storage alone is not a mutex.
    if (typeof navigator === 'undefined' || !navigator.locks || typeof localStorage === 'undefined') return {status:409,body:{error:'guest-storage'}};
    const created = G.DB.save?.created;
    if (!Number.isSafeInteger(created) || created <= 0) return {status:409,body:{error:'progress-choice'}};
    const key = 'pt.password.guest-operation.v1.' + created;
    return navigator.locks.request('pt.password.guest-registration', async () => {
      let operation, createdHere = false;
      const bytes = Uint8Array.from(encodeURIComponent(values.login.toLowerCase()).replace(/%([0-9A-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex,16))), c => c.charCodeAt(0));
      const loginDigest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), n => n.toString(16).padStart(2,'0')).join('');
      try {
        const stored = localStorage.getItem(key);
        operation = stored ? JSON.parse(stored) : null;
        if (operation && (!/^[a-f0-9]{32}$/.test(operation.requestId) || !/^[a-f0-9]{32}$/.test(operation.transferId) || operation.loginDigest !== loginDigest || operation.acknowledged)) return {status:409,body:{error:'progress-choice'}};
        if (!operation) {
          operation = {requestId:randomId(),transferId:randomId(),loginDigest,acknowledged:false};
          localStorage.setItem(key,JSON.stringify(operation));
          if (localStorage.getItem(key) !== JSON.stringify(operation)) return {status:409,body:{error:'guest-storage'}};
          createdHere = true;
        }
      } catch (e) { return {status:409,body:{error:'guest-storage'}}; }
      if (!registration || registration.requestId !== operation.requestId) registration = {requestId:operation.requestId,guest:{save:JSON.parse(JSON.stringify(G.DB.save)),transferId:operation.transferId}};
      body.requestId = operation.requestId;body.guest = registration.guest;
      const result = await request('register',body);
      // Only a fresh operation's first definite prewrite rejection can be retired, under the same lock.
      // A marker inherited from an earlier attempt may represent an unanswered committed registration.
      if (createdHere && ((result.status === 400 && result.body?.error === 'bad-input') || (result.status === 413 && result.body?.error === 'too-large') || (result.status === 409 && result.body?.error === 'login-taken'))) {
        try {
          if (localStorage.getItem(key) === JSON.stringify(operation)) {localStorage.removeItem(key);registration = null;}
        } catch (e) { /* Retain the fence if browser storage cannot retire it. */ }
      }
      if (result.status === 200 && result.body?.ok && result.body.transferAck === true) {
        operation.acknowledged = true;
        try {localStorage.setItem(key,JSON.stringify(operation));} catch (e) { /* Existing pending operation still fences retries to the same account. */ }
      }
      return result;
    }).catch(() => ({status:409,body:{error:'guest-storage'}}));
  }
  async function request(action, body) {
    try {
      const response = await fetch(endpoint + action, {method:body ? 'POST' : 'GET', credentials:'same-origin', cache:'no-store',
        headers:body ? {'Content-Type':'application/json'} : {}, ...(body ? {body:JSON.stringify(body)} : {})});
      return {status:response.status, body:await response.json()};
    } catch (e) { return {status:0, body:null}; }
  }
  function explain(result) {
    const reason = result.body?.error;
    if (reason === 'guest-storage') return text('guestStorage');
    if (result.status === 409 && reason === 'login-taken') return text('loginTaken');
    if (result.status === 429) return text('rate');
    if (reason === 'bad-input') return text('requirements');
    if (reason === 'invalid-credentials') return text('invalid');
    if (reason === 'progress-choice' || reason === 'conflict') return text('conflict');
    if (!result.status) return text('uncertain');
    return text('failed');
  }
  function open(mode, onDone = () => {}, canOpen = () => true) {
    if (!canOpen()) return false;
    return G.PasswordUI.open(mode, async values => {
      if (!canOpen()) return;
      const body = {...values};
      if (mode === 'register' && !G.DB.save) {
        if (!registration || registration.login !== values.login.toLowerCase()) {
          registration = {login:values.login.toLowerCase(), requestId:randomId()};
        }
        body.requestId = registration.requestId;
      }
      let result;
      try { result = mode === 'register' && G.DB.save ? await registerGuest(values,body) : await request(mode, body); }
      finally { for (const key of ['password','confirmPassword','recoveryCode']) if (key in body) body[key] = ''; }
      if (result.status !== 200 || !result.body?.ok) {
        G.UI.toast(explain(result), 6500);return;
      }
      if (mode === 'register' && registration?.guest && result.body.transferAck !== true) {
        G.UI.toast(text('transferPending'), 6500);return;
      }
      if (mode === 'register') registration = null;
      const finish = async () => {
        G.PasswordUI.complete();
        const accepted = await G.Cloud.postPasswordAuth();
        if (!accepted) { G.UI.toast(text('syncPending'), 6500);return; }
        await onDone();
      };
      if (result.body.recoveryCode) {
        const generation = result.body.recoveryGeneration;
        G.PasswordUI.recovery(result.body.recoveryCode, async () => {
          const ack = await request('ack', {recoveryGeneration:generation});
          if (ack.status !== 200 || ack.body?.ok !== true) throw Error('Recovery acknowledgement unavailable');
        }, finish);
        result.body.recoveryCode = '';
      } else if (result.body.needsRecovery) {
        G.PasswordUI.complete();G.UI.toast(text('rotateNeeded'), 6500);open('rotate', onDone, canOpen);
      } else await finish();
    });
  }
  async function mount(container, onDone = () => {}, canOpen = () => true) {
    if (!container || !G.PasswordUI || !G.Cloud?.postPasswordAuth) return;
    const result = await request('status');
    if (!container.isConnected || result.status !== 200 || !result.body?.enabled) return;
    container.replaceChildren();
    const status = result.body;
    const choices = status.signedIn ? (status.hasPassword ? ['rotate'] : ['attach']) : ['login','register','reset'];
    for (const mode of choices) {
      const button = document.createElement('button');button.type = 'button';button.className = 'btn small';
      button.textContent = text(mode);button.onclick = () => open(mode, onDone, canOpen);container.appendChild(button);
    }
    if (status.needsRecovery) { const note = document.createElement('p');note.className = 'sub';note.textContent = text('rotateNeeded');container.appendChild(note); }
    if (status.signedIn && status.hasPassword) {
      const config = await G.Cloud.api('/api/config');
      if (container.isConnected && config.status === 200 && config.body?.googleLogin) {
        const link = document.createElement('button');link.type = 'button';link.className = 'btn small';link.textContent = text('linkGoogle');
        link.onclick = () => { if (!canOpen()) return;if (G.DB.save && !G.DB.guest && G.DB.commit() !== true) {G.UI.toast(text('syncPending'));return;}location.href = '/api/auth/google/start?link=password'; };
        container.appendChild(link);
      }
    }
  }
  async function resumeProvider(onDone = () => {}) {
    if (!providerPending || providerBusy || providerShown || !G.DB.save) return;
    providerBusy = true;
    try {
      const preview = await request('provider');
      if (preview.status !== 200 || !preview.body?.ok) { G.UI.toast(explain(preview), 6500);return; }
      const finish = async () => {
        G.PasswordUI.complete();
        providerShown = false;
        if (!await G.Cloud.afterLink()) {G.UI.toast(text('syncPending'), 6500);return;}
        providerPending = false;providerShown = false;await onDone();
        const status = await request('status');
        if (status.status === 200 && status.body?.needsRecovery) {G.UI.toast(text('rotateNeeded'),6500);open('rotate',onDone);}
      };
      if (preview.body.linked === true) {await finish();return;}
      providerShown = G.PasswordUI.providerChoice(preview.body, async choice => {
        const result = await request('provider', {choice, revisionToken:preview.body.revisionToken});
        if (result.status === 200 && result.body?.linked === true) await finish();
        else {G.UI.toast(explain(result),6500);G.PasswordUI.complete();providerShown = false;await resumeProvider(onDone);}
      });
    } finally {providerBusy = false;}
  }
  return {open, mount, resumeProvider, get providerPending() {return providerPending;}};
})();
