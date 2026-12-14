// Baut die sichtbare Welt eines Lochs aus denselben Daten wie die Simulation:
// Terrain, Wasser, Objekte, Bäume/Felsen, Fahne, Abschlag und Checkpoints.

import * as THREE from 'three';
import { DEG2RAD, SURFACE_TYPES, hash2, teePosition, valueNoise2D } from '@krawall/shared';
import type { SimWorld } from '../sim/SimWorld';
import { disposeObject } from './dispose';
import { buildSurroundings } from './Surroundings';
import { buildWaterMaterial } from './water';
import { buildVegetation } from './vegetation';
import { treeGeometries, windUniforms } from './trees';
import { CHECKPOINT_ACTIVE, CHECKPOINT_INACTIVE, SURFACE_COLORS } from './palette';

export class CourseView {
  readonly root = new THREE.Group();
  private readonly checkpointMarkers: { group: THREE.Group; material: THREE.MeshBasicMaterial; baseY: number }[] = [];
  private readonly flag: THREE.Mesh;
  private time = 0;
  private detail = true;

  constructor(private readonly sim: SimWorld) {
    this.root.add(this.buildTerrain());
    this.root.add(buildSurroundings(sim.terrain, sim.hole.waterLevel));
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
      ),
    );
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
      color.setHex(SURFACE_COLORS[surface]);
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
      let light = valueNoise2D(x / 14, z / 14, 5) * 0.03 + valueNoise2D(x / 4, z / 4, 8) * 0.012;
      light += (mown[v] / c) * (Math.floor(z / 5) % 2 === 0 ? 0.045 : -0.025);
      light += (green[v] / c) * ((Math.floor(x / 2.5) + Math.floor(z / 2.5)) % 2 === 0 ? 0.035 : -0.02);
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
    const geometry = new THREE.PlaneGeometry(t.maxX - t.minX + 40, t.maxZ - t.minZ + 40);
    geometry.rotateX(-Math.PI / 2);
    const material = buildWaterMaterial(t, level);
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
      // Zwei Baumarten: meist Tannen, dazwischen Laubbäume.
      const kit = treeGeometries();
      for (const kind of [0, 1]) {
        const list = trees.filter((s) => (hash2(Math.round(s.x * 10), Math.round(s.z * 10), 31) < 0.72 ? 0 : 1) === kind);
        if (list.length === 0) continue;
        const shape = kind === 0 ? kit.pine : kit.round;
        const trunks = new THREE.InstancedMesh(shape.trunk, kit.trunkMaterial, list.length);
        const crowns = new THREE.InstancedMesh(shape.crown, kit.crownMaterial, list.length);
        list.forEach((s, i) => {
          quat.setFromAxisAngle(up, s.rot);
          matrix.compose(new THREE.Vector3(s.x, s.y - 0.15, s.z), quat, new THREE.Vector3(s.scale, s.scale, s.scale));
          trunks.setMatrixAt(i, matrix);
          crowns.setMatrixAt(i, matrix);
          const hue = kind === 0 ? 0.36 + hash2(i, 2, 5) * 0.06 : 0.25 + hash2(i, 2, 5) * 0.07;
          crowns.setColorAt(i, color.setHSL(hue, 0.55, 0.28 + hash2(i, 9, 1) * 0.1));
        });
        trunks.castShadow = crowns.castShadow = true;
        trunks.userData.shared = crowns.userData.shared = true;
        group.add(trunks, crowns);
      }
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

  update(dt: number): void {
    this.time += dt;
    windUniforms.uTime.value = this.time;
    for (let i = 0; i < this.checkpointMarkers.length; i++) {
      const m = this.checkpointMarkers[i];
      m.group.position.y = m.baseY + Math.sin(this.time * 2 + i) * 0.25;
      m.group.rotation.y = this.time * 1.5;
    }
    // Fahne flattert leicht
    this.flag.rotation.y = Math.sin(this.time * 0.8) * 0.15;
  }

  dispose(): void {
    disposeObject(this.root);
  }
}
