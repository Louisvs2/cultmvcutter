/*
 * bridge.js – Verbindung Panel ⇄ Premiere (statt der großen CSInterface.js reicht evalScript).
 * Außerhalb von Premiere (normaler Browser) läuft ein Demo-Modus mit Fake-Daten.
 */
(function (root) {
  var cep = root.__adobe_cep__;
  var nodeRequire = (root.cep_node && root.cep_node.require) || (typeof require === 'function' ? require : null);

  function call(fn, args) {
    var src = fn + '(' + (args || []).map(function (a) { return JSON.stringify(a); }).join(',') + ')';
    if (!cep) return Promise.resolve(MVDemo.call(fn, args));
    return new Promise(function (resolve) {
      cep.evalScript(src, function (res) {
        try { resolve(JSON.parse(res)); }
        catch (e) { resolve({ ok: false, error: 'Premiere antwortet nicht verständlich: ' + res }); }
      });
    });
  }

  /** Audiodatei lesen → Mono-Samples (über Node fs + Web Audio decode). */
  function decodeAudio(path) {
    if (!cep) return Promise.resolve(MVDemo.song());
    var fs = nodeRequire('fs');
    var buf = fs.readFileSync(path);
    var ab = new Uint8Array(buf).buffer;              // als Browser-ArrayBuffer kopieren
    var ctx = new OfflineAudioContext(1, 1, 22050);   // 22.05 kHz reicht für Beats und halbiert die Rechenzeit
    return ctx.decodeAudioData(ab).then(function (audio) {
      return { samples: MVBeat.monoFromAudioBuffer(audio), sr: audio.sampleRate };
    });
  }

  root.MVBridge = { call: call, decodeAudio: decodeAudio, isDemo: !cep };
})(window);

/* ---------- Demo-Modus (nur im Browser) ---------- */
var MVDemo = {
  call: function (fn, args) {
    if (fn === 'mvc_getInfo' && !args[0] && MVDemo.cut) return MVDemo.cut;
    if (fn === 'mvc_flatten') {
      var moved = 0;
      MVDemo.cut.video.forEach(function (t) { if (t.index > 0 && t.clips.length) { moved += t.clips.length; MVDemo.cut.video[0].clips = MVDemo.cut.video[0].clips.concat(t.clips); t.clips = []; } });
      return { ok: true, moved: moved, skipped: 0, target: 0 };
    }
    if (fn === 'mvc_fill') {
      var segs = JSON.parse(args[0]).segments;
      segs.forEach(function (g) { MVDemo.cut.video[g.target].clips.push({ name: 'fill', start: g.start, end: g.end }); });
      return { ok: true, placed: segs.length, warnings: [] };
    }
    if (fn === 'mvc_getInfo') {
      var cam = function (n) { return { name: 'Perf_Take' + n + '.mov', start: 0.6 * n, end: 182 - n }; };
      return { ok: true, seq: { name: 'SYNC – Song (Demo)', id: 'demo', fps: 25, end: 185 },
        video: [
          { index: 0, name: 'V1', clips: [cam(1)] }, { index: 1, name: 'V2', clips: [cam(2)] },
          { index: 2, name: 'V3', clips: [cam(3)] }, { index: 3, name: 'V4', clips: [cam(4)] },
          { index: 4, name: 'V5', clips: [] }],
        audio: [{ index: 0, name: 'A1', clips: [{ name: 'Song_Master.wav', start: 0, end: 180, inPoint: 0, path: 'demo.wav' }] }],
        bins: ['Footage', 'Footage / Performance', 'Footage / B-Roll', 'Sequenzen'] };
    }
    if (fn === 'mvc_prepareBroll') {
      var names = ['Drohne_Bruecke', 'Strasse_Nacht', 'Haende_Gitarre', 'Neon_Schild', 'Fenster_Regen', 'Auto_Fahrt'];
      return { ok: true, conformed: 4, clips: names.map(function (n, i) {
        return { id: 'b' + i, name: n + '.mp4', fps: i % 3 ? 50 : 25, slow: i % 3 ? 2 : 1, inPoint: 0, outPoint: 8 + i * 3 };
      }) };
    }
    if (fn === 'mvc_apply') {
      var p = JSON.parse(args[0]);
      // generierten Schnitt simulieren – jeder 7. Clip "gelöscht", damit es Lücken gibt
      var base = MVDemo.call('mvc_getInfo', ['demo']);
      base.seq = { name: p.newName, id: 'demo-cut', fps: 25, end: 185 };
      base.video.forEach(function (t) { t.clips = []; });
      p.segments.forEach(function (g, i) {
        if (i % 7 === 3) return;
        base.video[g.type === 'broll' ? 0 : g.track].clips.push({ name: g.type, start: g.start, end: g.end });
      });
      MVDemo.cut = base;
      return { ok: true, id: 'demo-cut', name: p.newName, razors: 0, removed: 0, broll: p.segments.filter(function (s) { return s.type === 'broll'; }).length, audioRemoved: 0, markers: p.markers.length, warnings: ['Demo-Modus: in Premiere wird jetzt die Sequenz gebaut.'] };
    }
    if (fn === 'mvc_addMarkers') return { ok: true, count: JSON.parse(args[0]).length };
    return { ok: false, error: 'unbekannt' };
  },
  song: function () {
    var sr = 22050, dur = 180, n = sr * dur, out = new Float32Array(n), bpm = 96, per = 60 / bpm, seed = 3;
    var rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647 * 2 - 1; };
    for (var b = 0; b * per + 0.25 < dur; b++) {
      var t0 = 0.25 + b * per, s0 = Math.floor(t0 * sr), rel = t0 / dur;
      var loud = rel < 0.2 ? 0.3 : rel < 0.4 ? 1 : rel < 0.6 ? 0.45 : rel < 0.85 ? 1 : 0.3;
      for (var i = 0; i < 0.2 * sr && s0 + i < n; i++) {
        var tt = i / sr;
        out[s0 + i] += loud * (b % 2 === 0 ? Math.sin(2 * Math.PI * (55 + 70 * Math.exp(-tt * 30)) * tt) * Math.exp(-tt * 12) : 0.5 * rnd() * Math.exp(-tt * 25));
      }
    }
    return new Promise(function (r) { setTimeout(function () { r({ samples: out, sr: sr }); }, 300); });
  }
};
