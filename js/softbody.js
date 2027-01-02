/* Dec 28: soft body for the new-style sprites (Aoi's 20 outfits, Rin's 15). The sprite is drawn on a WebGL grid
   with smooth sampling, so the breathing no longer shimmers (the old SVG displacement filter sampled pixel by pixel)
   and the chest gets a small, quickly settling sway. Head and face never move (the eyes and face layers sit on them),
   the field fades to zero well inside the arms, and nothing else of the body bends. Plain WebGL, no libraries. */
'use strict';
const softBody = (() => {
  const W = 1280, H = 1640, CX = 630, CY = 700, RX = 150, RY = 100; // chest box in sprite px (measured on Aoi and Rin)
  const BREATH = 1.45, BOUNCE = 2.35; // subtle, realistic max px in sprite space
  let gl = null, cv = null, prog = null, buf = null, idx = null, nIdx = 0, U = {}, tex = new Map(), pendingTex = new Set(), rastCv = null, probeCv = null, lastBodyCls = '', lastFilter = '', failed = false;
  // spring for the chest: ~3.2 Hz, damping ratio 0.22 (settles in under a second)
  const K = Math.pow(2 * Math.PI * 2.85, 2), C = 2 * 0.28 * 2 * Math.PI * 2.85;
  let pos = 0, vel = 0, lastT = 0, lastDrive = 0, lastDriveV = 0, lastSrc = '', breathB = 0;
  const VS = `attribute vec2 p; uniform float uBreath, uBounce, uSway; varying vec2 vUv;
    float ss(float a, float b, float v){ float t = clamp((v - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
    void main(){ vec2 q = p; // sprite px
      float rise = ss(525.0, 610.0, q.y) * (1.0 - ss(720.0, 880.0, q.y)) * (1.0 - ss(250.0, 330.0, abs(q.x - ${CX}.0)));
      float dx = (q.x - ${CX}.0) / ${RX}.0, dy = (q.y - ${CY}.0) / ${RY}.0;
      float chest = exp(-(dx * dx * dx * dx) - dy * dy) * ss(530.0, 610.0, q.y);
      vec2 o = vec2(uSway * chest, -uBreath * rise - uBounce * chest);
      vUv = p / vec2(${W}.0, ${H}.0); // sample the original place, draw at the moved one
      vec2 d = (q + o) / vec2(${W}.0, ${H}.0);
      gl_Position = vec4(d.x * 2.0 - 1.0, 1.0 - d.y * 2.0, 0.0, 1.0); }`;
  const FS = `precision mediump float; uniform sampler2D t; uniform float a; varying vec2 vUv; void main(){ gl_FragColor = texture2D(t, vUv) * a; }`;
  function init(wrap) {
    if (gl || failed) return !!gl;
    cv = document.createElement('canvas'); cv.id = 'charGL'; cv.width = W; cv.height = H; cv.setAttribute('aria-hidden', 'true');
    cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;display:none';
    gl = cv.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: true });
    if (!gl) { failed = true; return false; }
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    try { prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('link'); }
    catch (e) { console.warn('softBody off:', e); failed = true; gl = null; return false; }
    // grid: dense over the torso, 8 px rows/cols, so every edge bends as a smooth curve
    const nx = 161, ny = 206, v = new Float32Array(nx * ny * 2);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { v[(j * nx + i) * 2] = i * W / (nx - 1); v[(j * nx + i) * 2 + 1] = j * H / (ny - 1); }
    const ix = new Uint16Array((nx - 1) * (ny - 1) * 6); let k = 0;
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i; ix.set([a, a + 1, a + nx, a + 1, a + nx + 1, a + nx], k); k += 6; }
    // 161*206 = 33166 vertices: fits 16-bit indices
    buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
    idx = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW); nIdx = k;
    gl.useProgram(prog); const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    ['uBreath', 'uBounce', 'uSway', 't', 'a'].forEach((n) => { U[n] = gl.getUniformLocation(prog, n); });
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); off(); failed = true; });
    wrap.insertBefore(cv, wrap.firstChild);
    return true;
  }
  function uploadTex(src, source) {
    if (!gl || tex.has(src)) return tex.get(src) || null;
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach((p) => gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    tex.set(src, t);
    if (tex.size > 8) { const [k0, t0] = tex.entries().next().value; gl.deleteTexture(t0); tex.delete(k0); } // keep a few poses warm
    return t;
  }
  function rasterizeSvg(src, img, tries) {
    if (!gl || tex.has(src)) { pendingTex.delete(src); return; }
    // Probe on a tiny CPU-backed 16x16 canvas (willReadFrequently) to avoid GPU ReadPixels stalls
    if (!probeCv) { probeCv = document.createElement('canvas'); probeCv.width = 16; probeCv.height = 16; }
    const pctx = probeCv.getContext('2d', { willReadFrequently: true });
    pctx.clearRect(0, 0, 16, 16);
    try { pctx.drawImage(img, 0, 0, 16, 16); } catch { pendingTex.delete(src); return; }
    const d = pctx.getImageData(4, 4, 8, 8).data;
    let painted = false;
    for (let i = 3; i < d.length; i += 4) { if (d[i] > 16) { painted = true; break; } }
    if (painted) {
      if (!rastCv) { rastCv = document.createElement('canvas'); rastCv.width = W; rastCv.height = H; }
      const ctx = rastCv.getContext('2d');
      ctx.clearRect(0, 0, W, H);
      try { ctx.drawImage(img, 0, 0, W, H); uploadTex(src, rastCv); } catch {}
      pendingTex.delete(src);
    } else if (tries < 20) { setTimeout(() => rasterizeSvg(src, img, tries + 1), 60); }
    else { pendingTex.delete(src); }
  }
  function texFor(img) {
    const src = img.currentSrc || img.src; let t = tex.get(src);
    if (t) return t;
    if (!img.complete || !img.naturalWidth) return null;
    if (/\.svg(\?|#|$)/i.test(src)) {
      if (!pendingTex.has(src)) {
        pendingTex.add(src);
        (img.decode ? img.decode() : Promise.resolve()).catch(() => {}).then(() => rasterizeSvg(src, img, 0));
      }
      return null;
    }
    return uploadTex(src, img);
  }
  function off() { if (cv) cv.style.display = 'none'; const w = $('charWrap'); if (w) w.classList.remove('gl'); }
  // drive: the wrap's own vertical motion this frame (talk bob + nod), in screen px; breath: 0..1
  function frame(t, breath, drive) {
    const w = $('charWrap');
    if (!init(w)) return false;
    const imgs = [$('charImg'), $('charImg2')].map((el) => ({ el, a: +getComputedStyle(el).opacity, z: +(el.style.zIndex || 0) })).filter((o) => o.a > 0.003 && o.el.getAttribute('src')).sort((p, q) => p.z - q.z);
    if (!imgs.length) return false;
    const texs = imgs.map((o) => texFor(o.el)); if (texs.some((x) => !x)) return false;
    const dt = Math.min(0.05, lastT ? (t - lastT) / 1000 : 0.016); lastT = t;
    // forces: the chest lags behind what the body does (breath rising, the talking bob, a nod) and gets a soft kick on a new pose
    const front = imgs[imgs.length - 1].el.getAttribute('src');
    if (front !== lastSrc) { if (lastSrc) vel += 34; lastSrc = front; }
    const db = (breath - breathB) / Math.max(dt, 1e-3); breathB = breath;
    const dv = (drive - lastDrive) / Math.max(dt, 1e-3), acc = (dv - lastDriveV) / Math.max(dt, 1e-3); lastDrive = drive; lastDriveV = dv;
    const F = Math.max(-360, Math.min(360, -acc * 0.30 / (w.clientHeight / H || 1) - db * 2.2)); // subtle, realistic lag
    vel += (-K * pos - C * vel + F) * dt; pos += vel * dt; pos = Math.max(-1.1, Math.min(1.1, pos));
    cv.style.zIndex = imgs[imgs.length - 1].z;
    const bcls = document.body.className;
    if (bcls !== lastBodyCls) {
      lastBodyCls = bcls;
      const flt = getComputedStyle(imgs[imgs.length - 1].el).filter || '';
      if (flt !== lastFilter) { cv.style.filter = flt; lastFilter = flt; }
    }
    if (cv.style.display !== 'block') { cv.style.display = 'block'; w.classList.add('gl'); }
    gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform1f(U.uBreath, BREATH * breath); gl.uniform1f(U.uBounce, BOUNCE * (0.22 * breath + pos)); gl.uniform1f(U.uSway, 0.32 * Math.sin(t / 1000 * 0.7) * 0.5 + 0.18 * pos);
    imgs.forEach((o, i) => { gl.bindTexture(gl.TEXTURE_2D, texs[i]); gl.uniform1f(U.a, o.a); gl.drawElements(gl.TRIANGLES, nIdx, gl.UNSIGNED_SHORT, 0); });
    return true;
  }
  function nudge(strength = 1) { vel = Math.max(-85, Math.min(85, vel + 28 * strength)); }
  function warm(img) {
    const w = $('charWrap');
    if (!img || !init(w)) return Promise.resolve();
    const src = img.currentSrc || img.src;
    if (!src || tex.has(src)) return Promise.resolve();
    texFor(img);
    return new Promise((resolve) => {
      const start = performance.now();
      const poll = () => {
        if (tex.has(src) || performance.now() - start > 260) { resolve(); return; }
        texFor(img);
        requestAnimationFrame(poll);
      };
      requestAnimationFrame(poll);
    });
  }
  return { frame, off, nudge, warm };
})();
