// Trickschuss-Tore: ein dicker, bunter Ring mit Lichterkette, Pfeilen in der Durchflugrichtung, auf Wunsch ein
// drehender Propeller. Eine gepunktete Bahn zeigt, wohin das Tor schiesst; am Boden markiert eine Zielscheibe
// die Landezone. Eigene Gestaltung (Jahrmarkt-Kanone), nur Grafik – die Regeln stehen in sim/GateSystem.

import * as THREE from 'three';
import type { GateInstance, GateSystem } from '../sim/GateSystem';
import { toy } from './toon';

const RING_COLORS = [0xffc533, 0xff4f7b, 0x4fd1ff];

export interface GateView {
  root: THREE.Group;
  update(time: number, simTime: number): void;
  /** Kurzer Aufblitz-Effekt (Durchflug oder Abprall). */
  flash(index: number, blocked: boolean): void;
}

/** Pfeil-Textur für die Scheibe im Ring (drei Winkel nach vorn). */
function chevronTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 12;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 0; i < 3; i++) {
      const y = 92 - i * 30;
      ctx.globalAlpha = 0.45 + i * 0.25;
      ctx.beginPath();
      ctx.moveTo(34, y + 14);
      ctx.lineTo(64, y - 10);
      ctx.lineTo(94, y + 14);
      ctx.stroke();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Bogen vom Ring zur Landezone (wie der Turbo-Flug, nur zur Anzeige). */
function arcPoints(gate: GateInstance, count: number): THREE.Vector3[] {
  const from = gate.center;
  const to = gate.target;
  const apex = Math.max(from.y, to.y) + 16;
  const points: THREE.Vector3[] = [];
  for (let i = 1; i <= count; i++) {
    const t = i / (count + 1);
    // Parabel durch Start, Scheitel und Ziel (quadratische Bézierkurve mit passendem Kontrollpunkt).
    const cy = 2 * apex - (from.y + to.y) / 2;
    const y = (1 - t) * (1 - t) * from.y + 2 * (1 - t) * t * cy + t * t * to.y;
    points.push(new THREE.Vector3(from.x + (to.x - from.x) * t, y, from.z + (to.z - from.z) * t));
  }
  return points;
}

export function buildGates(system: GateSystem, groundAt: (x: number, z: number) => number): GateView {
  const root = new THREE.Group();
  root.name = 'gates';
  const chevrons = chevronTexture();
  const spinners: { group: THREE.Group; gate: GateInstance }[] = [];
  const discs: THREE.MeshBasicMaterial[] = [];
  const bulbs: THREE.MeshBasicMaterial[] = [];
  const dots: { mesh: THREE.InstancedMesh; points: THREE.Vector3[] }[] = [];
  const flashes: { ring: THREE.Mesh; left: number; material: THREE.MeshBasicMaterial }[] = [];
  const holders: THREE.Group[] = [];

  for (const gate of system.gates) {
    const color = RING_COLORS[gate.index % RING_COLORS.length];
    const holder = new THREE.Group();
    holder.position.set(gate.center.x, gate.center.y, gate.center.z);
    holder.rotation.y = Math.atan2(gate.nx, gate.nz);
    root.add(holder);
    holders.push(holder);
    const r = gate.radius;

    // Dicker Ring mit weissen Streifen.
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.42, 14, 48), toy(color, { rim: 0.5 }));
    holder.add(ring);
    const stripe = new THREE.Mesh(new THREE.TorusGeometry(r, 0.44, 6, 48, Math.PI / 12), toy(0xffffff));
    for (let k = 0; k < 8; k++) {
      const s = stripe.clone();
      s.rotation.z = (k / 8) * Math.PI * 2;
      holder.add(s);
    }
    // Lichterkette aussen am Ring.
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xfff6c2 });
    bulbs.push(bulbMat);
    const bulbGeo = new THREE.SphereGeometry(0.16, 8, 6);
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const bulb = new THREE.Mesh(bulbGeo, bulbMat);
      bulb.position.set(Math.cos(a) * (r + 0.5), Math.sin(a) * (r + 0.5), 0);
      holder.add(bulb);
    }
    // Leuchtende Scheibe mit Pfeilen (zeigt die Durchflugrichtung).
    const discMat = new THREE.MeshBasicMaterial({
      map: chevrons,
      color,
      transparent: true,
      opacity: 0.32,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    discs.push(discMat);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(r - 0.3, 40), discMat);
    // Die Pfeile zeigen nach oben in der Textur – die Scheibe steht im Ring, Pfeil "nach vorn" = durch den Ring.
    disc.rotation.set(0, 0, 0);
    holder.add(disc);
    // Zwei dicke Pfeile unter dem Ring zeigen die Durchflugrichtung.
    const arrowMat = toy(0xffffff, { rim: 0.4 });
    for (const side of [-1, 1]) {
      const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.2, 12), arrowMat);
      arrow.rotation.x = Math.PI / 2; // Spitze zeigt nach +Z (vorwärts durch den Ring)
      arrow.position.set(side * 1.1, -r - 1.1, 0.2);
      holder.add(arrow);
    }
    // Halter: zwei schräge Stangen zum Boden, wenn der Ring nicht allzu hoch schwebt.
    const ground = groundAt(gate.center.x, gate.center.z);
    const lift = gate.center.y - r - ground;
    if (lift > 0.5 && lift < 14) {
      const poleMat = toy(0x6b4a2f);
      for (const side of [-1, 1]) {
        const length = lift + 0.6;
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, length, 8), poleMat);
        pole.position.set(side * r * 0.75, -r * 0.62 - length / 2 + 0.6, 0);
        holder.add(pole);
      }
    }
    // Propeller: Nabe und Flügel.
    if (gate.blades > 0) {
      const spinner = new THREE.Group();
      const hub = new THREE.Mesh(new THREE.SphereGeometry(0.75, 16, 12), toy(0xffffff, { rim: 0.4 }));
      hub.scale.set(1, 1, 0.7);
      spinner.add(hub);
      const bladeMat = toy(0xff6a3d, { rim: 0.3 });
      for (let k = 0; k < gate.blades; k++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(r - 0.5, 1.1, 0.22), bladeMat);
        const pivot = new THREE.Group();
        blade.position.x = (r - 0.5) / 2 + 0.4;
        pivot.rotation.z = (k / gate.blades) * Math.PI * 2;
        pivot.add(blade);
        spinner.add(pivot);
      }
      holder.add(spinner);
      spinners.push({ group: spinner, gate });
    }
    // Aufblitz-Ring.
    const flashMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    const flashRing = new THREE.Mesh(new THREE.TorusGeometry(r, 0.7, 8, 40), flashMat);
    holder.add(flashRing);
    flashes.push({ ring: flashRing, left: 0, material: flashMat });

    // Gepunktete Flugbahn zur Landezone.
    const points = arcPoints(gate, 22);
    const dotMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.34, 8, 6), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75 }), points.length);
    dotMesh.frustumCulled = false;
    root.add(dotMesh);
    dots.push({ mesh: dotMesh, points });

    // Zielscheibe in der Landezone.
    const target = new THREE.Group();
    const ty = groundAt(gate.target.x, gate.target.z) + 0.06;
    target.position.set(gate.target.x, ty, gate.target.z);
    const rings = [
      [3.2, 2.6, color],
      [2.0, 1.4, 0xffffff],
      [0.8, 0, color],
    ] as const;
    for (const [outer, inner, c] of rings) {
      const geo = inner > 0 ? new THREE.RingGeometry(inner, outer, 40) : new THREE.CircleGeometry(outer, 32);
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
      mesh.rotation.x = -Math.PI / 2;
      target.add(mesh);
    }
    root.add(target);
  }

  const matrix = new THREE.Matrix4();
  const scale = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();

  return {
    root,
    update(time, simTime) {
      for (const { group, gate } of spinners) group.rotation.z = system.bladeAngle(gate, simTime);
      for (const disc of discs) disc.opacity = 0.24 + 0.12 * Math.sin(time * 5);
      for (const bulb of bulbs) bulb.color.setHSL((time * 0.25) % 1, 0.9, 0.75);
      // Punkte wandern langsam die Bahn entlang.
      for (const { mesh, points } of dots) {
        const n = points.length;
        // (Zeit kann im allerersten Bild minimal negativ sein: Rest immer in [0, 1).)
        const shift = (((time * 3) % 1) + 1) % 1;
        for (let i = 0; i < n; i++) {
          const k = (i + shift) / n;
          const j = Math.max(0, Math.min(n - 1, Math.floor(k * n)));
          pos.copy(points[j]).lerp(points[Math.min(n - 1, j + 1)], k * n - Math.floor(k * n));
          scale.setScalar(0.7 + 0.5 * Math.sin(k * Math.PI));
          matrix.compose(pos, quat, scale);
          mesh.setMatrixAt(i, matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;
      }
      for (const f of flashes) {
        if (f.left <= 0) continue;
        f.left -= 1 / 60;
        f.material.opacity = Math.max(0, f.left / 0.5);
        f.ring.scale.setScalar(1 + (0.5 - f.left) * 0.8);
      }
    },
    flash(index, blocked) {
      const f = flashes[index];
      if (!f) return;
      f.left = 0.5;
      f.material.color.setHex(blocked ? 0xff4a3d : 0xffffff);
    },
  };
}
