/* UI-owned port of the team spectator at f56e108f. No camera or network hooks are installed by loading this file. */
G.CoopUISpectator = (() => {
  const SELF = 'self';
  function create(snapshot) {
    let watch = null, chosen = false;
    const state = () => snapshot() || {};
    const active = s => s.phase === 'playing' && !!s.local && !!s.local.dead;
    function living(s) {
      const me = s.local && s.local.player;
      const mx = me && Number.isFinite(me.x) ? me.x : 0;
      const my = me && Number.isFinite(me.y) ? me.y : 0;
      const d2 = p => (p.x - mx) * (p.x - mx) + (p.y - my) * (p.y - my);
      // Nearest live fresh teammate first, so the default view is the closest ally, not merely the first slot.
      return (s.members || []).filter(m => m.uid !== s.local.uid && ['ok', 'poor'].includes(m.status) && m.fresh === true &&
        m.player && !m.player.dead && Number.isFinite(m.player.x) && Number.isFinite(m.player.y))
        .sort((a, b) => d2(a.player) - d2(b.player));
    }
    function repair(s) {
      if (!active(s)) { watch = null; chosen = false; return; }
      const mates = living(s);
      if (!chosen) { watch = mates[0]?.uid || null; return; }                 // P4: default to the nearest live ally.
      if (watch !== null && !mates.some(m => m.uid === watch)) { watch = mates[0]?.uid || null; chosen = false; }
    }
    function candidates() { const s = state(); return active(s) ? [SELF, ...living(s).map(m => m.uid)] : [SELF]; }
    function subject() { const s = state(); repair(s); return watch === null ? SELF : watch; }
    function select(uid) {
      const s = state();
      chosen = true;
      watch = active(s) && living(s).some(m => m.uid === uid) ? uid : null;
      return subject();
    }
    function acceptedSubject() {
      const s = state(), v = s.view;
      if (!active(s) || !v || !Number.isSafeInteger(v.vi) || v.vi < 1 || v.vi > 4294967295) return SELF;
      return living(s).some(m => m.uid === v.accepted) ? v.accepted : SELF;
    }
    function cycle(step) {
      const s = state(); repair(s);
      if (!active(s)) return SELF;
      const c = [SELF, ...living(s).map(m => m.uid)];
      const i = Math.max(0, c.indexOf(watch === null ? SELF : watch));
      const u = c[(i + step + c.length) % c.length];
      chosen = true;
      watch = u === SELF ? null : u;
      return subject();
    }
    return {
      SELF, candidates, subject, select, acceptedSubject,
      acceptedTarget() {
        const s = state(), uid = acceptedSubject();
        if (s.phase !== 'playing') return null;
        return uid === SELF ? s.local?.player || null : (s.members || []).find(m => m.uid === uid)?.player || null;
      },
      active: () => active(state()),
      next: () => cycle(1), prev: () => cycle(-1),
      target() {
        const u = subject(), s = state();
        if (s.phase !== 'playing') return null;
        return u === SELF ? s.local?.player || null : (s.members || []).find(m => m.uid === u)?.player || null;
      },
      wire() { const u = subject(); return u === SELF ? '' : u; },
      reset() { watch = null; chosen = false; }
    };
  }
  return { SELF, create };
})();
