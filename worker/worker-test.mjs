// Tests for worker.js with mocked Gemini (lessons and voices). Run from the repo root: node worker/worker-test.mjs
import { copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
copyFileSync(join(here, 'worker.js'), '/tmp/worker_check.mjs');
const worker = (await import('/tmp/worker_check.mjs?v=' + Date.now())).default;

let pass = 0, fails = 0;
function check(label, cond, detail = '') {
  if (cond) { pass++; console.log('PASS', label); }
  else { fails++; console.log('FAIL', label, detail); }
}

const kv = new Map();
const LIMITS = { get: async k => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, v); } };
const env = { GEMINI_API_KEY: 'gem-key', LIMITS, DAILY_LIMIT: '3', DAILY_IP_LIMIT: '5', ALLOWED_ORIGINS: 'https://ovrannestudio.github.io', TTS_DAILY_LIMIT: '3', TTS_DAILY_IP_LIMIT: '5' };
const SITE = 'https://ovrannestudio.github.io';

// ---- mock upstreams
let lastGemini = null, geminiCalls = 0;
let geminiReply = null;  // () => Response, for /tts
let lessonReply = null;  // () => Response, for the lesson route
const pcm = new Uint8Array(4800); for (let i = 0; i < pcm.length; i++) pcm[i] = i % 251;
const b64 = (u) => Buffer.from(u).toString('base64');
function wavOf(p) {
  const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + p.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(24000, 24); h.writeUInt32LE(48000, 28);
  h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(p.length, 40);
  return new Uint8Array(Buffer.concat([h, Buffer.from(p)]));
}
const geminiAudio = (bytes, mime) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: mime, data: b64(bytes) } }] } }] }), { status: 200 });
const geminiText = (parts, finishReason = 'STOP', extra = {}) => new Response(JSON.stringify({ candidates: [{ content: { parts }, finishReason }], ...extra }), { status: 200 });
globalThis.fetch = async (url, init) => {
  url = String(url);
  if (url.includes('api.anthropic.com')) throw new Error('Claude must not be called');
  if (url.includes('generativelanguage.googleapis.com')) {
    geminiCalls++;
    lastGemini = { url, headers: init.headers, body: JSON.parse(init.body) };
    const isTts = !!(lastGemini.body.generationConfig && lastGemini.body.generationConfig.responseModalities);
    if (isTts) return geminiReply ? geminiReply() : geminiAudio(wavOf(pcm), 'audio/wav');
    return lessonReply ? lessonReply() : geminiText([{ text: '{"ok":true}' }]);
  }
  throw new Error('unexpected fetch ' + url);
};

