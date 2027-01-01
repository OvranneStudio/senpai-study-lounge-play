/* Senpai Study Lounge — v17 tidy-up: optional menus can be put away, and the whiteboard stays below the top-right menu.
   Menus that are only suggestions call showChoices(items, { optional: true }) (core.js); story and quiz-answer
   choices never do, so they can't be put away. */
'use strict';

// the "Options" pill next to Auto / Log / Hide brings a put-away menu back
const optPill = document.createElement('button');
optPill.type = 'button'; optPill.id = 'qOpts'; optPill.className = 'qb opts hidden';
optPill.innerHTML = '<span aria-hidden="true">☰</span> Options';
optPill.title = 'Show her suggestions again';
$('quick').insertBefore(optPill, $('quick').firstChild);
optPill.onclick = (e) => { e.stopPropagation(); unparkChoices(); };

function parkChoices() {
  const box = $('choices');
  if (!box.classList.contains('opt') || box.classList.contains('hidden')) return;
  TIDY.parked = box._items;
  box.classList.add('hidden'); document.body.classList.remove('choosing');
  optPill.classList.remove('hidden');
  sfx('close'); boardPad();
}
function unparkChoices() {
  const items = TIDY.parked; if (!items) return;
  showChoices(items, { optional: true });
  sfx('open');
}

// clicking the classroom (not a button, not the dialogue) or pressing Esc puts an optional menu away
$('stage').addEventListener('pointerdown', (e) => {
  if (e.target.closest('button, a, input, textarea, #board')) return;
  parkChoices();
});
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (document.querySelector('.modal:not(.hidden), .drawer:not(.hidden)')) return;
  parkChoices();
});
addEventListener('resize', () => requestAnimationFrame(boardPad));

// v18: keep the whiteboard below the top-right menu, whatever height that menu ends up
function boardTop() {
  const tr = $('topRight'); if (!tr) return;
  document.body.style.setProperty('--board-top', Math.ceil(tr.getBoundingClientRect().bottom + 12) + 'px');
}
if (window.ResizeObserver && $('topRight')) new ResizeObserver(boardTop).observe($('topRight'));
addEventListener('resize', boardTop); boardTop();


// Round 3: shrink the lesson whiteboard so its bottom stays above the dialogue, whatever the line height.
function fitBoardToDialogue() {
  const board = $('board');
  if (!board) return;
  if (innerWidth < 901 || !document.body.classList.contains('board-on') || board.classList.contains('hidden')) {
    if (board && board.dataset.fitH) { board.style.removeProperty('height'); delete board.dataset.fitH; }
    return;
  }
  if (document.querySelector('.drawer:not(.hidden)')) {
    if (board.dataset.fitH) { board.style.removeProperty('height'); delete board.dataset.fitH; }
    return;
  }
  const con = $('console');
  if (!con) return;
  let limit = con.getBoundingClientRect().top;
  const choices = $('choices');
  if (choices && !choices.classList.contains('hidden') && document.body.classList.contains('choosing')) {
    const cr = choices.getBoundingClientRect();
    if (cr.height > 0) limit = Math.min(limit, cr.top);
  }
  const top = board.getBoundingClientRect().top;
  const h = Math.max(150, Math.floor(limit - 16 - top));
  board.style.setProperty('height', h + 'px', 'important');
  board.dataset.fitH = '1';
}
(function watchBoardFit() {
  const run = () => requestAnimationFrame(fitBoardToDialogue);
  const con = $('console');
  if (window.ResizeObserver && con) new ResizeObserver(run).observe(con);
  const choices = $('choices');
  if (window.ResizeObserver && choices) new ResizeObserver(run).observe(choices);
  new MutationObserver(run).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  const dt = $('dlgText');
  if (dt) new MutationObserver(run).observe(dt, { childList: true, characterData: true, subtree: true });
  addEventListener('resize', run);
  run();
})();


// Round 5: lay out the lesson board, progress pill and left-hand notices beside an open right drawer.

