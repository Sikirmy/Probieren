// Draufsicht des Lochs als Bild fürs Handy (das Handy rendert kein 3D).
//
// Ausrichtung wie der Blick vom Abschlag: +Z ist oben, +X ist LINKS.
//   Bild-x = (maxX - x) / (maxX - minX),  Bild-y = (maxZ - z) / (maxZ - minZ)

import { DEG2RAD, SURFACE_TYPES } from '@krawall/shared';
import { WATER_COLOR } from '../render/palette';
import { biomeTheme } from '../render/biome';
import type { SimWorld } from '../sim/SimWorld';

/** Bildpunkte pro Meter. */
const SCALE = 2;

const hex = (color: number) => `#${color.toString(16).padStart(6, '0')}`;

export function renderMinimap(sim: SimWorld): string {
  const t = sim.terrain;
  const colors = biomeTheme(sim.hole.biome).surfaces;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round((t.maxX - t.minX) * SCALE);
  canvas.height = Math.round((t.maxZ - t.minZ) * SCALE);
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const px = (x: number) => (t.maxX - x) * SCALE;
  const py = (z: number) => (t.maxZ - z) * SCALE;

  // Terrain: jedes Dreieck in der Farbe seines Untergrunds (Wasser in Wasserfarbe statt Seegrund).
  const { vertices, indices } = t.buildMesh();
  const paths = new Map<string, Path2D>();
  for (let tri = 0; tri < indices.length / 3; tri++) {
    const surface = SURFACE_TYPES[t.triSurface[tri]];
    const color = hex(surface === 'water' ? WATER_COLOR : colors[surface]);
    let path = paths.get(color);
    if (!path) paths.set(color, (path = new Path2D()));
    for (let k = 0; k < 3; k++) {
      const v = indices[tri * 3 + k] * 3;
      if (k === 0) path.moveTo(px(vertices[v]), py(vertices[v + 2]));
      else path.lineTo(px(vertices[v]), py(vertices[v + 2]));
    }
    path.closePath();
  }
  for (const [color, path] of paths) {
    ctx.fillStyle = color;
    ctx.strokeStyle = color; // schliesst die Haarlinien zwischen den Dreiecken
    ctx.lineWidth = 1;
    ctx.fill(path);
    ctx.stroke(path);
  }

  // Bäume und Felsen als Punkte, Brücken und Felsbrocken als Flächen.
  for (const s of sim.scatter) {
    ctx.fillStyle = s.kind === 'tree' ? (sim.hole.biome === 'wueste' ? '#3f7a34' : '#256b2c') : '#7d8492';
    ctx.beginPath();
    ctx.arc(px(s.x), py(s.z), (s.kind === 'tree' ? 1.5 : 1) * s.scale * SCALE, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const prop of sim.hole.props) {
    ctx.fillStyle = prop.color ?? hex(colors[prop.surface]);
    ctx.save();
    ctx.translate(px(prop.x), py(prop.z));
    if (prop.type === 'box') {
      // Beide Bildachsen sind gegenüber der Welt gespiegelt, die y-Achse des Canvas zeigt nach unten:
      // Eine Drehung um Y wird im Bild zur Gegenrichtung.
      ctx.rotate(-(prop.rot ?? 0) * DEG2RAD);
      ctx.fillRect((-prop.size[0] / 2) * SCALE, (-prop.size[2] / 2) * SCALE, prop.size[0] * SCALE, prop.size[2] * SCALE);
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, prop.size[0] * SCALE, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Trickschuss-Tore: gepunktete Linie zur Landezone, Ring (quer zur Durchflugrichtung) und Zielscheibe.
  for (const gate of sim.gates.gates) {
    const gx = px(gate.center.x);
    const gy = py(gate.center.z);
    const tx = px(gate.target.x);
    const ty = py(gate.target.z);
    ctx.save();
    ctx.setLineDash([3 * SCALE, 2.5 * SCALE]);
    ctx.lineWidth = 1.2 * SCALE;
    ctx.strokeStyle = 'rgba(255, 197, 51, 0.9)';
    ctx.beginPath();
    ctx.moveTo(gx, gy);
    ctx.lineTo(tx, ty);
    ctx.stroke();
    ctx.restore();
    // Zielscheibe
    for (const [r, color] of [
      [3.2, '#ffc533'],
      [2, '#ffffff'],
      [0.9, '#ff4f7b'],
    ] as const) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(tx, ty, r * SCALE, 0, Math.PI * 2);
      ctx.fill();
    }
    // Ring als dicker Balken quer zur Pfeilrichtung (im Bild gespiegelt wie die Boxen).
    ctx.save();
    ctx.translate(gx, gy);
    ctx.rotate(-gate.def.rot * DEG2RAD);
    ctx.fillStyle = gate.blades > 0 ? '#ff6a3d' : '#ffc533';
    ctx.strokeStyle = '#2b1d3a';
    ctx.lineWidth = 0.8 * SCALE;
    ctx.beginPath();
    ctx.roundRect(-gate.radius * SCALE, -1.1 * SCALE, gate.radius * 2 * SCALE, 2.2 * SCALE, 1.1 * SCALE);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  return canvas.toDataURL('image/png');
}
