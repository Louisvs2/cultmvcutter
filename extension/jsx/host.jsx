/*
 * host.jsx – Premiere-Pro-Seite von CULT MV Cutter (ExtendScript, ES3!)
 *
 * Alle Funktionen geben einen JSON-String zurück: {ok:true, ...} oder {ok:false, error:"..."}.
 * Die Original-Sequenz wird nie verändert: "Generieren" arbeitet auf einer Kopie.
 */

var MVC_TICKS = 254016000000;

/* ---------- Mini-JSON (ExtendScript hat kein natives JSON) ---------- */
function mvc_q(s) {
    return '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')
        .replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t') + '"';
}
function mvc_json(v) {
    if (v === null || v === undefined) return 'null';
    var t = typeof v;
    if (t === 'number') return isFinite(v) ? String(v) : 'null';
    if (t === 'boolean') return v ? 'true' : 'false';
    if (t === 'string') return mvc_q(v);
    var i, out = [];
    if (v instanceof Array) {
        for (i = 0; i < v.length; i++) out.push(mvc_json(v[i]));
        return '[' + out.join(',') + ']';
    }
    for (var k in v) if (v.hasOwnProperty(k)) out.push(mvc_q(k) + ':' + mvc_json(v[k]));
    return '{' + out.join(',') + '}';
}
function mvc_parse(s) { return eval('(' + s + ')'); }
function mvc_err(e) { return mvc_json({ ok: false, error: String(e && e.message ? e.message + (e.line ? ' (Zeile ' + e.line + ')' : '') : e) }); }

/* ---------- Helfer ---------- */
function mvc_fps(seq) {
    return MVC_TICKS / Number(seq.timebase);
}
function mvc_frameTicks(seq, sec) {
    var fr = Math.round(sec * mvc_fps(seq));
    return String(fr * Number(seq.timebase));
}
function mvc_tc(seq, sec) {
    var t = new Time();
    t.ticks = mvc_frameTicks(seq, sec);
    var st = seq.getSettings();
    return t.getFormatted(st.videoFrameRate, st.videoDisplayFormat);
}
function mvc_findSeqById(id) {
    for (var i = 0; i < app.project.sequences.numSequences; i++) {
        if (app.project.sequences[i].sequenceID === id) return app.project.sequences[i];
    }
    return null;
}
function mvc_walkBins(item, path, out) {
    for (var i = 0; i < item.children.numItems; i++) {
        var c = item.children[i];
        if (c.type === ProjectItemType.BIN) {
            var p = path ? path + ' / ' + c.name : c.name;
            out.push({ path: p, item: c });
            mvc_walkBins(c, p, out);
        }
    }
    return out;
}
function mvc_binByPath(path) {
    var bins = mvc_walkBins(app.project.rootItem, '', []);
    for (var i = 0; i < bins.length; i++) if (bins[i].path === path) return bins[i].item;
    return null;
}
function mvc_clipsInBin(bin, out) {
    for (var i = 0; i < bin.children.numItems; i++) {
        var c = bin.children[i];
        if (c.type === ProjectItemType.CLIP) out.push(c);
        else if (c.type === ProjectItemType.BIN) mvc_clipsInBin(c, out);
    }
    return out;
}
function mvc_findItemByNodeId(item, id) {
    for (var i = 0; i < item.children.numItems; i++) {
        var c = item.children[i];
        if (c.nodeId === id) return c;
        if (c.type === ProjectItemType.BIN) {
            var r = mvc_findItemByNodeId(c, id);
            if (r) return r;
        }
    }
    return null;
}

