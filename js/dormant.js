// Show only the new-style art across Aoi, Rin and Momo. Old-style nightwear and Valentine banners stay closed (not deleted).
(function () {
  const aoiNew = (id) => !!AOI_NEW[id] || /^swim-(a[1-5]|b[1-5]|ur1)$/.test(id);
  const rinNew = (id) => (id === 'rin-base' ? '' : id) in RIN_NEW;
  const mioNew = (id) => (id === 'mio-base' ? '' : id) in MIO_NEW;
  const newSprite = (id) => AOI_NEW[id]
    ? `sprites/aoi-new-${AOI_NEW[id]}.webp`
    : RIN_NEW[id === 'rin-base' ? '' : id]
      ? rinNewSrc(id === 'rin-base' ? '' : id)
      : MIO_NEW[id === 'mio-base' ? '' : id]
        ? mioNewSrc(id === 'mio-base' ? '' : id)
        : null;
  // catalog art (wardrobe, shop, gacha reveals) points at the new sprites; old SSR/UR card art is dropped so reveals use the new sprite
  [...OUTFITS, ...MAJOR_OUTFITS].forEach((o) => { if (AOI_NEW[o.id]) o.sprite = newSprite(o.id); });
  [...RIN_OUTFITS, ...RIN_SWIMSUITS, ...RIN_MAJOR].forEach((o) => { if (RIN_NEW[o.id]) { o.sprite = newSprite(o.id); delete o.gacha; if (typeof probe === 'function') probe(o.sprite); } });
  [...MIO_OUTFITS, ...MIO_SWIMSUITS, ...MIO_MAJOR].forEach((o) => { if (MIO_NEW[o.id]) { o.sprite = newSprite(o.id); delete o.gacha; if (typeof probe === 'function') probe(o.sprite); } });
  TUTORS.rin.sprite = 'sprites/rin-new-base.webp';
  TUTORS.mio.sprite = 'sprites/mio-new-teacher.svg';
  // saves that were wearing an old-style outfit fall back to the base look
  if (!aoiNew(S.outfit)) S.outfit = 'teacher';
  if (!rinNew(S.rinOutfit || '')) S.rinOutfit = 'rin-base';
  if (!mioNew(S.mioOutfit || '')) S.mioOutfit = 'mio-base';
  // wardrobe: drop old-style tiles, show the new art on the rest
  const rw = renderWardrobe;
  renderWardrobe = function () {
    rw.apply(this, arguments);
    $('wardrobeList').querySelectorAll('[data-wear]').forEach((b) => {
      const id = b.dataset.wear;
      const ok = isAoi() ? aoiNew(id) : isRin() ? rinNew(id) : mioNew(id);
      if (!ok) { b.remove(); return; }
      const src = newSprite(id), img = b.querySelector('img'); if (src && img) img.src = src;
    });
  };
  // gacha: old-style banners stay closed (empty pool); beach banner includes all three girls
  const bm = bannerMonth;
  bannerMonth = function () {
    const out = bm.apply(this, arguments);
    for (const k of ['night', 'rinnight', 'nightall', 'valentine']) if (out[k]) out[k] = { ...out[k], pool: {}, feature: [] };
    return out;
  };
  // the first paint ran before this file loaded, so paint again with the fixes above
  try { renderTutor(); renderSprite(); renderHud(); renderWardrobe(); } catch (e) { console.warn('dormant repaint', e); }
})();
