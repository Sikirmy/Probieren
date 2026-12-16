// Gesichter der Golfer: Augen, Brauen, Mund und Bäckchen als gemalte Textur auf einem Kugelausschnitt vor dem
// Kopf. Jeder Ausdruck wird einmal gemalt und von allen Golfern geteilt.

import * as THREE from 'three';

export type Expression = 'neutral' | 'blink' | 'happy' | 'focus' | 'surprise' | 'dizzy' | 'ouch' | 'cheer';

/** Ausschnitt der Kopfkugel, den das Gesicht bedeckt (rad): Breite um die Blickrichtung, Höhe ab oben. */
export const FACE_PHI = 1.7;
export const FACE_THETA_START = Math.PI * 0.26;
export const FACE_THETA = Math.PI * 0.52;

const SIZE = 256;
const INK = '#20232f';
const cache = new Map<Expression, THREE.CanvasTexture>();

/** Kugelausschnitt für das Gesicht (Radius etwas grösser als der Kopf). */
export function faceGeometry(radius: number): THREE.SphereGeometry {
  return new THREE.SphereGeometry(radius, 28, 18, Math.PI / 2 - FACE_PHI / 2, FACE_PHI, FACE_THETA_START, FACE_THETA);
}

/** Position auf der Textur (0–256) zu Winkeln relativ zur Blickrichtung: x nach rechts (Betrachter), y nach unten. */
function at(dx: number, dy: number): [number, number] {
  return [SIZE / 2 + (dx / FACE_PHI) * SIZE, ((Math.PI / 2 + dy - FACE_THETA_START) / FACE_THETA) * SIZE];
}

function ellipse(g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, fill: string | null, stroke = 0): void {
  g.beginPath();
  g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  if (fill) {
    g.fillStyle = fill;
    g.fill();
  }
  if (stroke > 0) {
    g.lineWidth = stroke;
    g.strokeStyle = INK;
    g.stroke();
  }
}

function line(g: CanvasRenderingContext2D, width: number, draw: () => void): void {
  g.lineWidth = width;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = INK;
  g.beginPath();
  draw();
  g.stroke();
}

