# Research: Was ein Musikvideo-Schnitt-Tool für Premiere können sollte

Stand: November 2026

## 1. Wie Musikvideos in der Praxis geschnitten werden

| Schritt | Was Editor:innen machen | Was davon automatisierbar ist |
|---|---|---|
| Sync | Alle Performance-Takes per Audio-Waveform auf den Song syncen (Multicam oder gestapelt V1…Vn) | Premiere kann das schon (Synchronisieren / Multicam). **Voraussetzung** für unser Tool |
| Beat-Raster | Marker auf Beats/Takte setzen (oft per Hand, „M“ im Takt tippen) | ✅ Beat- + Downbeat-Erkennung |
| Rohschnitt | Auf Beats zwischen Takes wechseln, Hook schneller, Strophe ruhiger | ✅ energieabhängiges Schnitt-Tempo |
| B-Roll | Slow-Mo-B-Roll in ruhigere Stellen oder Übergänge, meist taktweise | ✅ taktweise Platzierung, Slow-Mo via Conform |
| Lip-Sync-Check | Shots, in denen gesungen wird, müssen synchron bleiben | ✅ gesyncte Clips werden nie verschoben, nur ausgeschnitten |
| Feinschnitt | „Bester Take“, Ausdruck, Fokus, Fehler raus | ❌ bleibt Handarbeit → Tool liefert einen **Rohschnitt**, keinen fertigen Film |

**Regeln, die sich in Tutorials und Profi-Workflows wiederholen:**
- Schnitte auf **die Eins** (Downbeat) oder auf Kick/Snare wirken am stärksten. Abschnittswechsel (Strophe → Hook) **immer** mit Schnitt markieren.
- **Nicht auf jeden Beat schneiden**: Das wirkt schnell hektisch. Das Tempo folgt der Energie: Strophe 1–2 Takte, Pre-Hook 1 Takt, Hook ½ Takt bis 1 Beat.
- **Kein Jump-Cut** auf dieselbe Kamera direkt hintereinander, Takes abwechselnd durchrotieren.
- **Slow-Mo-B-Roll** sauber: in 50/60 fps (oder 100/120) drehen und auf 25/24 fps *conformen* (Footage interpretieren). Kein Frame-Blending, echte Zeitlupe. 25-fps-Material langsamer machen sieht ruckelig aus.
- B-Roll dosieren: typisch 15–30 % Anteil, nie zwei B-Rolls direkt hintereinander, in der Hook eher Performance.
- Mindestlänge pro Shot ca. 0,3–0,5 s, sonst nimmt das Auge den Shot nicht wahr.

## 2. Was es schon gibt

- **Premiere selbst:** kein Beat-Editing. Remix/Auto-Reframe/Szenenerkennung helfen nicht beim Musik-Schnitt.
- **BeatEdit (Plugin):** setzt Beat-Marker. Danach muss man mit „Automatisch in Sequenz umwandeln“ selbst weiterarbeiten. Gilt als teuer und umständlich.
- **AutoCut „Auto Edit Clip“:** schneidet gestapelte Shots auf den Beat, als Premium-Abo.
- **Selects u. ä.:** Standalone-Apps für den Pre-Edit, also außerhalb von Premiere.

**Lücke:** Kein Tool kombiniert *gesyncte Performance-Takes + energieabhängiges Tempo + Slow-Mo-B-Roll* mit einem Knopf. Genau das bauen wir.

## 3. Technische Entscheidungen

