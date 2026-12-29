// Senpai Study Lounge — AI proxy (Cloudflare Worker)
// The game POSTs { prompt, tier, images? } here. This Worker adds the secret Gemini key
// and calls Gemini (free tier) for the lesson, so the key never reaches the browser.
// The /tts route uses the same Gemini key for the girls' voices.
//
// Bindings (wrangler.toml / secrets):
//   GEMINI_API_KEY      secret   free Gemini API key from https://aistudio.google.com (lessons and voices)
//   LIMITS              KV      daily per-player / per-IP counters
//   DAILY_LIMIT         var     requests per player per day (default 30)
//   DAILY_IP_LIMIT      var     requests per IP per day (default 150; schools share one IP)
//   ALLOWED_ORIGINS     var     comma-separated origins allowed to call this Worker
//   MODEL               var     Gemini model ID for lessons (default gemini-3.5-flash-lite)
//   EFFORT              var     thinking level for lessons: minimal | low | medium | high (default low)
//   MAX_TOKENS          var     hard cap on output tokens per request (default 8000)
//   TTS_MODEL           var     Gemini TTS model (default gemini-3.8-flash-lite-tts)
//   TTS_DAILY_LIMIT     var     spoken sentences per player per day (default 400)
//   TTS_DAILY_IP_LIMIT  var     spoken sentences per IP per day (default 2000)

const DEFAULT_MODEL = 'gemini-3.5-flash-lite';

const MAX_BODY_BYTES = 8 * 1024 * 1024;   // whole request, including base64 slide images
const MAX_PROMPT_CHARS = 60000;           // the game sends at most ~30k chars of notes plus instructions
const MAX_IMAGES = 6;                     // the game sends slide batches of 4
const MAX_IMAGE_B64 = 3 * 1024 * 1024;    // per image, base64 characters
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const UPSTREAM_TIMEOUT_MS = 120000;

const num = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) && n > 0 ? n : d; };

function allowedOrigins(env) {
  return String(env.ALLOWED_ORIGINS || 'https://ovrannestudio.github.io')
    .split(',').map(s => s.trim().replace(/\/$/, '')).filter(Boolean);
}
function isAllowedOrigin(origin, env) {
  if (!origin) return false;
  if (allowedOrigins(env).includes(origin)) return true;
  // local testing: http://localhost:PORT and http://127.0.0.1:PORT
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(origin);
}
function corsHeaders(origin, env) {
  const h = { 'Vary': 'Origin' };
  if (isAllowedOrigin(origin, env)) {
    h['Access-Control-Allow-Origin'] = origin;
    h['Access-Control-Allow-Methods'] = 'POST, OPTIONS';
    h['Access-Control-Allow-Headers'] = 'Content-Type, X-Player-Id';
    h['Access-Control-Max-Age'] = '86400';
  }
  return h;
}
function json(body, status, origin, env, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...corsHeaders(origin, env), ...extra },
  });
}
const fail = (status, code, message, origin, env, extra) => json({ error: { code, message } }, status, origin, env, extra);

// Count one request for a key. Returns false when the key is already at its cap.
// KV is eventually consistent, so a burst of parallel requests can slip a few over the cap; this is a cost guard, not exact billing.
async function bump(kv, key, cap) {
  const used = parseInt(await kv.get(key), 10) || 0;
  if (used >= cap) return false;
  await kv.put(key, String(used + 1), { expirationTtl: 60 * 60 * 48 });
  return true;
}

