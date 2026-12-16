// Sichtbare Teile des Item-Systems: schwebende Item-Boxen, fliegende Suchdackel, Schusslinien,
// Golfcarts, Luftschläge, Gewitterwolken und die Ziel-Vorschau,
// solange jemand die Item-Karte hält. Platzhalter-Grafik aus Primitives.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { ITEMS_BY_ID, ITEM_CATEGORIES } from '@krawall/shared';
import type { Vec3 } from '@krawall/shared';
import type { Cart } from '../sim/CartSystem';
import type { ItemPreview, ItemSystem } from '../sim/ItemSystem';
import type { PlayerSim } from '../sim/PlayerSim';
import { disposeObject } from './dispose';
import { toy } from './toon';
import type { Particles } from './Particles';

const UP = new THREE.Vector3(0, 1, 0);
const TRACER_LIFE = 0.22;

interface Tracer {
  mesh: THREE.Mesh;
  left: number;
}

/** Feinheit der Vorschau-Flächen: Schritte entlang (U) und quer (V). */
const PATCH_U = 24;
const PATCH_V = 10;
/** So hoch schwebt die Vorschau über dem Boden. */
const PATCH_LIFT = 0.14;
const TARGET_COLOR = 0xff2d3a;
/** Höchstzahl der Punkte aller Bögen zusammen. */
const ARC_DOTS_MAX = 240;

/**
 * Eine Fläche auf dem Gelände, die jedes Bild neu geformt wird: Kegel, Schusslinie, Ringe.
 * `shape(u, v)` liefert für u, v in 0..1 einen Punkt (x, z); die Höhe folgt dem Boden.
 */
class GroundPatch {
  readonly mesh: THREE.Mesh;
  private readonly positions: Float32Array;
  private readonly material: THREE.MeshBasicMaterial;

