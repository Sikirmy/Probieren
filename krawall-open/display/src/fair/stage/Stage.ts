// Bühne von Wobble Fair: Zeichner, Licht, Himmel, Modelle und Kacheln. Alle Minispiele benutzen dieselben
// Oberflächen und dasselbe Licht – daher kommt der einheitliche Stil.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { Effects, lens } from './Effects';
import { Post } from './Post';
import { BRUSH, NOISE, brush, clock } from './surface';

export interface Tile {
  cam: THREE.PerspectiveCamera;
  /** Wem gehört die Kachel? (Name und Rahmenfarbe) */
  id?: string;
  /** Mittelpunkt des Schattens; ohne Angabe gilt der gemeinsame Schatten. */
  shadowAt?: THREE.Vector3;
  /** Direkt vor bzw. nach dem Zeichnen dieser Kachel (eigene Figur ausblenden, Waffe in die Hand). */
  before?: () => void;
  after?: () => void;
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
    if (BRUSH[name]) brush(m, BRUSH[name]);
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
  /** 0 = wolkenlos (oder drinnen) */
  clouds: number;
}

const DAY: SkyMood = { top: '#2f9fd6', mid: '#93dcec', low: '#ffe9c4', sun: '#ffe2b4', sunPower: 3.9, sunFrom: [9, 15, 10], ground: '#d99a6a', fog: ['#d9ecdf', 45, 170], clouds: 1 };

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly fx: Effects;
  /** Namensschilder nach Spieler; in der eigenen Kachel bleiben sie weg. */
  readonly tags = new Map<string, THREE.Object3D>();
  private readonly sun = new THREE.DirectionalLight('#ffe6bd', 3.1);
  private readonly hemi = new THREE.HemisphereLight('#bfe9ff', '#d99a6a', 0.95);
  private readonly sky: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  readonly post: Post;
  private env: THREE.Texture | null = null;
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
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    const r = this.renderer;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.NeutralToneMapping;
    r.toneMappingExposure = 1.02;
    r.info.autoReset = false;
    this.ratio = Math.min(devicePixelRatio, 1.5);
    this.post = new Post(r);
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
        uniforms: { top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, low: { value: new THREE.Color() }, sonne: { value: new THREE.Color() }, von: { value: new THREE.Vector3(0, 1, 0) }, zeit: clock, wolken: { value: 1 } },
        vertexShader: 'varying vec3 r;void main(){r=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: `uniform vec3 top,mid,low,sonne,von;uniform float zeit,wolken;varying vec3 r;${NOISE}
          float fbm(vec3 p){return noise3(p)*.55+noise3(p*2.1+3.)*.28+noise3(p*4.3+7.)*.17;}
          void main(){vec3 d=normalize(r);float h=d.y;vec3 c=mix(low,mid,smoothstep(-.32,.08,h));c=mix(c,top,smoothstep(.03,.62,h));
          float s=max(0.,dot(d,normalize(von)));c+=sonne*(pow(s,6.)*.16+pow(s,60.)*.35+smoothstep(.9985,.9992,s)*3.);
          if(h>.015&&wolken>0.){vec2 q=d.xz/(h+.16);vec3 p=vec3(q*1.15+zeit*.006,zeit*.004);float n=fbm(p);float dicht=smoothstep(.52,.6,n);
          float innen=smoothstep(.52,.8,fbm(p+vec3(von.xz*.05,0.)));vec3 w=mix(vec3(1.05,1.02,.97),vec3(.72,.82,.93),innen*.75);
          c=mix(c,w,dicht*smoothstep(.015,.16,h)*.93*wolken);}
          gl_FragColor=vec4(c,1.);\n#include <colorspace_fragment>\n}`,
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
    this.post.resize();
    this.post.lite = this.ratio < 0.8;
  }

  /** Licht und Himmel eines Spiels. */
  mood(m: Partial<SkyMood> = {}): void {
    const q = { ...DAY, ...m };
    this.sky.material.uniforms.top.value.set(q.top);
    this.sky.material.uniforms.mid.value.set(q.mid);
    this.sky.material.uniforms.low.value.set(q.low);
    this.sky.material.uniforms.sonne.value.set(q.sun);
    this.sky.material.uniforms.von.value.set(...q.sunFrom).normalize();
    this.sky.material.uniforms.wolken.value = q.clouds;
    this.sun.color.set(q.sun);
    this.sun.intensity = q.sunPower;
    this.offset.set(...q.sunFrom).setLength(34);
    this.hemi.groundColor.set(q.ground);
    this.scene.fog = new THREE.Fog(q.fog[0], q.fog[1], q.fog[2]);
    // Der Himmel selbst beleuchtet die Welt: oben kühl, unten in der Farbe des Bodens.
    const dome = new THREE.Scene();
    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(10, 24, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, uniforms: { a: { value: new THREE.Color(q.top) }, b: { value: new THREE.Color(q.low) }, c: { value: new THREE.Color(q.ground) }, von: { value: new THREE.Vector3(...q.sunFrom).normalize() } },
        vertexShader: 'varying vec3 r;void main(){r=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: 'uniform vec3 a,b,c,von;varying vec3 r;void main(){vec3 d=normalize(r);vec3 k=d.y>0.?mix(b,a,smoothstep(0.,.7,d.y))*1.25:mix(b,c,smoothstep(0.,-.35,d.y))*.7;k+=vec3(1.,.85,.6)*pow(max(0.,dot(d,von)),40.)*6.;gl_FragColor=vec4(k,1.);}',
      }),
    );
    dome.add(ball);
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.env?.dispose();
    this.env = pm.fromScene(dome, 0.03).texture;
    pm.dispose();
    ball.geometry.dispose();
    ball.material.dispose();
    this.scene.environment = this.env;
    this.scene.environmentIntensity = 0.62;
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
  /** Sieht nichts und zeichnet darum nur den Schatten. */
  private readonly blind = new THREE.PerspectiveCamera(1, 1, 900, 901);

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
    clock.value = time;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const rects = tileRects(tiles.length, W, H);
    lens.unit = Math.tan((tiles[0].cam.fov * Math.PI) / 360) / 0.42;
    const target = this.post.begin();
    target.scissorTest = false;
    r.setRenderTarget(target);
    r.setClearColor('#fff0d2');
    r.clear();
    const k = target.width / W;
    // Blendet eine Kachel etwas aus, kommt der gemeinsame Schatten vorab dran – mit allen Figuren.
    const early = tiles.some((t) => t.before) && !tiles[0].shadowAt;
    if (early) {
      target.viewport.set(0, 0, 1, 1);
      r.shadowMap.autoUpdate = true;
      r.render(this.scene, this.blind);
    }
    tiles.forEach((t, i) => {
      const q = rects[i];
      target.viewport.set(q.x * k, (H - q.y - q.h) * k, q.w * k, q.h * k);
      target.scissor.copy(target.viewport);
      target.scissorTest = tiles.length > 1;
      r.setRenderTarget(target);
      t.cam.aspect = q.w / q.h;
      t.cam.updateProjectionMatrix();
      const w = this.shake * this.shake * 0.22;
      this.nudge.set(Math.sin(time * 61) * w, Math.sin(time * 73 + 1) * w, 0);
      t.cam.position.add(this.nudge);
      this.sky.position.copy(t.cam.position);
      // Gemeinsame Welt: Der Schatten wird pro Bild nur einmal gerechnet.
      r.shadowMap.autoUpdate = (i === 0 && !early) || t.shadowAt !== undefined;
      if (t.shadowAt) this.aim(t.shadowAt);
      // Das eigene Namensschild würde nur die Sicht verdecken.
      const own = t.id ? this.tags.get(t.id) : undefined;
      if (own) own.visible = false;
      t.before?.();
      r.render(this.scene, t.cam);
      t.after?.();
      if (own) own.visible = true;
      t.cam.position.sub(this.nudge);
    });
    r.shadowMap.autoUpdate = true;
    this.post.end(tiles.map((t, i) => ({ rect: rects[i], cam: t.cam })), W, H);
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
