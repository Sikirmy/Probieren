// Baut die sichtbare Welt eines Lochs aus denselben Daten wie die Simulation:
// Terrain, Wasser, Objekte, Bäume/Felsen, Fahne, Abschlag und Checkpoints.

import * as THREE from 'three';
import { DEG2RAD, SURFACE_TYPES, hash2, teePosition, valueNoise2D } from '@krawall/shared';
import type { HoleDef } from '@krawall/shared';
import type { SimWorld } from '../sim/SimWorld';
import { disposeObject } from './dispose';
import { buildSurroundings, surroundingsHeight } from './Surroundings';
import { buildIsland, buildMover } from './islands';
import { buildGates, type GateView } from './gates';
import { buildLandmark, type Landmark } from './landmarks';
import { buildWaterMaterial } from './water';
import { buildVegetation } from './vegetation';
import { buildDecor, type Decor } from './decor';
import { plantTrees, windUniforms } from './trees';
import { CHECKPOINT_ACTIVE, CHECKPOINT_INACTIVE } from './palette';
import { biomeTheme, type BiomeTheme } from './biome';
import { buildProp, pebbleGeometry } from './props';
import { toy } from './toon';

export class CourseView {
  readonly root = new THREE.Group();
  private readonly checkpointMarkers: { group: THREE.Group; material: THREE.MeshBasicMaterial; baseY: number }[] = [];
  private readonly flag: THREE.Mesh;
  private readonly pads = new Map<number, { squash: THREE.Group; scale: number; speed: number }>();
  private readonly movers: THREE.Group[] = [];
  private landmark: Landmark | null = null;
  private readonly gates: GateView;
  private readonly decor: Decor;
  private time = 0;
  private detail = true;
  readonly theme: BiomeTheme;

  constructor(private readonly sim: SimWorld) {
    this.theme = biomeTheme(sim.hole.biome);
    this.root.add(this.buildTerrain());
    const lm = sim.hole.landmark;
    this.root.add(
      buildSurroundings(sim.terrain, sim.hole.waterLevel, this.theme, lm ? [{ x: lm.x, z: lm.z, r: 38 * (lm.scale ?? 1) }] : []),
    );
    if (lm) {
      // Wahrzeichen am Rand: steht auf der Landschaft, ein Sockel versinkt im Boden.
      const ground = surroundingsHeight(sim.terrain, sim.hole.waterLevel, this.theme);
      this.landmark = buildLandmark(lm.kind);
      const root = this.landmark.root;
      root.position.set(lm.x, ground(lm.x, lm.z) - 0.6, lm.z);
      root.rotation.y = (lm.rot ?? 0) * DEG2RAD;
      root.scale.setScalar(lm.scale ?? 1);
      root.name = 'landmark';
      this.root.add(root);
    }
    this.buildMovers();
    const tee = teePosition(sim.hole, sim.terrain, 3, 8);
    this.root.add(
      buildVegetation(
        sim.terrain,
        [
          { x: tee.x, z: tee.z, r: 12 },
          { x: sim.holePos.x, z: sim.holePos.z, r: 7 },
          ...sim.checkpoints.map((c) => ({ x: c.x, z: c.z, r: 4 })),
        ],
        sim.hole.id.length * 31 + 7,
        this.theme,
      ),
    );
    this.decor = buildDecor({
      terrain: sim.terrain,
      hole: sim.hole,
      holePos: sim.holePos,
      tee: { x: tee.x, z: tee.z, yaw: sim.hole.tee.yaw },
      keepClear: [
        { x: tee.x, z: tee.z, r: 10 },
        { x: sim.holePos.x, z: sim.holePos.z, r: 12 },
        ...sim.checkpoints.map((c) => ({ x: c.x, z: c.z, r: 4 })),
        ...sim.hole.itemSpawns.map((c) => ({ x: c.x, z: c.z, r: 2 })),
        ...sim.hole.props.map((p) => ({ x: p.x, z: p.z, r: (p.type === 'box' ? Math.hypot(p.size[0], p.size[2] ?? 1) / 2 : p.size[0]) + 1 })),
      ],
      theme: this.theme,
      waterLevel: sim.hole.waterLevel,
    });
    this.root.add(this.decor.root);
    if (sim.hole.waterLevel !== null) this.root.add(this.buildWater(sim.hole.waterLevel));
    this.root.add(this.buildProps());
    this.root.add(this.buildScatter());
    this.root.add(this.buildTee());
    this.flag = this.buildHole();
    this.buildCheckpoints();
    const water = sim.hole.waterLevel;
    this.gates = buildGates(sim.gates, (x, z) => Math.max(sim.terrain.heightAt(x, z), water ?? -Infinity));
    this.root.add(this.gates.root);
  }

