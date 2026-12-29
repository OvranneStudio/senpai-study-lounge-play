// Live voices for lines that have no recorded clip (AI lessons from your slides, chat replies, quiz feedback).
// Each sentence is sent to the Cloudflare Worker (POST <WORKER_URL>/tts), which asks Gemini TTS and returns a WAV.
// The next sentence is fetched while the current one plays. Audio is cached in IndexedDB so repeats cost nothing.
// Fixed lines keep their prerecorded clips (js/vox.js). If the Worker, the key, or the daily voice limit fails,
// the line simply stays as it was before (text only on the GitHub copy). Uses WORKER_URL and playerId() from js/core.js.
(() => {
  const TTS_GIRLS = ['aoi', 'rin', 'mio'];
  const TTS_CHUNK = 600;          // characters per request (the Worker accepts up to 1000)
  const FETCH_TIMEOUT = 25000;
  const MEM_MAX = 80;             // decoded sentences kept in memory
  const DB_MAX = 1500;            // sentences kept in IndexedDB

  const workerReady = () => {
    try { return typeof workerConfigured === 'function' && workerConfigured() && typeof WORKER_URL === 'string'; } catch (e) { return false; }
  };
  const ttsUrl = () => WORKER_URL.replace(/\/+$/, '') + '/tts';
  const norm = (t) => String(t || '').replace(/[~*#_`]/g, '').replace(/\s+/g, ' ').trim();

  // Split into sentences; very long sentences are cut at commas or spaces so each request stays short.
  function splitSentences(text) {
    const t = norm(text);
    if (!t) return [];
    const raw = t.match(/[^.!?…]+(?:[.!?…]+["')\]]*)?\s*/g) || [t];
    const merged = [];
    for (const s of raw.map(x => x.trim()).filter(Boolean)) {
      // glue tiny fragments ("Mr.", "3.") onto the next sentence
      if (merged.length && merged[merged.length - 1].length < 12) merged[merged.length - 1] += ' ' + s;
      else merged.push(s);
    }
    const out = [];
    for (let s of merged) {
      while (s.length > TTS_CHUNK) {
        let cut = Math.max(s.lastIndexOf(', ', TTS_CHUNK), s.lastIndexOf('; ', TTS_CHUNK), s.lastIndexOf(': ', TTS_CHUNK));
        if (cut < TTS_CHUNK / 3) cut = s.lastIndexOf(' ', TTS_CHUNK);
        if (cut < TTS_CHUNK / 3) cut = TTS_CHUNK;
        out.push(s.slice(0, cut + 1).trim());
        s = s.slice(cut + 1).trim();
      }
      if (s) out.push(s);
    }
    return out;
  }

  // ---- cache: memory + IndexedDB
  const mem = new Map();
  function memPut(k, blob) { mem.set(k, blob); if (mem.size > MEM_MAX) mem.delete(mem.keys().next().value); }
  let dbP = null;
  function db() {
    if (dbP) return dbP;
    dbP = new Promise((res) => {
      try {
        const req = indexedDB.open('senpai-tts', 1);
        req.onupgradeneeded = () => { const d = req.result; if (!d.objectStoreNames.contains('a')) d.createObjectStore('a'); };
        req.onsuccess = () => res(req.result);
        req.onerror = () => res(null);
      } catch (e) { res(null); }
    });
    return dbP;
  }
  async function dbGet(k) {
    const d = await db(); if (!d) return null;
    return new Promise((res) => {
      try { const r = d.transaction('a').objectStore('a').get(k); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); }
      catch (e) { res(null); }
    });
  }
  let writes = 0;
  async function dbPut(k, blob) {
    const d = await db(); if (!d) return;
    try {
      const tx = d.transaction('a', 'readwrite'); tx.objectStore('a').put({ blob, at: Date.now() }, k);
      if (++writes % 50 === 0) trimDb(d);
    } catch (e) {}
  }
  function trimDb(d) {
    try {
      const st = d.transaction('a', 'readwrite').objectStore('a');
      const c = st.count();
      c.onsuccess = () => {
        let drop = c.result - DB_MAX; if (drop <= 0) return;
        const cur = st.openCursor();
        cur.onsuccess = () => { const x = cur.result; if (x && drop-- > 0) { x.delete(); x.continue(); } };
      };
    } catch (e) {}
  }
  const keyOf = (girl, s) => girl + '|' + s;

  // ---- fetching
  let pausedUntil = 0;   // after a limit or server error, stop asking for a while
  const inflight = new Map();
  async function getAudio(girl, s) {
    const k = keyOf(girl, s);
    if (mem.has(k)) return mem.get(k);
    const cached = await dbGet(k);
    if (cached && cached.blob) { memPut(k, cached.blob); return cached.blob; }
    if (Date.now() < pausedUntil) return null;
    if (inflight.has(k)) return inflight.get(k);
    const p = (async () => {
      try {
        const headers = { 'Content-Type': 'application/json' };
        try { headers['X-Player-Id'] = playerId(); } catch (e) {}
        const r = await fetch(ttsUrl(), { method: 'POST', headers, body: JSON.stringify({ text: s, tutor: girl }), signal: AbortSignal.timeout(FETCH_TIMEOUT) });
        if (!r.ok) {
          let code = '';
          try { code = ((await r.json()).error || {}).code || ''; } catch (e) {}
          if (code === 'tts_daily_limit') pausedUntil = Date.now() + 60 * 60 * 1000;
          else if (code === 'tts_quota' || r.status === 429) pausedUntil = Date.now() + 10 * 60 * 1000;
          else if (code === 'tts_not_configured' || r.status === 404) pausedUntil = Date.now() + 60 * 60 * 1000;
          else pausedUntil = Date.now() + 60 * 1000;
          return null;
        }
        const blob = await r.blob();
        if (!blob || blob.size < 100) return null;
        memPut(k, blob); dbPut(k, blob);
        return blob;
      } catch (e) {
        pausedUntil = Date.now() + 30 * 1000;
        return null;
      } finally { inflight.delete(k); }
    })();
    inflight.set(k, p);
    return p;
  }

  // ---- playback (Web Audio, unlocked by the first click like the recorded clips; <audio> as a fallback)
  const AC = window.AudioContext || window.webkitAudioContext;
  let ctx = null, src = null, el = null, gen = 0;
  const unlock = () => { try { if (!ctx && AC) ctx = new AC(); if (ctx && ctx.state !== 'running') ctx.resume(); } catch (e) {} };
  ['pointerdown', 'mousedown', 'click', 'keydown', 'touchstart', 'touchend'].forEach(ev => addEventListener(ev, unlock, true));
  function stopAudio() {
    if (src) { const s = src; src = null; try { s.onended = null; s.stop(); } catch (e) {} if (s._done) s._done(); }
    if (el) { const a = el; el = null; try { a.pause(); } catch (e) {} if (a._done) a._done(); if (a._url) URL.revokeObjectURL(a._url); }
  }
  async function playBlob(blob, my) {
    unlock();
    if (ctx) {
      try {
        const ab = await blob.arrayBuffer();
        const buf = await new Promise((ok, no) => { const p = ctx.decodeAudioData(ab, ok, no); if (p && p.then) p.then(ok, no); });
        if (my !== gen) return true;
        if (ctx.state !== 'running') await Promise.race([ctx.resume(), new Promise(r => setTimeout(r, 400))]);
        if (my !== gen) return true;
        if (ctx.state === 'running') {
          stopAudio();
          return await new Promise((done) => {
            const s = src = ctx.createBufferSource();
            s.buffer = buf; s.playbackRate.value = clamp(S.speed, 0.7, 1.5); s.connect(ctx.destination);
            s._done = () => { s._done = null; done(true); };
            s.onended = () => { if (src === s) src = null; if (s._done) s._done(); };
            setSpeaking(true); s.start();
          });
        }
      } catch (e) {}
    }
    if (my !== gen) return true;
    return await new Promise((done) => {
      stopAudio();
      const url = URL.createObjectURL(blob);
      const a = el = new Audio(url); a._url = url;
      a.playbackRate = clamp(S.speed, 0.7, 1.5);
      let played = false;
      const end = () => { if (a._done) { a._done = null; if (el === a) el = null; URL.revokeObjectURL(url); done(played); } };
      a._done = () => done(played);
      a.onplay = () => { played = true; if (my === gen) setSpeaking(true); };
      a.onended = a.onerror = a.onpause = end;
      a.play().catch(() => { played = false; end(); });
    });
  }

  // Called by js/vox.js when a line has no recorded clip. Resolves true if the line was voiced.
  // cancelled() is true once something newer (next line, stop, voice off) replaced this one.
  window.senpaiWorkerTts = async function (text, girl, cancelled) {
    if (!workerReady() || !S.voiceOn) return false;
    if (typeof VOICE !== 'undefined' && VOICE) return false; // claude.ai has its own voice
    const parts = splitSentences(text);
    if (!parts.length) return false;
    girl = TTS_GIRLS.includes(girl) ? girl : 'aoi';
    const my = ++gen;
    const stale = () => my !== gen || cancelled() || !S.voiceOn;
    let next = getAudio(girl, parts[0]);
    let voiced = false;
    for (let i = 0; i < parts.length; i++) {
      const blob = await next;
      if (stale()) { setSpeaking(false); return true; }
      if (i + 1 < parts.length) next = getAudio(girl, parts[i + 1]); // prefetch the next sentence while this one plays
      if (!blob) { setSpeaking(false); return voiced; } // failed or limited: the rest of the line stays text
      const ok = await playBlob(blob, my);
      if (stale()) { setSpeaking(false); return true; }
      if (!ok) { setSpeaking(false); return voiced; }
      voiced = true;
    }
    setSpeaking(false);
    return voiced;
  };
  // stop whatever this file is playing when the game stops speech
  const ss = stopSpeech;
  stopSpeech = function (...a) { gen++; stopAudio(); setSpeaking(false); return ss.apply(this, a); };

  window.senpaiTtsSentences = splitSentences; // handy in the console
})();
