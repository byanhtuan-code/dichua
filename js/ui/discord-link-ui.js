/* 1.2: link the Discord account (Settings → Account, signed in, when the server offers it). The game asks the server
   for a one-time code (/api/discord/link/start) and the player types /link <code> in the PokéTide Discord server; the
   server writes the link and, when eligible and not rewarded yet, puts the gift into the mail. Nothing here grants anything: the
   gift arrives as ordinary mail and is claimed there. Unlink is a separate button. The whole block appears only with
   DISCORD_LINK=true on Pages (config discordLink). */
G.DiscordLink = (() => {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const post = path => G.Cloud.api(path, { method: 'POST', body: JSON.stringify({}), timeout: 10000 });
  const errKey = r => r.status === 401 ? 'link.err.signin' : r.status === 429 ? 'dlink.err.rate' : 'dlink.err.server';
  const ok = r => r.status === 200 && r.body && r.body.ok;
  let busy = false;

  /* The gift line follows the server's reward status (docs/client-bugs/discord-reward-status-contract.md). A gift is
     promised only for an explicit 'eligible' with a valid reward; this server never sends it, because only the signed
     /link interaction can check the Discord side. Missing, unknown or malformed fields show no gift line at all. */
  function rewardLine(b) {
    if (!b || typeof b !== 'object') return '';
    const m = b.reward && b.reward.mon, mon = m && Number.isInteger(m.dex) && G.DEX_BY[m.dex];
    let text = '';
    if (b.rewardEligibility === 'eligible') {
      if (!mon) return '';
      text = G.L('dlink.reward', mon.name + (m.shiny === true && G.Sprites.hasShiny(m.dex) ? ' ★' : ''));
    } else if (b.rewardEligibility === 'received') text = G.L('dlink.reward.received');
    else if (b.rewardEligibility === 'unknown') text = G.L('dlink.reward.unknown');
    else if (b.rewardEligibility === 'ineligible') {
      text = G.L(b.rewardReason === 'discord-already-rewarded' ? 'dlink.reward.discordReceived'
        : b.rewardReason === 'runs-required' ? 'dlink.reward.runs' : 'dlink.reward.unavailable');
    }
    return text ? `<p class="sub dlink-reward">${esc(text)}</p>` : '';
  }
  // A linked account may ask for a fresh code only when the server says the gift check can still run.
  const canRetry = b => !!b && b.linked === true && b.canRetryGift === true;
  const validCode = b => b && typeof b.code === 'string' && /^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(b.code) ? b.code : '';

  async function mount(el) {
    if (!el) return;
    const head = `<h3 class="set-h">${esc(G.L('dlink.title'))}</h3>`;
    el.innerHTML = head;
    const r = await G.Cloud.api('/api/discord/link', { timeout: 8000 });
    if (!el.isConnected) return;
    if (!ok(r)) { el.innerHTML = head + `<p class="sub">${esc(G.L(errKey(r)))}</p>`; return; }
    el.innerHTML = head + (r.body.linked
      ? `<p class="sub">${esc(G.L('dlink.linked'))}</p>${rewardLine(r.body)}<div class="row wrap" style="gap:8px"><button class="btn small" id="dlink-unlink">${esc(G.L('dlink.unlink'))}</button>${canRetry(r.body) ? `<button class="btn small gold" id="dlink-start">${esc(G.L('dlink.retryGift'))}</button>` : ''}</div>`
      : `<p class="sub">${esc(G.L('dlink.text'))}</p>${rewardLine(r.body)}<div class="row wrap" style="gap:8px"><button class="btn small gold" id="dlink-start">${esc(G.L('dlink.start'))}</button></div>`);
    const s = el.querySelector('#dlink-start'), u = el.querySelector('#dlink-unlink');
    if (s) s.onclick = () => start(el);
    if (u) u.onclick = () => unlink(el);
  }

  async function start(el) {
    if (busy) return;
    busy = true;
    let r;
    try { r = await post('/api/discord/link/start'); } finally { busy = false; }
    if (!ok(r)) { G.UI.toast(G.L(errKey(r)), 6000); return; }
    // A linked account that may retry the gift gets a code with linked:true, so the code is checked first.
    const code = validCode(r.body);
    if (!code && r.body.linked === true) { G.UI.toast(G.L('dlink.already'), 5000); mount(el); return; }
    if (!code) { G.UI.toast(G.L('dlink.err.server'), 6000); return; }
    const cmd = '/link ' + code;
    const box = document.createElement('section');
    box.className = 'scr dim cloud-modal link-modal dlink-modal'; box.style.zIndex = 80;
    box.innerHTML = `<div class="box center" style="width:min(560px,100%)"><h2>${esc(G.L('dlink.codeTitle'))}</h2>` +
      `<p class="sub">${esc(G.L('dlink.codeText'))}</p><p><code class="dlink-code" translate="no" style="user-select:all;font-size:1.25em">${esc(cmd)}</code></p>` +
      rewardLine(r.body) +
      `<div class="row wrap" style="justify-content:center;gap:8px"><button class="btn gold" data-a="copy">${esc(G.L('dlink.copy'))}</button>` +
      `<button class="btn" data-a="open">${esc(G.L('dlink.openDiscord'))}</button><button class="btn" data-a="done">${esc(G.L('dlink.done'))}</button></div></div>`;
    document.body.appendChild(box);
    box.querySelector('[data-a=copy]').onclick = async () => {
      try { await navigator.clipboard.writeText(cmd); G.UI.toast(G.L('dlink.copied'), 2500); } catch (e) { /* The code stays selectable on screen. */ }
    };
    box.querySelector('[data-a=open]').onclick = () => { const invite = G.LINKS.discord; if (G.ContactUI) G.ContactUI.openLink(invite); else window.open(invite, '_blank', 'noopener'); };
    box.querySelector('[data-a=done]').onclick = async () => {
      box.remove();
      // A first link puts the gift into the mail: refresh the badge, then the status.
      if (G.Server) await G.Server.refresh(true);
      mount(el);
    };
  }

  async function unlink(el) {
    if (busy || !confirm(G.L('dlink.unlinkConfirm'))) return;
    busy = true;
    let r;
    try { r = await post('/api/discord/link/unlink'); } finally { busy = false; }
    if (!ok(r)) { G.UI.toast(G.L(errKey(r)), 6000); return; }
    G.UI.toast(G.L('dlink.unlinked'), 4000);
    mount(el);
  }

  return { mount, get on() { return !!(G.Cloud.available && G.Cloud.signedIn && G.Cloud.discordLink); } };
})();
