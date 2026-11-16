/* main.js – UI-Logik von CULT MV Cutter */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var COLORS = ['#ff3d6e', '#ffb03b', '#4fd18b', '#4fb3ff', '#b27bff', '#ff7bd5', '#7bffe9', '#d4ff4f'];

  var st = {
    info: null,          // Sequenz-Infos aus Premiere
    songs: [],           // [{track, clip}]
    perf: {},            // Spur-Index → true
    beat: null,          // Analyse-Ergebnis (Zeiten in Song-Datei)
    seed: 1 + Math.floor(Math.random() * 9999),
    pace: 'auto', bars: 1,
    plan: null
  };

  function log(msg, cls) {
    var d = document.createElement('div');
    if (cls) d.className = cls;
    d.textContent = msg;
    $('log').prepend(d);
  }
  function busy(btn, on, label) {
    if (on) { btn.dataset.label = btn.textContent; btn.textContent = label; btn.disabled = true; }
    else { btn.textContent = btn.dataset.label; btn.disabled = false; }
  }
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }

  /* ---------- 1. Sequenz ---------- */
  function song() { return st.songs[$('selSong').value | 0]; }

  function refresh() {
    return MVBridge.call('mvc_getInfo').catch(function (e) { return { ok: false, error: String(e && e.message || e) }; }).then(function (r) {
      if (!r.ok) { $('seqName').textContent = '⚠ ' + r.error; log(r.error, 'err'); return; }
      var changed = !st.info || st.info.seq.id !== r.seq.id;
      st.info = r;
      $('seqName').textContent = r.seq.name + '  ·  ' + Math.round(r.seq.fps * 100) / 100 + ' fps';

      st.songs = [];
      r.audio.forEach(function (t) { t.clips.forEach(function (c) { st.songs.push({ track: t.index, clip: c }); }); });
      st.songs.sort(function (a, b) { return (b.clip.end - b.clip.start) - (a.clip.end - a.clip.start); });
      $('selSong').innerHTML = st.songs.map(function (s, i) {
        return '<option value="' + i + '">A' + (s.track + 1) + ' · ' + esc(s.clip.name) + '</option>';
      }).join('') || '<option>– kein Audio in der Sequenz –</option>';

      var prevBin = store('mvc.bin');
      $('selBin').innerHTML = r.bins.map(function (b) { return '<option>' + esc(b) + '</option>'; }).join('') || '<option value="">– keine Bins –</option>';
      var guess = r.bins.filter(function (b) { return b === prevBin; })[0] || r.bins.filter(function (b) { return /b[\s_-]?roll/i.test(b); })[0];
      if (guess) $('selBin').value = guess;

      if (changed) { st.beat = null; $('beatInfo').hidden = true; autoPerf(); }
      renderTracks();
      update();
    });
  }

  function autoPerf() {
    st.perf = {};
    var s = song(); if (!s) return;
    var len = s.clip.end - s.clip.start;
    st.info.video.forEach(function (t) {
      var cov = 0;
      t.clips.forEach(function (c) { cov += Math.max(0, Math.min(c.end, s.clip.end) - Math.max(c.start, s.clip.start)); });
      if (cov > 0.5 * len) st.perf[t.index] = true;
    });
  }

  function renderTracks() {
    var box = $('perfTracks');
    box.innerHTML = '';
    st.info.video.forEach(function (t) {
      var el = document.createElement('span');
      var on = !!st.perf[t.index], empty = !t.clips.length;
      el.className = 'chip' + (on ? ' on' : '') + (empty ? ' empty' : '');
      el.textContent = 'V' + (t.index + 1) + (t.clips.length ? ' · ' + t.clips.length : '');
      el.title = t.clips.map(function (c) { return c.name; }).join('\n') || 'leer';
      if (on) el.style.background = COLORS[t.index % COLORS.length];
      if (!empty) el.onclick = function () { st.perf[t.index] = !st.perf[t.index]; renderTracks(); update(); };
      box.appendChild(el);
    });
  }

  /* ---------- 2. Beat ---------- */
  function beatStatus(msg, cls) {
    var el = $('beatStatus');
    el.hidden = !msg; el.textContent = msg || ''; el.className = 'status' + (cls ? ' ' + cls : '');
  }

  function analyze() {
    var btn = $('btnAnalyze');
    var fail = function (msg) { beatStatus(msg, 'err'); log(msg, 'err'); busy(btn, false); };
    beatStatus('');
    if (!st.info) { fail('Keine Sequenz geladen. Öffne deine Sync-Sequenz in der Timeline und klick oben auf „↻ Sequenz“.'); return; }
    var s = song();
    if (!s) { fail('Kein Song gefunden. Leg den Song auf eine Audiospur der aktiven Sequenz und klick „↻ Sequenz“.'); return; }
    if (!s.clip.path) { fail('Pfad der Song-Datei unbekannt (offline/verschachtelt?). Nimm den Song direkt als Datei in die Sequenz.'); return; }
    busy(btn, true, '… analysiere');
    beatStatus('Lade ' + s.clip.name + ' …');
    var t0 = Date.now();
    Promise.resolve().then(function () {
      return MVBridge.decodeAudio(s.clip.path);
    }).then(function (a) {
      beatStatus('Analysiere Beat …');
      return new Promise(function (res, rej) {
        setTimeout(function () { try { res(MVBeat.analyze(a.samples, a.sr)); } catch (e) { rej(e); } }, 30);
      });
    }).then(function (r) {
      st.beat = r;
      showBeat();
      beatStatus('');
      log('Beat: ' + r.bpm + ' BPM, ' + r.beats.length + ' Schläge (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)', 'ok');
      busy(btn, false);
      update();
    }).catch(function (e) {
      var m = (e && e.message) || String(e);
      if (/decode|Unable|EncodingError/i.test(m)) m = 'Dateiformat nicht lesbar (' + s.clip.name + '). Exportiere den Song als WAV oder MP3 und nimm den in die Sequenz.';
      else if (/ENOENT/.test(m)) m = 'Datei nicht gefunden: ' + s.clip.path;
      fail('Analyse fehlgeschlagen: ' + m);
    });
  }
  function showBeat() { $('beatInfo').hidden = false; $('bpm').textContent = st.beat.bpm; }
  function regrid(f) { if (!st.beat) return; st.beat = MVBeat.regrid(st.beat, f); showBeat(); update(); }

  /** Beat-Zeiten der Datei → Sequenzzeit (berücksichtigt In-Punkt und Position des Songs). */
  function seqBeats() {
    var s = song(), c = s.clip, b = st.beat, out = { beats: [], energy: [] }, phaseShift = null;
    for (var i = 0; i < b.beats.length; i++) {
      var t = c.start + (b.beats[i] - c.inPoint);
      if (t < c.start - 0.001 || t > c.end) continue;
      if (phaseShift === null) phaseShift = i;
      out.beats.push(t); out.energy.push(b.energy[i]);
    }
    out.downbeatPhase = (((b.downbeatPhase - (phaseShift || 0)) % 4) + 4) % 4;
    return out;
  }

  function barMarkers(sb) {
    var list = [];
    for (var i = sb.downbeatPhase, bar = 1; i < sb.beats.length; i += 4, bar++) {
      list.push({ t: sb.beats[i], name: 'Takt ' + bar, color: bar % 4 === 1 ? 1 : 0 });
    }
    return list;
  }

  /* ---------- Plan ---------- */
  function perfTracks() {
    return st.info.video.filter(function (t) { return st.perf[t.index]; }).map(function (t) {
      return { index: t.index, name: 'V' + (t.index + 1), intervals: t.clips.map(function (c) { return [c.start, c.end]; }) };
    });
  }

  function makePlan(broll) {
    var s = song(), sb = seqBeats();
    return MVPlanner.plan({
      beats: sb.beats, energy: sb.energy, downbeatPhase: sb.downbeatPhase,
      songStart: s.clip.start, songEnd: s.clip.end, fps: st.info.seq.fps,
      tracks: perfTracks(), broll: broll,
      settings: { pace: st.pace, brollShare: $('rngShare').value / 100, brollBars: st.bars, seed: st.seed, minShot: +$('rngMin').value }
    });
  }

  function update() {
    $('outShare').textContent = $('rngShare').value + ' %';
    $('outMin').textContent = (+$('rngMin').value).toFixed(1) + ' s';
    var ready = st.info && st.beat && song() && perfTracks().length;
    $('btnGenerate').disabled = !ready;
    if (!ready) { st.plan = null; draw(); return; }
    // Vorschau mit Platzhalter-B-Roll (echte Clips werden beim Generieren geladen)
    var fake = $('selBin').value ? [{ id: '?', name: 'B-Roll', inPoint: 0, outPoint: 9999 }] : [];
    st.plan = makePlan(fake);
    draw();
  }

  function draw() {
    var cv = $('cv'), dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = 74;
    cv.width = w * dpr; cv.height = h * dpr;
    var g = cv.getContext('2d');
    g.scale(dpr, dpr);
    g.clearRect(0, 0, w, h);
    $('legend').innerHTML = ''; $('stats').textContent = '';
    if (!st.plan) {
      g.fillStyle = '#555'; g.font = '11px sans-serif'; g.textAlign = 'center';
      g.fillText(st.beat ? 'Performance-Spur auswählen' : 'Erst Beat analysieren', w / 2, h / 2 + 4);
      return;
    }
    var p = st.plan, t0 = p.songStart, span = p.songEnd - p.songStart, X = function (t) { return (t - t0) / span * w; };
    // Energie-Kurve
    var sb = seqBeats();
    g.beginPath();
    sb.beats.forEach(function (t, i) { var y = 30 - sb.energy[i] * 26; if (i) g.lineTo(X(t), y); else g.moveTo(X(t), y); });
    g.strokeStyle = '#666'; g.lineWidth = 1; g.stroke();
    // Takte
    g.fillStyle = '#2a2a2a';
    for (var i = sb.downbeatPhase; i < sb.beats.length; i += 4) g.fillRect(X(sb.beats[i]), 34, 1, 4);
    // Segmente
    p.segments.forEach(function (s) {
      var x = X(s.start), ww = Math.max(1, X(s.end) - x - 1);
      if (s.type === 'broll') {
        g.fillStyle = '#f2f2f2'; g.fillRect(x, 40, ww, 30);
        g.fillStyle = '#999'; for (var k = x; k < x + ww; k += 4) g.fillRect(k, 40, 1, 30);
      } else if (s.type === 'perf') {
        g.fillStyle = COLORS[s.track % COLORS.length]; g.fillRect(x, 40, ww, 30);
      }
    });
    var used = Object.keys(p.stats.perTrack);
    $('legend').innerHTML = used.map(function (t) { return '<span><i style="background:' + COLORS[t % COLORS.length] + '"></i>V' + (+t + 1) + ' ×' + p.stats.perTrack[t] + '</span>'; }).join('') +
      (p.stats.broll ? '<span><i style="background:#f2f2f2"></i>B-Roll ×' + p.stats.broll + '</span>' : '');
    $('stats').textContent = p.stats.cuts + ' Schnitte · Ø ' + p.stats.avgShot.toFixed(2) + ' s · B-Roll ' + Math.round(p.stats.brollSec / span * 100) + ' %';
  }

  /* ---------- Generieren ---------- */
  function generate() {
    var btn = $('btnGenerate'), seq = st.info.seq, s = song(), bin = $('selBin').value;
    busy(btn, true, '… baue Schnitt');
    var prep = bin && +$('rngShare').value > 0
      ? MVBridge.call('mvc_prepareBroll', [bin, $('chkSlow').checked, seq.fps, 1.5])
      : Promise.resolve({ ok: true, clips: [], conformed: 0 });
    prep.then(function (r) {
      if (!r.ok) throw new Error(r.error);
      if (bin) store('mvc.bin', bin);
      if (r.clips.length) log(r.clips.length + ' B-Roll-Clips, ' + r.conformed + ' auf ' + Math.round(seq.fps * 100) / 100 + ' fps conformed (Slow-Mo)');
      else if (bin && +$('rngShare').value > 0) log('Im Bin "' + bin + '" keine Video-Clips gefunden.', 'err');
      var plan = makePlan(r.clips);
      st.plan = plan; draw();
      var vKey = 'mvc.v.' + seq.id, v = (+store(vKey) || 0) + 1;
      store(vKey, String(v));
      var payload = {
        seqId: seq.id, newName: seq.name + ' – MV Cut ' + (v < 10 ? '0' : '') + v,
        songStart: plan.songStart, songEnd: plan.songEnd, songTrack: s.track,
        perfTracks: perfTracks().map(function (t) { return t.index; }),
        segments: plan.segments.map(function (x) { return { start: x.start, end: x.end, type: x.type, track: x.track, clipId: x.clipId, clipName: x.clipName, srcIn: x.srcIn }; }),
        removeCamAudio: $('chkAudio').checked,
        markers: $('chkMarkers').checked ? barMarkers(seqBeats()) : []
      };
      return MVBridge.call('mvc_apply', [JSON.stringify(payload)]);
    }).then(function (r) {
      if (!r.ok) throw new Error(r.error);
      log('✔ "' + r.name + '" erstellt: ' + st.plan.stats.cuts + ' Schnitte, ' + r.broll + ' B-Rolls' + (r.warnings && r.warnings.length ? '\n' + r.warnings.join('\n') : ''), 'ok');
    }).catch(function (e) {
      log('Fehler: ' + (e && e.message || e), 'err');
    }).then(function () { busy(btn, false); });
  }

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  function segButtons(id, key, conv) {
    Array.prototype.forEach.call($(id).querySelectorAll('button'), function (b) {
      b.onclick = function () {
        Array.prototype.forEach.call($(id).querySelectorAll('button'), function (x) { x.classList.toggle('on', x === b); });
        st[key] = conv(b.dataset.v); update();
      };
    });
  }

  /* ---------- Verdrahtung ---------- */
  $('demo').hidden = !MVBridge.isDemo;
  $('btnRefresh').onclick = refresh;
  $('btnAnalyze').onclick = analyze;
  $('btnHalf').onclick = function () { regrid(0.5); };
  $('btnDouble').onclick = function () { regrid(2); };
  $('btnMarkers').onclick = function () {
    if (!st.beat) return;
    MVBridge.call('mvc_addMarkers', [JSON.stringify(barMarkers(seqBeats()))]).then(function (r) {
      log(r.ok ? r.count + ' Takt-Marker gesetzt' : r.error, r.ok ? 'ok' : 'err');
    });
  };
  $('btnDice').onclick = function () { st.seed = 1 + Math.floor(Math.random() * 99999); update(); };
  $('btnGenerate').onclick = generate;
  $('selSong').onchange = function () { st.beat = null; $('beatInfo').hidden = true; autoPerf(); renderTracks(); update(); };
  $('selBin').onchange = update;
  $('rngShare').oninput = update;
  $('rngMin').oninput = update;
  segButtons('pace', 'pace', String);
  segButtons('bars', 'bars', Number);
  window.addEventListener('resize', draw);
  refresh();
})();
