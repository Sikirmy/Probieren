// Partikel, Kleckse und Comic-Wörter. Ein Vorrat fester Grösse, damit nichts ruckelt, wenn viel passiert.

import * as THREE from 'three';

/** Ausgleich für den Blickwinkel der Kamera: Schrift soll überall gleich gross wirken. */
export const lens = { unit: 1 };

interface Bit {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  life: number;
  max: number;
  g: number;
  floor: number;
}

interface Word {
  sprite: THREE.Sprite;
  life: number;
  max: number;
  size: number;
  rise: number;
}

const N = 420;
const M = 130;

export class Effects {
  readonly group = new THREE.Group();
  private readonly bits: Bit[] = [];
  private readonly mesh: THREE.InstancedMesh;
  private readonly blobs: THREE.InstancedMesh;
  private readonly blobLife = new Float32Array(M);
  private readonly blobPos: { x: number; y: number; z: number; s: number; flat: boolean }[] = [];
  private next = 0;
  private nextBlob = 0;
  private readonly words: Word[] = [];
  private readonly said = new Map<string, number>();
  private readonly textures = new Map<string, THREE.CanvasTexture>();
  private readonly m = new THREE.Matrix4();
  private readonly c = new THREE.Color();

  constructor() {
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.6 });
    this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), mat, N);
    this.blobs = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshStandardMaterial({ roughness: 0.35 }), M);
    for (const mesh of [this.mesh, this.blobs]) {
      mesh.frustumCulled = false;
      this.m.makeScale(0, 0, 0);
      for (let i = 0; i < mesh.count; i++) {
        mesh.setMatrixAt(i, this.m);
        mesh.setColorAt(i, this.c.set('#fff'));
      }
      this.group.add(mesh);
    }
    this.blobs.receiveShadow = true;
    for (let i = 0; i < N; i++) this.bits.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 0, life: 0, max: 1, g: 0, floor: -99 });
    for (let i = 0; i < M; i++) this.blobPos.push({ x: 0, y: 0, z: 0, s: 0, flat: true });
  }

  burst(at: { x: number; y: number; z: number }, colors: string[], o: { n?: number; speed?: number; size?: number; up?: number; life?: number; g?: number; spread?: number; floor?: number } = {}): void {
    const { n = 12, speed = 3, size = 0.1, up = 2, life = 0.8, g = 9, spread = 0.1, floor = 0.03 } = o;
    for (let i = 0; i < n; i++) {
      const b = this.bits[this.next];
      const w = Math.random() * Math.PI * 2;
      const v = speed * (0.35 + Math.random() * 0.65);
      const h = Math.random() * 2 - 1;
      const f = Math.sqrt(1 - h * h);
      Object.assign(b, {
        x: at.x + (Math.random() - 0.5) * spread, y: at.y + (Math.random() - 0.5) * spread, z: at.z + (Math.random() - 0.5) * spread,
        vx: Math.sin(w) * v * f, vy: up * (0.4 + Math.random() * 0.8) + h * v * 0.5, vz: Math.cos(w) * v * f,
        size: size * (0.5 + Math.random() * 0.8), life: life * (0.6 + Math.random() * 0.5), g, floor,
      });
      b.max = b.life;
      this.mesh.setColorAt(this.next, this.c.set(colors[i % colors.length]));
      this.next = (this.next + 1) % N;
    }
    this.mesh.instanceColor!.needsUpdate = true;
  }

  puff(at: { x: number; y: number; z: number }, n = 5, size = 0.22, color = '#fff6e4'): void {
    this.burst(at, [color], { n, speed: 1.1, size, up: 0.9, life: 0.55, g: 0.5, spread: 0.4 });
  }

  /** Klecks, der eine Weile kleben bleibt. */
  blob(at: { x: number; y: number; z: number }, color: string, size = 0.4, seconds = 14): void {
    const i = this.nextBlob;
    this.nextBlob = (i + 1) % M;
    this.blobPos[i] = { x: at.x, y: at.y, z: at.z, s: size * (0.8 + Math.random() * 0.5), flat: at.y < 0.2 };
    this.blobLife[i] = seconds;
    this.blobs.setColorAt(i, this.c.set(color));
    this.blobs.instanceColor!.needsUpdate = true;
  }

  /** Comic-Wort, das kurz aufploppt. */
  word(text: string, at: { x: number; y: number; z: number }, color = '#ffffff', size = 0.06, seconds = 0.9): void {
    // Nicht zuspammen: Dasselbe Wort nur zweimal pro Sekunde, höchstens sechs auf einmal.
    const now = performance.now();
    if (now - (this.said.get(text) ?? -1e9) < 500) return;
    this.said.set(text, now);
    if (this.words.length > 5) this.drop(this.words[0]);
    const map = this.text(text, color);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false, fog: false, toneMapped: false }));
    sprite.position.set(at.x, at.y, at.z);
    sprite.renderOrder = 30;
    this.group.add(sprite);
    this.words.push({ sprite, life: seconds, max: seconds, size, rise: 0.9 });
  }

  private drop(w: Word): void {
    this.words.splice(this.words.indexOf(w), 1);
    this.group.remove(w.sprite);
    w.sprite.material.dispose();
  }

  private text(text: string, color: string): THREE.CanvasTexture {
    const key = text + color;
    let t = this.textures.get(key);
    if (t) return t;
    const c = document.createElement('canvas');
    let x = c.getContext('2d')!;
    const font = '84px Chango, "Trebuchet MS", sans-serif';
    x.font = font;
    c.width = Math.ceil(x.measureText(text).width) + 48;
    c.height = 128;
    x = c.getContext('2d')!;
    x.font = font;
    x.textBaseline = 'middle';
    x.lineJoin = 'round';
    x.lineWidth = 20;
    x.strokeStyle = '#33232e';
    x.strokeText(text, 24, 68);
    x.fillStyle = color;
    x.fillText(text, 24, 68);
    t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    this.textures.set(key, t);
    return t;
  }

  update(dt: number): void {
    const { m } = this;
    let alive = false;
    this.bits.forEach((b, i) => {
      if (b.life <= 0) return;
      alive = true;
      b.life -= dt;
      b.vy -= b.g * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      if (b.y < b.floor && b.vy < 0) {
        b.y = b.floor;
        b.vy *= -0.3;
        b.vx *= 0.6;
        b.vz *= 0.6;
      }
      const s = b.life <= 0 ? 0 : b.size * Math.min(1, (b.life / b.max) * 2);
      m.makeScale(s, s, s).setPosition(b.x, b.y, b.z);
      this.mesh.setMatrixAt(i, m);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.visible = alive;
    let any = false;
    for (let i = 0; i < M; i++) {
      if (this.blobLife[i] <= 0) continue;
      any = true;
      this.blobLife[i] -= dt;
      const p = this.blobPos[i];
      const s = p.s * Math.min(1, Math.max(0, this.blobLife[i]));
      m.makeScale(s, p.flat ? s * 0.09 : s * 0.8, s).setPosition(p.x, p.y, p.z);
      this.blobs.setMatrixAt(i, m);
    }
    this.blobs.visible = any;
    if (any) this.blobs.instanceMatrix.needsUpdate = true;
    for (const w of [...this.words]) {
      w.life -= dt;
      if (w.life <= 0) {
        this.drop(w);
        continue;
      }
      const age = 1 - w.life / w.max;
      const pop = age < 0.18 ? 0.4 + (age / 0.18) * 0.8 : age < 0.3 ? 1.2 - ((age - 0.18) / 0.12) * 0.2 : 1;
      const img = (w.sprite.material.map as THREE.CanvasTexture).image as HTMLCanvasElement;
      const h = w.size * pop * lens.unit;
      w.sprite.scale.set((h * img.width) / img.height, h, 1);
      w.sprite.position.y += w.rise * dt;
      w.sprite.material.opacity = Math.min(1, w.life * 5);
    }
  }

  clear(): void {
    for (const b of this.bits) b.life = Math.min(b.life, 0.0001);
    for (let i = 0; i < M; i++) if (this.blobLife[i] > 0) this.blobLife[i] = 0.0001;
    for (const w of [...this.words]) this.drop(w);
  }
}
