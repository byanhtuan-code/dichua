// News articles, newest first. Each id is permanent: it keys the per-device read state.
// tag: 'new' | 'patch' | 'update'. date: YYYY-MM-DD. title and body are catalog keys (news.<id>.*), so every article is translated with the rest of the interface.
// title and body stay the plain texts the Discord feed exports. Optional rich fields for the in-game reader:
// headline: key of the title shown in the game (otherwise title). sum: key of the card summary (otherwise the first body paragraph). blocks: the article text, each block a paragraph key,
// { h: key } subheading, { ul: [keys] } list or { note: key, kind: 'info' | 'warn' } callout. Texts may use **bold** only.
// requires: name of a G flag; the article shows only while that flag is truthy (T024: the 1/3000 promise needs region pools ON).
// discord: false marks an article for the in-game reader only: the Discord feed export skips it.
G.NEWS = [
  { id: 'regular-banner-149', tag: 'new', date: '2026-11-26', discord: false, requires: 'MEGA_REGION_POOLS', headline: 'news.regular-banner-149.title', sum: 'news.regular-banner-149.body',
    title: 'news.regular-banner-149.title', body: ['news.regular-banner-149.body'] },
  // 1.41.9b Limited hotfix (owner 09.11.2026): a duplicate regular guarantee pays a regional Mega stone. In-game only.
  { id: 'patch-1-41-9b', tag: 'patch', date: '2026-11-09', discord: false, title: 'news.patch-1-41-9b.title', body: ['news.patch-1-41-9b.sum'],
    headline: 'news.patch-1-41-9b.title', sum: 'news.patch-1-41-9b.sum',
    blocks: ['news.patch-1-41-9b.p1', { ul: ['news.patch-1-41-9b.l1', 'news.patch-1-41-9b.l2', 'news.patch-1-41-9b.l3'] }] },
  // 1.41.9a fixes (owner 09.11.2026): level-up window, Rift freeze recovery, native palette. In-game only.
  { id: 'patch-1-41-9a-fixes', tag: 'patch', date: '2026-11-09', discord: false, title: 'news.patch-1-41-9a-fixes.title', body: ['news.patch-1-41-9a-fixes.sum'],
    headline: 'news.patch-1-41-9a-fixes.title', sum: 'news.patch-1-41-9a-fixes.sum',
    blocks: ['news.patch-1-41-9a-fixes.p1', { ul: ['news.patch-1-41-9a-fixes.l1', 'news.patch-1-41-9a-fixes.l2', 'news.patch-1-41-9a-fixes.l3'] }] },
  // 1.41.10 (owner 08.11.2026): shiny choice help, number-key repeat guard and the first shiny frame. In-game only.
  { id: 'patch-1-41-10', tag: 'patch', date: '2026-11-08', discord: false, title: 'news.patch-1-41-10.title', body: ['news.patch-1-41-10.sum'],
    headline: 'news.patch-1-41-10.title', sum: 'news.patch-1-41-10.sum',
    blocks: ['news.patch-1-41-10.p1', { ul: ['news.patch-1-41-10.l1', 'news.patch-1-41-10.l2', 'news.patch-1-41-10.l3'] }] },
  // 1.41.9 release (owner 08.11.2026): Mega mode and the three released pack-2 forms. In-game only.
  { id: 'patch-1-41-9', tag: 'patch', date: '2026-11-08', discord: false, title: 'news.patch-1-41-9.title', body: ['news.patch-1-41-9.sum'],
    headline: 'news.patch-1-41-9.title', sum: 'news.patch-1-41-9.sum',
    blocks: ['news.patch-1-41-9.p1', { ul: ['news.patch-1-41-9.l1', 'news.patch-1-41-9.l2', 'news.patch-1-41-9.l3'] }] },
  // Mega release (owner 07.11.2026): the separate unranked Mega mode. In-game only, like the 1.41.8a articles.
  { id: 'new-mega-mode-2026-11-07', tag: 'new', date: '2026-11-07', discord: false, title: 'news.mega-mode.title', body: ['news.mega-mode.sum'],
    headline: 'news.mega-mode.title', sum: 'news.mega-mode.sum',
    blocks: ['news.mega-mode.p1', { ul: ['news.mega-mode.l1', 'news.mega-mode.l2', 'news.mega-mode.l3', 'news.mega-mode.l4', 'news.mega-mode.l5', 'news.mega-mode.l6'] }] },
  // 1.41.8a What's new (owner 07.11.2026): three short articles for the 1.41.3-1.41.8 changes. discord:false keeps
  // them out of the Discord feed; the in-game reader still shows them.
  { id: 'patch-1-41-8a-mega', tag: 'patch', date: '2026-11-07', discord: false, title: 'news.1418a-mega.title', body: ['news.1418a-mega.sum'],
    headline: 'news.1418a-mega.title', sum: 'news.1418a-mega.sum',
    blocks: ['news.1418a-mega.p1', { ul: ['news.1418a-mega.l1', 'news.1418a-mega.l2', 'news.1418a-mega.l3'] }, { note: 'news.1418a-mega.n1', kind: 'info' }] },
  { id: 'new-1-41-8a-hypno', tag: 'new', date: '2026-11-07', discord: false, title: 'news.1418a-hypno.title', body: ['news.1418a-hypno.sum'],
    headline: 'news.1418a-hypno.title', sum: 'news.1418a-hypno.sum',
    blocks: ['news.1418a-hypno.p1', { ul: ['news.1418a-hypno.l1', 'news.1418a-hypno.l2', 'news.1418a-hypno.l3'] }] },
  { id: 'patch-1-41-8a-phone', tag: 'patch', date: '2026-11-07', discord: false, title: 'news.1418a-phone.title', body: ['news.1418a-phone.sum'],
    headline: 'news.1418a-phone.title', sum: 'news.1418a-phone.sum',
    blocks: [{ h: 'news.1418a-phone.title' }, { ul: ['news.1418a-phone.l1', 'news.1418a-phone.l2', 'news.1418a-phone.l3', 'news.1418a-phone.l4', 'news.1418a-phone.l5', 'news.1418a-phone.l6'] }] },
  // Mega Evolution fixes of 1.41.1 and 1.41.2 (C2 glue docs/c2-1413-news). A separate article, so every earlier article keeps
  // its feed hash. date is the Moscow release day; INT sets it with the deploy and the feed label stays 1.41.
  { id: 'patch-1-41-3', tag: 'patch', date: '2026-11-07', title: 'news.patch-1-41-3.title', body: ['news.patch-1-41-3.sum'],
    headline: 'news.patch-1-41-3.title', sum: 'news.patch-1-41-3.sum',
    blocks: ['news.patch-1-41-3.p1', { h: 'news.patch-1-41-3.h1' }, { ul: ['news.patch-1-41-3.l1', 'news.patch-1-41-3.l2', 'news.patch-1-41-3.l3'] }, { h: 'news.patch-1-41-3.h2' }, { ul: ['news.patch-1-41-3.l4', 'news.patch-1-41-3.l5'] }, { note: 'news.patch-1-41-3.n1', kind: 'info' }] },
  // Limited Mega banner (owner approved 04.11.2026; C2 glue docs/c2-preview6-i18n).
  { id: 'limited-mega-2026-11-06', tag: 'new', date: '2026-11-06', title: 'news.limited-mega.title', body: ['news.limited-mega.sum'],
    headline: 'news.limited-mega.title', sum: 'news.limited-mega.sum',
    blocks: ['news.limited-mega.p1', { h: 'news.limited-mega.h1' }, { ul: ['news.limited-mega.l1', 'news.limited-mega.l2', 'news.limited-mega.l3', 'news.limited-mega.l4'] }, { h: 'news.limited-mega.h2' }, { ul: ['news.limited-mega.l5', 'news.limited-mega.l6', 'news.limited-mega.l7', 'news.limited-mega.l8'] }, { note: 'news.limited-mega.n1', kind: 'info' }] },
  // Ghost Night prizes (owner 03.11.2026): a new article, so hw26-closed keeps its feed hash. l2 (the final board with
  // prizes) ships only with that board; dropping it from blocks removes it from the game and the Discord card.
  { id: 'hw26-prizes-2026-11-03', tag: 'update', date: '2026-11-03', title: 'news.hw26-prizes-2026-11-03.title', body: ['news.hw26-prizes-2026-11-03.sum'],
    headline: 'news.hw26-prizes-2026-11-03.title', sum: 'news.hw26-prizes-2026-11-03.sum',
    blocks: [{ ul: ['news.hw26-prizes-2026-11-03.l1', 'news.hw26-prizes-2026-11-03.l2', 'news.hw26-prizes-2026-11-03.l3', 'news.hw26-prizes-2026-11-03.l4'] }] },
  { id: 'hw26-closed-2026-11-03', tag: 'update', date: '2026-11-03', title: 'news.hw26-closed-2026-11-03.title', body: ['news.hw26-closed-2026-11-03.body'],
    headline: 'news.hw26-closed-2026-11-03.title', sum: 'news.hw26-closed-2026-11-03.sum',
    blocks: [{ ul: ['news.hw26-closed-2026-11-03.l1', 'news.hw26-closed-2026-11-03.l2', 'news.hw26-closed-2026-11-03.l3', 'news.hw26-closed-2026-11-03.l5', 'news.hw26-closed-2026-11-03.l4'] }] },
  { id: 'patch-2026-11-01', tag: 'patch', date: '2026-11-01', title: 'news.patch-2026-11-01.title', body: ['news.patch-2026-11-01.body'],
    headline: 'news.patch-2026-11-01.title', sum: 'news.patch-2026-11-01.sum',
    blocks: [{ h: 'news.patch-2026-11-01.title' }, { ul: ['news.patch-2026-11-01.l1', 'news.patch-2026-11-01.l2', 'news.patch-2026-11-01.l3'] }] },
  { id: 'update-2026-10-31', tag: 'update', date: '2026-10-31', title: 'news.update-2026-10-31.title', body: ['news.update-2026-10-31.body'],
    headline: 'news.update-2026-10-31.headline', sum: 'news.update-2026-10-31.sum',
    blocks: [{ ul: ['news.update-2026-10-31.l1', 'news.update-2026-10-31.l2', 'news.update-2026-10-31.l3', 'news.update-2026-10-31.l4', 'news.update-2026-10-31.l5', 'news.update-2026-10-31.l6', 'news.update-2026-10-31.l7', 'news.update-2026-10-31.l8', 'news.update-2026-10-31.l9', 'news.update-2026-10-31.l10', 'news.update-2026-10-31.l11'] }] },
  { id: 'update-1-3-1', tag: 'update', date: '2026-10-30', title: 'news.update-1-3-1.title', body: ['news.update-1-3-1.body'],
    headline: 'news.update-1-3-1.headline', sum: 'news.update-1-3-1.sum',
    blocks: ['news.update-1-3-1.p1', { ul: ['news.update-1-3-1.l1', 'news.update-1-3-1.l2', 'news.update-1-3-1.l3', 'news.update-1-3-1.l4', 'news.update-1-3-1.l5', 'news.update-1-3-1.l6', 'news.update-1-3-1.l7', 'news.update-1-3-1.l8', 'news.update-1-3-1.l9'] }] },
  { id: 'release-2026-10-26', tag: 'update', date: '2026-10-26', title: 'news.release-20261026.title', body: ['news.release-20261026.body'],
    headline: 'news.release-2026-10-26.headline', sum: 'news.release-2026-10-26.sum',
    blocks: ['news.release-2026-10-26.p1', { h: 'news.release-2026-10-26.h1' }, { ul: ['news.release-2026-10-26.l1', 'news.release-2026-10-26.l2', 'news.release-2026-10-26.l3'] }, { h: 'news.release-2026-10-26.h2' }, { ul: ['news.release-2026-10-26.l4', 'news.release-2026-10-26.l5', 'news.release-2026-10-26.l6', 'news.release-2026-10-26.l7'] }, { h: 'news.release-2026-10-26.h3' }, { ul: ['news.release-2026-10-26.l8', 'news.release-2026-10-26.l9', 'news.release-2026-10-26.l10', 'news.release-2026-10-26.l11'] }, { h: 'news.release-2026-10-26.h4' }, { ul: ['news.release-2026-10-26.l12'] }, { h: 'news.release-2026-10-26.h5' }, { ul: ['news.release-2026-10-26.l13', 'news.release-2026-10-26.l14', 'news.release-2026-10-26.l15'] }, { note: 'news.release-2026-10-26.n1', kind: 'info' }, { h: 'news.release-2026-10-26.h6' }, 'news.release-2026-10-26.p2'] },
  { id: 'patch-1-2-4', tag: 'patch', date: '2026-10-26', title: 'news.patch-124.title', body: ['news.patch-124.body'],
    headline: 'news.patch-1-2-4.headline', sum: 'news.patch-1-2-4.sum',
    blocks: ['news.patch-1-2-4.p1', { h: 'news.patch-1-2-4.h1' }, { ul: ['news.patch-1-2-4.l1', 'news.patch-1-2-4.l2', 'news.patch-1-2-4.l3'] }, { note: 'news.patch-1-2-4.n1', kind: 'warn' }] },
  { id: 'patch-1-2-3', tag: 'patch', date: '2026-10-26', title: 'news.patch-123.title', body: ['news.patch-123.body'],
    headline: 'news.patch-1-2-3.headline', sum: 'news.patch-1-2-3.sum',
    blocks: ['news.patch-1-2-3.p1', { h: 'news.patch-1-2-3.h1' }, { ul: ['news.patch-1-2-3.l1', 'news.patch-1-2-3.l2', 'news.patch-1-2-3.l3'] }, { h: 'news.patch-1-2-3.h2' }, { ul: ['news.patch-1-2-3.l4', 'news.patch-1-2-3.l5', 'news.patch-1-2-3.l6'] }, { h: 'news.patch-1-2-3.h3' }, { ul: ['news.patch-1-2-3.l7'] }] },
  { id: 'patch-1-2-2', tag: 'patch', date: '2026-10-25', title: 'news.patch-1-2-2.headline', body: ['news.patch-1-2-2.sum'],
    headline: 'news.patch-1-2-2.headline', sum: 'news.patch-1-2-2.sum',
    blocks: [{ h: 'news.patch-1-2-2.h1' }, { ul: ['news.patch-1-2-2.l1', 'news.patch-1-2-2.l2'] }, { h: 'news.patch-1-2-2.h2' }, { ul: ['news.patch-1-2-2.l3'] }, { h: 'news.patch-1-2-2.h3' }, { ul: ['news.patch-1-2-2.l4'] }] },
  { id: 'patch-1-2-1', tag: 'patch', date: '2026-10-24', title: 'news.patch-1-2-1.headline', body: ['news.patch-1-2-1.sum'],
    headline: 'news.patch-1-2-1.headline', sum: 'news.patch-1-2-1.sum',
    blocks: [{ h: 'news.patch-1-2-1.h1' }, { ul: ['news.patch-1-2-1.l1', 'news.patch-1-2-1.l2'] }, { h: 'news.patch-1-2-1.h2' }, { ul: ['news.patch-1-2-1.l3', 'news.patch-1-2-1.l4', 'news.patch-1-2-1.l5'] }, { h: 'news.patch-1-2-1.h3' }, { ul: ['news.patch-1-2-1.l6', 'news.patch-1-2-1.l7', 'news.patch-1-2-1.l8'] }] },
  { id: 'update-1-2', tag: 'update', date: '2026-10-23', title: 'news.update-1-2.headline', body: ['news.update-1-2.sum'],
    headline: 'news.update-1-2.headline', sum: 'news.update-1-2.sum',
    blocks: ['news.update-1-2.p1', { h: 'news.update-1-2.h1' }, { ul: ['news.update-1-2.l1', 'news.update-1-2.l2', 'news.update-1-2.l3', 'news.update-1-2.l4', 'news.update-1-2.l5', 'news.update-1-2.l6'] }, { h: 'news.update-1-2.h2' }, { ul: ['news.update-1-2.l7', 'news.update-1-2.l8', 'news.update-1-2.l9'] }, { h: 'news.update-1-2.h3' }, { ul: ['news.update-1-2.l10', 'news.update-1-2.l11', 'news.update-1-2.l12', 'news.update-1-2.l13', 'news.update-1-2.l14', 'news.update-1-2.l15'] }] },
  { id: 'patch-1-15-1', tag: 'patch', date: '2026-10-23', title: 'news.patch-1-15-1.headline', body: ['news.patch-1-15-1.sum'],
    headline: 'news.patch-1-15-1.headline', sum: 'news.patch-1-15-1.sum',
    blocks: ['news.patch-1-15-1.p1', { ul: ['news.patch-1-15-1.l1', 'news.patch-1-15-1.l2'] }, { note: 'news.patch-1-15-1.n1', kind: 'info' }] },
  { id: 'update-1-15', tag: 'update', date: '2026-10-22', title: 'news.update-1-15.headline', body: ['news.update-1-15.sum'],
    headline: 'news.update-1-15.headline', sum: 'news.update-1-15.sum',
    blocks: ['news.update-1-15.p1', { h: 'news.update-1-15.h1' }, { ul: ['news.update-1-15.l1', 'news.update-1-15.l2'] }, { h: 'news.update-1-15.h2' }, { ul: ['news.update-1-15.l3', 'news.update-1-15.l4'] }, { h: 'news.update-1-15.h3' }, { ul: ['news.update-1-15.l5', 'news.update-1-15.l6'] }, { h: 'news.update-1-15.h4' }, { ul: ['news.update-1-15.l7', 'news.update-1-15.l8', 'news.update-1-15.l9'] }, { h: 'news.update-1-15.h5' }, { ul: ['news.update-1-15.l10', 'news.update-1-15.l11', 'news.update-1-15.l12', 'news.update-1-15.l13'] }, { h: 'news.update-1-15.h6' }, { ul: ['news.update-1-15.l14', 'news.update-1-15.l15', 'news.update-1-15.l16'] }] },
  { id: 'patch-1-1c', tag: 'patch', date: '2026-10-21', title: 'news.1-1c.title', body: ['news.1-1c.body'],
    headline: 'news.patch-1-1c.headline', sum: 'news.patch-1-1c.sum',
    blocks: [{ h: 'news.patch-1-1c.h1' }, { ul: ['news.patch-1-1c.l1'] }, { h: 'news.patch-1-1c.h2' }, { ul: ['news.patch-1-1c.l2'] }, { h: 'news.patch-1-1c.h3' }, { ul: ['news.patch-1-1c.l3', 'news.patch-1-1c.l4'] }] },
  { id: 'update-1-1', tag: 'update', date: '2026-10-21', title: 'news.1-1.title', body: ['news.1-2.p1', 'news.1-2.p2', 'news.1-3.p0', 'news.1-3.p1', 'news.1-3.p2', 'news.1-3.p4', 'news.1-1.p6', 'news.1-2.p3', 'news.1-3.p3'],
    headline: 'news.update-1-1.headline', sum: 'news.update-1-1.sum',
    blocks: ['news.update-1-1.p1', { h: 'news.update-1-1.h1' }, { ul: ['news.update-1-1.l1', 'news.update-1-1.l2'] }, { h: 'news.update-1-1.h2' }, { ul: ['news.update-1-1.l3', 'news.update-1-1.l4', 'news.update-1-1.l5'] }, { h: 'news.update-1-1.h3' }, { ul: ['news.update-1-1.l6', 'news.update-1-1.l7'] }, { note: 'news.update-1-1.n1', kind: 'warn' }, { h: 'news.update-1-1.h4' }, { ul: ['news.update-1-1.l8', 'news.update-1-1.l9'] }, { h: 'news.update-1-1.h5' }, { ul: ['news.update-1-1.l10', 'news.update-1-1.l11', 'news.update-1-1.l12', 'news.update-1-1.l13'] }] },
  { id: 'patch-1-0-1', tag: 'patch', date: '2026-10-20', title: 'news.1-0-1.title', body: ['news.1-0-1.p1', 'news.1-0-1.p2', 'news.1-0-1.p3'],
    headline: 'news.patch-1-0-1.headline', sum: 'news.patch-1-0-1.sum',
    blocks: [{ h: 'news.patch-1-0-1.h1' }, { ul: ['news.patch-1-0-1.l1', 'news.patch-1-0-1.l2'] }, { h: 'news.patch-1-0-1.h2' }, { ul: ['news.patch-1-0-1.l3', 'news.patch-1-0-1.l4', 'news.patch-1-0-1.l5'] }, { h: 'news.patch-1-0-1.h3' }, { ul: ['news.patch-1-0-1.l6', 'news.patch-1-0-1.l7'] }] },
  { id: 'live-1-0', tag: 'new', date: '2026-10-20', title: 'news.live.title', body: ['news.live.p1', 'news.live.p2', 'news.live.p3'],
    headline: 'news.live-1-0.headline', sum: 'news.live-1-0.sum',
    blocks: ['news.live-1-0.p1', { h: 'news.live-1-0.h1' }, { ul: ['news.live-1-0.l1', 'news.live-1-0.l2', 'news.live-1-0.l3'] }, { h: 'news.live-1-0.h2' }, { ul: ['news.live-1-0.l4', 'news.live-1-0.l5'] }, { h: 'news.live-1-0.h3' }, { ul: ['news.live-1-0.l6'] }, { note: 'news.live-1-0.n1', kind: 'info' }] }
].map(a => ({
  ...a, title: G.L(a.title), body: a.body.map(k => G.L(k)),
  ...(a.headline ? { headline: G.L(a.headline) } : {}),
  ...(a.sum ? { sum: G.L(a.sum) } : {}),
  ...(a.blocks ? { blocks: a.blocks.map(b => typeof b === 'string' ? G.L(b) : b.h ? { h: G.L(b.h) } : b.ul ? { ul: b.ul.map(k => G.L(k)) } : { note: G.L(b.note), kind: b.kind }) } : {})
}));