  constructor() {
    const verts = (PATCH_U + 1) * (PATCH_V + 1);
    this.positions = new Float32Array(verts * 3);
    const index: number[] = [];
    for (let u = 0; u < PATCH_U; u++) {
      for (let v = 0; v < PATCH_V; v++) {
        const a = u * (PATCH_V + 1) + v;
        const b = a + PATCH_V + 1;
        index.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geometry.setIndex(index);
    this.material = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  set(shape: (u: number, v: number) => [number, number], height: (x: number, z: number) => number, color: number, opacity: number): void {
    const pos = this.positions;
    let i = 0;
    for (let u = 0; u <= PATCH_U; u++) {
      for (let v = 0; v <= PATCH_V; v++) {
        const [x, z] = shape(u / PATCH_U, v / PATCH_V);
        pos[i++] = x;
        pos[i++] = height(x, z) + PATCH_LIFT;
        pos[i++] = z;
      }
    }
    const attribute = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    attribute.needsUpdate = true;
    this.material.color.setHex(color);
    this.material.opacity = opacity;
    this.mesh.visible = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

/** Zu jedem Objekt der Simulation (mit Id) ein Mesh: anlegen, nachführen, entfernen. */
class EntityMeshes<T extends { id: number }> {
  private readonly meshes = new Map<number, THREE.Object3D>();

  constructor(
    private readonly root: THREE.Group,
    private readonly build: (entity: T) => THREE.Object3D,
    private readonly place: (mesh: THREE.Object3D, entity: T) => void,
  ) {}

  sync(entities: readonly T[]): void {
    const seen = new Set<number>();
    for (const entity of entities) {
      seen.add(entity.id);
      let mesh = this.meshes.get(entity.id);
      if (!mesh) {
        mesh = this.build(entity);
        this.meshes.set(entity.id, mesh);
        this.root.add(mesh);
      }
      this.place(mesh, entity);
    }
    for (const [id, mesh] of this.meshes) {
      if (seen.has(id)) continue;
      this.root.remove(mesh);
      disposeObject(mesh);
      this.meshes.delete(id);
    }
  }

  clear(): void {
    this.meshes.clear();
  }
}

/** Ein Strahl vom Himmel (Luftschlag, Blitz), der schnell verblasst. */
interface Beam {
  mesh: THREE.Mesh;
  left: number;
  life: number;
}

export class ItemViews {
  readonly root = new THREE.Group();
  private readonly crates: THREE.Group[] = [];
  private readonly crateScale: number[] = [];
  private readonly crateSpeed: number[] = [];
  /** Hülle der Würfel: eine Farbe für alle, die langsam durch warme Töne wandert. */
  private readonly crateShell = new THREE.MeshPhongMaterial({ color: 0xffc533, transparent: true, opacity: 0.72, shininess: 120, specular: 0xffffff, depthWrite: false });
  /** Innen leuchtet der Würfel leicht (Rückseiten, additiv). */
  private readonly crateInner = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, side: THREE.BackSide, depthWrite: false, blending: THREE.AdditiveBlending });
  private readonly rockets = new Map<number, THREE.Group>();
  /** Kurze Effekte: Feuerbälle, Schockwellen-Ringe, Staubdome. */
  private readonly effects: { mesh: THREE.Mesh; life: number; left: number; grow: number; kind: 'fire' | 'ring' | 'dome' }[] = [];
  /** Comic-Wörter und Item-Symbole, die über den Köpfen aufploppen. */
  private readonly pops: { sprite: THREE.Sprite; life: number; left: number; size: number; baseY: number; rise: number; spin: number }[] = [];
  private readonly popTextures = new Map<string, { texture: THREE.CanvasTexture; aspect: number }>();
  /** Fadenkreuze beim Zielen (Schuss, Schrotflinte, Raketen, Blitz): rot auf Gegnern, weiss am Zielpunkt. */
  private readonly reticles: THREE.Sprite[] = [];
  private reticleCount = 0;
  private reticleTexture: THREE.CanvasTexture | null = null;
  private readonly tracers: Tracer[] = [];
  private readonly dir = new THREE.Vector3();
  private readonly patches: GroundPatch[] = [];
  private patchCount = 0;
  private time = 0;
  private alpha = 1;
  private readonly beams: Beam[] = [];
  private readonly carts: EntityMeshes<Cart>;
  private readonly strikes: EntityMeshes<ItemSystem['strikes'][number]>;
  private readonly clouds: EntityMeshes<ItemSystem['clouds'][number]>;
  /** Punkte des Flugbogens (Vorschau Bauchklatscher, Wurf-Items). */
  private readonly arcDots: THREE.InstancedMesh;
  private arcCount = 0;
  private readonly dotMatrix = new THREE.Matrix4();
  private readonly dotColor = new THREE.Color();
  /** Laser der Zielfernrohre: Strahl und Leuchtpunkt am Ende. */
  private readonly lasers: { beam: THREE.Mesh; dot: THREE.Mesh }[] = [];
  private readonly laserBeamMat = new THREE.MeshBasicMaterial({ color: TARGET_COLOR, transparent: true, opacity: 0.55, fog: false, depthWrite: false, blending: THREE.AdditiveBlending });
  private readonly laserDotMat = new THREE.MeshBasicMaterial({ color: 0xff5060, transparent: true, opacity: 0.95, fog: false, depthWrite: false });

  constructor(private readonly items: ItemSystem) {
    const sim = items.sim;
    this.carts = new EntityMeshes(this.root, () => buildCart(), (mesh, cart) => {
      const a = this.alpha;
      mesh.position.set(
        cart.prevPos.x + (cart.pos.x - cart.prevPos.x) * a,
        cart.prevPos.y + (cart.pos.y - cart.prevPos.y) * a,
        cart.prevPos.z + (cart.pos.z - cart.prevPos.z) * a,
      );
      let dy = cart.yaw - cart.prevYaw;
      if (dy > Math.PI) dy -= Math.PI * 2;
      if (dy < -Math.PI) dy += Math.PI * 2;
      mesh.rotation.y = cart.prevYaw + dy * a;
      // Räder drehen, Lenkrad dreht mit, Blinken kurz vor dem Verschwinden.
      const wheels = mesh.userData.wheels as THREE.Object3D[];
      for (const wheel of wheels) wheel.rotation.x += cart.speed * 0.016 * 2.5;
      (mesh.userData.wheel as THREE.Object3D).rotation.z = -cart.steer * 0.8;
      const left = (ITEMS_BY_ID.get('caddykarre')?.params.lifetime ?? 45) - cart.age;
      mesh.visible = left > 3 || Math.floor(this.time * 8) % 2 === 0;
    });
    this.strikes = new EntityMeshes(this.root, () => new THREE.Group(), (mesh, strike) => {
      // Warnung: der Kreis wird mit GroundPatch gezeichnet (siehe drawStrikes); hier nur ein Marker-Stab.
      mesh.position.set(strike.pos.x, strike.pos.y, strike.pos.z);
    });
    this.clouds = new EntityMeshes(this.root, () => buildCloud(), (mesh, cloud) => {
      mesh.position.set(cloud.pos.x, cloud.pos.y + Math.sin(this.time * 1.3 + cloud.id) * 0.3, cloud.pos.z);
      mesh.rotation.y = this.time * 0.2;
      mesh.scale.setScalar(1.5); // so breit wie der Blitzradius (6 m)
      const flash = mesh.userData.flash as THREE.MeshBasicMaterial;
      flash.opacity = Math.max(0, flash.opacity - 0.06);
    });
    this.arcDots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.13, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }), ARC_DOTS_MAX);
    this.arcDots.count = 0;
    this.arcDots.frustumCulled = false;
    this.root.add(this.arcDots);
    // Krawall-Würfel: abgerundete, glänzende Hülle in wechselnden Farben, darin ein weisser Funkelstern.
    const shellGeo = new RoundedBoxGeometry(1.1, 1.1, 1.1, 4, 0.24);
    const sparkle = new THREE.Shape();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 2;
      const r = i % 2 === 0 ? 0.36 : 0.11;
      if (i === 0) sparkle.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else sparkle.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    const gemGeo = new THREE.ExtrudeGeometry(sparkle, { depth: 0.08, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 3 });
    gemGeo.center();
    const gemMat = toy(0xffffff, { emissive: 0xfff2b0, rim: 0.3 });
    for (const crate of items.crates) {
      const group = new THREE.Group();
      const spin = new THREE.Group();
      const shell = new THREE.Mesh(shellGeo, this.crateShell);
      shell.renderOrder = 2;
      const inner = new THREE.Mesh(shellGeo, this.crateInner);
      inner.scale.setScalar(0.9);
      inner.renderOrder = 1;
      const gem = new THREE.Mesh(gemGeo, gemMat);
      gem.castShadow = true;
      spin.add(gem, inner, shell);
      spin.rotation.set(0.25, 0, 0.18);
      group.add(spin);
      group.userData.spin = spin;
      group.userData.gem = gem;
      group.position.set(crate.pos.x, crate.pos.y, crate.pos.z);
      this.root.add(group);
      this.crates.push(group);
      this.crateScale.push(1);
      this.crateSpeed.push(0);
    }
  }

