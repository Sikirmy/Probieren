// Platzhalter-Golfer aus Primitives mit prozeduraler Animation
// (Laufen, Springen, Hechtsprung, Schleichen, Ausholen, Schwung, Jubel).

import * as THREE from 'three';
import { clamp, damp, lerp } from '@krawall/shared';
import type { CharacterDef, PlayerMode } from '@krawall/shared';

/** Was die Animation vom Spieler wissen muss. PlayerSim erfüllt das; die Lobby liefert eine feste Pose. */
export interface GolferPose {
  mode: PlayerMode;
  vel: { x: number; z: number };
  grounded: boolean;
  sneaking: boolean;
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
}

/** Wie der Golfer ein Item benutzt: werfen, zielen/schiessen, trinken/essen, tröten, hochhalten. */
const ITEM_GESTURE: Record<string, 'throw' | 'aim' | 'eat' | 'horn' | 'raise' | 'plant'> = {
  frostbeule: 'throw',
  suchdackel: 'throw',
  korkenknaller: 'aim',
  donnerbuechse: 'aim',
  adlerauge: 'aim',
  paparazzo: 'aim',
  espresso: 'eat',
  xxlbrezel: 'eat',
  troeoete: 'horn',
  maulwurfshuegel: 'plant',
  nebelkerze: 'plant',
};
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

function limb(width: number, length: number, depth: number, material: THREE.Material): THREE.Group {
  const pivot = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, length, depth), material);
  mesh.position.y = -length / 2;
  mesh.castShadow = true;
  pivot.add(mesh);
  return pivot;
}

export class GolferView {
  readonly root = new THREE.Group();
  /** Neigt/duckt den ganzen Körper (Hechtsprung, Schleichen). */
  private readonly body = new THREE.Group();
  private readonly legL: THREE.Group;
  private readonly legR: THREE.Group;
  private readonly armL: THREE.Group;
  private readonly armR: THREE.Group;
  private readonly shield: THREE.Mesh;
  private readonly stars: THREE.Group;
  private readonly ice: THREE.Mesh;
  private readonly clubMat: THREE.MeshLambertMaterial;
  private readonly flame: THREE.Mesh;
  private readonly materials: THREE.Material[] = [];
  private readonly baseScale = new THREE.Vector3();
  /** Zeigt diese Kachel den Golfer selbst? Nur dann bleibt er unsichtbar halb durchscheinend sichtbar. */
  private ghost = 1;
  private walkPhase = 0;
  private time = 0;
  private lean = 0;
  private crouch = 0;
  private dive = 0;

