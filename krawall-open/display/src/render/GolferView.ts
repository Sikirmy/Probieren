// Platzhalter-Golfer aus Primitives mit prozeduraler Animation
// (Laufen, Springen, Hechtsprung, Ausholen, Schwung, Jubel).

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DEFAULT_COSMETICS, clamp, damp, lerp } from '@krawall/shared';
import type { CharacterDef, Cosmetics, PlayerMode } from '@krawall/shared';
import { buildClub, buildCosmeticHat, buildFace, outfitMaterial } from './cosmetics';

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
  /** Meilenstein 6: Grösse (XXL-Brezel), zuletzt eingesetztes Item, Düsen-Driver, Unsichtbarkeit. */
  giantScale: number;
  sinceItem: number;
  lastItem: string;
  superShot: { powerMul: number; spreadDeg: number } | null;
  invisibleLeft: number;
  /** Knockout: Phase, Zeit darin, Stufe und Aufschlag-Tempo (Squash beim Landen). */
  koPhase: 'fly' | 'lie' | 'getup' | null;
  koTime: number;
  koLevel: number;
  koImpact: number;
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

const BUILD_SCALE: Record<CharacterDef['build'], [number, number]> = {
  normal: [1, 1],
  rund: [1.22, 0.94],
  lang: [0.9, 1.1],
  klein: [1.02, 0.86],
};

/** Drei Helligkeitsstufen: Cartoon-Schattierung (Cel-Shading) für alle Golfer. */
let toonRamp: THREE.DataTexture | null = null;
function toon(color: THREE.ColorRepresentation): THREE.MeshToonMaterial {
  if (!toonRamp) {
    toonRamp = new THREE.DataTexture(new Uint8Array([110, 110, 110, 255, 190, 190, 190, 255, 255, 255, 255, 255]), 3, 1);
    toonRamp.minFilter = toonRamp.magFilter = THREE.NearestFilter;
    toonRamp.needsUpdate = true;
  }
  return new THREE.MeshToonMaterial({ color, gradientMap: toonRamp });
}

/** Dunkler Umriss: dieselbe Form etwas grösser, nur die Rückseiten (gilt für Rumpf und Kopf). */
const OUTLINE = new THREE.MeshBasicMaterial({ color: 0x1b1f2a, side: THREE.BackSide });
function outline(mesh: THREE.Mesh, grow: number): THREE.Mesh {
  const shell = new THREE.Mesh(mesh.geometry, OUTLINE);
  shell.position.copy(mesh.position);
  shell.scale.copy(mesh.scale).multiplyScalar(grow);
  shell.userData.outline = true;
  return shell;
}

/** Arm oder Bein: runde Kapsel, am oberen Ende drehbar; unten Hand bzw. Schuh. */
function limb(radius: number, length: number, material: THREE.Material, end?: THREE.Mesh): THREE.Group {
  const pivot = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(radius, Math.max(0.01, length - radius * 2), 4, 10), material);
  mesh.position.y = -length / 2;
  mesh.castShadow = true;
  pivot.add(mesh);
  if (end) {
    end.position.y += -length;
    end.castShadow = true;
    pivot.add(end);
  }
  return pivot;
}

export class GolferView {
  readonly root = new THREE.Group();
  /** Neigt/duckt den ganzen Körper (Hechtsprung). */
  private readonly body = new THREE.Group();
  private readonly legL: THREE.Group;
  private readonly legR: THREE.Group;
  private readonly armL: THREE.Group;
  private readonly armR: THREE.Group;
  private readonly shield: THREE.Mesh;
  private readonly stars: THREE.Group;
  private readonly clubMat: THREE.MeshLambertMaterial;
  private readonly flame: THREE.Mesh;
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
  private crouch = 0;
  private dive = 0;
  /** Überschlag im Knockout (rad um die Querachse). */
  private tumble = 0;