function paint(expression: Expression): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const eyes = [at(-0.33, -0.13), at(0.33, -0.13)] as const;
  const [mx, my] = at(0, 0.36);

  // Bäckchen
  g.globalAlpha = expression === 'happy' || expression === 'cheer' || expression === 'ouch' ? 0.55 : 0.32;
  for (const side of [-1, 1]) {
    const [cx, cy] = at(side * 0.5, 0.2);
    ellipse(g, cx, cy, 17, 10, '#ff7d8e');
  }
  g.globalAlpha = 1;

  // Augen
  for (const [i, [ex, ey]] of eyes.entries()) {
    const side = i === 0 ? -1 : 1;
    switch (expression) {
      case 'blink':
        line(g, 6, () => {
          g.moveTo(ex - 18, ey + 4);
          g.quadraticCurveTo(ex, ey + 14, ex + 18, ey + 4);
        });
        break;
      case 'happy':
      case 'cheer':
        line(g, 7, () => {
          g.moveTo(ex - 19, ey + 8);
          g.quadraticCurveTo(ex, ey - 18, ex + 19, ey + 8);
        });
        break;
      case 'ouch':
        // Zugekniffen: > <
        line(g, 7, () => {
          g.moveTo(ex - side * 16, ey - 13);
          g.lineTo(ex + side * 12, ey);
          g.lineTo(ex - side * 16, ey + 13);
        });
        break;
      case 'dizzy':
        line(g, 5, () => {
          for (let a = 0; a < Math.PI * 5; a += 0.2) {
            const r = 2 + a * 1.25;
            const x = ex + Math.cos(a * side) * r;
            const y = ey + Math.sin(a * side) * r;
            if (a === 0) g.moveTo(x, y);
            else g.lineTo(x, y);
          }
        });
        break;
      default: {
        const wide = expression === 'surprise' ? 1.18 : 1;
        ellipse(g, ex, ey, 21 * wide, 30 * wide, '#ffffff', 5);
        const pupil = expression === 'surprise' ? 0.6 : expression === 'focus' ? 0.85 : 1;
        // Pupillen schauen leicht zur Mitte.
        const px = ex - side * 4;
        const py = ey + 4;
        ellipse(g, px, py, 12 * pupil, 17 * pupil, INK);
        ellipse(g, px + 4, py - 7 * pupil, 4.5, 5.5, '#ffffff');
        if (expression === 'focus') {
          // Oberlid halb zu: entschlossen.
          g.globalCompositeOperation = 'destination-out';
          g.fillRect(ex - 30, ey - 40, 60, 26);
          g.globalCompositeOperation = 'source-over';
          line(g, 5, () => {
            g.moveTo(ex - 22, ey - 14);
            g.lineTo(ex + 22, ey - 14);
          });
        }
      }
    }
    // Brauen
    const browY = ey - (expression === 'surprise' ? 50 : 40);
    line(g, 7, () => {
      if (expression === 'focus') {
        g.moveTo(ex - side * 20, browY + 2);
        g.lineTo(ex + side * 18, browY + 14);
      } else if (expression === 'ouch' || expression === 'dizzy') {
        g.moveTo(ex - side * 18, browY + 12);
        g.lineTo(ex + side * 16, browY + 2);
      } else {
        g.moveTo(ex - 17, browY + 6);
        g.quadraticCurveTo(ex, browY - 4, ex + 17, browY + 6);
      }
    });
  }

  // Mund
  switch (expression) {
    case 'happy':
    case 'cheer': {
      const w = expression === 'cheer' ? 34 : 28;
      g.fillStyle = '#7a1f2b';
      g.beginPath();
      g.moveTo(mx - w, my - 8);
      g.quadraticCurveTo(mx, my - 2, mx + w, my - 8);
      g.quadraticCurveTo(mx + w * 0.8, my + 30, mx, my + 32);
      g.quadraticCurveTo(mx - w * 0.8, my + 30, mx - w, my - 8);
      g.fill();
      g.fillStyle = '#ff8a9a';
      ellipse(g, mx, my + 20, w * 0.45, 8, '#ff8a9a');
      g.lineWidth = 5;
      g.strokeStyle = INK;
      g.stroke();
      line(g, 5, () => {
        g.moveTo(mx - w, my - 8);
        g.quadraticCurveTo(mx, my - 2, mx + w, my - 8);
        g.quadraticCurveTo(mx + w * 0.8, my + 30, mx, my + 32);
        g.quadraticCurveTo(mx - w * 0.8, my + 30, mx - w, my - 8);
      });
      break;
    }
    case 'surprise':
      ellipse(g, mx, my + 6, 13, 17, '#7a1f2b', 5);
      break;
    case 'ouch':
      g.fillStyle = '#7a1f2b';
      line(g, 5, () => {
        g.moveTo(mx - 24, my + 8);
        for (let i = 1; i <= 6; i++) g.lineTo(mx - 24 + i * 8, my + 8 + (i % 2 === 0 ? 0 : -8));
      });
      break;
    case 'dizzy':
      line(g, 5, () => {
        g.moveTo(mx - 22, my + 4);
        g.bezierCurveTo(mx - 10, my - 8, mx - 4, my + 16, mx + 6, my + 4);
        g.bezierCurveTo(mx + 12, my - 4, mx + 18, my + 10, mx + 24, my + 2);
      });
      break;
    case 'focus':
      // Zusammengebissene Zähne
      g.fillStyle = '#ffffff';
      g.fillRect(mx - 20, my - 2, 40, 14);
      g.lineWidth = 5;
      g.strokeStyle = INK;
      g.strokeRect(mx - 20, my - 2, 40, 14);
      line(g, 3, () => {
        g.moveTo(mx - 20, my + 5);
        g.lineTo(mx + 20, my + 5);
      });
      break;
    default:
      line(g, 6, () => {
        g.moveTo(mx - 20, my);
        g.quadraticCurveTo(mx, my + 16, mx + 20, my);
      });
  }
  return c;
}

/** Textur eines Ausdrucks (einmal gemalt, geteilt). */
export function faceTexture(expression: Expression): THREE.CanvasTexture {
  let tex = cache.get(expression);
  if (!tex) {
    tex = new THREE.CanvasTexture(paint(expression));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    cache.set(expression, tex);
  }
  return tex;
}