// Round 6: locate the current tutor's face so reaction bubbles can stay clear of it.
function tutorFaceRect() {
  const wrap = $('charWrap');
  if (!wrap) return null;
  const w = wrap.getBoundingClientRect();
  const box = (x, y, ww, hh) => ({
    left:w.left + w.width * x / 1280, top:w.top + w.height * y / 1640,
    right:w.left + w.width * (x + ww) / 1280, bottom:w.top + w.height * (y + hh) / 1640
  });
  const front = typeof spriteFront !== 'undefined' && $(spriteFront);
  const src = (front && front.getAttribute('src')) || (typeof spriteSrc === 'function' ? spriteSrc() : '');
  let eye = null;
  if (src && typeof EYE_DATA !== 'undefined') {
    const clean = src.split('?')[0].split('#')[0];
    const base = clean.replace(/-p\d\.(webp|svg)$/, '.$1');
    const alt = base.replace(/\.svg$/, '.webp');
    eye = EYE_DATA[clean] || EYE_DATA[base] || EYE_DATA[alt] || EYE_DATA[base.replace(/\.webp$/, '.svg')] || null;
  }
  if (eye) {
    const cx = eye[0] + eye[2] / 2, cy = eye[1] + eye[3] / 2;
    const half = Math.max(eye[2] * .62, 135);
    return box(cx - half, cy - 145, half * 2, 325);
  }
  let f = null;
  try {
    const outfit = isMio() ? S.mioOutfit : isAoi() ? S.outfit : S.rinOutfit;
    f = faceFor(outfit, currentExpr) || faceFor(outfit, 'explaining');
    if (!f && typeof newSwim === 'function' && newSwim()) f = { left:470 / 12.8, top:200 / 16.4, width:380 / 12.8 };
  } catch (e) { f = null; }
  if (f) {
    // Face sheets are wider than the face itself.
    const fw = Math.min(380, f.width * 12.8);
    return box(f.left * 12.8 + 55, f.top * 16.4, Math.max(220, fw - 110), 310);
  }
  const layer = $('lifeImg');
  if (layer && layer.getAttribute('src') && layer.style.clipPath) {
    const m = layer.style.clipPath.match(/inset\(\s*([\d.]+)%\s+([\d.]+)%\s+([\d.]+)%\s+([\d.]+)%/);
    if (m) {
      const r = layer.getBoundingClientRect();
      const l = r.left + r.width * +m[4] / 100, rr = r.right - r.width * +m[2] / 100;
      const t = r.top + r.height * +m[1] / 100, b = r.bottom - r.height * +m[3] / 100;
      const inset = (rr - l) * .14;
      return { left:l + inset, right:rr - inset, top:t, bottom:b };
    }
  }
  return box(450, 140, 380, 400);
}

(function drawerLayout() {
  const body = document.body;
  const vars = ['--r5-board-top','--r5-board-h','--r5-choices-bottom','--r5-choices-max','--r5-pill-top','--r5-pill-width','--r5-bond-width','--r5-tr-width','--r5-closed-center','--r5-closed-max','--r5-aside-left','--r5-aside-top','--r5-aside-max'];
  const set = (k, v) => { const s = Math.round(v) + 'px'; if (body.style.getPropertyValue(k) !== s) body.style.setProperty(k, s); };
  const flag = (k, on) => { if (on) { if (!(k in body.dataset)) body.dataset[k] = '1'; } else if (k in body.dataset) delete body.dataset[k]; };
  const visible = e => {
    if (!e || e.classList.contains('hidden')) return false;
    const cs = getComputedStyle(e), r = e.getBoundingClientRect();
    return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0;
  };
  let queued = false;
  function layout() {
    const drawer = document.querySelector('.drawer:not(.hidden)');
    const fitBoard = $('board');
    if (drawer && innerWidth >= 901 && fitBoard && fitBoard.dataset.fitH) {
      fitBoard.style.removeProperty('height'); delete fitBoard.dataset.fitH;
    }
    if (!drawer || innerWidth < 901) {
      vars.forEach(k => body.style.removeProperty(k));
      flag('r5Stack', false); flag('r5PillLeft', false); flag('r5Split', false);
      flag('r5ClosedPill', false);
      const p = $('lessonPill'), h = $('hud'), t = $('topRight');
      if (innerWidth >= 901 && p && !p.classList.contains('hidden') && h && t) {
        const pr = p.getBoundingClientRect(), hr = h.getBoundingClientRect(), tr = t.getBoundingClientRect();
        if (pr.width && pr.height) {
          // Use the HUD's destination, even while it is sliding back after a drawer closes.
          const rightCss = parseFloat(getComputedStyle(t).right);
          const right = Number.isFinite(rightCss) ? innerWidth - rightCss - tr.width : tr.left;
          const hit = pr.right > right - 4 || pr.left < hr.right + 4;
          if (hit && right - hr.right > 100) {
            const gapL = hr.right + 10, gapR = right - 10;
            set('--r5-closed-center', (gapL + gapR) / 2);
            set('--r5-closed-max', gapR - gapL);
            flag('r5ClosedPill', true);
          }
        }
      }
      return;
    }
    flag('r5ClosedPill', false);
    const tr = $('topRight'), hud = $('hud'), goals = $('goals'), pill = $('lessonPill');
    const bd = $('board'), con = $('console'), choices = $('choices'), as = $('aside');
    const dw = drawer.offsetWidth || 420;
    const edge = innerWidth - dw;
    const narrow = innerWidth < 1440;
    const bw = narrow
      ? Math.max(Math.min(560, .978 * innerWidth - dw - 18 - .3 * innerWidth), Math.min(538, innerWidth - dw - 34))
      : Math.min(560, .978 * innerWidth - dw - 18 - .3 * innerWidth);
    const boardRight = edge - 18;
    const boardLeft = boardRight - bw;
    // Measure the natural top HUD before deciding whether a compact layout is needed.
    flag('r5Stack', false);
    const naturalHud = hud.getBoundingClientRect().width;
    const naturalTr = tr.getBoundingClientRect().width;
    const stack = 14 + naturalHud + 10 > boardRight - naturalTr;
    if (stack) {
      const available = boardRight - 14;
      const bondWidth = Math.round(Math.max(150, Math.min(210, available * .31)));
      set('--r5-bond-width', bondWidth);
      set('--r5-tr-width', available - bondWidth - 10);
    }
    flag('r5Stack', stack);

    const hudBottom = Math.max(tr.getBoundingClientRect().bottom, hud.getBoundingClientRect().bottom);
    let leftBottom = Math.max(12, hud.getBoundingClientRect().bottom);
    if (visible(goals)) leftBottom = Math.max(leftBottom, goals.getBoundingClientRect().bottom);

    const boardOn = body.classList.contains('board-on') && bd && !bd.classList.contains('hidden');
    const conTop = con.getBoundingClientRect().top;
    const pillOn = visible(pill);
    const asideOn = as && !as.classList.contains('hidden');
    const leftSpace = boardLeft - 14 - 12;
    const leftColumn = leftSpace >= 200;

    let pillLeft = false;
    if (pillOn && leftColumn) {
      const ph = pill.getBoundingClientRect().height;
      if (leftBottom + 8 + ph + 8 < conTop) pillLeft = true;
    }
    flag('r5PillLeft', pillLeft);

    // When the board spans nearly the whole area, share the row above it
    // between the progress pill and the temporary reaction bubble.
    const split = !!(boardOn && !leftColumn && asideOn);
    flag('r5Split', split);
    let top = Math.ceil(hudBottom + 10);
    let asideTop = Math.max(150, leftBottom + 10);
    let asideLeft = 16;
    let asideMax = Math.min(250, edge - 34);

    if (pillOn) {
      if (pillLeft) {
        set('--r5-pill-width', Math.min(320, leftSpace));
        set('--r5-pill-top', leftBottom + 8);
        leftBottom = leftBottom + 8 + pill.getBoundingClientRect().height;
        asideTop = Math.max(150, leftBottom + 10);
      } else {
        if (split) set('--r5-pill-width', Math.floor(bw * .46));
        set('--r5-pill-top', hudBottom + 8);
        top = Math.ceil(hudBottom + 8 + pill.getBoundingClientRect().height + 8);
      }
    }

    if (as) {
      if (boardOn && leftColumn) {
        asideMax = Math.min(250, boardLeft - 16 - 12);
      } else if (split) {
        asideLeft = boardLeft;
        asideMax = pillOn ? Math.floor(bw * .54) - 10 : Math.min(320, bw);
        asideTop = hudBottom + 8;
      } else if (asideOn) {
        asideMax = Math.min(250, edge - 34);
      }
      set('--r5-aside-max', asideMax);
      const ah = asideOn ? as.getBoundingClientRect().height : 0;
      if (split) top = Math.max(top, Math.ceil(asideTop + ah + 8));
      if (!boardOn && asideOn && 16 + as.getBoundingClientRect().width > con.getBoundingClientRect().left && asideTop + ah > conTop - 8) {
        asideTop = Math.max(10, conTop - ah - 8);
      }
      asideTop = Math.max(10, Math.min(asideTop, innerHeight - ah - 12));
      // Keep the previous position when it is free; otherwise find a place beside,
      // above, or below the tutor's head without covering her face or other controls.
      if (asideOn) {
        const face = tutorFaceRect();
        const hit = (a, b, pad = 0) => !!(a && b && Math.min(a.right, b.right + pad) - Math.max(a.left, b.left - pad) > 1 &&
          Math.min(a.bottom, b.bottom + pad) - Math.max(a.top, b.top - pad) > 1);
        const obstacles = [hud, tr, goals, pill, con, choices].filter(visible).map(e => e.getBoundingClientRect());
        if (boardOn) obstacles.push({ left:boardLeft, right:boardRight, top:top, bottom:Math.max(top, conTop - 12) });
        const measure = () => ({ w:as.offsetWidth, h:as.offsetHeight });
        const free = (x, y, s) => {
          const a = { left:x, top:y, right:x + s.w, bottom:y + s.h };
          return x >= 12 && y >= 10 && a.right <= edge - 12 && a.bottom <= innerHeight - 12 &&
            !hit(a, face, 10) && !obstacles.some(o => hit(a, o, 4));
        };
        let s = measure();
        const initialX = Math.max(12, Math.min(asideLeft, edge - 12 - s.w));
        if (face && (boardOn || !free(initialX, asideTop, s))) {
          // Lesson bubbles already have reserved space; only relocate them if they cover the face.
          const lessonClear = boardOn && !hit({ left:initialX, top:asideTop, right:initialX + s.w, bottom:asideTop + s.h }, face, 10);
          if (!lessonClear) {
            const upper = Math.max(12, hudBottom + 10);
            const candidates = [
              { max:250, x:() => Math.max(face.right + 14, edge - 16 - measure().w), y:() => Math.max(upper, face.top) },
              { max:Math.floor(edge - 16 - (face.right + 14)), x:() => face.right + 14, y:() => Math.max(upper, face.top) },
              { max:Math.min(250, Math.floor(face.left - 14 - 16)), x:() => 16, y:() => Math.max(upper, face.top) },
              { max:220, x:() => (face.left + face.right - measure().w) / 2, y:() => face.top - measure().h - 14 },
              { max:250, x:() => 16, y:() => face.bottom + 14 },
              { max:250, x:() => edge - 16 - measure().w, y:() => face.bottom + 14 },
              { max:Math.floor(edge - 32), x:() => 16, y:() => face.bottom + 14 },
              { max:320, x:() => edge - 16 - measure().w, y:() => conTop - measure().h - 10 }
            ];
            let placed = false;
            for (const c of candidates) {
              if (c.max < 140) continue;
              set('--r5-aside-max', Math.min(320, c.max));
              s = measure();
              const x = Math.round(c.x()), y = Math.round(c.y());
              if (free(x, y, s)) {
                asideLeft = x; asideTop = y; asideMax = Math.min(320, c.max);
                placed = true; break;
              }
            }
            if (!placed && !boardOn) {
              // Last resort: place the smaller bubble over the upper part of the dialogue area,
              // still clear of the face whenever possible.
              set('--r5-aside-max', Math.min(250, edge - 32));
              s = measure();
              asideLeft = Math.max(12, edge - 16 - s.w);
              asideTop = Math.max(10, Math.min(innerHeight - s.h - 12, Math.max(conTop + 44, face.bottom + 12)));
              if (hit({ left:asideLeft, top:asideTop, right:asideLeft + s.w, bottom:asideTop + s.h }, face, 10)) {
                asideLeft = 16;
              }
              asideMax = Math.min(250, edge - 32);
            } else if (!placed) {
              set('--r5-aside-max', asideMax);
            }
          }
        }
      }

      set('--r5-aside-top', asideTop);
      set('--r5-aside-left', Math.max(12, Math.min(asideLeft, edge - 12 - (asideOn ? as.getBoundingClientRect().width : 0))));

      // Correct for any ancestor that becomes the containing block for fixed elements.
      if (asideOn && !as.getAnimations().some(a => a.playState === 'running')) {
        const ar = as.getBoundingClientRect();
        const wantX = parseFloat(body.style.getPropertyValue('--r5-aside-left'));
        const wantY = parseFloat(body.style.getPropertyValue('--r5-aside-top'));
        const dx = ar.left - wantX, dy = ar.top - wantY;
        if (ar.width && (Math.abs(dx) > 1 || Math.abs(dy) > 1)) {
          set('--r5-aside-left', wantX - dx);
          set('--r5-aside-top', wantY - dy);
        }
      }
    }

    let limit = conTop;
    set('--r5-choices-bottom', innerHeight - conTop + 12);
    set('--r5-choices-max', Math.max(80, Math.floor(boardOn ? (conTop - 24 - top) * .55 : conTop - 12 - top)));
    if (choices && !choices.classList.contains('hidden') && visible(choices)) {
      limit = Math.min(limit, conTop - 12 - choices.getBoundingClientRect().height);
    }
    if (boardOn) {
      set('--r5-board-top', top);
      set('--r5-board-h', Math.max(60, Math.floor(limit - 12 - top)));
    }
  }
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      layout();
    });
  }
  const mo = new MutationObserver(schedule);
  const drawerObserver = new MutationObserver(() => {
    layout();
    if (!document.querySelector('.drawer:not(.hidden)')) fitBoardToDialogue();
    schedule();
  });
  document.querySelectorAll('.drawer').forEach(d => drawerObserver.observe(d, { attributes:true, attributeFilter:['class'] }));
  mo.observe(body, { attributes:true, attributeFilter:['class'] });
  ['board','lessonPill','choices','aside','console','topRight','hud','goals'].forEach(id => {
    const e = $(id); if (!e) return;
    mo.observe(e, { attributes:true, attributeFilter:['class'] });
    if (window.ResizeObserver) new ResizeObserver(schedule).observe(e);
  });
  const pill = $('lessonPill');
  if (pill) mo.observe(pill, { childList:true, characterData:true, subtree:true });
  const asideEl = $('aside');
  if (asideEl) {
    mo.observe(asideEl, { childList:true, characterData:true, subtree:true });
    asideEl.addEventListener('animationend', schedule);
  }
  ['charImg','charImg2','faceImg','faceImg2'].forEach(id => {
    const e = $(id);
    if (e) mo.observe(e, { attributes:true, attributeFilter:['src'] });
  });
  addEventListener('resize', schedule);
  document.addEventListener('transitionend', e => {
    if (e.target && ['console','topRight','char'].includes(e.target.id)) schedule();
  });
  // The goals strip is created after this script by payoff.js.
  addEventListener('load', () => {
    const g = $('goals');
    if (g) {
      mo.observe(g, { attributes:true, attributeFilter:['class'], childList:true });
      if (window.ResizeObserver) new ResizeObserver(schedule).observe(g);
    }
    schedule();
  });
  schedule();
})();