  constructor(colorHex: string, character: CharacterDef) {
    const color = new THREE.Color(colorHex);
    const dark = color.clone().multiplyScalar(0.62);
    const shirt = new THREE.MeshLambertMaterial({ color });
    const sleeve = new THREE.MeshLambertMaterial({ color: dark });
    const pants = new THREE.MeshLambertMaterial({ color: PANTS });
    const skin = new THREE.MeshLambertMaterial({ color: SKIN });
    const hatMat = new THREE.MeshLambertMaterial({ color: dark });

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.34, 0.72, 8), shirt);
    torso.position.y = 0.98;
    torso.castShadow = true;

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.27, 10, 8), skin);
    head.position.y = 1.6;
    head.castShadow = true;
    const eyeGeo = new THREE.SphereGeometry(0.045, 6, 5);
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x1a1a1a });
    const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
    const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
    eyeL.position.set(0.1, 1.64, 0.235);
    eyeR.position.set(-0.1, 1.64, 0.235);

    this.legL = limb(0.17, 0.62, 0.2, pants);
    this.legR = limb(0.17, 0.62, 0.2, pants);
    this.legL.position.set(0.14, 0.62, 0);
    this.legR.position.set(-0.14, 0.62, 0);
    this.armL = limb(0.13, 0.55, 0.13, sleeve);
    this.armR = limb(0.13, 0.55, 0.13, sleeve);
    this.armL.position.set(0.4, 1.28, 0);
    this.armR.position.set(-0.4, 1.28, 0);

    // Schläger in der rechten Hand
    const club = new THREE.Group();
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 1.0, 5),
      new THREE.MeshLambertMaterial({ color: 0xd9dde5 }),
    );
    shaft.position.y = -0.5;
    this.clubMat = new THREE.MeshLambertMaterial({ color: 0x40454f });
    const clubHead = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.08, 0.22), this.clubMat);
    clubHead.position.set(0, -1.0, 0.08);
    // Düsen-Driver: Flamme am Schlägerkopf.
    this.flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.09, 0.4, 7),
      new THREE.MeshBasicMaterial({ color: 0xff8a1f, transparent: true, opacity: 0.85 }),
    );
    this.flame.position.set(0, -1.0, -0.15);
    this.flame.rotation.x = -Math.PI / 2;
    this.flame.visible = false;
    club.add(shaft, clubHead, this.flame);
    club.position.y = -0.52;
    club.rotation.x = -0.55;
    this.armR.add(club);

    this.body.add(torso, head, eyeL, eyeR, this.armL, this.armR, this.buildHat(character.hat, hatMat));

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

    // Eingefroren: Eisblock um den ganzen Golfer.
    this.ice = new THREE.Mesh(
      new THREE.BoxGeometry(1.25, 2.25, 1.0),
      new THREE.MeshLambertMaterial({ color: 0xbfeaff, transparent: true, opacity: 0.55, depthWrite: false, emissive: 0x3f7fa0 }),
    );
    this.ice.position.y = 1.05;
    this.ice.visible = false;
    this.ice.renderOrder = 4;

    this.root.add(this.body, this.legL, this.legR, this.shield, this.stars, this.ice);
    const [wide, tall] = BUILD_SCALE[character.build];
    this.baseScale.set(wide, tall, wide);
    this.root.scale.copy(this.baseScale);
    // Für die Nebelkerze: alle Materialien des Golfers lassen sich ausblenden.
    this.root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || mesh === this.shield || mesh === this.ice) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) if (!this.materials.includes(m)) this.materials.push(m);
    });
    // Erst nach vorn kippen (Hechtsprung), dann in Blickrichtung drehen.
    this.root.rotation.order = 'YXZ';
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
    this.stars.visible = player.mode === 'stunned';
    this.stars.rotation.y = this.time * 7;
    this.ice.visible = player.mode === 'frozen';
    this.root.position.set(x, y, z);
    this.root.rotation.y = yaw;
    this.root.scale.copy(this.baseScale).multiplyScalar(player.giantScale);
    // Düsen-Driver geladen: Schlägerkopf glüht, Flamme flackert.
    const boosted = player.superShot !== null;
    this.clubMat.color.setHex(boosted ? 0xff6a00 : 0x40454f);
    this.flame.visible = boosted;
    if (boosted) this.flame.scale.set(1, 0.7 + Math.random() * 0.6, 1);
    if (player.mode === 'frozen') {
      // Im Eis erstarrt: keine Bewegung, nur die Glättung von vorher bleibt stehen.
      return;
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
      // Taumeln: nach hinten kippen, Arme und Beine schlenkern.
      lean = -0.55 + Math.sin(this.time * 9) * 0.12;
      armLx = armRx = 2.2 + Math.sin(this.time * 11) * 0.5;
      armLz = 0.9;
      armRz = -0.9;
      legL = Math.sin(this.time * 10) * 0.5;
      legR = -Math.sin(this.time * 10) * 0.5;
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
      if (player.sneaking) {
        crouch = 0.2;
        lean = 0.4;
      }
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
        case 'horn':
          armLx = armRx = -2.3;
          armLz = -0.45;
          armRz = 0.45;
          lean = -0.2;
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
    this.root.rotation.x = this.dive;
    this.root.position.y += hop + this.dive * 0.25;
  }
}
