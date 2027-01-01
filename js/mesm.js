// In-browser voices for lines that have no recorded clip (AI lessons from your slides, chat replies, quiz feedback).
// mesm-tts (Apache-2.0) runs in a Web Worker on the player's device: Aoi = Heart, Rin = Maeve, Momo = Wren.
// The models start downloading in the background soon after the page opens and are kept in the Cache API.
// js/vox.js still plays the recorded clips first; it then calls senpaiWorkerTts (js/tts.js), which this file wraps:
// mesm-tts first, then the Gemini Worker route if mesm-tts can't load or fails, then text only.
(() => {
  const GIRLS = ['aoi', 'rin', 'mio'];
  const LOAD_WAIT = 20000;   // longest a line waits for its voice to finish loading before trying Gemini
  const SYNTH_WAIT = 20000;  // longest a line waits for its audio
  const RETRY_AFTER = 60000; // after a load failure, wait this long before trying mesm-tts again

  let worker = null, workerBroken = false, seq = 0;
  const pending = new Map();  // synth id -> resolve
  const loads = {};           // girl -> { state: 'loading'|'ok'|'fail', p, at }
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const status = { engine: 'mesm-tts', loads: {}, lastSynth: null, spoken: [] };
  window.senpaiMesmStatus = status; // handy in the console

  function getWorker() {
    if (worker || workerBroken) return worker;
    try {
      worker = new Worker('js/mesm-worker.js', { type: 'module' });
      worker.onmessage = ({ data: m }) => {
        if (m.op === 'loaded') {
          const l = loads[m.girl];
          if (l) { l.state = m.ok ? 'ok' : 'fail'; l.at = Date.now(); l.done(m.ok); }
          status.loads[m.girl] = { ok: m.ok, ms: m.ms, error: m.error };
        } else if (m.op === 'audio') {
          const p = pending.get(m.id); pending.delete(m.id);
          if (p) p(m);
        }
      };
      worker.onerror = (e) => {
        workerBroken = true;
        for (const l of Object.values(loads)) { l.state = 'fail'; l.at = Date.now(); l.done(false); }
        for (const p of pending.values()) p({ ok: false, error: 'worker error' });
        pending.clear();
        try { worker.terminate(); } catch (x) {}
        worker = null;
      };
    } catch (e) { workerBroken = true; worker = null; }
    return worker;
  }

  function load(girl) {
    girl = GIRLS.includes(girl) ? girl : 'aoi';
    const l = loads[girl];
    if (l && (l.state !== 'fail' || Date.now() - l.at < RETRY_AFTER)) return l.p;
    const w = getWorker();
    if (!w) return Promise.resolve(false);
    const rec = { state: 'loading', at: Date.now() };
    rec.p = new Promise(r => { rec.done = r; });
    loads[girl] = rec;
    w.postMessage({ op: 'load', girl });
    return rec.p;
  }

  // Preload only the active tutor's voice model once the player enters the lounge (lazy-load others on switch).
  function preloadActive() {
    const active = GIRLS.includes(window.S && S.tutor) ? S.tutor : 'aoi';
    load(active);
  }
  function schedulePreload() {
    if (!document.body.classList.contains('on-title')) { setTimeout(preloadActive, 600); return; }
    const mo = new MutationObserver(() => {
      if (!document.body.classList.contains('on-title')) { mo.disconnect(); setTimeout(preloadActive, 600); }
    });
    mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }
  if (document.readyState === 'complete') schedulePreload(); else addEventListener('load', schedulePreload);

  function synth(girl, text) {
    const w = getWorker();
    if (!w) return Promise.resolve({ ok: false });
    const id = ++seq;
    return new Promise(r => { pending.set(id, r); w.postMessage({ op: 'synth', id, girl, text }); });
  }

  // ---- playback (Web Audio, unlocked by the first click like the recorded clips)
  const AC = window.AudioContext || window.webkitAudioContext;
  let ctx = null, src = null, gen = 0;
  const unlock = () => { try { if (!ctx && AC) ctx = new AC(); if (ctx && ctx.state !== 'running') { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); const s = ctx.createBufferSource(); s.buffer = ctx.createBuffer(1, 1, 22050); s.connect(ctx.destination); s.start(0); } } catch (e) {} };
  ['pointerdown', 'mousedown', 'click', 'keydown', 'touchstart', 'touchend'].forEach(ev => addEventListener(ev, unlock, true));
  function stopAudio() {
    if (src) { const s = src; src = null; try { s.onended = null; s.stop(); } catch (e) {} if (s._done) s._done(); }
  }
  // resolves true if the audio played (or was stopped on purpose), false if it couldn't play
  async function play(samples, rate, my) {
    unlock();
    if (!ctx) return false;
    if (ctx.state !== 'running') await Promise.race([Promise.resolve(ctx.resume()).catch(() => {}), wait(400)]);
    if (my !== gen) return true;
    if (ctx.state !== 'running') return false;
    stopAudio();
    const buf = ctx.createBuffer(1, samples.length, rate);
    buf.copyToChannel(samples, 0);
    return await new Promise(done => {
      const s = src = ctx.createBufferSource();
      const g = ctx.createGain(); g.gain.value = (typeof AUDIO !== 'undefined' && AUDIO.voiceVol) ? AUDIO.voiceVol() : 0.9;
      s.buffer = buf; s.playbackRate.value = clamp(S.speed, 0.7, 1.5); s.connect(g); g.connect(ctx.destination);
      s._done = () => { s._done = null; done(true); };
      s.onended = () => { if (src === s) src = null; if (s._done) s._done(); };
      setSpeaking(true); s.start();
    });
  }
  const ss = stopSpeech;
  stopSpeech = function (...a) { gen++; stopAudio(); return ss.apply(this, a); };

  const norm = (t) => String(t || '').replace(/[~*#_`]/g, '').replace(/\s+/g, ' ').trim();

  // -> true if mesm-tts voiced the line (or it was replaced while playing), false to let the Gemini route try
  async function mesmSpeak(text, girl, cancelled) {
    if (workerBroken || !S.voiceOn) return false;
    if (typeof VOICE !== 'undefined' && VOICE) return false; // claude.ai has its own voice
    const t = norm(text);
    if (!/[\p{L}\p{N}]/u.test(t)) return false;
    girl = GIRLS.includes(girl) ? girl : 'aoi';
    const my = ++gen;
    const stale = () => my !== gen || cancelled() || !S.voiceOn;
    const ready = await Promise.race([load(girl), wait(LOAD_WAIT).then(() => false)]);
    if (stale()) return true;
    if (!ready) return false;
    const res = await Promise.race([synth(girl, t), wait(SYNTH_WAIT).then(() => ({ ok: false }))]);
    if (stale()) return true;
    if (!res.ok || !res.samples || res.samples.length < 240) return false;
    status.lastSynth = { girl, ms: res.ms, seconds: +(res.samples.length / res.rate).toFixed(2) };
    status.spoken.push({ girl, text: t }); if (status.spoken.length > 50) status.spoken.shift();
    try { window.dispatchEvent(new CustomEvent('senpai-mesm-audio', { detail: { girl, text: t, samples: res.samples, rate: res.rate } })); } catch (e) {}
    const ok = await play(res.samples, res.rate, my);
    if (my === gen) setSpeaking(false);
    return ok;
  }

  const gemini = window.senpaiWorkerTts;
  window.senpaiWorkerTts = async function (text, girl, cancelled) {
    try { if (await mesmSpeak(text, girl, cancelled)) return true; } catch (e) {}
    if (cancelled() || !S.voiceOn) return false;
    if (typeof gemini === 'function') return gemini(text, girl, cancelled);
    return false;
  };
})();