// Round 6: with drawers closed on narrower desktops, keep every name and dialogue control separate.
(function closedNameLayout() {
  const top = $('dlgTop'), plate = $('nameplate'), quick = $('quick');
  if (!top || !plate || !quick) return;
  const jp = plate.querySelector('.np-jp'), en = plate.querySelector('.np-en');
  let queued = false;
  function cramped() {
    const p = plate.getBoundingClientRect(), q = quick.getBoundingClientRect(), e = en.getBoundingClientRect();
    if (!p.width || !q.width) return false;
    if (p.right > q.left - 6) return true;
    if (e.right > p.right - 10 || e.left < p.left) return true;
    return getComputedStyle(jp).display !== 'none' && jp.scrollWidth > jp.clientWidth + 1;
  }
  function update() {
    queued = false;
    const closed = !document.querySelector('.drawer:not(.hidden)');
    delete top.dataset.r6;
    if (closed && innerWidth >= 901 && innerWidth < 1440) {
      if (cramped()) {
        top.dataset.r6 = 'compact';
        if (cramped()) {
          top.dataset.r6 = 'hide';
          if (cramped()) {
            const help = $('qHelp');
            if (help && !help.classList.contains('hidden')) top.dataset.r6 = 'short';
            if (cramped()) top.dataset.r6 = 'wide';
          }
        }
      }
    }
  }
  function scheduleNames() {
    if (!queued) { queued = true; requestAnimationFrame(update); }
  }
  const mo = new MutationObserver(scheduleNames);
  mo.observe(plate, { childList:true, characterData:true, subtree:true });
  mo.observe(quick, { childList:true, characterData:true, subtree:true, attributes:true, attributeFilter:['class'] });
  document.querySelectorAll('.drawer').forEach(d => mo.observe(d, { attributes:true, attributeFilter:['class'] }));
  let lastWidth = 0;
  if (window.ResizeObserver) new ResizeObserver(() => {
    const width = top.getBoundingClientRect().width;
    if (Math.abs(width - lastWidth) > .5) { lastWidth = width; scheduleNames(); }
  }).observe(top);
  addEventListener('resize', scheduleNames);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(scheduleNames);
  update();
})();
