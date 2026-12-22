/* Co-op diagnostics for the "Copy diagnostics" button (results screen and connection-error dialog).
   The assembled text is LOCAL ONLY: it is placed on the clipboard and is never sent to the server.
   It must never contain another player's uid or nickname, tokens/cookies, a URL carrying the room
   code, the contents of the save, or any IP address. Peer uids are replaced by positional p1..p4. */
G.CoopUIDiag = (() => {
  const MAX = 4096;

  /* A value that is always safe to print: numbers and booleans as-is, strings verbatim, and every
     unknown/empty value (null, undefined, objects, functions) as an empty string so the output never
     spells "undefined". Long strings are capped. */
  function safe(v, cap = 96) {
    if (v === null || v === undefined) return '';
    const t = typeof v;
    if (t === 'string') return v.length > cap ? v.slice(0, cap) : v;
    if (t === 'number' || t === 'boolean') return String(v);
    return '';
  }
  function num(v) {
    return typeof v === 'number' && Number.isFinite(v) ? String(Math.round(v)) : '';
  }
  function utc(now) {
    if (now === null || now === undefined) return '';
    try { return new Date(now).toISOString(); }
    catch (e) { return ''; }
  }

  /* Normalize the peer collection into an ordered list of the four safe fields only. The peer's uid,
     nickname, token and every other field are never read, so they cannot leak into the text. A Map or a
     plain object keyed by uid is iterated by sorted keys for determinism; an array keeps its order. */
  function peersOf(net) {
    const list = [];
    const push = p => {
      if (!p || typeof p !== 'object') return;
      list.push({ mode: safe(p.mode, 20), rtt: num(p.rtt), quiet: num(p.quiet), stateBuf: num(p.stateBuf) });
    };
    if (Array.isArray(net)) { for (const p of net) push(p); }
    else if (net instanceof Map) { for (const p of [...net.keys()].sort().map(k => net.get(k))) push(p); }
    else if (net && typeof net === 'object') { for (const k of Object.keys(net).sort()) push(net[k]); }
    return list.slice(0, 4);
  }

  /* Pure assembler. `diag` carries the G.Coop.diag() counters plus the run context the caller already
     sanitized (mode, players, the 32-hex room id, lastAppliedState); `net` is the per-peer info;
     `build` is the client build fingerprint; `now` is the timestamp the caller chooses (a Date or epoch
     milliseconds) so the same input produces the same text. */
  function coopDiagText(diag, net, build, now) {
    const d = diag && typeof diag === 'object' ? diag : {};
    const lines = [];
    lines.push('build=' + safe(build, 40));
    lines.push('utc=' + utc(now));
    lines.push('mode=' + (d.mode === 'host' || d.mode === 'guest' ? d.mode : ''));
    lines.push('players=' + num(d.players));
    // The 32-hex room id may be included; the 12-hex invitation code never is.
    if (typeof d.room === 'string' && /^[a-f0-9]{32}$/.test(d.room)) lines.push('room=' + d.room);
    const counters = ['protocolErrors', 'resyncs', 'cutAheadOfFacts', 'staleGenDrops', 'uncalibratedApplies',
      'recoveryLatencyMS', 'stateSilenceMS', 'appliedStateAgeMS'];
    lines.push('diag=' + counters.map(k => k + ':' + num(d[k])).join(','));
    lines.push('net=' + peersOf(net).map((p, i) => 'p' + (i + 1) + ':mode:' + p.mode + '/rtt:' + p.rtt +
      '/quiet:' + p.quiet + '/stateBuf:' + p.stateBuf).join(','));
    const las = d.lastAppliedState && typeof d.lastAppliedState === 'object' ? d.lastAppliedState : {};
    lines.push('lastAppliedState=' + ['sq', 'evAt', 'ageAtApplyMS', 'runGen', 'connGen'].map(k => safe(las[k], 24)).join('/'));
    /* The last Start run attempt: the step it reached and what answered. A start that refused used to leave only the
       generic toast behind, so a report from a device could not say which request or message ended it. */
    const st = d.start && typeof d.start === 'object' ? d.start : null;
    if (st) lines.push('start=' + ['step', 'code', 'status', 'peers', 'ageMS'].map(k => safe(st[k], 40)).join('/'));
    /* The guest side of the same start: what this page received and where it stopped. */
    const gs = d.guestStart && typeof d.guestStart === 'object' ? d.guestStart : null;
    if (gs) lines.push('guestStart=' + ['step', 'code', 'status', 'attempt', 'ageMS'].map(k => safe(gs[k], 40)).join('/'));
    const text = lines.join('\n');
    return text.length > MAX ? text.slice(0, MAX) : text;
  }

  /* Build the sanitized `diag`/`net` inputs from the live browser objects. This is the only place that
     touches G.*, and it strips identity before handing anything to coopDiagText. `room` is the 32-hex
     room id supplied by the provider; the 12-hex invitation code is never accepted. */
  function collect(room) {
    const coop = (typeof G !== 'undefined' && G.Coop) || {};
    const diag = typeof coop.diag === 'function' ? coop.diag() : {};
    const mode = coop.isHost ? 'host' : 'guest';
    const players = typeof coop.players === 'function' ? coop.players().filter(Boolean).length : 0;
    const net = [];
    if (typeof G !== 'undefined' && G.Net && typeof G.Net.peers === 'function') {
      for (const u of G.Net.peers()) {
        const info = typeof G.Net.info === 'function' ? G.Net.info(u) : null;
        if (info) net.push({ mode: info.mode, rtt: info.rtt, quiet: info.quiet, stateBuf: info.stateBuf !== undefined ? info.stateBuf : info.buf });
      }
    }
    const last = diag.lastAppliedState && typeof diag.lastAppliedState === 'object' ? diag.lastAppliedState : {};
    const build = (typeof G !== 'undefined' && G.Updater && G.Updater.version) ||
      (typeof G !== 'undefined' && G.COOP_CONFIG && G.COOP_CONFIG.build) || '';
    // The provider keeps the last start attempt; a page without one simply prints no start= line.
    let start = null;
    try { start = typeof G.CoopUIProvider?.startDiagnostics === 'function' ? G.CoopUIProvider.startDiagnostics() : null; }
    catch (e) { start = null; }
    let guestStart = null;
    try { guestStart = typeof G.Coop?.guestStartDiagnostics === 'function' ? G.Coop.guestStartDiagnostics() : null; }
    catch (e) { guestStart = null; }
    const sanitized = Object.assign({}, diag, { mode, players, room, lastAppliedState: last, start, guestStart });
    return coopDiagText(sanitized, net, build, Date.now());
  }

  async function copy(room) {
    if (typeof navigator === 'undefined' || !navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') return false;
    try { await navigator.clipboard.writeText(collect(room)); return true; }
    catch (e) { return false; }
  }

  return { coopDiagText, text: coopDiagText, collect, copy, MAX };
})();