function cleanImages(images) {
  if (images == null) return [];
  if (!Array.isArray(images)) throw { status: 400, code: 'bad_request', message: 'images must be a list' };
  if (images.length > MAX_IMAGES) throw { status: 413, code: 'too_large', message: 'Too many images in one request.' };
  return images.map(img => {
    const media = img && typeof img.media_type === 'string' ? img.media_type.toLowerCase() : '';
    let data = img && typeof img.data === 'string' ? img.data : '';
    const m = data.match(/^data:([^;,]+);base64,(.*)$/s); // accept data: URLs too
    if (m) data = m[2];
    const type = m ? m[1].toLowerCase() : media;
    if (!IMAGE_TYPES.includes(type)) throw { status: 400, code: 'bad_request', message: 'Unsupported image type.' };
    if (!data || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw { status: 400, code: 'bad_request', message: 'Image data must be base64.' };
    if (data.length > MAX_IMAGE_B64) throw { status: 413, code: 'too_large', message: 'A slide image is too large.' };
    return { mime_type: type, data };
  });
}

// ---------------------------------------------------------------- lesson model + thinking level
function lessonModel(env) {
  return String(env.MODEL || DEFAULT_MODEL).replace(/[^A-Za-z0-9._-]/g, '') || DEFAULT_MODEL;
}
// Models that reject thinkingLevel "minimal" (their lowest level is "low").
const NO_MINIMAL = /^(gemini-3\.8-flash|gemini-3\.1-pro.*|gemini-4-.*|gemini-helium)$/;
// tier "quick" (short helper calls like name/translation) thinks as little as possible;
// lessons use EFFORT (default low: fast, and thinking tokens share the output limit).
function thinkingLevel(env, model, tier) {
  const allowed = ['minimal', 'low', 'medium', 'high'];
  const effort = allowed.includes(String(env.EFFORT || '').toLowerCase()) ? String(env.EFFORT).toLowerCase() : 'low';
  let level = tier === 'quick' ? 'minimal' : effort;
  if (level === 'minimal' && NO_MINIMAL.test(model)) level = 'low';
  return level;
}

// ---------------------------------------------------------------- text-to-speech (Gemini API, free tier)
// The game POSTs { text, tutor } to /tts and gets a WAV file back.
//   GEMINI_API_KEY        secret   free key from https://aistudio.google.com
//   TTS_MODEL             var      Gemini TTS model (default gemini-3.8-flash-lite-tts)
//   TTS_DAILY_LIMIT       var      spoken sentences per player per day (default 400)
//   TTS_DAILY_IP_LIMIT    var      spoken sentences per IP per day (default 2000)
//   TTS_MAX_CHARS         var      longest text per request (default 1000)
// One distinct female prebuilt voice per tutor. Change a name here to swap a voice.
// Female prebuilt voices: Zephyr (Bright), Kore (Firm), Leda (Youthful), Aoede (Breezy), Callirrhoe (Easy-going),
// Autonoe (Bright), Despina (Smooth), Erinome (Clear), Laomedeia (Upbeat), Achernar (Soft), Gacrux (Mature),
// Pulcherrima (Forward), Vindemiatrix (Gentle), Sulafat (Warm).
const TTS_VOICES = {
  aoi: 'Aoede',  // Aoi: confident, teasing senpai; the game's own label for her voice is "airy", and Aoede is "Breezy"
  rin: 'Kore',   // Rin: cool, dry, precise grad student; Kore is "Firm"
  mio: 'Leda',   // Momo (internal id "mio"): bubbly, warm, a little clumsy; Leda is "Youthful"
};
const TTS_STYLE = {        // optional delivery hint per tutor ('' = none). Gemini 3.8 reads it as direction, not aloud.
  aoi: 'confident, playful and teasing, with a warm smile in the voice',
  rin: 'calm, cool and precise, slightly dry',
  mio: 'bright, bubbly and cheerful',
};
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';
const TTS_TIMEOUT_MS = 30000;
const TTS_MAX_BODY = 16 * 1024;

function b64ToBytes(b64) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(String(b64)); // cheaper on the Worker's CPU budget
  const bin = atob(String(b64).replace(/\s+/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function isWav(bytes) {
  return bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x41 && bytes[10] === 0x56 && bytes[11] === 0x45;
}
// Wrap raw 16-bit little-endian PCM in a 44-byte WAV header.
function pcmToWav(pcm, sampleRate = 24000, channels = 1, bits = 16) {
  const out = new Uint8Array(44 + pcm.length);
  const v = new DataView(out.buffer);
  const tag = (off, s) => { for (let i = 0; i < 4; i++) out[off + i] = s.charCodeAt(i); };
  tag(0, 'RIFF'); v.setUint32(4, 36 + pcm.length, true); tag(8, 'WAVE');
  tag(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, channels, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * channels * bits / 8, true);
  v.setUint16(32, channels * bits / 8, true); v.setUint16(34, bits, true);
  tag(36, 'data'); v.setUint32(40, pcm.length, true);
  out.set(pcm, 44);
  return out;
}
function rateFromMime(mime) {
  const m = /rate=(\d+)/i.exec(mime || '');
  return m ? parseInt(m[1], 10) : 24000;
}

// What a Gemini 429 means: a per-minute or per-day cap, its size, and how long to wait.
function quotaInfo(data) {
  const err = (data && data.error) || {};
  const details = Array.isArray(err.details) ? err.details : [];
  let scope = '', limit = 0, retry = 0;
  for (const d of details) {
    for (const v of (d && d.violations) || []) {
      const id = String(v.quotaId || '') + ' ' + String(v.quotaMetric || '');
      const sc = /per.?day/i.test(id) ? 'day' : /per.?minute/i.test(id) ? 'minute' : '';
      if (sc && scope !== 'day') { scope = sc; limit = parseInt(v.quotaValue, 10) || 0; }
    }
    const m = /^([\d.]+)s$/.exec(String((d && d.retryDelay) || ''));
    if (m) retry = Math.ceil(parseFloat(m[1]));
  }
  const msg = String(err.message || '');
  if (!limit) { const m = /limit:\s*(\d+)/i.exec(msg); if (m) limit = parseInt(m[1], 10); }
  if (!scope) scope = /per.?day/i.test(msg) || retry > 120 ? 'day' : retry ? 'minute' : '';
  if (scope === 'day' && retry <= 120) retry = secsToPacificMidnight(); // Google resets daily quotas at midnight Pacific
  if (!retry) retry = 20;
  return { scope, limit, retry_after: retry };
}
function secsToPacificMidnight() {
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hourCycle: 'h23', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date()).map(x => [x.type, x.value]));
    return 86400 - ((+p.hour) * 3600 + (+p.minute) * 60 + (+p.second));
  } catch (e) { return 3600; }
}

