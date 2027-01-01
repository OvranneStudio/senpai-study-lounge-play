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
