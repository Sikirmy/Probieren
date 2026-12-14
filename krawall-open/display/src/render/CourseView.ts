// Baut die sichtbare Welt eines Lochs aus denselben Daten wie die Simulation:
// Terrain, Wasser, Objekte, Bäume/Felsen, Fahne, Abschlag und Checkpoints.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DEG2RAD, SURFACE_TYPES, hash2, teePosition } from '@krawall/shared';
import type { SimWorld } from '../sim/SimWorld';
import { disposeObject } from './dispose';
import { CHECKPOINT_ACTIVE, CHECKPOINT_INACTIVE, SURFACE_COLORS, WATER_COLOR } from './palette';

export class CourseView {
  readonly root = new THREE.Group();
  private readonly checkpointMarkers: { group: THREE.Group; material: THREE.MeshBasicMaterial; baseY: number }[] = [];
  private readonly flag: THREE.Mesh;
  private time = 0;

  constructor(private readonly sim: SimWorld) {
    this.root.add(this.buildTerrain());
    if (sim.hole.waterLevel !== null) this.root.add(this.buildWater(sim.hole.waterLevel));
    this.root.add(this.buildProps());
    this.root.add(this.buildScatter());
    this.root.add(this.buildTee());
    this.flag = this.buildHole();
    this.buildCheckpoints();
  }