// Reads Gemini's streamed reply (server-sent events) and yields raw 16-bit PCM chunks.
async function* pcmChunks(stream) {
  const reader = stream.getReader(), dec = new TextDecoder();
  let buf = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      buf += done ? dec.decode() + '\n' : dec.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
        if (!line.startsWith('data:')) continue;
        let ev; try { ev = JSON.parse(line.slice(5)); } catch (e) { continue; }
        if (ev.error) throw new Error('gemini stream error ' + ev.error.code);
        const cand = ((ev.candidates) || [])[0] || {};
        for (const p of ((cand.content && cand.content.parts) || [])) {
          const inl = p && (p.inlineData || p.inline_data);
          if (!inl || !inl.data) continue;
          let bytes = b64ToBytes(inl.data), rate = rateFromMime(inl.mimeType || inl.mime_type);
          if (isWav(bytes)) { // not expected when streaming, but strip the header just in case
            const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            let off = 12;
            while (off + 8 <= bytes.length) {
              const id = String.fromCharCode(...bytes.subarray(off, off + 4)), len = v.getUint32(off + 4, true);
              if (id === 'fmt ') rate = v.getUint32(off + 12, true);
              if (id === 'data') { bytes = bytes.subarray(off + 8, Math.min(bytes.length, off + 8 + len)); break; }
              off += 8 + len + (len & 1);
            }
          }
          if (bytes.length) yield { bytes, rate };
        }
        if (cand.finishReason && cand.finishReason !== 'STOP') { console.log('gemini tts stream ended early', cand.finishReason); throw new Error('ended early'); }
      }
      if (done) return;
    }
  } finally { try { reader.cancel().catch(() => {}); } catch (e) {} }
}

