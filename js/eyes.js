// Dec 23 / Dec 31: Smooth, natural cursor eye tracking for all three girls.
// Each sprite in EYE_DATA has a 3-cell strip: empty eye whites (also used as sclera clip mask), iris, and lashes/glasses on top.
(() => {
  if (typeof EYE_DATA === 'undefined') return;
  let el = null, iris = null, key = '', since = 0, x = 0, y = 0, tx = 0, ty = 0, mx = null, my = null, moved = 0, nextGlance = 0, glanceBack = 0, last = 0;
  const cell = (pos) => { const d = document.createElement('div'); d.style.cssText = `position:absolute;inset:0;background-size:300% 100%;background-position:${pos} 0;background-repeat:no-repeat`; return d; };
  function make(parent) {
    el = document.createElement('div'); el.id = 'eyeLayer'; el.setAttribute('aria-hidden', 'true');
    el.style.cssText = 'position:absolute;pointer-events:none;opacity:0;overflow:hidden';
    const m = document.createElement('div'); m.style.cssText = 'position:absolute;inset:0;overflow:hidden;-webkit-mask-size:300% 100%;mask-size:300% 100%;-webkit-mask-position:0 0;mask-position:0 0;-webkit-mask-repeat:no-repeat;mask-repeat:no-repeat';
    iris = cell('50%'); m.appendChild(iris);
    el.append(cell('0%'), m, cell('100%')); el._m = m; parent.appendChild(el);
  }
  addEventListener('pointermove', (e) => { mx = e.clientX; my = e.clientY; moved = performance.now(); }, { passive: true });
  function frame(t) {
    requestAnimationFrame(frame);
    const dt = Math.min((t - last) / 1000, 0.1); last = t;
    const front = $(spriteFront), src = front && front.getAttribute('src'), base = (u) => u && u.replace(/-p\d\.(webp|svg)$/, '.$1');
    const d = src && (EYE_DATA[src] || EYE_DATA[base(src)]);
    const on = d && (isAoi() || isRin() || isMio()) && !spriteOverride && (currentExpr === 'smug' || newSwim()) && base(src) === base(spriteSrc()) && !reduceMotion.matches && !document.body.classList.contains('on-title');
    if (!on) { if (el) el.style.opacity = 0; key = ''; return; }
    if (!el) { const f = $('faceImg'); if (!f) return; make(f.parentNode); }
    if (key !== base(src)) {
      key = base(src); since = t; const url = `url("eyes/${d[5] || src.split('/').pop().replace(/-p\d\.webp$/, '.webp')}")`;
      el.style.left = d[0] / 12.8 + '%'; el.style.top = d[1] / 16.4 + '%'; el.style.width = d[2] / 12.8 + '%'; el.style.height = d[3] / 16.4 + '%';
      el.querySelectorAll('div').forEach((c) => { if (c !== el._m) c.style.backgroundImage = url; });
      el._m.style.webkitMaskImage = el._m.style.maskImage = url; x = y = tx = ty = 0;
      // R3-2: Momo's lash cell is an opaque skin rectangle. Feather its border to transparent so the patch has no straight edge.
      const mioFace = /mio-eyes/.test(url);
      const feather = 'linear-gradient(to right, transparent 0%, rgba(0,0,0,.45) 5%, #000 13%, #000 87%, rgba(0,0,0,.45) 95%, transparent 100%), linear-gradient(to bottom, transparent 0%, rgba(0,0,0,.5) 7%, #000 16%, #000 76%, rgba(0,0,0,.4) 88%, transparent 100%)';
      el.style.webkitMaskImage = el.style.maskImage = mioFace ? feather : '';
      el.style.webkitMaskSize = el.style.maskSize = mioFace ? '100% 100%' : '';
      el.style.webkitMaskRepeat = el.style.maskRepeat = mioFace ? 'no-repeat' : '';
      el.style.webkitMaskComposite = mioFace ? 'source-in' : '';
      el.style.maskComposite = mioFace ? 'intersect' : '';
    }
    el.style.zIndex = zTop + 5; el.style.opacity = t - since > 220 ? 1 : 0;
    const r = el.getBoundingClientRect();
    if (mx != null && t - moved < 2500) {
      const rx = (mx - (r.left + r.width / 2)) / (innerWidth * 0.36);
      const ry = (my - (r.top + r.height / 2)) / (innerHeight * 0.38);
      tx = Math.tanh(rx * 1.15);
      ty = Math.tanh(ry * 1.0);
      glanceBack = 0;
    } else if (glanceBack && t > glanceBack) {
      tx = 0; ty = 0; glanceBack = 0;
      nextGlance = t + 2400 + Math.random() * 3000;
    } else if (t > nextGlance) {
      const look = Math.random() < 0.42;
      if (look) {
        tx = (Math.random() * 2 - 1) * 0.65;
        ty = (Math.random() * 2 - 1) * 0.3;
        glanceBack = t + 950 + Math.random() * 900;
        nextGlance = glanceBack + 2400 + Math.random() * 3000;
      } else {
        tx = 0; ty = 0;
        nextGlance = t + 2200 + Math.random() * 2800;
      }
    }
    const k = 1 - Math.exp(-dt * 11); x += (tx - x) * k; y += (ty - y) * k;
    const iw = Math.min(d[4], 28), sx = x * iw * 0.21, sy = y * iw * 0.10;
    iris.style.transform = `translate(${sx / d[2] * 100}%,${sy / d[3] * 100}%)`;
  }
  requestAnimationFrame(frame);
})();
