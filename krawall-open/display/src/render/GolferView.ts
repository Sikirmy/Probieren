// Golfer im Spielzeug-Look: kompakter Körper, grosser Kopf mit gemaltem Gesicht, grosse Hände und Schuhe.
// Prozedurale Animation (Laufen, Springen, Hechtsprung, Ausholen, Schwung, Jubel) mit Squash & Stretch.

import * as THREE from 'three';
import { DEFAULT_COSMETICS, angleDiff, clamp, damp, lerp } from '@krawall/shared';
import type { CharacterDef, Cosmetics, PlayerMode } from '@krawall/shared';
import { buildClub, buildCosmeticHat, buildFace, outfitMaterial } from './cosmetics';
import { faceGeometry, faceTexture, type Expression } from './face';
import { OUTLINE_COLOR, outlineShell, toy } from './toon';

/** Was die Animation vom Spieler wissen muss. PlayerSim erfüllt das; die Lobby liefert eine feste Pose. */
export interface GolferPose {
  mode: PlayerMode;
  vel: { x: number; y: number; z: number };
  grounded: boolean;
  sinceShot: number;
  charge: number | null;
  stance: boolean;
  /** Sekunden seit dem letzten Schlägerschwung. */
  sinceMelee: number;
  /** Restzeiten der Effekte (0 = aus). */
  shieldLeft: number;
  invulnerableLeft: number;
  /** Meilenstein 6: Grösse (XXL-Brezel), zuletzt eingesetztes Item, Feuerschläger, Unsichtbarkeit. */
  giantScale: number;
  sinceItem: number;
  lastItem: string;
  superShot: object | null;
  fireClubLeft: number;
  invisibleLeft: number;
  /** Knockout: Phase, Zeit darin, Stufe und Aufschlag-Tempo (Squash beim Landen). */
  koPhase: 'fly' | 'lie' | 'getup' | null;
  koTime: number;
  koLevel: number;
  koImpact: number;
  /** Bauchklatscher in der Luft und Sekunden seit dem Abflug. */
  slamPending?: boolean;
  slamTime?: number;
}

/** Höhe des Körperschwerpunkts, um den sich der Golfer im Flug überschlägt (m). */
const TUMBLE_PIVOT = 0.9;
/** Dauer des Aufstehens (wie balancing.knockout.getUp). */
const GET_UP_TIME = 0.45;

/** Wie der Golfer ein Item benutzt: werfen, zielen/schiessen, trinken/essen, hochhalten, abstellen. */
const ITEM_GESTURE: Record<string, 'throw' | 'aim' | 'eat' | 'raise' | 'plant'> = {
  suchdackel: 'throw',
  korkenknaller: 'aim',
  donnerbuechse: 'aim',
  adlerauge: 'aim',
  knallrohr: 'aim',
  paparazzo: 'aim',
  espresso: 'eat',
  xxlbrezel: 'eat',
  nebelkerze: 'plant',
};
/** So lange steht ein Emote über dem Golfer (s). */
const EMOTE_TIME = 2.6;

const emoteCache = new Map<string, THREE.CanvasTexture>();
/** Emoji in einer weissen Sprechblase als Textur (pro Emoji einmal gemalt). */
function emoteTexture(icon: string): THREE.CanvasTexture {
  const cached = emoteCache.get(icon);
  if (cached) return cached;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  g.fillStyle = 'rgba(255,255,255,0.95)';
  g.beginPath();
  g.arc(64, 58, 50, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.moveTo(52, 100);
  g.lineTo(64, 124);
  g.lineTo(76, 100);
  g.fill();
  g.font = '64px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(icon, 64, 62);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  emoteCache.set(icon, tex);
  return tex;
}

/** So lange dauert die Geste nach dem Einsatz (s). */
const GESTURE_TIME = 0.55;

const SKIN = 0xffd7b0;
const PANTS = 0x2c3140;
const GLOVE = 0xfbfbf7;
const HAIR_COLORS = [0x5a3418, 0x2a1d14, 0xe8b64a, 0xb5502a, 0x7a4a26, 0x26262e, 0xd98a3a, 0xa7a3a0];

const BUILD_SCALE: Record<CharacterDef['build'], [number, number]> = {
  normal: [1, 1],
  rund: [1.18, 0.94],
  lang: [0.92, 1.1],
  klein: [1.02, 0.86],
};

/**
 * Proportionen (Meter, Füsse auf 0): kompakter Körper, grosser Kopf, grosse Hände und Schuhe.
 * Hüte und Gesichts-Kosmetik sind für einen Kopf mit Mitte 1,6 m und Radius 0,28 gebaut und werden
 * mit HEAD_SCALE um die Kopfmitte vergrössert.
 */
const HEAD_Y = 1.5;
const HEAD_R = 0.42;
const HEAD_SCALE = HEAD_R / 0.28;
const SHOULDER_Y = 1.02;
const HIP_Y = 0.5;
const LEG_LEN = 0.4;
const ARM_LEN = 0.34;
/** Höhe der Sterne über dem Kopf (Knockout). */
const STAR_Y = HEAD_Y + HEAD_R + 0.32;

/** Gemeinsamer Umriss (pro Golfer geklont, damit er sich ausblenden lässt). */
const OUTLINE = new THREE.MeshBasicMaterial({ color: OUTLINE_COLOR, side: THREE.BackSide });

/** Arm oder Bein: runde Kapsel, am oberen Ende drehbar; unten Hand bzw. Schuh. */
function limb(radius: number, length: number, material: THREE.Material, end?: THREE.Object3D): THREE.Group {
  const pivot = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(radius, Math.max(0.01, length - radius * 2), 4, 10), material);
  mesh.position.y = -length / 2;
  mesh.castShadow = true;
  pivot.add(mesh);
  if (end) {
    end.position.y += -length;
    end.traverse((o) => (o.castShadow = true));
    pivot.add(end);
  }
  return pivot;
}

