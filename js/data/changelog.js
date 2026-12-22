/* Patch notes ("What's new" > Patch notes): one entry per game version, newest first. Every text is a key of
 * js/data/lang-en-changelog.js. new / chg / fix list the bullets of the New, Changes and Fixes sections, one line each.
 * The newest entry opens once per device when its version is first seen in the menu (js/ui/changelog-ui.js). */
G.CHANGELOG = [
  // T133: prod skips 1.54, so its two lines are in the 1.55 entry. date: placeholder, INT sets the Moscow release day.
  { version: '1.55', date: '2026-12-18',
    chg: ['changelog.155.chg1', 'changelog.155.chg2'],
    fix: ['changelog.155.fix1'] },
  { version: '1.53', date: '2026-12-04',
    fix: ['changelog.153.fix1', 'changelog.153.fix2'] },
  { version: '1.52', date: '2026-12-04',
    new: ['changelog.152.new1'] },
  { version: '1.51', date: '2026-11-30',
    new: ['changelog.151.new1'] },
  { version: '1.50', date: '2026-11-27',
    new: ['changelog.150.new1', 'changelog.150.new2', 'changelog.150.new3', 'changelog.150.new4'],
    chg: ['changelog.150.chg1', 'changelog.150.chg2'],
    fix: ['changelog.150.fix1'] },
  // T104 (owner 25.11): the 1.49 note carries the Mega Stone gift. new1 (Daily rewards) follows T014 «Да, включаем»
  // for the 1.49 prod deploy; drop it here if the calendar stays off on prod. date: INT sets the Moscow release day.
  { version: '1.49', date: '2026-11-26',
    new: ['changelog.149.new1', 'changelog.149.new2'] },
  { version: '1.46', date: '2026-11-20',
    new: ['changelog.146.new1'],
    chg: ['changelog.146.chg1', 'changelog.146.chg2'],
    fix: ['changelog.146.fix1'] },
  { version: '1.45', date: '2026-11-18',
    new: ['changelog.145.new1'],
    chg: ['changelog.145.chg1'],
    fix: ['changelog.145.fix1'] },
  { version: '1.44', date: '2026-11-16',
    new: ['changelog.144.new1', 'changelog.144.new2'],
    chg: ['changelog.144.chg1', 'changelog.144.chg2', 'changelog.144.chg3', 'changelog.144.chg4', 'changelog.144.chg5'],
    fix: ['changelog.144.fix1', 'changelog.144.fix2', 'changelog.144.fix3'] },
  { version: '1.43', date: '2026-11-16',
    new: ['changelog.143.new1'],
    chg: ['changelog.143.chg1', 'changelog.143.chg2'],
    fix: ['changelog.143.fix1'] }
];
