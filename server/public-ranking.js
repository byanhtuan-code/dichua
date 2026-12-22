import { ensureLinkSchema } from './pt-telegram.js';
import { ensureAvatarArt } from './avatar-art.js';

// Pinned to the base species with available Shiny Idle and portrait assets; parity-tested.
export const TRAINER_SHINY_SPECIES = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120, 121, 122, 123, 124, 125, 126, 127, 128, 129, 130, 131, 132, 133, 134, 135, 136, 137, 138, 139, 140, 141, 142, 143, 144, 145, 146, 147, 148, 149, 150, 151, 152, 153, 154, 155, 156, 157, 158, 159, 160, 161, 162, 163, 164, 165, 166, 167, 168, 169, 170, 171, 172, 173, 174, 175, 176, 177, 178, 179, 180, 181, 182, 183, 184, 185, 186, 187, 188, 189, 190, 191, 192, 193, 194, 195, 196, 197, 198, 199, 200, 201, 202, 203, 204, 205, 206, 207, 208, 209, 210, 211, 212, 213, 214, 215, 216, 217, 218, 219, 220, 221, 222, 223, 224, 225, 226, 227, 228, 229, 230, 231, 232, 233, 234, 235, 236, 237, 238, 239, 240, 241, 242, 243, 244, 245, 246, 247, 248, 249, 250, 251, 252, 253, 254, 255, 256, 257, 258, 259, 260, 261, 262, 263, 264, 265, 266, 267, 268, 269, 270, 271, 272, 273, 274, 275, 276, 277, 278, 279, 280, 281, 282, 283, 284, 285, 286, 287, 288, 289, 290, 291, 292, 293, 294, 295, 296, 297, 298, 299, 300, 301, 302, 303, 304, 305, 306, 307, 308, 309, 310, 311, 312, 313, 314, 315, 316, 317, 318, 319, 320, 321, 322, 323, 324, 325, 326, 327, 328, 329, 330, 331, 332, 333, 334, 335, 336, 337, 338, 339, 340, 341, 342, 343, 344, 345, 346, 347, 348, 349, 350, 351, 352, 353, 354, 355, 356, 357, 358, 359, 360, 361, 362, 363, 364, 365, 366, 367, 368, 369, 370, 371, 372, 373, 374, 375, 376, 377, 378, 379, 380, 381, 382, 383, 384, 385, 386, 387, 388, 389, 390, 391, 392, 393, 394, 395, 396, 397, 398, 399, 400, 401, 402, 403, 404, 405, 406, 407, 408, 409, 410, 411, 412, 413, 414, 415, 416, 417, 418, 419, 420, 421, 422, 423, 424, 425, 426, 427, 428, 429, 430, 431, 432, 433, 434, 435, 436, 437, 438, 439, 440, 441, 442, 443, 444, 445, 446, 447, 448, 449, 450, 451, 452, 453, 454, 455, 456, 457, 458, 459, 460, 461, 462, 463, 464, 465, 466, 467, 468, 469, 470, 471, 472, 473, 474, 475, 476, 477, 478, 479, 480, 481, 482, 483, 484, 485, 486, 487, 488, 489, 490, 491, 492, 493, 494, 495, 496, 497, 498, 499, 500, 501, 502, 503, 504, 505, 506, 507, 508, 509, 510, 511, 512, 513, 515, 517, 518, 519, 521, 524, 525, 526, 527, 528, 529, 530, 531, 532, 533, 534, 535, 536, 537, 539, 540, 541, 542, 543, 544, 545, 546, 547, 548, 549, 550, 551, 552, 553, 554, 555, 556, 557, 559, 560, 561, 562, 563, 566, 567, 568, 569, 570, 571, 572, 573, 574, 575, 576, 577, 578, 579, 580, 581, 582, 583, 584, 585, 586, 587, 589, 590, 594, 595, 596, 597, 598, 599, 600, 601, 602, 603, 604, 605, 606, 607, 608, 609, 610, 611, 612, 613, 614, 615, 617, 619, 620, 621, 622, 623, 624, 625, 627, 628, 629, 630, 631, 632, 633, 634, 635, 636, 637, 638, 639, 640, 641, 642, 643, 644, 645, 646, 647, 648, 649, 650, 651, 652, 653, 654, 655, 656, 657, 658, 659, 660, 661, 662, 663, 664, 665, 666, 667, 669, 670, 671, 672, 673, 674, 675, 676, 677, 678, 679, 680, 681, 682, 684, 685, 686, 687, 688, 689, 690, 691, 692, 693, 694, 695, 696, 697, 698, 699, 700, 701, 702, 703, 704, 705, 706, 707, 708, 709, 710, 711, 712, 713, 714, 715, 716, 717, 718, 719, 720, 721, 722, 723, 724, 725, 726, 727, 728, 729, 730, 731, 734, 736, 737, 738, 739, 740, 741, 742, 743, 744, 745, 746, 747, 748, 749, 750, 751, 752, 753, 754, 755, 757, 758, 759, 760, 761, 762, 763, 764, 766, 767, 768, 769, 770, 771, 772, 773, 774, 775, 776, 777, 778, 779, 780, 781, 782, 783, 784, 785, 786, 787, 788, 789, 790, 791, 792, 793, 794, 795, 796, 797, 798, 799, 800, 801, 802, 803, 804, 805, 806, 807, 808, 809, 810, 811, 812, 813, 814, 815, 816, 817, 818, 819, 821, 822, 823, 824, 825, 826, 827, 828, 829, 830, 831, 832, 833, 834, 835, 836, 840, 841, 842, 843, 844, 845, 846, 848, 849, 850, 851, 852, 853, 854, 855, 856, 857, 858, 859, 860, 861, 862, 863, 864, 867, 869, 871, 872, 873, 874, 875, 876, 877, 880, 881, 882, 883, 884, 885, 886, 887, 888, 889, 890, 891, 892, 894, 895, 897, 898, 899, 900, 901, 902, 903, 904, 905, 906, 907, 908, 909, 910, 911, 912, 913, 914, 915, 917, 918, 919, 920, 921, 922, 923, 924, 925, 926, 927, 928, 930, 932, 934, 935, 936, 937, 938, 939, 940, 941, 946, 951, 952, 953, 955, 957, 959, 960, 961, 963, 964, 965, 966, 967, 968, 969, 970, 971, 972, 974, 975, 976, 977, 978, 979, 980, 981, 982, 983, 984, 985, 987, 988, 989, 991, 992, 994, 995, 996, 997, 998, 1000, 1004, 1005, 1006, 1009, 1010, 1011, 1012, 1013, 1015, 1016, 1017, 1018, 1019, 1024]);
const trainerSpecies = new Set(TRAINER_SHINY_SPECIES);
const record = value => value && typeof value === 'object' && !Array.isArray(value);
const speciesKeys = value => record(value) ? Object.keys(value).filter(k => /^[1-9]\d*$/.test(k) && trainerSpecies.has(Number(k)) && record(value[k])) : [];
export function trainerPublicFields(save) {
  const s = record(save) ? save : {}, owned = record(s.owned) ? s.owned : {}, shiny = new Set(speciesKeys(s.shiny).filter(k => record(owned[k])));
  const n = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
  const profile = record(s.profile) ? s.profile : {};
  const seen = new Set();
  return {
    title: typeof profile.title === 'string' ? profile.title.replace(/[\x00-\x1f\x7f]/g, '').slice(0, 80) : '',
    favs: (Array.isArray(profile.favs) ? profile.favs : []).filter(f => {
      if (!record(f) || !Number.isSafeInteger(f.dex) || f.dex < 1 || f.dex > 1025 || !record(owned[f.dex]) || seen.has(f.dex)) return false;
      seen.add(f.dex); return true;
    }).slice(0, 3).map(f => ({ dex: f.dex, shiny: f.shiny === true && shiny.has(String(f.dex)) })),
    medals: record(s.ach) ? Object.entries(s.ach).filter(([k, v]) => /^[\w-]{1,80}$/.test(k) && n(v) > 0).length : 0,
    legends: record(s.legends) ? Object.entries(s.legends).filter(([k, v]) => /^[\w-]{1,80}$/.test(k) && n(v) > 0).length : 0,
    bosses: n(s.stats?.bossesTotal), shinySpecies: shiny.size
  };
}