const req = (path, origin, body, { pid = 'player-1234', ip = '1.2.3.4', method = 'POST', e = env } = {}) =>
  worker.fetch(new Request('https://w.example' + path, { method, headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Player-Id': pid, 'CF-Connecting-IP': ip }, body: method === 'POST' ? JSON.stringify(body) : undefined }), e);

console.log('--- lesson route (Gemini)');
{
  const pre = await worker.fetch(new Request('https://w.example/', { method: 'OPTIONS', headers: { Origin: SITE } }), env);
  check('preflight ok', pre.status === 204 && pre.headers.get('access-control-allow-origin') === SITE);
  const preBad = await worker.fetch(new Request('https://w.example/', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } }), env);
  check('preflight bad origin', preBad.status === 403);
  check('bad origin', (await req('/', 'https://evil.example', { prompt: 'hi' })).status === 403);
  const lo = await req('/', 'http://localhost:8000', { prompt: 'hi', tier: 'default', images: [{ media_type: 'image/jpeg', data: btoa('fakejpeg') }] }, { pid: 'local-player-1', ip: '9.9.9.9' });
  const loBody = await lo.json();
  check('localhost lesson', lo.status === 200 && loBody.text === '{"ok":true}' && loBody.stop_reason === 'end_turn', JSON.stringify(loBody));
  check('lesson cors header', lo.headers.get('access-control-allow-origin') === 'http://localhost:8000');
  check('gemini lesson url + key', lastGemini.url === 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent' && lastGemini.headers['x-goog-api-key'] === 'gem-key', lastGemini.url);
  const lp = lastGemini.body.contents[0].parts;
  check('image mapped to inline_data', lp.length === 2 && lp[0].inline_data && lp[0].inline_data.mime_type === 'image/jpeg' && lp[0].inline_data.data === btoa('fakejpeg') && lp[1].text === 'hi', JSON.stringify(lp));
  check('default tier uses EFFORT low', lastGemini.body.generationConfig.thinkingConfig.thinkingLevel === 'low' && lastGemini.body.generationConfig.maxOutputTokens === 6000, JSON.stringify(lastGemini.body.generationConfig));

  await req('/', SITE, { prompt: 'quick one', tier: 'quick' }, { pid: 'p-quick-001', ip: '8.8.8.1' });
  check('quick tier -> minimal thinking, 4000 tokens', lastGemini.body.generationConfig.thinkingConfig.thinkingLevel === 'minimal' && lastGemini.body.generationConfig.maxOutputTokens === 4000);
  await req('/', SITE, { prompt: 'cap', max_tokens: 99999 }, { pid: 'p-quick-001', ip: '8.8.8.1' });
  check('max_tokens capped at MAX_TOKENS', lastGemini.body.generationConfig.maxOutputTokens === 8000);
  await req('/', SITE, { prompt: 'small', max_tokens: 500 }, { pid: 'p-quick-001', ip: '8.8.8.1' });
  check('max_tokens passed through', lastGemini.body.generationConfig.maxOutputTokens === 500);
  {
    const e2 = { ...env, MODEL: 'gemini-3.8-flash', EFFORT: 'medium' };
    await req('/', SITE, { prompt: 'model', tier: 'default' }, { pid: 'p-model-001', ip: '8.8.8.2', e: e2 });
    check('model + effort from config', lastGemini.url.includes('/models/gemini-3.8-flash:generateContent') && lastGemini.body.generationConfig.thinkingConfig.thinkingLevel === 'medium', lastGemini.url);
    await req('/', SITE, { prompt: 'model quick', tier: 'quick' }, { pid: 'p-model-001', ip: '8.8.8.2', e: e2 });
    check('3.8 flash quick -> low (no minimal)', lastGemini.body.generationConfig.thinkingConfig.thinkingLevel === 'low');
    const h2 = await (await req('/health', SITE, null, { method: 'GET', e: e2 })).json();
    check('health reports configured model', h2.model === 'gemini-3.8-flash');
  }
  await req('/', SITE, { prompt: 'data url', images: [{ data: 'data:image/png;base64,' + btoa('png') }] }, { pid: 'p-data-0001', ip: '8.8.8.3' });
  check('data: URL image accepted', lastGemini.body.contents[0].parts[0].inline_data.mime_type === 'image/png' && lastGemini.body.contents[0].parts[0].inline_data.data === btoa('png'));

  // thought parts are skipped
  lessonReply = () => geminiText([{ text: 'thinking...', thought: true }, { text: '{"a":' }, { text: '1}' }]);
  const th = await (await req('/', SITE, { prompt: 'hi' }, { pid: 'p-thought-'+Math.random().toString(36).slice(2,10), ip: '8.8.8.4' })).json();
  check('thought parts skipped', th.text === '{"a":1}', JSON.stringify(th));
  lessonReply = () => geminiText([{ text: 'partial' }], 'MAX_TOKENS');
  const mt = await (await req('/', SITE, { prompt: 'hi' }, { pid: 'p-thought-'+Math.random().toString(36).slice(2,10), ip: '8.8.8.4' })).json();
  check('MAX_TOKENS -> stop_reason max_tokens', mt.text === 'partial' && mt.stop_reason === 'max_tokens');
  lessonReply = () => geminiText([], 'SAFETY');
  const sf = await req('/', SITE, { prompt: 'hi' }, { pid: 'p-thought-'+Math.random().toString(36).slice(2,10), ip: '8.8.8.4' });
  check('safety block -> 422 refused', sf.status === 422 && (await sf.json()).error.code === 'refused');
  lessonReply = () => new Response(JSON.stringify({ promptFeedback: { blockReason: 'SAFETY' } }), { status: 200 });
  const pb = await req('/', SITE, { prompt: 'hi' }, { pid: 'p-thought-'+Math.random().toString(36).slice(2,10), ip: '8.8.8.4' });
  check('prompt blocked -> 422 refused', pb.status === 422 && (await pb.json()).error.code === 'refused');
  lessonReply = () => geminiText([], 'STOP');
  const em = await req('/', SITE, { prompt: 'hi' }, { pid: 'p-thought-'+Math.random().toString(36).slice(2,10), ip: '8.8.8.4' });
  check('empty answer -> 502 empty', em.status === 502 && (await em.json()).error.code === 'empty');
  lessonReply = null;

  check('bad image', (await req('/', SITE, { prompt: 'hi', images: [{ media_type: 'image/svg+xml', data: 'AAAA' }] }, { pid: 'p-img-00001', ip: '8.8.8.8' })).status === 400);
  check('no prompt', (await req('/', SITE, {}, { pid: 'p-img-00001', ip: '8.8.8.8' })).status === 400);
  check('long prompt', (await req('/', SITE, { prompt: 'x'.repeat(60001) }, { pid: 'p-img-00001', ip: '8.8.8.8' })).status === 413);
  check('too many images', (await req('/', SITE, { prompt: 'hi', images: Array.from({ length: 7 }, () => ({ media_type: 'image/png', data: 'AAAA' })) }, { pid: 'p-img-00001', ip: '8.8.8.8' })).status === 413);
  const st = [];
  for (let i = 1; i <= 4; i++) st.push((await req('/', SITE, { prompt: 'hi' }, { pid: 'same-player-1', ip: '5.5.5.5' })).status);
  check('player limit 3 then 429', st.join() === '200,200,200,429', st.join());
  check('ip req other player', (await req('/', SITE, { prompt: 'hi' }, { pid: 'other-player-2', ip: '5.5.5.5' })).status === 200);
  const over = await req('/', SITE, { prompt: 'hi' }, { pid: 'other-player-3', ip: '5.5.5.5' });
  check('ip limit 429 daily_limit', over.status === 429 && (await over.json()).error.code === 'daily_limit');
  const h = await (await req('/health', SITE, null, { method: 'GET' })).json();
  check('health', h.ok === true && h.model === 'gemini-3.5-flash-lite' && h.configured === true && h.tts.model === 'gemini-3.8-flash-lite-tts', JSON.stringify(h));

  const noKey = { ...env, GEMINI_API_KEY: undefined };
  const nk = await req('/', SITE, { prompt: 'hi' }, { pid: 'nokey-player', ip: '7.7.7.6', e: noKey });
  check('no gemini key -> not_configured', nk.status === 500 && (await nk.json()).error.code === 'not_configured');

  // Gemini quota / errors on the lesson route
  lessonReply = () => new Response(JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'quota' } }), { status: 429 });
  const q = await req('/', SITE, { prompt: 'hi' }, { pid: 'quota-'+Math.random().toString(36).slice(2,10), ip: '4.4.4.2' });
  check('gemini 429 -> 429 daily_limit', q.status === 429 && (await q.json()).error.code === 'daily_limit');
  lessonReply = () => new Response(JSON.stringify({ error: { code: 503, status: 'RESOURCE_EXHAUSTED', message: 'quota' } }), { status: 503 });
  const q2 = await req('/', SITE, { prompt: 'hi' }, { pid: 'quota-'+Math.random().toString(36).slice(2,10), ip: '4.4.4.2' });
  check('RESOURCE_EXHAUSTED -> 429 daily_limit', q2.status === 429 && (await q2.json()).error.code === 'daily_limit');
  lessonReply = () => new Response(JSON.stringify({ error: { code: 400, status: 'INVALID_ARGUMENT', message: 'API key not valid. Please pass a valid API key.' } }), { status: 400 });
  const bk = await req('/', SITE, { prompt: 'hi' }, { pid: 'quota-'+Math.random().toString(36).slice(2,10), ip: '4.4.4.2' });
  check('bad key -> 502 upstream_auth', bk.status === 502 && (await bk.json()).error.code === 'upstream_auth');
  lessonReply = () => new Response(JSON.stringify({ error: { code: 500, status: 'INTERNAL', message: 'oops' } }), { status: 500 });
  const ie = await req('/', SITE, { prompt: 'hi' }, { pid: 'quota-'+Math.random().toString(36).slice(2,10), ip: '4.4.4.2' });
  check('gemini 500 -> 502 upstream_error', ie.status === 502 && (await ie.json()).error.code === 'upstream_error');
  lessonReply = () => { throw new Error('timeout'); };
  const to = await req('/', SITE, { prompt: 'hi' }, { pid: 'quota-'+Math.random().toString(36).slice(2,10), ip: '4.4.4.2' });
  check('network failure -> 504 upstream_timeout', to.status === 504 && (await to.json()).error.code === 'upstream_timeout');
  lessonReply = null;
}

