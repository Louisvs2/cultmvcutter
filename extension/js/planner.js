/*
 * planner.js – der "Regisseur" von CULT MV Cutter
 *
 * Baut aus Beat-Raster + Energie + verfügbaren Spuren einen Schnittplan:
 *   - Schnitte nur auf Beats; Schnittlänge folgt der Song-Energie (Strophe ruhiger, Hook schneller)
 *   - Abschnittswechsel (Energiesprung) erzwingen immer einen Schnitt auf der Eins
 *   - Performance-Spur wechselt bei jedem Schnitt, keine direkte Wiederholung
 *   - B-Roll in Slow-Mo auf Taktgrenzen, bevorzugt in ruhigeren Passagen, nie zwei direkt hintereinander
 * Reine Funktion, deterministisch über `seed` → "Neu würfeln" = anderer Seed.
 */
(function (root, factory) {
  // Immer ans Fenster hängen: Im Premiere-Panel (CEP mit Node) gibt es auch `module`!
  var api = factory();
  if (root) root.MVPlanner = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof self !== 'undefined' ? self : this), function () {
  'use strict';

  function rng(seed) {
    var a = (seed >>> 0) || 1;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  var PACE = {
    fast:   function () { return 2; },
    medium: function () { return 4; },
    slow:   function () { return 8; },
    auto:   function (e, period) {
      if (e > 0.85 && period >= 0.55) return 1;
      if (e > 0.62) return 2;
      if (e > 0.3) return 4;
      return 8;
    }
  };

  function level(e) { return e > 0.62 ? 2 : e > 0.3 ? 1 : 0; }

  /** Deckt eine Spur das Intervall [s,e] ab? Liefert abgedeckten Anteil 0..1. */
  function coverage(track, s, e) {
    var cov = 0;
    for (var i = 0; i < track.intervals.length; i++) {
      var iv = track.intervals[i];
      var a = Math.max(s, iv[0]), b = Math.min(e, iv[1]);
      if (b > a) cov += b - a;
    }
    return cov / Math.max(1e-6, e - s);
  }

  /**
   * @param {object} p
   *   beats: number[] (Sequenzzeit, s), downbeatPhase, energy: number[],
   *   songStart, songEnd, fps,
   *   tracks: [{index, name, intervals:[[s,e]]}],
   *   broll:  [{id, name, inPoint, outPoint}]  (Sekunden, nach Conform),
   *   hits:   [{t, type:'kick'|'snare', strength, off}] (optional, aus MVBeat)
   *   settings: {pace, brollShare (0..1), brollBars, seed, minShot, edgeGuard, variation (0..1)}
   *   prevTrack: Spur vor songStart (wird für den ersten Schnitt vermieden; für Fill Gaps)
   * @returns {{segments: Array, stats: object}}
   */
  function plan(p) {
    var S = p.settings || {};
    var rand = rng(S.seed || 1);
    var fps = p.fps || 25;
    var snap = function (t) { return Math.round(t * fps) / fps; };
    var minShot = S.minShot || 0.4;
    var paceFn = PACE[S.pace] || PACE.auto;
    var songStart = snap(p.songStart), songEnd = snap(p.songEnd);

    // Beats im Songbereich (Index bleibt am Original-Raster für Takt-Phasen)
    var beats = p.beats, energy = p.energy, phase = p.downbeatPhase || 0;
    var period = beats.length > 1 ? (beats[beats.length - 1] - beats[0]) / (beats.length - 1) : 0.5;
    var isBar = function (i) { return ((i - phase) % 4 + 4) % 4 === 0; };
    var first = 0, last = beats.length - 1;
    while (first < beats.length && beats[first] < songStart + minShot) first++;
    while (last >= 0 && beats[last] > songEnd - minShot) last--;

    // Energie-Level pro Takt → Abschnittswechsel
    var barLevel = {};
    for (var i = first; i <= last; i++) {
      if (!isBar(i)) continue;
      var s = 0, c = 0;
      for (var k = i; k < i + 4 && k < energy.length; k++) { s += energy[k]; c++; }
      barLevel[i] = level(s / Math.max(1, c));
    }
    // Ausreißer glätten: ein einzelner Takt mit anderem Level ist kein neuer Abschnitt
    var barIdx = Object.keys(barLevel).map(Number).sort(function (a, b) { return a - b; });
    for (var b = 1; b + 1 < barIdx.length; b++) {
      var L = barLevel[barIdx[b - 1]], R = barLevel[barIdx[b + 1]];
      if (L === R && barLevel[barIdx[b]] !== L) barLevel[barIdx[b]] = L;
    }
    var sectionStart = {};
    for (b = 1; b < barIdx.length; b++) if (barLevel[barIdx[b]] !== barLevel[barIdx[b - 1]]) sectionStart[barIdx[b]] = true;

    // 1) Schnittpunkte
    var cuts = [];
    i = first;
    while (i <= last && !isBar(i)) i++;       // erster Schnitt auf der ersten Eins
    if (i > last) i = first;
    while (i <= last) {
      cuts.push(i);
      var step = paceFn(energy[i] || 0.5, period);
      while (step * period < minShot && step < 16) step *= 2;
      var next = i + 1;
      while (next <= last && !(((next - phase) % step + step) % step === 0 && next - i >= Math.max(1, step / 2))) {
        if (sectionStart[next]) break;
        next++;
      }
      i = next;
    }
    // Groove: Schnitte nicht immer auf dem Raster, sondern mal auf Kick, mal auf Snare/Clap, mal aufs "und".
    // Abschnittswechsel bleiben auf der Eins. Ohne Treffer (hits) oder variation=0 → reines Raster.
    var hits = (p.hits || []).filter(function (h) { return h.t > songStart && h.t < songEnd; });
    var variation = hits.length ? (S.variation == null ? 0.5 : S.variation) : 0;
    var hitNear = function (t) {
      for (var q = 0; q < hits.length; q++) if (Math.abs(hits[q].t - t) < 0.04) return hits[q];
      return null;
    };
    var times = [songStart], types = [null], lastType = null;
    cuts.forEach(function (ci, n) {
      var nominal = beats[ci], t = nominal, h = hitNear(nominal), typ = h ? h.type : null;
      var prevT = times[times.length - 1];
      if (variation > 0 && !sectionStart[ci] && rand() < variation) {
        var nextNom = n + 1 < cuts.length ? beats[cuts[n + 1]] : songEnd;
        var lo = Math.max(prevT + minShot, ci > 0 ? beats[ci - 1] - 0.02 : songStart);   // bis zum Nachbar-Beat (z. B. Snare auf 2/4)
        var hi = Math.min(nextNom - minShot, ci + 1 < beats.length ? beats[ci + 1] + 0.02 : songEnd);
        var cand = hits.filter(function (x) { return x.t >= lo && x.t <= hi && Math.abs(x.t - nominal) > 0.03; });
        if (cand.length) {
          var w = cand.map(function (x) { return x.strength * (x.type !== lastType ? 2 : 0.7) * (x.off ? 0.5 : 1); });
          var sum = w.reduce(function (a, v) { return a + v; }, 0), r = rand() * sum, pick = cand[0];
          for (var q = 0; q < cand.length; q++) { r -= w[q]; if (r <= 0) { pick = cand[q]; break; } }
          t = pick.t; typ = pick.type;
        }
      }
      t = snap(t);
      if (t - prevT >= minShot) { times.push(t); types.push(typ); if (typ) lastType = typ; }
    });
    if (songEnd - times[times.length - 1] < minShot && times.length > 1) { times.pop(); types.pop(); }
    times.push(songEnd);

    var segs = [];
    for (i = 0; i + 1 < times.length; i++) segs.push({ start: times[i], end: times[i + 1], type: 'perf', hit: types[i] });
    var beatAt = function (t) {
      var lo = 0, hi = beats.length - 1;
      while (lo < hi) { var m = (lo + hi + 1) >> 1; if (beats[m] <= t + 1e-3) lo = m; else hi = m - 1; }
      return lo;
    };
    segs.forEach(function (sg) {
      var a = beatAt(sg.start), z = Math.max(a + 1, beatAt(sg.end));
      var s2 = 0, c2 = 0;
      for (var k = a; k < z && k < energy.length; k++) { s2 += energy[k]; c2++; }
      sg.energy = c2 ? s2 / c2 : 0.5;
    });

    // 2) B-Roll-Fenster (Taktgrenzen, Länge brollBars Takte)
    var broll = (p.broll || []).filter(function (x) { return x.outPoint - x.inPoint > 0.3; });
    var share = Math.max(0, Math.min(0.8, S.brollShare == null ? 0.2 : S.brollShare));
    var bars = Math.max(1, S.brollBars || 1);
    var windows = [];
    var guard = S.edgeGuard == null ? 2 * period : S.edgeGuard;
    if (broll.length && share > 0) {
      var total = songEnd - songStart, target = total * share, have = 0;
      var cand = [];
      for (i = first; i <= last; i++) {
        if (!isBar(i)) continue;
        var end = i + 4 * bars;
        var ws = snap(beats[i]);
        var we = end < beats.length ? snap(beats[end]) : songEnd;
        if (we > songEnd) we = songEnd;
        if (ws < songStart + guard || we - ws < minShot) continue;  // nicht direkt am Songanfang
        var e = 0, n = 0;
        for (k = i; k < end && k < energy.length; k++) { e += energy[k]; n++; }
        e = n ? e / n : 0.5;
        // mittlere Energie ist ideal für Slow-Mo, leise Passagen auch gut, Peak der Hook eher Performance
        var score = 1 - Math.abs(e - 0.4) + 0.35 * rand() + (sectionStart[i] ? 0.15 : 0);
        cand.push({ start: ws, end: we, score: score });
      }
      cand.sort(function (x, y) { return y.score - x.score; });
      var gap = 4 * period;   // mind. 1 Takt Performance zwischen zwei B-Rolls
      for (i = 0; i < cand.length && have < target; i++) {
        var cw = cand[i], clash = false;
        for (k = 0; k < windows.length; k++) {
          if (cw.start < windows[k].end + gap && cw.end > windows[k].start - gap) { clash = true; break; }
        }
        if (!clash) { windows.push(cw); have += cw.end - cw.start; }
      }
      windows.sort(function (x, y) { return x.start - y.start; });
    }

    // 3) B-Roll-Fenster in die Segmentliste einsetzen
    if (windows.length) {
      var out = [];
      segs.forEach(function (sg) {
        var pieces = [{ start: sg.start, end: sg.end }];
        windows.forEach(function (w) {
          var np = [];
          pieces.forEach(function (pc) {
            if (w.end <= pc.start || w.start >= pc.end) { np.push(pc); return; }
            if (w.start > pc.start) np.push({ start: pc.start, end: w.start });
            if (w.end < pc.end) np.push({ start: w.end, end: pc.end });
          });
          pieces = np;
        });
        pieces.forEach(function (pc) { out.push({ start: pc.start, end: pc.end, type: 'perf', energy: sg.energy, hit: pc.start === sg.start ? sg.hit : null }); });
      });
      windows.forEach(function (w) { out.push({ start: w.start, end: w.end, type: 'broll' }); });
      out.sort(function (x, y) { return x.start - y.start; });
      // zu kurze Performance-Reste dem Vorgänger zuschlagen
      segs = [];
      out.forEach(function (sg) {
        var prev = segs[segs.length - 1];
        if (sg.type === 'perf' && sg.end - sg.start < minShot && prev) { prev.end = sg.end; return; }
        if (prev && prev.type === 'perf' && prev.end - prev.start < minShot && sg.type === 'perf') { prev.end = sg.end; return; }
        segs.push(sg);
      });
    }

    // 4) Performance-Spuren zuweisen
    var tracks = p.tracks || [];
    var lastUsed = {}, prevTrack = p.prevTrack == null ? null : p.prevTrack, counter = 0;
    if (prevTrack != null) lastUsed[prevTrack] = 0;
    segs.forEach(function (sg) {
      if (sg.type !== 'perf') { prevTrack = null; return; }
      counter++;
      var opts = tracks.map(function (t) { return { t: t, cov: coverage(t, sg.start, sg.end) }; });
      var full = opts.filter(function (o) { return o.cov > 0.999; });
      var pool = full.length ? full : opts.filter(function (o) { return o.cov > 0; });
      if (!pool.length) {
        if (broll.length) { sg.type = 'broll'; return; }
        sg.type = 'gap'; return;
      }
      if (!full.length) {
        pool.sort(function (x, y) { return y.cov - x.cov; });
        pool = [pool[0]];
      }
      var choices = pool.length > 1 ? pool.filter(function (o) { return o.t.index !== prevTrack; }) : pool;
      var weights = choices.map(function (o) {
        var since = lastUsed[o.t.index] == null ? 99 : counter - lastUsed[o.t.index];
        return Math.min(4, since) + 0.25 + (o.t.weight || 0);
      });
      var sum = weights.reduce(function (a, w) { return a + w; }, 0), r = rand() * sum, pick = choices[0];
      for (var j = 0; j < choices.length; j++) { r -= weights[j]; if (r <= 0) { pick = choices[j]; break; } }
      sg.track = pick.t.index;
      lastUsed[sg.track] = counter;
      prevTrack = sg.track;
    });

    // 5) B-Roll-Clips + Quell-In-Punkte vergeben (jede Stelle möglichst nur einmal)
    var order = broll.map(function (x, idx) { return idx; });
    for (i = order.length - 1; i > 0; i--) { var j2 = Math.floor(rand() * (i + 1)), tmp = order[i]; order[i] = order[j2]; order[j2] = tmp; }
    var cursor = broll.map(function (x) { return x.inPoint + rand() * Math.min(1, (x.outPoint - x.inPoint) * 0.2); });
    var oi = 0;
    segs.forEach(function (sg) {
      if (sg.type !== 'broll') return;
      var need = sg.end - sg.start;
      for (var tries = 0; tries < order.length; tries++) {
        var bi = order[(oi + tries) % order.length], c = broll[bi];
        if (c.outPoint - c.inPoint < need) continue;
        if (cursor[bi] + need > c.outPoint) cursor[bi] = c.inPoint + rand() * (c.outPoint - c.inPoint - need);
        sg.clipId = c.id; sg.clipName = c.name;
        sg.srcIn = cursor[bi];
        cursor[bi] += need + 0.5;
        oi = (oi + tries + 1) % order.length;
        return;
      }
      // kein Clip lang genug → längsten nehmen und Segment kürzen geht nicht (Lücke) → zurück zu Performance
      sg.type = 'perf';
      sg.track = prevTrackFor(segs, sg, tracks);
      if (sg.track == null) sg.type = 'gap';
    });

    var stats = { cuts: segs.length, broll: 0, brollSec: 0, perTrack: {}, kick: 0, snare: 0 };
    segs.forEach(function (sg) {
      if (sg.hit === 'kick') stats.kick++;
      if (sg.hit === 'snare') stats.snare++;
      if (sg.type === 'broll') { stats.broll++; stats.brollSec += sg.end - sg.start; }
      if (sg.type === 'perf') stats.perTrack[sg.track] = (stats.perTrack[sg.track] || 0) + 1;
    });
    stats.avgShot = segs.length ? (songEnd - songStart) / segs.length : 0;
    return { segments: segs, stats: stats, songStart: songStart, songEnd: songEnd };
  }

  function prevTrackFor(segs, sg, tracks) {
    var best = null, cov = -1;
    tracks.forEach(function (t) { var c = coverage(t, sg.start, sg.end); if (c > cov) { cov = c; best = t.index; } });
    return best;
  }

  return { plan: plan, _coverage: coverage };
});
