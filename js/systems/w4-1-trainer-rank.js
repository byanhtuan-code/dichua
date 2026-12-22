/* Display-only ranks; one medal per recorded achievement, matching trainerPublicFields. */
G.TrainerRank = (() => {
  // The base AchDefs has 134 entries, including 87 individual legendary achievements.
  const THRESHOLDS = Object.freeze([0, 22, 44, 67, 89, 111, 134]);
  const valid = value => Number.isSafeInteger(value) && value >= 0;
  function describe(medals) {
    if (!valid(medals)) return null;
    let index = 0;
    while (index < THRESHOLDS.length - 1 && medals >= THRESHOLDS[index + 1]) index++;
    return Object.freeze({ index, medals, remaining: index === 6 ? 0 : THRESHOLDS[index + 1] - medals, key: 'w4.rank.' + index });
  }
  function localMedals(save) {
    const ach = save?.ach;
    if (!ach || typeof ach !== 'object' || Array.isArray(ach)) return 0;
    return Object.entries(ach).filter(([key, value]) => /^[\w-]{1,80}$/.test(key) && valid(value) && value > 0).length;
  }
  function mountProgress(host, save) {
    if (!host) return;
    host.querySelector('[data-trainer-rank-progress]')?.remove();
    const rank = describe(localMedals(save)), line = host.ownerDocument.createElement('p');
    line.dataset.trainerRankProgress = '';
    line.className = 'w4-rank-progress';
    line.textContent = rank.remaining ? G.L('w4.rank.next', G.L(rank.key), rank.remaining) : G.L('w4.rank.complete', G.L(rank.key));
    host.appendChild(line);
  }
  return Object.freeze({ THRESHOLDS, describe, localMedals, mountProgress });
})();