console.log('--- /tts route');
{
  const pre = await worker.fetch(new Request('https://w.example/tts', { method: 'OPTIONS', headers: { Origin: SITE, 'Access-Control-Request-Method': 'POST' } }), env);
  check('tts preflight ok', pre.status === 204 && pre.headers.get('access-control-allow-origin') === SITE && /X-Player-Id/.test(pre.headers.get('access-control-allow-headers')));
  const preBad = await worker.fetch(new Request('https://w.example/tts', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } }), env);
  check('tts preflight bad origin', preBad.status === 403);
  check('tts bad origin', (await req('/tts', 'https://evil.example', { text: 'hi', tutor: 'aoi' })).status === 403);
  check('tts GET rejected', (await req('/tts', SITE, null, { method: 'GET' })).status === 405);

  const r = await req('/tts', SITE, { text: 'Hello there, kouhai.', tutor: 'aoi' }, { pid: 'tts-player-1', ip: '7.7.7.1' });
  const bytes = new Uint8Array(await r.arrayBuffer());
  check('tts ok wav passthrough', r.status === 200 && r.headers.get('content-type') === 'audio/wav' && Buffer.from(bytes.subarray(0, 4)).toString() === 'RIFF' && bytes.length === 44 + pcm.length);
  check('tts cors header', r.headers.get('access-control-allow-origin') === SITE);
  check('tts gemini url + key', lastGemini.url === 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash-lite-tts:generateContent' && lastGemini.headers['x-goog-api-key'] === 'gem-key', lastGemini.url);
  const gc = lastGemini.body.generationConfig;
  check('tts request shape', JSON.stringify(gc.responseModalities) === '["AUDIO"]' && lastGemini.body.contents[0].parts[0].text === 'Hello there, kouhai.');
  check('tts voice aoi = Aoede', gc.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName === 'Aoede' && r.headers.get('x-tts-voice') === 'Aoede');

  for (const [tutor, voice] of [['rin', 'Kore'], ['mio', 'Leda'], ['momo', 'Leda'], ['AOI', 'Aoede'], ['unknown', 'Aoede']]) {
    const rr = await req('/tts', 'http://localhost:8000', { text: 'Voice check.', tutor }, { pid: 'tts-voice-' + tutor, ip: '7.7.7.' + (10 + tutor.length) });
    check('tts voice ' + tutor + ' = ' + voice, rr.status === 200 && lastGemini.body.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName === voice);
  }
  {
    const e2 = { ...env, TTS_MODEL: 'gemini-3.8-flash-tts' };
    await req('/tts', SITE, { text: 'Model check.', tutor: 'rin' }, { pid: 'tts-model-01', ip: '7.7.7.3', e: e2 });
    check('tts model from config', lastGemini.url.includes('/models/gemini-3.8-flash-tts:generateContent'), lastGemini.url);
  }

  // raw PCM gets wrapped as WAV
  geminiReply = () => geminiAudio(pcm, 'audio/L16;codec=pcm;rate=24000');
  const rp = await req('/tts', SITE, { text: 'Raw audio.', tutor: 'rin' }, { pid: 'tts-pcm-0001', ip: '7.7.7.4' });
  const wb = Buffer.from(await rp.arrayBuffer());
  check('tts pcm wrapped as wav', rp.status === 200 && wb.subarray(0, 4).toString() === 'RIFF' && wb.subarray(8, 12).toString() === 'WAVE'
    && wb.readUInt32LE(24) === 24000 && wb.readUInt16LE(22) === 1 && wb.readUInt16LE(34) === 16 && wb.readUInt32LE(40) === pcm.length
    && wb.length === 44 + pcm.length && wb.subarray(44).equals(Buffer.from(pcm)));
  geminiReply = () => geminiAudio(pcm, 'audio/l16; rate=16000');
  const rp2 = await req('/tts', SITE, { text: 'Raw audio two.', tutor: 'rin' }, { pid: 'tts-pcm-0001', ip: '7.7.7.4' });
  check('tts pcm rate from mime', Buffer.from(await rp2.arrayBuffer()).readUInt32LE(24) === 16000);
  geminiReply = null;

  check('tts missing text', (await req('/tts', SITE, { tutor: 'aoi' }, { pid: 'tts-bad-0001', ip: '7.7.7.5' })).status === 400);
  check('tts text over 1000', (await req('/tts', SITE, { text: 'a'.repeat(1001), tutor: 'aoi' }, { pid: 'tts-bad-0001', ip: '7.7.7.5' })).status === 413);
  const before = geminiCalls;
  check('tts bad json', (await worker.fetch(new Request('https://w.example/tts', { method: 'POST', headers: { Origin: SITE }, body: '{nope' }), env)).status === 400);
  check('tts no gemini call on bad input', geminiCalls === before);

  const noKey = { ...env, GEMINI_API_KEY: undefined };
  const nk = await req('/tts', SITE, { text: 'hi', tutor: 'aoi' }, { e: noKey });
  check('tts no key -> tts_not_configured', nk.status === 503 && (await nk.json()).error.code === 'tts_not_configured');

  // separate limits: TTS has its own counters
  const s = [];
  for (let i = 1; i <= 4; i++) s.push(await req('/tts', SITE, { text: 'Limit ' + i, tutor: 'mio' }, { pid: 'tts-limit-01', ip: '6.6.6.1' }));
  check('tts player limit 3 then 429', s.slice(0, 3).every(x => x.status === 200) && s[3].status === 429 && (await s[3].json()).error.code === 'tts_daily_limit');
  check('tts limit does not block AI for same player', (await req('/', SITE, { prompt: 'hi' }, { pid: 'tts-limit-01', ip: '6.6.6.1' })).status === 200);
  check('tts ip: other player still ok (4 of 5)', (await req('/tts', SITE, { text: 'Other', tutor: 'aoi' }, { pid: 'tts-limit-02', ip: '6.6.6.1' })).status === 200);
  const ipOver = await req('/tts', SITE, { text: 'Other2', tutor: 'aoi' }, { pid: 'tts-limit-03', ip: '6.6.6.1' });
  check('tts ip limit 429', ipOver.status === 429 && (await ipOver.json()).error.code === 'tts_daily_limit');
  check('tts keys separate in KV', [...kv.keys()].some(k => k.startsWith('tts:p:')) && [...kv.keys()].some(k => k.startsWith('tts:ip:')) && [...kv.keys()].some(k => k.startsWith('p:')));

  // Gemini quota / errors
  geminiReply = () => new Response(JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'quota' } }), { status: 429 });
  const q = await req('/tts', SITE, { text: 'Quota', tutor: 'aoi' }, { pid: 'tts-quota-01', ip: '4.4.4.1' });
  check('gemini 429 -> tts_quota', q.status === 429 && (await q.json()).error.code === 'tts_quota');
  geminiReply = () => new Response(JSON.stringify({ error: { code: 400, status: 'INVALID_ARGUMENT', message: 'bad key' } }), { status: 400 });
  const bad = await req('/tts', SITE, { text: 'Bad', tutor: 'aoi' }, { pid: 'tts-quota-01', ip: '4.4.4.1' });
  check('gemini error -> tts_unavailable', bad.status === 502 && (await bad.json()).error.code === 'tts_unavailable');
  geminiReply = () => new Response(JSON.stringify({ candidates: [{ finishReason: 'OTHER' }] }), { status: 200 });
  const empty = await req('/tts', SITE, { text: 'Empty', tutor: 'aoi' }, { pid: 'tts-quota-01', ip: '4.4.4.1' });
  check('gemini no audio -> tts_unavailable', empty.status === 502 && (await empty.json()).error.code === 'tts_unavailable');
  geminiReply = null;

  // quota details and streaming
  geminiReply = () => new Response(JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'quota', details: [
    { violations: [{ quotaMetric: 'generativelanguage.googleapis.com/generate_content_free_tier_requests', quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier', quotaValue: '3' }] }, { retryDelay: '27.2s' }] } }), { status: 429 });
  const e1 = (await (await req('/tts', SITE, { text: 'Quota', tutor: 'aoi', stream: true }, { e: { ...env, LIMITS: null } })).json()).error;
  check('minute quota details', e1.scope === 'minute' && e1.limit === 3 && e1.retry_after === 28, JSON.stringify(e1));
  geminiReply = () => new Response(JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'quota', details: [
    { violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier', quotaValue: '10' }] }, { retryDelay: '30s' }] } }), { status: 429 });
  const e2 = (await (await req('/tts', SITE, { text: 'Quota', tutor: 'aoi' }, { e: { ...env, LIMITS: null } })).json()).error;
  check('day quota details', e2.scope === 'day' && e2.limit === 10, JSON.stringify(e2));
  const ev = (u, extra = {}) => 'data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/l16; rate=24000; channels=1', data: b64(u) } }] }, ...extra }] }) + '\r\n\r\n';
  geminiReply = () => { const all = new TextEncoder().encode(ev(pcm.subarray(0, 1000)) + ev(pcm.subarray(1000), { finishReason: 'STOP' })); return new Response(new ReadableStream({ start(c) { c.enqueue(all.subarray(0, 700)); c.enqueue(all.subarray(700)); c.close(); } })); };
  const sr = await req('/tts', SITE, { text: 'Stream me.', tutor: 'aoi', stream: true }, { e: { ...env, LIMITS: null } });
  check('stream url', lastGemini.url.endsWith(':streamGenerateContent?alt=sse'), lastGemini.url);
  check('stream pcm bytes', sr.headers.get('content-type') === 'audio/l16;rate=24000' && Buffer.from(await sr.arrayBuffer()).equals(Buffer.from(pcm)));
  geminiReply = () => new Response('data: ' + JSON.stringify({ candidates: [{ finishReason: 'OTHER' }] }) + '\n\n');
  check('empty stream -> 502', (await req('/tts', SITE, { text: 'Empty', tutor: 'aoi', stream: true }, { e: { ...env, LIMITS: null } })).status === 502);
  geminiReply = null;
}

console.log(`\n${pass} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
