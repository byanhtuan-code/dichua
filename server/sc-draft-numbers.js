// Every reward number of the SC fusion event lives in THIS file and nowhere else on the server.
// STATUS: SC_BOOK and SC_PRIZES are OWNER DECISIONS (OWNER 20.11 18:01 MSK); charge and score numbers stay DRAFT and
// change only after the owner's playtest, one knob at a time (TEAM-RULES #4, #10). The client mirror in
// js/data/sc-cosmetics-data.js is display data; tests/sc-fusion-numbers.node.mjs fails if the two ever differ.
// `skin: { choice: 3 }` means "one of the three owner-decided skins" (SC_SKINS in sc-event.js, checked by the same test).
// `shinySet: { forms: 3 }` means "the shiny entitlement of all three owner-decided skins" (same check).

// Charge per accepted clean tagged run (AWAITING OWNER). The client reads these numbers from the state answer.
export const SC_CHARGE_RULES = Object.freeze([
  Object.freeze({ id: 'time', field: 'time_s', min: 120, points: 1 }),
  Object.freeze({ id: 'kills', field: 'kills', min: 25, points: 1 }),
  Object.freeze({ id: 'level', field: 'level', min: 10, points: 1 })
]);
export const SC_CHARGE_LIMITS = Object.freeze({ runCap: 3, dailyCap: 9 });


// Milestone book and leaderboard tiers.
export const SC_BOOK = Object.freeze([
  // OWNER DECISION (OWNER 20.11 18:01 MSK, DECISIONS.md tail): 10/20/30 charge = 50/100/200 yellow (t1) tickets,
  // 50 = 1 Mega stone, 75 = 2 Mega stones, 100 = a Fusion skin of choice + 1 Mega stone (one claim, one receipt).
  Object.freeze({ tier: 1, need: 10, reward: Object.freeze({ tickets: Object.freeze({ t1: 50 }) }) }),
  Object.freeze({ tier: 2, need: 20, reward: Object.freeze({ tickets: Object.freeze({ t1: 100 }) }) }),
  Object.freeze({ tier: 3, need: 30, reward: Object.freeze({ tickets: Object.freeze({ t1: 200 }) }) }),
  Object.freeze({ tier: 4, need: 50, reward: Object.freeze({ megaStone: Object.freeze({ tone: 'universal', quantity: 1 }) }) }),
  Object.freeze({ tier: 5, need: 75, reward: Object.freeze({ megaStone: Object.freeze({ tone: 'universal', quantity: 2 }) }) }),
  Object.freeze({ tier: 6, need: 100, reward: Object.freeze({ skin: Object.freeze({ choice: 3 }),
    megaStone: Object.freeze({ tone: 'universal', quantity: 1 }) }) })
]);
// Leaderboard tiers are CUMULATIVE (OWNER 20.11 18:01 + team v20 clarification): a player at place P is allocated every
// tier with from <= P <= to, so #1 gets b1 + top10 + top50 + top100, places 2-10 get top10 + top50 + top100, and so on.
export const SC_PRIZES = Object.freeze([
  // #1 = all three SHINY fusion skins (owner 17.11 17:33, DECISIONS.md:2284, «шайни ... самая топ награда за лидерборд»).
  Object.freeze({ id: 'b1', from: 1, to: 1, reward: Object.freeze({ shinySet: Object.freeze({ forms: 3 }) }) }),
  Object.freeze({ id: 'top10', from: 1, to: 10, reward: Object.freeze({ megaStone: Object.freeze({ tone: 'universal', quantity: 3 }) }) }),
  Object.freeze({ id: 'top50', from: 1, to: 50, reward: Object.freeze({ tickets: Object.freeze({ t1: 100 }) }) }),
  Object.freeze({ id: 'top100', from: 1, to: 100, reward: Object.freeze({ tickets: Object.freeze({ t1: 50 }) }) })
]);

// Leaderboard and claim-window numbers (AWAITING OWNER, values unchanged from the R6 DRAFT).
export const SC_BOARD_SIZE = 100;
export const SC_CLAIM_GRACE_DAYS = 7;   // default days after the event end during which claims stay open (env SC_FUSION_CLAIM_UNTIL overrides)
// Run score = kills * killPoints + level * levelPoints + floor(time_s / secondsPerPoint)
export const SC_SCORE_WEIGHTS = Object.freeze({ killPoints: 10, levelPoints: 20, secondsPerPoint: 60 });