  /** Schusslinie zeigen; sie verblasst von selbst. */
  addTracer(from: Vec3, to: Vec3, hit: boolean, heavy = false): void {
    const length = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
    if (length < 0.01) return;
    const width = heavy ? 0.11 : 0.05;
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(width, width, length, 5),
      new THREE.MeshBasicMaterial({ color: hit ? 0xfff2a8 : 0xffffff, transparent: true, opacity: 0.95, fog: false }),
    );
    mesh.position.set((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
    this.dir.set(to.x - from.x, to.y - from.y, to.z - from.z).normalize();
    mesh.quaternion.setFromUnitVectors(UP, this.dir);
    this.root.add(mesh);
    this.tracers.push({ mesh, left: TRACER_LIFE });
  }

  /**
   * Ziel-Vorschau für alle, die gerade ihre Item-Karte halten: Reichweite in der Farbe der Item-Kategorie,
   * rote Fadenkreuze unter allen, die es treffen würde. Liegt in der gemeinsamen Szene – das Ziel sieht also
   * auch in seiner eigenen Kachel, dass jemand auf es anlegt.
   */
  updatePreviews(players: readonly PlayerSim[]): void {
    this.patchCount = 0;
    this.arcCount = 0;
    this.reticleCount = 0;
    const tapTime = this.items.sim.bal.items.tapHoldTime;
    for (const player of players) {
      // Erst nach der Antipp-Zeit: Ein kurzer Tipp soll nicht aufblitzen.
      if (!player.aimingItem || player.itemAimTime < tapTime) continue;
      const preview = this.items.preview(player);
      if (preview) this.drawPreview(player, preview);
    }
    this.drawStrikes();
    this.drawSlams();
    this.drawLasers();
    for (let i = this.patchCount; i < this.patches.length; i++) this.patches[i].mesh.visible = false;
    for (let i = this.reticleCount; i < this.reticles.length; i++) this.reticles[i].visible = false;
    this.arcDots.count = this.arcCount;
    this.arcDots.instanceMatrix.needsUpdate = true;
    if (this.arcDots.instanceColor) this.arcDots.instanceColor.needsUpdate = true;
  }

  /**
   * Laser aller Zielfernrohre – in der gemeinsamen Szene, also auch in der Kachel des Ziels: Wer den roten
   * Strahl auf sich sieht, kann ausweichen. Geladen wird er heller und dicker.
   */
  private drawLasers(): void {
    const lasers = this.items.lasers;
    while (this.lasers.length < lasers.length) {
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 6, 1, true), this.laserBeamMat);
      const dot = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), this.laserDotMat);
      beam.frustumCulled = dot.frustumCulled = false;
      this.root.add(beam, dot);
      this.lasers.push({ beam, dot });
    }
    this.lasers.forEach((mesh, i) => {
      const laser = lasers[i];
      mesh.beam.visible = mesh.dot.visible = laser !== undefined;
      if (!laser) return;
      const { from, to } = laser;
      const length = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
      // Erst ab etwas vor dem Lauf zeichnen, damit der Strahl nicht im eigenen Bild klebt.
      const start = Math.min(1.2, length * 0.5);
      this.dir.set(to.x - from.x, to.y - from.y, to.z - from.z).normalize();
      const visible = length - start;
      const ready = laser.charge >= 1;
      const width = ready ? 0.035 : 0.02;
      mesh.beam.scale.set(width, visible, width);
      mesh.beam.position.set(from.x + this.dir.x * (start + visible / 2), from.y + this.dir.y * (start + visible / 2), from.z + this.dir.z * (start + visible / 2));
      mesh.beam.quaternion.setFromUnitVectors(UP, this.dir);
      const pulse = 0.5 + 0.5 * Math.sin(this.time * (ready ? 22 : 10));
      mesh.dot.position.set(to.x - this.dir.x * 0.05, to.y - this.dir.y * 0.05, to.z - this.dir.z * 0.05);
      mesh.dot.scale.setScalar((ready ? 0.16 : 0.11) + 0.05 * pulse);
    });
    this.laserBeamMat.opacity = lasers.some((l) => l.charge >= 1) ? 0.8 : 0.5;
  }

  /** Textur des Fadenkreuzes: Kreis mit vier Strichen und Punkt in der Mitte (weiss, wird eingefärbt). */
  private reticleMap(): THREE.CanvasTexture {
    if (this.reticleTexture) return this.reticleTexture;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const c = 64;
      ctx.lineCap = 'round';
      for (const [width, style] of [
        [14, 'rgba(20,14,30,0.55)'],
        [7, '#ffffff'],
      ] as const) {
        ctx.strokeStyle = style;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.arc(c, c, 38, 0, Math.PI * 2);
        ctx.stroke();
        for (let k = 0; k < 4; k++) {
          const a = (k * Math.PI) / 2;
          ctx.beginPath();
          ctx.moveTo(c + Math.cos(a) * 24, c + Math.sin(a) * 24);
          ctx.lineTo(c + Math.cos(a) * 56, c + Math.sin(a) * 56);
          ctx.stroke();
        }
      }
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(c, c, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    this.reticleTexture = new THREE.CanvasTexture(canvas);
    this.reticleTexture.colorSpace = THREE.SRGBColorSpace;
    return this.reticleTexture;
  }

  /** Ein Fadenkreuz zeichnen: `locked` = auf einem Gegner (rot, dreht sich, pulsiert). */
  private reticle(x: number, y: number, z: number, locked: boolean): void {
    let sprite = this.reticles[this.reticleCount];
    if (!sprite) {
      // Bildschirmfest: gleich gross, egal wie weit das Ziel weg ist.
      sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.reticleMap(), transparent: true, depthTest: false, depthWrite: false, fog: false, sizeAttenuation: false }));
      sprite.renderOrder = 19;
      this.root.add(sprite);
      this.reticles.push(sprite);
    }
    this.reticleCount++;
    sprite.visible = true;
    sprite.position.set(x, y, z);
    const material = sprite.material;
    material.color.setHex(locked ? 0xff3b3b : 0xffffff);
    material.opacity = locked ? 0.95 : 0.7;
    material.rotation = locked ? this.time * 2.2 : 0;
    const size = locked ? 0.085 + 0.01 * Math.sin(this.time * 12) : 0.06;
    sprite.scale.set(size, size, 1);
  }

  /** Gepunkteter Bogen von (x0, y0, z0) nach (x1, y1, z1) mit Scheitel `height` über dem Start. */
  private drawArc(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, height: number, color: number): void {
    const n = 18;
    this.dotColor.setHex(color);
    for (let i = 1; i <= n && this.arcCount < ARC_DOTS_MAX; i++) {
      // Punkte laufen langsam nach vorn – so liest man die Flugrichtung.
      const t = Math.min(1, (i - 1 + ((this.time * 2) % 1)) / n);
      const y = y0 + (y1 - y0) * t + 4 * height * t * (1 - t);
      const scale = i === n ? 1.6 : 1;
      this.dotMatrix.makeScale(scale, scale, scale).setPosition(x0 + (x1 - x0) * t, y, z0 + (z1 - z0) * t);
      this.arcDots.setMatrixAt(this.arcCount, this.dotMatrix);
      this.arcDots.setColorAt(this.arcCount, this.dotColor);
      this.arcCount++;
    }
  }

  private patch(): GroundPatch {
    if (this.patchCount === this.patches.length) {
      const patch = new GroundPatch();
      this.patches.push(patch);
      this.root.add(patch.mesh);
    }
    return this.patches[this.patchCount++];
  }

  /** Luftschlag-Warnung: roter Kreis, der sich bis zum Einschlag von aussen füllt. Für alle sichtbar. */
  private drawStrikes(): void {
    const sim = this.items.sim;
    const params = ITEMS_BY_ID.get('himmelspost')?.params;
    if (!params) return;
    const water = sim.hole.waterLevel;
    const height = (x: number, z: number) => Math.max(sim.terrain.heightAt(x, z), water ?? -Infinity);
    const blink = Math.floor(this.time * 10) % 2 === 0;
    for (const strike of this.items.strikes) {
      const t = 1 - strike.left / params.warning;
      const r = params.radius;
      const { x, z } = strike.pos;
      const ring = (r0: number, r1: number) => (u: number, v: number): [number, number] => {
        const a = u * Math.PI * 2;
        const rr = r0 + (r1 - r0) * v;
        return [x + Math.sin(a) * rr, z + Math.cos(a) * rr];
      };
      this.patch().set(ring(0, r), height, TARGET_COLOR, 0.12 + 0.2 * t);
      this.patch().set(ring(r * (1 - t), r), height, TARGET_COLOR, 0.35);
      this.patch().set(ring(r - 0.4, r), height, blink ? 0xffffff : TARGET_COLOR, 0.9);
    }
  }

  /** Bauchklatscher im Anflug: Einschlagkreis am Boden, für alle sichtbar – wer ihn sieht, kann wegrennen. */
  private drawSlams(): void {
    const sim = this.items.sim;
    const radius = ITEMS_BY_ID.get('bauchklatscher')?.params.radius ?? 7;
    const water = sim.hole.waterLevel;
    const height = (x: number, z: number) => Math.max(sim.terrain.heightAt(x, z), water ?? -Infinity);
    const blink = Math.floor(this.time * 12) % 2 === 0;
    for (const player of sim.players) {
      if (!player.slamPending || !player.slamAt) continue;
      // Der Kreis folgt dem echten Flug: Mitte unter dem Spieler, sobald er sinkt.
      const t = Math.min(1, player.slamTime / 0.9);
      const x = player.slamAt.x + (player.pos.x - player.slamAt.x) * (player.vel.y < 0 ? 0.6 : 0);
      const z = player.slamAt.z + (player.pos.z - player.slamAt.z) * (player.vel.y < 0 ? 0.6 : 0);
      const ring = (r0: number, r1: number) => (u: number, v: number): [number, number] => {
        const a = u * Math.PI * 2;
        const rr = r0 + (r1 - r0) * v;
        return [x + Math.sin(a) * rr, z + Math.cos(a) * rr];
      };
      this.patch().set(ring(0, radius), height, 0xff7a1a, 0.12 + 0.18 * t);
      this.patch().set(ring(radius * (1 - t), radius), height, 0xff7a1a, 0.3);
      this.patch().set(ring(radius - 0.45, radius), height, blink ? 0xffffff : TARGET_COLOR, 0.9);
    }
  }

  /** Explosion: Feuerball, der aufbläht und verblasst, dazu ein Schockwellen-Ring am Boden. */
  addExplosion(x: number, y: number, z: number, radius: number): void {
    const fire = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1, 2),
      new THREE.MeshBasicMaterial({ color: 0xffb02e, transparent: true, opacity: 0.95, depthWrite: false, fog: false }),
    );
    fire.position.set(x, y + 0.4, z);
    fire.scale.setScalar(0.4);
    this.root.add(fire);
    this.effects.push({ mesh: fire, life: 0.65, left: 0.65, grow: radius * 0.75, kind: 'fire' });
    const core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color: 0xfffbe0, transparent: true, opacity: 1, depthWrite: false, fog: false }),
    );
    core.position.copy(fire.position);
    core.scale.setScalar(0.3);
    this.root.add(core);
    this.effects.push({ mesh: core, life: 0.26, left: 0.26, grow: radius * 0.45, kind: 'fire' });
    this.addShockwave(x, y, z, radius, 0xffd27a);
  }

  /** Flacher Ring, der sich am Boden bis `radius` ausbreitet (Aufprall, Explosion). */
  addShockwave(x: number, y: number, z: number, radius: number, color: number, life = 0.65): void {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1, 0.08, 6, 48).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, fog: false }),
    );
    ring.position.set(x, y + 0.25, z);
    ring.scale.setScalar(0.3);
    this.root.add(ring);
    this.effects.push({ mesh: ring, life, left: life, grow: radius, kind: 'ring' });
  }

  /** Halbkugel aus Staub, die beim Aufprall aufbläht (Bauchklatscher). */
  addDustDome(x: number, y: number, z: number, radius: number): void {
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(1, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xfff3dc, transparent: true, opacity: 0.55, depthWrite: false, fog: false, side: THREE.DoubleSide }),
    );
    dome.position.set(x, y, z);
    dome.scale.set(0.5, 0.25, 0.5);
    this.root.add(dome);
    this.effects.push({ mesh: dome, life: 0.8, left: 0.8, grow: radius, kind: 'dome' });
  }

  /**
   * Comic-Wort in einem Zackenstern ("KAWUMM!") oder ein Item-Symbol, das über (x, y, z) aufploppt,
   * kurz nachfedert, aufsteigt und verblasst. Immer vor der Szene gezeichnet, damit es lesbar bleibt.
   */
  addPop(text: string, x: number, y: number, z: number, options: { color?: string; burst?: boolean; size?: number; life?: number; rise?: number; spin?: number } = {}): void {
    const burst = options.burst ?? true;
    const color = options.color ?? '#ffd23a';
    const { texture, aspect } = this.popTexture(text, color, burst);
    const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false, fog: false });
    const sprite = new THREE.Sprite(material);
    sprite.renderOrder = 20;
    sprite.position.set(x, y, z);
    sprite.center.set(0.5, 0.2);
    sprite.scale.set(0.01, 0.01, 1);
    sprite.userData.aspect = aspect;
    this.root.add(sprite);
    const life = options.life ?? 1.1;
    this.pops.push({ sprite, life, left: life, size: options.size ?? 1.6, baseY: y, rise: options.rise ?? 1.2, spin: options.spin ?? (Math.random() - 0.5) * 0.3 });
  }

  private popTexture(text: string, color: string, burst: boolean): { texture: THREE.CanvasTexture; aspect: number } {
    const key = `${text}|${color}|${burst}`;
    const cached = this.popTextures.get(key);
    if (cached) return cached;
    const canvas = document.createElement('canvas');
    const w = burst ? 512 : 192;
    const h = burst ? 320 : 192;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.lineJoin = 'round';
      if (burst) {
        // Zackenstern hinter dem Wort.
        const spikes = 14;
        ctx.beginPath();
        for (let i = 0; i <= spikes * 2; i++) {
          const a = (i / (spikes * 2)) * Math.PI * 2;
          const r = i % 2 === 0 ? 1 : 0.72 + ((i * 37) % 7) * 0.025;
          const px = w / 2 + Math.cos(a) * r * (w * 0.47);
          const py = h / 2 + Math.sin(a) * r * (h * 0.46);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.strokeStyle = '#2b1d3a';
        ctx.lineWidth = 12;
        ctx.stroke();
        ctx.fill();
        const size = Math.min(96, Math.floor((w * 0.72) / Math.max(4, text.length * 0.62)));
        ctx.font = `900 ${size}px "Trebuchet MS", "Arial Black", system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 14;
        ctx.strokeStyle = '#2b1d3a';
        ctx.strokeText(text, w / 2, h / 2 + 4);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(text, w / 2, h / 2 + 4);
      } else {
        // Item-Symbol auf einer runden Plakette.
        ctx.beginPath();
        ctx.arc(w / 2, h / 2, w * 0.44, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 12;
        ctx.fill();
        ctx.stroke();
        ctx.font = `${Math.floor(w * 0.5)}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, w / 2, h / 2 + 6);
      }
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const entry = { texture, aspect: w / h };
    this.popTextures.set(key, entry);
    return entry;
  }

  private updatePops(dt: number): void {
    for (let i = this.pops.length - 1; i >= 0; i--) {
      const pop = this.pops[i];
      pop.left -= dt;
      const t = 1 - Math.max(0, pop.left) / pop.life;
      // Aufploppen mit Überschwingen, dann ruhig stehen, zum Schluss verblassen.
      const k = t < 0.12 ? (t / 0.12) * 1.3 : t < 0.24 ? 1.3 - ((t - 0.12) / 0.12) * 0.3 : 1;
      const s = pop.size * k;
      const aspect = pop.sprite.userData.aspect as number;
      pop.sprite.scale.set(s * aspect, s, 1);
      pop.sprite.position.y = pop.baseY + pop.rise * (1 - (1 - t) * (1 - t));
      const material = pop.sprite.material;
      material.rotation = pop.spin * (1 - t);
      material.opacity = t > 0.7 ? 1 - (t - 0.7) / 0.3 : 1;
      if (pop.left <= 0) {
        this.root.remove(pop.sprite);
        material.dispose(); // die Textur bleibt im Zwischenspeicher
        this.pops.splice(i, 1);
      }
    }
  }

  private updateEffects(dt: number): void {
    this.updatePops(dt);
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const fx = this.effects[i];
      fx.left -= dt;
      const t = 1 - Math.max(0, fx.left) / fx.life;
      // Schnell aufblähen, langsam auslaufen.
      const ease = 1 - (1 - t) * (1 - t) * (1 - t);
      const mat = fx.mesh.material as THREE.MeshBasicMaterial;
      if (fx.kind === 'ring') {
        fx.mesh.scale.set(0.3 + fx.grow * ease, 1 + (1 - t) * 2, 0.3 + fx.grow * ease);
        mat.opacity = 0.9 * (1 - t);
      } else if (fx.kind === 'dome') {
        const r = 0.5 + fx.grow * ease;
        fx.mesh.scale.set(r, r * 0.35, r);
        mat.opacity = 0.55 * (1 - t);
      } else {
        fx.mesh.scale.setScalar(0.3 + fx.grow * ease);
        mat.opacity = (1 - t * t) * 0.95;
        // Feuerball kühlt ab: gelb → orange → rauchgrau.
        mat.color.setHSL(0.1 - t * 0.08, 1 - t * 0.7, 0.62 - t * 0.25);
      }
      if (fx.left <= 0) {
        this.root.remove(fx.mesh);
        disposeObject(fx.mesh);
        this.effects.splice(i, 1);
      }
    }
  }

  /** Strahl vom Himmel bis (x, y, z): Einschlag des Luftschlags oder Blitz der Wolke. */
  addBeam(x: number, y: number, z: number, fromY: number, color: number, width: number): void {
    const length = Math.max(1, fromY - y);
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(width, width * 0.6, length, 8, 1, true),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, fog: false, depthWrite: false, side: THREE.DoubleSide }),
    );
    mesh.position.set(x, y + length / 2, z);
    this.root.add(mesh);
    this.beams.push({ mesh, left: 0.35, life: 0.35 });
  }

  /** Wolke blitzt: kurz hell. */
  flashCloud(x: number, z: number): void {
    for (const child of this.root.children) {
      const flash = child.userData.flash as THREE.MeshBasicMaterial | undefined;
      if (flash && Math.hypot(child.position.x - x, child.position.z - z) < 1.5) flash.opacity = 0.9;
    }
  }

  private drawPreview(player: PlayerSim, preview: ItemPreview): void {
    const sim = this.items.sim;
    const water = sim.hole.waterLevel;
    const height = (x: number, z: number) => Math.max(sim.terrain.heightAt(x, z), water ?? -Infinity);
    const def = ITEMS_BY_ID.get(preview.itemId);
    const color = def ? ITEM_CATEGORIES[def.category].color : 0xffffff;
    const px = player.pos.x;
    const pz = player.pos.z;
    const yaw = preview.yaw;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 8);
    /** Ring um (cx, cz) von Radius r0 bis r1. */
    const ring = (cx: number, cz: number, r0: number, r1: number) => (u: number, v: number): [number, number] => {
      const a = u * Math.PI * 2;
      const r = r0 + (r1 - r0) * v;
      return [cx + Math.sin(a) * r, cz + Math.cos(a) * r];
    };
    /** Band in Blickrichtung von `from` bis `to` Meter, `width` breit. */
    const band = (from: number, to: number, width: number) => (u: number, v: number): [number, number] => {
      const d = from + (to - from) * u;
      const side = (v - 0.5) * width;
      return [px + sin * d + cos * side, pz + cos * d - sin * side];
    };

    switch (preview.shape) {
      case 'line':
        this.patch().set(band(0.8, preview.reach, 0.45), height, color, 0.55);
        // Endpunkt: wo der Schuss ankommt (oder an der Deckung hängen bleibt).
        if (preview.reach < preview.range - 0.5) {
          this.patch().set(band(preview.reach, preview.range, 0.2), height, 0xffffff, 0.18);
        }
        // Fadenkreuz: auf dem Gegner, den der Schuss trifft – sonst weiss am Ende der Schusslinie.
        if (preview.targets.length > 0) {
          for (const id of preview.targets) {
            const target = sim.getPlayer(id);
            if (target) this.reticle(target.pos.x, target.pos.y + 1.1, target.pos.z, true);
          }
        } else {
          const ex = px + sin * preview.reach;
          const ez = pz + cos * preview.reach;
          this.reticle(ex, Math.max(height(ex, ez), player.pos.y) + 1.1, ez, false);
        }
        if (preview.radius > 0) {
          // Knallrohr: Explosionskreis am Ende der Flugbahn.
          const ex = px + sin * preview.reach;
          const ez = pz + cos * preview.reach;
          this.patch().set(ring(ex, ez, preview.radius - 0.35, preview.radius), height, color, 0.6 + 0.3 * pulse);
        }
        break;
      case 'cone': {
        const half = ((preview.coneDeg * Math.PI) / 180) / 2;
        this.patch().set((u, v) => {
          const a = yaw - half + 2 * half * v;
          const r = 0.8 + (preview.range - 0.8) * u;
          return [px + Math.sin(a) * r, pz + Math.cos(a) * r];
        }, height, color, 0.32);
        // Fadenkreuze auf allen, die es erwischt – sonst eins mitten im Kegel.
        for (const id of preview.targets) {
          const target = sim.getPlayer(id);
          if (target) this.reticle(target.pos.x, target.pos.y + 1.1, target.pos.z, true);
        }
        if (preview.targets.length === 0) {
          const cx = px + sin * preview.range * 0.6;
          const cz = pz + cos * preview.range * 0.6;
          this.reticle(cx, Math.max(height(cx, cz), player.pos.y) + 1.1, cz, false);
        }
        break;
      }
      case 'lock':
        // Reichweite als Ring um den Spieler; das Ziel bekommt zusätzlich eine Linie.
        this.patch().set(ring(px, pz, preview.range - 0.5, preview.range), height, color, 0.5);
        for (const id of preview.targets) {
          const target = sim.getPlayer(id);
          if (!target) continue;
          const dx = target.pos.x - px;
          const dz = target.pos.z - pz;
          this.patch().set((u, v) => {
            const side = (v - 0.5) * 0.3;
            const length = Math.hypot(dx, dz) || 1;
            return [px + dx * u + (dz / length) * side, pz + dz * u - (dx / length) * side];
          }, height, TARGET_COLOR, 0.45);
        }
        break;
      case 'arc': {
        // Sprungbogen und Landepunkt.
        if (!preview.at) break;
        const { x: lx, y: ly, z: lz } = preview.at;
        const params = def?.params;
        this.drawArc(px, player.pos.y + 0.5, pz, lx, ly + 0.3, lz, params?.height ?? 6, 0xffffff);
        if (preview.radius > 0) {
          // Bauchklatscher: Wirkungskreis des Aufpralls.
          this.patch().set(ring(lx, lz, 0, preview.radius), height, color, 0.14 + 0.14 * pulse);
          this.patch().set(ring(lx, lz, preview.radius - 0.4, preview.radius), height, 0xffffff, 0.8);
        } else {
          this.patch().set(ring(lx, lz, 0, 1.6), height, color, 0.3 + 0.25 * pulse);
          this.patch().set(ring(lx, lz, 1.6, 2.0), height, 0xffffff, 0.7);
        }
        break;
      }
      case 'scope':
        // Der Laser kommt aus drawLasers; am Boden nur ein kleiner Ring, wo man steht.
        this.patch().set(ring(px, pz, 0.7, 0.9), height, TARGET_COLOR, 0.5);
        break;
      case 'place': {
        // Wird direkt vor dem Spieler abgestellt.
        const back = preview.range;
        const cx = px + sin * back;
        const cz = pz + cos * back;
        this.patch().set(ring(cx, cz, 0.5, 0.8 + 0.2 * pulse), height, color, 0.7);
        break;
      }
      case 'area': {
        if (!preview.at) break;
        const { x: ax, y: ay, z: az } = preview.at;
        // Wurfbogen vom Spieler zum Zielkreis – so sieht man auch auf grosse Entfernung, wohin es geht.
        const dist = Math.hypot(ax - px, az - pz);
        this.drawArc(px, player.pos.y + 1.4, pz, ax, ay + 0.3, az, Math.min(14, 2 + dist * 0.25), color);
        this.patch().set(ring(ax, az, 0, preview.radius), height, color, 0.15 + 0.15 * pulse);
        this.patch().set(ring(ax, az, preview.radius - 0.4, preview.radius), height, color, 0.85);
        // Fadenkreuz in der Mitte.
        this.patch().set((u, v) => [ax + (u - 0.5) * preview.radius * 0.8, az + (v - 0.5) * 0.3], height, 0xffffff, 0.8);
        this.patch().set((u, v) => [ax + (v - 0.5) * 0.3, az + (u - 0.5) * preview.radius * 0.8], height, 0xffffff, 0.8);
        break;
      }
      case 'self':
        this.patch().set(ring(px, pz, 1.0, 1.4 + 0.3 * pulse), height, color, 0.55);
        break;
    }
    // Fadenkreuz unter jedem, den es treffen würde.
    for (const id of preview.targets) {
      const target = sim.getPlayer(id);
      if (!target) continue;
      this.patch().set(ring(target.pos.x, target.pos.z, 1.1, 1.5 + 0.2 * pulse), height, TARGET_COLOR, 0.85);
    }
  }

  update(dt: number, particles: Particles, alpha = 1): void {
    this.time += dt;
    this.alpha = alpha;
    this.updateEffects(dt);
    const sim = this.items.sim;
    this.carts.sync(sim.carts.carts);
    this.strikes.sync(this.items.strikes);
    this.clouds.sync(this.items.clouds);
    // Regen unter den Wolken.
    for (const cloud of this.items.clouds) {
      if (Math.random() < dt * 50) {
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * 5;
        particles.burst(cloud.pos.x + Math.sin(a) * r, cloud.pos.y - 0.8, cloud.pos.z + Math.cos(a) * r, {
          count: 1,
          colors: [0x7fa8d9, 0xa9c8ee],
          speed: 0.1,
          up: -6,
          life: 1.2,
          gravity: 8,
        });
      }
    }
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const beam = this.beams[i];
      beam.left -= dt;
      (beam.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, beam.left / beam.life) * 0.9;
      beam.mesh.scale.x = beam.mesh.scale.z = 0.5 + beam.left / beam.life;
      if (beam.left <= 0) {
        this.root.remove(beam.mesh);
        disposeObject(beam.mesh);
        this.beams.splice(i, 1);
      }
    }

    // Würfel: drehen sich, schweben auf und ab und ploppen nach dem Wiedererscheinen federnd auf.
    const active = this.items.enabled.length > 0;
    // Regenbogen: der Farbton wandert langsam einmal rundherum.
    this.crateShell.color.setHSL((this.time * 0.12) % 1, 0.95, 0.6);
    this.crateShell.emissive.setHSL((this.time * 0.12) % 1, 0.9, 0.22);
    this.crateInner.color.setHSL((this.time * 0.12 + 0.5) % 1, 0.8, 0.5);
    this.items.crates.forEach((crate, i) => {
      const group = this.crates[i];
      const target = active && crate.respawnLeft === 0 ? 1 : 0;
      if (target === 0) {
        // Geplatzt: sofort weg (die Partikel übernehmen).
        this.crateScale[i] = 0;
        this.crateSpeed[i] = 0;
      } else {
        // Feder mit wenig Dämpfung: schiesst über 1 hinaus und schwingt ein.
        const k = 160;
        const damping = 9;
        this.crateSpeed[i] += ((1 - this.crateScale[i]) * k - this.crateSpeed[i] * damping) * dt;
        this.crateScale[i] += this.crateSpeed[i] * dt;
      }
      const scale = this.crateScale[i];
      group.visible = scale > 0.02;
      group.scale.setScalar(Math.max(0, scale));
      group.rotation.y = this.time * 1.3 + i * 0.7;
      (group.userData.gem as THREE.Object3D).rotation.y = -this.time * 2.2;
      group.position.y = crate.pos.y + Math.sin(this.time * 2.4 + i * 0.9) * 0.18;
    });

    // Suchdackel: Körper in Flugrichtung, dahinter eine Rauchspur.
    const seen = new Set<number>();
    for (const rocket of this.items.rockets) {
      seen.add(rocket.id);
      let group = this.rockets.get(rocket.id);
      if (!group) {
        group = rocket.kind === 'rakete' ? buildBlastRocket() : this.buildRocket();
        this.rockets.set(rocket.id, group);
        this.root.add(group);
      }
      group.position.set(rocket.pos.x, rocket.pos.y, rocket.pos.z);
      this.dir.set(rocket.dir.x, rocket.dir.y, rocket.dir.z);
      group.quaternion.setFromUnitVectors(UP, this.dir);
      if (rocket.kind === 'rakete') {
        // Rakete: drehen, Flamme flackert, dicke Rauchspur mit Funken.
        group.rotateY(rocket.age * 14);
        const flame = group.userData.flame as THREE.Object3D;
        flame.scale.set(1, 0.8 + Math.random() * 0.7, 1);
        const bx = rocket.pos.x - rocket.dir.x * 0.75;
        const by = rocket.pos.y - rocket.dir.y * 0.75;
        const bz = rocket.pos.z - rocket.dir.z * 0.75;
        particles.burst(bx, by, bz, { count: 3, colors: [0xf2f2f2, 0xd8d8d8, 0xbdbdbd], speed: 0.5, up: 0.5, life: 0.9, gravity: -0.8 });
        particles.burst(bx, by, bz, { count: 1, colors: [0xffd53b, 0xff7a1a], speed: 1.5, up: 0.2, life: 0.25 });
        continue;
      }
      particles.burst(rocket.pos.x - rocket.dir.x * 0.6, rocket.pos.y - rocket.dir.y * 0.6, rocket.pos.z - rocket.dir.z * 0.6, {
        count: 2,
        colors: [0xffffff, 0xffd9a0, 0xff9a3c],
        speed: 0.8,
        up: 0.6,
        life: 0.45,
        gravity: -1,
      });
    }
    for (const [id, group] of this.rockets) {
      if (seen.has(id)) continue;
      this.root.remove(group);
      disposeObject(group);
      this.rockets.delete(id);
    }

    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tracer = this.tracers[i];
      tracer.left -= dt;
      (tracer.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, tracer.left / TRACER_LIFE);
      if (tracer.left <= 0) {
        this.root.remove(tracer.mesh);
        disposeObject(tracer.mesh);
        this.tracers.splice(i, 1);
      }
    }
  }

  /** Der Suchdackel: ein braunes Würstchen mit Kopf, Ohren und rotem Halsband – fliegt mit der Nase voran (+Y). */
  private buildRocket(): THREE.Group {
    const group = new THREE.Group();
    const fur = new THREE.MeshLambertMaterial({ color: 0x9a5a2c });
    const dark = new THREE.MeshLambertMaterial({ color: 0x5e3416 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.8, 3, 8), fur);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), fur);
    head.position.y = 0.68;
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 5), new THREE.MeshBasicMaterial({ color: 0x1a1a1a }));
    nose.position.y = 0.9;
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.05, 5, 10), new THREE.MeshLambertMaterial({ color: 0xff4b4b }));
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.46;
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.26, 0.16), dark);
      ear.position.set(side * 0.22, 0.6, 0);
      ear.rotation.z = side * 0.5;
      group.add(ear);
    }
    group.add(body, head, nose, collar);
    return group;
  }

  dispose(): void {
    for (const patch of this.patches) patch.dispose();
    this.patches.length = 0;
    disposeObject(this.root);
    this.root.clear();
    this.rockets.clear();
    this.effects.length = 0;
    for (const pop of this.pops) pop.sprite.material.dispose();
    this.pops.length = 0;
    for (const entry of this.popTextures.values()) entry.texture.dispose();
    this.popTextures.clear();
    for (const sprite of this.reticles) sprite.material.dispose();
    this.reticles.length = 0;
    this.reticleTexture?.dispose();
    this.reticleTexture = null;
    this.tracers.length = 0;
    this.beams.length = 0;
    for (const set of [this.carts, this.strikes, this.clouds]) set.clear();
  }
}