  constructor(colorHex: string, character: CharacterDef, cosmetics: Cosmetics = DEFAULT_COSMETICS) {
    const color = new THREE.Color(colorHex);
    const dark = color.clone().multiplyScalar(0.62);
    const shirt = toon(color);
    const sleeve = toon(dark);
    const pants = toon(PANTS);
    const skin = toon(SKIN);
    const hatMat = toon(dark);
    const shoe = toon(0xf4f4f4);

    // Rumpf: abgerundet, oben etwas schmaler; darunter die Hüfte in Hosenfarbe.
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.31, 0.26, 6, 14), outfitMaterial(cosmetics.outfit, colorHex) ?? shirt);
    torso.position.y = 1.0;
    torso.scale.set(1, 1, 0.82);
    torso.castShadow = true;
    const hips = new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 8, 0, Math.PI * 2, Math.PI * 0.35, Math.PI * 0.65), pants);
    hips.position.y = 0.74;
    hips.scale.set(1, 0.75, 0.82);
    hips.castShadow = true;

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 18, 14), skin);
    head.position.y = 1.6;
    head.scale.set(1, 0.96, 0.95);
    head.castShadow = true;
    // Cartoon-Augen: weisse Augäpfel, dunkle Pupillen mit Lichtpunkt; dazu eine kleine Nase.
    const white = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const dark2 = new THREE.MeshBasicMaterial({ color: 0x1a1a1a });
    // Alles Weisse (Augäpfel, Lichtpunkte) und alles Dunkle (Pupillen) je als eine Geometrie: 2 statt 6 Meshes.
    const whites: THREE.BufferGeometry[] = [];
    const pupils: THREE.BufferGeometry[] = [];
    for (const side of [1, -1]) {
      whites.push(new THREE.SphereGeometry(0.068, 12, 10).scale(1, 1.2, 0.6).translate(0.1 * side, 1.645, 0.2));
      whites.push(new THREE.SphereGeometry(0.012, 6, 4).translate(0.1 * side + 0.012, 1.656, 0.262));
      pupils.push(new THREE.SphereGeometry(0.038, 10, 8).scale(1, 1.15, 0.5).translate(0.1 * side, 1.64, 0.243));
    }
    const eyes = new THREE.Group();
    eyes.add(new THREE.Mesh(mergeGeometries(whites), white), new THREE.Mesh(mergeGeometries(pupils), dark2));
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), toon(0xf5b98f));
    nose.position.set(0, 1.575, 0.27);
    const eyeL = eyes;
    const eyeR = nose;

    const shoeGeo = new THREE.SphereGeometry(0.12, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    const makeShoe = () => {
      const m = new THREE.Mesh(shoeGeo, shoe);
      m.scale.set(1, 0.8, 1.55);
      m.position.set(0, -0.06, 0.06);
      return m;
    };
    const handGeo = new THREE.SphereGeometry(0.085, 10, 8);
    this.legL = limb(0.1, 0.6, pants, makeShoe());
    this.legR = limb(0.1, 0.6, pants, makeShoe());
    this.legL.position.set(0.14, 0.62, 0);
    this.legR.position.set(-0.14, 0.62, 0);
    this.armL = limb(0.075, 0.5, sleeve, new THREE.Mesh(handGeo, skin));
    this.armR = limb(0.075, 0.5, sleeve, new THREE.Mesh(handGeo, skin));
    this.armL.position.set(0.4, 1.28, 0);
    this.armR.position.set(-0.4, 1.28, 0);

    // Schläger in der rechten Hand (Skin aus der Kosmetik)
    this.clubMat = new THREE.MeshLambertMaterial({ color: 0x40454f });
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
    club.position.y = -0.52;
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
    // Gesichts-Kosmetik sitzt vor den neuen, grösseren Augen.
    const face = buildFace(cosmetics.face);
    face.position.z = 0.03;
    this.body.add(torso, outline(torso, 1.06), hips, head, outline(head, 1.07), eyeL, eyeR, this.armL, this.armR, hat, face);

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

    // Sterne über dem Kopf, solange der Golfer gestunnt ist.
    this.stars = new THREE.Group();
    const starGeo = new THREE.OctahedronGeometry(0.11);
    const starMat = new THREE.MeshBasicMaterial({ color: 0xffe14a });
    for (let i = 0; i < 3; i++) {
      const star = new THREE.Mesh(starGeo, starMat);
      const a = (i / 3) * Math.PI * 2;
      star.position.set(Math.cos(a) * 0.42, 0, Math.sin(a) * 0.42);
      this.stars.add(star);
    }
    this.stars.position.y = 2.25;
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
      add(new THREE.BoxGeometry(0.34, 0.04, 0.26), 0, 1.68, 0.32);
    } else if (kind === 'bommel') {
      add(new THREE.ConeGeometry(0.28, 0.38, 8), 0, 1.97, 0);
      add(new THREE.SphereGeometry(0.09, 6, 5), 0, 2.2, 0);
    } else if (kind === 'zylinder') {
      add(new THREE.CylinderGeometry(0.34, 0.34, 0.04, 10), 0, 1.83, 0);
      add(new THREE.CylinderGeometry(0.21, 0.21, 0.36, 10), 0, 2.02, 0);
    } else {
      add(new THREE.CylinderGeometry(0.285, 0.285, 0.1, 10, 1, true), 0, 1.74, 0);
      add(new THREE.BoxGeometry(0.4, 0.04, 0.3), 0, 1.72, 0.34);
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
    this.stars.rotation.y = this.time * 7;
    if (this.spinner) this.spinner.rotation.y += dt * (8 + Math.hypot(player.vel.x, player.vel.z) * 3);
    this.updateEmote(dt, player.invisibleLeft > 0);
    this.root.position.set(x, y, z);
    this.root.rotation.y = yaw;
    this.root.scale.copy(this.baseScale).multiplyScalar(player.giantScale);
    // Düsen-Driver geladen: Schlägerkopf glüht, Flamme flackert.
    const boosted = player.superShot !== null;
    this.clubMat.color.setHex(boosted ? 0xff6a00 : 0x40454f);
    this.flame.visible = boosted;
    if (boosted) this.flame.scale.set(1, 0.7 + Math.random() * 0.6, 1);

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
      this.walkPhase += speed * dt * 2.3;
      const swing = Math.sin(this.walkPhase) * clamp(speed / 3, 0, 1);
      legL = swing * 0.9;
      legR = -swing * 0.9;
      armLx = -swing * 0.7;
      armRx = swing * 0.7;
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
    this.body.position.y = -this.crouch + Math.sin(this.time * 2.2) * 0.008;
    this.body.position.z = this.lean * 0.25;
    this.dive = lerp(this.dive, dive, damp(26, dt));
    if (player.mode === 'stunned' && player.koPhase) {
      this.ragdoll(dt, player, yaw);
      return;
    }
    this.tumble = 0;
    this.root.rotation.x = this.dive;
    this.root.position.y += hop + this.dive * 0.25;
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
