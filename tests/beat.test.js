const test = require('node:test');
const assert = require('node:assert');
const MVBeat = require('../extension/js/beat.js');

/** Synthetischer Song: Kick auf 1+3, Snare auf 2+4, Hi-Hats auf Achteln, Bass-Akzent auf der 1. */
function synthSong(bpm, seconds, sr, startOffset) {
  const n = Math.floor(seconds * sr);
  const out = new Float32Array(n);
  const period = 60 / bpm;
  let seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let b = 0; ; b++) {
    const t0 = startOffset + b * period;
    if (t0 >= seconds) break;
    const beatInBar = b % 4;
    const s0 = Math.floor(t0 * sr);
    const kick = beatInBar === 0 || beatInBar === 2;
    const accent = beatInBar === 0 ? 1.0 : 0.6;
    for (let i = 0; i < 0.25 * sr && s0 + i < n; i++) {
      const tt = i / sr;
      if (kick) out[s0 + i] += accent * Math.sin(2 * Math.PI * (55 + 80 * Math.exp(-tt * 30)) * tt) * Math.exp(-tt * 12);
      else out[s0 + i] += 0.5 * rnd() * Math.exp(-tt * 25);
    }
    for (const h of [0, 0.5]) {
      const sh = Math.floor((t0 + h * period) * sr);
      for (let i = 0; i < 0.03 * sr && sh + i < n; i++) out[sh + i] += 0.12 * rnd() * Math.exp(-i / sr * 120);
    }
  }
  return out;
}

for (const [bpm, sr] of [[90, 22050], [120, 44100], [128, 22050], [140, 48000], [174, 22050]]) {
  test(`erkennt ${bpm} BPM @ ${sr} Hz und trifft die Beats`, () => {
    const offset = 0.37;
    const res = MVBeat.analyze(synthSong(bpm, 30, sr, offset), sr);
    const ok = Math.abs(res.bpm - bpm) < 1.5 || (bpm > 160 && Math.abs(res.bpm - bpm / 2) < 1);
    assert.ok(ok, `bpm ${res.bpm} statt ${bpm}`);
    const period = 60 / bpm; // Beats müssen auf dem echten Raster liegen (bei halbem Tempo jeder 2.)
    // Beats sollen max. 25 ms neben dem Raster liegen
    const errs = res.beats.filter(t => t > 1 && t < 29).map(t => {
      const k = Math.round((t - offset) / period);
      return Math.abs(t - (offset + k * period));
    });
    const mean = errs.reduce((a, b) => a + b, 0) / errs.length;
    assert.ok(mean < 0.025, `mittlerer Beat-Fehler ${(mean * 1000).toFixed(1)} ms`);
    assert.equal(res.energy.length, res.beats.length);
  });
}

test('Downbeat-Phase liegt auf dem Bass-Akzent', () => {
  const sr = 22050, bpm = 120, offset = 0.5;
  const res = MVBeat.analyze(synthSong(bpm, 30, sr, offset), sr);
  const db = res.beats[res.downbeatPhase];
  const barIdx = Math.round((db - offset) / 0.5);
  assert.equal(((barIdx % 4) + 4) % 4, 0, `Downbeat auf Schlag ${barIdx % 4}`);
});

test('regrid halbiert und verdoppelt', () => {
  const sr = 22050;
  const res = MVBeat.analyze(synthSong(120, 20, sr, 0.2), sr);
  const half = MVBeat.regrid(res, 0.5);
  const dbl = MVBeat.regrid(res, 2);
  assert.ok(Math.abs(half.bpm - 60) < 2, 'half ' + half.bpm);
  assert.ok(Math.abs(dbl.bpm - 240) < 4, 'double ' + dbl.bpm);
});

test('erkennt Kick auf 1+3 und Snare auf 2+4', () => {
  const sr = 22050, bpm = 100, offset = 0.4, per = 60 / bpm;
  const res = MVBeat.analyze(synthSong(bpm, 30, sr, offset), sr);
  const onBeat = res.hits.filter(h => !h.off && h.t > 1 && h.t < 29);
  assert.ok(onBeat.length > 30, 'zu wenige Treffer: ' + onBeat.length);
  let right = 0;
  onBeat.forEach(h => {
    const k = Math.round((h.t - offset) / per) % 4;
    if ((k % 2 === 0 ? 'kick' : 'snare') === h.type) right++;
  });
  assert.ok(right / onBeat.length > 0.9, `nur ${right}/${onBeat.length} richtig klassifiziert`);
  const kicks = onBeat.filter(h => h.type === 'kick').length, snares = onBeat.length - kicks;
  assert.ok(kicks > 10 && snares > 10, `kick ${kicks} snare ${snares}`);
});
