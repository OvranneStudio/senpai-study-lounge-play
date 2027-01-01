// Live voices for lines that have no recorded clip (AI lessons from your slides, chat replies, quiz feedback).
// One request per line goes to the Cloudflare Worker (POST <WORKER_URL>/tts, stream: true). Gemini TTS audio is
// streamed back and starts playing as soon as the first part arrives. Audio is cached in IndexedDB so repeats cost nothing.
// Gemini's free tier counts requests, not words (about 10 a day when this was written), so a line is never cut into
// one request per sentence, requests go one at a time, and lines skipped right away aren't requested.
// Fixed lines keep their prerecorded clips (js/vox.js). When the limit is used up or the Worker fails,
// the line stays as it was before (text only on the GitHub copy). Uses WORKER_URL and playerId() from js/core.js.
(() => {
  const TTS_GIRLS = ['aoi', 'rin', 'mio'];
  const TTS_CHUNK = 950;          // characters per request (the Worker accepts up to 1000)
  const FETCH_TIMEOUT = 15000;    // longest wait for the first audio
  const STREAM_TIMEOUT = 90000;   // longest a whole stream may take
  const START_BUFFER = 0.25;      // seconds of audio collected before playback starts
  const MAX_INLINE_WAIT = 10;     // seconds: a short per-minute limit is waited out for the current line
  const HOUR = 60 * 60 * 1000;
  const MEM_MAX = 40;             // lines kept in memory
  const DB_MAX = 400;             // lines kept in IndexedDB

  const workerReady = () => {
    try { return typeof workerConfigured === 'function' && workerConfigured() && typeof WORKER_URL === 'string'; } catch (e) { return false; }
  };
  const ttsUrl = () => WORKER_URL.replace(/\/+$/, '') + '/tts';
  const norm = (t) => String(t || '').replace(/[~*#_`]/g, '').replace(/\s+/g, ' ').trim();
  const wait = (ms) => new Promise(r => setTimeout(r, ms));

  // Normally the whole line is one request. Only text longer than TTS_CHUNK is cut, at the end of a sentence if possible.
  function splitChunks(text) {
    const out = [];
    let s = norm(text);
    if (!/[\p{L}\p{N}]/u.test(s)) return out; // nothing to say
    while (s.length > TTS_CHUNK) {
      const head = s.slice(0, TTS_CHUNK);
      let cut = Math.max(head.lastIndexOf('. '), head.lastIndexOf('! '), head.lastIndexOf('? '), head.lastIndexOf('… '));
      if (cut < TTS_CHUNK / 2) cut = Math.max(head.lastIndexOf(', '), head.lastIndexOf('; '));
      if (cut < TTS_CHUNK / 2) cut = head.lastIndexOf(' ');
      if (cut < TTS_CHUNK / 2) cut = TTS_CHUNK - 1;
      out.push(s.slice(0, cut + 1).trim());
      s = s.slice(cut + 1).trim();
    }
    if (s) out.push(s);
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
        setTimeout(() => res(null), 800); // a stuck cache must not hold up the voice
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

  // 16-bit mono PCM in a WAV wrapper, so streamed audio can be cached and replayed like any other
  function pcmToWav(chunks, len, rate) {
    const h = new DataView(new ArrayBuffer(44));
    const tag = (o, s) => { for (let i = 0; i < 4; i++) h.setUint8(o + i, s.charCodeAt(i)); };
    tag(0, 'RIFF'); h.setUint32(4, 36 + len, true); tag(8, 'WAVE'); tag(12, 'fmt ');
    h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true);
    h.setUint32(24, rate, true); h.setUint32(28, rate * 2, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true);
    tag(36, 'data'); h.setUint32(40, len, true);
    return new Blob([h.buffer, ...chunks], { type: 'audio/wav' });
  }

  // ---- limits
  let pausedUntil = 0;
  const told = new Set();
  function tell(kind, msg) {
    if (told.has(kind)) return; told.add(kind);
    try { if (typeof toast === 'function') toast(msg, 5000); } catch (e) {}
  }

  // ---- fetching: one request at a time
  const inflight = new Map();
  let queue = Promise.resolve();

  // A job is one request. Listeners get PCM pieces ({rate, data}) as they arrive; job.done resolves to a playable Blob or null.
  function makeJob(k, girl, s, stale) {
    const job = { stale, rate: 0, pieces: [], listener: null, ended: false, who: [stale] };
    job.gone = () => job.who.every(f => f());
    job.done = queue.then(() => runJob(job, k, girl, s)).catch(() => null).then(b => { job.ended = true; inflight.delete(k); if (job.listener) job.listener(null); return b; });
    queue = job.done;
    return job;
  }
  async function runJob(job, k, girl, s) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (job.gone() || Date.now() < pausedUntil) return null;
      const ctl = new AbortController();
      let timedOut = false;
      let timer = setTimeout(() => { timedOut = true; ctl.abort(); }, FETCH_TIMEOUT);
      try {
        const headers = { 'Content-Type': 'application/json' };
        try { headers['X-Player-Id'] = playerId(); } catch (e) {}
        const r = await fetch(ttsUrl(), { method: 'POST', headers, body: JSON.stringify({ text: s, tutor: girl, stream: true }), signal: ctl.signal });
        if (!r.ok) {
          clearTimeout(timer);
          let err = {};
          try { err = ((await r.json()).error) || {}; } catch (e) {}
          const code = err.code || '';
          console.warn('live voice unavailable:', r.status, code, err.scope || '', err.limit || '');
          if (code === 'tts_daily_limit' || (code === 'tts_quota' && err.scope === 'day')) {
            pausedUntil = Date.now() + Math.min(HOUR, (err.retry_after || 3600) * 1000);
            tell('day', "The free live voice limit is used up for today. Lines will show as text for now.");
            return null;
          }
          if (code === 'tts_quota' || r.status === 429) {
            const secs = Math.min(120, Math.max(2, +err.retry_after || 20));
            if (attempt === 0 && secs <= MAX_INLINE_WAIT) { await wait(secs * 1000 + 300); continue; }
            pausedUntil = Date.now() + secs * 1000;
            tell('minute', 'Live voice hit its per-minute limit. Back in under a minute.');
            return null;
          }
          if (code === 'tts_not_configured' || r.status === 404) { pausedUntil = Date.now() + HOUR; return null; }
          if (r.status === 502 && attempt === 0) { await wait(1000); continue; }
          if (r.status === 400 || r.status === 413) return null; // only this line was refused
          pausedUntil = Date.now() + 15000;
          return null;
        }
        clearTimeout(timer);
        timer = setTimeout(() => { timedOut = true; ctl.abort(); }, STREAM_TIMEOUT);
        const type = r.headers.get('Content-Type') || '';
        let blob;
        if (/audio\/l16/i.test(type) && r.body && r.body.getReader) {
          const m = /rate=(\d+)/.exec(type); job.rate = m ? +m[1] : 24000;
          const reader = r.body.getReader();
          let len = 0, odd = null;
          try {
            for (;;) {
              const { value, done } = await reader.read();
              if (done) break;
              let u = value;
              if (odd !== null) { const j = new Uint8Array(u.length + 1); j[0] = odd; j.set(u, 1); u = j; odd = null; }
              if (u.length & 1) { odd = u[u.length - 1]; u = u.subarray(0, u.length - 1); }
              if (!u.length) continue;
              job.pieces.push(u); len += u.length;
              if (job.listener) job.listener(u);
            }
          } catch (e) {
            console.warn('live voice stream was cut off');
            return null;
          }
          if (len < 200) return null;
          blob = pcmToWav(job.pieces, len, job.rate);
        } else blob = await r.blob();
        if (!blob || blob.size < 100) return null;
        memPut(k, blob); dbPut(k, blob);
        return blob;
      } catch (e) {
        console.warn('live voice request failed:', timedOut ? 'timeout' : (e && e.message));
        if (!timedOut && attempt === 0) { clearTimeout(timer); await wait(1000); continue; }
        pausedUntil = Date.now() + 15000;
        return null;
      } finally { clearTimeout(timer); }
    }
    return null;
  }
  // -> { blob } from the cache, { job } for a request in progress, or null
  async function getAudio(girl, s, stale, saver) {
    const k = keyOf(girl, s);
    if (mem.has(k)) return { blob: mem.get(k) };
    const cached = await dbGet(k);
    if (cached && cached.blob) { memPut(k, cached.blob); return { blob: cached.blob }; }
    if (inflight.has(k)) { const job = inflight.get(k); job.who.push(stale); return { job }; }
    if (saver || Date.now() < pausedUntil || stale()) return null;
    const job = makeJob(k, girl, s, stale);
    inflight.set(k, job);
    return { job };
  }

  // ---- playback (Web Audio, unlocked by the first click like the recorded clips; <audio> as a fallback)
  const AC = window.AudioContext || window.webkitAudioContext;
  let ctx = null, src = null, el = null, gen = 0, live = null;
  // Safari only starts audio after a sound has played inside a tap or key press: a silent blip unlocks it.
  const unlock = () => { try { if (!ctx && AC) ctx = new AC(); if (ctx && ctx.state !== 'running') { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); const s = ctx.createBufferSource(); s.buffer = ctx.createBuffer(1, 1, 22050); s.connect(ctx.destination); s.start(0); } } catch (e) {} };
  ['pointerdown', 'mousedown', 'click', 'keydown', 'touchstart', 'touchend'].forEach(ev => addEventListener(ev, unlock, true));
  function stopAudio() {
    if (live) { const l = live; live = null; l.stop(); }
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
        if (ctx.state !== 'running') await Promise.race([Promise.resolve(ctx.resume()).catch(() => {}), new Promise(r => setTimeout(r, 400))]);
        if (my !== gen) return true;
        if (ctx.state === 'running') {
          stopAudio();
          return await new Promise((done) => {
            const s = src = ctx.createBufferSource();
            const g = ctx.createGain(); g.gain.value = (typeof AUDIO !== 'undefined' && AUDIO.voiceVol) ? AUDIO.voiceVol() : 0.9;
            s.buffer = buf; s.playbackRate.value = clamp(S.speed, 0.7, 1.5); s.connect(g); g.connect(ctx.destination);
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
      a.volume = (typeof AUDIO !== 'undefined' && AUDIO.voiceVol) ? AUDIO.voiceVol() : 0.9;
      let played = false;
      const end = () => { if (a._done) { a._done = null; if (el === a) el = null; URL.revokeObjectURL(url); done(played); } };
      a._done = () => done(played);
      a.onplay = () => { played = true; if (my === gen) setSpeaking(true); };
      a.onended = a.onerror = a.onpause = end;
      a.play().catch(() => { played = false; end(); });
    });
  }

  // Plays PCM pieces back to back while the rest of the stream is still arriving. Resolves true if audio played.
  function playStream(job, my) {
    return new Promise((done) => {
      const nodes = new Set(), out = ctx.sampleRate;
      let held = [], heldLen = 0, at = 0, started = false, over = false, finished = false;
      let pos = 0, last = 0, ratio = 1; // resampler state, carried across pieces so the joins don't click
      const finish = (ok) => { if (over) return; over = true; job.listener = null; if (live === me) live = null; done(ok); };
      const me = { stop() { for (const n of nodes) { try { n.onended = null; n.stop(); } catch (e) {} } nodes.clear(); finish(true); } };
      stopAudio(); live = me;
      function flush() {
        const n = heldLen / 2; if (!n) return;
        const inp = new Float32Array(n); let o = 0;
        for (const u of held) { const v = new DataView(u.buffer, u.byteOffset, u.byteLength); for (let i = 0; i < u.byteLength; i += 2) inp[o++] = v.getInt16(i, true) / 32768; }
        held = []; heldLen = 0;
        ratio = job.rate / out;
        // pos runs from -1 (the previous piece's last sample) to n - 1
        const count = Math.max(0, Math.ceil((n - 1 - pos) / ratio));
        if (!count) { pos -= n; last = inp[n - 1]; return; }
        const buf = ctx.createBuffer(1, count, out), ch = buf.getChannelData(0);
        for (let i = 0; i < count; i++) {
          const x = Math.floor(pos), f = pos - x, a = x < 0 ? last : inp[x], b = inp[Math.min(n - 1, x + 1)];
          ch[i] = a + (b - a) * f; pos += ratio;
        }
        pos -= n; last = inp[n - 1];
        const node = ctx.createBufferSource(), speed = clamp(S.speed, 0.7, 1.5);
        const g = ctx.createGain(); g.gain.value = (typeof AUDIO !== 'undefined' && AUDIO.voiceVol) ? AUDIO.voiceVol() : 0.9;
        node.buffer = buf; node.playbackRate.value = speed; node.connect(g); g.connect(ctx.destination);
        if (at < ctx.currentTime) at = ctx.currentTime + (started ? 0.15 : 0.03);
        if (!started) { started = true; setSpeaking(true); }
        nodes.add(node);
        node.onended = () => { nodes.delete(node); if (finished && !nodes.size) finish(started); };
        node.start(at); at += buf.duration / speed;
      }
      const feed = (u) => {
        if (over) return;
        if (!u) { finished = true; flush(); if (!nodes.size) finish(started); return; }
        held.push(u); heldLen += u.length;
        if (heldLen >= job.rate * 2 * (started ? 0.2 : START_BUFFER)) flush();
      };
      job.listener = feed;
      for (const u of job.pieces) feed(u);
      if (job.ended) feed(null);
    });
  }

  // saver: in-between "give me a moment" lines only reuse saved audio, so the few free requests go to real lines.
  // Called by js/vox.js when a line has no recorded clip. Resolves true if the line was voiced.
  // cancelled() is true once something newer (next line, stop, voice off) replaced this one.
  window.senpaiWorkerTts = async function (text, girl, cancelled) {
    if (!workerReady() || !S.voiceOn) return false;
    if (typeof VOICE !== 'undefined' && VOICE) return false; // claude.ai has its own voice
    const parts = splitChunks(text);
    if (!parts.length) return false;
    girl = TTS_GIRLS.includes(girl) ? girl : 'aoi';
    const saver = S.mode === 'busy';
    const my = ++gen;
    const stale = () => my !== gen || cancelled() || !S.voiceOn;
    let voiced = false;
    for (const part of parts) {
      if (stale()) break;
      const got = await getAudio(girl, part, stale, saver);
      if (stale()) break;
      if (!got) break; // paused or skipped: the rest of the line stays text
      let ok = null;
      if (got.job) {
        const job = got.job;
        unlock();
        if (ctx && ctx.state !== 'running') await Promise.race([ctx.resume().catch(() => {}), wait(400)]);
        if (stale()) break;
        if (ctx && ctx.state === 'running') {
          await Promise.race([new Promise(r => { if (job.pieces.length || job.ended) r(); else job.listener = () => r(); job.done.then(r); }), goneSoon(stale)]);
          job.listener = null;
          if (stale()) break;
          if (job.pieces.length) ok = await playStream(job, my);
        }
      }
      if (ok === null) {
        const blob = got.blob || await Promise.race([got.job.done, goneSoon(stale)]);
        if (stale() || !blob) break;
        ok = await playBlob(blob, my);
      }
      if (stale()) { voiced = true; break; }
      if (!ok) break;
      voiced = true;
    }
    if (my === gen) setSpeaking(false);
    return stale() ? true : voiced;
  };
  // resolves (to null) once the line was replaced, so a skipped line doesn't wait for its download
  function goneSoon(stale) {
    return new Promise(r => { gone.push({ stale, r }); });
  }
  let gone = [];
  const releaseGone = () => { gone = gone.filter(g => { if (g.stale()) { g.r(null); return false; } return true; }); };
  // stop whatever this file is playing when the game stops speech
  const ss = stopSpeech;
  stopSpeech = function (...a) { gen++; releaseGone(); stopAudio(); setSpeaking(false); return ss.apply(this, a); };

  window.senpaiTtsSentences = splitChunks; // handy in the console
})();