/* ---------- 1. Sequenz einlesen ---------- */
function mvc_getInfo() {
    try {
        var seq = app.project.activeSequence;
        if (!seq) return mvc_json({ ok: false, error: 'Keine aktive Sequenz. Öffne deine Sync-Sequenz in der Timeline.' });
        var info = { ok: true, seq: { name: seq.name, id: seq.sequenceID, fps: mvc_fps(seq), end: Number(seq.end) / MVC_TICKS }, video: [], audio: [], bins: [] };
        var i, j, tr, c;
        for (i = 0; i < seq.videoTracks.numTracks; i++) {
            tr = seq.videoTracks[i];
            var vt = { index: i, name: tr.name || ('V' + (i + 1)), clips: [] };
            for (j = 0; j < tr.clips.numItems; j++) {
                c = tr.clips[j];
                vt.clips.push({ name: c.name, start: c.start.seconds, end: c.end.seconds });
            }
            info.video.push(vt);
        }
        for (i = 0; i < seq.audioTracks.numTracks; i++) {
            tr = seq.audioTracks[i];
            var at = { index: i, name: tr.name || ('A' + (i + 1)), clips: [] };
            for (j = 0; j < tr.clips.numItems; j++) {
                c = tr.clips[j];
                var path = '';
                try { path = c.projectItem.getMediaPath(); } catch (e1) {}
                at.clips.push({ name: c.name, start: c.start.seconds, end: c.end.seconds, inPoint: c.inPoint.seconds, path: path });
            }
            info.audio.push(at);
        }
        var bins = mvc_walkBins(app.project.rootItem, '', []);
        for (i = 0; i < bins.length; i++) info.bins.push(bins[i].path);
        return mvc_json(info);
    } catch (e) { return mvc_err(e); }
}

/* ---------- 2. B-Roll vorbereiten (Slow-Mo per Conform) ---------- */
function mvc_prepareBroll(binPath, conform, seqFps, minFactor) {
    try {
        var bin = mvc_binByPath(binPath);
        if (!bin) return mvc_json({ ok: false, error: 'Bin "' + binPath + '" nicht gefunden.' });
        var clips = mvc_clipsInBin(bin, []), out = [], conformed = 0;
        for (var i = 0; i < clips.length; i++) {
            var it = clips[i];
            var interp = null, fps = 0;
            try { interp = it.getFootageInterpretation(); fps = interp ? interp.frameRate : 0; } catch (e1) {}
            if (!fps) continue;                         // Stills / Sequenzen / reines Audio überspringen
            var slow = fps / seqFps;
            if (conform && slow >= minFactor) {
                try { it.setOverrideFrameRate(seqFps); conformed++; } catch (e2) {}
            } else if (!conform) {
                slow = 1;
            }
            var inP = it.getInPoint(1).seconds, outP = it.getOutPoint(1).seconds;
            out.push({ id: it.nodeId, name: it.name, fps: fps, slow: Math.round(slow * 100) / 100, inPoint: inP, outPoint: outP });
        }
        return mvc_json({ ok: true, clips: out, conformed: conformed });
    } catch (e) { return mvc_err(e); }
}

