/*
 * beat.js – Beat-Analyse für CULT MV Cutter
 *
 * Läuft im Panel (Chromium) und in Node (Tests). Keine Abhängigkeiten.
 *   1. Spectral-Flux-Onset-Hüllkurve (gesamt + Bassband für Kick/Downbeats)
 *   2. Tempo-Schätzung per Autokorrelation mit Prior um 120 BPM
 *   3. Beat-Tracking per dynamischer Programmierung (Ellis 2007)
 *   4. Downbeat-Phase (4/4) über Bass-Onsets
 *   5. Energie pro Beat (0..1, perzentil-normalisiert) für Song-Abschnitte
 */
(function (root, factory) {
  // Immer ans Fenster hängen: Im Premiere-Panel (CEP mit Node) gibt es auch `module`!
  var api = factory();
  if (root) root.MVBeat = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof self !== 'undefined' ? self : this), function () {
  'use strict';

  // Fenster ~46 ms (1024 @ 22.05k, 2048 @ 44.1/48k). Flux reagiert, sobald ein Transient
  // ins Fenster läuft – LATENCY korrigiert diesen Vorlauf (empirisch kalibriert, s. Tests).
  var FRAME = 2048, LATENCY = 0.4;

  function fft(re, im) {
    var n = re.length, i, j, k, len, half, step, a, wr, wi, tr, ti, ur, ui, cr, ci;
    for (i = 1, j = 0; i < n; i++) {
      var bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        tr = re[i]; re[i] = re[j]; re[j] = tr;
        tr = im[i]; im[i] = im[j]; im[j] = tr;
      }
    }
    for (len = 2; len <= n; len <<= 1) {
      half = len >> 1;
      step = -2 * Math.PI / len;
      cr = Math.cos(step); ci = Math.sin(step);
      for (i = 0; i < n; i += len) {
        wr = 1; wi = 0;
        for (k = 0; k < half; k++) {
          a = i + k;
          ur = re[a + half] * wr - im[a + half] * wi;
          ui = re[a + half] * wi + im[a + half] * wr;
          re[a + half] = re[a] - ur; im[a + half] = im[a] - ui;
          re[a] += ur; im[a] += ui;
          tr = wr * cr - wi * ci; wi = wr * ci + wi * cr; wr = tr;
        }
      }
    }
  }

  /** Onset-Hüllkurven (100 Frames/s) aus Mono-Samples. */
  function onsetEnvelope(samples, sr) {
    FRAME = sr < 32000 ? 1024 : 2048;
    var hop = Math.round(sr / 100);
    var nFrames = Math.floor(samples.length / hop);
    var win = new Float32Array(FRAME);
    for (var w = 0; w < FRAME; w++) win[w] = 0.5 - 0.5 * Math.cos(2 * Math.PI * w / FRAME);
    var nb = FRAME / 2;
    var maxBin = Math.min(nb, Math.round(10000 / (sr / FRAME)));
    var bassBin = Math.max(2, Math.round(160 / (sr / FRAME)));
    var midLo = Math.round(1500 / (sr / FRAME)), midHi = Math.round(6000 / (sr / FRAME));   // Snare/Clap-Band
    var prev = new Float32Array(nb), cur = new Float32Array(nb);
    var prevLin = new Float32Array(nb), curLin = new Float32Array(nb);   // linear: für Kick/Snare-Klassifikation
    var re = new Float64Array(FRAME), im = new Float64Array(FRAME);
    var flux = new Float32Array(nFrames), bass = new Float32Array(nFrames), mid = new Float32Array(nFrames), kickB = new Float32Array(nFrames), rms = new Float32Array(nFrames);

    for (var f = 0; f < nFrames; f++) {
      var center = f * hop, start = center - FRAME / 2, e = 0;
      for (var i = 0; i < FRAME; i++) {
        var idx = start + i;
        var v = (idx >= 0 && idx < samples.length) ? samples[idx] : 0;
        re[i] = v * win[i]; im[i] = 0; e += v * v;
      }
      rms[f] = Math.sqrt(e / FRAME);
      fft(re, im);
      var sf = 0, sb = 0, kb = 0, km = 0;
      for (var b = 1; b < maxBin; b++) {
        var lin = Math.sqrt(re[b] * re[b] + im[b] * im[b]);
        var m = Math.log(1 + 1000 * lin);
        cur[b] = m; curLin[b] = lin;
        var dl = lin - prevLin[b];
        if (dl > 0) { if (b <= bassBin) kb += dl; else if (b >= midLo && b <= midHi) km += dl; }
        var d = m - prev[b];
        if (d > 0) { sf += d; if (b <= bassBin) sb += d; }
      }
      flux[f] = sf; bass[f] = sb; kickB[f] = kb; mid[f] = km;
      var t = prev; prev = cur; cur = t;
      t = prevLin; prevLin = curLin; curLin = t;
    }
    flux[0] = 0; bass[0] = 0; mid[0] = 0; kickB[0] = 0;
    return { fps: sr / hop, latency: LATENCY * FRAME / sr, flux: normalize(flux), bass: normalize(bass), rawBass: kickB, rawMid: mid, rms: rms };
  }

  /** Lokalen Mittelwert abziehen, halbwellen-gleichrichten, auf Std 1 normieren. */
  function normalize(x) {
    var n = x.length, out = new Float32Array(n), W = 15, sum = 0, i;
    var pre = new Float64Array(n + 1);
    for (i = 0; i < n; i++) pre[i + 1] = pre[i] + x[i];
    for (i = 0; i < n; i++) {
      var a = Math.max(0, i - W), b = Math.min(n, i + W + 1);
      var v = x[i] - (pre[b] - pre[a]) / (b - a);
      out[i] = v > 0 ? v : 0;
      sum += out[i] * out[i];
    }
    var sd = Math.sqrt(sum / Math.max(1, n)) || 1;
    for (i = 0; i < n; i++) out[i] /= sd;
    return out;
  }

  /** Beat-Periode in Frames (Autokorrelation, log-Gauss-Prior um 120 BPM). */
  function estimatePeriod(env, fps, opts) {
    // Für Musikvideo-Schnitt ist 60–160 das sinnvolle Raster: DnB (174) wird als 87 gezählt,
    // Hi-Hat-Achtel nicht als doppeltes Tempo. Korrektur jederzeit per ½× / 2× im Panel.
    var minBpm = opts.minBpm || 60, maxBpm = opts.maxBpm || 160;
    var minLag = Math.floor(fps * 60 / maxBpm), maxLag = Math.ceil(fps * 60 / minBpm);
    var n = env.length, best = -1, bestLag = Math.round(fps / 2), ac = [];
    for (var lag = minLag; lag <= 2 * maxLag + 2 && lag < n; lag++) {
      var s = 0;
      for (var i = lag; i < n; i++) s += env[i] * env[i - lag];
      ac[lag] = s / (n - lag);
    }
    var center = fps * 60 / (opts.preferBpm || 110);
    for (lag = minLag + 1; lag <= maxLag; lag++) {
      var oct = Math.log(lag / center) / Math.LN2;
      // Harmonische: ein echter Beat wiederholt sich auch beim doppelten Lag (halbe Takte)
      var harm = ac[lag] + 0.5 * (ac[2 * lag] || 0);
      var score = harm * Math.exp(-0.5 * oct * oct / 0.8);
      if (score > best) { best = score; bestLag = lag; }
    }
    var y0 = ac[bestLag - 1], y1 = ac[bestLag], y2 = ac[bestLag + 1];
    var den = y0 - 2 * y1 + y2;
    var off = den !== 0 ? 0.5 * (y0 - y2) / den : 0;
    if (!(Math.abs(off) < 1)) off = 0;
    return bestLag + off;
  }

  /** Dynamische Programmierung: optimale Beat-Kette bei fester Periode P. */
  function trackBeats(env, P, tightness) {
    var n = env.length, score = new Float64Array(n), back = new Int32Array(n);
    tightness = tightness || 100;
    var lo = Math.round(P / 2), hi = Math.round(2 * P);
    for (var t = 0; t < n; t++) {
      var best = -Infinity, arg = -1;
      for (var tau = t - hi; tau <= t - lo; tau++) {
        if (tau < 0) continue;
        var l = Math.log((t - tau) / P);
        var s = score[tau] - tightness * l * l;
        if (s > best) { best = s; arg = tau; }
      }
      score[t] = env[t] + (arg >= 0 ? best : 0);
      back[t] = arg;
    }
    var end = n - 1, bestEnd = -Infinity;
    for (t = Math.max(0, n - Math.round(P)); t < n; t++) if (score[t] > bestEnd) { bestEnd = score[t]; end = t; }
    var beats = [];
    for (t = end; t >= 0; t = back[t]) beats.push(t);
    beats.reverse();
    return beats;
  }

  function sampleEnv(env, frame) {
    var a = 0;
    for (var k = -2; k <= 2; k++) {
      var i = frame + k;
      if (i >= 0 && i < env.length && env[i] > a) a = env[i];
    }
    return a;
  }

  /** Downbeat-Phase 0..3: Phase mit stärksten Bass-Onsets. */
  function downbeatPhase(beatFrames, env) {
    var best = -1, phase = 0;
    for (var p = 0; p < 4; p++) {
      var s = 0, c = 0;
      for (var i = p; i < beatFrames.length; i += 4) { s += sampleEnv(env.bass, beatFrames[i]) + 0.3 * sampleEnv(env.flux, beatFrames[i]); c++; }
      s /= Math.max(1, c);
      if (s > best) { best = s; phase = p; }
    }
    return phase;
  }

  /** Energie pro Beat-Intervall, perzentil-normalisiert (0..1) und über 1 Takt geglättet. */
  function beatEnergy(beatFrames, env) {
    var n = beatFrames.length, raw = [], i;
    for (i = 0; i < n; i++) {
      var a = beatFrames[i], b = i + 1 < n ? beatFrames[i + 1] : Math.min(env.rms.length, a + 50), s = 0, c = 0;
      for (var f = a; f < b; f++) { s += env.rms[f] * env.rms[f]; c++; }
      raw.push(Math.sqrt(s / Math.max(1, c)));
    }
    var sorted = raw.slice().sort(function (x, y) { return x - y; });
    var rank = raw.map(function (v) {
      var lo = 0, hi = sorted.length;
      while (lo < hi) { var m = (lo + hi) >> 1; if (sorted[m] < v) lo = m + 1; else hi = m; }
      return sorted.length > 1 ? lo / (sorted.length - 1) : 0.5;
    });
    var out = [];
    for (i = 0; i < n; i++) {
      var s2 = 0, c2 = 0;
      for (var k = i - 2; k <= i + 2; k++) if (k >= 0 && k < n) { s2 += rank[k]; c2++; }
      out.push(s2 / c2);
    }
    return out;
  }

  function pct(arr, q) {
    var a = arr.slice().sort(function (x, y) { return x - y; });
    return a.length ? a[Math.min(a.length - 1, Math.floor(q * a.length))] || 1e-6 : 1;
  }

  /**
   * Kick- und Snare/Clap-Treffer auf Beats und Achteln ("und") – mögliche Schnittpunkte.
   * @returns [{t, type:'kick'|'snare', strength 0..~1.5, off: bool (Achtel zwischen den Beats)}]
   */
  function detectHits(beatFrames, env, offsetSec) {
    var pos = [], i;
    for (i = 0; i < beatFrames.length; i++) {
      pos.push({ f: beatFrames[i], off: false });
      if (i + 1 < beatFrames.length) pos.push({ f: Math.round((beatFrames[i] + beatFrames[i + 1]) / 2), off: true });
    }
    var kv = [], sv = [];
    // rohe (nicht lokal normierte) Bandflüsse: sonst wirkt jedes leise Ereignis wie ein Treffer
    pos.forEach(function (p) { p.k = sampleEnv(env.rawBass, p.f); p.s = sampleEnv(env.rawMid, p.f); kv.push(p.k); sv.push(p.s); });
    var kRef = pct(kv, 0.9), sRef = pct(sv, 0.9), hits = [];
    pos.forEach(function (p) {
      var kn = p.k / kRef, sn = p.s / sRef;
      var kick = kn > 0.45 && kn >= 0.7 * sn;
      var strength = kick ? kn : sn;
      if (strength < 0.4) return;
      hits.push({ t: p.f / env.fps + env.latency + offsetSec, type: kick ? 'kick' : 'snare', strength: Math.round(strength * 100) / 100, off: p.off });
    });
    return hits;
  }

  function finish(env, beatFrames, offsetSec) {
    var phase = downbeatPhase(beatFrames, env);
    var beats = beatFrames.map(function (f) { return f / env.fps + env.latency + offsetSec; });
    var periods = [];
    for (var i = 1; i < beats.length; i++) periods.push(beats[i] - beats[i - 1]);
    periods.sort(function (a, b) { return a - b; });
    var med = periods.length ? periods[periods.length >> 1] : 0.5;
    return {
      bpm: Math.round(600 / med) / 10,
      beats: beats,
      downbeatPhase: phase,
      energy: beatEnergy(beatFrames, env),
      hits: detectHits(beatFrames, env, offsetSec),
      _env: env, _frames: beatFrames, _offset: offsetSec
    };
  }

  /**
   * Hauptfunktion.
   * @param {Float32Array} samples Mono-Samples
   * @param {number} sr Samplerate
   * @param {object} [opts] {minBpm, maxBpm, preferBpm, offsetSec}
   * @returns {{bpm, beats:number[], downbeatPhase, energy:number[]}}
   */
  function analyze(samples, sr, opts) {
    opts = opts || {};
    var env = onsetEnvelope(samples, sr);
    // Für das Tempo zählen Kick/Bass doppelt – sonst gewinnen oft Hi-Hat-Achtel (doppeltes Tempo)
    var tempoEnv = new Float32Array(env.flux.length);
    for (var i = 0; i < tempoEnv.length; i++) tempoEnv[i] = env.flux[i] + env.bass[i];
    var P = estimatePeriod(tempoEnv, env.fps, opts);
    return finish(env, trackBeats(env.flux, P), opts.offsetSec || 0);
  }

  /** Doppeltes / halbes Tempo korrigieren (factor 2 oder 0.5). */
  function regrid(result, factor) {
    var fr = result._frames, out = [], i;
    if (factor === 2) {
      for (i = 0; i < fr.length; i++) {
        out.push(fr[i]);
        if (i + 1 < fr.length) out.push(Math.round((fr[i] + fr[i + 1]) / 2));
      }
    } else {
      var keep = result.downbeatPhase % 2;
      for (i = 0; i < fr.length; i++) if (i % 2 === keep) out.push(fr[i]);
    }
    return finish(result._env, out, result._offset);
  }

  /** Mono-Mix eines Web-Audio-AudioBuffers. */
  function monoFromAudioBuffer(buf) {
    var n = buf.length, ch = buf.numberOfChannels, out = new Float32Array(n);
    for (var c = 0; c < ch; c++) {
      var d = buf.getChannelData(c);
      for (var i = 0; i < n; i++) out[i] += d[i] / ch;
    }
    return out;
  }

  return { analyze: analyze, regrid: regrid, monoFromAudioBuffer: monoFromAudioBuffer, _fft: fft };
});
