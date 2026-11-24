# CULT MV Cutter

Premiere-Pro-Panel für Musikvideos: **Beat analysieren → Generieren**. Das Panel schneidet deine gesyncten Performance-Takes automatisch auf den Beat und blendet B-Roll in Slow-Mo ein.

![Panel](docs/panel-demo.png)

📄 **Anleitung als PDF (Installation + Bedienung):** [`docs/CULT-MV-Cutter-Anleitung.pdf`](docs/CULT-MV-Cutter-Anleitung.pdf)

## So funktioniert's

1. **Sync-Sequenz vorbereiten** (wie gewohnt)
   - Song auf eine Audiospur (z. B. A1)
   - Alle Performance-Takes gesynct **übereinander** (V1, V2, V3 …)
   - Alle B-Rolls in **einen Bin** (z. B. `B-Roll`). Unterordner werden mitgenommen, gesetzte In/Out-Punkte respektiert.
2. Panel öffnen: **Fenster → Erweiterungen → CULT MV Cutter**
3. **🎵 Beat analysieren**: BPM erscheint. Falls das Tempo doppelt/halb erkannt wird: **½× / 2×**.
4. Stil einstellen: Schnitt-Tempo (*Auto* folgt der Song-Energie), B-Roll-Anteil, B-Roll-Länge.
5. Vorschau-Leiste checken. Gefällt nicht? **🎲 Neu würfeln**.
6. **⚡ Generieren**: Es entsteht eine neue Sequenz `… – MV Cut 01`. Deine Sync-Sequenz bleibt unverändert.

**Was beim Generieren passiert:**
- Schnitte liegen immer auf Beats. Bei Abschnittswechseln (Strophe → Hook) wird auf der Eins geschnitten.
- In ruhigen Parts wird alle 1–2 Takte geschnitten, in der Hook alle 2 Beats (oder jeden Beat).
- **Groove-Variation:** Die Analyse erkennt Kick und Snare/Clap, auch auf dem „und“. Je nach Regler wandern Schnitte vom Raster auf diese Treffer, bevorzugt abwechselnd Kick ↔ Snare. So wird nicht immer auf der Eins geschnitten. Abschnittswechsel bleiben auf der Eins.
- Die Spur wechselt bei jedem Schnitt, ohne dieselbe Kamera zweimal hintereinander.
- B-Roll kommt taktweise, bevorzugt in mittleren/ruhigen Passagen, nie zwei direkt hintereinander, und immer eine andere Stelle des Clips.
- **Slow-Mo:** High-FPS-Clips (≥ 1,5 × Sequenz-FPS, z. B. 50/60 fps in 25er-Sequenz) werden auf Sequenz-FPS *conformed*, also echte Zeitlupe ohne Ruckeln. Das wirkt wie „Footage interpretieren“ im ganzen Projekt.
- Kamera-Ton wird entfernt, nur der Song bleibt (abschaltbar unter *Mehr*).
- Optional werden Takt-Marker gesetzt.

## Nachbearbeiten: Clips raus, Lücken füllen

1. Generierten Schnitt (`… – MV Cut 01`) in der Timeline öffnen. Das Panel merkt sich, zu welcher Sync-Sequenz er gehört.
2. Optional **⇊ Alles auf eine Spur**: Alle Performance- und B-Roll-Clips landen auf der untersten Spur. So kannst du Stellen einfacher markieren und löschen. *Effekte auf einzelnen Clips gehen dabei verloren*, deshalb Grading besser per Einstellungsebene.
3. Clips löschen, die dir nicht gefallen (einfach Entf, **ohne** Ripple, damit Lücken bleiben).
4. Unter **Lücken füllen mit** wählen und **🩹 Fill Gaps** klicken:
   - **Sync A-Roll**: lippensynchron aus der Sync-Sequenz, auf den Beat geschnitten, andere Kamera als davor
   - **B-Roll**: Slow-Mo aus dem B-Roll-Bin, 1 oder 2 Takte (Einstellung „B-Roll-Länge“)
   - **Mix**: beides gemischt

Fill Gaps schneidet die Lücken mit denselben Regeln wie *Generieren* (Tempo, kürzester Schnitt). Mit 🎲 bekommst du eine andere Variante. Der Song wird dabei nie überschrieben.

## Installation

Voraussetzung: Premiere Pro 2022 (22.0) oder neuer, macOS oder Windows.

- **macOS:** `install/install-mac.sh` im Terminal ausführen
- **Windows:** `install/install-win.cmd` doppelklicken

Danach Premiere neu starten. Die Skripte kopieren `extension/` in den CEP-Ordner und erlauben unsignierte Panels (`PlayerDebugMode`).

Debuggen: Panel offen lassen und im Chrome `http://localhost:8088` öffnen.

## Ausprobieren ohne Premiere

`extension/index.html` im Browser öffnen. Das Panel startet dann im Demo-Modus mit Fake-Sequenz und Test-Song.

## Entwicklung

```
extension/
  CSXS/manifest.xml   CEP-Manifest (PPRO 22+)
  index.html, css/    Panel-UI
  js/beat.js          Beat-/Downbeat-/Energie-Analyse (host-unabhängig)
  js/planner.js       Schnittplan-„Regisseur“ (host-unabhängig, deterministisch per Seed)
  js/bridge.js        Panel ⇄ Premiere (evalScript) + Demo-Modus
  js/main.js          UI-Logik
  jsx/host.jsx        ExtendScript: Sequenz lesen, Conform, Kopie + Rasierklinge + B-Roll
docs/RESEARCH.md      Research: Workflow, Tools am Markt, Technik-Entscheidungen, Roadmap
tests/                npm test  (Node ≥ 18, keine Abhängigkeiten)
```

## Bekannte Grenzen (v0.1)

- In Premiere selbst noch nicht getestet, nur Logik-Tests und der Demo-Modus im Browser. Bitte erst an einer Projektkopie ausprobieren.
- Song-Datei muss WAV/MP3/AAC/M4A sein (Video-Container wie .mov ggf. vorher als WAV exportieren).
- 4/4-Takt wird angenommen.
- Rasierklinge über das inoffizielle QE-DOM. Läuft seit Jahren stabil, ist aber nicht offiziell dokumentiert.