async function handleTts(request, env, origin) {
  if (!isAllowedOrigin(origin, env)) return fail(403, 'forbidden_origin', 'This site is not allowed to use the tutor.', origin, env);
  if (!env.GEMINI_API_KEY) return fail(503, 'tts_not_configured', 'Voices are not set up on the server yet.', origin, env);

  const declared = parseInt(request.headers.get('Content-Length') || '0', 10);
  if (declared > TTS_MAX_BODY) return fail(413, 'too_large', 'That text is too long.', origin, env);
  const raw = await request.text();
  if (raw.length > TTS_MAX_BODY) return fail(413, 'too_large', 'That text is too long.', origin, env);
  let body;
  try { body = JSON.parse(raw); } catch (e) { return fail(400, 'bad_request', 'Body must be JSON.', origin, env); }
  const text = body && typeof body.text === 'string' ? body.text.replace(/\s+/g, ' ').trim() : '';
  if (!text) return fail(400, 'bad_request', 'Missing text.', origin, env);
  if (text.length > num(env.TTS_MAX_CHARS, 1000)) return fail(413, 'too_large', 'That text is too long.', origin, env);
  let tutor = body && typeof body.tutor === 'string' ? body.tutor.toLowerCase().trim() : 'aoi';
  if (tutor === 'momo') tutor = 'mio';
  if (!TTS_VOICES[tutor]) tutor = 'aoi';
  const voice = TTS_VOICES[tutor];

  // ---- daily TTS limits, separate from the AI lesson limits
  if (env.LIMITS) {
    const day = new Date().toISOString().slice(0, 10);
    const pidRaw = request.headers.get('X-Player-Id') || '';
    const pid = /^[A-Za-z0-9_-]{8,64}$/.test(pidRaw) ? pidRaw : 'anon';
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const secsToReset = 86400 - Math.floor((Date.now() / 1000) % 86400);
    try {
      const ipOk = await bump(env.LIMITS, `tts:ip:${day}:${ip}`, num(env.TTS_DAILY_IP_LIMIT, 2000));
      const playerOk = ipOk && await bump(env.LIMITS, `tts:p:${day}:${pid}:${ip}`, num(env.TTS_DAILY_LIMIT, 400));
      if (!ipOk || !playerOk) {
        return fail(429, 'tts_daily_limit', 'Daily voice limit reached.', origin, env, { 'Retry-After': String(secsToReset) });
      }
    } catch (e) {
      console.log('tts limit check failed', e && e.message);
    }
  }

  const model = String(env.TTS_MODEL || 'gemini-3.8-flash-lite-tts').replace(/[^A-Za-z0-9._-]/g, '');
  const part = { text };
  if (TTS_STYLE[tutor]) part.speechMetadata = { style: TTS_STYLE[tutor] };
  const payload = {
    contents: [{ role: 'user', parts: [part] }],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } }, languageCode: 'en-US' },
    },
  };

  // stream: true -> send raw PCM as Gemini makes it, so the game can start playing before the whole line is ready
  const stream = body.stream === true;
  let upstream;
  try {
    upstream = await fetch(GEMINI_BASE + model + (stream ? ':streamGenerateContent?alt=sse' : ':generateContent'), {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(stream ? 90000 : TTS_TIMEOUT_MS),
    });
  } catch (e) {
    return fail(504, 'tts_unavailable', 'The voice took too long.', origin, env);
  }
  if (stream && upstream.ok && upstream.body) {
    const gen = pcmChunks(upstream.body);
    let first;
    try { first = await gen.next(); } catch (e) { first = { done: true }; }
    if (first.done) return fail(502, 'tts_unavailable', 'The voice came back empty.', origin, env);
    let pending = first.value.bytes;
    const out = new ReadableStream({
      async pull(c) {
        if (pending) { c.enqueue(pending); pending = null; return; }
        const n = await gen.next(); // an error here breaks the stream, so the game won't cache half a line
        if (n.done) c.close(); else c.enqueue(n.value.bytes);
      },
      cancel() { gen.return(); },
    });
    return new Response(out, {
      status: 200,
      headers: {
        'Content-Type': 'audio/l16;rate=' + first.value.rate,
        'Cache-Control': 'no-store, no-transform',
        'X-TTS-Voice': voice,
        'Access-Control-Expose-Headers': 'X-TTS-Voice',
        ...corsHeaders(origin, env),
      },
    });
  }
  let data = null;
  try { data = await upstream.json(); } catch (e) {}
  if (Array.isArray(data)) data = data[0] || null;
  if (!upstream.ok) {
    const status = data && data.error && data.error.status;
    console.log('gemini tts error', upstream.status, status);
    if (upstream.status === 429 || status === 'RESOURCE_EXHAUSTED') {
      const q = quotaInfo(data);
      console.log('gemini tts quota', JSON.stringify(q));
      return json({ error: { code: 'tts_quota', message: 'The free voice quota is used up for now.', ...q } }, 429, origin, env, { 'Retry-After': String(q.retry_after) });
    }
    if (upstream.status === 401 || upstream.status === 403 || status === 'UNAUTHENTICATED' || status === 'PERMISSION_DENIED') {
      return fail(502, 'tts_unavailable', 'The voice server key was rejected.', origin, env);
    }
    return fail(502, 'tts_unavailable', 'The voice could not be made.', origin, env);
  }
  const parts = (((data && data.candidates) || [])[0] || {}).content;
  const audioPart = ((parts && parts.parts) || []).find(p => p && (p.inlineData || p.inline_data));
  const inline = audioPart && (audioPart.inlineData || audioPart.inline_data);
  if (!inline || !inline.data) return fail(502, 'tts_unavailable', 'The voice came back empty.', origin, env);
  const mime = String(inline.mimeType || inline.mime_type || '');
  let bytes;
  try { bytes = b64ToBytes(inline.data); } catch (e) { return fail(502, 'tts_unavailable', 'The voice came back unreadable.', origin, env); }
  if (!bytes.length) return fail(502, 'tts_unavailable', 'The voice came back empty.', origin, env);
  let type = 'audio/wav';
  if (!isWav(bytes)) {
    if (/mpeg|mp3/i.test(mime)) type = 'audio/mpeg';
    else if (/ogg|opus/i.test(mime)) type = 'audio/ogg';
    else bytes = pcmToWav(bytes, rateFromMime(mime)); // raw 16-bit PCM (audio/L16, 24 kHz by default)
  }
  return new Response(bytes, {
    status: 200,
    headers: {
      'Content-Type': type,
      'Cache-Control': 'no-store',
      'X-TTS-Voice': voice,
      'Access-Control-Expose-Headers': 'X-TTS-Voice',
      ...corsHeaders(origin, env),
    },
  });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      if (!isAllowedOrigin(origin, env)) return new Response(null, { status: 403, headers: { 'Vary': 'Origin' } });
      return new Response(null, { status: 204, headers: corsHeaders(origin, env) });
    }
    if (request.method === 'GET' && url.pathname === '/health') {
      return json({ ok: true, model: lessonModel(env), configured: !!env.GEMINI_API_KEY, tts: { model: env.TTS_MODEL || 'gemini-3.8-flash-lite-tts', configured: !!env.GEMINI_API_KEY } }, 200, origin, env);
    }
    if (request.method !== 'POST') return fail(405, 'method_not_allowed', 'Use POST.', origin, env);
    if (!isAllowedOrigin(origin, env)) return fail(403, 'forbidden_origin', 'This site is not allowed to use the tutor.', origin, env);
    if (url.pathname.replace(/\/+$/, '') === '/tts') return handleTts(request, env, origin);
    if (!env.GEMINI_API_KEY) return fail(500, 'not_configured', 'The tutor server has no API key yet.', origin, env);

    // ---- size caps
    const declared = parseInt(request.headers.get('Content-Length') || '0', 10);
    if (declared > MAX_BODY_BYTES) return fail(413, 'too_large', 'That upload is too big.', origin, env);
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) return fail(413, 'too_large', 'That upload is too big.', origin, env);
    let body;
    try { body = JSON.parse(raw); } catch (e) { return fail(400, 'bad_request', 'Body must be JSON.', origin, env); }
    const prompt = body && typeof body.prompt === 'string' ? body.prompt : '';
    if (!prompt.trim()) return fail(400, 'bad_request', 'Missing prompt.', origin, env);
    if (prompt.length > MAX_PROMPT_CHARS) return fail(413, 'too_large', 'That text is too long.', origin, env);
    let imageBlocks;
    try { imageBlocks = cleanImages(body.images); }
    catch (e) { return fail(e.status || 400, e.code || 'bad_request', e.message || 'Bad images.', origin, env); }

    // ---- daily limits (player ID from the game, plus IP as a backup)
    if (env.LIMITS) {
      const day = new Date().toISOString().slice(0, 10); // resets at midnight UTC
      const pidRaw = request.headers.get('X-Player-Id') || '';
      const pid = /^[A-Za-z0-9_-]{8,64}$/.test(pidRaw) ? pidRaw : 'anon';
      const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
      const playerCap = num(env.DAILY_LIMIT, 30);
      const ipCap = num(env.DAILY_IP_LIMIT, 150);
      const secsToReset = 86400 - Math.floor((Date.now() / 1000) % 86400);
      try {
        const ipOk = await bump(env.LIMITS, `ip:${day}:${ip}`, ipCap);
        const playerOk = ipOk && await bump(env.LIMITS, `p:${day}:${pid}:${ip}`, playerCap);
        if (!ipOk || !playerOk) {
          return fail(429, 'daily_limit', "Daily tutor limit reached. It resets at midnight UTC.", origin, env, { 'Retry-After': String(secsToReset) });
        }
      } catch (e) {
        // KV hiccup: keep teaching rather than break the game
        console.log('limit check failed', e && e.message);
      }
    }

    // ---- call Gemini (free tier)
    const cap = num(env.MAX_TOKENS, 8000);
    const wanted = num(body.max_tokens, body.tier === 'quick' ? 4000 : 6000);
    const maxTokens = Math.min(wanted, cap);
    const model = lessonModel(env);
    const parts = [
      ...imageBlocks.map(img => ({ inline_data: { mime_type: img.mime_type, data: img.data } })),
      { text: prompt },
    ];
    const payload = {
      contents: [{ role: 'user', parts }],
      generationConfig: {
        maxOutputTokens: maxTokens,
        thinkingConfig: { thinkingLevel: thinkingLevel(env, model, body.tier) },
      },
    };

    let upstream;
    try {
      upstream = await fetch(GEMINI_BASE + model + ':generateContent', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
    } catch (e) {
      return fail(504, 'upstream_timeout', 'The tutor took too long to answer.', origin, env);
    }

    let data = null;
    try { data = await upstream.json(); } catch (e) {}
    if (!upstream.ok) {
      const status = data && data.error && data.error.status;
      const message = String((data && data.error && data.error.message) || '');
      console.log('gemini error', upstream.status, status);
      // Free-tier quota or rate limit used up: same 429 code the game shows as "used up today's tutoring time".
      if (upstream.status === 429 || status === 'RESOURCE_EXHAUSTED') {
        return fail(429, 'daily_limit', "The free AI quota is used up for now. It resets at midnight Pacific time.", origin, env, { 'Retry-After': '60' });
      }
      if (upstream.status === 401 || upstream.status === 403 || status === 'UNAUTHENTICATED' || status === 'PERMISSION_DENIED'
          || /api key not valid|api_key_invalid/i.test(message)) {
        return fail(502, 'upstream_auth', 'The tutor server key was rejected.', origin, env);
      }
      return fail(502, 'upstream_error', 'The tutor could not answer.', origin, env);
    }

    const blocked = data && data.promptFeedback && data.promptFeedback.blockReason;
    const cand = ((data && data.candidates) || [])[0] || null;
    const finish = cand && cand.finishReason;
    const REFUSED = ['SAFETY', 'RECITATION', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII', 'IMAGE_SAFETY'];
    // Thought parts (if any) are not the answer, so keep only the plain text parts.
    const outParts = (cand && cand.content && cand.content.parts) || [];
    const text = outParts.filter(p => p && typeof p.text === 'string' && !p.thought).map(p => p.text).join('').trim();
    if (!text) {
      if (blocked || REFUSED.includes(finish)) return fail(422, 'refused', 'The tutor declined that request.', origin, env);
      return fail(502, 'empty', 'The tutor sent an empty answer.', origin, env);
    }
    const stop = finish === 'MAX_TOKENS' ? 'max_tokens' : finish === 'STOP' ? 'end_turn' : (finish ? String(finish).toLowerCase() : null);
    return json({ text, stop_reason: stop }, 200, origin, env);
  },
};
