/* Senpai Study Lounge — A+ Layered Gacha Audio Engine (WebAudio synthesis, $0 external assets)
   Studio-style stereo reverb, soft compressor, FM crystalline bells, lush orchestral/synth pads,
   brass stings, sub-bass drops, and shimmering stardust cascades.
   Strictly respects AUDIO.prefs.sfx (volume & mute). */
'use strict';

const GACHA_AUDIO = (() => {
  let ctx = null, master = null, comp = null, dry = null, wet = null, rev = null, noiseBuf = null;

  const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const sfxVol = () => {
    try {
      if (typeof AUDIO !== 'undefined' && AUDIO.prefs && typeof AUDIO.prefs.sfx === 'number') {
        return Math.max(0, Math.min(1, AUDIO.prefs.sfx));
      }
    } catch (e) {}
    return 0.7;
  };

  function ensure() {
    const v = sfxVol();
    if (v <= 0.001) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 18;
      comp.ratio.value = 4;
      comp.attack.value = 0.004;
      comp.release.value = 0.18;

      master = ctx.createGain();
      master.gain.value = v * 0.78;
      comp.connect(master);
      master.connect(ctx.destination);

      dry = ctx.createGain();
      dry.gain.value = 0.85;
      dry.connect(comp);

      // Stereo algorithmic hall reverb (2.1s silky decay with high-frequency damping)
      rev = ctx.createConvolver();
      const sr = ctx.sampleRate, len = Math.floor(sr * 2.1);
      const ir = ctx.createBuffer(2, len, sr);
      for (let ch = 0; ch < 2; ch++) {
        const d = ir.getChannelData(ch);
        let lp = 0;
        for (let i = 0; i < len; i++) {
          const env = Math.pow(1 - i / len, 2.7) * (i < sr * 0.018 ? i / (sr * 0.018) : 1);
          const n = Math.random() * 2 - 1;
          lp = lp * 0.62 + n * 0.38;
          d[i] = lp * env;
        }
      }
      rev.buffer = ir;
      wet = ctx.createGain();
      wet.gain.value = 0.38;
      rev.connect(wet);
      wet.connect(comp);

      // Reusable 2s white noise buffer
      noiseBuf = ctx.createBuffer(1, sr * 2, sr);
      const nd = noiseBuf.getChannelData(0);
      for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    master.gain.setTargetAtTime(v * 0.78, ctx.currentTime, 0.015);
    return ctx;
  }

  function route(node, pan = 0, sendRev = 0.45) {
    let out = node;
    if (typeof ctx.createStereoPanner === 'function' && pan !== 0) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      node.connect(p);
      out = p;
    }
    out.connect(dry);
    if (sendRev > 0) {
      const rg = ctx.createGain();
      rg.gain.value = sendRev;
      out.connect(rg);
      rg.connect(rev);
    }
  }

  // ---- Synthesis primitives
  function bell(freq, t, dur = 1.1, vol = 0.14, pan = 0, revSend = 0.55) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(vol * 0.28, t + dur * 0.35);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);

    // Additive crystalline bell: fundamental + slightly detuned octave + metallic shimmer partial
    const partials = [
      [1, 'sine', 1.0],
      [2.002, 'sine', 0.34],
      [3.01, 'triangle', 0.14],
      [5.04, 'sine', 0.06]
    ];
    for (const [mult, type, amp] of partials) {
      const o = ctx.createOscillator(), pg = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq * mult, t);
      pg.gain.value = amp;
      o.connect(pg);
      pg.connect(g);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
    route(g, pan, revSend);
  }

  function harp(freq, t, dur = 1.3, vol = 0.12, pan = 0) {
    const f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(Math.min(9000, freq * 6), t);
    f.frequency.exponentialRampToValueAtTime(Math.max(500, freq * 1.4), t + dur * 0.7);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0006, t + dur);
    const o1 = ctx.createOscillator(), o2 = ctx.createOscillator();
    o1.type = 'triangle'; o1.frequency.setValueAtTime(freq, t);
    o2.type = 'sine'; o2.frequency.setValueAtTime(freq * 2, t);
    const g2 = ctx.createGain(); g2.gain.value = 0.25;
    o1.connect(f); o2.connect(g2); g2.connect(f);
    f.connect(g);
    route(g, pan, 0.55);
    o1.start(t); o2.start(t);
    o1.stop(t + dur + 0.04); o2.stop(t + dur + 0.04);
  }

  function pad(freqs, t, dur = 2.2, vol = 0.075, cutHi = 3200) {
    const f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = 'lowpass';
    f.Q.value = 0.8;
    f.frequency.setValueAtTime(420, t);
    f.frequency.exponentialRampToValueAtTime(cutHi, t + Math.min(0.45, dur * 0.25));
    f.frequency.exponentialRampToValueAtTime(900, t + dur);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + Math.min(0.28, dur * 0.18));
    g.gain.setValueAtTime(vol * 0.88, t + dur * 0.55);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);

    freqs.forEach((fr, idx) => {
      [-5, 5].forEach(det => {
        const o = ctx.createOscillator();
        o.type = idx % 2 === 0 ? 'sawtooth' : 'triangle';
        o.frequency.setValueAtTime(fr, t);
        o.detune.value = det;
        o.connect(f);
        o.start(t);
        o.stop(t + dur + 0.06);
      });
    });
    f.connect(g);
    route(g, 0, 0.7);
  }

  function brass(freq, t, dur = 1.1, vol = 0.085, pan = 0) {
    const f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = 'lowpass';
    f.Q.value = 1.4;
    f.frequency.setValueAtTime(freq * 1.4, t);
    f.frequency.exponentialRampToValueAtTime(Math.min(5400, freq * 5.2), t + 0.09);
    f.frequency.exponentialRampToValueAtTime(freq * 2.2, t + dur);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.045);
    g.gain.setValueAtTime(vol * 0.82, t + dur * 0.6);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);

    [-4, 0, 4].forEach(det => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(freq, t);
      o.detune.value = det;
      o.connect(f);
      o.start(t);
      o.stop(t + dur + 0.05);
    });
    f.connect(g);
    route(g, pan, 0.48);
  }

  function subDrop(t, f0 = 120, f1 = 36, dur = 0.65, vol = 0.34) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.75);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g);
    route(g, 0, 0.12);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  function noiseSweep(t, f0, f1, dur = 0.45, vol = 0.16, type = 'bandpass', q = 1.6, pan = 0) {
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf;
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + Math.min(0.08, dur * 0.28));
    g.gain.exponentialRampToValueAtTime(0.0006, t + dur);
    s.connect(f); f.connect(g);
    route(g, pan, 0.32);
    s.start(t);
    s.stop(t + dur + 0.04);
  }

  function sparkleCascade(t, notes, count = 10, spread = 0.7, vol = 0.065) {
    for (let i = 0; i < count; i++) {
      const m = notes[i % notes.length] + (i >= notes.length ? 12 : 0);
      const dt = (i / Math.max(1, count)) * spread + Math.random() * 0.03;
      const pan = ((i % 2 === 0 ? -1 : 1) * (0.25 + Math.random() * 0.55));
      bell(midi(m), t + dt, 0.7 + Math.random() * 0.45, vol * (0.7 + Math.random() * 0.4), pan, 0.65);
    }
  }

  // ---- Gacha Sound Palette
  const SOUNDS = {
    click(t) {
      bell(midi(91), t, 0.14, 0.075, 0, 0.22);
      noiseSweep(t, 4200, 1800, 0.03, 0.04, 'highpass', 1.2);
    },
    skipClick(t) {
      bell(midi(88), t, 0.12, 0.08, -0.2, 0.25);
      bell(midi(95), t + 0.035, 0.18, 0.07, 0.2, 0.3);
    },
    packAppear(t) {
      noiseSweep(t, 380, 2600, 0.35, 0.09, 'bandpass', 1.4);
      [76, 83, 88].forEach((m, i) => bell(midi(m), t + 0.06 + i * 0.06, 0.75, 0.075, (i - 1) * 0.35, 0.55));
    },
    whoosh(t) {
      noiseSweep(t, 260, 3400, 0.42, 0.17, 'bandpass', 1.3);
      noiseSweep(t + 0.05, 1600, 480, 0.38, 0.08, 'lowpass', 0.9);
    },
    charge(t) {
      // Rising crystalline tension swell
      const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain();
      o1.type = 'triangle'; o2.type = 'sine';
      o1.frequency.setValueAtTime(220, t); o1.frequency.exponentialRampToValueAtTime(660, t + 0.95);
      o2.frequency.setValueAtTime(330, t); o2.frequency.exponentialRampToValueAtTime(990, t + 0.95);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.09, t + 0.65);
      g.gain.exponentialRampToValueAtTime(0.001, t + 1.0);
      o1.connect(g); o2.connect(g);
      route(g, 0, 0.5);
      o1.start(t); o2.start(t); o1.stop(t + 1.05); o2.stop(t + 1.05);
      noiseSweep(t, 500, 4200, 0.85, 0.08, 'bandpass', 2.0);
    },
    tierTick(t, lvl = 0) {
      const notes = [78, 82, 85, 90]; // F#5, A#5, C#6, F#6
      const m = notes[Math.min(3, Math.max(0, lvl))];
      bell(midi(m), t, 0.55 + lvl * 0.15, 0.1 + lvl * 0.025, 0, 0.55);
      if (lvl >= 1) bell(midi(m + 7), t + 0.03, 0.5, 0.055, 0.35, 0.6);
      if (lvl >= 2) {
        subDrop(t, 95, 42, 0.35, 0.18);
        sparkleCascade(t + 0.04, [85, 90, 94, 97], 4 + lvl * 2, 0.28, 0.05);
      }
    },
    urHeartbeat(t) {
      subDrop(t, 82, 34, 0.26, 0.34);
      subDrop(t + 0.22, 74, 30, 0.34, 0.28);
      bell(midi(97), t + 0.05, 0.9, 0.045, 0, 0.75);
    },
    tear(t, rar = 'R') {
      // Crisp foil rip + crystalline burst
      for (let i = 0; i < 9; i++) {
        noiseSweep(t + i * 0.018, 2200 + i * 240, 5200, 0.045, 0.11, 'bandpass', 2.4, (Math.random() - 0.5) * 0.4);
      }
      if (rar === 'UR') {
        subDrop(t + 0.12, 130, 32, 0.85, 0.42);
        noiseSweep(t + 0.12, 6500, 1200, 0.55, 0.22, 'highpass', 0.8);
        pad([midi(66), midi(70), midi(73), midi(77), midi(80)], t + 0.14, 2.2, 0.095, 5200);
        sparkleCascade(t + 0.16, [78, 82, 85, 89, 90, 94], 14, 0.85, 0.075);
      } else if (rar === 'SSR') {
        subDrop(t + 0.12, 110, 38, 0.65, 0.34);
        noiseSweep(t + 0.12, 5200, 1400, 0.45, 0.16, 'highpass', 0.9);
        pad([midi(62), midi(66), midi(69), midi(73)], t + 0.14, 1.7, 0.08, 4200);
        sparkleCascade(t + 0.16, [74, 78, 81, 85, 86], 9, 0.6, 0.065);
      } else if (rar === 'SR') {
        subDrop(t + 0.1, 95, 44, 0.38, 0.2);
        [72, 76, 79, 84].forEach((m, i) => bell(midi(m), t + 0.12 + i * 0.04, 0.8, 0.085, (i - 1.5) * 0.25, 0.55));
      } else {
        noiseSweep(t + 0.1, 3200, 1200, 0.25, 0.11, 'bandpass', 1.2);
        [72, 76, 79].forEach((m, i) => bell(midi(m), t + 0.1 + i * 0.04, 0.55, 0.07, (i - 1) * 0.2, 0.45));
      }
    },
    deal(t, idx = 0) {
      noiseSweep(t, 1800 + idx * 90, 4200 + idx * 110, 0.075, 0.095, 'bandpass', 2.0, ((idx % 5) - 2) * 0.22);
      bell(midi(84 + (idx % 6)), t + 0.01, 0.18, 0.04, ((idx % 5) - 2) * 0.22, 0.28);
    },
    shuffle(t) {
      // Two-pass stereo card riffle + square-up snap across the 1.15s shuffle
      for (let i = 0; i < 10; i++) {
        noiseSweep(t + i * 0.038, 1700 + (i % 4) * 420, 3600, 0.045, 0.085, 'bandpass', 2.1, (i / 9 - 0.5) * 0.7);
      }
      for (let i = 0; i < 9; i++) {
        noiseSweep(t + 0.46 + i * 0.04, 2100 + (i % 3) * 480, 4200, 0.042, 0.09, 'bandpass', 2.3, (0.5 - i / 8) * 0.7);
      }
      noiseSweep(t + 0.92, 1200, 3200, 0.09, 0.11, 'bandpass', 1.6, 0);
      bell(midi(84), t + 0.93, 0.32, 0.055, 0, 0.38);
    },
    roll(t) {
      for (let i = 0; i < 8; i++) {
        bell(midi(76 + i * 2), t + i * 0.055, 0.25, 0.045 + i * 0.004, (i / 7 - 0.5) * 0.6, 0.35);
      }
    },
    flip(t) {
      noiseSweep(t, 1400, 3800, 0.08, 0.11, 'bandpass', 1.6);
      bell(midi(81), t + 0.015, 0.28, 0.07, 0, 0.35);
    },
    chime(t) {
      [76, 83, 88].forEach((m, i) => bell(midi(m), t + i * 0.11, 1.1, 0.095, (i - 1) * 0.3, 0.6));
    },
    pullR(t) {
      noiseSweep(t, 1600, 3600, 0.09, 0.09, 'bandpass', 1.5);
      [72, 76, 79].forEach((m, i) => bell(midi(m), t + i * 0.055, 0.65, 0.09, (i - 1) * 0.25, 0.45));
    },
    pullSR(t) {
      subDrop(t, 96, 44, 0.36, 0.18);
      noiseSweep(t, 2000, 5800, 0.22, 0.11, 'bandpass', 1.4);
      [69, 73, 76, 81, 85].forEach((m, i) => harp(midi(m), t + i * 0.05, 1.0, 0.11, (i - 2) * 0.25));
      sparkleCascade(t + 0.22, [81, 85, 88, 93], 5, 0.38, 0.055);
    },
    pullSSR(t) {
      // Radiant Golden Fanfare
      subDrop(t, 118, 38, 0.65, 0.34);
      noiseSweep(t, 800, 6200, 0.35, 0.14, 'bandpass', 1.1);
      // Ascending golden harp sweep (D major 9)
      [62, 66, 69, 73, 74, 78, 81, 86].forEach((m, i) => harp(midi(m), t + i * 0.048, 1.35, 0.11, (i / 7 - 0.5) * 0.9));
      // Warm fanfare brass + lush pad
      brass(midi(62), t + 0.36, 1.35, 0.085, -0.3);
      brass(midi(69), t + 0.38, 1.35, 0.08, 0.3);
      brass(midi(74), t + 0.42, 1.5, 0.095, 0);
      pad([midi(62), midi(66), midi(69), midi(73), midi(76)], t + 0.36, 2.3, 0.08, 4400);
      sparkleCascade(t + 0.38, [78, 81, 85, 86, 90, 93], 11, 0.85, 0.068);
    },
    pullUR(t) {
      // Prismatic Supernova Fanfare (Genshin / Blue Archive inspired)
      subDrop(t, 140, 30, 0.95, 0.44);
      noiseSweep(t, 7000, 900, 0.55, 0.22, 'highpass', 0.8);
      // Shimmering 2-octave celesta/harp cascade (F# major 9)
      const arp = [66, 70, 73, 77, 78, 82, 85, 89, 90, 94];
      arp.forEach((m, i) => {
        harp(midi(m), t + i * 0.044, 1.6, 0.11, (i / 9 - 0.5) * 1.1);
        if (i % 2 === 0) bell(midi(m + 12), t + i * 0.044 + 0.02, 1.1, 0.055, -(i / 9 - 0.5) * 0.9, 0.65);
      });
      // Triumphant brass fanfare + choir-like major 9th swell
      brass(midi(54), t + 0.44, 1.8, 0.095, 0);
      brass(midi(66), t + 0.46, 1.8, 0.095, -0.38);
      brass(midi(73), t + 0.48, 1.8, 0.09, 0.38);
      brass(midi(78), t + 0.52, 2.0, 0.11, 0);
      pad([midi(66), midi(70), midi(73), midi(77), midi(80), midi(85)], t + 0.44, 3.0, 0.095, 5600);
      // Second resolving shimmer bloom
      bell(midi(90), t + 0.54, 1.8, 0.12, 0, 0.72);
      sparkleCascade(t + 0.52, [82, 85, 89, 90, 94, 97], 16, 1.25, 0.072);
    },
    starPop(t, idx = 0) {
      const scale = [81, 83, 85, 88, 90, 93];
      bell(midi(scale[idx % scale.length]), t, 0.42, 0.085, (idx - 2) * 0.2, 0.5);
    },
    newBadge(t) {
      bell(midi(88), t, 0.45, 0.085, -0.25, 0.55);
      bell(midi(95), t + 0.07, 0.65, 0.095, 0.25, 0.6);
    },
    summary(t, bestRar = 'R') {
      if (bestRar === 'UR') {
        pad([midi(66), midi(73), midi(78), midi(82)], t, 1.9, 0.07, 4200);
        sparkleCascade(t + 0.05, [78, 82, 85, 90, 94], 10, 0.65, 0.06);
      } else if (bestRar === 'SSR') {
        pad([midi(62), midi(69), midi(74), midi(78)], t, 1.5, 0.065, 3600);
        sparkleCascade(t + 0.05, [74, 78, 81, 86], 7, 0.5, 0.055);
      } else {
        [72, 76, 79, 84].forEach((m, i) => bell(midi(m), t + i * 0.06, 0.7, 0.075, (i - 1.5) * 0.25, 0.48));
      }
    }
  };

  function play(name, ...args) {
    try {
      const c = ensure();
      if (!c || !SOUNDS[name]) return false;
      SOUNDS[name](c.currentTime + 0.006, ...args);
      return true;
    } catch (e) {
      return false;
    }
  }

  // Hook into AUDIO.sfx so existing gacha sfx() calls automatically use our studio-grade engine
  if (typeof AUDIO !== 'undefined' && typeof AUDIO.sfx === 'function') {
    const origSfx = AUDIO.sfx;
    const GACHA_ONLY = new Set(['pullR', 'pullSR', 'pullSSR', 'pullUR', 'tear', 'charge', 'flip', 'deal', 'shuffle', 'roll', 'chime']);
    AUDIO.sfx = function (name) {
      const packOpen = document.body.classList.contains('pk-open');
      if (GACHA_ONLY.has(name) || (packOpen && (name === 'whoosh' || name === 'click'))) {
        if (typeof pressSfxed !== 'undefined') pressSfxed = true;
        if (play(name)) return;
      }
      return origSfx.apply(this, arguments);
    };
  }

  return { play, sfxVol };
})();
