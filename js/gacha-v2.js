/* Senpai Study Lounge — A+ Gacha Animation & Orchestration (gacha-v2.js)
   Modular replacement for openPack() & cutIn():
   - 60fps Canvas2D starfield, converging energy streams, shockwaves, gold diamonds & rainbow prisms
   - Escalating rarity foreshadowing (Blue -> Violet -> Gold -> Heartbeat -> Prismatic Rainbow UR)
   - Full-screen character slide-in cut-in with animated outfit banner, sequential rarity stars & NEW badge
   - Always-available Skip >> & tap-to-speed-up at every stage
   - 10-pull summary grid with rarity breakdown pill & Best Result spotlight
   - Preserves all existing gacha odds, currency, pity, duplicate shards, saves & hooks (hype/payoff) */
'use strict';

const GACHA_V2 = (() => {
  const RANK = { R: 0, SR: 1, SSR: 2, UR: 3 };
  const TIER_COL = {
    R:   { c1: '#8ed4ff', c2: '#3b82f6', parts: ['#ffffff', '#a8dcff', '#60b2ff'] },
    SR:  { c1: '#dfb8ff', c2: '#8b5cf6', parts: ['#ffffff', '#e9d5ff', '#c084fc', '#9333ea'] },
    SSR: { c1: '#fff0a6', c2: '#f59e0b', parts: ['#ffffff', '#fef08a', '#fbbf24', '#f59e0b'] },
    UR:  { c1: '#ffd1f2', c2: '#64f4ff', parts: ['#ffffff', '#ff7ad9', '#ffe45e', '#64f4ff', '#c084fc'] }
  };
  const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const playSfx = (name, ...args) => {
    if (typeof GACHA_AUDIO !== 'undefined' && GACHA_AUDIO.play(name, ...args)) return;
    if (typeof sfx === 'function') sfx(name);
  };

  // ================================================================
  // 60fps Canvas2D Particle & Light Engine
  // ================================================================
  const VFX = (() => {
    let bCv, fCv, bCtx, fCtx, W = 0, H = 0, dpr = 1, raf = 0, running = false, last = 0;
    let ambientRar = 'R', stars = [], parts = [];

    function mount() {
      const pk = $('pack');
      if (!pk || $('gv2Back')) return;
      bCv = document.createElement('canvas'); bCv.id = 'gv2Back'; bCv.className = 'gv2-cv back';
      fCv = document.createElement('canvas'); fCv.id = 'gv2Front'; fCv.className = 'gv2-cv front';
      pk.prepend(bCv);
      pk.appendChild(fCv);
      bCtx = bCv.getContext('2d');
      fCtx = fCv.getContext('2d');
      addEventListener('resize', resize);
      resize();
    }

    function resize() {
      if (!bCv) return;
      dpr = Math.min(devicePixelRatio || 1, 1.5);
      W = innerWidth; H = innerHeight;
      for (const c of [bCv, fCv]) {
        c.width = Math.round(W * dpr);
        c.height = Math.round(H * dpr);
      }
      bCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      fCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      stars = Array.from({ length: 68 }, () => ({
        x: Math.random() * W,
        y: Math.random() * H,
        r: 0.7 + Math.random() * 1.8,
        ph: Math.random() * Math.PI * 2,
        sp: 0.8 + Math.random() * 2.2
      }));
    }

    function start(rar = 'R') {
      mount();
      resize();
      ambientRar = rar;
      parts.length = 0;
      if (running) return;
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(loop);
    }

    function stop() {
      running = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      parts.length = 0;
      if (bCtx) bCtx.clearRect(0, 0, W, H);
      if (fCtx) fCtx.clearRect(0, 0, W, H);
    }

    function setRar(rar) { ambientRar = rar || 'R'; }
    function add(p) { if (parts.length < 420) parts.push(p); }

    function ring(x, y, col, maxR = 260, life = 0.55, lw = 4) {
      if (reduce()) return;
      add({ k: 'ring', x, y, col, maxR, life, t: 0, lw });
    }

    function converge(x, y, rar = 'R', count = 26, radius = 260, life = 0.52) {
      if (reduce()) return;
      const cols = (TIER_COL[rar] || TIER_COL.R).parts;
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const dist = radius * (0.65 + Math.random() * 0.65);
        add({
          k: 'conv', sx: x + Math.cos(a) * dist, sy: y + Math.sin(a) * dist,
          tx: x, ty: y, t: 0, life: life * (0.7 + Math.random() * 0.5),
          col: cols[i % cols.length], sz: 2 + Math.random() * 3.5
        });
      }
    }

    function burst(x, y, rar = 'R', scale = 1) {
      if (reduce()) return;
      const cols = (TIER_COL[rar] || TIER_COL.R).parts;
      const nSparks = Math.round((rar === 'UR' ? 76 : rar === 'SSR' ? 54 : rar === 'SR' ? 32 : 18) * scale);
      const nStars = Math.round((rar === 'UR' ? 34 : rar === 'SSR' ? 22 : rar === 'SR' ? 12 : 6) * scale);
      ring(x, y, cols[1] || '#fff', (rar === 'UR' ? 460 : rar === 'SSR' ? 360 : 240) * scale, 0.58, rar === 'UR' ? 6 : 4);
      if (rar === 'SSR' || rar === 'UR') ring(x, y, '#ffffff', 300 * scale, 0.42, 3);
      for (let i = 0; i < nSparks; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = (180 + Math.random() * (rar === 'UR' ? 680 : 480)) * scale;
        add({
          k: 'spark', x, y, px: x, py: y,
          vx: Math.cos(a) * spd, vy: Math.sin(a) * spd,
          t: 0, life: 0.45 + Math.random() * 0.65,
          col: cols[i % cols.length], w: 1.8 + Math.random() * 2.4, grav: 240
        });
      }
      for (let i = 0; i < nStars; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = (90 + Math.random() * 320) * scale;
        add({
          k: rar === 'UR' && i % 2 === 0 ? 'prism' : 'star',
          x, y, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd - 60,
          t: 0, life: 0.8 + Math.random() * 1.1,
          col: cols[i % cols.length], r: (4 + Math.random() * 8) * scale,
          rot: Math.random() * Math.PI * 2, vr: (Math.random() - 0.5) * 6, grav: 110
        });
      }
    }

    function shower(rar = 'SSR', count = 24) {
      if (reduce()) return;
      const cols = (TIER_COL[rar] || TIER_COL.SSR).parts;
      for (let i = 0; i < count; i++) {
        add({
          k: rar === 'UR' ? 'prism' : 'star',
          x: Math.random() * W, y: -20 - Math.random() * 80,
          vx: (Math.random() - 0.5) * 90, vy: 110 + Math.random() * 180,
          t: 0, life: 1.6 + Math.random() * 1.4,
          col: cols[i % cols.length], r: 5 + Math.random() * 8,
          rot: Math.random() * Math.PI * 2, vr: (Math.random() - 0.5) * 5, grav: 40
        });
      }
    }

    function drawStar(c, x, y, r, rot, col, alpha) {
      c.save(); c.translate(x, y); c.rotate(rot); c.globalAlpha = alpha; c.fillStyle = col;
      c.beginPath();
      for (let i = 0; i < 8; i++) {
        const rad = i % 2 === 0 ? r : r * 0.28;
        const a = (i * Math.PI) / 4;
        if (i === 0) c.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
        else c.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      c.closePath(); c.fill(); c.restore();
    }

    function drawPrism(c, x, y, r, rot, col, alpha) {
      c.save(); c.translate(x, y); c.rotate(rot); c.globalAlpha = alpha; c.fillStyle = col;
      c.beginPath();
      c.moveTo(0, -r * 1.3); c.lineTo(r * 0.72, 0); c.lineTo(0, r * 1.3); c.lineTo(-r * 0.72, 0);
      c.closePath(); c.fill(); c.restore();
    }

    function loop(now) {
      if (!running) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const sec = now * 0.001;

      bCtx.clearRect(0, 0, W, H);
      const tc = TIER_COL[ambientRar] || TIER_COL.R;
      const gr = bCtx.createRadialGradient(W * 0.5, H * 0.45, 0, W * 0.5, H * 0.45, Math.max(W, H) * 0.55);
      gr.addColorStop(0, tc.c1 + '22');
      gr.addColorStop(0.5, tc.c2 + '10');
      gr.addColorStop(1, 'transparent');
      bCtx.fillStyle = gr;
      bCtx.fillRect(0, 0, W, H);

      for (const s of stars) {
        const a = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(sec * s.sp + s.ph));
        bCtx.fillStyle = 'rgba(255,255,255,' + a.toFixed(2) + ')';
        bCtx.beginPath(); bCtx.arc(s.x, s.y, s.r, 0, Math.PI * 2); bCtx.fill();
      }

      fCtx.clearRect(0, 0, W, H);
      fCtx.save();
      fCtx.globalCompositeOperation = 'lighter';
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.t += dt;
        if (p.t >= p.life) { parts.splice(i, 1); continue; }
        const u = p.t / p.life;
        if (p.k === 'ring') {
          const ease = 1 - Math.pow(1 - u, 3);
          const rad = 18 + p.maxR * ease;
          fCtx.strokeStyle = p.col;
          fCtx.globalAlpha = (1 - u) * 0.9;
          fCtx.lineWidth = Math.max(1, p.lw * (1 - u * 0.7));
          fCtx.beginPath(); fCtx.arc(p.x, p.y, rad, 0, Math.PI * 2); fCtx.stroke();
        } else if (p.k === 'conv') {
          const ease = u * u * u;
          const x = p.sx + (p.tx - p.sx) * ease;
          const y = p.sy + (p.ty - p.sy) * ease;
          const px = p.sx + (p.tx - p.sx) * Math.max(0, ease - 0.16);
          const py = p.sy + (p.ty - p.sy) * Math.max(0, ease - 0.16);
          fCtx.strokeStyle = p.col; fCtx.globalAlpha = Math.sin(u * Math.PI) * 0.95;
          fCtx.lineWidth = p.sz; fCtx.lineCap = 'round';
          fCtx.beginPath(); fCtx.moveTo(px, py); fCtx.lineTo(x, y); fCtx.stroke();
        } else if (p.k === 'spark') {
          p.px = p.x; p.py = p.y;
          p.vx *= Math.max(0, 1 - 2.3 * dt);
          p.vy = p.vy * Math.max(0, 1 - 2.3 * dt) + p.grav * dt;
          p.x += p.vx * dt; p.y += p.vy * dt;
          fCtx.strokeStyle = p.col; fCtx.globalAlpha = 1 - u;
          fCtx.lineWidth = p.w; fCtx.lineCap = 'round';
          fCtx.beginPath(); fCtx.moveTo(p.px, p.py); fCtx.lineTo(p.x, p.y); fCtx.stroke();
        } else if (p.k === 'star' || p.k === 'prism') {
          p.vx *= Math.max(0, 1 - 1.1 * dt);
          p.vy = p.vy * Math.max(0, 1 - 1.1 * dt) + p.grav * dt;
          p.x += p.vx * dt; p.y += p.vy * dt;
          p.rot += p.vr * dt;
          const a = u < 0.15 ? u / 0.15 : (1 - u);
          if (p.k === 'prism') drawPrism(fCtx, p.x, p.y, p.r, p.rot, p.col, a);
          else drawStar(fCtx, p.x, p.y, p.r, p.rot, p.col, a);
        }
      }
      fCtx.restore();
      raf = requestAnimationFrame(loop);
    }

    return { start, stop, setRar, ring, converge, burst, shower };
  })();

  // ================================================================
  // Shared Overlay Elements (Skip, Orb, Flash, Summary Bar, Cut-In)
  // ================================================================
  let ui = null;
  function ensureUI() {
    if (ui) return ui;
    const pk = $('pack');
    if (!pk) return null;

    const skipBtn = document.createElement('button');
    skipBtn.id = 'gv2Skip';
    skipBtn.type = 'button';
    skipBtn.className = 'gv2-skip hidden';
    skipBtn.innerHTML = 'Skip <span aria-hidden="true">»</span>';
    pk.appendChild(skipBtn);

    const orb = document.createElement('div');
    orb.id = 'gv2Orb';
    orb.className = 'gv2-orb';
    orb.setAttribute('aria-hidden', 'true');
    const stage = pk.querySelector('.pk-stage');
    if (stage) stage.prepend(orb);

    const flash = document.createElement('div');
    flash.id = 'gv2Flash';
    flash.className = 'gv2-tier-flash';
    flash.setAttribute('aria-hidden', 'true');
    pk.appendChild(flash);

    const sumBar = document.createElement('div');
    sumBar.id = 'gv2SumBar';
    sumBar.className = 'gv2-sum-bar hidden';
    const actions = pk.querySelector('.pk-actions');
    if (actions) actions.before(sumBar);

    const cut = document.createElement('div');
    cut.id = 'gv2Cut';
    cut.setAttribute('role', 'button');
    cut.setAttribute('tabindex', '0');
    cut.setAttribute('aria-label', 'Continue reveal');
    cut.innerHTML =
      '<div class="gv2-cut-rays" aria-hidden="true"></div>' +
      '<div class="gv2-cut-halo" aria-hidden="true"></div>' +
      '<div class="gv2-cut-band" aria-hidden="true"></div>' +
      '<div class="gv2-cut-art-wrap">' +
        '<img id="gv2CutImg" class="gv2-cut-img" alt="">' +
        '<div id="gv2CutIcon" class="gv2-cut-icon hidden"></div>' +
      '</div>' +
      '<div class="gv2-cut-banner">' +
        '<div class="gv2-cut-badges">' +
          '<span id="gv2CutRar" class="gv2-cut-rar">SSR</span>' +
          '<span id="gv2CutNew" class="gv2-cut-new">NEW!</span>' +
        '</div>' +
        '<div id="gv2CutStars" class="gv2-cut-stars" aria-hidden="true"></div>' +
        '<b id="gv2CutName" class="gv2-cut-name"></b>' +
        '<small id="gv2CutSub" class="gv2-cut-sub"></small>' +
      '</div>' +
      '<p class="gv2-cut-tap">Tap anywhere to continue</p>';
    pk.appendChild(cut);

    ui = { pk, skipBtn, orb, flash, sumBar, cut };
    return ui;
  }

  function triggerFlash(isUR = false) {
    if (!ui || reduce()) return;
    const f = ui.flash;
    f.className = 'gv2-tier-flash';
    void f.offsetWidth;
    f.classList.add(isUR ? 'ur' : 'go');
  }

  function triggerShake(target, heavy = false) {
    if (!target || reduce()) return;
    const cls = heavy ? 'gv2-shake-lg' : 'gv2-shake-sm';
    target.classList.remove('gv2-shake-sm', 'gv2-shake-lg');
    void target.offsetWidth;
    target.classList.add(cls);
    setTimeout(() => target.classList.remove(cls), 620);
  }

  function resolveArtSrc(it) {
    if (!it.img) return '';
    const pose = it.img.match(/aoi-(night-satin-champagne|night-satin|night-robe|swim-b1|swim-b3|swim-ur1)\.webp$/);
    const rinPose = it.img.match(/(rin-(?:swim|night)-(?:b4|b5|ur1))\.webp$/);
    return pose ? ('gacha/' + pose[1] + '.webp') : rinPose ? ('rin/gacha/' + rinPose[1] + '.webp') : it.img;
  }

  // ================================================================
  // Full-Screen Character Reveal Cut-In
  // ================================================================
  function showCutIn(it, opts = {}) {
    ensureUI();
    return new Promise((resolve) => {
      const cut = ui.cut;
      const rar = it.rar || 'SR';
      const R = (typeof RARITY !== 'undefined' && RARITY[rar]) || { stars: 4, color: '#fbbf24' };
      const imgEl = $('gv2CutImg'), icoEl = $('gv2CutIcon');
      const rarEl = $('gv2CutRar'), newEl = $('gv2CutNew'), starsEl = $('gv2CutStars');
      const nameEl = $('gv2CutName'), subEl = $('gv2CutSub');

      cut.dataset.rar = rar;
      cut.classList.remove('on', 'sil', 'revealed', 'out');
      rarEl.textContent = rar;
      nameEl.textContent = it.name || '';
      subEl.textContent = it.sub || '';
      starsEl.innerHTML = '';

      if (it.tag) {
        newEl.textContent = it.tag;
        newEl.className = 'gv2-cut-new' + (it.tag === 'NEW!' ? '' : ' is-dupe');
      } else {
        newEl.className = 'gv2-cut-new hidden';
      }

      if (it.img) {
        imgEl.src = resolveArtSrc(it);
        imgEl.classList.remove('hidden');
        icoEl.classList.add('hidden');
      } else if (it.icon) {
        icoEl.innerHTML = '<svg viewBox="0 0 64 64">' + it.icon + '</svg>';
        icoEl.classList.remove('hidden');
        imgEl.classList.add('hidden');
      } else {
        imgEl.classList.add('hidden');
        icoEl.classList.add('hidden');
      }

      VFX.setRar(rar);
      void cut.offsetWidth;
      cut.classList.add('on', 'sil');
      playSfx('whoosh');

      const silDelay = reduce() || opts.instant ? 40 : (rar === 'UR' ? 560 : rar === 'SSR' ? 360 : 160);
      let revealed = false, finished = false, timers = [];
      const later = (fn, ms) => { const id = setTimeout(fn, ms); timers.push(id); return id; };

      function revealNow() {
        if (revealed || finished) return;
        revealed = true;
        cut.classList.remove('sil');
        cut.classList.add('revealed');

        const cx = innerWidth * 0.58, cy = innerHeight * 0.48;
        VFX.burst(cx, cy, rar, rar === 'UR' ? 1.35 : rar === 'SSR' ? 1.1 : 0.85);
        if (rar === 'SSR' || rar === 'UR') {
          triggerFlash(rar === 'UR');
          triggerShake(cut, rar === 'UR');
          VFX.shower(rar, rar === 'UR' ? 34 : 20);
        }
        playSfx(rar === 'UR' ? 'pullUR' : rar === 'SSR' ? 'pullSSR' : 'pullSR');

        const nStars = Math.max(3, Math.min(6, R.stars || (rar === 'UR' ? 5 : rar === 'SSR' ? 4 : 3)));
        for (let i = 0; i < nStars; i++) {
          const sp = document.createElement('span');
          sp.className = 'gv2-star';
          sp.textContent = '★';
          starsEl.appendChild(sp);
          later(() => { sp.classList.add('pop'); playSfx('starPop', i); }, 160 + i * 95);
        }

        if (it.tag === 'NEW!') later(() => playSfx('newBadge'), 220 + nStars * 95);
        if (it.say && typeof S !== 'undefined' && S.voiceOn && typeof speak === 'function') {
          later(() => speak(it.say), 520);
        }
      }

      if (rar === 'UR' && !reduce() && !opts.instant) {
        VFX.converge(innerWidth * 0.62, innerHeight * 0.48, 'UR', 36, 300, 0.52);
      } else if (rar === 'SSR' && !reduce() && !opts.instant) {
        VFX.converge(innerWidth * 0.62, innerHeight * 0.48, 'SSR', 24, 240, 0.34);
      }
      later(revealNow, silDelay);

      let canClose = false;
      later(() => { canClose = true; }, silDelay + 360);

      function close() {
        if (finished) return;
        if (!revealed) { revealNow(); canClose = true; return; }
        if (!canClose) { canClose = true; return; }
        finished = true;
        timers.forEach(clearTimeout);
        cut.removeEventListener('click', close);
        cut.removeEventListener('keydown', onKey);
        if (typeof stopSpeech === 'function') stopSpeech();
        playSfx('click');
        cut.classList.add('out');
        setTimeout(() => {
          cut.classList.remove('on', 'sil', 'revealed', 'out');
          resolve();
        }, 230);
      }
      function onKey(e) { if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') { e.preventDefault(); close(); } }
      cut.addEventListener('click', close);
      cut.addEventListener('keydown', onKey);
    });
  }

  // ================================================================
  // Main A+ openPack Replacement
  // ================================================================
  async function openPackV2({ title, sub, items, goLabel = 'Collect', theme = 'gift', again = null, pkArt = null, note = '', pityStart = null }) {
    ensureUI();
    const el = $('pack'), pack = $('pkPack'), wrap = $('pkCards'), hint = $('pkHint');
    const skipBtn = ui.skipBtn, orb = ui.orb, sumBar = ui.sumBar;

    await new Promise(requestAnimationFrame);
    const best = items.reduce((a, b) => (RANK[b.rar] > RANK[a] ? b.rar : a), 'R');
    el.classList.add('gv2');
    el.classList.remove('gv2-summary', 'revealed', 'quake');
    el.dataset.theme = theme;
    el.dataset.best = best;
    el.style.setProperty('--rc', RARITY[best].color);

    $('pkBeam').className = 'pk-beam';
    $('pkConfetti').innerHTML = '';
    $('pkCut').classList.add('hidden');
    $('pkTitle').textContent = title;
    $('pkSub').textContent = sub;
    $('pkCount').textContent = '×' + items.length;
    sumBar.classList.add('hidden');
    sumBar.innerHTML = '';

    pack.className = 'pk-pack' + (TOP[best] ? ' hot' : '') + ' pk-n' + (items.length > 3 ? 10 : items.length);
    pack.disabled = false;

    const art = $('pkArt');
    art.className = 'pk-art';
    art.src = 'portrait.webp';
    const logoB = document.querySelector('.pk-logo b');
    if (logoB && typeof TUTORS !== 'undefined' && TUTORS[S.tutor]) logoB.textContent = TUTORS[S.tutor].name;
    if (typeof isAoi === 'function' && !isAoi() && typeof TUTORS !== 'undefined' && TUTORS[S.tutor]) {
      art.src = TUTORS[S.tutor].sprite || TUTORS.rin.sprite;
    }
    if (theme === 'swim') {
      art.src = pkArt || 'sprites/aoi-swim-b4.webp';
      art.className = 'pk-art full';
    }
    art.decoding = 'async';
    $('pkShards').innerHTML = '';

    wrap.className = 'pk-cards n' + (items.length > 3 ? 10 : items.length);
    await new Promise(requestAnimationFrame);
    wrap.innerHTML = items.map(packCard).join('');
    items.forEach(it => {
      if (it.img) {
        if (typeof preload === 'function') preload(it.img);
        if (it.rar !== 'R') { const im = new Image(); im.decoding = 'async'; im.src = resolveArtSrc(it); }
      }
    });

    hint.textContent = 'Tap pack to summon';
    hint.classList.remove('hidden', 'gx-note');
    $('pkGo').classList.add('hidden');
    $('pkAgain').classList.add('hidden');
    $('pkSkip').classList.add('hidden');
    $('pkGo').textContent = goLabel;
    skipBtn.classList.remove('hidden');

    const dec = (im) => (im && im.decode ? im.decode().catch(() => {}) : null);
    wrap.querySelectorAll('img').forEach(dec);
    await Promise.race([dec(art), sleep(350)]);

    el.classList.remove('hidden');
    document.body.classList.add('pk-open');
    VFX.start('R');
    if (typeof hypePackStart === 'function') hypePackStart({ items, pityStart });

    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    await sleep(25);
    pack.classList.add('in');
    playSfx('packAppear');

    let skipped = false;
    let speedUp = false;
    let skipResolvers = [];
    const wakeAll = () => { const list = skipResolvers; skipResolvers = []; list.forEach(fn => fn()); };
    const wait = (ms) => {
      if (skipped || speedUp) return Promise.resolve();
      return new Promise(r => {
        const id = setTimeout(r, ms);
        skipResolvers.push(() => { clearTimeout(id); r(); });
      });
    };

    skipBtn.onclick = (e) => {
      e.stopPropagation();
      playSfx('skipClick');
      skipped = true;
      speedUp = true;
      skipBtn.classList.add('hidden');
      wakeAll();
    };

    const tilt = pack.querySelector('.pk-tilt');
    const onMove = (e) => {
      const r = pack.getBoundingClientRect();
      const x = (e.clientX - r.left) / Math.max(1, r.width) - 0.5;
      const y = (e.clientY - r.top) / Math.max(1, r.height) - 0.5;
      tilt.style.setProperty('--ry', (x * 24).toFixed(1) + 'deg');
      tilt.style.setProperty('--rx', (-y * 18).toFixed(1) + 'deg');
      tilt.style.setProperty('--gx', (50 + x * 90) + '%');
      tilt.style.setProperty('--gy', (50 + y * 90) + '%');
    };
    el.addEventListener('pointermove', onMove);

    await new Promise(res => {
      if (skipped) return res();
      const done = (e) => {
        // the summon click must not bubble on to the fast-forward handler added right after this resolves
        if (e && e.stopPropagation) e.stopPropagation();
        pack.removeEventListener('click', done);
        hint.removeEventListener('click', done);
        res();
      };
      pack.addEventListener('click', done);
      hint.addEventListener('click', done);
      skipResolvers.push(done);
    });

    el.removeEventListener('pointermove', onMove);
    tilt.style.setProperty('--rx', '0deg');
    tilt.style.setProperty('--ry', '0deg');
    pack.disabled = true;
    hint.classList.add('hidden');

    const cx = innerWidth * 0.5, cy = innerHeight * 0.48;
    // Fast-forward only on a NEW pointerdown that starts after the summon animation began, and never
    // within 400 ms of the summon (the summon tap's own click/pointer events must not cancel the beats).
    const summonAt = performance.now();
    let fastArmed = false;
    const onFastTap = (e) => {
      if (!fastArmed || performance.now() - summonAt < 400) return;
      if (e.target.closest && e.target.closest('#gv2Skip')) return;
      speedUp = true;
      wakeAll();
    };
    el.addEventListener('pointerdown', onFastTap);
    setTimeout(() => { fastArmed = true; }, 400);

    if (!skipped && !reduce()) {
      const steps = ['R', 'SR', 'SSR', 'UR'].slice(0, RANK[best] + 1);
      playSfx('charge');
      orb.className = 'gv2-orb on';
      for (let i = 0; i < steps.length; i++) {
        if (skipped || speedUp) break;
        const tRar = steps[i];
        const tc = TIER_COL[tRar];
        VFX.setRar(tRar);
        orb.style.setProperty('--gv2-c1', tc.c1);
        orb.style.setProperty('--gv2-c2', tc.c2);
        orb.classList.toggle('ur', tRar === 'UR');
        orb.classList.add('pulse');
        setTimeout(() => orb.classList.remove('pulse'), 220);

        if (tRar === 'UR') {
          playSfx('urHeartbeat');
          await wait(380);
          if (skipped || speedUp) break;
          triggerFlash(true);
          triggerShake(el, true);
        } else if (tRar === 'SSR') {
          triggerShake(el, false);
        }

        playSfx('tierTick', i);
        VFX.converge(cx, cy, tRar, 18 + i * 10, 220 + i * 45, 0.42);
        VFX.ring(cx, cy, tc.c1, 180 + i * 70, 0.45, 3 + i);
        tilt.style.setProperty('--sk', (3 + i * 2) + 'px');
        pack.classList.add('shake');
        await wait(tRar === 'UR' ? 460 : tRar === 'SSR' ? 380 : 280);
      }
      pack.classList.remove('shake');
    }

    el.removeEventListener('pointerdown', onFastTap);
    VFX.setRar(best);

    if (!skipped) {
      pack.classList.add('slit');
      await wait(130);
      playSfx('tear', best);
      pack.classList.add('torn');
      if (typeof foilShards === 'function') foilShards();
      VFX.burst(cx, cy, best, best === 'UR' ? 1.4 : best === 'SSR' ? 1.15 : 0.85);
      $('pkBeam').style.setProperty('--bc', RARITY[best].color);
      $('pkBeam').className = 'pk-beam on b-' + best;
      if (TOP[best]) {
        triggerFlash(best === 'UR');
        triggerShake(el, best === 'UR');
      }
      await wait(TOP[best] ? 420 : 280);
      $('pkBeam').classList.add('fade');
    }
    orb.className = 'gv2-orb';

    const cards = [...wrap.children];
    const box = wrap.getBoundingClientRect();
    cards.forEach((c, i) => {
      const r = c.getBoundingClientRect();
      c.style.setProperty('--sx', (box.left + box.width / 2 - (r.left + r.width / 2)) + 'px');
      c.style.setProperty('--sy', (box.top + box.height / 2 - (r.top + r.height / 2)) + 'px');
      c.style.setProperty('--sr', (Math.random() * 8 - 4).toFixed(1) + 'deg');
      c.style.setProperty('--fi', (i - (cards.length - 1) / 2).toFixed(1));
      c.style.zIndex = i + 1;
    });

    wrap.classList.add('stacked', 'rise');
    void wrap.offsetWidth;
    wrap.classList.add('show', 'emerging');
    requestAnimationFrame(() => wrap.classList.remove('rise'));
    setTimeout(() => pack.classList.add('gone'), skipped ? 0 : 220);

    if (!skipped) {
      playSfx('whoosh');
      await wait(420);
      wrap.classList.remove('emerging');
      // Restored card shuffle (multi-pull) / spin (single-pull) with layered SFX & tap-to-skip
      if (!reduce() && !skipped) {
        const ac = new AbortController();
        const skipShuf = () => ac.abort();
        wrap.addEventListener('click', skipShuf, { once: true, signal: ac.signal });
        if (items.length > 1) {
          wrap.classList.add('shuffle');
          playSfx('shuffle');
          setTimeout(() => { if (!ac.signal.aborted && !skipped) VFX.converge(cx, cy, best, 14, 190, 0.5); }, 320);
          await Promise.race([
            wait(1320),
            new Promise(r => ac.signal.addEventListener('abort', r, { once: true })),
          ]);
          wrap.classList.remove('shuffle');
        } else {
          wrap.classList.add('spin');
          playSfx('roll');
          await Promise.race([
            wait(1000),
            new Promise(r => ac.signal.addEventListener('abort', r, { once: true })),
          ]);
          wrap.classList.remove('spin');
        }
        ac.abort();
      }
      cards.forEach((c, i) => {
        c.style.transitionDelay = (i * 58) + 'ms';
        setTimeout(() => playSfx('deal', i), i * 58);
      });
      wrap.classList.remove('stacked');
      await wait(380 + cards.length * 58);
      cards.forEach(c => { c.style.transitionDelay = ''; });
    } else {
      wrap.classList.remove('emerging', 'stacked');
      pack.classList.add('gone');
    }

    let left = cards.length;
    let summaryShown = false;

    function showSummary() {
      if (summaryShown) return;
      summaryShown = true;
      hint.classList.add('hidden');
      skipBtn.classList.add('hidden');
      $('pkSkip').classList.add('hidden');
      el.classList.add('revealed', 'gv2-summary');

      if (items.length > 1) {
        const counts = { UR: 0, SSR: 0, SR: 0, R: 0 };
        let newCount = 0;
        items.forEach((it, idx) => {
          counts[it.rar] = (counts[it.rar] || 0) + 1;
          if (it.tag === 'NEW!') newCount++;
          if (it.rar === best) {
            cards[idx].classList.add('gv2-best');
            const badge = document.createElement('span');
            badge.className = 'gv2-best-badge';
            badge.textContent = best === 'UR' ? '★ UR PULL' : best === 'SSR' ? '★ BEST PULL' : '★ BEST';
            cards[idx].appendChild(badge);
          }
        });
        const pills = [];
        for (const k of ['UR', 'SSR', 'SR', 'R']) {
          if (counts[k]) pills.push('<span class="gv2-pill p-' + k + '">' + counts[k] + ' ' + k + '</span>');
        }
        if (newCount) pills.push('<span class="gv2-pill p-new">' + newCount + ' NEW</span>');
        sumBar.innerHTML = pills.join('');
        sumBar.classList.remove('hidden');
      }

      playSfx('summary', best);
      if (TOP[best]) VFX.shower(best, best === 'UR' ? 28 : 16);
      if (typeof payoffSummary === 'function') payoffSummary(items);
      if (note) {
        hint.textContent = note;
        hint.classList.remove('hidden');
        hint.classList.add('gx-note');
      }
      $('pkGo').classList.remove('hidden');
      if (again) {
        const ok = again.ok();
        const b = $('pkAgain');
        b.innerHTML = esc(again.label) + '<small>' + esc(again.price) + '</small>';
        b.disabled = !ok;
        b.title = ok ? '' : 'Not enough yen';
        b.classList.remove('hidden');
      }
    }

    const flipCard = async (c, i, fast = false) => {
      if (c.dataset.state) return;
      c.dataset.state = '1';
      const it = items[i];
      const rar = it.rar;
      const rect = c.getBoundingClientRect();
      const cardX = rect.left + rect.width / 2;
      const cardY = rect.top + rect.height / 2;

      if (!fast && !reduce() && rar !== 'R') {
        c.classList.add('charge');
        VFX.converge(cardX, cardY, rar, rar === 'UR' ? 26 : 16, 130, 0.34);
        if (TOP[rar]) {
          playSfx('charge');
          await sleep(rar === 'UR' ? 460 : 320);
        } else {
          await sleep(160);
        }
        c.classList.remove('charge');
      }

      c.classList.add('flip');
      VFX.burst(cardX, cardY, rar, fast ? 0.55 : (rar === 'UR' ? 1.15 : rar === 'SSR' ? 0.9 : 0.65));
      if (!fast || rar === 'UR' || rar === 'SSR') {
        playSfx(rar === 'R' ? 'pullR' : rar === 'SR' ? 'pullSR' : rar === 'SSR' ? 'pullSSR' : 'pullUR');
      } else {
        playSfx('flip');
      }
      if (typeof hypeOnFlip === 'function') hypeOnFlip(c, it);
      if (TOP[rar] && typeof heartsUp === 'function') heartsUp(4);

      if (it.cut && (!fast || (rar === 'UR' && it.tag === 'NEW!' && !skipped))) {
        await sleep(fast ? 120 : 360);
        await showCutIn(it, { instant: fast });
      }

      if (--left === 0) {
        await sleep(fast ? 180 : 380);
        showSummary();
      }
    };

    const flipAllFast = async () => {
      skipBtn.classList.add('hidden');
      if (ui && ui.cut && ui.cut.classList.contains('on')) ui.cut.click();
      skipped = true;
      for (let i = 0; i < cards.length; i++) {
        if (!cards[i].dataset.state) {
          flipCard(cards[i], i, true);
          await sleep(45);
        }
      }
    };

    if (skipped) {
      await flipAllFast();
    } else {
      hint.textContent = cards.length > 1 ? 'Tap cards to reveal (or Skip »)' : 'Tap card to reveal';
      hint.classList.remove('hidden');
      skipBtn.onclick = (e) => {
        e.stopPropagation();
        playSfx('skipClick');
        flipAllFast();
      };
    }

    cards.forEach((c, i) => {
      c.onclick = () => {
        if (summaryShown && items[i].cut) {
          showCutIn(items[i], { instant: false });
          return;
        }
        flipCard(c, i, false);
      };
    });

    el.onclick = (ev) => {
      if (summaryShown) return;
      if (ev.target.closest('button,.pk-card,#gv2Cut,.hy-bar')) return;
      const nextIdx = cards.findIndex(c => !c.dataset.state);
      if (nextIdx >= 0) flipCard(cards[nextIdx], nextIdx, false);
    };

    const choice = await new Promise(res => {
      $('pkGo').onclick = () => res('go');
      $('pkAgain').onclick = () => { if (!$('pkAgain').disabled) res('again'); };
    });

    $('pkGo').onclick = $('pkAgain').onclick = el.onclick = skipBtn.onclick = null;
    if (typeof hypePackEnd === 'function') hypePackEnd();
    if (typeof payoffPackEnd === 'function') payoffPackEnd(items);
    playSfx('click');

    if (choice === 'go') {
      VFX.stop();
      el.classList.add('hidden');
      el.classList.remove('gv2-summary');
      document.body.classList.remove('pk-open');
      if (typeof squash === 'function') squash();
    }
    return choice;
  }

  if (typeof openPack === 'function') {
    window.openPack = openPackV2;
  }

  window.GACHA_DEBUG = {
    async pull({ rarities = ['UR'], theme = 'swim', title = 'Swimsuit Gacha' } = {}) {
      const pool = (typeof swimPool === 'function' ? swimPool('swim') : []);
      const pickFor = (rar, idx) => {
        const matches = pool.filter(s => s.rar === rar);
        const suit = matches.length ? matches[idx % matches.length] : (pool[idx % Math.max(1, pool.length)] || { id: 'swim-ur1', name: 'Starlight Bikini', sprite: 'sprites/aoi-swim-ur1.webp' });
        const owner = typeof ownerOf === 'function' ? ownerOf(suit.id) : 'aoi';
        const tName = (typeof TUTORS !== 'undefined' && TUTORS[owner] && TUTORS[owner].name) || 'Aoi';
        return {
          rar,
          name: suit.name || 'Test Outfit',
          img: (suit.gacha && typeof ART !== 'undefined' && ART.has(suit.gacha)) ? suit.gacha : suit.sprite,
          tag: idx % 3 === 2 ? '+¥250' : 'NEW!',
          cut: rar !== 'R',
          owner,
          sub: tName + ' · Summer swimsuit'
        };
      };
      const items = rarities.map((r, i) => pickFor(r, i));
      return openPackV2({
        title: items.length === 10 ? title + ' ×10' : title,
        sub: 'Summer Swimsuit Pack',
        items,
        goLabel: 'Collect',
        theme,
        pityStart: 12
      });
    },
    testAudio() {
      if (typeof GACHA_AUDIO === 'undefined') return { ok: false, reason: 'GACHA_AUDIO missing' };
      const orig = typeof AUDIO !== 'undefined' ? AUDIO.prefs.sfx : 0.7;
      if (typeof AUDIO !== 'undefined') AUDIO.prefs.sfx = 0;
      const muted = GACHA_AUDIO.play('pullUR');
      if (typeof AUDIO !== 'undefined') AUDIO.prefs.sfx = orig;
      const unmuted = GACHA_AUDIO.play('click');
      return { ok: muted === false && unmuted === true, muted, unmuted, vol: GACHA_AUDIO.sfxVol() };
    }
  };

  return { openPackV2, showCutIn, VFX };
})();
