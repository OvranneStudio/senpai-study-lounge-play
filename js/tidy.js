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
