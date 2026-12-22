// Client projection of the authenticated run schedule (SPEC 3.7a). No wall-clock fallback or client phase flag.
// Sources: server/extraction-run-service.mjs readRunView; server/pt-extraction-pause.js shifts the schedule on resume.
export function readRunPhase(view, serverNow) {
  if (view?.status !== 'active' || !Number.isFinite(serverNow) || !Number.isFinite(view.startedAt) ||
      !Number.isFinite(view.expiresAt) || !Array.isArray(view.windows)) return null;
  const fifth = view.windows[4];
  if (fifth?.n !== 5 || !Number.isFinite(fifth.startMs) || fifth.startMs < view.startedAt ||
      fifth.startMs > view.expiresAt || view.redNightAt != null && view.redNightAt !== fifth.startMs) return null;
  if (view.paused && (!Number.isFinite(view.pausedSince) || view.pausedSince > serverNow)) return null;
  const now = view.paused ? view.pausedSince : serverNow;
  if (now < view.startedAt) return null;
  // K1's real view contract keeps the exact deadline in red; swarm starts strictly after it.
  return Object.freeze({ phase: now > view.expiresAt ? 'swarm' : now >= fifth.startMs ? 'red' : 'play',
    redNightAt: fifth.startMs, deadline: view.expiresAt, now, paused: view.paused === true,
    warning: view.paused || now >= view.expiresAt ? null : view.expiresAt - now <= 30000 ? 30 : view.expiresAt - now <= 60000 ? 60 : null });
}

// team default, pending the owner's playtests: structure only, all multipliers stay neutral.
// SPEC 3.3 section 7 requires a measured E_ref on the same device profile. No fabricated cap or enemy tuning is shipped.
export function readEnemyProfile(view, serverNow) {
  const schedule = readRunPhase(view, serverNow);
  if (!schedule) return null;
  return Object.freeze({ phase: schedule.phase, spawnRate: 1, health: 1, damage: 1,
    maxSimultaneousEnemies: null, ready: false, awaiting: 'owner-playtests-and-measured-baseline' });
}