  private buildTerrain(): THREE.Mesh {
    const terrain = this.sim.terrain;
    const { vertices, indices } = terrain.buildMesh();
    const triCount = indices.length / 3;
    const positions = new Float32Array(triCount * 9);
    const colors = new Float32Array(triCount * 9);
    const color = new THREE.Color();

    for (let t = 0; t < triCount; t++) {
      const surface = SURFACE_TYPES[terrain.triSurface[t]];
      let cz = 0;
      let cx = 0;
      for (let k = 0; k < 3; k++) {
        const v = indices[t * 3 + k] * 3;
        positions[t * 9 + k * 3] = vertices[v];
        positions[t * 9 + k * 3 + 1] = vertices[v + 1];
        positions[t * 9 + k * 3 + 2] = vertices[v + 2];
        cx += vertices[v] / 3;
        cz += vertices[v + 2] / 3;
      }
      // Jedes Dreieck leicht anders getönt; Fairway und Grün bekommen Mähstreifen.
      color.setHex(SURFACE_COLORS[surface]);
      let light = (hash2(t, 7, 3) - 0.5) * 0.05;
      if (surface === 'fairway') light += Math.floor(cz / 6) % 2 === 0 ? 0.018 : -0.018;
      if (surface === 'green') light += (Math.floor(cx / 3) + Math.floor(cz / 3)) % 2 === 0 ? 0.015 : -0.015;
      if (surface === 'rough') light += (hash2(t, 1, 9) - 0.5) * 0.05;
      color.offsetHSL(0, 0, light);
      for (let k = 0; k < 3; k++) {
        colors[t * 9 + k * 3] = color.r;
        colors[t * 9 + k * 3 + 1] = color.g;
        colors[t * 9 + k * 3 + 2] = color.b;
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.computeVertexNormals(); // nicht indiziert -> eine Normale pro Fläche (Low-Poly-Look)
    const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true }));
    mesh.receiveShadow = true;
    mesh.name = 'terrain';
    return mesh;
  }

  private buildWater(level: number): THREE.Mesh {
    const t = this.sim.terrain;
    const geometry = new THREE.PlaneGeometry(t.maxX - t.minX + 400, t.maxZ - t.minZ + 400);
    geometry.rotateX(-Math.PI / 2);
    const material = new THREE.MeshLambertMaterial({
      color: WATER_COLOR,
      transparent: true,
      opacity: 0.74,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set((t.minX + t.maxX) / 2, level, (t.minZ + t.maxZ) / 2);
    mesh.renderOrder = 1;
    mesh.name = 'water';
    return mesh;
  }

  private buildProps(): THREE.Group {
    const group = new THREE.Group();
    group.name = 'props';
    for (const prop of this.sim.hole.props) {
      const color = new THREE.Color(prop.color ?? SURFACE_COLORS[prop.surface]);
      const material = new THREE.MeshLambertMaterial({ color, flatShading: true });
      let mesh: THREE.Mesh;
      if (prop.type === 'box') {
        mesh = new THREE.Mesh(new THREE.BoxGeometry(prop.size[0], prop.size[1], prop.size[2]), material);
      } else {
        // Zylinder werden als kantige Felsbrocken gezeichnet (Kollision bleibt ein Zylinder).
        mesh = new THREE.Mesh(
          new THREE.CylinderGeometry(prop.size[0] * 0.78, prop.size[0], prop.size[1], 7),
          material,
        );
      }
      mesh.position.set(prop.x, this.sim.propCenterY(prop), prop.z);
      mesh.rotation.set((prop.pitch ?? 0) * DEG2RAD, (prop.rot ?? 0) * DEG2RAD, 0, 'YXZ');
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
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

    if (trees.length > 0) {
      const trunkGeo = new THREE.CylinderGeometry(0.2, 0.32, 2.6, 6).translate(0, 1.3, 0);
      const leavesGeo = mergeGeometries([
        new THREE.ConeGeometry(1.9, 3.2, 7).translate(0, 3.6, 0),
        new THREE.ConeGeometry(1.45, 2.8, 7).translate(0, 5.3, 0),
        new THREE.ConeGeometry(0.95, 2.2, 7).translate(0, 6.8, 0),
      ]);
      const trunks = new THREE.InstancedMesh(
        trunkGeo,
        new THREE.MeshLambertMaterial({ color: 0x7a4a26, flatShading: true }),
        trees.length,
      );
      const leaves = new THREE.InstancedMesh(
        leavesGeo,
        new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }),
        trees.length,
      );
      trees.forEach((s, i) => {
        quat.setFromAxisAngle(up, s.rot);
        matrix.compose(new THREE.Vector3(s.x, s.y - 0.15, s.z), quat, new THREE.Vector3(s.scale, s.scale, s.scale));
        trunks.setMatrixAt(i, matrix);
        leaves.setMatrixAt(i, matrix);
        leaves.setColorAt(i, color.setHSL(0.36 + hash2(i, 2, 5) * 0.06, 0.55, 0.26 + hash2(i, 9, 1) * 0.1));
      });
      trunks.castShadow = leaves.castShadow = true;
      group.add(trunks, leaves);
    }

    if (rocks.length > 0) {
      const mesh = new THREE.InstancedMesh(
        new THREE.IcosahedronGeometry(1, 0),
        new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }),
        rocks.length,
      );
      rocks.forEach((s, i) => {
        quat.setFromAxisAngle(up, s.rot);
        matrix.compose(
          new THREE.Vector3(s.x, s.y + 0.2 * s.scale, s.z),
          quat,
          new THREE.Vector3(0.95 * s.scale, 0.72 * s.scale, 0.95 * s.scale),
        );
        mesh.setMatrixAt(i, matrix);
        mesh.setColorAt(i, color.setHSL(0.6, 0.06, 0.5 + hash2(i, 4, 8) * 0.12));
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

    const flagGeo = new THREE.BufferGeometry();
    flagGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 0, -0.9, 0, 1.5, -0.45, 0]), 3));
    flagGeo.computeVertexNormals();
    const flag = new THREE.Mesh(flagGeo, new THREE.MeshBasicMaterial({ color: 0xff3355, side: THREE.DoubleSide }));
    flag.position.y = 4.15;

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

    group.add(cup, rim, pole, flag, beacon);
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

  /** Checkpoints zeigen den Zustand des betrachtenden Spielers (rot inaktiv, grün aktiv). */
  setActiveCheckpoint(index: number): void {
    this.checkpointMarkers.forEach((m, i) => m.material.color.setHex(i === index ? CHECKPOINT_ACTIVE : CHECKPOINT_INACTIVE));
  }

  update(dt: number): void {
    this.time += dt;
    for (let i = 0; i < this.checkpointMarkers.length; i++) {
      const m = this.checkpointMarkers[i];
      m.group.position.y = m.baseY + Math.sin(this.time * 2 + i) * 0.25;
      m.group.rotation.y = this.time * 1.5;
    }
    // Fahne flattert leicht
    this.flag.rotation.y = Math.sin(this.time * 3) * 0.25;
  }

  dispose(): void {
    disposeObject(this.root);
  }
}
