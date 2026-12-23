// Matches for the part of the trailer that shows the game as it is played:
// set up here, stored as worlds, then opened in the ordinary game by play.mjs.

import { all, city, clear, level, march, plant, thicket } from './shots.js';

const NAMES = ['Mossjaw', 'Thornback', 'Ambereye', 'Dewdrop', 'Rootgnaw', 'Silkstep', 'Barkhide', 'Nightwing'];
const colors = [1, 0, 3, 5, 2, 7, 4, 6];
const players = (n, team = (i) => i) => Array.from({ length: n }, (_, i) => ({ faction: i % 4, color: colors[i], team: team(i), name: NAMES[i] }));

/** Room for everybody, out of sight. */
const homes = (s, owner, x, y, n) => { for (let i = 0; i < n; i++) s.building('BroodCell', owner, x + (i % 5) * 2, y + Math.floor(i / 5) * 2); };

export default {
  /** A colony in full swing. */
  colony: {
    world: { seed: 3, map: 0, size: 96, start: [1460, 1125, 640, 385], clock: 1184, players: players(2) }, before: 4,
    dress: (s, k) => {
      s.c = city(s, k, 0, 48, 50);
      thicket(s, k, { x: 48, y: 50, r0: 15, r1: 24, share: 0.5, seed: 12, keep: (x, y) => Math.abs(x - 48.5) > 3 || y > 50 });
      plant(s, 'ResinBead', [[35, 30, 0], [36, 31, 0], [37, 30, 0], [36, 29, 0], [38, 31, 0]]);
      homes(s, 0, 6, 6, 20); homes(s, 1, 78, 78, 6); s.block('Biter', 1, 84, 74, 270, 8, 4, 1);
      s.block('Spitter', 0, 44, 44.5, 270, 16, 8, 0.8); s.block('Pincer', 0, 53, 44.5, 270, 16, 8, 0.8);
    },
    action: (s) => { march(s, 0, s.c.t); march(s, 0, s.c.u); s.c.g.forEach((u, i) => s.move(0, [u], 38 + (i * 7) % 21, 40 + (i * 11) % 20, { attack: false })); },
  },
  /** A swarm at the walls. */
  front: {
    world: { seed: 5, map: 0, size: 96, start: [820, 1410, 965, 530], clock: 1912, players: players(2) }, before: 3.2,
    dress: (s, k) => {
      clear(s, 26); level(s, 22, 1.7);
      for (let x = 32; x <= 64; x++) if (Math.abs(x - 48) > 1) s.building([36, 42, 54, 60].includes(x) ? 'StingTower' : 'GritWall', 1, x, 50);
      s.building('GritGate', 1, 47, 50);
      for (const [kind, x, y] of [['Spire', 46, 57], ['BeetleRun', 39, 54], ['ChitinForge', 54, 54], ['MandiblePit', 60, 55], ['BroodCell', 35, 53], ['BroodCell', 35, 56], ['Nectary', 43, 54], ['SpitterGallery', 40, 59]]) s.building(kind, 1, x, y);
      homes(s, 1, 76, 76, 20); homes(s, 0, 6, 6, 20);
      s.block('Spitter', 1, 48, 52.4, 270, 48, 24, 0.85, { stance: 'StandGround' });
      s.k = [...s.block('StagKnight', 1, 48, 47.6, 270, 36, 18, 1.1), ...s.block('Hercules', 1, 48, 49.0, 270, 8, 8, 1.7)];
      s.r = [...s.block('Biter', 0, 48, 42.6, 90, 132, 26, 0.85), ...s.block('BulletAnt', 0, 48, 37.6, 90, 44, 22, 1.0), ...s.block('Spitter', 0, 48, 34.8, 90, 40, 20, 0.85), ...s.block('Roller', 0, 48, 39.4, 90, 4, 4, 5)];
      thicket(s, k, { r0: 24, r1: 30, share: 0.5, seed: 18 });
    },
    action: (s) => { all(s, 0, 0, 9, { attack: true }); all(s, 1, 0, -5, { attack: true }); },
  },
  /** Eight colonies around one battlefield. */
  eight: {
    world: { seed: 21, map: 0, size: 144, start: [1230, 870, 1015, 460], clock: 2466, players: players(8) }, before: 6,
    dress: (s, k) => {
      clear(s, 24, 72, 72); level(s, 20, 1.8, 72, 72);
      const guards = ['Biter', 'StagKnight', 'Hornet', 'OrchidMantis'];
      s.c = Array.from({ length: 8 }, (_, i) => {
        const a = (i + 0.5) / 8 * Math.PI * 2, x = Math.round(72 + Math.cos(a) * 49), y = Math.round(72 + Math.sin(a) * 49);
        level(s, 13, 1.7, x, y, 6);
        const c = city(s, k, i, x, y, { r: 10, walls: false, seed: 3 + i, guards: guards[i % 4] });
        homes(s, i, i % 2 ? 4 + Math.floor(i / 2) * 36 : 14 + Math.floor(i / 2) * 32, i % 2 ? 2 : 134, 15);
        const face = a * 180 / Math.PI + 180;
        const at = (d) => [72 + Math.cos(a) * d, 72 + Math.sin(a) * d];
        for (const [kind, d, n, files, gap] of [[guards[i % 4], 8.5, 14, 7, 1.0], ['Biter', 10.5, 21, 7, 0.86], [['BulletAnt', 'Hercules', 'Courser', 'Pincer'][i % 4], 13.5, i % 4 === 1 ? 5 : 12, i % 4 === 1 ? 5 : 6, i % 4 === 1 ? 1.5 : 0.9], ['Spitter', 16, 12, 6, 0.86]]) s.block(kind, i, ...at(d), face, n, files, gap, { loose: 0.25 });
        return c;
      });
    },
    action: (s) => {
      s.c.forEach((c, i) => { march(s, i, c.t); march(s, i, c.u); });
      s.units().forEach(([id, , o, x, y]) => { const d = Math.hypot(x - 72, y - 72); if (d < 22) s.move(o, [id], 72 + (x - 72) * 0.12, 72 + (y - 72) * 0.12, { attack: true }); });
    },
  },
};
