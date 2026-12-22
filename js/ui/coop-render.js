/* Read-only co-op draw bindings. No global Settings method, transport or simulation state is installed. */
G.CoopUIRender = (() => {
  let current = null;
  function attach(session) {
    const binding = { session, hooks: session.renderHooks || {} }; current = binding;
    return () => { if (current === binding) current = null; };
  }
  function alpha(friendly, ally = false) {
    if (!friendly) return 1;
    const provider = current?.hooks.attackAlpha || G.Settings?.attackAlpha;
    if (typeof provider === 'function') {
      try {
        const a = provider.call(G.Settings, true, ally);
        const ownOverride = !current?.hooks.attackAlpha && !ally && typeof G.Settings?.get('ownAttackOpacity') === 'number';
        if ([0.3, 0.65, 1].includes(a) || ownOverride && Number.isFinite(a) && a >= 0.3 && a <= 1) return a;
      }
      catch (e) { return 1; }
    }
    return G.CoopUIPreferences ? G.CoopUIPreferences.alpha() : 1;
  }
  function effectAlpha(effect, localOwner = false) {
    if (effect?.friendly === false) return 1;
    const confirmed = effect?.own === true || localOwner || effect?.ally === true && typeof effect.ownerId === 'string' && effect.ownerId.length > 0;
    // Unknown and hostile effects retain the existing warning visibility.
    if (confirmed && !localOwner && effect?.own !== true && effect?.ally === true
        && [30, 65, 100].includes(G.Settings?.get('allyAttackOpacity')))
      return G.Settings.get('allyAttackOpacity') / 100;
    return alpha(confirmed, confirmed && !localOwner && effect?.own !== true && effect?.ally === true);
  }
  return { attach, alpha, effectAlpha, session: () => current?.session || null, hooks: () => current?.hooks || {} };
})();
