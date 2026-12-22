"""Baut alle Modelle: python art/bauen.py [lotte bruno kofi gerda seifenkiste baeume szene]  →  display/public/models/*.glb

Braucht das Blender-Modul: pip install -r art/requirements.txt
"""
import os
import shutil
import subprocess
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import form  # noqa: E402
from figuren import LEUTE  # noqa: E402

ZIEL = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'display', 'public', 'models')
os.makedirs(ZIEL, exist_ok=True)


def packen(path):
    """Zahlen kleiner speichern: rund die Hälfte der Daten, ohne sichtbaren Unterschied."""
    if not shutil.which('npx'):
        return
    subprocess.run(['npx', '-y', '@gltf-transform/cli@4', 'quantize', path, path, '--quantize-color', '8', '--quantize-normal', '8'], check=True, capture_output=True)


def leicht(path, ziel, anteil=0.22, fehler=0.004):
    """Sparfassung mit etwa einem Viertel der Dreiecke, für Spiele mit vielen Figuren und Kacheln."""
    if shutil.which('npx'):
        subprocess.run(['npx', '-y', '@gltf-transform/cli@4', 'simplify', path, ziel, '--ratio', str(anteil), '--error', str(fehler)], check=True, capture_output=True)


def main():
    wahl = [a for a in sys.argv[1:] if a[0] != '-'] or [*LEUTE, 'seifenkiste', 'baeume', 'szene', 'requisiten']
    for name in wahl:
        t = time.time()
        form.neu()
        mensch = name in LEUTE
        if mensch:
            __import__('figuren').bauen(name)
        else:
            __import__(name).bauen()
        path = os.path.abspath(os.path.join(ZIEL, f'{name}.glb'))
        form.speichern(path, anim=mensch)
        packen(path)
        if mensch or name == 'seifenkiste':
            leicht(path, os.path.join(ZIEL, f'{name}_leicht.glb'))
        if name == 'szene':
            leicht(path, path, 0.35, 0.002)
        if name == 'requisiten':
            # Ganz grobe Fassung für Bäume in der Ferne
            leicht(path, os.path.join(ZIEL, 'fern.glb'), 0.007, 0.06)
            leicht(path, path, 0.3)
        print(f'✓ {name}.glb  {os.path.getsize(path) / 1024:.0f} KB  {time.time() - t:.0f} s')


main()
