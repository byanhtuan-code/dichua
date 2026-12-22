/* Move catalog. Behaviors are implemented in systems/combat.js: projectile shots, melee arcs, piercing beams, orbiting orbs, radial nova, continuous aura, stacking buffs, returning boomerangs, jumping chains, ground mines, telegraphed meteors, turrets, dashes, trails and cones. Prototype slots attack automatically. G.Icons builds type/family emblems. Shared level-up ladders apply multiplicative stat modifiers or additive count/pierce/stack increases. */
(() => {
  const LADDERS = {
    projectile: [
      { t: G.L('text.088d2af45a'),                  m: { count: 1, spread: 1.4 } },
      { t: G.L('text.1b947b79c3'),                     m: { dmg: 1.45 } },
      { t: G.L('text.39dc82620e'),                  m: { cd: 0.75 } },
      { t: G.L('text.87ab943b83'),   m: { count: 1, pierce: 1, spread: 1.2 } }
    ],
    melee: [
      { t: G.L('text.f7c46344bb'),                     m: { dmg: 1.40 } },
      { t: G.L('text.4e6df436ef'),                  m: { radius: 1.25 } },
      { t: G.L('text.39dc82620e'),                  m: { cd: 0.75 } },
      { t: G.L('text.1f8fd4de84'),    m: { arc: 9, dmg: 1.50 } }
    ],
    beam: [
      { t: G.L('text.1b947b79c3'),                     m: { dmg: 1.45 } },
      { t: G.L('text.ff0b643c63'),         m: { radius: 1.30, width: 1.30 } },
      { t: G.L('text.39dc82620e'),                  m: { cd: 0.75 } },
      { t: G.L('text.2cf9468798'),                     m: { dmg: 1.50 } }
    ],
    orbit: [
      { t: G.L('text.aa773647eb'),                       m: { count: 1 } },
      { t: G.L('text.b008e2a7da'),                     m: { dmg: 1.55 } },
      { t: G.L('text.bc16fa89a4'),  m: { radius: 1.25, speed: 1.35 } },
      { t: G.L('text.1e6a8097eb'),           m: { count: 1, dmg: 1.55 } }
    ],
    nova: [
      { t: G.L('text.58ece7366f'),                m: { count: 4 } },
      { t: G.L('text.f7c46344bb'),                     m: { dmg: 1.40 } },
      { t: G.L('text.39dc82620e'),                  m: { cd: 0.75 } },
      { t: G.L('text.72ac1852cd'), m: { count: 4, pierce: 1 } }
    ],
    aura: [
      { t: G.L('text.1dcf218afc'),                    m: { radius: 1.30 } },
      { t: G.L('text.1b947b79c3'),                     m: { dmg: 1.45 } },
      { t: G.L('text.6ca961e9eb'),    m: { cd: 0.70 } },
      { t: G.L('text.0819143c38'),        m: { radius: 1.30, dmg: 1.50 } }
    ],
    boomerang: [
      { t: G.L('text.a136ec8c75'),                    m: { count: 1 } },
      { t: G.L('text.1b947b79c3'),                     m: { dmg: 1.45 } },
      { t: G.L('text.020da55282'),                  m: { radius: 1.30 } },
      { t: G.L('text.b46d49cdeb'),        m: { count: 1, dmg: 1.40 } }
    ],
    chain: [
      { t: G.L('text.52d9e0b15c'),                     m: { count: 2 } },
      { t: G.L('text.1b947b79c3'),                     m: { dmg: 1.45 } },
      { t: G.L('text.39dc82620e'),                  m: { cd: 0.75 } },
      { t: G.L('text.1fec8fe394'),         m: { count: 2, dmg: 1.40 } }
    ],
    mine: [
      { t: G.L('text.d3da98f7cb'),                       m: { count: 1 } },
      { t: G.L('text.2cf9468798'),                     m: { dmg: 1.50 } },
      { t: G.L('text.2159b48828'),       m: { radius: 1.30 } },
      { t: G.L('text.0f817d28de'),        m: { count: 1, cd: 0.75 } }
    ],
    meteor: [
      { t: G.L('text.d1284cf0d1'),                    m: { count: 1 } },
      { t: G.L('text.1b947b79c3'),                     m: { dmg: 1.45 } },
      { t: G.L('text.1dcf218afc'),                    m: { radius: 1.30 } },
      { t: G.L('text.d14d01a50d'),    m: { count: 2, cd: 0.80 } }
    ],
    turret: [
      { t: G.L('text.2cf9468798'),                     m: { dmg: 1.50 } },
      { t: G.L('text.6efe1cde22'),     m: { rate: 0.74 } },
      { t: G.L('text.7db4b9d654'),                   m: { count: 1 } },
      { t: G.L('text.e385bd32de'),     m: { dur: 1.50, dmg: 1.40 } }
    ],
    dash: [
      { t: G.L('text.f7c46344bb'),                     m: { dmg: 1.40 } },
      { t: G.L('text.fef6821f31'),                m: { radius: 1.30 } },
      { t: G.L('text.39dc82620e'),                  m: { cd: 0.75 } },
      { t: G.L('text.2971075be5'),         m: { dmg: 1.60, width: 1.40 } }
    ],
    trail: [
      { t: G.L('text.f7c46344bb'),                     m: { dmg: 1.40 } },
      { t: G.L('text.990a4364fb'),                 m: { dur: 1.40 } },
      { t: G.L('text.8f90983811'),    m: { radius: 1.30 } },
      { t: G.L('text.284ea26048'),        m: { dmg: 1.50, radius: 1.30 } }
    ],
    cone: [
      { t: G.L('text.cc176e6360'),                   m: { count: 3 } },
      { t: G.L('text.f7c46344bb'),                     m: { dmg: 1.40 } },
      { t: G.L('text.020da55282'),                  m: { life: 1.30 } },
      { t: G.L('text.1d384e99d6'),  m: { count: 3, pierce: 1 } }
    ],
    buff: [
      { t: G.L('text.3cb5600c99'),         m: { stacks: 1 } },
      { t: G.L('text.567840090a'),                 m: { amount: 1.40 } },
      { t: G.L('text.c96c2bbd08'),                 m: { dur: 1.50 } },
      { t: G.L('text.856d6eefbb'), m: { stacks: 1, amount: 1.40 } }
    ]
  };

  const RAW = [
    // Normal moves shared by every learnset.
    { id: 'tackle', name: G.L('text.60d14b464e'), type: 'normal', kind: 'melee',
      desc: G.L('text.d892eb316e'),
      cd: 0.50, dmg: 13, radius: 48, arc: 1.7, knock: 90 },

    { id: 'quick-attack', name: G.L('text.efdb66cbf0'), type: 'normal', kind: 'dash',
      desc: G.L('text.3b4192e413'),
      cd: 0.75, dmg: 20, radius: 110, width: 34, knock: 40 },

    { id: 'swords-dance', name: G.L('text.58a4761cc2'), type: 'normal', kind: 'buff',
      desc: G.L('text.f42a3e55f7'),
      cd: 0.85, stat: 'atk', amount: 0.13, dur: 7, stacks: 5 },

    { id: 'agility', name: G.L('text.0be37caa8f'), type: 'normal', kind: 'buff',
      desc: G.L('text.d674be8216'),
      cd: 0.85, stat: 'spd', amount: 0.10, dur: 7, stacks: 5 },

    { id: 'harden', name: G.L('text.ef1acb37ad'), type: 'normal', kind: 'buff',
      desc: G.L('text.55f9715971'),
      cd: 0.85, stat: 'def', amount: 0.07, dur: 7, stacks: 5 },

    // Fire moves.
    { id: 'ember', name: G.L('text.7bd9c902f5'), type: 'fire', kind: 'projectile',
      desc: G.L('text.609e566cd0'),
      cd: 0.52, dmg: 18, speed: 310, count: 1, spread: 0.12, pierce: 0, life: 1.6, size: 7, burn: 1 },

    { id: 'flamethrower', name: G.L('text.aa3b3a36cb'), type: 'fire', kind: 'cone',
      desc: G.L('text.94f1083be7'),
      cd: 0.70, dmg: 7, count: 7, arc: 0.9, speed: 380, life: 0.42, size: 6, pierce: 1, burn: 1 },

    { id: 'fire-spin', name: G.L('text.953158c565'), type: 'fire', kind: 'orbit',
      desc: G.L('text.320802a767'),
      cd: 0.30, dmg: 14, count: 3, radius: 62, speed: 2.4, size: 9, burn: 1 },

    { id: 'heat-wave', name: G.L('text.82809b7f53'), type: 'fire', kind: 'nova',
      desc: G.L('text.86228dcfd7'),
      cd: 1.25, dmg: 13, speed: 250, count: 10, pierce: 1, life: 1.1, size: 7, burn: 1 },

    // Water moves.
    { id: 'water-gun', name: G.L('text.2f9ea2a5c1'), type: 'water', kind: 'projectile',
      desc: G.L('text.7a6f708190'),
      cd: 0.44, dmg: 14, speed: 350, count: 1, spread: 0.10, pierce: 1, life: 1.5, size: 6 },

    { id: 'bubble', name: G.L('text.b41bd1cade'), type: 'water', kind: 'nova',
      desc: G.L('text.493d5b7a65'),
      cd: 1.00, dmg: 9, speed: 210, count: 8, pierce: 0, life: 1.3, size: 8, slow: 0.45 },

    { id: 'hydro-pump', name: G.L('text.cfe3545166'), type: 'water', kind: 'beam',
      desc: G.L('text.34cd4dec77'),
      cd: 1.50, dmg: 29, radius: 250, width: 30 },

    { id: 'aqua-ring', name: G.L('text.fa91de8199'), type: 'water', kind: 'buff',
      desc: G.L('text.3be1327fb3'),
      cd: 0.90, stat: 'regen', amount: 1.6, dur: 8, stacks: 4 },

    // Grass moves.
    { id: 'vine-whip', name: G.L('text.3642ce530e'), type: 'grass', kind: 'melee',
      desc: G.L('text.0a8f5255b0'),
      cd: 0.62, dmg: 16, radius: 68, arc: 1.3, knock: 60 },

    { id: 'razor-leaf', name: G.L('text.f735a99aa6'), type: 'grass', kind: 'boomerang',
      desc: G.L('text.63cef0215d'),
      cd: 0.90, dmg: 10, speed: 330, count: 2, spread: 0.5, radius: 210, size: 6 },

    { id: 'leaf-storm', name: G.L('text.8256113705'), type: 'grass', kind: 'orbit',
      desc: G.L('text.9be3043aeb'),
      cd: 0.26, dmg: 14, count: 4, radius: 74, speed: 2.6, size: 8 },

    // Keep the existing move ID for saved-run compatibility after removing its former healing behavior.
    { id: 'giga-drain', name: G.L('text.c278c4a985'), type: 'grass', kind: 'aura',
      desc: G.L('text.c1bc41c42c'),
      cd: 0.55, dmg: 9, radius: 76 },

    // Electric moves.
    { id: 'thunder-shock', name: G.L('text.dae8900a8a'), type: 'electric', kind: 'projectile',
      desc: G.L('text.35e25ef671'),
      cd: 0.40, dmg: 13, speed: 480, count: 1, spread: 0.08, pierce: 2, life: 1.1, size: 5 },

    { id: 'discharge', name: G.L('text.dd41f7be1f'), type: 'electric', kind: 'aura',
      desc: G.L('text.9ca34e3822'),
      cd: 0.45, dmg: 8, radius: 70 },

    { id: 'thunderbolt', name: G.L('text.08a2ec75f5'), type: 'electric', kind: 'chain',
      desc: G.L('text.2fbf828307'),
      cd: 0.95, dmg: 21, count: 4, radius: 140 },

    // Psychic moves.
    // Existing balance reduces damage and target tracking for these attacks.
    { id: 'confusion', name: G.L('text.fae92925aa'), type: 'psychic', kind: 'projectile',
      desc: G.L('text.c3921abfe4'),
      cd: 0.58, dmg: 13, speed: 280, count: 1, spread: 0.1, pierce: 0, life: 2.2, size: 8, homing: 2.0 },

    { id: 'psybeam', name: G.L('text.96c017936b'), type: 'psychic', kind: 'beam',
      desc: G.L('text.32fd563ac8'),
      cd: 1.15, dmg: 17, radius: 215, width: 40 },

    { id: 'psychic', name: G.L('text.3c23e2670b'), type: 'psychic', kind: 'nova',
      desc: G.L('text.d238c64dfd'),
      cd: 1.35, dmg: 10, speed: 230, count: 12, pierce: 1, life: 1.6, size: 7, homing: 1.0 },

    // Secondary types.
    { id: 'sludge', name: G.L('text.84377c167d'), type: 'poison', kind: 'projectile',
      desc: G.L('text.84ffa247e8'),
      cd: 0.60, dmg: 17, speed: 290, count: 1, spread: 0.12, pierce: 0, life: 1.5, size: 8, poison: 1 },

    { id: 'mud-shot', name: G.L('text.2da600af78'), type: 'ground', kind: 'nova',
      desc: G.L('text.0987ec0827'),
      cd: 1.10, dmg: 11, speed: 200, count: 7, pierce: 0, life: 1.0, size: 9, slow: 0.4 },

    { id: 'gust', name: G.L('text.bea627f8ee'), type: 'flying', kind: 'orbit',
      desc: G.L('text.3c9457fab1'),
      cd: 0.26, dmg: 13, count: 3, radius: 72, speed: 2.8, size: 8, knock: 40 },

    { id: 'wing-attack', name: G.L('text.735938c6c2'), type: 'flying', kind: 'melee',
      desc: G.L('text.2e00ad056c'),
      cd: 0.55, dmg: 14, radius: 58, arc: 1.9, knock: 70 },

    // Additional Normal moves.
    { id: 'body-slam', name: G.L('text.0b3d0e5457'), type: 'normal', kind: 'melee',
      desc: G.L('text.45f0d50d29'),
      cd: 0.95, dmg: 30, radius: 46, arc: 2.2, knock: 140 },

    { id: 'hyper-voice', name: G.L('text.6269cac8f6'), type: 'normal', kind: 'nova',
      desc: G.L('text.4e5d0016d0'),
      cd: 1.15, dmg: 12, speed: 260, count: 9, pierce: 1, life: 0.9, size: 7 },

    // Additional Poison moves.
    { id: 'poison-sting', name: G.L('text.0dd6a0d501'), type: 'poison', kind: 'projectile',
      desc: G.L('text.63f2c24a61'),
      cd: 0.34, dmg: 8, speed: 420, count: 1, spread: 0.08, pierce: 0, life: 1.0, size: 4, poison: 1 },

    { id: 'toxic', name: G.L('text.32b2bbfa1f'), type: 'poison', kind: 'trail',
      desc: G.L('text.9e99b07bd2'),
      cd: 0.3, dmg: 6, radius: 26, dur: 3, poison: 1 },

    // Additional Ground moves.
    { id: 'bulldoze', name: G.L('text.792f9da555'), type: 'ground', kind: 'aura',
      desc: G.L('text.0006f78f8f'),
      cd: 0.7, dmg: 11, radius: 80, slow: 0.35 },

    // Bug moves.
    { id: 'bug-bite', name: G.L('text.c15457f8af'), type: 'bug', kind: 'melee',
      desc: G.L('text.63a78996c5'),
      cd: 0.42, dmg: 11, radius: 44, arc: 1.6, knock: 40 },

    { id: 'string-shot', name: G.L('text.c9828d045d'), type: 'bug', kind: 'mine',
      desc: G.L('text.0630fb7c95'),
      cd: 1.1, dmg: 14, count: 2, radius: 56, dur: 7, slow: 0.6 },

    { id: 'bug-buzz', name: G.L('text.c386014fcc'), type: 'bug', kind: 'aura',
      desc: G.L('text.9ec3842730'),
      cd: 0.45, dmg: 8, radius: 66 },

    // Rock moves.
    { id: 'rock-throw', name: G.L('text.4c0aa47fb0'), type: 'rock', kind: 'projectile',
      desc: G.L('text.e3db7178b0'),
      cd: 0.7, dmg: 24, speed: 260, count: 1, spread: 0.12, pierce: 0, life: 1.4, size: 9, knock: 90 },

    { id: 'rock-slide', name: G.L('text.6047ac1d65'), type: 'rock', kind: 'meteor',
      desc: G.L('text.2798d94196'),
      cd: 1.3, dmg: 21, count: 3, radius: 46, knock: 50 },     // Existing damage reduction avoids an outlier relative to other moves.

    // Ice moves.
    { id: 'ice-beam', name: G.L('text.580dad2aeb'), type: 'ice', kind: 'beam',
      desc: G.L('text.34f784b778'),
      cd: 1.1, dmg: 20, radius: 220, width: 30, slow: 0.7 },

    { id: 'powder-snow', name: G.L('text.96f4d6c2ea'), type: 'ice', kind: 'aura',
      desc: G.L('text.c669aaab04'),
      cd: 0.55, dmg: 8, radius: 76, slow: 0.45 },

    // Fighting moves.
    { id: 'karate-chop', name: G.L('text.fb76824482'), type: 'fighting', kind: 'melee',
      desc: G.L('text.c087e38b4d'),
      cd: 0.5, dmg: 18, radius: 50, arc: 1.2, knock: 110 },

    { id: 'aura-sphere', name: G.L('text.f9c491d915'), type: 'fighting', kind: 'projectile',
      desc: G.L('text.677a327a3c'),
      cd: 0.62, dmg: 17, speed: 300, count: 1, spread: 0.1, pierce: 0, life: 2.0, size: 8, homing: 4 },

    // Ghost moves.
    { id: 'lick', name: G.L('text.d4688a974b'), type: 'ghost', kind: 'melee',
      desc: G.L('text.b924535e7f'),
      cd: 0.48, dmg: 12, radius: 48, arc: 1.8, slow: 0.4 },

    { id: 'shadow-ball', name: G.L('text.6e4ee04995'), type: 'ghost', kind: 'projectile',
      desc: G.L('text.07a9d0f21f'),
      cd: 0.66, dmg: 19, speed: 280, count: 1, spread: 0.1, pierce: 2, life: 1.6, size: 9 },

    // Dragon moves.
    { id: 'dragon-rage', name: G.L('text.d930050b14'), type: 'dragon', kind: 'beam',
      desc: G.L('text.abec2beceb'),
      cd: 1.0, dmg: 24, radius: 230, width: 34 },

    { id: 'dragon-dance', name: G.L('text.2be685f10f'), type: 'dragon', kind: 'buff',
      desc: G.L('text.beac34c050'),
      cd: 0.7, stat: 'atk', amount: 0.11, dur: 7, stacks: 5 },

    // Fairy moves.
    { id: 'fairy-wind', name: G.L('text.3a456714c6'), type: 'fairy', kind: 'nova',
      desc: G.L('text.f1541151d2'),
      cd: 1.0, dmg: 11, speed: 230, count: 10, pierce: 0, life: 1.2, size: 7 },

    { id: 'dazzling-gleam', name: G.L('text.ce55ce697e'), type: 'fairy', kind: 'aura',
      desc: G.L('text.51e0a1683e'),
      cd: 0.5, dmg: 9, radius: 72 },

    // Steel moves.
    { id: 'metal-claw', name: G.L('text.7ef679f67c'), type: 'steel', kind: 'melee',
      desc: G.L('text.af324a2155'),
      cd: 0.5, dmg: 15, radius: 50, arc: 1.6, knock: 60 },

    { id: 'flash-cannon', name: G.L('text.ec47e7a7fe'), type: 'steel', kind: 'beam',
      desc: G.L('text.1b4c91331d'),
      cd: 1.05, dmg: 23, radius: 220, width: 30 },

    // Dark moves.
    { id: 'bite', name: G.L('text.fc8e368056'), type: 'dark', kind: 'melee',
      desc: G.L('text.420be5bfb3'),
      cd: 0.45, dmg: 14, radius: 46, arc: 1.5, knock: 70 },

    { id: 'dark-pulse', name: G.L('text.4c2db42950'), type: 'dark', kind: 'nova',
      desc: G.L('text.92b1cc4f25'),
      cd: 1.15, dmg: 14, speed: 240, count: 10, pierce: 1, life: 1.1, size: 8 },

    { id: 'night-shade', name: G.L('text.d5fc267347'), type: 'dark', kind: 'aura',
      desc: G.L('text.cededb6488'),
      cd: 0.5, dmg: 9, radius: 72 },

    // Additional move behaviors using the same visual families.
    { id: 'bonemerang', name: G.L('text.80e5c0c752'), type: 'ground', kind: 'boomerang',
      desc: G.L('text.f462bf4f81'),
      cd: 0.95, dmg: 16, speed: 300, count: 1, radius: 230, size: 8, knock: 40 },

    { id: 'psycho-cut', name: G.L('text.e25fb7bcd9'), type: 'psychic', kind: 'boomerang',
      desc: G.L('text.40af5f0d71'),
      cd: 0.8, dmg: 9, speed: 360, count: 2, spread: 0.6, radius: 200, size: 7 },

    { id: 'spikes', name: G.L('text.26521fa728'), type: 'ground', kind: 'mine',
      desc: G.L('text.72dab39711'),
      cd: 1.2, dmg: 18, count: 2, radius: 60, dur: 8 },

    { id: 'toxic-spikes', name: G.L('text.fbe545312e'), type: 'poison', kind: 'mine',
      desc: G.L('text.0b63a7fd62'),
      cd: 1.1, dmg: 11, count: 2, radius: 56, dur: 8, poison: 2 },

    { id: 'hail', name: G.L('text.7501dc8896'), type: 'ice', kind: 'meteor',
      desc: G.L('text.e6d00a4a9c'),
      cd: 1.2, dmg: 18, count: 4, radius: 40, slow: 0.4 },

    { id: 'meteor-mash', name: G.L('text.f69e5a7e08'), type: 'steel', kind: 'meteor',
      desc: G.L('text.2b46b4cf1d'),
      cd: 1.4, dmg: 34, count: 2, radius: 54, knock: 80 },

    { id: 'will-o-wisp', name: G.L('text.187415dbc6'), type: 'fire', kind: 'turret',
      desc: G.L('text.7562c168aa'),
      cd: 3.5, dmg: 15, rate: 0.55, dur: 6, count: 1, range: 300, speed: 300, size: 7, burn: 1 },

    { id: 'substitute', name: G.L('text.6a295f060b'), type: 'normal', kind: 'turret',
      desc: G.L('text.08c8a68630'),
      cd: 4.0, dmg: 14, rate: 0.4, dur: 6, count: 1, range: 280, speed: 320, size: 6 },

    { id: 'aerial-ace', name: G.L('text.116ef2d829'), type: 'flying', kind: 'dash',
      desc: G.L('text.67c9c43781'),
      cd: 0.75, dmg: 18, radius: 120, width: 40, knock: 60 },

    { id: 'flame-wheel', name: G.L('text.f06b2eee78'), type: 'fire', kind: 'trail',
      desc: G.L('text.15ace1d5fa'),
      cd: 0.28, dmg: 10, radius: 28, dur: 2.6, burn: 1 },

    { id: 'bubble-beam', name: G.L('text.06bbe5dd0b'), type: 'water', kind: 'cone',
      desc: G.L('text.c3ccbd6dc7'),
      cd: 0.65, dmg: 6, count: 7, arc: 1.0, speed: 340, life: 0.45, size: 6, slow: 0.3 },

    { id: 'hex', name: G.L('text.06e8f4c078'), type: 'ghost', kind: 'chain',
      desc: G.L('text.5495fa274c'),
      cd: 0.9, dmg: 17, count: 4, radius: 150, hex: 1.7 }
  ];

  const additionalMoves = [
    ["hyper-beam", "normal", "charge", "atk", { cd: 2.3, charge: 0.75, dmg: 61, radius: 290, width: 44 }],
    ["rapid-spin", "normal", "spin", "spd", { cd: 1.1, dmg: 10, count: 3, radius: 63 }],
    ["flame-charge", "fire", "dash", "spd", { cd: 0.85, dmg: 20, radius: 110, width: 36, burn: 1 }],
    ["whirlpool", "water", "vortex", "rgn", { cd: 2.6, dmg: 7, radius: 73, dur: 2.6, pull: 150 }],
    ["seed-bomb", "grass", "bounce", "atk", { cd: 0.66, dmg: 11, speed: 310, life: 1.6, size: 7, bounce: 3, count: 1, spread: 0 }],
    ["energy-ball", "grass", "homing", "rgn", { cd: 0.65, dmg: 20, speed: 270, life: 2, size: 8, homing: 5, count: 1, spread: 0 }],
    ["solar-beam", "grass", "charge", "cd", { cd: 2.4, charge: 0.85, dmg: 65, radius: 300, width: 40 }],
    ["thunder-wave", "electric", "stun", "atk", { cd: 1.7, dmg: 23, radius: 60, stun: 1 }],
    ["electro-ball", "electric", "bounce", "spd", { cd: 0.55, dmg: 9, speed: 350, life: 1.6, size: 7, bounce: 3, count: 1, spread: 0 }],
    ["extrasensory", "psychic", "shove", "def", { cd: 1.05, dmg: 14, radius: 92, knock: 330 }],
    ["mist-ball", "psychic", "homing", "cd", { cd: 0.6, dmg: 14, speed: 280, life: 2, size: 8, homing: 5, slow: 0.3, count: 1, spread: 0 }],
    ["acid-spray", "poison", "bounce", "rgn", { cd: 0.58, dmg: 7, speed: 300, life: 1.6, size: 7, bounce: 3, poison: 1, count: 1, spread: 0 }],
    ["sand-tomb", "ground", "vortex", "hp", { cd: 2.6, dmg: 8, radius: 72, dur: 2.6, pull: 140 }],
    ["magnitude", "ground", "quake", "atk", { cd: 1.2, dmg: 19, count: 6, radius: 30 }],
    ["whirlwind", "flying", "shove", "spd", { cd: 1.25, dmg: 16, radius: 94, knock: 360 }],
    ["air-slash", "flying", "homing", "cd", { cd: 0.62, dmg: 10, count: 2, spread: 0.35, speed: 320, life: 1.6, size: 7, homing: 4 }],
    ["signal-beam", "bug", "bounce", "atk", { cd: 0.66, dmg: 11, speed: 350, life: 1.6, size: 7, bounce: 3, count: 1, spread: 0 }],
    ["u-turn", "bug", "dash", "rgn", { cd: 0.66, dmg: 16, radius: 120, width: 36 }],
    ["rock-tomb", "rock", "stun", "hp", { cd: 1.8, dmg: 33, radius: 55, stun: 0.9 }],
    ["ancient-power", "rock", "orbit", "def", { cd: 0.3, dmg: 14, count: 3, radius: 70, speed: 2.4, size: 9 }],
    ["power-gem", "rock", "bounce", "atk", { cd: 0.6, dmg: 10, speed: 310, life: 1.6, size: 8, bounce: 3, count: 1, spread: 0 }],
    ["ice-shard", "ice", "homing", "cd", { cd: 0.28, dmg: 8, speed: 360, life: 1.5, size: 6, homing: 7, count: 1, spread: 0 }],
    ["freeze-dry", "ice", "stun", "atk", { cd: 1.4, dmg: 21, radius: 58, stun: 1 }],
    ["rolling-kick", "fighting", "spin", "spd", { cd: 1.05, dmg: 12, count: 3, radius: 60 }],
    ["vacuum-wave", "fighting", "shove", "def", { cd: 1.15, dmg: 18, radius: 88, knock: 320 }],
    ["dynamic-punch", "fighting", "stun", "atk", { cd: 1.8, dmg: 35, radius: 52, stun: 0.9 }],
    ["shadow-sneak", "ghost", "homing", "cd", { cd: 0.48, dmg: 15, speed: 290, life: 1.8, size: 7, homing: 6, count: 1, spread: 0 }],
    ["ominous-wind", "ghost", "vortex", "mag", { cd: 2.6, dmg: 8, radius: 73, dur: 2.6, pull: 140 }],
    ["dragon-breath", "dragon", "cone", "atk", { cd: 0.6, dmg: 6, count: 7, arc: 0.95, speed: 320, life: 0.5, size: 7, slow: 0.25 }],
    ["dragon-claw", "dragon", "melee", "atk", { cd: 0.5, dmg: 18, radius: 50, arc: 2, knock: 70 }],
    ["outrage", "dragon", "spin", "hp", { cd: 1.2, dmg: 13, count: 4, radius: 63 }],
    ["draining-kiss", "fairy", "homing", "rgn", { cd: 0.6, dmg: 14, speed: 270, life: 2, size: 7, homing: 5, drain: 1, count: 1, spread: 0 }],
    ["play-rough", "fairy", "melee", "atk", { cd: 0.58, dmg: 21, radius: 52, arc: 2, knock: 60 }],
    ["disarming-voice", "fairy", "shove", "def", { cd: 1.3, dmg: 17, radius: 96, knock: 300 }],
    ["mirror-shot", "steel", "bounce", "atk", { cd: 0.7, dmg: 11, speed: 350, life: 1.6, size: 7, bounce: 3, count: 1, spread: 0 }],
    ["gyro-ball", "steel", "spin", "def", { cd: 1.15, dmg: 13, count: 3, radius: 60 }],
    ["sucker-punch", "dark", "homing", "atk", { cd: 0.66, dmg: 21, speed: 320, life: 1.6, size: 7, homing: 6, count: 1, spread: 0 }],
    ["night-slash", "dark", "spin", "spd", { cd: 1.1, dmg: 12, count: 3, radius: 63 }],
  ];
  for (const [id, type, kind, , stats] of additionalMoves) {
    const key = 'moves38.' + id;
    RAW.push({ id, type, kind, ...stats, name: G.L(key + '.name'), desc: G.L(key + '.desc') });
  }

  const progressions = {
    homing: [
      { count: 1, spread: 1.25 },
      { dmg: 1.43 },
      { cd: 0.75 },
      { count: 1, dmg: 1.42 },
      { dmg: 1.78, count: 2, size: 1.3, spread: 1.2 },
    ],
    bounce: [
      { bounce: 1 },
      { dmg: 1.43 },
      { cd: 0.73 },
      { count: 1, bounce: 1, spread: 1.25 },
      { dmg: 1.75, bounce: 2, count: 1, spread: 1.3 },
    ],
    charge: [
      { dmg: 1.43 },
      { radius: 1.25, width: 1.25 },
      { charge: 0.65, cd: 0.8 },
      { dmg: 1.52 },
      { dmg: 1.78, width: 1.5, charge: 0.7 },
    ],
    spin: [
      { dmg: 1.42 },
      { radius: 1.23 },
      { count: 1 },
      { cd: 0.75, dmg: 1.28 },
      { dmg: 1.82, count: 1, radius: 1.2 },
    ],
    quake: [
      { count: 2 },
      { dmg: 1.4 },
      { radius: 1.2 },
      { cd: 0.73, count: 2 },
      { dmg: 1.8, count: 3, radius: 1.3 },
    ],
    vortex: [
      { dmg: 1.38 },
      { radius: 1.25 },
      { dur: 1.45 },
      { pull: 1.38, dmg: 1.38 },
      { dmg: 1.82, radius: 1.3, pull: 1.4 },
    ],
    shove: [
      { dmg: 1.42 },
      { radius: 1.25 },
      { cd: 0.77 },
      { knock: 1.45, dmg: 1.4 },
      { dmg: 1.8, radius: 1.25, knock: 1.45 },
    ],
    stun: [
      { dmg: 1.42 },
      { radius: 1.23 },
      { stun: 1.45 },
      { cd: 0.75, dmg: 1.28 },
      { dmg: 1.82, radius: 1.3, stun: 1.4 },
    ],
  };
  for (const [kind, levels] of Object.entries(progressions)) {
    LADDERS[kind] = levels.slice(0, -1).map((m, index) => ({
      t: G.L('moves38.ladder.' + kind + '.' + index), m
    }));
  }

  // Existing melee tuning increases damage by20% and reach/arc by25%.
  // Related player mitigation remains implemented in player.js.
  // Melee attacks require closer exposure than ranged attacks.
  for (const m of RAW) {
    if (m.kind !== 'melee') continue;
    m.dmg = Math.round(m.dmg * 1.2);
    m.radius = Math.round(m.radius * 1.25);
    if (m.arc) m.arc = Math.min(3, +(m.arc * 1.25).toFixed(2));
  }

  // Move pools by type; every species receives the normal pool.
  const POOL = {};
  for (const m of RAW) (POOL[m.type] = POOL[m.type] || []).push(m.id);

  const BY_ID = {};
  for (const m of RAW) {
    m.ups = LADDERS[m.kind];
    m.maxLvl = m.ups.length + 1;
    BY_ID[m.id] = m;
  }

  /* Moves available to this species from its types plus Normal. */
  function poolFor(mon) {
    const ids = new Set(POOL.normal);
    for (const t of mon.types) for (const id of (POOL[t] || [])) ids.add(id);
    return [...ids];
  }

  /* Numbers of an original moves12 entry, or of a new id that names the original one it continues (`native`). A new
     id keeps its own identity and text keys and only borrows the native move's numbers. */
  function originalNumbers(def, id, opts) {
    const source = def.native || id, move = G.Moves12Data.resolve(source, opts);
    if (source === id) return move;
    return { ...move, id, nameKey: def.nameKey, descKey: def.descKey, evoKey: def.evoKey,
      ...(opts && opts.evolved ? {} : { name: def.name }) };
  }
  /* Only an entry that asks for it resolves through Moves12Data: an explicitly original one, or one naming a native id. */
  const originalNumbered = def => !!(G.Moves12Data && (def.original || def.native));

  /* Create a run move instance from its definition with every ladder upgrade through the requested level applied. */
  function instance(id, lvl = 1) {
    const def = BY_ID[id];
    const s = Object.assign({}, def, { id, def, lvl, t: 0 });
    delete s.ups;
    if (originalNumbered(def)) {
      Object.assign(s,originalNumbers(def,id,{lvl}));delete s.ups;
      s.desc=G.Moves12Text(s.descKey,s);return s;
    }
    for (let i = 0; i < lvl - 1; i++) applyMods(s, def.ups[i].m);
    return s;
  }

  // How an upgrade step combines with a move's value: counts grow by addition, scaled fields multiply when the move
  // has them, and any other field takes the step's value.
  const ADDED = new Set(['count', 'pierce', 'stacks', 'bounce']);
  const SCALED = new Set(['dmg', 'amount', 'cd', 'dur', 'life', 'rate', 'charge', 'radius', 'width', 'arc', 'spread',
    'size', 'speed', 'pull', 'knock', 'stun']);

  function applyMods(s, m) {
    for (const k in m) {
      if (SCALED.has(k) && s[k] != null) s[k] *= m[k];
      else if (ADDED.has(k)) s[k] = (s[k] || 0) + m[k];
      else s[k] = m[k];
    }
  }

  /* Level up an existing move instance. */
  function levelUp(s) {
    if (s.lvl >= s.def.maxLvl) return false;
    if (originalNumbered(s.def)) {
      Object.assign(s,originalNumbers(s.def,s.id,{lvl:s.lvl+1,evolved:s.evolved}));delete s.ups;
      s.desc=G.Moves12Text(s.descKey,s);return true;
    }
    applyMods(s, s.def.ups[s.lvl - 1].m);
    s.lvl++;
    return true;
  }

  /* Description of the next upgrade shown on a level-up card. */
  function nextUpText(s) {
    return s.lvl >= s.def.maxLvl ? null : s.def.ups[s.lvl - 1].t;
  }

  /* Default starting move based on primary type when no explicit move exists. */
  const START = {
    fire: 'ember', water: 'water-gun', grass: 'vine-whip', electric: 'thunder-shock',
    psychic: 'confusion', poison: 'sludge', ground: 'mud-shot', flying: 'gust',
    bug: 'bug-bite', rock: 'rock-throw', ice: 'ice-beam', fighting: 'karate-chop',
    ghost: 'shadow-ball', dragon: 'dragon-rage', fairy: 'fairy-wind', steel: 'metal-claw',
    dark: 'bite', normal: 'tackle'
  };
  function startFor(mon) {
    if (mon.start && BY_ID[mon.start]) return mon.start;
    for (const t of mon.types) if (START[t]) return START[t];
    return 'tackle';
  }

  // Move evolutions.
  /* A max-level move can evolve after its required stat upgrade has been acquired during the run. It appears as a gold card. Buff moves do not evolve. */
  const NEED_NAME = { hp: G.L('text.f3bcd176b1'), atk: G.L('text.5a44f4cc37'), spd: G.L('text.d2e4c28a1d'), cd: G.L('text.f039761754'), def: G.L('text.3b757df763'),
                      rgn: G.L('text.772f39cdc8'), mag: G.L('text.0ef25ed531'), xp: G.L('text.9530928930') };
  const EVO = {
    'tackle': [G.L('text.c3449cff70'), 'hp'],             'quick-attack': [G.L('text.bc190d4c04'), 'spd'],
    'body-slam': [G.L('text.48c87babd2'), 'atk'],     'hyper-voice': [G.L('text.35112bfd50'), 'cd'],
    'ember': [G.L('text.734c86c149'), 'atk'],           'flamethrower': [G.L('text.97d928ef68'), 'cd'],
    'fire-spin': [G.L('text.e38be3dae7'), 'rgn'],   'heat-wave': [G.L('text.17e35e24e6'), 'hp'],
    'water-gun': [G.L('text.621b472fb6'), 'atk'],        'bubble': [G.L('text.3895894ce1'), 'spd'],
    'hydro-pump': [G.L('text.86a36c7b25'), 'atk'],     'vine-whip': [G.L('text.e5f029ae7d'), 'atk'],
    'razor-leaf': [G.L('text.c5a7c2b6f2'), 'cd'],     'leaf-storm': [G.L('text.44dbc9c05a'), 'rgn'],
    'giga-drain': [G.L('text.7b4f5bbdb5'), 'hp'],    'thunder-shock': [G.L('text.b483d05993'), 'atk'],
    'discharge': [G.L('text.6a90eb2f17'), 'def'], 'thunderbolt': [G.L('text.78b4702df6'), 'cd'],
    'confusion': [G.L('text.47b0c8ac70'), 'cd'],       'psybeam': [G.L('text.8b68a5d710'), 'atk'],
    'psychic': [G.L('text.9d7596c486'), 'mag'],      'sludge': [G.L('text.a86693f74a'), 'atk'],
    'poison-sting': [G.L('text.74a831aa3c'), 'spd'],  'toxic': [G.L('text.f581dd367e'), 'rgn'],
    'mud-shot': [G.L('text.8615b2cf06'), 'atk'],      'bulldoze': [G.L('text.99a1e913eb'), 'atk'],
    'gust': [G.L('text.b9a12907bd'), 'spd'],             'wing-attack': [G.L('text.33e8eeabaa'), 'atk'],
    'bug-bite': [G.L('text.2030adcb65'), 'atk'],         'string-shot': [G.L('text.aa3c39e0f8'), 'cd'],
    'bug-buzz': [G.L('text.725282931a'), 'rgn'],         'rock-throw': [G.L('text.9cea923469'), 'atk'],
    'rock-slide': [G.L('text.a7532dce5c'), 'cd'],    'ice-beam': [G.L('text.54be23c9b8'), 'atk'],
    'powder-snow': [G.L('text.3c9fdb3211'), 'spd'],  'karate-chop': [G.L('text.c5c6cd93fd'), 'atk'],
    'aura-sphere': [G.L('text.c78d33ebea'), 'cd'],   'lick': [G.L('text.56e5abb86a'), 'atk'],
    'shadow-ball': [G.L('text.22ebd75463'), 'cd'], 'dragon-rage': [G.L('text.d894ebd991'), 'atk'],
    'fairy-wind': [G.L('text.0a1f34049b'), 'atk'],   'dazzling-gleam': [G.L('text.22e1d6e45a'), 'rgn'],
    'metal-claw': [G.L('text.bdbc021f58'), 'atk'], 'flash-cannon': [G.L('text.a2947a3e9f'), 'def'],
    'bite': [G.L('text.7f3cd5466b'), 'atk'],             'dark-pulse': [G.L('text.d592d5e734'), 'spd'],
    'night-shade': [G.L('text.a4e9caee94'), 'rgn'],
    'bonemerang': [G.L('text.af2e069c81'), 'atk'],    'psycho-cut': [G.L('text.64db6d7eeb'), 'cd'],
    'spikes': [G.L('text.b8ba7e825c'), 'atk'],             'toxic-spikes': [G.L('text.fed3c7f043'), 'rgn'],
    'hail': [G.L('text.b265075a59'), 'cd'],                  'meteor-mash': [G.L('text.cc0a54bac5'), 'atk'],
    'will-o-wisp': [G.L('text.12bcb59b74'), 'cd'],       'substitute': [G.L('text.93951b96eb'), 'def'],
    'aerial-ace': [G.L('text.7bd0e57d85'), 'spd'],       'flame-wheel': [G.L('text.091c31edd0'), 'spd'],
    'bubble-beam': [G.L('text.a97b8bb610'), 'atk'],     'hex': [G.L('text.80eeb71262'), 'mag']
  };
  // Evolution gains depend on the move behavior.
  const EVO_MODS = {
    projectile: { t: G.L('text.96195e2e38'), m: { dmg: 1.8, count: 2, pierce: 2, size: 1.3, spread: 1.1 } },
    melee:      { t: G.L('text.48ba4975a2'), m: { dmg: 1.9, radius: 1.3, arc: 9 } },
    beam:       { t: G.L('text.3f0d93d94c'), m: { dmg: 1.8, width: 1.5, radius: 1.2, cd: 0.85 } },
    orbit:      { t: G.L('text.b3f6283955'), m: { count: 2, dmg: 1.7, radius: 1.15 } },
    nova:       { t: G.L('text.3a76bd7f57'), m: { count: 6, dmg: 1.6, pierce: 1 } },
    aura:       { t: G.L('text.7d2b570a58'), m: { dmg: 1.8, radius: 1.35 } },
    boomerang:  { t: G.L('text.08709d537f'), m: { dmg: 1.8, count: 1, radius: 1.2, size: 1.2 } },
    chain:      { t: G.L('text.7d50ece643'), m: { dmg: 1.7, count: 3, radius: 1.2 } },
    mine:       { t: G.L('text.80ff961405'), m: { dmg: 1.8, count: 2, radius: 1.25 } },
    meteor:     { t: G.L('text.1b4d9e12ec'), m: { dmg: 1.7, count: 2, radius: 1.2 } },
    turret:     { t: G.L('text.2f2080b902'), m: { dmg: 1.8, count: 1, rate: 0.8 } },
    dash:       { t: G.L('text.978c6956ef'), m: { dmg: 1.9, radius: 1.25, cd: 0.8 } },
    trail:      { t: G.L('text.9f24b1e281'), m: { dmg: 1.8, radius: 1.25, dur: 1.3 } },
    cone:       { t: G.L('text.9a4979b6a6'), m: { dmg: 1.7, count: 4, pierce: 1 } }
  };

  for (const [id, , , stat] of additionalMoves) {
    EVO[id] = [G.L('moves38.' + id + '.evo'), stat];
  }
  for (const [kind, levels] of Object.entries(progressions)) {
    EVO_MODS[kind] = { t: G.L('moves38.evolution.' + kind), m: levels[levels.length - 1] };
  }

  /* Return evolution name, required stat, description and readiness, or null. */
  function evoInfo(m, statsTaken) {
    const e = EVO[m.id];
    if (!e || m.evolved || m.lvl < m.def.maxLvl || !EVO_MODS[m.kind]) return null;
    const [name, needs] = e;
    return { name, needs, needName: NEED_NAME[needs], text: EVO_MODS[m.kind].t,
             ready: !!(statsTaken && statsTaken[needs]) };
  }

  /* Evolve an instance's name and power while retaining its type. */
  function evolve(m) {
    const e = EVO[m.id];
    if (!e || m.evolved) return false;
    if (originalNumbered(m.def)) {
      Object.assign(m,originalNumbers(m.def,m.id,{lvl:m.lvl,evolved:true}));delete m.ups;
      m.desc=G.Moves12Text(m.descKey,m);return true;
    }
    applyMods(m, EVO_MODS[m.kind].m);
    m.baseName = m.name;
    m.name = e[0];
    m.evolved = true;
    return true;
  }

  /* Register a reviewed pack before UI/Atlas initialization. Validate entries before mutation. */
  function registerPack(pack) {
    if (!pack || !Array.isArray(pack.moves) || !pack.moves.length) throw Error('Invalid move pack');
    const ids = new Set(), ladders = pack.ladders || {}, evos = pack.evolutions || {}, mods = pack.evolutionMods || {};
    for (const def of pack.moves) {
      const steps = ladders[def.kind] || LADDERS[def.kind];
      if (!def.id || ids.has(def.id) || BY_ID[def.id] || !POOL[def.type] || !Array.isArray(steps) || !steps.length || !evos[def.id] || !(mods[def.kind] || EVO_MODS[def.kind])) throw Error('Invalid or duplicate move pack entry: ' + def.id);
      if (ladders[def.kind] && LADDERS[def.kind] && JSON.stringify(ladders[def.kind]) !== JSON.stringify(LADDERS[def.kind])) throw Error('Pack cannot replace an existing ladder');
      if (mods[def.kind] && EVO_MODS[def.kind] && JSON.stringify(mods[def.kind]) !== JSON.stringify(EVO_MODS[def.kind])) throw Error('Pack cannot replace an existing evolution modifier');
      ids.add(def.id);
    }
    for (const def of pack.moves) {
      if (!LADDERS[def.kind]) LADDERS[def.kind] = ladders[def.kind];
      if (!EVO_MODS[def.kind]) EVO_MODS[def.kind] = mods[def.kind];
      EVO[def.id] = evos[def.id];
      // Only an entry that is explicitly original keeps the Moves12Data numbers; a new id is an ordinary catalog move.
      const m = { ...def, original: def.original === true, ups: LADDERS[def.kind], maxLvl: LADDERS[def.kind].length + 1 }; RAW.push(m); BY_ID[m.id] = m; POOL[m.type].push(m.id);
    }
  }

  G.Moves = { ALL: RAW, BY_ID, POOL, poolFor, instance, levelUp, nextUpText, startFor, registerPack,
              EVO, NEED_NAME, evoInfo, evolve };
})();
