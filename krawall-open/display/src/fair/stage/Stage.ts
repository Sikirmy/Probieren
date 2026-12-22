// Bühne von Wobble Fair: Zeichner, Licht, Himmel, Modelle und Kacheln. Alle Minispiele benutzen dieselben
// Oberflächen und dasselbe Licht – daher kommt der einheitliche Stil.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { Effects, lens } from './Effects';

export interface Tile {
  cam: THREE.PerspectiveCamera;
  /** Wem gehört die Kachel? (Name und Rahmenfarbe) */
  id?: string;
  /** Mittelpunkt des Schattens; ohne Angabe gilt der gemeinsame Schatten. */
  shadowAt?: THREE.Vector3;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Breite der Fuge zwischen den Kacheln (px). */
const GAP = 8;

/** Bis zu vier Kacheln: 1 = ganz, 2 = nebeneinander, 3 und 4 = zwei mal zwei. */
export function tileRects(n: number, w: number, h: number): Rect[] {
  if (n <= 1) return [{ x: 0, y: 0, w, h }];
  const a = (w - GAP) / 2;
  // Hochkant (Tablet): zwei Kacheln übereinander.
  if (n === 2) return w >= h ? [{ x: 0, y: 0, w: a, h }, { x: a + GAP, y: 0, w: a, h }] : [{ x: 0, y: 0, w, h: (h - GAP) / 2 }, { x: 0, y: (h + GAP) / 2, w, h: (h - GAP) / 2 }];
  const b = (h - GAP) / 2;
  return [0, 1, 2, 3].slice(0, Math.max(n, 3)).map((i) => ({ x: (i % 2) * (a + GAP), y: i < 2 ? 0 : b + GAP, w: a, h: b }));
}

/** Oberflächen: [Rauheit, Stoffschimmer]. Alles matt, nur Augen und Metall glänzen. */
const FINISH: Record<string, [number, number]> = {
  spieler: [0.86, 0.35], stoff: [0.88, 0.35], haut: [0.58, 0], haar: [0.62, 0.25], auge: [0.08, 0], laub: [0.9, 0], bemalt: [0.82, 0], metall: [0.34, 0], licht: [0.5, 0],
};
const pool = new Map<string, THREE.MeshStandardMaterial>();

/** Geteiltes Material einer Oberfläche, bei "spieler" in der Farbe des Spielers. */
export function finish(name: string, color?: string): THREE.MeshStandardMaterial {
  const key = `${name}${color ?? ''}`;
  let m = pool.get(key);
  if (!m) {
    const [rough, sheen] = FINISH[name] ?? FINISH.bemalt;
    const base = { name, vertexColors: true, roughness: rough, metalness: name === 'metall' ? 0.55 : 0 };
    m = sheen > 0 ? new THREE.MeshPhysicalMaterial({ ...base, sheen, sheenRoughness: 0.6, sheenColor: '#ffe2c8' }) : new THREE.MeshStandardMaterial(base);
    if (color) m.color.set(color);
    if (name === 'licht') {
      m.emissive.set('#ffb648');
      m.emissiveIntensity = 0.75;
    }
    pool.set(key, m);
  }
  return m;
}

export function paint(obj: THREE.Object3D, color?: string): void {
  obj.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.finish ??= (mesh.material as THREE.Material).name;
    mesh.material = finish(mesh.userData.finish, mesh.userData.finish === 'spieler' ? (color ?? '#e5402f') : undefined);
  });
}

/** Zeigt nur das Symbol des Spielers. */
export function onlySymbol(obj: THREE.Object3D, symbol: string): void {
  obj.traverse((o) => {
    if (o.name.startsWith('symbol_')) o.visible = o.name.startsWith(`symbol_${symbol}`);
  });
}

export interface Spot {
  x: number;
  y?: number;
  z: number;
  r?: number;
  s?: number;
  /** Höhe getrennt strecken. */
  sy?: number;
}

export interface SkyMood {
  top: string;
  mid: string;
  low: string;
  sun: string;
  sunPower: number;
  sunFrom: [number, number, number];
  ground: string;
  fog: [string, number, number];
}