| Frage | Entscheidung | Warum |
|---|---|---|
| Plugin-Technik | **CEP-Panel (HTML/JS) + ExtendScript** | UXP für Premiere ist neu und hat Lücken (z. B. Time-Remapping nicht skriptbar). CEP/ExtendScript läuft weiter, Adobe hat **kein End-of-Life-Datum** genannt. Die Logik (beat.js / planner.js) ist host-unabhängig und kann später nach UXP umziehen. |
| Beat-Analyse | **Im Panel selbst** (Web Audio decode + eigener Algorithmus), keine Cloud, kein Python | Ein Klick, offline, ca. 1 s pro Song. Algorithmus: Spectral-Flux-Onsets → Tempo per Autokorrelation → Beat-Tracking per dynamischer Programmierung (Ellis 2007) → Downbeat über Bass-Onsets |
| Slow-Mo | **Conform** (`setOverrideFrameRate`) statt Speed-Effekt | Echte Zeitlupe ohne Ruckeln. Time-Remap/Speed ist per Skript unzuverlässig bzw. gar nicht erreichbar |
| Schnitt | Auf einer **Kopie** der Sync-Sequenz: Rasierklinge (QE-DOM) + Entfernen | Sync bleibt garantiert erhalten (nichts wird verschoben), Original unangetastet, beliebig oft neu generierbar |
| Variation | Seed + „🎲 Neu würfeln“ | Mehrere Varianten in Sekunden vergleichen |

**Bekannte Grenzen von ExtendScript / QE:**
- `qe`-DOM (Rasierklinge) ist inoffiziell, funktioniert aber seit Jahren in allen Versionen.
- Conform ändert den Clip im ganzen Projekt (wie „Footage interpretieren“ von Hand). Rückgängig: Clip-Rechtsklick → Ändern → Footage interpretieren → „Framerate aus Datei verwenden“.
- Sehr viele Schnitte (> 1000) brauchen ein paar Sekunden.

## 4. Feature-Roadmap (Vorschlag)

**v0.1 (jetzt gebaut)**
- Beat + Downbeat + Energie-Analyse, ½×/2×-Korrektur, Takt-Marker
- Generieren: energieabhängiger Rohschnitt über alle gesyncten Spuren
- Slow-Mo-B-Roll aus einem Bin, taktweise, Anteil einstellbar
- Vorschau-Leiste, Neu würfeln, Original bleibt unberührt

**v0.2 – Ideen mit hohem Nutzen**
- **Favoriten-Spur / Gewichtung** (z. B. Haupt-Take öfter, Close-up in der Hook)
- **„Gesang aktiv“-Erkennung**: Lip-Sync-Shots bevorzugen, wenn gesungen wird (Vocal-Energie aus dem Song)
- **Sections manuell setzen** über Marker (z. B. „Hook“), statt nur automatisch
- **B-Roll-Tags** über Bin-Unterordner (z. B. „Hook-B-Roll“, „Intro-B-Roll“)
- **Clip-Bewertung**: unscharfe/verwackelte Stellen meiden (Bildanalyse)
- Übergänge/Flashes auf Abschnittswechseln (Adjustment-Layer, Speed-Ramps)

**v1.0**
- UXP-Version, sobald Adobe die nötigen APIs liefert. Signiertes ZXP für die einfache Installation.

## Quellen
- [CEP to UXP: What Developers Need to Know](https://forums.creativeclouddeveloper.com/t/cep-to-uxp-what-developers-need-to-know/12189)
- [UXP API parity + current ExtendScript support status](https://forums.creativeclouddeveloper.com/t/uxp-api-parity-for-mogrt-parameter-control-current-extendscript-support-status/12131)
- [Time Remapping per Scripting nicht erreichbar (26.3)](https://forums.creativeclouddeveloper.com/t/time-remapping-component-is-completely-inaccessible-via-scripting-extendscript-and-uxp-premierepro-api-in-premiere-pro-26-3-0/12026)
- [Premiere Pro UXP Migration Update for Extensibility Partners](https://www.adobevideopartner.com/customer-stories/extensibility-update/)
- [Auto-Edit Music Video in Premiere (AutoCut)](https://www.blinkl.io/en/blogs/auto-edit-music-video-premiere-pro/)
- [BeatEdit Premiere Pro](https://filmora.wondershare.de/ai-efficiency/beatedit-premiere-pro.html)
- D. Ellis, „Beat Tracking by Dynamic Programming“, J. New Music Research, 2007
