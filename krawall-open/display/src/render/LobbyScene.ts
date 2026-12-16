// Lobby-Bild: Die Golfer aller beigetretenen Spieler stehen in einer Reihe am Abschlag und schauen
// in die Kamera. Wer am Handy Farbe oder Charakter wechselt, sieht es sofort auf dem grossen Bildschirm.

import * as THREE from 'three';
import { DEG2RAD, MAX_PLAYERS } from '@krawall/shared';
import type { CharacterDef, Cosmetics } from '@krawall/shared';
import type { SimWorld } from '../sim/SimWorld';
import { disposeObject } from './dispose';
import { GolferView } from './GolferView';
import type { GolferPose } from './GolferView';

export interface LobbyGolfer {
  id: string;
  colorHex: string;
  character: CharacterDef;
  cosmetics: Cosmetics;
  /** Modus Teams: Ring in Teamfarbe. */
  teamHex: string | null;
  /** Bereit = der Golfer jubelt. */
  ready: boolean;
  connected: boolean;
}

const SPACING = 1.6;
const FOV = 40;
/** Anteil der Bildbreite, den die Reihe der acht Plätze einnimmt. */
const ROW_SHARE = 0.9;

const IDLE: GolferPose = {
  mode: 'normal',
  vel: { x: 0, y: 0, z: 0 },
  grounded: true,
  sinceShot: Infinity,
  charge: null,
  stance: false,
  sinceMelee: Infinity,
  shieldLeft: 0,
  invulnerableLeft: 0,
  giantScale: 1,
  sinceItem: Infinity,
  lastItem: '',
  superShot: null,
  fireClubLeft: 0,
  invisibleLeft: 0,
  koPhase: null,
  koTime: 0,
  koLevel: 1,
  koImpact: 0,
};
const CHEER: GolferPose = { ...IDLE, mode: 'finished' };

interface Entry {
  view: GolferView;
  key: string;
  golfer: LobbyGolfer;
}

export class LobbyScene {
  readonly camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.2, 1400);
  readonly root = new THREE.Group();
  /** Standpunkte der acht Plätze (Füsse), von links nach rechts im Bild. */
  readonly slots: THREE.Vector3[] = [];
  private readonly center = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly yaw: number;
  private readonly entries: (Entry | null)[] = [];
  private readonly projected = new THREE.Vector3();

  constructor(private readonly sim: SimWorld) {
    const tee = sim.hole.tee;
    this.yaw = tee.yaw * DEG2RAD;
    this.forward.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    this.center.set(tee.x, sim.groundY(tee.x, tee.z), tee.z);
    // Rechts aus Sicht der Golfer ist links im Bild – die Kamera steht ihnen gegenüber.
    const right = new THREE.Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const offset = ((MAX_PLAYERS - 1) / 2 - i) * SPACING;
      const x = tee.x + right.x * offset;
      const z = tee.z + right.z * offset;
      this.slots.push(new THREE.Vector3(x, sim.groundY(x, z), z));
      this.entries.push(null);
    }
  }

  /** Mittelpunkt der Reihe (für die Schattenkarte). */
  get focus(): THREE.Vector3 {
    return this.center;
  }

  /** Golfer an die Spielerliste angleichen; Platz i gehört dem i-ten Spieler. */
  sync(golfers: readonly LobbyGolfer[]): void {
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const golfer = golfers[i] ?? null;
      const entry = this.entries[i];
      const key = golfer ? `${golfer.id}|${golfer.colorHex}|${golfer.character.id}|${JSON.stringify(golfer.cosmetics)}|${golfer.teamHex}` : '';
      if (entry && entry.key === key && golfer) {
        entry.golfer = golfer;
        continue;
      }
      if (entry) {
        this.root.remove(entry.view.root);
        disposeObject(entry.view.root);
        this.entries[i] = null;
      }
      if (golfer) {
        const view = new GolferView(golfer.colorHex, golfer.character, golfer.cosmetics);
        view.setTeam(golfer.teamHex);
        this.root.add(view.root);
        this.entries[i] = { view, key, golfer };
      }
    }
  }

  /** Emote über einem Golfer in der Lobby. */
  emote(id: string, icon: string): void {
    this.entries.find((e) => e?.golfer.id === id)?.view.showEmote(icon);
  }

  update(dt: number, aspect: number): void {
    // Abstand so wählen, dass alle acht Plätze ins Bild passen – egal wie breit der Bildschirm ist.
    const width = (MAX_PLAYERS * SPACING) / ROW_SHARE;
    const distance = Math.max(8, width / (2 * Math.tan((FOV * DEG2RAD) / 2) * aspect));
    const cam = this.camera;
    cam.aspect = aspect;
    cam.updateProjectionMatrix();
    const cx = this.center.x + this.forward.x * distance;
    const cz = this.center.z + this.forward.z * distance;
    cam.position.set(cx, Math.max(this.center.y + 2.3, this.sim.groundY(cx, cz) + 1.4), cz);
    cam.lookAt(this.center.x, this.center.y + 1.45, this.center.z);
    cam.updateMatrixWorld();

    for (let i = 0; i < MAX_PLAYERS; i++) {
      const entry = this.entries[i];
      if (!entry) continue;
      const slot = this.slots[i];
      entry.view.update(dt, entry.golfer.ready && entry.golfer.connected ? CHEER : IDLE, slot.x, slot.y, slot.z, this.yaw);
    }
  }

  /** Bildschirm-Position (Anteile 0..1, Ursprung oben links) der Füsse an Platz i. */
  slotScreen(index: number): { x: number; y: number } {
    this.projected.copy(this.slots[index]).project(this.camera);
    return { x: (this.projected.x + 1) / 2, y: (1 - this.projected.y) / 2 };
  }

  dispose(): void {
    for (const entry of this.entries) if (entry) disposeObject(entry.view.root);
    this.entries.fill(null);
    this.root.clear();
  }
}