// Top and own place share exactly one eligibility/count relation. No materialized counter or writes.
export function trainerShinySQL() {
  const ids = TRAINER_SHINY_SPECIES.join(',') || '0';
  return `WITH collections AS (
    SELECT p.account_id, p.nick, p.avatar_dex, p.avatar_shiny, p.frame, p.created_at,
      (SELECT COUNT(DISTINCT j.key) FROM json_each(CASE WHEN json_valid(s.save) THEN s.save ELSE '{}' END, '$.shiny') j
       WHERE json_type(CASE WHEN json_valid(s.save) THEN s.save ELSE '{}' END, '$.shiny') = 'object'
       AND j.type = 'object' AND CAST(j.key AS TEXT) = CAST(CAST(j.key AS INTEGER) AS TEXT)
       AND CAST(j.key AS INTEGER) IN (${ids})
       AND json_type(CASE WHEN json_valid(s.save) THEN s.save ELSE '{}' END, '$.owned."' || CAST(CAST(j.key AS INTEGER) AS TEXT) || '"') = 'object') AS shiny_species
    FROM players p JOIN saves s ON s.account_id = p.account_id
    WHERE p.banned = 0 AND ${linkedOut('p.account_id')}
  ), ranked AS (SELECT *, ROW_NUMBER() OVER (ORDER BY shiny_species DESC, created_at ASC, account_id ASC) AS rank FROM collections)`;
}
export async function trainerShinyBoard(db, account = null) {
  await ensureLinkSchema(db);
  const sql = trainerShinySQL();
  const rows = (await db.prepare(sql + ' SELECT * FROM ranked ORDER BY rank LIMIT 100').all()).results || [];
  const me = account ? await db.prepare(sql + ' SELECT * FROM ranked WHERE account_id = ?').bind(account).first() : null;
  const out = r => r ? { rank: r.rank, nick: r.nick, avatarDex: r.avatar_dex || 0, avatarShiny: !!r.avatar_shiny, frame: r.frame || '', shinySpecies: r.shiny_species } : null;
  return { rows: rows.map(out), me: out(me) };
}
// Shared public board contract. Hidden/suspect runs never enter public projections.
// 1.15.1: accounts archived by a Telegram/browser link (arch_…) and Google accounts linked to a Telegram anchor are no
// players of their own any more, so their rows stay in the database but leave every public board (needs account_links:
// GAME_SCHEMA creates it, and publicBoard/publicRank make sure of it for callers outside the game routes).
export const linkedOut = col => `substr(${col}, 1, 5) <> 'arch_' AND NOT EXISTS (SELECT 1 FROM account_links l WHERE l.google_id = ${col})`;
export const PUBLIC_BOARD_FROM = `FROM best_runs b JOIN players p ON p.account_id = b.account_id JOIN runs r ON r.id = b.run_id`;
export const PUBLIC_BOARD_WHERE = `b.scope = ? AND b.region = ? AND b.partner = ? AND p.banned = 0 AND r.flags = '' AND ${linkedOut('b.account_id')}`;
export async function publicBoard(db, scope, region, partner = 0, limit = 10) {
  const n = Math.max(1, Math.min(100, Math.trunc(limit) || 10));
  await ensureLinkSchema(db); await ensureAvatarArt(db);   // players.avatar_art also for the Discord callers.
  return (await db.prepare(`SELECT b.*, r.partner_dex, p.nick, p.avatar_dex, p.avatar_shiny, p.avatar_art, p.frame ${PUBLIC_BOARD_FROM}
    WHERE ${PUBLIC_BOARD_WHERE} ORDER BY b.time_s DESC, b.kills DESC, b.run_id ASC LIMIT ${n}`).bind(scope, region, partner).all()).results || [];
}
export async function publicRank(db, scope, region, account) {
  await ensureLinkSchema(db);
  const row = await db.prepare(`SELECT rank FROM (SELECT b.account_id, ROW_NUMBER() OVER (ORDER BY b.time_s DESC, b.kills DESC, b.run_id ASC) AS rank
    ${PUBLIC_BOARD_FROM} WHERE ${PUBLIC_BOARD_WHERE}) WHERE account_id = ?`).bind(scope, region, 0, account).first();
  return row?.rank || null;
}
