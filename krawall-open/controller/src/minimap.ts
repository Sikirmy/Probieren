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