/* ---------- 3. Schnittplan anwenden ---------- */
function mvc_apply(planStr) {
    try {
        var P = mvc_parse(planStr);
        var src = mvc_findSeqById(P.seqId);
        if (!src) return mvc_json({ ok: false, error: 'Sync-Sequenz nicht gefunden.' });
        app.enableQE();

        // Kopie anlegen (Original bleibt unangetastet)
        var before = {};
        for (var i = 0; i < app.project.sequences.numSequences; i++) before[app.project.sequences[i].sequenceID] = true;
        src.clone();
        var seq = null;
        for (i = 0; i < app.project.sequences.numSequences; i++) {
            if (!before[app.project.sequences[i].sequenceID]) { seq = app.project.sequences[i]; break; }
        }
        if (!seq) return mvc_json({ ok: false, error: 'Sequenz konnte nicht kopiert werden.' });
        seq.name = P.newName;
        app.project.openSequence(seq.sequenceID);
        app.project.activeSequence = seq;
        var qseq = qe.project.getActiveSequence();

        var segs = P.segments, perf = P.perfTracks, songTrack = P.songTrack;
        var segAt = function (t) {
            var lo = 0, hi = segs.length - 1;
            if (t < segs[0].start || t > segs[hi].end) return null;
            while (lo < hi) { var m = (lo + hi + 1) >> 1; if (segs[m].start <= t) lo = m; else hi = m - 1; }
            return segs[lo];
        };

        // a) Performance-Spuren nur dort schneiden, wo die Spur ins Bild kommt / es verlässt
        var razors = 0, k, s, ti;
        for (k = 0; k < perf.length; k++) {
            ti = perf[k];
            var qtr = qseq.getVideoTrackAt(ti);
            var cutsHere = [P.songStart, P.songEnd];
            for (s = 1; s < segs.length; s++) {
                if ((segs[s - 1].type === 'perf' && segs[s - 1].track === ti) || (segs[s].type === 'perf' && segs[s].track === ti)) cutsHere.push(segs[s].start);
            }
            for (var c = 0; c < cutsHere.length; c++) { qtr.razor(mvc_tc(seq, cutsHere[c])); razors++; }
        }

        // b) alles entfernen, was nicht dran ist
        var removed = 0;
        for (k = 0; k < perf.length; k++) {
            ti = perf[k];
            var tr = seq.videoTracks[ti];
            for (var j = tr.clips.numItems - 1; j >= 0; j--) {
                var it = tr.clips[j];
                var mid = (it.start.seconds + it.end.seconds) / 2;
                var sg = segAt(mid);
                if (!sg || sg.type !== 'perf' || sg.track !== ti) { it.remove(false, false); removed++; }
            }
        }

        // c) B-Roll platzieren (Spur, deren Audio-Partner nicht die Song-Spur ist)
        var target = -1;
        for (k = 0; k < perf.length; k++) if (perf[k] !== songTrack) { target = perf[k]; break; }
        if (target < 0) for (k = 0; k < seq.videoTracks.numTracks; k++) if (k !== songTrack) { target = k; break; }
        var placed = 0, warn = [];
        if (target >= 0) {
            var vtr = seq.videoTracks[target];
            for (s = 0; s < segs.length; s++) {
                var b = segs[s];
                if (b.type !== 'broll' || !b.clipId) continue;
                var pi = mvc_findItemByNodeId(app.project.rootItem, b.clipId);
                if (!pi) { warn.push('B-Roll fehlt: ' + b.clipName); continue; }
                var oIn = pi.getInPoint(4).seconds, oOut = pi.getOutPoint(4).seconds;
                var dur = b.end - b.start;
                pi.setInPoint(b.srcIn, 4);
                pi.setOutPoint(b.srcIn + dur, 4);
                vtr.overwriteClip(pi, b.start);
                pi.setInPoint(oIn, 4);
                pi.setOutPoint(oOut, 4);
                placed++;
            }
        } else warn.push('Keine Spur für B-Roll frei.');

        // d) Ton aufräumen: nur der Song bleibt
        var audioRemoved = 0;
        for (k = 0; k < seq.audioTracks.numTracks; k++) {
            if (k === songTrack) continue;
            var atr = seq.audioTracks[k];
            for (j = atr.clips.numItems - 1; j >= 0; j--) {
                var ac = atr.clips[j];
                var isBroll = false;
                try { for (s = 0; s < segs.length; s++) if (segs[s].clipId && ac.projectItem.nodeId === segs[s].clipId) { isBroll = true; break; } } catch (e3) {}
                if (P.removeCamAudio || isBroll) { ac.remove(false, false); audioRemoved++; }
            }
        }

        // e) Marker auf jede Eins (optional)
        var markers = 0;
        if (P.markers && P.markers.length) {
            for (k = 0; k < P.markers.length; k++) {
                var m = seq.markers.createMarker(P.markers[k].t);
                m.name = P.markers[k].name;
                try { m.setColorByIndex(P.markers[k].color); } catch (e4) {}
                markers++;
            }
        }

        return mvc_json({ ok: true, name: seq.name, razors: razors, removed: removed, broll: placed, audioRemoved: audioRemoved, markers: markers, warnings: warn });
    } catch (e) { return mvc_err(e); }
}

/* ---------- Beat-Marker in die aktive Sequenz (ohne Schnitt) ---------- */
function mvc_addMarkers(listStr) {
    try {
        var seq = app.project.activeSequence;
        if (!seq) return mvc_json({ ok: false, error: 'Keine aktive Sequenz.' });
        var L = mvc_parse(listStr);
        for (var i = 0; i < L.length; i++) {
            var m = seq.markers.createMarker(L[i].t);
            m.name = L[i].name;
            try { m.setColorByIndex(L[i].color); } catch (e1) {}
        }
        return mvc_json({ ok: true, count: L.length });
    } catch (e) { return mvc_err(e); }
}
