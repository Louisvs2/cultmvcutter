const test = require('node:test');
const assert = require('node:assert');
const MVPlanner = require('../extension/js/planner.js');

function fixture(over = {}) {
  const bpm = 120, period = 60 / bpm, songStart = 2, dur = 120;
  const beats = [], energy = [];
  for (let t = songStart + 0.1; t < songStart + dur; t += period) {
    beats.push(t);
    const rel = (t - songStart) / dur;
    // Strophe ruhig, Hook laut, Strophe, Hook
    energy.push(rel < 0.25 ? 0.2 : rel < 0.5 ? 0.9 : rel < 0.75 ? 0.4 : 0.95);
  }
  return Object.assign({
    beats, energy, downbeatPhase: 0, songStart, songEnd: songStart + dur, fps: 25,
    tracks: [
      { index: 0, name: 'V1', intervals: [[0, 130]] },
      { index: 1, name: 'V2', intervals: [[1, 125]] },
      { index: 2, name: 'V3', intervals: [[0, 60], [61, 130]] }
    ],
    broll: [
      { id: 'a', name: 'drone', inPoint: 0, outPoint: 30 },
      { id: 'b', name: 'street', inPoint: 0, outPoint: 12 },
      { id: 'c', name: 'tiny', inPoint: 0, outPoint: 0.2 }
    ],
    settings: { pace: 'auto', brollShare: 0.2, brollBars: 1, seed: 7, minShot: 0.4 }
  }, over);
}

test('Segmente decken den Song lückenlos ab', () => {
  const p = fixture();
  const r = MVPlanner.plan(p);
  assert.equal(r.segments[0].start, p.songStart);
  assert.equal(r.segments.at(-1).end, p.songEnd);
  for (let i = 1; i < r.segments.length; i++) assert.equal(r.segments[i].start, r.segments[i - 1].end);
  r.segments.forEach(s => assert.ok(s.end - s.start >= 0.4 - 1e-9, 'zu kurz: ' + JSON.stringify(s)));
});

test('Schnitte liegen auf Beats und Frames', () => {
  const p = fixture();
  const r = MVPlanner.plan(p);
  r.segments.slice(1).forEach(s => {
    assert.ok(Math.abs(s.start * 25 - Math.round(s.start * 25)) < 1e-6);
    const d = Math.min(...p.beats.map(b => Math.abs(b - s.start)));
    assert.ok(d <= 0.5 / 25 + 1e-9, 'nicht auf Beat: ' + s.start);
  });
});

test('nie zweimal dieselbe Spur hintereinander, Spur deckt Segment ab', () => {
  const p = fixture();
  const r = MVPlanner.plan(p);
  for (let i = 1; i < r.segments.length; i++) {
    const a = r.segments[i - 1], b = r.segments[i];
    if (a.type === 'perf' && b.type === 'perf') assert.notEqual(a.track, b.track);
  }
  r.segments.filter(s => s.type === 'perf').forEach(s => {
    const t = p.tracks.find(t => t.index === s.track);
    assert.ok(MVPlanner._coverage(t, s.start, s.end) > 0.999, 'Spur deckt nicht ab');
  });
});

test('Hook wird schneller geschnitten als Strophe', () => {
  const r = MVPlanner.plan(fixture({ settings: { pace: 'auto', brollShare: 0, seed: 1 } }));
  const avg = (a, b) => {
    const s = r.segments.filter(x => x.start >= a && x.end <= b);
    return s.reduce((t, x) => t + x.end - x.start, 0) / s.length;
  };
  assert.ok(avg(4, 30) > 1.8 * avg(34, 60), `Strophe ${avg(4, 30)} vs Hook ${avg(34, 60)}`);
});

test('B-Roll-Anteil ungefähr wie eingestellt, nie direkt hintereinander, Quelle passt', () => {
  const p = fixture({ settings: { pace: 'auto', brollShare: 0.25, brollBars: 2, seed: 3 } });
  const r = MVPlanner.plan(p);
  const share = r.stats.brollSec / (p.songEnd - p.songStart);
  assert.ok(share > 0.15 && share < 0.35, 'share ' + share);
  for (let i = 1; i < r.segments.length; i++) {
    assert.ok(!(r.segments[i].type === 'broll' && r.segments[i - 1].type === 'broll'));
  }
  r.segments.filter(s => s.type === 'broll').forEach(s => {
    const c = p.broll.find(b => b.id === s.clipId);
    assert.ok(c && c.id !== 'c');
    assert.ok(s.srcIn >= c.inPoint && s.srcIn + (s.end - s.start) <= c.outPoint + 1e-6);
  });
});

test('Seed ist deterministisch, anderer Seed ergibt anderen Schnitt', () => {
  const a = MVPlanner.plan(fixture()), b = MVPlanner.plan(fixture());
  assert.deepEqual(a, b);
  const c = MVPlanner.plan(fixture({ settings: { pace: 'auto', brollShare: 0.2, brollBars: 1, seed: 99 } }));
  assert.notDeepEqual(a.segments.map(s => s.track), c.segments.map(s => s.track));
});

test('ohne B-Roll-Clips nur Performance', () => {
  const r = MVPlanner.plan(fixture({ broll: [] }));
  assert.ok(r.segments.every(s => s.type === 'perf'));
});

test('Fill-Gaps-Modus: prevTrack wird am Anfang vermieden, B-Roll ab Lückenanfang erlaubt', () => {
  const base = fixture();
  for (let seed = 1; seed < 20; seed++) {
    const r = MVPlanner.plan(fixture({ songStart: 40, songEnd: 46, prevTrack: 1, broll: [],
      settings: { pace: 'fast', brollShare: 0, seed, edgeGuard: 0 } }));
    assert.notEqual(r.segments[0].track, 1);
  }
  const b = MVPlanner.plan(fixture({ songStart: 40, songEnd: 44, tracks: [], settings: { pace: 'medium', brollShare: 0, seed: 2, edgeGuard: 0 } }));
  assert.ok(b.segments.length && b.segments.every(s => s.type === 'broll' && s.clipId));
  assert.equal(b.segments[0].start, 40);
  void base;
});

function withHits(over = {}) {
  const f = fixture(over);
  const per = 0.5;
  f.hits = [];
  f.beats.forEach((t, i) => {
    f.hits.push({ t, type: i % 2 === 0 ? 'kick' : 'snare', strength: 1, off: false });
    if (i % 4 === 2) f.hits.push({ t: t + per / 2, type: 'kick', strength: 0.8, off: true });   // synkopierte Kick
  });
  return f;
}

test('Groove-Variation: Schnitte auf Kick und Snare gemischt, immer auf einem Treffer', () => {
  const p = withHits({ settings: { pace: 'medium', brollShare: 0, seed: 5, variation: 0.6 } });
  const r = MVPlanner.plan(p);
  assert.ok(r.stats.kick > 5 && r.stats.snare > 5, `kick ${r.stats.kick} snare ${r.stats.snare}`);
  r.segments.slice(1).forEach(s => {
    const d = Math.min(...p.hits.map(h => Math.abs(h.t - s.start)));
    assert.ok(d <= 0.5 / 25 + 1e-9, 'Schnitt nicht auf Treffer: ' + s.start);
    assert.ok(s.end - s.start >= 0.4 - 1e-9);
  });
});

test('Groove-Variation 0 = reines Raster (nur Eins bei Takt-Tempo)', () => {
  const p = withHits({ settings: { pace: 'medium', brollShare: 0, seed: 5, variation: 0 } });
  const r = MVPlanner.plan(p);
  assert.equal(r.stats.snare, 0);
  assert.ok(r.stats.kick > 10);
});
