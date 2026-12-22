/* Reviewed co-op Mega passive rows. The admission table in server/coop-passives.js mirrors these values. */
G.COOP_MEGA_PASSIVES = Object.freeze([
  Object.freeze({
    formKey: '6/f/0001', dex: 6, passiveId: 'mega-passive-6', kind: 'pulse-damage',
    nameKey: 'megaPassive.6.name', descKey: 'megaPassive.6.desc',
    tuning: Object.freeze({ pulseDamage: 0.12 }), types: Object.freeze(['fire'])
  }),
  Object.freeze({
    formKey: '94/f/0001', dex: 94, passiveId: 'mega-passive-94', kind: 'lifesteal',
    nameKey: 'megaPassive.94.name', descKey: 'megaPassive.94.desc',
    tuning: Object.freeze({ siphon: 0.03 }), types: Object.freeze([])
  }),
  Object.freeze({
    formKey: '150/f/0002', dex: 150, passiveId: 'mega-passive-150', kind: 'pulse-stun',
    nameKey: 'megaPassive.150.name', descKey: 'megaPassive.150.desc',
    tuning: Object.freeze({ pulseEvery: 6 }), types: Object.freeze([])
  }),
  // Area pressure: wide or quick coverage, weak against a single target.
  Object.freeze({
    formKey: '323/f/0001', dex: 323, passiveId: 'mega-passive-323', kind: 'wave-damage',
    nameKey: 'megaPassive.323.name', descKey: 'megaPassive.323.desc',
    tuning: Object.freeze({ waveDamage: 0.20 }), types: Object.freeze(['fire'])
  }),
  Object.freeze({
    formKey: '383/f/0001', dex: 383, passiveId: 'mega-passive-383', kind: 'wave-damage',
    nameKey: 'megaPassive.383.name', descKey: 'megaPassive.383.desc',
    tuning: Object.freeze({ waveDamage: 0.16 }), types: Object.freeze(['ground'])
  }),
  Object.freeze({
    formKey: '384/f/0001', dex: 384, passiveId: 'mega-passive-384', kind: 'wave-damage',
    nameKey: 'megaPassive.384.name', descKey: 'megaPassive.384.desc',
    tuning: Object.freeze({ waveDamage: 0.18 }), types: Object.freeze(['flying'])
  }),
  Object.freeze({
    formKey: '382/f/0001', dex: 382, passiveId: 'mega-passive-382', kind: 'wave-damage',
    nameKey: 'megaPassive.382.name', descKey: 'megaPassive.382.desc',
    tuning: Object.freeze({ waveDamage: 0.18 }), types: Object.freeze(['water'])
  }),
  Object.freeze({
    formKey: '362/f/0001', dex: 362, passiveId: 'mega-passive-362', kind: 'pulse-slow',
    nameKey: 'megaPassive.362.name', descKey: 'megaPassive.362.desc',
    tuning: Object.freeze({ pulseEvery: 2.5 }), types: Object.freeze([])
  }),
  Object.freeze({
    formKey: '310/f/0001', dex: 310, passiveId: 'mega-passive-310', kind: 'pulse-damage',
    nameKey: 'megaPassive.310.name', descKey: 'megaPassive.310.desc',
    tuning: Object.freeze({ pulseDamage: 0.10 }), types: Object.freeze(['electric'])
  }),
  Object.freeze({
    formKey: '229/f/0001', dex: 229, passiveId: 'mega-passive-229', kind: 'pulse-damage',
    nameKey: 'megaPassive.229.name', descKey: 'megaPassive.229.desc',
    tuning: Object.freeze({ pulseDamage: 0.10 }), types: Object.freeze(['fire'])
  }),
  // Boss breaker: every hit lands harder, no extra effect.
  Object.freeze({
    formKey: '248/f/0001', dex: 248, passiveId: 'mega-passive-248', kind: 'flat-damage',
    nameKey: 'megaPassive.248.name', descKey: 'megaPassive.248.desc',
    tuning: Object.freeze({ damageBonus: 0.12 }), types: Object.freeze([])
  }),
  Object.freeze({
    formKey: '530/f/0001', dex: 530, passiveId: 'mega-passive-530', kind: 'flat-damage',
    nameKey: 'megaPassive.530.name', descKey: 'megaPassive.530.desc',
    tuning: Object.freeze({ damageBonus: 0.12 }), types: Object.freeze([])
  }),
  Object.freeze({
    formKey: '359/f/0001', dex: 359, passiveId: 'mega-passive-359', kind: 'flat-damage',
    nameKey: 'megaPassive.359.name', descKey: 'megaPassive.359.desc',
    tuning: Object.freeze({ damageBonus: 0.13 }), types: Object.freeze([])
  }),
  Object.freeze({
    formKey: '65/f/0001', dex: 65, passiveId: 'mega-passive-65', kind: 'flat-damage',
    nameKey: 'megaPassive.65.name', descKey: 'megaPassive.65.desc',
    tuning: Object.freeze({ damageBonus: 0.15 }), types: Object.freeze([])
  }),
  // Swift: the casts come back sooner, one multiplier at activation.
  Object.freeze({
    formKey: '142/f/0001', dex: 142, passiveId: 'mega-passive-142', kind: 'swift',
    nameKey: 'megaPassive.142.name', descKey: 'megaPassive.142.desc',
    tuning: Object.freeze({ cooldown: 0.10 }), types: Object.freeze([])
  }),
  Object.freeze({
    formKey: '381/f/0001', dex: 381, passiveId: 'mega-passive-381', kind: 'swift',
    nameKey: 'megaPassive.381.name', descKey: 'megaPassive.381.desc',
    tuning: Object.freeze({ cooldown: 0.12 }), types: Object.freeze([])
  }),
  Object.freeze({
    formKey: '428/f/0001', dex: 428, passiveId: 'mega-passive-428', kind: 'swift',
    nameKey: 'megaPassive.428.name', descKey: 'megaPassive.428.desc',
    tuning: Object.freeze({ cooldown: 0.10 }), types: Object.freeze([])
  }),
  // Sustain: health from damage or over time, never a resource.
  Object.freeze({
    formKey: '115/f/0001', dex: 115, passiveId: 'mega-passive-115', kind: 'lifesteal',
    nameKey: 'megaPassive.115.name', descKey: 'megaPassive.115.desc',
    tuning: Object.freeze({ siphon: 0.02 }), types: Object.freeze([])
  }),
  Object.freeze({
    formKey: '380/f/0001', dex: 380, passiveId: 'mega-passive-380', kind: 'lifesteal',
    nameKey: 'megaPassive.380.name', descKey: 'megaPassive.380.desc',
    tuning: Object.freeze({ siphon: 0.025 }), types: Object.freeze([])
  }),
  Object.freeze({
    formKey: '448/f/0001', dex: 448, passiveId: 'mega-passive-448', kind: 'lifesteal',
    nameKey: 'megaPassive.448.name', descKey: 'megaPassive.448.desc',
    tuning: Object.freeze({ siphon: 0.02 }), types: Object.freeze([])
  }),
  Object.freeze({
    formKey: '334/f/0001', dex: 334, passiveId: 'mega-passive-334', kind: 'regen',
    nameKey: 'megaPassive.334.name', descKey: 'megaPassive.334.desc',
    tuning: Object.freeze({ regenRate: 0.018 }), types: Object.freeze([])
  }),
  Object.freeze({
    formKey: '80/f/0002', dex: 80, passiveId: 'mega-passive-80', kind: 'regen',
    nameKey: 'megaPassive.80.name', descKey: 'megaPassive.80.desc',
    tuning: Object.freeze({ regenRate: 0.020 }), types: Object.freeze([])
  }),
  // Bulwark: the body takes less of every hit.
  Object.freeze({
    formKey: '208/f/0001', dex: 208, passiveId: 'mega-passive-208', kind: 'flat-resist',
    nameKey: 'megaPassive.208.name', descKey: 'megaPassive.208.desc',
    tuning: Object.freeze({ resist: 0.10 }), types: Object.freeze([])
  }),
  Object.freeze({
    formKey: '719/f/0001', dex: 719, passiveId: 'mega-passive-719', kind: 'flat-resist',
    nameKey: 'megaPassive.719.name', descKey: 'megaPassive.719.desc',
    tuning: Object.freeze({ resist: 0.12 }), types: Object.freeze([])
  }),
  Object.freeze({
    formKey: '303/f/0001', dex: 303, passiveId: 'mega-passive-303', kind: 'flat-resist',
    nameKey: 'megaPassive.303.name', descKey: 'megaPassive.303.desc',
    tuning: Object.freeze({ resist: 0.10 }), types: Object.freeze([])
  }),
  Object.freeze({
    formKey: '302/f/0001', dex: 302, passiveId: 'mega-passive-302', kind: 'flat-resist',
    nameKey: 'megaPassive.302.name', descKey: 'megaPassive.302.desc',
    tuning: Object.freeze({ resist: 0.08 }), types: Object.freeze([])
  }),
  // Controller: slows and stops the crowd, no damage of its own.
  Object.freeze({
    formKey: '354/f/0001', dex: 354, passiveId: 'mega-passive-354', kind: 'pulse-slow',
    nameKey: 'megaPassive.354.name', descKey: 'megaPassive.354.desc',
    tuning: Object.freeze({ pulseEvery: 2.0 }), types: Object.freeze([])
  }),
  Object.freeze({
    formKey: '282/f/0001', dex: 282, passiveId: 'mega-passive-282', kind: 'pulse-stun',
    nameKey: 'megaPassive.282.name', descKey: 'megaPassive.282.desc',
    tuning: Object.freeze({ pulseEvery: 5 }), types: Object.freeze([])
  }),
  Object.freeze({
    formKey: '475/f/0001', dex: 475, passiveId: 'mega-passive-475', kind: 'pulse-stun',
    nameKey: 'megaPassive.475.name', descKey: 'megaPassive.475.desc',
    tuning: Object.freeze({ pulseEvery: 6 }), types: Object.freeze([])
  })
]);
