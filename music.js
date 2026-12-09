// Generated backing music for the dance demo. Everything is synthesised with the Web Audio API
// (oscillators, a seeded noise buffer, filters, envelopes, a generated reverb impulse and a feedback
// delay), so there are no audio files to license. All melodies, bass lines and progressions are original.
//
// Timing model: the pattern is a pure function of the 16th-note step index k, counted from beat 0 (dance
// time `offset`). The scheduler maps dance time to audio time with one anchor (set on play and on every
// realign), looks ahead a fraction of a second, and wraps at the dance loop length like the dance does.
// Every note of one alignment goes through a "generation" of gain nodes, so a seek, loop jump or pause can
// fade and stop everything that was already scheduled without touching the next generation.

// ---------------------------------------------------------------------------------------------
// tracks
// ---------------------------------------------------------------------------------------------
// Pattern strings have 16 characters, one per 16th note.
//   drums  k kick, s snare/clap, h closed hat, o open hat, p tom: 'X' accent, 'x' hit, 'g' ghost, '.' rest
//   bass   r root, o root an octave up, O octave "pop" (accented), f fifth, F fifth an octave up,
//          t third, n chromatic approach to the next bar's root, '-' holds the previous note
//   comp   chord rhythm: 'x' plays the bar's chord, '-' holds
//   lead / arp  digits index the bar's chord tones counted upwards from the part's low note,
//          'u'/'d' step up/down the key's scale from the previous note, '-' holds
// Chords are 'semitones above the key:quality', one per bar; A is bars 0-7, B bars 8-15, and bar 7 of
// each half is a fill bar (the F drum lines replace the section's).
const DEFS = [
  {
    id: 'pop',
    title: 'Bubblegum pop',
    key: 62, scale: 'major', half: 165, swing: 0, gain: 0.375, vary: 0.25, ghost: 0.1, rev: 0.25, dly: 0.2,
    chords: {
      A: ['0:M', '4:m', '5:M', '7:M', '0:M', '9:m7', '2:m7', '7:7'],
      B: ['5:M7', '7:M', '4:m7', '9:m', '5:M', '7:M', '9:m', '7:sus'],
    },
    drums: {
      A: { k: 'X...x...X...x...', s: '....x.......x...', h: 'x.x.x.x.x.x.x.x.' },
      B: { k: 'X...x...X...x...', s: '....x.......x...', h: 'x.g.x.g.x.g.x.g.', o: '..x...x...x...x.' },
      F: { k: 'X...x...x...x.x.', s: '....x...x.x.xxXX', h: 'x.x.x.x.x.x.....', o: '' },
    },
    bass: { A: 'r-o.r-o.r-o.r-on', B: 'r.o.r.o.f.o.r.on' },
    comp: { A: 'x..x..x...x..x..', B: 'x-.x-.x-.x-.x-..' },
    lead: {
      A: ['3.3.4.3.2-..1-..', '2.2.3.2.1-..0-..', '1.1.2.uu4-..3.2.', '3---2---1-------'],
      B: ['..4.4.5.4-3-2-..', '..3.3.4.3-2-1-..', '..2.2.3.4-5-4-3-', '2-----..1---0---'],
    },
    arp: { B: '0123012301230123' },
    bassLo: 33, padLo: 57, leadLo: 72, arpLo: 64, leadShift: true,
    kit: { kick: { f0: 170, f1: 50, pd: 0.09, d: 0.32, v: 1 }, snare: 'clap', hat: { f: 7500, d: 0.04, od: 0.18, v: 0.3 } },
    patches: {
      bass: { w: [['sawtooth', 0, 1]], lp: 500, fe: 1400, fd: 0.06, q: 2, a: 0.004, d: 0.12, s: 0.6, r: 0.04, v: 0.55, gate: 0.85 },
      comp: { w: [['triangle', 0, 1], ['square', 1200, 0.18]], lp: 2600, fe: 2000, fd: 0.08, a: 0.003, d: 0.25, s: 0.25, r: 0.08, v: 0.42, gate: 0.9, rev: true },
      lead: { w: [['triangle', 0, 1], ['sine', 1200, 0.5]], a: 0.008, d: 0.3, s: 0.5, r: 0.12, v: 0.42, gate: 0.9, dly: true, rev: true },
      arp: { w: [['square', 0, 1]], lp: 2200, a: 0.002, d: 0.1, s: 0.05, r: 0.04, v: 0.12, gate: 0.8, pan: 'R', dly: true },
    },
  },
  {
    id: 'future',
    title: 'Future bass',
    key: 65, scale: 'minor', half: 125, swing: 0, gain: 0.25, vary: 0.2, ghost: 0.08, rev: 0.35, dly: 0.18, duck: 0.2,
    chords: {
      A: ['8:M7', '10:M', '7:m7', '0:m9', '8:M7', '10:M', '7:m7', '0:m7'],
      B: ['3:M', '10:M', '0:m9', '8:M7', '3:M', '10:M', '5:m7', '7:7'],
    },
    drums: {
      A: { k: 'X......x..x.....', s: '....x.......x...', h: 'x.x.x.x.x.x.x.x.' },
      B: { k: 'X......x.xx...x.', s: '....X.......X...', h: 'x.xxx.x.x.xxx.x.', o: '......x.......x.' },
      F: { k: 'X.......x.......', s: '....x...x.x.xxXX', h: 'xxxxxxxxxxxxxxxx', o: '' },
    },
    bass: { A: 'r-------r-----n-', B: 'r-----r-r-----o-' },
    comp: { A: 'x---------------', B: 'x-.x-.x-x-.x-.x.' },
    lead: {
      B: ['0-2-1-3-..2.1...', '2-3-4-3-..2.1-0-', '1-2-3-4-5-4-3-2-', '3-----2-1-------'],
    },
    arp: { A: '0.1.2.3.4.3.2.1.' },
    bassLo: 29, padLo: 56, leadLo: 72, arpLo: 72,
    kit: { kick: { f0: 200, f1: 44, pd: 0.11, d: 0.45, v: 1.05 }, snare: 'both', hat: { f: 8000, d: 0.03, od: 0.15, v: 0.26 } },
    patches: {
      bass: { w: [['sine', 0, 1], ['sawtooth', 0, 0.15]], lp: 300, a: 0.01, d: 0.2, s: 0.8, r: 0.06, v: 0.75, gate: 0.95, duck: true },
      compA: { w: [['sawtooth', -14, 1], ['sawtooth', -4, 1], ['sawtooth', 6, 1], ['sawtooth', 15, 1]], lp: 900, q: 1, a: 0.04, d: 0.6, s: 0.7, r: 0.2, v: 0.16, gate: 1, duck: true, rev: true },
      comp: { w: [['sawtooth', -14, 1], ['sawtooth', -4, 1], ['sawtooth', 6, 1], ['sawtooth', 15, 1]], lp: 2400, fe: 2500, fd: 0.1, q: 1, a: 0.008, d: 0.2, s: 0.6, r: 0.06, v: 0.16, gate: 0.85, duck: true, rev: true },
      lead: { w: [['square', 0, 0.6], ['sawtooth', 7, 0.5]], lp: 2000, fe: 3000, fd: 0.08, a: 0.004, d: 0.18, s: 0.35, r: 0.1, v: 0.3, gate: 0.9, dly: true, rev: true },
      arp: { w: [['sine', 0, 1], ['triangle', 1200, 0.3]], a: 0.003, d: 0.25, s: 0.05, r: 0.08, v: 0.22, gate: 1, pan: 'L', dly: true, rev: true },
    },
  },
  {
    id: 'citypop',
    title: 'City-pop funk',
    key: 64, scale: 'major', half: 150, swing: 0.08, gain: 0.42, vary: 0.2, ghost: 0, rev: 0.2, dly: 0.12,
    chords: {
      A: ['5:M7', '7:7', '4:m7', '9:m7', '2:m7', '7:7', '0:M7', '0:7'],
      B: ['2:m7', '4:m7', '5:M7', '7:sus', '2:m7', '4:m7', '5:M7', '7:7'],
    },
    drums: {
      A: { k: 'X.....x...x..x..', s: '....x..g.g..x..g', h: 'xgxgxgxgxgxgxgxg' },
      B: { k: 'X.....x.x...x...', s: '....x..g.g..x..g', h: 'xgxgxgxgxgxgxgxg', o: '..........x.....' },
      F: { s: '....x..g.g..xgXX', h: 'xgxgxgxgxgxg....', p: '............xxxx', o: '' },
    },
    bass: { A: 'r..O.rr.f..O.r.n', B: 'r.rO..r.f.rO.r.n' },
    comp: { A: '.x..x-.x..x-.x..', B: 'x--.x--.x-..x---' },
    lead: {
      A: ['....3-2-1-2-0---', '....2-3-4---3---', '....3-4-5-4-3-2-', '1-----------....'],
      B: ['0.1.2.3-..2.1.0-', '..1.2.3-4-3.d...', '3.4.5-4-3.2.1-..', '2---1---0-------'],
    },
    bassLo: 28, padLo: 55, leadLo: 71, arpLo: 64,
    kit: { kick: { f0: 140, f1: 52, pd: 0.07, d: 0.25, v: 0.95 }, snare: 'snare', hat: { f: 9000, d: 0.035, od: 0.2, v: 0.22 }, tom: true },
    patches: {
      bass: { w: [['square', 0, 0.7], ['sawtooth', 0, 0.5]], lp: 700, fe: 2200, fd: 0.04, q: 3, a: 0.003, d: 0.1, s: 0.45, r: 0.03, v: 0.5, gate: 0.7, pop: 1.5 },
      comp: { w: [['sine', 0, 1], ['sine', 1200, 0.3], ['triangle', 2400, 0.08]], a: 0.004, d: 0.5, s: 0.3, r: 0.12, v: 0.5, gate: 0.95, rev: true, pan: 'L' },
      lead: { w: [['sawtooth', 0, 0.6], ['square', -7, 0.3]], lp: 1800, fe: 1600, fd: 0.12, a: 0.02, d: 0.25, s: 0.6, r: 0.1, v: 0.24, gate: 0.92, dly: true, rev: true, pan: 'R' },
    },
  },
  {
    id: 'chip',
    title: 'Chiptune',
    key: 69, scale: 'minor', half: 172, swing: 0, gain: 0.36, vary: 0.3, ghost: 0, rev: 0.08, dly: 0.1,
    chords: {
      A: ['0:m', '8:M', '10:M', '7:m', '0:m', '8:M', '10:M', '7:M'],
      B: ['5:m', '10:M', '3:M', '8:M', '5:m', '7:M', '0:m', '7:7'],
    },
    drums: {
      A: { k: 'X.......x.x.....', s: '....x.......x...', h: '..x...x...x...x.' },
      B: { k: 'X...x...X...x...', s: '....x.......x...', h: 'x.x.x.x.x.x.x.x.' },
      F: { k: 'X.......x.......', s: '....x...x.xxxxXX', h: 'x.x.x.x.........' },
    },
    bass: { A: 'r.r.o.r.r.r.o.r.', B: 'r.o.f.o.r.o.f.on' },
    comp: {},
    lead: {
      A: ['2.2.3.4-3.2.1-..', '2-u-3-2-1---0---', '1.1.2.3-4.3.2-u-', '3-------2-------'],
      B: ['4.3.4.5-4.3.2-..', '3.2.3.4-3.2.1-..', '2.3.4.5.6-5-4-3-', '4-3-2-1-2-------'],
    },
    arp: { A: '0120012001200120', B: '0123210123210123' },
    bassLo: 33, padLo: 57, leadLo: 69, arpLo: 57,
    kit: { kick: { f0: 320, f1: 60, pd: 0.05, d: 0.12, v: 0.9, w: 'triangle' }, snare: 'chip', hat: { f: 6000, d: 0.025, od: 0.12, v: 0.2, nr: 0.6 } },
    patches: {
      bass: { w: [['triangle', 0, 1]], a: 0.003, d: 0.05, s: 0.9, r: 0.02, v: 0.75, gate: 0.85 },
      lead: { w: [['pulse25', 0, 1]], a: 0.003, d: 0.08, s: 0.7, r: 0.04, v: 0.17, gate: 0.85, dly: true, pan: 'R' },
      arp: { w: [['pulse12', 0, 1]], a: 0.002, d: 0.04, s: 0.6, r: 0.02, v: 0.1, gate: 0.9, pan: 'L' },
    },
  },
  {
    id: 'lofi',
    title: 'Lo-fi groove',
    key: 63, scale: 'major', half: 120, swing: 0.22, gain: 0.2, vary: 0.2, ghost: 0.15, rev: 0.3, dly: 0.15,
    chords: {
      A: ['2:m9', '7:7', '0:M7', '9:m7', '2:m9', '7:7', '4:m7', '9:7'],
      B: ['5:M7', '4:m7', '2:m7', '7:sus', '5:M7', '4:m7', '2:m9', '7:7'],
    },
    drums: {
      A: { k: 'X......x..x.....', s: '....x.......x...', h: 'x.x.x.x.x.x.x.x.' },
      B: { k: 'X......x..x..x..', s: '....x.......x...', h: 'x.xgx.x.x.xgx.x.' },
      F: { s: '....x.......x.gg', h: 'x.x.x.x.x.x.x...' },
    },
    bass: { A: 'r-----..r-.f-.n-', B: 'r-----.or-..f-..' },
    comp: { A: 'x-------..x-----', B: 'x-----x---..x---' },
    lead: {
      A: ['........2-1-0---', '....1-2-3---2---', '........3-2-1---', '0---------------'],
      B: ['2-3-4---3-2-1---', '....1-2-3-..2-1-', '2-2-3-4-5---4---', '3-----------....'],
    },
    bassLo: 31, padLo: 55, leadLo: 70, arpLo: 64,
    kit: { kick: { f0: 120, f1: 48, pd: 0.08, d: 0.3, v: 0.95 }, snare: 'snare', hat: { f: 6500, d: 0.03, od: 0.15, v: 0.14 } },
    patches: {
      bass: { w: [['sine', 0, 1], ['triangle', 0, 0.3]], lp: 600, a: 0.012, d: 0.3, s: 0.7, r: 0.08, v: 0.75, gate: 0.9 },
      comp: { w: [['sine', 0, 1], ['sine', 1200, 0.25], ['triangle', 0, 0.2]], lp: 1600, a: 0.012, d: 0.9, s: 0.35, r: 0.25, v: 0.5, gate: 1, rev: true, dly: true },
      lead: { w: [['triangle', 0, 1], ['sine', -1200, 0.4]], lp: 1500, a: 0.03, d: 0.4, s: 0.6, r: 0.2, v: 0.28, gate: 0.95, rev: true, dly: true, pan: 'R' },
    },
  },
];