  /** Trickschuss-Tor blitzt auf (Durchflug weiss, Abprall rot). */
  flashGate(index: number, blocked: boolean): void {
    this.gates.flash(index, blocked);
  }

  private buildTerrain(): THREE.Mesh {
    const terrain = this.sim.terrain;
    const { vertices, indices } = terrain.buildMesh();
    const vertexCount = vertices.length / 3;
    // Jede Ecke mischt die Farben der angrenzenden Dreiecke: weiche Übergänge zwischen Fairway, Rough, Sand
    // und Ufer statt Zickzack-Kanten. Mähstreifen nur dort, wo Fairway bzw. Grün liegt.
    const sum = new Float32Array(vertexCount * 3);
    const count = new Float32Array(vertexCount);
    const mown = new Float32Array(vertexCount);
    const green = new Float32Array(vertexCount);
    const color = new THREE.Color();
    for (let t = 0; t < indices.length / 3; t++) {
      const surface = SURFACE_TYPES[terrain.triSurface[t]];
      color.setHex(this.theme.surfaces[surface]);
      for (let k = 0; k < 3; k++) {
        const v = indices[t * 3 + k];
        sum[v * 3] += color.r;
        sum[v * 3 + 1] += color.g;
        sum[v * 3 + 2] += color.b;
        count[v] += 1;
        if (surface === 'fairway') mown[v] += 1;
        if (surface === 'green') green[v] += 1;
      }
    }
    const colors = new Float32Array(vertexCount * 3);
    const normals = new Float32Array(vertexCount * 3);
    for (let v = 0; v < vertexCount; v++) {
      const x = vertices[v * 3];
      const z = vertices[v * 3 + 2];
      const c = Math.max(1, count[v]);
      color.setRGB(sum[v * 3] / c, sum[v * 3 + 1] / c, sum[v * 3 + 2] / c);
      const n = terrain.normalAt(x, z);
      let light = valueNoise2D(x / 14, z / 14, 5) * 0.022 + valueNoise2D(x / 4, z / 4, 8) * 0.008;
      // Mähstreifen: breite, schräge Bahnen auf dem Fairway, Schachbrett auf dem Grün.
      light += (mown[v] / c) * (Math.floor((z + x * 0.35) / 4.5) % 2 === 0 ? 0.06 : -0.03);
      light += (green[v] / c) * ((Math.floor(x / 2.5) + Math.floor(z / 2.5)) % 2 === 0 ? 0.045 : -0.025);
      light -= (1 - n.y) * 0.2;
      color.offsetHSL(0, 0, light);
      colors.set([color.r, color.g, color.b], v * 3);
      normals.set([n.x, n.y, n.z], v * 3);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true }));
    mesh.receiveShadow = true;
    mesh.name = 'terrain';
    return mesh;
  }

  private buildWater(level: number): THREE.Mesh {
    const t = this.sim.terrain;
    // Am Strand reicht das Meer bis zum Horizont.
    const margin = this.theme.land.sea ? 1500 : 40;
    const geometry = new THREE.PlaneGeometry(t.maxX - t.minX + margin, t.maxZ - t.minZ + margin);
    geometry.rotateX(-Math.PI / 2);
    const material = buildWaterMaterial(t, level, this.theme.water);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set((t.minX + t.maxX) / 2, level, (t.minZ + t.maxZ) / 2);
    mesh.renderOrder = 1;
    mesh.name = 'water';
    return mesh;
  }

  private buildProps(): THREE.Group {
    const group = new THREE.Group();
    group.name = 'props';
    for (const [index, prop] of this.sim.hole.props.entries()) {
      if (prop.type === 'pad') {
        group.add(this.buildPad(prop, index));
        continue;
      }
      if (prop.type === 'island') {
        const island = buildIsland(prop.size[0], prop.size[1], this.theme, prop.surface, index * 11 + 1);
        island.position.set(prop.x, this.sim.propCenterY(prop), prop.z);
        island.rotation.y = (prop.rot ?? 0) * DEG2RAD;
        group.add(island);
        continue;
      }
      const mesh = buildProp(prop, index, this.theme);
      mesh.position.set(prop.x, this.sim.propCenterY(prop), prop.z);
      mesh.rotation.set((prop.pitch ?? 0) * DEG2RAD, (prop.rot ?? 0) * DEG2RAD, 0, 'YXZ');
      group.add(mesh);
    }
    return group;
  }

  /** Sprungpilz: flacher, gepunkteter Hut auf kurzem Stiel; ein Pfeil zeigt, wohin er schleudert. */
  private buildPad(prop: HoleDef['props'][number], index: number): THREE.Group {
    const r = prop.size[0];
    const h = prop.size[1];
    // Der Hut wölbt sich etwas über die (flache) Kollisionsfläche.
    const top = this.sim.propCenterY(prop) + h / 2 + 0.2;
    const pad = new THREE.Group();
    pad.position.set(prop.x, top - h, prop.z);
    pad.rotation.y = (prop.rot ?? 0) * DEG2RAD;
    const squash = new THREE.Group();
    pad.add(squash);
    // Stiel: bauchig, unten mit Wurzelwulst (Drehkörper statt Zylinder).
    const stemProfile: THREE.Vector2[] = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      stemProfile.push(new THREE.Vector2(r * (0.42 + 0.12 * Math.sin(t * Math.PI) + 0.14 * (1 - t) ** 3), t * h * 0.75));
    }
    const stem = new THREE.Mesh(new THREE.LatheGeometry(stemProfile, 18), toy(0xfff1d6, { rim: 0.2 }));
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(r, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2),
      toy(new THREE.Color(prop.color ?? '#ff4f7b'), { rim: 0.35 }),
    );
    cap.scale.y = (h * 0.55) / r;
    cap.position.y = h * 0.45;
    squash.add(stem, cap);
    const spotMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const spot = new THREE.CircleGeometry(r * 0.16, 10);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.4;
      const d = r * 0.68;
      const m = new THREE.Mesh(spot, spotMaterial);
      // Auf die Hutwölbung setzen und nach aussen neigen.
      const y = h * 0.45 + h * 0.55 * Math.sqrt(Math.max(0, 1 - (d / r) ** 2)) + 0.02;
      m.position.set(Math.sin(a) * d, y, Math.cos(a) * d);
      m.lookAt(Math.sin(a) * d * 2.2, y + r * 0.9, Math.cos(a) * d * 2.2);
      squash.add(m);
    }
    // Pfeil oben auf dem Hut in Wurfrichtung (+Z lokal).
    const arrow = new THREE.Shape();
    const s = r * 0.42;
    arrow.moveTo(0, s);
    arrow.lineTo(s * 0.8, -s * 0.1);
    arrow.lineTo(s * 0.3, -s * 0.1);
    arrow.lineTo(s * 0.3, -s * 0.8);
    arrow.lineTo(-s * 0.3, -s * 0.8);
    arrow.lineTo(-s * 0.3, -s * 0.1);
    arrow.lineTo(-s * 0.8, -s * 0.1);
    arrow.closePath();
    const arrowMesh = new THREE.Mesh(new THREE.ShapeGeometry(arrow), new THREE.MeshBasicMaterial({ color: 0xffe14d }));
    arrowMesh.rotation.x = -Math.PI / 2;
    arrowMesh.position.y = h + 0.03;
    squash.add(arrowMesh);
    pad.traverse((o) => {
      o.castShadow = true;
      o.receiveShadow = true;
    });
    this.pads.set(index, { squash, scale: 1, speed: 0 });
    return pad;
  }

  /** Bewegliche Plattformen: Grafik folgt der Simulation (siehe update). */
  private buildMovers(): void {
    for (const mover of this.sim.movers) {
      const mesh = buildMover(mover.def, this.theme, mover.index * 5 + 2);
      mesh.position.set(mover.pos.x, mover.pos.y, mover.pos.z);
      mesh.name = 'mover';
      this.root.add(mesh);
      this.movers.push(mesh);
    }
  }

  /** Sprungpilz federt (Spieler oder Ball hat ihn ausgelöst). */
  bumpPad(index: number): void {
    const pad = this.pads.get(index);
    if (pad) pad.speed = -7;
  }

  private buildScatter(): THREE.Group {
    const group = new THREE.Group();
    group.name = 'scatter';
    const trees = this.sim.scatter.filter((s) => s.kind === 'tree');
    const rocks = this.sim.scatter.filter((s) => s.kind === 'rock');
    const matrix = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const color = new THREE.Color();

    // Zwei Baumarten je nach Biom (Tanne/Laubbaum, Kaktus/Palme, verschneite Tanne …).
    for (const mesh of plantTrees(trees.map((s) => ({ x: s.x, y: s.y, z: s.z, s: s.scale, r: s.rot })), this.theme, 0.15)) {
      group.add(mesh);
    }

    if (rocks.length > 0) {
      const mesh = new THREE.InstancedMesh(pebbleGeometry(4.2, 2, 0.16), toy(0xffffff, { rim: 0.2 }), rocks.length);
      rocks.forEach((s, i) => {
        quat.setFromAxisAngle(up, s.rot);
        matrix.compose(
          new THREE.Vector3(s.x, s.y + 0.2 * s.scale, s.z),
          quat,
          new THREE.Vector3(0.95 * s.scale, 0.72 * s.scale, 0.95 * s.scale),
        );
        mesh.setMatrixAt(i, matrix);
        const [h0, h1, sat, l0, l1] = this.theme.rocks;
        mesh.setColorAt(i, color.setHSL(h0 + (h1 - h0) * hash2(i, 3, 8), sat, l0 + (l1 - l0) * hash2(i, 4, 8)));
      });
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  }

  /** Zwei Markierungen links und rechts der Abschlaglinie. */
  private buildTee(): THREE.Group {
    const group = new THREE.Group();
    group.name = 'tee';
    const { hole, terrain } = this.sim;
    const material = new THREE.MeshLambertMaterial({ color: 0xffffff });
    for (const index of [-1, 8]) {
      const p = teePosition(hole, terrain, index, 8);
      const marker = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), material);
      marker.position.set(p.x, terrain.heightAt(p.x, p.z) + 0.2, p.z);
      marker.castShadow = true;
      group.add(marker);
    }
    return group;
  }

  private buildHole(): THREE.Mesh {
    const group = new THREE.Group();
    group.name = 'hole';
    const p = this.sim.holePos;
    const r = this.sim.bal.hole.radius;
    group.position.set(p.x, p.y, p.z);
    const normal = this.sim.terrain.normalAt(p.x, p.z);
    const tilt = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(normal.x, normal.y, normal.z),
    );

    const cup = new THREE.Mesh(
      new THREE.CircleGeometry(r, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x151515 }),
    );
    cup.position.y = 0.03;
    cup.quaternion.copy(tilt);
    const rim = new THREE.Mesh(
      new THREE.RingGeometry(r, r + 0.09, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
    );
    rim.position.y = 0.035;
    rim.quaternion.copy(tilt);

    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.045, 4.2, 6).translate(0, 2.1, 0),
      new THREE.MeshLambertMaterial({ color: 0xfafafa }),
    );
    pole.castShadow = true;

    // Fahne als Stoff: ein unterteiltes Dreieck, das im Shader weht (Welle nimmt zur Spitze hin zu).
    const flagGeo = new THREE.PlaneGeometry(1.5, 0.9, 10, 4).translate(0.75, -0.45, 0);
    const fp = flagGeo.attributes.position;
    for (let i = 0; i < fp.count; i++) {
      // Rechteck zum Wimpel formen: rechts spitz zulaufen lassen.
      const u = fp.getX(i) / 1.5;
      fp.setY(i, -0.45 + (fp.getY(i) + 0.45) * (1 - u) + u * 0);
    }
    const flagMat = new THREE.MeshLambertMaterial({ color: 0xff3355, side: THREE.DoubleSide, emissive: 0x4a0010 });
    flagMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = windUniforms.uTime;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float u = position.x / 1.5;
          transformed.z += sin(uTime * 6.0 - position.x * 4.0) * 0.16 * u;
          transformed.y += sin(uTime * 4.0 - position.x * 3.0) * 0.04 * u;`,
        );
    };
    const flag = new THREE.Mesh(flagGeo, flagMat);
    flag.position.y = 4.15;
    flag.castShadow = true;
    // Kleine goldene Kugel auf der Stange.
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), new THREE.MeshLambertMaterial({ color: 0xffd23f, emissive: 0x553300 }));
    knob.position.y = 4.26;
    // Becher: dunkle Röhre ins Loch, damit es Tiefe hat.
    const tube = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r, 0.5, 20, 1, true).translate(0, -0.22, 0),
      new THREE.MeshBasicMaterial({ color: 0x0c0c0c, side: THREE.BackSide }),
    );
    tube.quaternion.copy(tilt);

    // Lichtsäule: macht das Loch aus der Ferne und im Splitscreen auffindbar.
    const beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.3, 0.3, 46, 10, 1, true).translate(0, 27.5, 0),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.2,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        fog: false,
      }),
    );
    beacon.renderOrder = 2;

    group.add(cup, rim, tube, pole, flag, knob, beacon);
    this.root.add(group);
    return flag;
  }

  private buildCheckpoints(): void {
    const gemGeo = new THREE.OctahedronGeometry(0.55, 0);
    const ringGeo = new THREE.TorusGeometry(1.0, 0.07, 6, 20);
    const discGeo = new THREE.RingGeometry(this.sim.bal.checkpoint.radius - 0.25, this.sim.bal.checkpoint.radius, 32).rotateX(
      -Math.PI / 2,
    );
    for (const cp of this.sim.checkpoints) {
      const material = new THREE.MeshBasicMaterial({ color: CHECKPOINT_INACTIVE, transparent: true, opacity: 0.9 });
      const group = new THREE.Group();
      group.position.set(cp.x, cp.y, cp.z);
      const float = new THREE.Group();
      float.add(new THREE.Mesh(gemGeo, material), new THREE.Mesh(ringGeo, material));
      const disc = new THREE.Mesh(discGeo, material);
      disc.position.y = 0.12;
      group.add(float, disc);
      this.root.add(group);
      this.checkpointMarkers.push({ group: float, material, baseY: 2.4 });
    }
  }

  /**
   * Detailstufe: Bei vielen Kacheln (ab 5) fehlen Gras und Blumen, und vom Wald um den Platz wird nur die
   * vordere Hälfte gezeichnet. Spart rund die Hälfte der Dreiecke.
   */
  setDetail(high: boolean): void {
    if (high === this.detail) return;
    this.detail = high;
    this.root.traverse((o) => {
      if (o.name === 'fine') o.visible = high;
      if (o.name === 'forest' && o instanceof THREE.InstancedMesh) {
        o.userData.fullCount ??= o.count;
        o.count = high ? o.userData.fullCount : Math.ceil(o.userData.fullCount / 2);
      }
    });
  }

  /** Checkpoints zeigen den Zustand des betrachtenden Spielers (rot inaktiv, grün aktiv). */
  setActiveCheckpoint(index: number): void {
    this.checkpointMarkers.forEach((m, i) => m.material.color.setHex(i === index ? CHECKPOINT_ACTIVE : CHECKPOINT_INACTIVE));
  }

  /** `alpha` = Anteil des laufenden Simulationsschritts (zum Glätten der Plattformen). */
  update(dt: number, alpha = 1): void {
    this.time += dt;
    this.landmark?.update(dt, this.time);
    this.gates.update(this.time, this.sim.time);
    this.decor.update(this.time);
    for (let i = 0; i < this.movers.length; i++) {
      const m = this.sim.movers[i];
      this.movers[i].position.set(
        m.prev.x + (m.pos.x - m.prev.x) * alpha,
        m.prev.y + (m.pos.y - m.prev.y) * alpha,
        m.prev.z + (m.pos.z - m.prev.z) * alpha,
      );
    }
    windUniforms.uTime.value = this.time;
    for (let i = 0; i < this.checkpointMarkers.length; i++) {
      const m = this.checkpointMarkers[i];
      m.group.position.y = m.baseY + Math.sin(this.time * 2 + i) * 0.25;
      m.group.rotation.y = this.time * 1.5;
    }
    // Fahne flattert leicht
    this.flag.rotation.y = Math.sin(this.time * 0.8) * 0.15;
    // Sprungpilze federn nach (gedämpfte Feder um 1).
    for (const pad of this.pads.values()) {
      if (pad.speed === 0 && pad.scale === 1) continue;
      pad.speed += (-(pad.scale - 1) * 180 - pad.speed * 10) * dt;
      pad.scale += pad.speed * dt;
      if (Math.abs(pad.scale - 1) < 0.002 && Math.abs(pad.speed) < 0.02) {
        pad.scale = 1;
        pad.speed = 0;
      }
      pad.squash.scale.set(2 - pad.scale, pad.scale, 2 - pad.scale);
    }
  }

  dispose(): void {
    disposeObject(this.root);
  }
}
