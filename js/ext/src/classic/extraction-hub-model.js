/* Extraction hub data model: pure DTO/selectors for Track, Achievements and Leaderboard.
 * The caller supplies the existing /api/extraction/state and /board responses; this module never fetches,
 * claims, writes rewards or invents thresholds. C6 owns the tab view. Server fields are authoritative. */
G.ExtractionHubModel = (() => {
  const SCHEMA = 'extraction-hub/1';
  const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
  const finite = value => typeof value === 'number' && Number.isFinite(value);
  const list = value => Array.isArray(value) ? value : null;
  const phaseOf = state => object(state) && ['off', 'before', 'live', 'after'].includes(state.phase) ? state.phase : 'off';

  function stateError(state) {
    if (!object(state)) return 'state';
    if (state.ok === false) return typeof state.error === 'string' ? state.error : 'state';
    if (state.ok !== true) return 'state';
    if (!['off', 'before', 'live', 'after'].includes(state.phase)) return 'phase';
    if (!object(state.rules)) return 'rules';
    if (!Array.isArray(state.rules.track)) return 'rules.track';
    if (!object(state.rules.ach)) return 'rules.ach';
    return null;
  }

  function boardError(board) {
    if (board === undefined || board === null) return null;
    if (!object(board)) return 'board';
    if (board.ok === false) return typeof board.error === 'string' ? board.error : 'board';
    if (board.ok !== true) return 'board';
    if (!Array.isArray(board.rows)) return 'board.rows';
    return null;
  }

  function claimed(claims, kind, key) {
    if (!object(claims)) return null;
    const group = claims[kind];
    if (!object(group) && !Array.isArray(group)) return null;
    if (Array.isArray(group)) return group.map(String).includes(String(key));
    return group[String(key)] === true || group[key] === true;
  }

  function earnedOf(state) {
    if (!object(state) || !object(state.me)) return null;
    const earned = state.me.earned;
    return finite(earned) && earned >= 0 ? earned : null;
  }

  function trackRows(state, claims) {
    if (stateError(state)) return [];
    const earned = earnedOf(state);
    return state.rules.track.flatMap(row => {
      if (!object(row) || !finite(row.tier) || !finite(row.at) || !finite(row.shards)) return [];
      const target = row.at;
      const progress = earned === null ? null : Math.min(earned, target);
      const ready = earned !== null && earned >= target;
      const isClaimed = claimed(claims, 'track', row.tier);
      return [{
        key: 'track:' + row.tier, tier: row.tier, target, reward: row.shards,
        progress, ready, claimed: isClaimed,
        status: isClaimed === true ? 'claimed' : ready ? 'ready' : 'locked'
      }];
    });
  }

  function achievementRows(state, claims) {
    if (stateError(state)) return [];
    const rules = state.rules.ach;
    return Object.keys(rules).flatMap(id => {
      if (!finite(rules[id])) return [];
      const isClaimed = claimed(claims, 'ach', id);
      return [{
        key: 'ach:' + id, id, reward: rules[id], progress: null, target: null,
        claimed: isClaimed, status: isClaimed === true ? 'claimed' : 'unknown'
      }];
    });
  }

  function leaderboardRows(board) {
    if (boardError(board) || !object(board) || !Array.isArray(board.rows)) return [];
    return board.rows.flatMap(row => {
      if (!object(row) || !finite(row.rank) || !finite(row.value) || typeof row.nick !== 'string') return [];
      return [{
        rank: row.rank, nick: row.nick,
        avatarDex: finite(row.avatarDex) ? row.avatarDex : 0,
        avatarShiny: row.avatarShiny === true,
        frame: typeof row.frame === 'string' ? row.frame : '',
        value: row.value,
        window: finite(row.window) ? row.window : null,
        finishedAt: finite(row.finishedAt) ? row.finishedAt : null
      }];
    });
  }

  function leaderboardMe(board) {
    if (boardError(board) || !object(board) || !object(board.me)) return null;
    const me = board.me;
    if (!finite(me.rank) || !finite(me.value)) return null;
    return { rank: me.rank, value: me.value,
      window: finite(me.window) ? me.window : null,
      finishedAt: finite(me.finishedAt) ? me.finishedAt : null };
  }

  function emptyHub(reason = null) {
    return {
      schema: SCHEMA, phase: 'off', status: 'empty',
      errors: { state: reason, board: null },
      track: [], achievements: [], leaderboard: [], leaderboardMe: null
    };
  }

  function errorHub(code = 'error') {
    return {
      schema: SCHEMA, phase: 'off', status: 'error',
      errors: { state: code, board: null },
      track: [], achievements: [], leaderboard: [], leaderboardMe: null
    };
  }

  function selectHub(input = {}) {
    const state = input.state, board = input.board;
    const failure = stateError(state);
    if (failure) return errorHub(failure);
    const boardFailure = boardError(board);
    const track = trackRows(state, input.claims);
    const achievements = achievementRows(state, input.claims);
    const leaderboard = leaderboardRows(board);
    const phase = phaseOf(state);
    const disabled = phase === 'off' || phase === 'before';
    const status = disabled ? 'disabled' : (track.length || achievements.length || leaderboard.length ? 'ready' : 'empty');
    return {
      schema: SCHEMA, phase, status,
      errors: { state: null, board: boardFailure },
      track, achievements, leaderboard,
      leaderboardMe: leaderboardMe(board)
    };
  }

  function tabData(hub) {
    const view = object(hub) ? hub : emptyHub();
    return { track: view.track || [], achievements: view.achievements || [], leaderboard: view.leaderboard || [] };
  }

  return Object.freeze({
    schema: SCHEMA,
    phaseOf, track: trackRows, achievements: achievementRows,
    leaderboard: leaderboardRows, leaderboardMe,
    selectHub, tabData, emptyHub, errorHub
  });
})();