// ───────────────────────── Modelle ─────────────────────────

/** Knallrohr-Rakete: rot-weiss gestreifter Körper, runde Spitze, vier Flossen, Flamme hinten. Nase = +Y. */
function buildBlastRocket(): THREE.Group {
  const group = new THREE.Group();
  const red = toy(0xff4a3d, { rim: 0.35 });
  const white = toy(0xfff7ea, { rim: 0.35 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.7, 12), red);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.175, 0.16, 12), white);
  band.position.y = 0.1;
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 1.6, 1), white);
  nose.position.y = 0.35;
  group.add(body, band, nose);
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.26, 0.18), white);
    const a = (i / 4) * Math.PI * 2;
    fin.position.set(Math.sin(a) * 0.2, -0.28, Math.cos(a) * 0.2);
    fin.rotation.y = a;
    group.add(fin);
  }
  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.14, 0.6, 10).rotateX(Math.PI).translate(0, -0.3, 0),
    new THREE.MeshBasicMaterial({ color: 0xffc23d, transparent: true, opacity: 0.9, depthWrite: false }),
  );
  flame.position.y = -0.36;
  group.add(flame);
  group.userData.flame = flame;
  group.scale.setScalar(1.5); // auf Distanz gut erkennbar
  return group;
}

/** Golfcart: Wanne, Dach auf vier Stangen, Sitzbänke, Räder, Lenkrad. Vorn = +Z. */
function buildCart(): THREE.Group {
  const group = new THREE.Group();
  const body = toy(0xf4f1e8, { rim: 0.3 });
  const trim = toy(0x2f9f62, { rim: 0.3 });
  const dark = toy(0x2a2d33, { rim: 0.2 });
  const seat = toy(0x7a3df0, { rim: 0.25 });
  const rounded = (w: number, h: number, d: number, r: number) => new RoundedBoxGeometry(w, h, d, 3, r);
  const tub = new THREE.Mesh(rounded(1.7, 0.5, 3.0, 0.2), body);
  tub.position.y = 0.55;
  tub.castShadow = true;
  const stripe = new THREE.Mesh(rounded(1.74, 0.12, 3.04, 0.06), trim);
  stripe.position.y = 0.62;
  const hood = new THREE.Mesh(rounded(1.6, 0.4, 0.8, 0.18), body);
  hood.position.set(0, 0.9, 1.1);
  const roof = new THREE.Mesh(rounded(1.85, 0.14, 2.45, 0.07), trim);
  roof.position.set(0, 2.35, -0.2);
  roof.castShadow = true;
  // Scheinwerfer
  const lampMat = toy(0xfff4b0, { emissive: 0x6a5a10 });
  for (const x of [-0.5, 0.5]) {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), lampMat);
    lamp.position.set(x, 0.72, 1.5);
    group.add(lamp);
  }
  group.add(tub, stripe, hood, roof);
  for (const [x, z] of [[-0.78, 0.8], [0.78, 0.8], [-0.78, -1.3], [0.78, -1.3]]) {
    const post = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 1.55, 3, 8), dark);
    post.position.set(x, 1.55, z);
    group.add(post);
  }
  for (const z of [0.15, -0.6, -1.3]) {
    const bench = new THREE.Mesh(rounded(1.4, 0.18, 0.52, 0.08), seat);
    bench.position.set(0, 0.85, z);
    const back = new THREE.Mesh(rounded(1.4, 0.48, 0.14, 0.06), seat);
    back.position.set(0, 1.1, z - 0.27);
    group.add(bench, back);
  }
  const wheels: THREE.Object3D[] = [];
  for (const [x, z] of [[-0.85, 1.0], [0.85, 1.0], [-0.85, -1.0], [0.85, -1.0]]) {
    // Rad: dicker, runder Reifen mit heller Nabe.
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.11, 8, 18).rotateX(Math.PI / 2), dark);
    const hub = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8).scale(1, 0.5, 1), body);
    wheel.add(hub);
    wheel.rotation.order = 'ZXY';
    wheel.rotation.z = Math.PI / 2;
    const holder = new THREE.Group();
    holder.position.set(x, 0.3, z);
    holder.add(wheel);
    group.add(holder);
    wheels.push(holder);
  }
  const steering = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.03, 5, 12), dark);
  steering.add(ring);
  steering.position.set(0.42, 1.3, 0.62);
  steering.rotation.x = -0.9;
  group.add(steering);
  group.userData = { wheels, wheel: ring };
  return group;
}

/** Gewitterwolke: graue Kugeln, dazu eine Fläche, die beim Blitz aufleuchtet. */
function buildCloud(): THREE.Group {
  const group = new THREE.Group();
  const grey = new THREE.MeshLambertMaterial({ color: 0x5d6674 });
  for (const [x, y, z, r] of [[0, 0, 0, 1.4], [1.3, -0.2, 0.3, 1.0], [-1.2, -0.1, -0.2, 1.1], [0.3, 0.5, -0.9, 0.9], [-0.4, 0.3, 1.0, 0.9]]) {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 9, 7), grey);
    puff.position.set(x, y, z);
    group.add(puff);
  }
  const flash = new THREE.MeshBasicMaterial({ color: 0xfff7a8, transparent: true, opacity: 0, depthWrite: false });
  const glow = new THREE.Mesh(new THREE.SphereGeometry(2.2, 10, 8), flash);
  group.add(glow);
  group.userData = { flash };
  return group;
}
