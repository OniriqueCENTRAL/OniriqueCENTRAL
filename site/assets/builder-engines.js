// Moteurs audio d'ONIRIQUE BUILDER (page builder) : la liste des moteurs, leurs réglages, et leur écoute dans le
// navigateur (Web Audio). Les réglages reprennent ceux des plugins ONIRIQUE ; le plugin installé par la Centrale
// jouera les vrais moteurs C++, cette écoute en est une version navigateur.
// shortcut: écoute Web Audio approchée (VISION en une bande, reverb par convolution), à remplacer par les moteurs C++
// compilés en WebAssembly quand le plugin BUILDER existera.
(function () {
  const dB = (d) => Math.pow(10, d / 20);
  const set = (ctx, param, v) => param.setTargetAtTime(v, ctx.currentTime, 0.015);
  const pct = (v) => Math.round(v) + " %";
  const db = (v) => (v > 0 ? "+" : "") + (Math.round(v * 10) / 10) + " dB";
  const hz = (v) => (v >= 1000 ? (Math.round(v / 100) / 10) + " kHz" : Math.round(v) + " Hz");
  const ms = (v) => (v >= 1000 ? (Math.round(v / 10) / 100) + " s" : (v < 10 ? Math.round(v * 10) / 10 : Math.round(v)) + " ms");
  const sec = (v) => (Math.round(v * 10) / 10) + " s";
  const num = (v) => String(Math.round(v * 10) / 10);

  // Courbes de saturation, normalisées pour rester à ±1.
  function curve(mode, drive) {
    const n = 4096, c = new Float32Array(n), k = 1 + (drive / 100) * 30;
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      let y;
      if (mode === "tube") y = x >= 0 ? (1 - Math.exp(-k * x)) / (1 - Math.exp(-k)) : -(1 - Math.exp(k * x)) / (1 - Math.exp(-k)) * 0.85;
      else if (mode === "trans") { const a = k * x; y = a / Math.pow(1 + Math.pow(Math.abs(a), 2.5), 1 / 2.5) / (k / Math.pow(1 + Math.pow(k, 2.5), 1 / 2.5)); }
      else if (mode === "smile") y = Math.atan(k * x) / Math.atan(k);
      else y = Math.tanh(k * x) / Math.tanh(k);
      c[i] = Math.max(-1, Math.min(1, y));
    }
    return c;
  }
  const bits = (b) => { const n = 4096, c = new Float32Array(n), q = Math.pow(2, b - 1); for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.round(x * q) / q; } return c; };

  // Mélange sec / traité.
  function mixer(ctx) {
    const input = ctx.createGain(), output = ctx.createGain(), dry = ctx.createGain(), wet = ctx.createGain();
    input.connect(dry).connect(output); wet.connect(output);
    return { input, output, wet, mix: (v) => { set(ctx, dry.gain, 1 - v / 100); set(ctx, wet.gain, v / 100); } };
  }
  const biquad = (ctx, type, f, q = 0.7071) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
  const shaper = (ctx) => { const s = ctx.createWaveShaper(); s.oversample = "4x"; return s; };
  const chainNodes = (...nodes) => { for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]); return nodes[nodes.length - 1]; };
  // Séparation Linkwitz-Riley 4e ordre : graves + aigus se rajoutent à plat.
  const lr4 = (ctx, type, f) => { const a = biquad(ctx, type, f), b = biquad(ctx, type, f); a.connect(b); return { in: a, out: b, freq: (v) => { set(ctx, a.frequency, v); set(ctx, b.frequency, v); } }; };

  // Réponse impulsionnelle d'un espace : bruit stéréo qui s'éteint, couleur et densité selon l'espace.
  const SPACES = [
    { name: "ROOM", tone: 9000, early: 0.02, sparkle: 0 },
    { name: "PLATE I", tone: 14000, early: 0.003, sparkle: 0.15 },
    { name: "PLATE II", tone: 4200, early: 0.003, sparkle: 0 },
    { name: "HALL", tone: 7000, early: 0.035, sparkle: 0 },
    { name: "SHIMMER", tone: 16000, early: 0.02, sparkle: 0.6 },
    { name: "ONIRIQUE", tone: 3200, early: 0.05, sparkle: 0.25 },
  ];
  function impulse(ctx, space, seconds) {
    const sr = ctx.sampleRate, len = Math.max(1, Math.floor(sr * seconds)), buf = ctx.createBuffer(2, len, sr);
    const s = SPACES[space] || SPACES[0], a = Math.exp(-2 * Math.PI * s.tone / sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0, ph = Math.random() * 6;
      for (let i = 0; i < len; i++) {
        const t = i / sr, env = Math.pow(1 - i / len, 2) * Math.exp(-6.9 * t / seconds) * Math.min(1, t / s.early + 0.05);
        lp = lp * a + (Math.random() * 2 - 1) * (1 - a);
        // L'octave aérienne de SHIMMER et ONIRIQUE : une nappe qui monte au lieu de s'éteindre tout de suite.
        const air = s.sparkle ? Math.sin(ph += 2 * Math.PI * (880 + 440 * Math.sin(t * 0.7 + ch)) / sr) * (Math.random() * 2 - 1) * s.sparkle * Math.min(1, t * 2) : 0;
        d[i] = (lp * 2.2 + air * 0.5) * env;
      }
    }
    return buf;
  }

  const clampF = (v, a, b) => Math.min(b, Math.max(a, v));
  const N73_DB = [20, 15, 10, 5, 0, -5, -10, null, 20, 25, 30, 35, 40, 45, 50, null, 55, 60, 65, 70, 75, 80];
  const N73_GAINS = N73_DB.map((g, i) => (g === null ? "OFF" : (i < 8 ? "LINE " + (g > 0 ? "+" : "") + g : "MIC " + g) + " dB"));
  const ENGINES = [
    { id: "vision", name: "VISION", kind: "Saturation", from: "ONIRIQUE VISION", real: true,
      params: [
        { id: "type", label: "Saturation", choices: ["TAPE", "TUBE", "TRANS"], def: 0 },
        { id: "drive", label: "Drive", min: 0, max: 100, def: 35, fmt: pct },
        { id: "current", label: "Mouvement", min: 0, max: 100, def: 0, fmt: pct },
        { id: "color", label: "Couleur", choices: ["OFF", "INFRA", "TERRA", "SUPRA"], def: 0 },
        { id: "hyper", label: "Hyper", choices: ["NON", "OUI"], def: 0 },
        { id: "input", label: "Entrée", min: -24, max: 24, def: 0, fmt: db },
        { id: "mix", label: "Mix", min: 0, max: 100, def: 100, fmt: pct },
        { id: "output", label: "Sortie", min: -24, max: 12, def: 0, fmt: db },
      ],
      build(ctx) {
        const m = mixer(ctx), inG = ctx.createGain(), lo = biquad(ctx, "lowshelf", 150), mid = biquad(ctx, "peaking", 1000, 0.7), hi = biquad(ctx, "highshelf", 5000), sh = shaper(ctx), comp = ctx.createGain(), out = ctx.createGain();
        m.input.connect(inG); chainNodes(inG, lo, mid, hi, sh, comp, m.wet); m.output.connect(out);
        const st = { type: 0, drive: 35, hyper: 0 };
        const shape = () => { const d = Math.min(100, st.drive * (st.hyper ? 1.6 : 1)); sh.curve = curve(["tape", "tube", "trans"][st.type], d); set(ctx, comp.gain, dB(-d * 0.12)); };
        return { input: m.input, output: out, set(p, v) {
          if (p === "type" || p === "drive" || p === "hyper") { st[p] = v; shape(); }
          else if (p === "color") { set(ctx, lo.gain, v === 1 ? 4 : 0); set(ctx, mid.gain, v === 2 ? 3 : 0); set(ctx, hi.gain, v === 3 ? 4 : 0); }
          else if (p === "input") set(ctx, inG.gain, dB(v)); else if (p === "mix") m.mix(v); else if (p === "output") set(ctx, out.gain, dB(v));
        } };
      } },
    { id: "sourire", name: "SOURIRE", kind: "Saturation de mastering", from: "Builder",
      params: [
        { id: "sourire", label: "Sourire", min: 0, max: 100, def: 40, fmt: pct },
        { id: "sortie", label: "Sortie", min: -24, max: 12, def: 0, fmt: db },
      ],
      build(ctx) {
        const lo = biquad(ctx, "lowshelf", 90), hi = biquad(ctx, "highshelf", 9000), sh = shaper(ctx), out = ctx.createGain();
        chainNodes(lo, hi, sh, out);
        return { input: lo, output: out, set(p, v) {
          if (p === "sourire") { set(ctx, lo.gain, v * 0.05); set(ctx, hi.gain, v * 0.06); sh.curve = curve("smile", v * 0.4); }
          else set(ctx, out.gain, dB(v));
        } };
      } },
    { id: "broyage", name: "BROYAGE", kind: "Lo-fi", from: "Builder",
      params: [
        { id: "bits", label: "Bits", min: 2, max: 16, def: 8, step: 1, fmt: (v) => Math.round(v) + " bits" },
        { id: "couleur", label: "Couleur", min: 500, max: 20000, def: 8000, log: true, fmt: hz },
        { id: "mix", label: "Mix", min: 0, max: 100, def: 100, fmt: pct },
      ],
      build(ctx) {
        const m = mixer(ctx), sh = ctx.createWaveShaper(), lp = biquad(ctx, "lowpass", 8000);
        m.input.connect(sh); chainNodes(sh, lp, m.wet);
        return { input: m.input, output: m.output, set(p, v) {
          if (p === "bits") sh.curve = bits(Math.round(v)); else if (p === "couleur") set(ctx, lp.frequency, v); else m.mix(v);
        } };
      } },
    { id: "n73", name: "N73", kind: "Préampli et EQ", from: "ONIRIQUE N73", real: true,
      params: [
        { id: "gain", label: "Gain", choices: N73_GAINS, def: 4 },
        { id: "hpf", label: "Passe-haut", choices: ["OFF", "50 Hz", "80 Hz", "160 Hz", "300 Hz"], def: 0 },
        { id: "low", label: "Graves", min: -16, max: 16, def: 0, fmt: db },
        { id: "lowfreq", label: "Fréq. graves", choices: ["OFF", "35 Hz", "60 Hz", "110 Hz", "220 Hz"], def: 0 },
        { id: "mid", label: "Médiums", min: -18, max: 18, def: 0, fmt: db },
        { id: "midfreq", label: "Fréq. médiums", choices: ["OFF", "360 Hz", "700 Hz", "1,6 kHz", "3,2 kHz", "4,8 kHz", "7,2 kHz"], def: 0 },
        { id: "high", label: "Aigus 12 kHz", min: -16, max: 16, def: 0, fmt: db },
        { id: "output", label: "Sortie", min: -24, max: 12, def: 0, fmt: db },
      ],
      build(ctx) {
        const pre = ctx.createGain(), hp = biquad(ctx, "highpass", 10), lo = biquad(ctx, "lowshelf", 110), mid = biquad(ctx, "peaking", 3200, 0.9), hi = biquad(ctx, "highshelf", 12000), sh = shaper(ctx), post = ctx.createGain(), out = ctx.createGain();
        chainNodes(pre, hp, lo, mid, hi, sh, post, out);
        const HP = [10, 50, 80, 160, 300], LO = [0, 35, 60, 110, 220], MID = [0, 360, 700, 1600, 3200, 4800, 7200], st = { low: 0, lowfreq: 0, mid: 0, midfreq: 0 };
        const eq = () => { set(ctx, lo.gain, st.lowfreq ? st.low : 0); if (st.lowfreq) set(ctx, lo.frequency, LO[st.lowfreq]); set(ctx, mid.gain, st.midfreq ? st.mid : 0); if (st.midfreq) set(ctx, mid.frequency, MID[st.midfreq]); };
        return { input: pre, output: out, set(p, v) {
          if (p === "gain") { const g = N73_DB[v] ?? 0; sh.curve = curve("tube", Math.max(0, g) * 0.6); set(ctx, pre.gain, g === null ? 0 : dB(Math.min(g, 20) * 0.3)); set(ctx, post.gain, dB(-Math.max(0, g) * 0.15)); }
          else if (p === "hpf") set(ctx, hp.frequency, HP[v]); else if (p === "high") set(ctx, hi.gain, v);
          else if (p in st) { st[p] = v; eq(); } else set(ctx, out.gain, dB(v));
        } };
      } },
    { id: "eq", name: "EQ", kind: "Égaliseur", from: "Builder",
      params: [
        { id: "hpf", label: "Passe-haut", min: 20, max: 1000, def: 20, log: true, fmt: hz },
        { id: "graves", label: "Graves", min: -18, max: 18, def: 0, fmt: db },
        { id: "midf", label: "Fréq. médiums", min: 200, max: 8000, def: 1500, log: true, fmt: hz },
        { id: "mid", label: "Médiums", min: -18, max: 18, def: 0, fmt: db },
        { id: "midq", label: "Largeur", min: 0.3, max: 6, def: 1, fmt: num },
        { id: "aigus", label: "Aigus", min: -18, max: 18, def: 0, fmt: db },
        { id: "lpf", label: "Passe-bas", min: 1000, max: 20000, def: 20000, log: true, fmt: hz },
      ],
      build(ctx) {
        const hp = biquad(ctx, "highpass", 20), lo = biquad(ctx, "lowshelf", 110), mid = biquad(ctx, "peaking", 1500, 1), hi = biquad(ctx, "highshelf", 8000), lp = biquad(ctx, "lowpass", 20000);
        chainNodes(hp, lo, mid, hi, lp);
        const map = { hpf: hp.frequency, graves: lo.gain, midf: mid.frequency, mid: mid.gain, midq: mid.Q, aigus: hi.gain, lpf: lp.frequency };
        return { input: hp, output: lp, set: (p, v) => set(ctx, map[p], v) };
      } },
    { id: "weight", name: "WEIGHT", kind: "EQ à lampes", from: "ONIRIQUE WEIGHT", real: true,
      params: [
        { id: "lowboost", label: "Boost graves", min: 0, max: 10, def: 0, fmt: num },
        { id: "lowatten", label: "Atténuation graves", min: 0, max: 10, def: 0, fmt: num },
        { id: "lowfreq", label: "Fréq. graves", choices: ["20", "30", "60", "100"], def: 2 },
        { id: "highboost", label: "Boost aigus", min: 0, max: 10, def: 0, fmt: num },
        { id: "bandwidth", label: "Largeur", min: 1, max: 10, def: 5, fmt: num },
        { id: "highfreq", label: "Fréq. aigus", choices: ["3 k", "4 k", "5 k", "8 k", "10 k", "12 k", "16 k"], def: 4 },
        { id: "highatten", label: "Atténuation aigus", min: 0, max: 10, def: 0, fmt: num },
        { id: "attenfreq", label: "Fréq. atténuation", choices: ["5 k", "10 k", "20 k"], def: 1 },
      ],
      build(ctx) {
        const bg = biquad(ctx, "lowshelf", 60), ag = biquad(ctx, "lowshelf", 90), ba = biquad(ctx, "peaking", 10000, 0.7), aa = biquad(ctx, "highshelf", 10000), sh = shaper(ctx);
        sh.curve = curve("tube", 6); chainNodes(bg, ag, ba, aa, sh);
        const FG = [20, 30, 60, 100], FA = [3000, 4000, 5000, 8000, 10000, 12000, 16000], AF = [5000, 10000, 20000];
        return { input: bg, output: sh, set(p, v) {
          if (p === "lowboost") set(ctx, bg.gain, v * 1.35); else if (p === "lowatten") set(ctx, ag.gain, -v * 1.75);
          else if (p === "lowfreq") { set(ctx, bg.frequency, FG[v]); set(ctx, ag.frequency, FG[v] * 1.6); }
          else if (p === "highboost") set(ctx, ba.gain, v * 1.8); else if (p === "bandwidth") set(ctx, ba.Q, 2.5 - v * 0.22);
          else if (p === "highfreq") set(ctx, ba.frequency, FA[v]); else if (p === "highatten") set(ctx, aa.gain, -v * 1.6); else set(ctx, aa.frequency, AF[v]);
        } };
      } },
    { id: "onecomp", name: "COMP", kind: "Compresseur", from: "Builder",
      params: [
        { id: "style", label: "Style", choices: ["FET", "OPTICAL", "VCA", "TUBE", "MODERN"], def: 0 },
        { id: "seuil", label: "Seuil", min: -60, max: 0, def: -18, fmt: db },
        { id: "ratio", label: "Ratio", min: 1, max: 20, def: 4, fmt: (v) => num(v) + ":1" },
        { id: "attaque", label: "Attaque", min: 0.1, max: 100, def: 5, log: true, fmt: ms },
        { id: "relache", label: "Relâche", min: 10, max: 1000, def: 120, log: true, fmt: ms },
        { id: "gain", label: "Gain", min: 0, max: 24, def: 0, fmt: db },
        { id: "mix", label: "Mix", min: 0, max: 100, def: 100, fmt: pct },
      ],
      build(ctx) {
        const m = mixer(ctx), c = ctx.createDynamicsCompressor(), sh = shaper(ctx), g = ctx.createGain();
        m.input.connect(c); chainNodes(c, sh, g, m.wet);
        const KNEE = [3, 20, 6, 12, 10], COLOR = [12, 0, 2, 25, 0];
        return { input: m.input, output: m.output, set(p, v) {
          if (p === "style") { set(ctx, c.knee, KNEE[v]); sh.curve = curve("tube", COLOR[v]); }
          else if (p === "seuil") set(ctx, c.threshold, v); else if (p === "ratio") set(ctx, c.ratio, v);
          else if (p === "attaque") set(ctx, c.attack, v / 1000); else if (p === "relache") set(ctx, c.release, v / 1000);
          else if (p === "gain") set(ctx, g.gain, dB(v)); else m.mix(v);
        } };
      } },
    { id: "glue", name: "GLUE", kind: "Compresseur de bus", from: "ONIRIQUE GLUE", real: true,
      params: [
        { id: "threshold", label: "Seuil", min: -15, max: 15, def: 0, fmt: num },
        { id: "ratio", label: "Ratio", choices: ["2:1", "4:1", "10:1"], def: 1 },
        { id: "attack", label: "Attaque", choices: ["0,1 ms", "0,3 ms", "1 ms", "3 ms", "10 ms", "30 ms"], def: 5 },
        { id: "release", label: "Relâche", choices: ["0,1 s", "0,3 s", "0,6 s", "1,2 s", "AUTO"], def: 4 },
        { id: "makeup", label: "Gain", min: 0, max: 15, def: 0, fmt: db },
        { id: "mix", label: "Mix", min: 0, max: 100, def: 100, fmt: pct },
      ],
      build(ctx) {
        const m = mixer(ctx), c = ctx.createDynamicsCompressor(), g = ctx.createGain();
        c.knee.value = 4; m.input.connect(c); chainNodes(c, g, m.wet);
        return { input: m.input, output: m.output, set(p, v) {
          if (p === "threshold") set(ctx, c.threshold, -14 + v); else if (p === "ratio") set(ctx, c.ratio, [2, 4, 10][v]);
          else if (p === "attack") set(ctx, c.attack, [0.1, 0.3, 1, 3, 10, 30][v] / 1000); else if (p === "release") set(ctx, c.release, [0.1, 0.3, 0.6, 1.2, 0.4][v]);
          else if (p === "makeup") set(ctx, g.gain, dB(v)); else m.mix(v);
        } };
      } },
    { id: "deesser", name: "DE-ESSER", kind: "De-esser", from: "Builder",
      params: [
        { id: "freq", label: "Fréquence", min: 3000, max: 11000, def: 6500, log: true, fmt: hz },
        { id: "seuil", label: "Seuil", min: -60, max: 0, def: -30, fmt: db },
      ],
      build(ctx) { return band(ctx, 6500, 0.002, 0.08); } },
    { id: "halo", name: "HALO", kind: "Limiteur des aigus", from: "ONIRIQUE HALO", real: true,
      params: [
        { id: "threshold", label: "Seuil", min: -40, max: 0, def: -18, fmt: db },
        { id: "freq", label: "Fréquence", min: 2000, max: 12000, def: 4000, log: true, fmt: hz },
        { id: "paralimit", label: "Paralimit", min: 0, max: 24, def: 0, fmt: db },
        { id: "mix", label: "Mix", min: 0, max: 100, def: 100, fmt: pct },
        { id: "output", label: "Sortie", min: -24, max: 12, def: 0, fmt: db },
      ],
      build(ctx) {
        const b = band(ctx, 4000, 0.0005, 0.03), m = mixer(ctx), out = ctx.createGain();
        m.input.connect(b.input); b.output.connect(m.wet); m.output.connect(out);
        return { input: m.input, output: out, set(p, v) {
          if (p === "threshold") b.set("seuil", v); else if (p === "freq") b.set("freq", v); else if (p === "mix") m.mix(v); else if (p === "output") set(ctx, out.gain, dB(v));
        } };
      } },
    { id: "reverb", name: "REVERB", kind: "Reverb", from: "ONIRIQUE VERB", real: true,
      params: [
        { id: "mode", label: "Espace", choices: SPACES.map((s) => s.name), def: 1 },
        { id: "decay", label: "Durée", min: 0.2, max: 20, def: 2.5, log: true, fmt: sec },
        { id: "predelay", label: "Pré-délai", min: 0, max: 250, def: 20, fmt: ms },
        { id: "size", label: "Taille", min: 0, max: 100, def: 60, fmt: pct },
        { id: "diffusion", label: "Diffusion", min: 0, max: 100, def: 80, fmt: pct },
        { id: "moddepth", label: "Modulation", min: 0, max: 100, def: 30, fmt: pct },
        { id: "width", label: "Largeur", min: 0, max: 150, def: 100, fmt: pct },
        { id: "lowcut", label: "Coupe-bas", min: 20, max: 1000, def: 150, log: true, fmt: hz },
        { id: "highcut", label: "Coupe-haut", min: 1000, max: 20000, def: 9000, log: true, fmt: hz },
        { id: "mix", label: "Mix", min: 0, max: 100, def: 30, fmt: pct },
        { id: "output", label: "Sortie", min: -24, max: 12, def: 0, fmt: db },
      ],
      build(ctx) {
        const m = mixer(ctx), pre = ctx.createDelay(0.5), conv = ctx.createConvolver(), lp = biquad(ctx, "lowpass", 9000), hp = biquad(ctx, "highpass", 150), out = ctx.createGain();
        m.input.connect(pre); chainNodes(pre, hp, conv, lp, m.wet); m.output.connect(out);
        const st = { mode: 1, decay: 2.5 }; let timer = 0;
        const ir = () => { clearTimeout(timer); timer = setTimeout(() => { conv.buffer = impulse(ctx, st.mode, Math.min(12, st.decay)); }, 60); };
        return { input: m.input, output: out, set(p, v) {
          if (p === "mode" || p === "decay") { st[p] = v; ir(); }
          else if (p === "predelay") set(ctx, pre.delayTime, v / 1000); else if (p === "lowcut") set(ctx, hp.frequency, v); else if (p === "highcut") set(ctx, lp.frequency, v);
          else if (p === "mix") m.mix(v); else if (p === "output") set(ctx, out.gain, dB(v));
        } };
      } },
    { id: "echobox", name: "ECHOBOX", kind: "Delay", from: "ONIRIQUE ECHOBOX", real: true,
      params: [
        { id: "time", label: "Temps", min: 20, max: 2000, def: 375, log: true, fmt: ms },
        { id: "feedback", label: "Retour", min: 0, max: 110, def: 42, fmt: pct },
        { id: "character", label: "Numérique → bande", min: 0, max: 100, def: 72, fmt: pct },
        { id: "heads", label: "Têtes", choices: ["1", "2", "1+2", "3", "1+3", "2+3", "1+2+3"], def: 0 },
        { id: "tone", label: "Ton", min: -100, max: 100, def: 0, fmt: num },
        { id: "pitch", label: "Hauteur", min: -12, max: 12, def: 0, step: 1, fmt: (v) => (v > 0 ? "+" : "") + Math.round(v) + " dt" },
        { id: "wobble", label: "Instabilité", min: 0, max: 100, def: 25, fmt: pct },
        { id: "pingpong", label: "Ping-pong", min: 0, max: 100, def: 0, fmt: pct },
        { id: "space", label: "Espace", min: 0, max: 100, def: 0, fmt: pct },
        { id: "mix", label: "Mix", min: 0, max: 100, def: 35, fmt: pct },
        { id: "output", label: "Sortie", min: -24, max: 12, def: 0, fmt: db },
      ],
      build(ctx) {
        const m = mixer(ctx), dl = ctx.createDelay(3), dr = ctx.createDelay(3), lp = biquad(ctx, "lowpass", 12000), sh = shaper(ctx), fb = ctx.createGain(), fb2 = ctx.createGain(), out = ctx.createGain();
        const merger = ctx.createChannelMerger(2), gLL = ctx.createGain(), gLR = ctx.createGain(), gRL = ctx.createGain(), gRR = ctx.createGain();
        const wow = ctx.createOscillator(), wowDepth = ctx.createGain();
        m.input.connect(dl); chainNodes(dl, lp, sh, fb, dr); chainNodes(dr, fb2, dl);
        dl.connect(gLL).connect(merger, 0, 0); dl.connect(gLR).connect(merger, 0, 1); dr.connect(gRL).connect(merger, 0, 0); dr.connect(gRR).connect(merger, 0, 1);
        merger.connect(m.wet); m.output.connect(out);
        wow.frequency.value = 0.6; wow.connect(wowDepth); wowDepth.connect(dl.delayTime); wowDepth.connect(dr.delayTime); wow.start();
        const st = { character: 72, tone: 0, wobble: 25 };
        const colour = () => { set(ctx, lp.frequency, clampF(18000 - st.character * 140 + st.tone * 40, 1500, 20000)); sh.curve = curve("tape", st.character * 0.35); set(ctx, wowDepth.gain, st.wobble * 0.00003); };
        return { input: m.input, output: out, set(p, v) {
          if (p === "time") { set(ctx, dl.delayTime, v / 1000); set(ctx, dr.delayTime, v / 1000); }
          else if (p === "feedback") { set(ctx, fb.gain, Math.min(1.05, v / 100)); set(ctx, fb2.gain, Math.min(1.05, v / 100)); }
          else if (p in st) { st[p] = v; colour(); }
          else if (p === "pingpong") { const x = v / 100; set(ctx, gLL.gain, 1); set(ctx, gRR.gain, 1); set(ctx, gLR.gain, 1 - x); set(ctx, gRL.gain, 1 - x); }
          else if (p === "mix") m.mix(v); else if (p === "output") set(ctx, out.gain, dB(v));
        } };
      } },
    { id: "modbox", name: "MODBOX", kind: "Modulation", from: "ONIRIQUE MODBOX", real: true,
      params: [
        { id: "circuit", label: "Numérique → analogique", min: 0, max: 100, def: 0, fmt: pct },
        { id: "drive", label: "Drive", min: 0, max: 100, def: 30, fmt: pct },
        { id: "voices", label: "Voix", min: 1, max: 8, def: 1, step: 1, fmt: (v) => String(Math.round(v)) },
        { id: "rate", label: "Vitesse", min: 0.02, max: 10, def: 0.35, log: true, fmt: (v) => num(v) + " Hz" },
        { id: "depth", label: "Profondeur", min: 0, max: 100, def: 50, fmt: pct },
        { id: "delay", label: "Retard", min: 0.5, max: 30, def: 4, log: true, fmt: ms },
        { id: "feedback", label: "Retour", min: -100, max: 100, def: 35, fmt: pct },
        { id: "crush", label: "Broyage", min: 0, max: 100, def: 0, fmt: pct },
        { id: "mix", label: "Mix", min: 0, max: 100, def: 50, fmt: pct },
        { id: "output", label: "Sortie", min: -24, max: 12, def: 0, fmt: db },
      ],
      build(ctx) {
        const m = mixer(ctx), merger = ctx.createChannelMerger(2), out = ctx.createGain(), voices = [0, 1].map((i) => {
          const d = ctx.createDelay(0.1), lfo = ctx.createOscillator(), depth = ctx.createGain(), fb = ctx.createGain();
          lfo.connect(depth).connect(d.delayTime); m.input.connect(d); d.connect(fb).connect(d); d.connect(merger, 0, i);
          lfo.start(ctx.currentTime + i * 0.37);
          return { d, lfo, depth, fb };
        });
        merger.connect(m.wet); m.output.connect(out);
        const st = { delay: 4, depth: 50 };
        const apply = () => voices.forEach((v) => { set(ctx, v.d.delayTime, st.delay / 1000); set(ctx, v.depth.gain, Math.min(st.delay * 0.9, 6) / 1000 * st.depth / 100); });
        return { input: m.input, output: out, set(p, v) {
          if (p === "delay" || p === "depth") { st[p] = v; apply(); }
          else if (p === "rate") voices.forEach((x, i) => set(ctx, x.lfo.frequency, v * (i ? 1.07 : 1)));
          else if (p === "feedback") voices.forEach((x) => set(ctx, x.fb.gain, v / 110));
          else if (p === "mix") m.mix(v); else if (p === "output") set(ctx, out.gain, dB(v));
        } };
      } },
    { id: "gry", name: "GRY", kind: "Largeur stéréo", from: "Builder",
      params: [
        { id: "largeur", label: "Largeur", min: 0, max: 200, def: 130, fmt: pct },
        { id: "sortie", label: "Sortie", min: -24, max: 12, def: 0, fmt: db },
      ],
      build(ctx) {
        const input = ctx.createGain(), split = ctx.createChannelSplitter(2), merger = ctx.createChannelMerger(2), out = ctx.createGain();
        const mid = ctx.createGain(), side = ctx.createGain(), w = ctx.createGain(), inv = ctx.createGain();
        const lM = ctx.createGain(), rM = ctx.createGain(), lS = ctx.createGain(), rS = ctx.createGain();
        lM.gain.value = rM.gain.value = lS.gain.value = 0.5; rS.gain.value = -0.5; inv.gain.value = -1;
        input.connect(split); split.connect(lM, 0); split.connect(rM, 1); split.connect(lS, 0); split.connect(rS, 1);
        lM.connect(mid); rM.connect(mid); lS.connect(side); rS.connect(side); side.connect(w);
        mid.connect(merger, 0, 0); mid.connect(merger, 0, 1); w.connect(merger, 0, 0); w.connect(inv).connect(merger, 0, 1);
        merger.connect(out);
        return { input, output: out, set(p, v) { if (p === "largeur") set(ctx, w.gain, v / 100); else set(ctx, out.gain, dB(v)); } };
      } },
    { id: "filtre", name: "FILTRE", kind: "Filtre résonant", from: "Builder",
      params: [
        { id: "type", label: "Type", choices: ["PASSE-BAS", "PASSE-HAUT", "PASSE-BANDE"], def: 0 },
        { id: "freq", label: "Fréquence", min: 20, max: 20000, def: 20000, log: true, fmt: hz },
        { id: "reso", label: "Résonance", min: 0.5, max: 20, def: 0.7, fmt: num },
      ],
      build(ctx) {
        const f = biquad(ctx, "lowpass", 20000);
        return { input: f, output: f, set(p, v) {
          if (p === "type") f.type = ["lowpass", "highpass", "bandpass"][v]; else if (p === "freq") set(ctx, f.frequency, v); else set(ctx, f.Q, v);
        } };
      } },
    { id: "limiteur", name: "LIMITEUR", kind: "Limiteur", from: "Builder",
      params: [
        { id: "gain", label: "Gain", min: 0, max: 24, def: 0, fmt: db },
        { id: "plafond", label: "Plafond", min: -12, max: 0, def: -1, fmt: db },
      ],
      build(ctx) {
        const g = ctx.createGain(), c = ctx.createDynamicsCompressor();
        c.ratio.value = 20; c.knee.value = 0; c.attack.value = 0.001; c.release.value = 0.05; g.connect(c);
        return { input: g, output: c, set(p, v) { if (p === "gain") set(ctx, g.gain, dB(v)); else set(ctx, c.threshold, v); } };
      } },
  ];

  // DE-ESSER et HALO : seule la bande au-dessus de la fréquence est compressée, le reste passe intact.
  function band(ctx, f, attack, release) {
    const input = ctx.createGain(), output = ctx.createGain(), lo = lr4(ctx, "lowpass", f), hi = lr4(ctx, "highpass", f), c = ctx.createDynamicsCompressor();
    c.ratio.value = 20; c.knee.value = 3; c.attack.value = attack; c.release.value = release;
    input.connect(lo.in); input.connect(hi.in); lo.out.connect(output); hi.out.connect(c).connect(output);
    return { input, output, set(p, v) { if (p === "freq") { lo.freq(v); hi.freq(v); } else set(ctx, c.threshold, v); } };
  }

  const byId = Object.fromEntries(ENGINES.map((e) => [e.id, e]));
  window.BuilderEngines = {
    list: ENGINES,
    get: (id) => byId[id],
    // Valeur d'un réglage à partir d'une position 0..1 entre lo et hi (échelle logarithmique pour les fréquences et les temps).
    valueAt(param, lo, hi, t) {
      if (param.choices) return Math.round(lo + (hi - lo) * t);
      const v = param.log && lo > 0 && hi > 0 ? lo * Math.pow(hi / lo, t) : lo + (hi - lo) * t;
      return param.step ? Math.round(v / param.step) * param.step : v;
    },
    format: (param, v) => (param.choices ? param.choices[Math.round(v)] ?? "" : param.fmt ? param.fmt(v) : num(v)),
    // Chaque moteur dans un écrin à marche / arrêt sans clic.
    create(ctx, id) {
      const e = byId[id];
      const core = e.build(ctx), input = ctx.createGain(), output = ctx.createGain(), dry = ctx.createGain(), wet = ctx.createGain();
      input.connect(core.input); core.output.connect(wet).connect(output); input.connect(dry).connect(output); dry.gain.value = 0;
      return { input, output, set: core.set, power: (on) => { set(ctx, wet.gain, on ? 1 : 0); set(ctx, dry.gain, on ? 0 : 1); } };
    },
  };
})();
