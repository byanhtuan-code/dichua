// Mega access A2 flags. Absent, empty or anything but the string 'true' (or boolean true from a test env) is OFF.
// Neither flag turns the other on; MEGA_LEVELS without MEGA_REGION_POOLS only lets stored region stones be spent.
const on = v => v === true || v === 'true';
export const megaRegionPoolsEnabled = env => on(env?.MEGA_REGION_POOLS);
export const megaLevelsEnabled = env => on(env?.MEGA_LEVELS);
// Owner answer Q2 (17.11): a stored limited universal stone may also LEVEL a form. Own flag, default OFF; it only acts
// once the limited ledger can record a level spend (the post-window commit), and only with MEGA_LEVELS on.
export const megaOldStoneLevelsEnabled = env => on(env?.MEGA_OLD_STONE_LEVELS);
// 1.46 banner Mega (gdd/SPEC-A2-BANNER-MEGA-146-20261119.md section 5). Both default OFF and both need MEGA_REGION_POOLS:
// MEGA_BANNER_OPEN_POOL lets the Alola, Galar and Paldea banners roll stones from the open pool; MEGA_LIMITED_DROPS
// opens the server-paid Limited pull with its stone roll (and only inside a live Limited window).
export const megaBannerOpenPoolEnabled = env => megaRegionPoolsEnabled(env) && env?.MEGA_BANNER_OPEN_POOL === 'true';
export const megaLimitedDropsEnabled = env => megaRegionPoolsEnabled(env) && env?.MEGA_LIMITED_DROPS === 'true';