const DAY: SkyMood = { top: '#54b3cc', mid: '#a8e0de', low: '#ffe6b8', sun: '#ffe6bd', sunPower: 3.1, sunFrom: [9, 15, 10], ground: '#d99a6a', fog: ['#f9e2bd', 40, 130] };

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly fx: Effects;
  /** Namensschilder nach Spieler; in der eigenen Kachel bleiben sie weg. */
  readonly tags = new Map<string, THREE.Object3D>();
  private readonly sun = new THREE.DirectionalLight('#ffe6bd', 3.1);
  private readonly hemi = new THREE.HemisphereLight('#bfe9ff', '#d99a6a', 1.35);
  private readonly sky: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private readonly models = new Map<string, GLTF>();
  private readonly loader = new GLTFLoader();
  private readonly waiting = new Map<string, Promise<GLTF>>();
  private readonly offset = new THREE.Vector3(9, 15, 10).multiplyScalar(1.6);
  private shake = 0;
  /** Bildpunkte pro CSS-Pixel; sinkt von selbst, wenn das Gerät nicht nachkommt. */
  private ratio = 1;
  private slow = 0;
  private calm = 0;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    const r = this.renderer;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.NeutralToneMapping;
    r.toneMappingExposure = 1.02;
    r.info.autoReset = false;
    this.ratio = Math.min(devicePixelRatio, 1.5);
    const pm = new THREE.PMREMGenerator(r);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();
    this.scene.environmentIntensity = 0.3;
    const s = this.sun;
    s.castShadow = true;
    s.shadow.mapSize.set(2048, 2048);
    s.shadow.bias = -0.0004;
    s.shadow.normalBias = 0.03;
    s.shadow.radius = 4;
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(300, 32, 24),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false,
        uniforms: { top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, low: { value: new THREE.Color() } },
        vertexShader: 'varying float h;void main(){h=normalize(position).y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: 'uniform vec3 top,mid,low;varying float h;void main(){vec3 c=mix(low,mid,smoothstep(-.32,.06,h));c=mix(c,top,smoothstep(.02,.6,h));gl_FragColor=vec4(c,1.);\n#include <colorspace_fragment>\n}',
      }),
    );
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.fx = new Effects();
    this.scene.add(s, s.target, this.hemi, this.sky, this.fx.group);
    this.mood();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize(): void {
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
  }

  /** Licht und Himmel eines Spiels. */
  mood(m: Partial<SkyMood> = {}): void {
    const q = { ...DAY, ...m };
    this.sky.material.uniforms.top.value.set(q.top);
    this.sky.material.uniforms.mid.value.set(q.mid);
    this.sky.material.uniforms.low.value.set(q.low);
    this.sun.color.set(q.sun);
    this.sun.intensity = q.sunPower;
    this.offset.set(...q.sunFrom).setLength(34);
    this.hemi.groundColor.set(q.ground);
    this.scene.fog = new THREE.Fog(q.fog[0], q.fog[1], q.fog[2]);
  }

  /** Bereich, in dem es Schatten gibt. Je kleiner, desto schärfer. */
  shadowArea(size: number, at = new THREE.Vector3()): void {
    const c = this.sun.shadow.camera;
    Object.assign(c, { left: -size, right: size, top: size, bottom: -size, near: 1, far: 34 + size * 2.5 });
    c.updateProjectionMatrix();
    this.aim(at);
  }

  private aim(at: THREE.Vector3): void {
    this.sun.target.position.copy(at);
    this.sun.position.copy(at).add(this.offset);
    this.sun.target.updateMatrixWorld();
    this.sun.updateMatrixWorld();
  }

  // ── Modelle ──

  load(name: string): Promise<GLTF> {
    let p = this.waiting.get(name);
    if (!p) {
      p = this.loader.loadAsync(`/models/${name}.glb`).then((g) => {
        this.models.set(name, g);
        return g;
      });
      // Nach einem Fehler (Netz kurz weg) darf es der nächste Aufruf noch einmal versuchen.
      p.catch(() => this.waiting.delete(name));
      this.waiting.set(name, p);
    }
    return p;
  }

  model(name: string): GLTF {
    return this.models.get(name)!;
  }

  private node(name: string, far = false): THREE.Object3D {
    if (far) return this.models.get('fern')!.scene.getObjectByName(name)!;
    for (const file of ['requisiten', 'szene']) {
      const node = this.models.get(file)?.scene.getObjectByName(name);
      if (node) return node;
    }
    throw new Error(`Modell fehlt: ${name}`);
  }

  /** Ein einzelnes Requisit, frei bewegbar. */
  prop(name: string, color?: string): THREE.Group {
    const g = new THREE.Group();
    g.add(this.node(name).clone());
    paint(g, color);
    return g;
  }

  /** Viele gleiche Requisiten in einem Rutsch (schnell zu zeichnen, aber unbeweglich). */
  many(name: string, spots: Spot[], color?: string, far = false): THREE.Group {
    const g = new THREE.Group();
    if (spots.length === 0) return g;
    const src = this.node(name, far);
    src.updateMatrix();
    const inner = new THREE.Matrix4();
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    src.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const surface = (mesh.userData.finish as string) ?? (mesh.material as THREE.Material).name;
      inner.copy(src.matrix);
      if (mesh !== src) {
        mesh.updateMatrix();
        inner.multiply(mesh.matrix);
      }
      const inst = new THREE.InstancedMesh(mesh.geometry, finish(surface, surface === 'spieler' ? (color ?? '#e5402f') : undefined), spots.length);
      spots.forEach((p, i) => {
        const s = p.s ?? 1;
        m.compose(new THREE.Vector3(p.x, p.y ?? 0, p.z), q.setFromAxisAngle(up, p.r ?? 0), new THREE.Vector3(s, p.sy ?? s, s)).multiply(inner);
        inst.setMatrixAt(i, m);
      });
      inst.castShadow = inst.receiveShadow = true;
      g.add(inst);
    });
    return g;
  }

  // ── Zeichnen ──

  /** Kamera kurz wackeln lassen (0..1). */
  rumble(v: number): void {
    this.shake = Math.min(1, Math.max(this.shake, v));
  }

  private readonly nudge = new THREE.Vector3();

  /** Wie many(), aber in der Ferne nur grob und ganz hinten gar nicht. */
  forest(name: string, spots: Spot[], near = 42, end = 230): THREE.LOD {
    const lod = new THREE.LOD();
    if (spots.length === 0) return lod;
    for (const s of spots) lod.position.add(new THREE.Vector3(s.x, s.y ?? 0, s.z));
    lod.position.divideScalar(spots.length);
    [this.many(name, spots), this.many(name, spots, undefined, true), new THREE.Group()].forEach((g, i) => {
      g.position.copy(lod.position).negate();
      lod.addLevel(g, [0, near, end][i]);
    });
    lod.children[1].children.forEach((c) => (c.castShadow = false));
    return lod;
  }

  render(tiles: Tile[], dt: number, time: number): void {
    const r = this.renderer;
    this.adapt(dt);
    this.shake = Math.max(0, this.shake - dt * 2.2);
    r.info.reset();
    const W = window.innerWidth;
    const H = window.innerHeight;
    const rects = tileRects(tiles.length, W, H);
    lens.unit = Math.tan((tiles[0].cam.fov * Math.PI) / 360) / 0.42;
    if (tiles.length > 1) {
      r.setScissorTest(false);
      r.setClearColor('#fff0d2');
      r.clear();
    }
    r.setScissorTest(tiles.length > 1);
    tiles.forEach((t, i) => {
      const q = rects[i];
      r.setViewport(q.x, H - q.y - q.h, q.w, q.h);
      r.setScissor(q.x, H - q.y - q.h, q.w, q.h);
      t.cam.aspect = q.w / q.h;
      t.cam.updateProjectionMatrix();
      const k = this.shake * this.shake * 0.22;
      this.nudge.set(Math.sin(time * 61) * k, Math.sin(time * 73 + 1) * k, 0);
      t.cam.position.add(this.nudge);
      this.sky.position.copy(t.cam.position);
      // Gemeinsame Welt: Der Schatten wird pro Bild nur einmal gerechnet.
      r.shadowMap.autoUpdate = i === 0 || t.shadowAt !== undefined;
      if (t.shadowAt) this.aim(t.shadowAt);
      // Das eigene Namensschild würde nur die Sicht verdecken.
      const own = t.id && tiles.length > 1 ? this.tags.get(t.id) : undefined;
      if (own) own.visible = false;
      r.render(this.scene, t.cam);
      if (own) own.visible = true;
      t.cam.position.sub(this.nudge);
    });
    r.shadowMap.autoUpdate = true;
  }

  /** Ruckelt es länger, wird das Bild etwas gröber gezeichnet; läuft es rund, wieder feiner. */
  private adapt(dt: number): void {
    if (document.hidden || dt <= 0) return;
    this.slow = dt > 1 / 42 ? this.slow + dt : Math.max(0, this.slow - dt * 2);
    this.calm = dt < 1 / 55 ? this.calm + dt : 0;
    const max = Math.min(devicePixelRatio, 1.5);
    if (this.slow > 1.5 && this.ratio > 0.6) this.ratio = Math.max(0.6, this.ratio * 0.85);
    else if (this.calm > 20 && this.ratio < max) this.ratio = Math.min(max, this.ratio * 1.1);
    else return;
    this.slow = this.calm = 0;
    this.resize();
  }

  /** Alles, was nur zu einem Spiel gehörte, wieder freigeben. Geteilte Modelle bleiben. */
  remove(group: THREE.Object3D): void {
    this.scene.remove(group);
    group.traverse((o) => {
      const mesh = o as THREE.InstancedMesh;
      if (mesh.isInstancedMesh) mesh.dispose();
      if (o.userData.own) {
        mesh.geometry?.dispose();
        const mat = mesh.material as THREE.Material | undefined;
        if (mat && ![...pool.values()].includes(mat as THREE.MeshStandardMaterial)) mat.dispose();
      }
    });
    this.fx.clear();
  }
}
