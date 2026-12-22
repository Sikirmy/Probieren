// Eine Spielfigur: Körper mit Skelett, Animationen, Mimik, Farbe und Symbol. Einzelne Knochen lassen sich nach
// der Animation übersteuern (Arm ausstrecken, Bauch aufblasen) – so braucht nicht jedes Spiel eigene Animationen.

import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { FAIR_COLORS, FAIR_SVG } from '@krawall/shared';
import type { FairPlayer } from '@krawall/shared';
import { lens } from './Effects';
import { onlySymbol, paint } from './Stage';
import type { Stage } from './Stage';

export type Clip = 'stand' | 'lauf' | 'jubel' | 'winken' | 'tanz' | 'treffer' | 'fahren';
type Look = Pick<FairPlayer, 'person' | 'color' | 'name'> & { id?: string };

const V = new THREE.Vector3();
const W = new THREE.Vector3();
const Q = new THREE.Quaternion();
const P = new THREE.Quaternion();
const E = new THREE.Quaternion();

export class Figure {
  /** Steht mit den Füssen im Ursprung und schaut nach +z. */
  readonly root = new THREE.Group();
  readonly body: THREE.Object3D;
  readonly hex: string;
  readonly hips: number;
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private readonly bones = new Map<string, THREE.Object3D>();
  private readonly mouths: [THREE.Object3D[], THREE.Object3D[]] = [[], []];
  private base: Clip = 'stand';
  private now: THREE.AnimationAction | null = null;
  private label: THREE.Sprite | null = null;
  /** Tempo der Animation. */
  speed = 1;
  private tagScale = 1;
  /** 1 = normal, grösser = dicker Bauch. */
  fat = 1;

