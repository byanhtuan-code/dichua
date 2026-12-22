// T094 (owner: option A, spec ops/specs/SPEC-NEW-MEGAS-OBTAIN-T094-DRAFT-20261124.md): the seven new player Mega forms of
// js/data/mega-new-forms.js that the server may grant. A form is granted only while BOTH its move flag and its pool flag are
// exactly true in GRANT_FLAGS below. GRANT_FLAGS must equal, flag for flag, the reviewed release policy
// tools/package-release-flags.json (the table tools/build.js turns into the page's G.MEGA_FLAGS);
// tests/mega-new-forms-grant-t094.node.mjs fails on any difference. Turning a form on = the same two flags in both files.
// Empty today: nothing here is added anywhere, so every ledger, stone and pool reads as before. No rate, reward or price.
export const GRANT_FLAGS = Object.freeze({"mega254PoolV1":true,"mega254V1":true,"mega491PoolV1":true,"mega491V1":true,"mega691PoolV1":true,"mega691V1":true,"mega701PoolV1":true,"mega701V1":true,"mega780PoolV1":true,"mega780V1":true,"mega807PoolV1":true,"mega807V1":true,"mega978PoolV1":true,"mega978V1":true});
const row = (dex, form, regionId) => Object.freeze({ dex, form, key: `${dex}/f/${form}`, regionId, flag: `mega${dex}V1`, poolFlag: `mega${dex}PoolV1` });
export const NEW_MEGA_FORMS = Object.freeze([row(254, '0001', 'hoenn'), row(701, '0001', 'kalos'), row(491, '0002', 'sinnoh'),
  row(780, '0001', 'alola'), row(807, '0001', 'alola'), row(691, '0001', 'kalos'), row(978, '0003', 'paldea')]);
export const grantedNewMegas = flags => Object.freeze(NEW_MEGA_FORMS.filter(r => flags?.[r.flag] === true && flags?.[r.poolFlag] === true));
export const GRANTED_NEW_MEGAS = grantedNewMegas(GRANT_FLAGS);
