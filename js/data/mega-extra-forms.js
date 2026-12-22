(function (root) {
  const forms = Object.freeze([
    Object.freeze({ dex: 319, form: '0001', key: '319/f/0001', kind: 'mega', regionId: 'hoenn' }),
    Object.freeze({ dex: 227, form: '0001', key: '227/f/0001', kind: 'mega', regionId: 'johto' }),
    /* 80 is the Kanto Mega whose PLAYER_MEGAS form is 0002, so its key is not the usual dex/f/0001. */
    Object.freeze({ dex: 80, form: '0002', key: '80/f/0002', kind: 'mega', regionId: 'kanto' }),
    /* 362 is a 1.43 released solo Mega whose co-op cast uses the usual 0001 form. */
    Object.freeze({ dex: 362, form: '0001', key: '362/f/0001', kind: 'mega', regionId: 'hoenn' }),
    Object.freeze({ dex: 208, form: '0001', key: '208/f/0001', kind: 'mega', regionId: 'johto' }),
    Object.freeze({ dex: 282, form: '0001', key: '282/f/0001', kind: 'mega', regionId: 'hoenn' }),
    Object.freeze({ dex: 229, form: '0001', key: '229/f/0001', kind: 'mega', regionId: 'johto' }),
    Object.freeze({ dex: 302, form: '0001', key: '302/f/0001', kind: 'mega', regionId: 'hoenn' }),
    Object.freeze({ dex: 303, form: '0001', key: '303/f/0001', kind: 'mega', regionId: 'hoenn' }),
    Object.freeze({ dex: 334, form: '0001', key: '334/f/0001', kind: 'mega', regionId: 'hoenn' }),
    Object.freeze({ dex: 354, form: '0001', key: '354/f/0001', kind: 'mega', regionId: 'hoenn' }),
    Object.freeze({ dex: 359, form: '0001', key: '359/f/0001', kind: 'mega', regionId: 'hoenn' }),
    Object.freeze({ dex: 380, form: '0001', key: '380/f/0001', kind: 'mega', regionId: 'hoenn' }),
    Object.freeze({ dex: 381, form: '0001', key: '381/f/0001', kind: 'mega', regionId: 'hoenn' }),
    Object.freeze({ dex: 384, form: '0001', key: '384/f/0001', kind: 'mega', regionId: 'hoenn' }),
    Object.freeze({ dex: 719, form: '0001', key: '719/f/0001', kind: 'mega', regionId: 'kalos' }),
    Object.freeze({ dex: 428, form: '0001', key: '428/f/0001', kind: 'mega', regionId: 'sinnoh' }),
    Object.freeze({ dex: 448, form: '0001', key: '448/f/0001', kind: 'mega', regionId: 'sinnoh' }),
    Object.freeze({ dex: 475, form: '0001', key: '475/f/0001', kind: 'mega', regionId: 'sinnoh' }),
    /* 383 is a primal, not a Mega, so the entry keeps the released kind; the co-op permit keys on dex+form only, and
       the client catalogue drops an extra whose dex the released data already carries, so no duplicate primal appears. */
    Object.freeze({ dex: 383, form: '0001', key: '383/f/0001', kind: 'primal', regionId: 'hoenn' })
  ]);
  root.MEGA_EXTRA_FORMS = Object.freeze({
    list(value) {
      if (typeof value !== 'string') return Object.freeze([]);
      const ids = new Set(value.split(',').map(part => part.trim()).filter(part => /^[1-9][0-9]*$/.test(part)));
      return Object.freeze(forms.filter(form => ids.has(String(form.dex))));
    }
  });
})(typeof G !== 'undefined' ? G : globalThis);
