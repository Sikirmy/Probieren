// Minikarte im Schlag-Modus: Draufsicht des Lochs mit eigener Position, Ball, Loch und Zielpfeil.
// Das Bild kommt vom Display; Ausrichtung: +Z oben, +X links (wie der Blick vom Abschlag).

import { BALANCING, DEG2RAD } from '@krawall/shared';
import type { MsgHole, MsgYou } from '@krawall/shared';

/** Flugweite (ohne Ausrollen) bei 100 % für eine Winkelstufe; für den Putt die Rollstrecke auf dem Fairway. */
function reach(angleIndex: number): number {
  const s = BALANCING.shot;
  const angle = s.angles[angleIndex];
  const speed = s.maxSpeed * angle.speedMul;
  if (angle.deg === 0) {
    const { rollDecel, rollDrag } = BALANCING.surfaces.fairway;
    return speed / rollDrag - (rollDecel / (rollDrag * rollDrag)) * Math.log(1 + (rollDrag * speed) / rollDecel);
  }
  return (speed * speed * Math.sin(2 * angle.deg * DEG2RAD)) / BALANCING.world.gravity;
}

export class Minimap {
  private readonly ctx: CanvasRenderingContext2D;
  private image: HTMLImageElement | null = null;
  private hole: MsgHole | null = null;

  /** Farbe des eigenen Punkts (die Spielerfarbe, wie sie das Display vergeben hat). */
  color = '#ffffff';
  /** Gewähltes Ziel bei der Zielwahl (Luftschlag, Gewitter) oder null. */
  target: { x: number; z: number } | null = null;
  /** Abbildung Welt -> Bild des letzten Zeichnens (für toWorld). */
  private view: { ox: number; oy: number; scale: number; dpr: number } | null = null;

  /** Bildschirmpunkt (Tipp) in Weltkoordinaten; null, wenn ausserhalb der Karte. */
  toWorld(clientX: number, clientY: number): { x: number; z: number } | null {
    const { hole, view } = this;
    if (!hole || !view) return null;
    const rect = this.canvas.getBoundingClientRect();
    const cx = (clientX - rect.left) * view.dpr;
    const cy = (clientY - rect.top) * view.dpr;
    const b = hole.bounds;
    const x = b.maxX - (cx - view.ox) / view.scale;
    const z = b.maxZ - (cy - view.oy) / view.scale;
    if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) return null;
    return { x, z };
  }

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  setHole(hole: MsgHole): void {
    this.hole = hole;
    this.image = null;
    if (!hole.minimap.startsWith('data:image/')) return; // nur eingebettete Bilder annehmen
    const image = new Image();
    image.onload = () => (this.image = image);
    image.src = hole.minimap;
  }

  draw(you: MsgYou | null, angleIndex: number): void {
    const { canvas, ctx, hole } = this;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (w === 0 || h === 0) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.clearRect(0, 0, w, h);
    if (!hole) return;

    // Karte einpassen (Seitenverhältnis erhalten).
    const b = hole.bounds;
    const worldW = b.maxX - b.minX;
    const worldH = b.maxZ - b.minZ;
    const scale = Math.min(w / worldW, h / worldH);
    const ox = (w - worldW * scale) / 2;
    const oy = (h - worldH * scale) / 2;
    this.view = { ox, oy, scale, dpr };
    const px = (x: number) => ox + (b.maxX - x) * scale;
    const py = (z: number) => oy + (b.maxZ - z) * scale;

    if (this.image) ctx.drawImage(this.image, ox, oy, worldW * scale, worldH * scale);
    else {
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(ox, oy, worldW * scale, worldH * scale);
    }

    const dot = (x: number, y: number, r: number, fill: string) => {
      ctx.beginPath();
      ctx.arc(x, y, r * dpr, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = 2 * dpr;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
    };

    // Loch: Fahne
    const hx = px(hole.hole.x);
    const hy = py(hole.hole.z);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2 * dpr;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(hx, hy - 12 * dpr);
    ctx.stroke();
    ctx.fillStyle = '#ff3355';
    ctx.beginPath();
    ctx.moveTo(hx, hy - 12 * dpr);
    ctx.lineTo(hx + 8 * dpr, hy - 9 * dpr);
    ctx.lineTo(hx, hy - 6 * dpr);
    ctx.fill();
    dot(hx, hy, 2.5, '#151515');

    // Wind: Pfeil oben links, zeigt, wohin der Wind weht.
    const wind = hole.wind;
    if (wind && wind.strength > 0.05) {
      const cx = ox + 22 * dpr;
      const cy = oy + 22 * dpr;
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath();
      ctx.arc(cx, cy, 17 * dpr, 0, Math.PI * 2);
      ctx.fill();
      const dx = -Math.sin(wind.dir);
      const dy = -Math.cos(wind.dir);
      const len = 11 * dpr;
      ctx.strokeStyle = '#7fdcff';
      ctx.fillStyle = '#7fdcff';
      ctx.lineWidth = 3 * dpr;
      ctx.beginPath();
      ctx.moveTo(cx - dx * len, cy - dy * len);
      ctx.lineTo(cx + dx * len * 0.4, cy + dy * len * 0.4);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx + dx * len, cy + dy * len);
      ctx.lineTo(cx + dx * len * 0.2 - dy * 6 * dpr, cy + dy * len * 0.2 + dx * 6 * dpr);
      ctx.lineTo(cx + dx * len * 0.2 + dy * 6 * dpr, cy + dy * len * 0.2 - dx * 6 * dpr);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = `800 ${10 * dpr}px system-ui, sans-serif`;
      ctx.textAlign = 'left';
      ctx.fillText(`Wind ${wind.strength.toFixed(1)}`, cx + 21 * dpr, cy + 4 * dpr);
    }

    // Zielwahl: Fadenkreuz am gewählten Punkt.
    if (this.target) {
      const tx = px(this.target.x);
      const ty = py(this.target.z);
      ctx.strokeStyle = '#ff2d3a';
      ctx.lineWidth = 3 * dpr;
      ctx.beginPath();
      ctx.arc(tx, ty, 10 * dpr, 0, Math.PI * 2);
      ctx.moveTo(tx - 15 * dpr, ty);
      ctx.lineTo(tx + 15 * dpr, ty);
      ctx.moveTo(tx, ty - 15 * dpr);
      ctx.lineTo(tx, ty + 15 * dpr);
      ctx.stroke();
    }

    if (!you) return;
    const bx = px(you.bx);
    const by = py(you.bz);

    // Zielpfeil ab dem Ball: so lang wie der Schlag bei 100 % etwa fliegt.
    if (you.mode === 'shot') {
      const len = reach(angleIndex) * scale;
      // Welt-Richtung (sin, cos) wird im gespiegelten Bild zu (-sin, -cos).
      const dx = -Math.sin(you.yaw);
      const dy = -Math.cos(you.yaw);
      const ex = bx + dx * len;
      const ey = by + dy * len;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2.5 * dpr;
      ctx.setLineDash([6 * dpr, 5 * dpr]);
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.moveTo(ex + dx * 9 * dpr, ey + dy * 9 * dpr);
      ctx.lineTo(ex - dy * 6 * dpr, ey + dx * 6 * dpr);
      ctx.lineTo(ex + dy * 6 * dpr, ey - dx * 6 * dpr);
      ctx.fill();
    }

    dot(px(you.x), py(you.z), 5, this.color);
    dot(bx, by, 3, '#fff');
  }
}
