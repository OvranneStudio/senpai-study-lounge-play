// mesm-tts worker for Senpai Study Lounge.
// Runs the mesm-tts voices (Apache-2.0, https://huggingface.co/mesmertech/mesm-tts) off the page's main thread.
// The engine code is vendored in lib/mesm/ (one small change: v5/paradee.mjs accepts a "g2p" URL option).
// Model, engine and dictionary files are fetched from Hugging Face, pinned to one revision, and kept in the Cache API.
// Messages in:  { op: "load", girl } | { op: "synth", id, girl, text }
// Messages out: { op: "loaded", girl, ok, ms, error } | { op: "audio", id, girl, ok, samples, rate, ms, error }
const HF = "https://huggingface.co/mesmertech/mesm-tts/resolve/ddaed5ab13f595e2913afa1915325c9ee3c14ed0/web/";
const LIB = new URL("../lib/mesm/", import.meta.url);
const CACHE = "senpai-mesm-ddaed5a";

// Keep Hugging Face downloads in the Cache API so later visits don't download them again
// (Hugging Face marks these files "no-store", so the normal browser cache can't be relied on).
const netFetch = self.fetch.bind(self);
self.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!url.startsWith(HF) || !self.caches) return netFetch(input, init);
  let cache = null;
  try { cache = await caches.open(CACHE); const hit = await cache.match(url); if (hit) return hit; } catch (e) {}
  const r = await netFetch(input, init);
  if (cache && r.ok && r.status === 200) { try { await cache.put(url, r.clone()); } catch (e) {} }
  return r;
};

// One voice per girl. rate = playback speed/pitch multiplier (above 1 = a bit faster and higher).
const VOICES = {
  aoi: { kind: "heart", rate: 1.0, gainDb: 2.4 },
  rin: { kind: "pv", voice: "maeve", rate: 1.0, gainDb: 1.4, join: { gap_scale: 0.756, lead_keep_s: 0.02 } },
  mio: { kind: "pv", voice: "wren", rate: 1.08, gainDb: 1.4, join: { gap_scale: 0.787, lead_keep_s: 0.02 } },
};

let relaxedP = null;
function relaxed() {
  relaxedP ??= import(new URL("v5/engine/pdn_v5.mjs", LIB)).then(m => m.relaxedSimdSupported());
  return relaxedP;
}

const engines = {};
function engineFor(girl) {
  const v = VOICES[girl] || VOICES.aoi;
  const key = v.kind === "heart" ? "heart" : v.voice;
  if (!engines[key]) {
    engines[key] = (async () => {
      const r = await relaxed();
      if (v.kind === "heart") {
        const { loadParadee } = await import(new URL("v5/paradee.mjs", LIB));
        return loadParadee({
          model: HF + "v5/models/v59_hq.pdn5",
          wasm: HF + "v5/engine/" + (r ? "pdn_v5_r.wasm" : "pdn_v5.wasm"),
          lexicon: HF + "v5/frontend/us_neon.plx3",
          g2p: HF + "v5/frontend/plx3_nn.wasm",
        });
      }
      const { loadParadee } = await import(new URL("pv/pv.mjs", LIB));
      return loadParadee({
        base: HF + "v2/", // dictionary files live in the v2 bundle
        model: HF + "voices/" + v.voice + ".pdn",
        wasm: HF + "pv/engine/" + (r ? "pdn_r.wasm" : "pdn.wasm"),
        join: v.join,
        // no eSpeak NG (GPL) fallback: rare unknown words are read as spelled instead
        espeak: async () => ({ phonemize: async (t) => t }),
      });
    })().catch(e => { delete engines[key]; throw e; });
  }
  return engines[key];
}

// the voice's level, then a soft knee above 0.9 (same as mesm-tts's own web/say.mjs)
function level(y, gainDb) {
  const g = 10 ** (gainDb / 20);
  for (let i = 0; i < y.length; i++) { const s = y[i] * g, a = Math.abs(s); y[i] = a <= 0.9 ? s : Math.sign(s) * (0.9 + 0.1 * Math.tanh((a - 0.9) / 0.1)); }
  return y;
}

// jobs run one at a time
let chain = Promise.resolve();
self.onmessage = ({ data: m }) => {
  chain = chain.then(async () => {
    const girl = VOICES[m.girl] ? m.girl : "aoi";
    if (m.op === "load") {
      const t = performance.now();
      try { await engineFor(girl); self.postMessage({ op: "loaded", girl, ok: true, ms: Math.round(performance.now() - t) }); }
      catch (e) { self.postMessage({ op: "loaded", girl, ok: false, error: String(e && e.message || e) }); }
      return;
    }
    if (m.op === "synth") {
      const t = performance.now();
      try {
        const tts = await engineFor(girl);
        const v = VOICES[girl];
        let y = await tts.synth(m.text, { speed: 1 });
        y = level(y instanceof Float32Array ? y : Float32Array.from(y), v.gainDb);
        self.postMessage({ op: "audio", id: m.id, girl, ok: true, samples: y, rate: (tts.sampleRate || 24000) * v.rate, ms: Math.round(performance.now() - t) }, [y.buffer]);
      } catch (e) {
        self.postMessage({ op: "audio", id: m.id, girl, ok: false, error: String(e && e.message || e) });
      }
    }
  }).catch(() => {});
};