/** Rumpf als Drehkörper: unten bauchig (Hose), oben schmaler (Hemd). */
function torsoGeometry(from: number, to: number): THREE.LatheGeometry {
  // Profil: Radius über der Höhe (0 = Hüfte unten, 1 = Schultern).
  const profile = (t: number) => 0.26 + Math.sin(Math.min(1, t * 1.25) * Math.PI) * 0.12 - t * 0.06;
  const points: THREE.Vector2[] = [];
  const n = 14;
  for (let i = 0; i <= n; i++) {
    const t = from + ((to - from) * i) / n;
    let r = profile(t);
    // Oben und unten rund schliessen.
    if (t > 0.86) r *= Math.sqrt(Math.max(0, 1 - ((t - 0.86) / 0.14) ** 2)) * 0.6 + 0.4 * (1 - (t - 0.86) / 0.14);
    if (t < 0.08) r *= Math.sqrt(Math.max(0.0, 1 - ((0.08 - t) / 0.08) ** 2));
    points.push(new THREE.Vector2(Math.max(0.001, r), t * 0.62));
  }
  return new THREE.LatheGeometry(points, 22);
}

export class GolferView {
  readonly root = new THREE.Group();
  /** Neigt/duckt den ganzen Körper (Hechtsprung). */
  private readonly body = new THREE.Group();
  /** Kopf mit Gesicht und Hut: wackelt leicht nach. */
  private readonly head = new THREE.Group();
  private readonly legL: THREE.Group;
  private readonly legR: THREE.Group;
  private readonly armL: THREE.Group;
  private readonly armR: THREE.Group;
  private readonly shield: THREE.Mesh;
  private readonly stars: THREE.Group;
  private readonly clubMat: THREE.MeshToonMaterial;
  private readonly flame: THREE.Mesh;
  private readonly faceMat: THREE.MeshBasicMaterial;
  private expression: Expression = 'neutral';
  private readonly materials: THREE.Material[] = [];
  private readonly baseScale = new THREE.Vector3();
  /** Propellermütze: dreht sich. */
  private readonly spinner: THREE.Object3D | null;
  private teamRing: THREE.Mesh | null = null;
  private readonly emote: THREE.Sprite;
  private readonly emoteMat: THREE.SpriteMaterial;
  private emoteLeft = 0;
  private emoteIcon = '';
  /** Zeigt diese Kachel den Golfer selbst? Nur dann bleibt er unsichtbar halb durchscheinend sichtbar. */
  private ghost = 1;
  private walkPhase = 0;
  private time = 0;
  private lean = 0;
  private bank = 0;
  private lastYaw = 0;
  private crouch = 0;
  private dive = 0;
  /** Überschlag im Knockout (rad um die Querachse). */
  private tumble = 0;
  /** Squash & Stretch: Feder um 0 (+ = in die Länge gezogen, − = plattgedrückt). */
  private squash = 0;
  private squashVel = 0;
  private wasGrounded = true;
  private airVelY = 0;
  private lastSinceShot = 99;
  private lastSinceMelee = 99;
  private lastSinceItem = 99;
  private nextBlink = 2;
  private headWobble = 0;