  constructor(
    private readonly stage: Stage,
    readonly look: Look,
    readonly size = 1.2,
  ) {
    const color = FAIR_COLORS[look.color];
    this.hex = color.hex;
    const gltf = stage.model(`${look.person}_leicht`);
    this.body = cloneSkinned(gltf.scene);
    this.body.scale.setScalar(size);
    this.root.add(this.body);
    paint(this.body, color.hex);
    onlySymbol(this.body, color.symbol);
    this.body.traverse((o) => {
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) o.frustumCulled = false;
      if ((o as THREE.Bone).isBone || o.name === 'huefte') this.bones.set(o.name, o);
      if (o.name.startsWith('mund_froh')) this.mouths[0].push(o);
      if (o.name.startsWith('mund_oh')) this.mouths[1].push(o);
    });
    this.hips = (this.bone('huefte')?.position.y ?? 0.4) * size;
    this.mixer = new THREE.AnimationMixer(this.body);
    for (const a of gltf.animations) this.actions.set(a.name, this.mixer.clipAction(a));
    this.actions.get('treffer')!.setLoop(THREE.LoopOnce, 1);
    this.mixer.addEventListener('finished', () => {
      this.now = null;
      this.play(this.base);
    });
    this.play('stand', 0);
    this.mixer.update(Math.random() * 2);
    this.mouth(false);
  }

  bone(name: string): THREE.Object3D | undefined {
    return this.bones.get(name);
  }

  /** Offener Mund: erschrocken oder begeistert. */
  mouth(open: boolean): void {
    for (const o of this.mouths[0]) o.visible = !open;
    for (const o of this.mouths[1]) o.visible = open;
  }

  play(name: Clip, fade = 0.16): void {
    if (name !== 'treffer') this.base = name;
    const next = this.actions.get(name)!;
    if (this.now === next && name !== 'treffer') return;
    // Der Schreck läuft erst zu Ende, bevor es normal weitergeht.
    if (name !== 'treffer' && this.now === this.actions.get('treffer') && this.now?.isRunning()) return;
    if (this.now !== next) this.now?.fadeOut(fade);
    this.mouth(name === 'treffer');
    next.reset().fadeIn(fade).play();
    this.now = next;
  }

  /** Laufen oder Stehen je nach Tempo (m/s). */
  walk(v: number, idle: Clip = 'stand'): void {
    if (v > 0.35) {
      this.play('lauf');
      this.speed = Math.min(2.2, Math.max(0.6, v / (2.9 * this.size)));
    } else {
      this.play(idle);
      this.speed = 1;
    }
  }

  update(dt: number): void {
    if (this.label?.visible) {
      const h = 0.042 * this.tagScale * lens.unit;
      const img = (this.label.material.map as THREE.CanvasTexture).image as HTMLCanvasElement;
      this.label.scale.set((h * img.width) / img.height, h, 1);
    }
    this.mixer.update(dt * this.speed);
    if (this.fat !== 1 || this.body.userData.fat) {
      this.body.userData.fat = true;
      const f = this.fat;
      this.bone('bauch')?.scale.setScalar(f);
      const keep = 1 / f;
      this.bone('brust')?.scale.setScalar(keep * (1 + (f - 1) * 0.35));
      const back = 1 / (1 + (f - 1) * 0.35);
      for (const n of ['kopf', 'armL', 'armR']) this.bone(n)?.scale.setScalar(back);
    }
  }

  /**
   * Dreht einen Knochen so, dass er in Richtung `dir` zeigt (Koordinaten der Figur: x links, y oben, z vorn).
   * Nach update() aufrufen. `w` = wie stark (0..1).
   */
  point(bone: string, child: string, dir: [number, number, number], w = 1): void {
    const b = this.bones.get(bone);
    const c = this.bones.get(child);
    if (!b || !c || w <= 0 || !b.parent) return;
    b.updateWorldMatrix(true, false);
    c.updateMatrix();
    b.getWorldQuaternion(Q);
    // Richtung des Knochens in der Welt: vom eigenen Ursprung zum Kind.
    V.copy(c.position).applyQuaternion(Q).normalize();
    W.set(...dir).normalize().applyQuaternion(this.root.getWorldQuaternion(P));
    E.setFromUnitVectors(V, W);
    b.parent.getWorldQuaternion(P).invert();
    // neu = Eltern⁻¹ · Drehung · alt
    P.multiply(E).multiply(Q);
    b.quaternion.slerp(P, w);
  }

  /** Beide Teile des Arms ausstrecken. */
  arm(side: 'L' | 'R', dir: [number, number, number], w = 1, fore: [number, number, number] = dir): void {
    this.point(`arm${side}`, `unterarm${side}`, dir, w);
    this.point(`unterarm${side}`, `hand${side}`, fore, w);
  }

  /** Lage der Hand in der Welt. */
  hand(side: 'L' | 'R', out: THREE.Vector3): THREE.Vector3 {
    const h = this.bones.get(`hand${side}`);
    if (!h) return out.setFromMatrixPosition(this.root.matrixWorld);
    h.updateWorldMatrix(true, false);
    return out.setFromMatrixPosition(h.matrixWorld);
  }

  /** Namensschild mit Farbe und Symbol über dem Kopf. */
  tag(show = true, through = true, scale = 1): void {
    if (!this.label) {
      this.label = nameTag(this.look);
      this.label.position.y = 1.68 * this.size + 0.12;
      this.root.add(this.label);
      if (this.look.id) this.stage.tags.set(this.look.id, this.label);
    }
    this.label.visible = show;
    this.label.material.depthTest = !through;
    this.tagScale = scale;
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.root.removeFromParent();
    this.label?.material.map?.dispose();
    this.label?.material.dispose();
  }
}

export function nameTag(look: Look): THREE.Sprite {
  const color = FAIR_COLORS[look.color];
  const c = document.createElement('canvas');
  let x = c.getContext('2d')!;
  const font = '800 40px "Nunito Variable", "Trebuchet MS", sans-serif';
  x.font = font;
  const w = x.measureText(look.name).width;
  c.width = Math.ceil(w) + 92;
  c.height = 72;
  x = c.getContext('2d')!;
  x.beginPath();
  x.roundRect(3, 3, c.width - 6, 66, 33);
  x.fillStyle = color.hex;
  x.fill();
  x.lineWidth = 5;
  x.strokeStyle = '#fff6e4';
  x.stroke();
  x.save();
  x.translate(18, 16);
  x.scale(1.65, 1.65);
  x.fillStyle = '#fff';
  x.fill(new Path2D(FAIR_SVG[color.symbol]));
  x.restore();
  x.font = font;
  x.textBaseline = 'middle';
  x.fillStyle = '#fff';
  x.fillText(look.name, 68, 38);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, sizeAttenuation: false, transparent: true, depthWrite: false, fog: false, toneMapped: false }));
  s.renderOrder = 20;
  return s;
}
