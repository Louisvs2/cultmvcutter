#!/bin/bash
# Installiert CULT MV Cutter als (unsigniertes) CEP-Panel für Premiere Pro auf macOS.
set -e
SRC="$(cd "$(dirname "$0")/../extension" && pwd)"
DEST="$HOME/Library/Application Support/Adobe/CEP/extensions/com.cult.mvcutter"
mkdir -p "$(dirname "$DEST")"
rm -rf "$DEST"
cp -R "$SRC" "$DEST"
# Unsignierte Panels erlauben (CEP 9–12)
for v in 9 10 11 12; do defaults write com.adobe.CSXS.$v PlayerDebugMode 1; done
echo "Fertig. Premiere neu starten → Fenster > Erweiterungen > CULT MV Cutter"