/** Menu entries, in display order. */
export const TRACKS = DEFS.map(({ id, title }) => ({ id, title }));

// ---------------------------------------------------------------------------------------------
// pattern compilation (tempo independent, done once at load)
// ---------------------------------------------------------------------------------------------
const QUALITIES = {
  M: [0, 4, 7], m: [0, 3, 7], M7: [0, 4, 7, 11], m7: [0, 3, 7, 10], 7: [0, 4, 7, 10],
  sus: [0, 5, 7], m9: [0, 3, 7, 10, 14],
};
const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };
const mod = (a, n) => ((a % n) + n) % n;
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const place = (pc, lo) => lo + mod(pc - lo, 12); // the pitch of class pc in [lo, lo + 12)

// Small integer hash -> [0, 1): the seeded randomness of a bar.
function hash(a, b) {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12; h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

function velocities(str = '') {
  const v = new Float32Array(16);
  for (let i = 0; i < 16; i++) { const c = str[i]; v[i] = c === 'X' ? 1 : c === 'x' ? 0.8 : c === 'g' ? 0.35 : 0; }
  return v;
}
// Note length in steps for every step that starts a note ('-' extends it), 0 elsewhere.
function lengths(str = '') {
  const len = new Uint8Array(16);
  for (let i = 0; i < 16; i++) {
    const c = str[i];
    if (!c || c === '.' || c === '-') continue;
    let n = 1;
    while (i + n < 16 && str[i + n] === '-') n++;
    len[i] = n;
  }
  return len;
}
function tonesFrom(lo, pcs) {
  const out = [];
  for (let m = lo; out.length < 12; m++) if (pcs.includes(mod(m, 12))) out.push(m);
  return out;
}
function scaleStep(m, dir, scalePcs) {
  do m += dir; while (!scalePcs.includes(mod(m, 12)));
  return m;
}
// Melodic line -> MIDI per step (0 = no note start).
function melody(str, tones, scalePcs, shift) {
  const out = new Float32Array(16);
  let prev = tones[0];
  for (let i = 0; i < 16; i++) {
    const c = str[i];
    if (!c || c === '.' || c === '-') continue;
    if (c === 'u' || c === 'd') prev = scaleStep(prev, c === 'u' ? 1 : -1, scalePcs);
    else prev = tones[Math.min(tones.length - 1, +c + shift)];
    out[i] = prev;
  }
  return out;
}

function compile(def) {
  const keyPc = mod(def.key, 12);
  const scalePcs = SCALES[def.scale].map((s) => mod(keyPc + s, 12));
  const chordAt = (b16) => {
    const [r, q] = def.chords[b16 < 8 ? 'A' : 'B'][b16 & 7].split(':');
    const root = mod(keyPc + Number(r), 12);
    return { root, iv: QUALITIES[q], pcs: QUALITIES[q].map((i) => mod(root + i, 12)) };
  };
  const bars = [];
  for (let b16 = 0; b16 < 16; b16++) {
    const sec = b16 < 8 ? 'A' : 'B';
    const bi = b16 & 7;
    const chord = chordAt(b16);
    const next = chordAt((b16 + 1) % 16);
    const d = { ...def.drums[sec], ...(bi === 7 ? def.drums.F : null) };

    const root = place(chord.root, def.bassLo);
    let approach = place(next.root, def.bassLo) - 1;
    if (approach < def.bassLo - 1) approach += 2;
    const bassStr = def.bass[sec] || '';
    const bassMidi = new Float32Array(16);
    const bassAcc = new Uint8Array(16);
    for (let i = 0; i < 16; i++) {
      const c = bassStr[i];
      const m = { r: root, o: root + 12, O: root + 12, f: root + 7, F: root + 19, t: root + chord.iv[1], n: approach }[c];
      if (m) bassMidi[i] = m;
      if (c === 'O') bassAcc[i] = 1;
    }

    const leadStrs = def.lead[sec];
    const leadStr = leadStrs ? leadStrs[bi % leadStrs.length] : '';
    const shift = def.leadShift && bi >= 4 && bi < 7 ? 1 : 0; // second phrase sits one chord tone higher
    const arpStr = def.arp?.[sec] || '';

    bars.push({
      k: velocities(d.k), s: velocities(d.s), h: velocities(d.h), o: velocities(d.o), p: velocities(d.p),
      bassMidi, bassAcc, bassLen: lengths(bassStr),
      pad: chord.pcs.map((pc) => place(pc, def.padLo)).sort((a, b) => a - b),
      compLen: lengths(def.comp[sec]),
      leadMidi: melody(leadStr, tonesFrom(def.leadLo, chord.pcs), scalePcs, shift), leadLen: lengths(leadStr),
      arpMidi: melody(arpStr, tonesFrom(def.arpLo, chord.pcs), scalePcs, 0), arpLen: lengths(arpStr),
    });
  }
  return { ...def, bars };
}
const COMPILED = DEFS.map(compile);

// ---------------------------------------------------------------------------------------------
// player
// ---------------------------------------------------------------------------------------------
/**
 * @param {{ context?: BaseAudioContext, lookahead?: number, latency?: number }} [options]
 *   context: pass an OfflineAudioContext for tests; by default an AudioContext is created on the first play().
 *   lookahead: seconds scheduled ahead of the audio clock (default 0.2). Test hook: with an OfflineAudioContext,
 *     play(t0) with lookahead = render length schedules the whole render at once.
 *   latency: seconds notes are scheduled early to make up for output latency (default: the context's
 *     outputLatency/baseLatency for a real context, 0 for an offline one); the compressor's 6 ms is added.
 *   only: 'kick' plays nothing but the kick drum (test hook for measuring beat alignment).
 */
export function createMusic(options = {}) {
  const LOOKAHEAD = options.lookahead ?? 0.2;
  const TOLERANCE = 0.05; // dance vs audio clock difference that triggers a realign
  const LATE = 0.03; // a note this late is still played (at once); later ones are dropped
  const KICK_ONLY = options.only === 'kick';
  const COMPRESSOR_DELAY = 0.006;

  let ctx = options.context || null;
  const ownContext = !ctx;
  let offline = false;
  let mix, vol, comp, analyser, noise, ir, waves, scope;
  let fx = null;
  let gen = null;
  let volume = 1;
  let playing = false;
  let waiting = false; // play() was called but the context is not running yet
  let lvl = 0, lvlTime = 0;
  const stats = { created: 0, released: 0, realigns: 0 };

  let song = null;
  let stepDur = 0.125;
  let anchorAudio = 0, anchorDance = 0, loopBase = 0, nextK = 0, latency = 0;

  function init() {
    if (!ctx) ctx = new AudioContext({ latencyHint: 'interactive' });
    offline = typeof ctx.startRendering === 'function';
    mix = ctx.createGain();
    vol = ctx.createGain();
    vol.gain.value = volume;
    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 8; comp.ratio.value = 3;
    comp.attack.value = 0.005; comp.release.value = 0.15;
    analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    scope = new Float32Array(analyser.fftSize);
    mix.connect(vol).connect(comp).connect(analyser).connect(ctx.destination);

    // seeded noise and impulse response, so two renders of the same span are identical
    let seed = 12345;
    const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2147483648 - 1; };
    const sr = ctx.sampleRate;
    noise = ctx.createBuffer(1, sr * 2, sr);
    const nd = noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = rnd();
    ir = ctx.createBuffer(2, Math.floor(sr * 1.8), sr);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < d.length; i++) {
        lp += (rnd() - lp) * 0.35; // a darker tail than white noise
        d[i] = lp * Math.pow(1 - i / d.length, 2.5);
      }
    }
    waves = { pulse25: pulseWave(0.25), pulse12: pulseWave(0.125) };
    applySong();
  }

  function pulseWave(duty) {
    const n = 48;
    const real = new Float32Array(n);
    const imag = new Float32Array(n);
    for (let i = 1; i < n; i++) real[i] = (2 * Math.sin(Math.PI * i * duty)) / (Math.PI * i);
    return ctx.createPeriodicWave(real, imag);
  }

  // --- effects: rebuilt after a pause so no reverb or echo tail survives into the next play ---
  function buildFx() {
    const out = ctx.createGain();
    out.connect(mix);
    const revIn = ctx.createGain();
    const rev = ctx.createConvolver();
    rev.buffer = ir;
    revIn.connect(rev).connect(out);
    const dlyIn = ctx.createGain();
    const dly = ctx.createDelay(2);
    const fb = ctx.createGain();
    const tone = ctx.createBiquadFilter();
    fb.gain.value = 0.35;
    tone.type = 'lowpass'; tone.frequency.value = 2800;
    dlyIn.connect(dly).connect(tone).connect(fb).connect(dly);
    tone.connect(out);
    fx = { out, revIn, dlyIn, dly, nodes: [out, revIn, rev, dlyIn, dly, fb, tone] };
    applySong();
  }
  function dropFx() {
    if (!fx) return;
    const old = fx;
    fx = null;
    old.out.gain.setTargetAtTime(0, ctx.currentTime, 0.003);
    if (!offline) setTimeout(() => { for (const n of old.nodes) n.disconnect(); }, 150);
  }

  // --- generations: every voice of one alignment routes through these, so they can be dropped together ---
  function newGen() {
    const g = { dry: ctx.createGain(), rev: ctx.createGain(), dly: ctx.createGain(), duck: ctx.createGain(),
      panL: ctx.createStereoPanner(), panR: ctx.createStereoPanner(), voices: new Set() };
    g.dry.connect(mix);
    g.rev.connect(fx.revIn);
    g.dly.connect(fx.dlyIn);
    g.duck.connect(g.dry);
    g.panL.pan.value = -0.35; g.panL.connect(g.dry);
    g.panR.pan.value = 0.35; g.panR.connect(g.dry);
    return g;
  }
  function dropGen() {
    if (!gen) return;
    const g = gen;
    gen = null;
    const now = ctx.currentTime;
    for (const p of [g.dry.gain, g.rev.gain, g.dly.gain]) { p.cancelScheduledValues(now); p.setTargetAtTime(0, now, 0.003); }
    for (const v of g.voices) {
      for (const s of v.srcs) { try { s.stop(now + 0.02); } catch { /* already stopped */ } }
    }
    if (!offline) {
      setTimeout(() => {
        for (const v of g.voices) releaseVoice(v); // in case 'ended' never fires for a source stopped before its start
        for (const n of [g.dry, g.rev, g.dly, g.duck, g.panL, g.panR]) n.disconnect();
      }, 250);
    }
  }

  function addVoice(srcs, nodes, end) {
    const v = { srcs, nodes, gen, done: false };
    for (const s of srcs) s.stop(end);
    srcs[0].onended = () => releaseVoice(v);
    gen.voices.add(v);
    stats.created++;
  }
  function releaseVoice(v) {
    if (v.done) return;
    v.done = true;
    for (const n of v.srcs) n.disconnect();
    for (const n of v.nodes) n.disconnect();
    v.gen.voices.delete(v);
    stats.released++;
  }
  function route(node, p) {
    node.connect(p.pan === 'L' ? gen.panL : p.pan === 'R' ? gen.panR : p.duck ? gen.duck : gen.dry);
    if (p.rev) node.connect(gen.rev);
    if (p.dly) node.connect(gen.dly);
  }

  // Attack -> decay to sustain -> hold -> release, every edge a ramp so nothing clicks. Returns the stop time.
  function env(param, t, peak, a, d, s, hold, r) {
    const end = t + Math.max(hold, a + 0.002);
    const sv = Math.max(peak * s, 1e-4);
    param.value = 0; // Chrome uses the intrinsic value until the first event's render quantum: start silent
    param.setValueAtTime(0, t);
    param.linearRampToValueAtTime(peak, t + a);
    param.exponentialRampToValueAtTime(sv, Math.min(t + a + d, end));
    param.setValueAtTime(sv, end);
    param.linearRampToValueAtTime(0, end + r);
    return end + r + 0.005;
  }
  function osc(type, t) {
    const o = ctx.createOscillator();
    if (waves[type]) o.setPeriodicWave(waves[type]); else o.type = type;
    o.start(t);
    return o;
  }
  function noiseSrc(t, k, rate = 1) {
    const n = ctx.createBufferSource();
    n.buffer = noise;
    n.playbackRate.value = rate;
    n.start(t, hash(k, 7) * 0.5);
    return n;
  }
  function filter(type, f, q = 0.7) {
    const b = ctx.createBiquadFilter();
    b.type = type; b.frequency.value = f; b.Q.value = q;
    return b;
  }

  // --- instruments ---
  function synth(p, t, notes, dur, vel) {
    const out = ctx.createGain();
    const nodes = [out];
    const srcs = [];
    let input = out;
    if (p.lp) {
      const f = filter('lowpass', p.lp, p.q);
      if (p.fe) {
        f.frequency.value = p.lp + p.fe * vel;
        f.frequency.setValueAtTime(p.lp + p.fe * vel, t);
        f.frequency.setTargetAtTime(p.lp, t, p.fd);
      }
      f.connect(out);
      nodes.push(f);
      input = f;
    }
    const n = typeof notes === 'number' ? 1 : notes.length;
    for (const w of p.w) {
      let dst = input;
      if (w[2] !== 1) { const wg = ctx.createGain(); wg.gain.value = w[2]; wg.connect(input); nodes.push(wg); dst = wg; }
      for (let i = 0; i < n; i++) {
        const o = osc(w[0], t);
        o.frequency.value = mtof(n === 1 && typeof notes === 'number' ? notes : notes[i]);
        o.detune.value = w[1];
        o.connect(dst);
        srcs.push(o);
      }
    }
    const end = env(out.gain, t, (vel * p.v) / Math.sqrt(n), p.a, p.d, p.s, dur * (p.gate || 1), p.r);
    route(out, p);
    addVoice(srcs, nodes, end);
  }

  function kick(t, v) {
    const K = song.t.kit.kick;
    const o = osc(K.w || 'sine', t);
    o.frequency.value = K.f0; // else Chrome plays its default 440 Hz until the automation kicks in
    o.frequency.setValueAtTime(K.f0, t);
    o.frequency.exponentialRampToValueAtTime(K.f1, t + K.pd);
    const g = ctx.createGain();
    o.connect(g);
    const end = env(g.gain, t, v * K.v, 0.002, K.d, 0.001, 0.002 + K.d, 0.01);
    g.connect(gen.dry);
    addVoice([o], [g], end);
    if (song.t.duck) { // side-chain: chords and bass dip on every kick and swell back
      const p = gen.duck.gain;
      p.setTargetAtTime(song.t.duck, t, 0.004);
      p.setTargetAtTime(1, t + 0.05, stepDur * 1.6);
    }
  }
  function snare(t, v, k) {
    const kind = song.t.kit.snare;
    if (kind === 'clap' || kind === 'both') clap(t, v * (kind === 'both' ? 0.7 : 1), k);
    if (kind === 'clap') return;
    const chip = kind === 'chip';
    const n = noiseSrc(t, k, chip ? 0.5 : 1);
    const hp = filter('highpass', chip ? 600 : 1800);
    const g = ctx.createGain();
    n.connect(hp).connect(g);
    let end = env(g.gain, t, v * 0.45, 0.001, chip ? 0.1 : 0.16, 0.001, chip ? 0.1 : 0.16, 0.01);
    route(g, { rev: !chip });
    const body = osc('triangle', t);
    body.frequency.value = chip ? 240 : 190;
    body.frequency.setValueAtTime(chip ? 240 : 190, t);
    body.frequency.exponentialRampToValueAtTime(chip ? 120 : 150, t + 0.06);
    const bg = ctx.createGain();
    body.connect(bg).connect(gen.dry);
    end = Math.max(end, env(bg.gain, t, v * 0.4, 0.001, 0.07, 0.001, 0.07, 0.01));
    addVoice([n, body], [hp, g, bg], end);
  }
  function clap(t, v, k) {
    const n = noiseSrc(t, k);
    const bp = filter('bandpass', 1300, 1.2);
    const g = ctx.createGain();
    n.connect(bp).connect(g);
    const p = g.gain;
    const pk = v * 0.9;
    p.value = 0;
    p.setValueAtTime(0, t);
    for (let i = 0; i < 3; i++) { // three quick hands
      p.linearRampToValueAtTime(pk, t + i * 0.01 + 0.001);
      p.linearRampToValueAtTime(pk * 0.2, t + i * 0.01 + 0.009);
    }
    p.linearRampToValueAtTime(pk, t + 0.031);
    p.exponentialRampToValueAtTime(pk * 0.001, t + 0.2);
    p.linearRampToValueAtTime(0, t + 0.21);
    route(g, { rev: true });
    addVoice([n], [bp, g], t + 0.22);
  }
  function hat(t, v, open, k) {
    const H = song.t.kit.hat;
    const n = noiseSrc(t, k, H.nr || 1);
    const hp = filter('highpass', H.f);
    const g = ctx.createGain();
    n.connect(hp).connect(g);
    const d = open ? H.od : H.d;
    const end = env(g.gain, t, v * H.v, 0.001, d, 0.001, d, 0.01);
    g.connect(gen.panR);
    addVoice([n], [hp, g], end);
  }
  function crash(t, k) {
    const chip = song.t.kit.snare === 'chip';
    const n = noiseSrc(t, k, chip ? 0.7 : 1);
    const hp = filter('highpass', chip ? 3000 : 5000);
    const g = ctx.createGain();
    n.connect(hp).connect(g);
    const d = chip ? 0.5 : 1.2;
    const end = env(g.gain, t, 0.16, 0.002, d, 0.001, d, 0.02);
    route(g, { pan: 'L', rev: !chip });
    addVoice([n], [hp, g], end);
  }
  function tom(t, v, s) {
    const o = osc('sine', t);
    const f = 220 - s * 8; // falls down the kit through the fill
    o.frequency.value = f * 1.6;
    o.frequency.setValueAtTime(f * 1.6, t);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.05);
    const g = ctx.createGain();
    o.connect(g);
    const end = env(g.gain, t, v * 0.5, 0.002, 0.2, 0.001, 0.2, 0.01);
    route(g, { rev: true });
    addVoice([o], [g], end);
  }

  // --- one 16th-note step: a pure function of k (plus the bar's seeded randomness) ---
  function playStep(k, t) {
    const T = song.t;
    const bar = Math.floor(k / 16);
    const s = k - bar * 16;
    const b16 = mod(bar, 16);
    const bi = b16 & 7;
    const B = T.bars[b16];
    const sd = stepDur;
    if (s & 1) t += T.swing * sd;

    let kv = B.k[s];
    if (!kv && s === 14 && bi !== 7 && hash(bar, 1) < T.vary) kv = 0.6; // an occasional pickup kick
    if (kv) kick(t, kv);
    if (KICK_ONLY) return;
    let sv = B.s[s];
    if (!sv && s === 15 && bi === 3 && hash(bar, 2) < 0.5) sv = 0.35; // a little turnaround at the 4-bar mark
    if (sv) snare(t, sv, k);
    let hv = B.h[s];
    if (!hv && (s & 1) && bi !== 7 && hash(bar, 16 + s) < T.ghost) hv = 0.3;
    if (hv) hat(t, hv, false, k);
    if (B.o[s]) hat(t, B.o[s], true, k);
    if (B.p[s]) tom(t, B.p[s], s);
    if (s === 0 && bi === 0) crash(t, k);

    const P = T.patches;
    if (B.bassLen[s]) {
      let m = B.bassMidi[s];
      if (s === 8 && hash(bar, 3) < T.vary * 0.6) m += 12; // octave jump now and then
      synth(P.bass, t, m, B.bassLen[s] * sd, B.bassAcc[s] ? P.bass.pop : 1);
    }
    if (B.compLen[s]) {
      const p = b16 < 8 && P.compA ? P.compA : P.comp;
      synth(p, t, B.pad, B.compLen[s] * sd, 1);
    }
    if (B.leadLen[s] && P.lead) {
      const accent = s % 4 === 0 ? 1 : 0.85;
      synth(P.lead, t, B.leadMidi[s], B.leadLen[s] * sd, accent);
    }
    if (B.arpLen[s] && P.arp) synth(P.arp, t, B.arpMidi[s], B.arpLen[s] * sd, s % 4 === 0 ? 1 : 0.75);
  }

  // --- clock ---
  const loopLen = () => (song && song.duration > stepDur * 2 ? song.duration : 0);
  function danceNow() {
    const d = anchorDance + ctx.currentTime - anchorAudio;
    const L = loopLen();
    return L ? mod(d, L) : d;
  }
  const firstStep = (t) => Math.ceil((t - song.offset) / stepDur - 1e-6);
  function anchor(t) {
    const L = loopLen();
    if (L) t = mod(t, L);
    anchorAudio = ctx.currentTime;
    anchorDance = t;
    loopBase = anchorAudio - t; // audio time of dance time 0 in the loop being scheduled
    nextK = firstStep(t);
    // DynamicsCompressorNode delays its output by a fixed 6 ms look-ahead; output latency is the rest
    const device = offline ? 0 : Math.min(0.3, ctx.outputLatency || ctx.baseLatency || 0);
    latency = COMPRESSOR_DELAY + (options.latency ?? device);
  }
  function realign(t) {
    dropGen();
    gen = newGen();
    anchor(t);
    stats.realigns++;
  }
  function pump() {
    if (!song || !gen) return;
    const now = ctx.currentTime;
    const horizon = now + LOOKAHEAD;
    const L = loopLen();
    for (;;) {
      const d = song.offset + nextK * stepDur;
      if (L && d >= L) { loopBase += L; nextK = firstStep(0); continue; } // the dance loops: so does the pattern
      const at = loopBase + d - latency;
      if (at > horizon) break;
      if (at >= now - LATE) playStep(nextK, Math.max(at, now));
      nextK++;
    }
  }

  function applySong() {
    if (!mix || !song) return;
    const now = ctx.currentTime;
    mix.gain.setTargetAtTime(song.t.gain, now, 0.02);
    if (fx) {
      fx.revIn.gain.setTargetAtTime(song.t.rev, now, 0.02);
      fx.dlyIn.gain.setTargetAtTime(song.t.dly, now, 0.02);
      fx.dly.delayTime.setTargetAtTime(Math.min(1.5, stepDur * 3), now, 0.05); // a dotted-8th echo
    }
  }

  const api = {
    setSong({ track, bpm, offset = 0, duration }) {
      const live = playing && ctx && gen && !waiting;
      const at = live ? danceNow() : 0;
      const t = COMPILED.find((c) => c.id === track) || COMPILED[0];
      bpm = Math.max(40, Math.min(300, bpm || 120));
      song = { t, bpm, offset: offset || 0, duration: duration || 0 };
      stepDur = 60 / bpm / (t.half && bpm > t.half ? 2 : 4); // fast tempos switch to a half-time feel
      applySong();
      if (live) { realign(at); pump(); }
    },
    play(danceTime = 0) {
      if (!mix) init();
      if (playing) { api.sync(danceTime); return; }
      playing = true;
      if (!fx) buildFx();
      gen = newGen();
      anchor(danceTime);
      if (!offline && ctx.state !== 'running') { waiting = true; ctx.resume().catch(() => {}); return; }
      waiting = false;
      pump();
    },
    pause() {
      if (!playing) return;
      playing = false;
      waiting = false;
      dropGen();
      dropFx();
    },
    sync(danceTime) {
      if (!playing || !ctx) return;
      if (!offline && ctx.state !== 'running') { waiting = true; return; }
      if (waiting) { waiting = false; anchor(danceTime); }
      else {
        const L = loopLen();
        let err = danceTime - danceNow();
        if (L) err = mod(err + L / 2, L) - L / 2; // a loop wrap seen a frame early or late is not a jump
        if (Math.abs(err) > TOLERANCE) realign(danceTime);
      }
      pump();
    },
    setVolume(value) {
      volume = Math.max(0, Math.min(1, value));
      if (vol) vol.gain.setTargetAtTime(volume, ctx.currentTime, 0.03);
    },
    get playing() { return playing; },
    beatAt(danceTime) {
      return song ? ((danceTime - song.offset) * song.bpm) / 60 : (danceTime * 120) / 60;
    },
    level() {
      if (!analyser) return 0;
      analyser.getFloatTimeDomainData(scope);
      let sum = 0;
      for (let i = 0; i < scope.length; i++) sum += scope[i] * scope[i];
      const rms = Math.sqrt(sum / scope.length);
      const target = rms < 1e-5 ? 0 : Math.max(0, Math.min(1, (20 * Math.log10(rms) + 42) / 36)); // -42..-6 dBFS
      const now = performance.now(); // smoothing by elapsed time, so it does not depend on the frame rate
      const dt = Math.min(0.5, (now - lvlTime) / 1000);
      lvlTime = now;
      lvl += (target - lvl) * (1 - Math.exp(-dt / (target > lvl ? 0.025 : 0.12)));
      if (lvl < 1e-3) lvl = 0;
      return lvl;
    },
    dispose() {
      api.pause();
      if (!mix) return;
      for (const n of [mix, vol, comp, analyser]) n.disconnect();
      mix = null;
      if (ownContext && ctx.close) ctx.close().catch(() => {});
      ctx = null;
    },
    /** Test hook: voice bookkeeping (created, released, live) and how often the clock was realigned. */
    get stats() {
      return { ...stats, live: stats.created - stats.released, context: ctx };
    },
  };
  return api;
}
