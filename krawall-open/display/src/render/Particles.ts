// Einfache Partikel (Staub, Spritzer, Konfetti) als ein einziges Points-Objekt.

import * as THREE from 'three';

const MAX = 1500;

export class Particles {
  readonly points: THREE.Points;
  private readonly positions = new Float32Array(MAX * 3);
  private readonly colors = new Float32Array(MAX * 3);
  private readonly velocities = new Float32Array(MAX * 3);
  private readonly life = new Float32Array(MAX);
  private readonly gravity = new Float32Array(MAX);
  private next = 0;
  private readonly color = new THREE.Color();

  constructor() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    this.positions.fill(-9999);
    this.points = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({ size: 0.28, vertexColors: true, transparent: true, depthWrite: false }),
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
  }

  burst(
    x: number,
    y: number,
    z: number,
    opts: { count: number; colors: number[]; speed: number; up: number; life: number; gravity?: number },
  ): void {
    for (let n = 0; n < opts.count; n++) {
      const i = this.next;
      this.next = (this.next + 1) % MAX;
      const angle = Math.random() * Math.PI * 2;
      const speed = opts.speed * (0.3 + Math.random() * 0.7);
      this.positions[i * 3] = x;
      this.positions[i * 3 + 1] = y;
      this.positions[i * 3 + 2] = z;
      this.velocities[i * 3] = Math.cos(angle) * speed;
      this.velocities[i * 3 + 1] = opts.up * (0.4 + Math.random() * 0.6);
      this.velocities[i * 3 + 2] = Math.sin(angle) * speed;
      this.life[i] = opts.life * (0.6 + Math.random() * 0.4);
      this.gravity[i] = opts.gravity ?? 14;
      this.color.setHex(opts.colors[Math.floor(Math.random() * opts.colors.length)]);
      this.colors[i * 3] = this.color.r;
      this.colors[i * 3 + 1] = this.color.g;
      this.colors[i * 3 + 2] = this.color.b;
    }
    this.points.geometry.attributes.color.needsUpdate = true;
  }

  update(dt: number): void {
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.positions[i * 3 + 1] = -9999;
        continue;
      }
      this.velocities[i * 3 + 1] -= this.gravity[i] * dt;
      this.positions[i * 3] += this.velocities[i * 3] * dt;
      this.positions[i * 3 + 1] += this.velocities[i * 3 + 1] * dt;
      this.positions[i * 3 + 2] += this.velocities[i * 3 + 2] * dt;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}