  constructor(colorHex: string, character: CharacterDef, cosmetics: Cosmetics = DEFAULT_COSMETICS) {
    const color = new THREE.Color(colorHex);
    const dark = color.clone().multiplyScalar(0.62);
    const shirt = toy(color);
    const sleeve = toy(color);
    const pants = toy(PANTS, { rim: 0.2 });
    const skin = toy(SKIN, { rim: 0.22 });
    const hatMat = toy(dark);
    const glove = toy(GLOVE, { rim: 0.2 });
    const shoeMat = toy(dark, { rim: 0.25 });
    const soleMat = toy(0xfdf6e8, { rim: 0 });

    // Rumpf: Hose unten, Hemd oben, dazwischen ein Gürtel mit goldener Schnalle.
    const torso = new THREE.Mesh(torsoGeometry(0.3, 1), outfitMaterial(cosmetics.outfit, colorHex) ?? shirt);
    const hips = new THREE.Mesh(torsoGeometry(0, 0.32), pants);
    for (const m of [torso, hips]) {
      m.position.y = HIP_Y - 0.04;
      m.castShadow = true;
    }
    const belt = new THREE.Mesh(new THREE.TorusGeometry(0.355, 0.035, 6, 24).rotateX(Math.PI / 2), toy(0x3a2a1c, { rim: 0 }));
    belt.position.y = HIP_Y - 0.04 + 0.3 * 0.62;
    const buckle = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.018, 5, 4).rotateZ(Math.PI / 4), toy(0xffcf3a, { emissive: 0x3a2800 }));
    buckle.position.set(0, belt.position.y, 0.375);

    // Kopf: grosse Kugel, Ohren, runde Nase, gemaltes Gesicht.
    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(HEAD_R, 28, 20), skin);
    headMesh.scale.set(1, 0.95, 0.96);
    headMesh.castShadow = true;
    const ears = new THREE.Group();
    for (const side of [1, -1]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10), skin);
      ear.scale.set(0.55, 1, 0.8);
      ear.position.set(side * HEAD_R * 0.97, -0.02, -0.02);
      ears.add(ear);
    }
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 10), toy(0xffbf94, { rim: 0.15 }));
    nose.scale.set(1.1, 0.9, 1);
    nose.position.set(0, -0.03, HEAD_R * 0.96);
    this.faceMat = new THREE.MeshBasicMaterial({ map: faceTexture('neutral'), transparent: true, depthWrite: false });
    const face = new THREE.Mesh(faceGeometry(HEAD_R * 1.005), this.faceMat);
    face.scale.copy(headMesh.scale);
    face.renderOrder = 1;
    // Haare: Hinterkopf und Scheitel, vorn ein kurzer Pony – Farbe und Schnitt hängen am Charakter.
    const hairIndex = [...character.id].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
    const hairMat = toy(HAIR_COLORS[hairIndex % HAIR_COLORS.length], { rim: 0.25 });
    const hairBack = new THREE.Mesh(
      new THREE.SphereGeometry(HEAD_R * 1.045, 24, 14, Math.PI / 2 + 0.75, Math.PI * 2 - 1.5, 0, Math.PI * 0.64),
      hairMat,
    );
    const hairTop = new THREE.Mesh(new THREE.SphereGeometry(HEAD_R * 1.05, 24, 8, 0, Math.PI * 2, 0, Math.PI * 0.27), hairMat);
    for (const m of [hairBack, hairTop]) {
      m.scale.copy(headMesh.scale);
      m.castShadow = true;
    }
    this.head.add(hairBack, hairTop);
    if (hairIndex % 3 === 0) {
      // Strubbel-Locke oben
      const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.2, 8), hairMat);
      tuft.position.set(0.05, HEAD_R * 0.98, 0.12);
      tuft.rotation.set(0.5, 0, -0.4);
      this.head.add(tuft);
    }
    this.head.position.y = HEAD_Y;
    this.head.add(headMesh, outlineShell(headMesh, 1.05, OUTLINE), ears, face, nose);

    // Grosse Schuhe mit heller Sohle, grosse Handschuhe mit Stulpe.
    const shoeGeo = new THREE.SphereGeometry(0.15, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2);
    const soleGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.05, 16);
    const makeShoe = () => {
      const g = new THREE.Group();
      const upper = new THREE.Mesh(shoeGeo, shoeMat);
      upper.scale.set(1, 1.05, 1.6);
      upper.position.y = 0.02;
      const sole = new THREE.Mesh(soleGeo, soleMat);
      sole.scale.set(1, 1, 1.6);
      g.add(upper, sole);
      g.position.set(0, -0.08, 0.08);
      return g;
    };
    const handGeo = new THREE.SphereGeometry(0.125, 14, 12);
    const cuffGeo = new THREE.TorusGeometry(0.085, 0.04, 6, 14).rotateX(Math.PI / 2);
    const makeHand = () => {
      const g = new THREE.Group();
      const hand = new THREE.Mesh(handGeo, glove);
      hand.scale.set(1, 1.05, 0.9);
      hand.position.y = -0.06;
      const cuff = new THREE.Mesh(cuffGeo, glove);
      cuff.position.y = 0.06;
      // Daumen
      const thumb = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), glove);
      thumb.position.set(0, -0.02, 0.11);
      g.add(hand, cuff, thumb);
      return g;
    };
    this.legL = limb(0.11, LEG_LEN, pants, makeShoe());
    this.legR = limb(0.11, LEG_LEN, pants, makeShoe());
    this.legL.position.set(0.16, HIP_Y, 0);
    this.legR.position.set(-0.16, HIP_Y, 0);
    this.armL = limb(0.085, ARM_LEN, sleeve, makeHand());
    this.armR = limb(0.085, ARM_LEN, sleeve, makeHand());
    this.armL.position.set(0.37, SHOULDER_Y, 0);
    this.armR.position.set(-0.37, SHOULDER_Y, 0);

    // Schläger in der rechten Hand (Skin aus der Kosmetik)
    this.clubMat = toy(0x40454f, { rim: 0.4 });
    const { group: club, tip } = buildClub(cosmetics.clubSkin, this.clubMat);
    // Düsen-Driver: Flamme am Schlägerkopf.
    this.flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.09, 0.4, 7),
      new THREE.MeshBasicMaterial({ color: 0xff8a1f, transparent: true, opacity: 0.85 }),
    );
    this.flame.position.set(tip.x, tip.y, tip.z - 0.23);
    this.flame.rotation.x = -Math.PI / 2;
    this.flame.visible = false;
    club.add(this.flame);
    club.position.y = -ARM_LEN - 0.06;
    club.rotation.x = -0.55;
    this.armR.add(club);

    let hat: THREE.Group;
    if (cosmetics.hat === 'standard') {
      hat = this.buildHat(character.hat, hatMat);
      this.spinner = null;
    } else {
      const built = buildCosmeticHat(cosmetics.hat);
      hat = built.group;
      this.spinner = built.spinner;
    }
    // Hut und Gesichts-Kosmetik sind für den kleinen Kopf gebaut: um dessen Mitte vergrössern.
    const faceItems = buildFace(cosmetics.face);
    const dress = new THREE.Group();
    dress.add(hat, faceItems);
    dress.scale.setScalar(HEAD_SCALE);
    dress.position.y = -1.6 * HEAD_SCALE;
    faceItems.position.z = 0.012;
    this.head.add(dress);
    this.body.add(torso, outlineShell(torso, 1.05, OUTLINE), hips, belt, buckle, this.head, this.armL, this.armR);

    // Emote-Blase über dem Kopf (Sprite, immer zur Kamera gedreht).
    this.emoteMat = new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false, fog: false });
    this.emote = new THREE.Sprite(this.emoteMat);
    this.emote.renderOrder = 12;
    this.emote.visible = false;

    // Käseglocke: durchscheinende Halbkugel über dem Golfer.
    this.shield = new THREE.Mesh(
      new THREE.SphereGeometry(1.35, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.shield.scale.y = 1.6;
    this.shield.visible = false;
    this.shield.renderOrder = 4;

    // Sterne über dem Kopf, solange der Golfer benommen ist: fünfzackig, gelb mit Umriss.
    this.stars = new THREE.Group();
    const starShape = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
      const r = i % 2 === 0 ? 0.15 : 0.065;
      if (i === 0) starShape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else starShape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    const starGeo = new THREE.ExtrudeGeometry(starShape, { depth: 0.04, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2 });
    starGeo.center();
    const starMat = toy(0xffe14a, { emissive: 0x4a3a00 });
    for (let i = 0; i < 3; i++) {
      const star = new THREE.Mesh(starGeo, starMat);
      const a = (i / 3) * Math.PI * 2;
      star.position.set(Math.cos(a) * 0.5, 0, Math.sin(a) * 0.5);
      this.stars.add(star);
    }
    this.stars.position.y = STAR_Y;
    this.stars.visible = false;

    this.root.add(this.body, this.legL, this.legR, this.shield, this.stars, this.emote);
    const [wide, tall] = BUILD_SCALE[character.build];
    this.baseScale.set(wide, tall, wide);
    this.root.scale.copy(this.baseScale);
    // Für die Nebelkerze: alle Materialien des Golfers lassen sich ausblenden.
    this.root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || mesh === this.shield) return;
      if (mesh.userData.outline) {
        // Umriss zählt zum Ausblenden, wird aber nicht geteilt verändert: eigenes Material pro Golfer.
        mesh.material = OUTLINE.clone();
      }
      if ((obj as THREE.Sprite).isSprite) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) if (!this.materials.includes(m)) this.materials.push(m);
    });
    // Erst nach vorn kippen (Hechtsprung), dann in Blickrichtung drehen.
    this.root.rotation.order = 'YXZ';
  }

  /** Gesichtsausdruck setzen (Textur wird nur bei einem Wechsel getauscht). */
  private setExpression(expression: Expression): void {
    if (expression === this.expression) return;
    this.expression = expression;
    this.faceMat.map = faceTexture(expression);
  }

  /** Stoss auf die Squash-&-Stretch-Feder (+ = strecken, − = stauchen). */
  private kick(amount: number): void {
    this.squashVel += amount;
  }

  private updateEmote(dt: number, hidden: boolean): void {
    if (this.emoteLeft <= 0) {
      this.emote.visible = false;
      return;
    }
    this.emoteLeft -= dt;
    const t = EMOTE_TIME - this.emoteLeft;
    const pop = t < 0.25 ? 0.4 + (t / 0.25) * 0.8 : t < 0.4 ? 1.2 - ((t - 0.25) / 0.15) * 0.2 : 1;
    this.emote.visible = !hidden;
    this.emote.scale.setScalar(1.15 * pop);
    this.emote.position.y = 2.75 + t * 0.18;
    this.emoteMat.opacity = Math.min(1, this.emoteLeft / 0.5);
  }

  private buildHat(kind: CharacterDef['hat'], material: THREE.Material): THREE.Group {
    const hat = new THREE.Group();
    const add = (geometry: THREE.BufferGeometry, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      hat.add(mesh);
    };
    if (kind === 'kappe') {
      add(new THREE.SphereGeometry(0.285, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), 0, 1.64, 0);
      // Schirm: flache, runde Halbscheibe.
      add(new THREE.CylinderGeometry(0.2, 0.2, 0.035, 20, 1, false, -Math.PI / 2, Math.PI).scale(1, 1, 0.9), 0, 1.68, 0.24);
    } else if (kind === 'bommel') {
      add(new THREE.ConeGeometry(0.28, 0.38, 8), 0, 1.97, 0);
      add(new THREE.SphereGeometry(0.09, 6, 5), 0, 2.2, 0);
    } else if (kind === 'zylinder') {
      add(new THREE.CylinderGeometry(0.34, 0.34, 0.04, 10), 0, 1.83, 0);
      add(new THREE.CylinderGeometry(0.21, 0.21, 0.36, 10), 0, 2.02, 0);
    } else {
      add(new THREE.CylinderGeometry(0.285, 0.285, 0.1, 10, 1, true), 0, 1.74, 0);
      add(new THREE.CylinderGeometry(0.22, 0.22, 0.035, 20, 1, false, -Math.PI / 2, Math.PI).scale(1, 1, 0.95), 0, 1.72, 0.22);
    }
    return hat;
  }

  /** Modus Teams: Ring in Teamfarbe um die Füsse. */
  setTeam(hex: string | null): void {
    if (this.teamRing) {
      this.root.remove(this.teamRing);
      this.teamRing.geometry.dispose();
      (this.teamRing.material as THREE.Material).dispose();
      this.teamRing = null;
    }
    if (!hex) return;
    this.teamRing = new THREE.Mesh(
      new THREE.RingGeometry(0.5, 0.68, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.85, depthWrite: false }),
    );
    this.teamRing.position.y = 0.06;
    this.teamRing.renderOrder = 3;
    this.root.add(this.teamRing);
  }

  /** Emote über dem Kopf zeigen (ploppt auf, schwebt, verblasst). */
  showEmote(icon: string): void {
    if (icon !== this.emoteIcon) {
      this.emoteIcon = icon;
      this.emoteMat.map = emoteTexture(icon);
      this.emoteMat.needsUpdate = true;
    }
    this.emoteLeft = EMOTE_TIME;
  }

  /**
   * Nebelkerze: In der eigenen Kachel sieht man sich als Schemen (self = true), in fremden gar nicht.
   * Wird vor jeder Kachel neu gesetzt.
   */
  setViewer(self: boolean, invisible: boolean): void {
    const ghost = invisible ? (self ? 0.25 : 0) : 1;
    if (ghost === this.ghost) return;
    this.ghost = ghost;
    this.body.visible = this.legL.visible = this.legR.visible = ghost > 0;
    for (const m of this.materials) {
      m.transparent = ghost < 1;
      m.opacity = ghost;
      m.needsUpdate = true;
    }
  }

  /** Pose aus dem Simulationszustand ableiten. `x/y/z/yaw` sind bereits interpoliert. */
  update(dt: number, player: GolferPose, x: number, y: number, z: number, yaw: number): void {
    this.time += dt;
    // Nach dem dritten Treffer kurz unverwundbar: Der Golfer blinkt.
    const blink = player.invulnerableLeft > 0 && Math.floor(this.time * 12) % 2 === 0;
    this.root.visible = player.mode !== 'respawning' && !blink;
    this.shield.visible = player.shieldLeft > 0 && (player.shieldLeft > 1 || Math.floor(this.time * 10) % 2 === 0);
    this.stars.visible = player.koPhase === 'lie' || player.koPhase === 'getup';
    this.stars.rotation.y = this.time * 4;
    for (const star of this.stars.children) star.rotation.y = this.time * 3;
    if (this.spinner) this.spinner.rotation.y += dt * (8 + Math.hypot(player.vel.x, player.vel.z) * 3);
    this.updateEmote(dt, player.invisibleLeft > 0);
    this.root.position.set(x, y, z);
    this.root.rotation.y = yaw;
    this.root.scale.copy(this.baseScale).multiplyScalar(player.giantScale);
    this.updateFace(dt, player);
    this.updateSquash(dt, player);
    // Feuerschläger: Schlägerkopf glüht, Flamme flackert (solange er brennt oder der Feuerball bereit ist).
    const boosted = player.superShot !== null || player.fireClubLeft > 0;
    this.clubMat.color.setHex(boosted ? 0xff6a00 : 0x40454f);
    this.flame.visible = boosted;
    if (boosted) {
      const big = player.fireClubLeft > 0 ? 1.6 : 1;
      this.flame.scale.set(big, (0.7 + Math.random() * 0.6) * big, big);
    }

    const speed = Math.hypot(player.vel.x, player.vel.z);
    const k = damp(18, dt);
    let legL = 0;
    let legR = 0;
    // Arme: x = vor/zurück schwingen (+ = nach hinten), z = seitlich abspreizen (+ = zur linken Körperseite).
    let armLx = 0;
    let armRx = 0;
    let armLz = 0.08;
    let armRz = -0.08;
    let lean = 0;
    let crouch = 0;
    let dive = 0;
    let hop = 0;
    let snapArms = false;

    if (player.mode === 'finished') {
      // Jubel: hüpfen, Arme hoch
      hop = Math.abs(Math.sin(this.time * 7)) * 0.45;
      armLx = armRx = Math.PI - 0.3 + Math.sin(this.time * 14) * 0.25;
      armLz = 0.5;
      armRz = -0.5;
    } else if (player.mode === 'stunned') {
      if (player.koPhase === 'fly') {
        // Im Flug: Arme rudern über dem Kopf, Beine strampeln.
        armLx = 2.6 + Math.sin(this.time * 21) * 0.6;
        armRx = 2.6 - Math.sin(this.time * 19) * 0.6;
        armLz = 1.25;
        armRz = -1.25;
        legL = Math.sin(this.time * 17) * 0.9;
        legR = -Math.sin(this.time * 17) * 0.9;
      } else if (player.koPhase === 'getup') {
        // Aufrappeln: mit den Armen abstützen, dann Arme kurz hochreissen.
        const t = Math.min(1, player.koTime / GET_UP_TIME);
        armLx = armRx = t < 0.6 ? 0.9 : lerp(0.9, Math.PI - 0.4, (t - 0.6) / 0.4);
        armLz = 0.4;
        armRz = -0.4;
        legL = lerp(-0.6, 0, t);
        legR = lerp(-0.3, 0, t);
      } else {
        // Liegen: alle viere von sich gestreckt, Beine zucken noch.
        armLx = armRx = 0.25;
        armLz = 1.45;
        armRz = -1.45;
        legL = 0.2 + Math.sin(this.time * 14) * 0.08 * Math.max(0, 1 - player.koTime);
        legR = -0.2;
      }
      snapArms = player.koPhase === 'fly';
    } else if (player.mode === 'driving' || player.mode === 'passenger') {
      // Sitzen: Beine nach vorn, der Fahrer hält das Lenkrad, Mitfahrer winken ab und zu.
      legL = legR = -1.45;
      crouch = 0.42;
      if (player.mode === 'driving') {
        armLx = armRx = -1.1;
        armLz = 0.25 + Math.sin(this.time * 3) * 0.05;
        armRz = -0.25 + Math.sin(this.time * 3) * 0.05;
      } else {
        armLx = -0.3;
        armRx = Math.sin(this.time * 2) > 0.6 ? Math.PI - 0.4 + Math.sin(this.time * 16) * 0.3 : -0.3;
      }
    } else if (player.slamPending && !player.grounded) {
      // Bauchklatscher: flach wie ein Brett in der Luft, Bauch nach unten, Arme weit nach vorn gestreckt,
      // Beine gespreizt nach hinten. Im Sinkflug kippt die Nase etwas nach unten.
      const t = Math.min(1, (player.slamTime ?? 0) / 0.25);
      dive = (Math.PI / 2) * t + (player.vel.y < 0 ? 0.12 : -0.08) * t;
      armLx = armRx = -2.95;
      armLz = 0.75 + Math.sin(this.time * 18) * 0.12;
      armRz = -0.75 - Math.sin(this.time * 18) * 0.12;
      legL = 0.35 + Math.sin(this.time * 20) * 0.15;
      legR = 0.35 - Math.sin(this.time * 20) * 0.15;
      snapArms = true;
    } else if (player.mode === 'dive') {
      dive = 1.35;
      armLx = armRx = -2.9;
      legL = legR = 0.2;
    } else if (!player.grounded) {
      legL = -0.7;
      legR = 0.5;
      armLx = armRx = -0.9;
      armLz = 0.5;
      armRz = -0.5;
    } else {
      // Laufen: Schrittfrequenz wächst mit dem Tempo, bei vollem Lauf weiter ausholen und nach vorn lehnen.
      this.walkPhase += speed * dt * 2.1;
      const run = clamp(speed / 8, 0, 1);
      const swing = Math.sin(this.walkPhase) * clamp(speed / 3, 0, 1);
      legL = swing * (0.9 + run * 0.35);
      legR = -swing * (0.9 + run * 0.35);
      armLx = -swing * (0.7 + run * 0.5);
      armRx = swing * (0.7 + run * 0.5);
      armLz = 0.08 + run * 0.18;
      armRz = -0.08 - run * 0.18;
      lean = run * 0.24;
    }

    // Schlag: Der Golfer steht seitlich zum Ziel (Ziel auf seiner linken Seite). Der Schwung dreht
    // beide Arme um die Blickachse: Ausholen nach rechts oben, Durchschwung nach links.
    const swinging = player.sinceShot < 0.5 && player.mode !== 'finished';
    if (player.charge !== null || swinging || player.stance) {
      let swingZ = 0;
      if (player.charge !== null) {
        const shake = player.charge > 1 ? Math.sin(this.time * 60) * 0.07 : 0;
        swingZ = -lerp(0.25, 2.3, Math.min(player.charge, 1)) + shake;
        snapArms = true;
      } else if (swinging) {
        const t = player.sinceShot;
        swingZ = t < 0.12 ? lerp(-2.3, 2.0, t / 0.12) : lerp(2.0, 0, (t - 0.12) / 0.38);
        snapArms = true;
      }
      armLx = armRx = -0.5;
      armLz = swingZ - 0.22;
      armRz = swingZ + 0.22;
      lean = 0.16;
      legL = 0.12;
      legR = -0.12;
    }

    // Item-Geste: werfen, anlegen, essen/trinken, tröten.
    if (player.sinceItem < GESTURE_TIME && player.mode !== 'stunned' && player.mode !== 'finished') {
      const t = player.sinceItem / GESTURE_TIME;
      switch (ITEM_GESTURE[player.lastItem] ?? 'raise') {
        case 'throw':
          // Weit ausholen und über den Kopf nach vorn schleudern.
          armRx = t < 0.35 ? lerp(0, Math.PI * 0.9, t / 0.35) : lerp(Math.PI * 0.9, -1.4, Math.min(1, (t - 0.35) / 0.3));
          armRz = -0.2;
          lean = t < 0.35 ? -0.15 : 0.3;
          break;
        case 'aim':
          // Beide Arme waagrecht nach vorn, Rückstoss reisst sie kurz hoch.
          armLx = armRx = -1.5 - (t < 0.25 ? (1 - t / 0.25) * 0.6 : 0);
          armLz = -0.25;
          armRz = 0.25;
          lean = t < 0.2 ? -0.25 : 0;
          break;
        case 'eat':
          armRx = -2.4 + Math.sin(this.time * 18) * 0.15;
          armRz = 0.6;
          break;
        case 'plant':
          crouch = 0.35;
          lean = 0.7;
          armLx = armRx = -0.9;
          break;
        default:
          armRx = Math.PI - 0.2;
          armRz = -0.3;
          break;
      }
      snapArms = true;
    }

    // Schlägerschwung (Nahkampf): der rechte Arm fegt waagrecht von rechts nach links.
    if (player.sinceMelee < 0.3 && player.mode !== 'stunned') {
      const t = player.sinceMelee / 0.3;
      armRx = -1.45;
      armRz = lerp(-1.5, 1.3, Math.min(1, t * 1.6));
      armLx = -0.4;
      lean = 0.2;
      snapArms = true;
    }

    this.legL.rotation.x = lerp(this.legL.rotation.x, legL, k);
    this.legR.rotation.x = lerp(this.legR.rotation.x, legR, k);
    // Ausholen und Schwung direkt setzen – die Glättung würde die schnelle Bewegung verschlucken.
    const armK = snapArms ? 1 : k;
    this.armL.rotation.x = lerp(this.armL.rotation.x, armLx, armK);
    this.armR.rotation.x = lerp(this.armR.rotation.x, armRx, armK);
    this.armL.rotation.z = lerp(this.armL.rotation.z, armLz, armK);
    this.armR.rotation.z = lerp(this.armR.rotation.z, armRz, armK);
    this.lean = lerp(this.lean, lean, k);
    this.crouch = lerp(this.crouch, crouch, k);
    this.body.rotation.x = this.lean;
    // In Kurven legt sich der Golfer hinein (Drehrate × Tempo), wie ein Spielzeug auf Rädern.
    const turnRate = dt > 0 ? angleDiff(this.lastYaw, yaw) / dt : 0;
    this.lastYaw = yaw;
    const bankTarget = player.grounded && player.mode === 'normal' ? clamp(-turnRate * speed * 0.012, -0.32, 0.32) : 0;
    this.bank = lerp(this.bank, bankTarget, damp(10, dt));
    this.body.rotation.z = this.bank;
    // Hüpfender Gang: bei jedem Schritt kurz hoch, der Kopf wackelt nach.
    const stride = player.grounded && player.mode === 'normal' ? clamp(speed / 3, 0, 1) : 0;
    const bob = Math.abs(Math.sin(this.walkPhase)) * 0.07 * stride;
    this.body.position.y = -this.crouch + Math.sin(this.time * 2.2) * 0.008 + bob;
    this.headWobble = lerp(this.headWobble, Math.sin(this.walkPhase) * 0.09 * stride, k);
    this.head.rotation.z = this.headWobble;
    this.head.rotation.x = -this.lean * 0.4 + Math.sin(this.time * 1.3) * 0.02;
    this.body.position.z = this.lean * 0.25;
    this.dive = lerp(this.dive, dive, damp(player.slamPending ? 14 : 26, dt));
    if (player.mode === 'stunned' && player.koPhase) {
      this.ragdoll(dt, player, yaw);
      return;
    }
    this.tumble = 0;
    this.root.rotation.x = this.dive;
    this.root.position.y += hop + this.dive * (player.slamPending ? 0.55 : 0.25);
    // Squash & Stretch: Volumen bleibt ungefähr erhalten.
    const sq = clamp(this.squash, -0.45, 0.45);
    this.root.scale.y *= 1 + sq;
    const side = 1 - sq * 0.5;
    this.root.scale.x *= side;
    this.root.scale.z *= side;
  }

  /** Gesichtsausdruck aus dem Zustand: Jubel, Ausholen, Knockout, Blinzeln … */
  private updateFace(dt: number, player: GolferPose): void {
    let expression: Expression = 'neutral';
    if (player.mode === 'finished') expression = 'cheer';
    else if (player.koPhase === 'fly') expression = 'surprise';
    else if (player.koPhase === 'lie') expression = 'dizzy';
    else if (player.koPhase === 'getup') expression = 'ouch';
    else if (player.charge !== null) expression = 'focus';
    else if (player.sinceShot < 0.9 || player.sinceItem < 0.6 || this.emoteLeft > 0) expression = 'happy';
    else if (player.mode === 'dive' || !player.grounded) expression = player.vel.y < -6 ? 'surprise' : 'neutral';
    else if (player.mode === 'driving' || player.mode === 'passenger') expression = 'happy';
    if (expression === 'neutral') {
      this.nextBlink -= dt;
      if (this.nextBlink < 0.12) expression = 'blink';
      if (this.nextBlink <= 0) this.nextBlink = 2.2 + Math.random() * 2.5;
    }
    this.setExpression(expression);
  }

  /** Federt nach Sprung, Landung, Schlag und Schwung (Squash & Stretch). */
  private updateSquash(dt: number, player: GolferPose): void {
    if (player.mode === 'stunned') {
      this.squash = this.squashVel = 0;
      this.wasGrounded = player.grounded;
      return;
    }
    // Absprung: strecken. Landung: je nach Fallhöhe plattdrücken.
    if (this.wasGrounded && !player.grounded && player.vel.y > 2) this.kick(2.6);
    if (!this.wasGrounded && player.grounded) this.kick(-Math.min(5.5, 0.9 + Math.max(0, -this.airVelY) * 0.32));
    if (!player.grounded) this.airVelY = player.vel.y;
    this.wasGrounded = player.grounded;
    // Schlag, Schlägerschwung, Item-Einsatz: kurzer Ruck.
    if (player.sinceShot < this.lastSinceShot) this.kick(3.2);
    if (player.sinceMelee < this.lastSinceMelee) this.kick(2.2);
    if (player.sinceItem < this.lastSinceItem) this.kick(1.8);
    this.lastSinceShot = player.sinceShot;
    this.lastSinceMelee = player.sinceMelee;
    this.lastSinceItem = player.sinceItem;
    // Beim Aufladen duckt er sich zusammen, im Flug nach oben bleibt er gestreckt.
    const rest = player.charge !== null ? -0.1 * Math.min(1, player.charge) : !player.grounded ? clamp(player.vel.y * 0.012, -0.06, 0.12) : 0;
    const step = Math.min(dt, 1 / 30);
    this.squashVel += (-(this.squash - rest) * 240 - this.squashVel * 13) * step;
    this.squash += this.squashVel * step;
  }

  /**
   * Knockout: Im Flug überschlägt sich der Golfer rückwärts (gestreckt), schlägt plattgedrückt auf dem
   * Rücken auf, liegt kurz und federt beim Aufstehen nach.
   */
  private ragdoll(dt: number, player: GolferPose, yaw: number): void {
    const root = this.root;
    let pivot = 0;
    let lift = 0;
    let sx = 1;
    let sy = 1;
    let sz = 1;
    if (player.koPhase === 'fly') {
      // Rückwärtssalto, je stärker der Treffer, desto schneller.
      this.tumble -= dt * (6 + player.koLevel * 2.5);
      pivot = TUMBLE_PIVOT;
      // Gestreckt in Flugrichtung, etwas dünner.
      const stretch = Math.min(1, Math.hypot(player.vel.x, player.vel.y, player.vel.z) / 25);
      sy = 1 + 0.18 * stretch;
      sx = sz = 1 - 0.1 * stretch;
    } else {
      // Auf den Rücken drehen (auf den nächstgelegenen Vollkreis bezogen) bzw. wieder hoch.
      const turns = Math.round((this.tumble + Math.PI / 2) / (Math.PI * 2));
      const flat = -Math.PI / 2 + turns * Math.PI * 2;
      if (player.koPhase === 'lie') {
        this.tumble = lerp(this.tumble, flat, damp(22, dt));
      } else {
        const t = Math.min(1, player.koTime / GET_UP_TIME);
        // Mit leichtem Überschwingen nach vorn hoch.
        const ease = 1 - Math.pow(1 - t, 3) + Math.sin(t * Math.PI) * 0.12;
        this.tumble = lerp(flat, flat + Math.PI / 2, ease);
        sy = 1 + Math.sin(t * Math.PI) * 0.12;
      }
      lift = 0.3 * Math.abs(Math.sin(this.tumble));
      // Plattgedrückt beim Aufschlag, federt in einer Viertelsekunde zurück.
      if (player.koPhase === 'lie' && player.koTime < 0.3) {
        const squash = Math.min(1, player.koImpact / 18) * (1 - player.koTime / 0.3);
        sz = 1 - 0.45 * squash;
        sx = 1 + 0.3 * squash;
        sy = 1 + 0.12 * squash;
      }
    }
    root.rotation.x = this.tumble;
    root.scale.x *= sx;
    root.scale.y *= sy;
    root.scale.z *= sz;
    // Um den Schwerpunkt drehen statt um die Füsse: Ursprung entsprechend verschieben (in Blickrichtung).
    const h = pivot * root.scale.y;
    const forward = -h * Math.sin(this.tumble);
    root.position.x += Math.sin(yaw) * forward;
    root.position.z += Math.cos(yaw) * forward;
    root.position.y += h - h * Math.cos(this.tumble) + lift;
  }
}
