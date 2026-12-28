// Dec 28 (Ryan): show only the new-style art for now. Old-style outfits, the nightwear and Valentine banners,
// Momo's swimsuits in the beach banner and Momo herself are hidden, not deleted. Remove this file's <script> tag to bring them all back.
(function () {
  const aoiNew = (id) => !!AOI_NEW[id] || /^swim-(a[1-5]|b[1-5]|ur1)$/.test(id);
  const rinNew = (id) => (id === 'rin-base' ? '' : id) in RIN_NEW;
  const newSprite = (id) => AOI_NEW[id] ? `sprites/aoi-new-${AOI_NEW[id]}.webp` : RIN_NEW[id === 'rin-base' ? '' : id] ? `sprites/rin-new-${RIN_NEW[id === 'rin-base' ? '' : id]}.webp` : null;
  // catalog art (wardrobe, shop, gacha reveals) points at the new sprites; Rin's old SSR/UR card art is dropped so reveals use the new sprite
  [...OUTFITS, ...MAJOR_OUTFITS].forEach((o) => { if (AOI_NEW[o.id]) o.sprite = newSprite(o.id); });
  [...RIN_SWIMSUITS, ...RIN_MAJOR].forEach((o) => { if (RIN_NEW[o.id]) { o.sprite = newSprite(o.id); delete o.gacha; if (typeof probe === 'function') probe(o.sprite); /* the art list checks these paths */ } });
  TUTORS.rin.sprite = 'sprites/rin-new-base.webp';
  // saves that were wearing an old-style outfit fall back to the base look
  if (!aoiNew(S.outfit)) S.outfit = 'teacher';
  if (!rinNew(S.rinOutfit || '')) S.rinOutfit = '';
  // wardrobe: drop old-style tiles, show the new art on the rest
  const rw = renderWardrobe;
  renderWardrobe = function () {
    rw.apply(this, arguments);
    if (isMio()) return;
    $('wardrobeList').querySelectorAll('[data-wear]').forEach((b) => {
      const id = b.dataset.wear;
      if (isAoi() ? !aoiNew(id) : !rinNew(id)) { b.remove(); return; }
      const src = newSprite(id), img = b.querySelector('img'); if (src && img) img.src = src;
    });
  };
  // gacha: old-style banners close (empty pool), Momo's swimsuits leave the beach banner
  const bm = bannerMonth;
  bannerMonth = function () {
    const out = bm.apply(this, arguments);
    for (const k of ['night', 'rinnight', 'nightall', 'valentine']) if (out[k]) out[k] = { ...out[k], pool: {}, feature: [] };
    if (out.beach) out.beach = { ...out.beach, pool: Object.fromEntries(Object.entries(out.beach.pool).filter(([id]) => !/^mio-/.test(id))) };
    return out;
  };
  // Momo: hidden from the tutor pickers; a save on Momo opens on Aoi
  const st = document.createElement('style');
  st.textContent = '[data-tutor="mio"], .st-card[data-id="mio"], [data-album-who="mio"] { display: none !important; }';
  document.head.appendChild(st);
  if (S.tutor === 'mio') { S.tutor = 'aoi'; if (typeof store === 'function') store('tutor', 'aoi'); }
  // the first paint ran before this file loaded, so paint again with the fixes above
  try { renderTutor(); renderSprite(); renderHud(); renderWardrobe(); } catch (e) { console.warn('dormant repaint', e); }
})();
