// Die Insel für Karacho-Karts: Gelände, Strasse, Meer, Viadukt, Kristallstollen, Dorf und alles am Wegesrand.
// Nichts davon rührt das Spiel an – es steht nur da und sieht gut aus.

import * as THREE from 'three';
import { mulberry32 } from '@krawall/shared';
import { EDGE, LAP, PLACES, ROAD, START, TRACK, inPlace, onTrack, trackAt } from '../games/track';
import { bake, box, house, painted, tint } from './build';
import { bunting, crowd, placeTribune, tribune } from './crowd';
import { flowers, grass, water } from './nature';
import type { Blade } from './nature';
import { finish } from './Stage';
import type { Spot, Stage } from './Stage';
import { NOISE, clock } from './surface';

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const wave = (x: number, z: number) => Math.sin(x * 0.07 + 1.3) * Math.cos(z * 0.055) + 0.5 * Math.sin(x * 0.13 - z * 0.11) + 0.25 * Math.cos(x * 0.29 + z * 0.23);
const RIVER = (z: number) => 44 + 4 * Math.sin(z * 0.07);

/** Nächster Streckenpunkt: Abstand, Querlage und Weg. */
export function near(x: number, z: number): { dist: number; d: number; s: number; y: number } {
  let best = 1e9;
  let at = 0;
  for (let i = 0; i < TRACK.length; i++) {
    const p = TRACK[i];
    const q = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (q < best) [best, at] = [q, i];
  }
  const p = TRACK[at];
  const d = -(x - p.x) * Math.cos(p.a) + (z - p.z) * Math.sin(p.a);
  const bank = Math.max(-0.13, Math.min(0.13, p.k * 3.2));
  return { dist: Math.sqrt(best), d, s: at * 2, y: p.y - Math.max(-EDGE, Math.min(EDGE, d)) * bank };
}

/** Höhe des Geländes. */
export function terrain(x: number, z: number): number {
  const n = near(x, z);
  let w = 0;
  let sum = 0;
  for (let i = 0; i < TRACK.length; i += 3) {
    const p = TRACK[i];
    const k = 1 / ((p.x - x) ** 2 + (p.z - z) ** 2 + 60) ** 1.5;
    w += k;
    sum += k * p.y;
  }
  const wild = sum / w - 0.3 + (wave(x, z) + 0.6) * 2.6 * smooth(12, 28, n.dist);
  const land = wild + (-5 - wild) * smooth(30, 50, n.dist + wave(z, x) * 5);
  const wide = inPlace('dorf', n.s, 14) ? 11 : 0;
  let h = n.y - 0.4 + (land - n.y + 0.4) * smooth(EDGE + 1.5 + wide, EDGE + 11 + wide, n.dist);
  const bed = (1 - smooth(10, 24, Math.abs(x - RIVER(z)))) * smooth(16, 3, z);
  h += (-3 - h) * bed;
  return h;
}

/** Gemalte Wiese: gemeinsame Farbe für Gelände und Strassenrand. */
const MEADOW = `
vec3 wiese(vec3 p){
  float g=noise3(vec3(p.x*.045,1.,p.z*.045)),f=noise3(vec3(p.x*.22,3.,p.z*.22)),e=noise3(p*vec3(1.7,1.,1.7));
  vec3 c=mix(vec3(.13,.32,.055),vec3(.36,.53,.075),smoothstep(.25,.75,g*.65+f*.35));
  c=mix(c,vec3(.62,.64,.16),smoothstep(.62,.8,f)*.35);
  return c*(.86+.28*e);
}`;

export function worldMat(body: string, key: string, rough = 0.92): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: rough });
  m.onBeforeCompile = (s) => {
    s.uniforms.zeit = clock;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW,vN; varying vec3 vBahn; attribute vec3 bahn;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*vec4(position,1.)).xyz; vN=normalize(mat3(modelMatrix)*normal); vBahn=bahn;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vW,vN; varying vec3 vBahn; uniform float zeit;${NOISE}${MEADOW}`).replace('#include <color_fragment>', body);
  };
  m.customProgramCacheKey = () => key;
  return m;
}

const landMat = () => worldMat(`
  vec3 gn=normalize(vN);
  float rau=noise3(vW*vec3(.5,1.6,.5));
  vec3 fels=mix(vec3(.30,.19,.13),vec3(.56,.40,.27),rau)*(.8+.4*noise3(vec3(vW.x*.2,vW.y*2.6,vW.z*.2)));
  vec3 sand=mix(vec3(.80,.62,.36),vec3(.93,.78,.52),noise3(vW*1.3));
  diffuseColor.rgb=mix(fels,wiese(vW),smoothstep(.62,.8,gn.y+(rau-.5)*.18));
  diffuseColor.rgb=mix(sand,diffuseColor.rgb,smoothstep(.7,1.7,vW.y+(rau-.5)*.9));
  diffuseColor.rgb*=mix(.62,1.,smoothstep(-.1,.45,vW.y));
  float saum=.12+.13*sin(zeit*.9+noise3(vW*.25)*9.);
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.),smoothstep(.2,.02,abs(vW.y-saum))*.85);`, 'land');

const roadMat = () => worldMat(`
  float d=vBahn.x,s=vBahn.y,ort=vBahn.z,ad=abs(d);
  float korn=noise3(vec3(vW.x*9.,1.,vW.z*9.)),fleck=noise3(vec3(d*.5,2.,s*.12));
  // Asphalt mit Reifenspuren
  vec3 c=mix(vec3(.205,.195,.225),vec3(.29,.27,.30),fleck)*(.86+.28*korn);
  float spur=smoothstep(.35,.0,abs(ad-1.5-1.2*(noise3(vec3(s*.03,5.,1.))-.5)))*smoothstep(.45,.7,noise3(vec3(s*.045,d>0.?9.:2.,3.)));
  c*=1.-spur*.32;
  float aa=fwidth(d)*1.2+.01;
  vec3 weiss=vec3(.9,.86,.76)*(.82+.3*korn);
  c=mix(c,weiss,(1.-smoothstep(.09,.09+aa,abs(ad-${(ROAD - 0.45).toFixed(2)})))*.92);
  c=mix(c,weiss,(1.-smoothstep(.11,.11+aa,ad))*step(fract(s/7.),.5)*.9);
  if(ort>.5&&ort<1.5){ // Kopfsteinpflaster im Dorf
    vec2 q=vec2(d*1.35,s*1.35); q.x+=step(.5,fract(q.y*.5))*.5; vec2 f=fract(q)-.5; vec2 id=floor(q);
    float stein=smoothstep(.5,.36,max(abs(f.x),abs(f.y))+.09*dot(f,f));
    vec3 st=mix(vec3(.46,.33,.26),vec3(.70,.55,.42),hash3(vec3(id,1.)));
    c=mix(vec3(.25,.18,.15),st*(.85+.25*korn),stein);
    c=mix(c,vec3(.86,.78,.64),(1.-smoothstep(.13,.13+aa,abs(ad-${(ROAD - 0.45).toFixed(2)})))*.6);
  } else if(ort>1.5&&ort<2.5){ // Bohlen auf dem Viadukt
    float b=s/.85; float naht=smoothstep(.0,.06,fract(b))*smoothstep(1.,.94,fract(b));
    vec3 h=mix(vec3(.40,.21,.10),vec3(.62,.37,.19),hash3(vec3(floor(b),floor(d/2.7+hash3(vec3(floor(b),1.,1.))),4.)));
    c=h*(.8+.4*noise3(vec3(d*.9,floor(b)*3.,s*9.)))*mix(.35,1.,naht);
    c=mix(c,vec3(.92,.86,.74),(1.-smoothstep(.12,.12+aa,abs(ad-${(ROAD - 0.45).toFixed(2)})))*.75);
  }
  float rand=smoothstep(${ROAD.toFixed(2)}-aa,${ROAD.toFixed(2)}+aa,ad);
  vec3 stein2=mix(vec3(.80,.075,.045),vec3(.93,.87,.76),step(.5,fract(s/3.4)))*(.88+.2*korn);
  vec3 aussen=wiese(vW);
  if(ort>.5&&ort<1.5) aussen=mix(vec3(.60,.46,.35),vec3(.74,.60,.46),korn)*(.8+.2*step(.08,fract(d*.9))*step(.08,fract(s*.9)));
  else if(ort>1.5&&ort<2.5) aussen=c;
  else if(ort>2.5) aussen=mix(vec3(.20,.13,.17),vec3(.33,.22,.25),korn);
  aussen*=mix(.62,1.,smoothstep(0.,.55,ad-${(ROAD + 0.62).toFixed(2)}));
  c=mix(c,mix(stein2,aussen,smoothstep(-aa,aa,ad-${(ROAD + 0.62).toFixed(2)})),rand);
  // Schachbrett am Start
  float z=s-${START.toFixed(1)}; if(abs(z)<1.2&&ad<${ROAD.toFixed(2)}) c=mix(vec3(.05,.04,.06),vec3(.93),mod(floor(z/.6)+floor(d/.6),2.));
  diffuseColor.rgb=c;`, 'strasse', 0.8);

const place = (s: number) => (inPlace('dorf', s) ? 1 : inPlace('bruecke', s) ? 2 : inPlace('tunnel', s) ? 3 : 0);

function strip(cols: [number, number][], from: number, to: number, lift: (s: number, d: number) => number, step = 2): THREE.BufferGeometry {
  const pos: number[] = [];
  const bahn: number[] = [];
  const idx: number[] = [];
  const n = Math.round((to - from) / step);
  for (let i = 0; i <= n; i++) {
    const s = from + i * step;
    cols.forEach(([d, y], j) => {
      const p = onTrack(s, d);
      pos.push(p.x, p.y + y + lift(s, d), p.z);
      bahn.push(d, s, place(s));
      if (i > 0 && j > 0) {
        const a = i * cols.length + j;
        const b = a - cols.length;
        idx.push(b - 1, a, a - 1, b - 1, b, a);
      }
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('bahn', new THREE.Float32BufferAttribute(bahn, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const own = <T extends THREE.Object3D>(o: T): T => {
  o.userData.own = true;
  return o;
};

export class Island {
  readonly group = new THREE.Group();
  private readonly turning: { o: THREE.Object3D; axis: 'x' | 'z'; v: number }[] = [];
  private readonly floating: { o: THREE.Object3D; y: number; f: number; r: number }[] = [];

  constructor(private readonly stage: Stage, private readonly detail = 48) {
    this.land();
    this.road();
    this.viaduct();
    this.tunnel();
    this.barriers();
    this.village();
    this.start();
    this.landmarks();
    this.plants();
  }

  update(time: number, dt: number): void {
    for (const t of this.turning) t.o.rotation[t.axis] += t.v * dt;
    for (const f of this.floating) {
      f.o.position.y = f.y + Math.sin(time * 0.5 + f.f) * f.r;
      f.o.rotation.z = Math.sin(time * 0.7 + f.f) * 0.04;
    }
  }

  private at(s: number, d: number, r = 0, size = 1, sink = 0): Spot {
    const p = onTrack(s, d);
    return { x: p.x, y: Math.abs(d) > EDGE + 1.5 ? terrain(p.x, p.z) - sink : p.y, z: p.z, r: p.a + r, s: size };
  }

  private put(o: THREE.Object3D, s: Spot, into: THREE.Object3D = this.group): void {
    o.position.set(s.x, s.y ?? 0, s.z);
    o.rotation.y = s.r ?? 0;
    o.scale.multiplyScalar(s.s ?? 1);
    into.add(o);
  }

  private land(): void {
    const [x0, x1, z0, z1, q] = [-142, 170, -156, 134, 2.6];
    const [nx, nz] = [Math.ceil((x1 - x0) / q), Math.ceil((z1 - z0) / q)];
    const pos: number[] = [];
    const idx: number[] = [];
    for (let j = 0; j <= nz; j++) {
      for (let i = 0; i <= nx; i++) {
        const [x, z] = [x0 + i * q, z0 + j * q];
        pos.push(x, terrain(x, z), z);
        if (i > 0 && j > 0) {
          const a = j * (nx + 1) + i;
          const b = a - nx - 1;
          // Flächen tief im Meer weglassen
          if (Math.max(pos[a * 3 + 1], pos[b * 3 + 1], pos[a * 3 - 2], pos[b * 3 - 2]) > -4.6) idx.push(b - 1, a - 1, a, b - 1, a, b);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('bahn', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = own(new THREE.Mesh(g, landMat()));
    m.receiveShadow = true;
    this.group.add(m);
    const sea = water(new THREE.PlaneGeometry(900, 900).rotateX(-Math.PI / 2), { scale: 0.3, deep: '#1579ad', light: '#46cbd3' });
    sea.position.set(10, 0, -10);
    this.group.add(sea);
  }

  private road(): void {
    const w = EDGE + 1.9;
    const cols: [number, number][] = [[-w - 1.2, -1.6], [-w, -0.12], [-EDGE, 0], [-ROAD - 0.64, 0], [-ROAD - 0.6, 0.09], [-ROAD, 0.05], [-ROAD + 0.02, 0], [-2.6, 0.02], [0, 0.03], [2.6, 0.02], [ROAD - 0.02, 0], [ROAD, 0.05], [ROAD + 0.6, 0.09], [ROAD + 0.64, 0], [EDGE, 0], [w, -0.12], [w + 1.2, -1.6]];
    const mat = roadMat();
    const n = 9;
    for (let i = 0; i < n; i++) {
      const m = own(new THREE.Mesh(strip(cols, Math.round((LAP / 2) * (i / n)) * 2, Math.round((LAP / 2) * ((i + 1) / n)) * 2, () => 0), mat));
      m.receiveShadow = true;
      this.group.add(m);
    }
  }

  private viaduct(): void {
    const g = new THREE.Group();
    const [a, b] = [PLACES.bruecke[0] * LAP - 2, PLACES.bruecke[1] * LAP + 2];
    const stone = ['#d9b48a', '#cfa67b', '#e2c199'];
    for (let s = a; s < b; s += 2) {
      const p = onTrack(s + 1, 0);
      for (const side of [-1, 1]) {
        const e = onTrack(s + 1, side * (EDGE + 0.9));
        const beam = box(0.8, 1.15, 2.12, stone[Math.floor(s / 2) % 3], e.x, e.y - 0.35, e.z);
        beam.rotation.y = p.a;
        const cap = box(1.0, 0.18, 2.14, '#fff0d2', e.x, e.y + 0.86, e.z);
        cap.rotation.y = p.a;
        const wall = box(0.55, 0.75, 2.12, stone[(Math.floor(s / 2) + 1) % 3], e.x, e.y + 0.48, e.z);
        wall.rotation.y = p.a;
        g.add(beam, cap, wall);
      }
      const deck = box((EDGE + 1) * 2, 0.7, 2.1, '#8a5a3c', p.x, p.y - 0.72, p.z);
      deck.rotation.y = p.a;
      g.add(deck);
    }
    const gapS = 13;
    for (let s = a + 3; s < b; s += gapS) {
      const p = onTrack(s, 0);
      const foot = -4;
      const h = p.y - 1 - foot;
      const pier = box((EDGE + 0.5) * 2, h, 2.4, '#c9a079', p.x, foot + h / 2, p.z);
      const base = box((EDGE + 1.1) * 2, 4.6, 3.6, '#b48a66', p.x, foot + 2.3, p.z);
      for (const o of [pier, base]) {
        o.rotation.y = p.a;
        g.add(o);
      }
      if (s + gapS < b) {
        const q = onTrack(s + gapS / 2, 0);
        for (const d of [-EDGE - 0.35, EDGE + 0.35]) {
          const e = onTrack(s + gapS / 2, d);
          const arc = painted(new THREE.TorusGeometry(5.05, 0.6, 6, 14, Math.PI).scale(1, 0.82, 1.6), '#e2c199');
          arc.position.set(e.x, q.y - 5.9, e.z);
          arc.rotation.y = q.a + Math.PI / 2;
          g.add(arc);
        }
      }
      // Laternen auf den Pfeilern
      for (const side of [-1, 1]) this.lamp(g, onTrack(s, side * (EDGE + 0.9)), 0.9);
    }
    this.group.add(bake(g));
  }

  private lamp(g: THREE.Object3D, p: { x: number; y: number; z: number }, up = 0, h = 2.6): void {
    const post = painted(new THREE.CylinderGeometry(0.07, 0.11, h, 8), '#3d3344');
    post.position.set(p.x, p.y + up + h / 2, p.z);
    const glow = painted(new THREE.SphereGeometry(0.26, 12, 9), '#ffd98a', { finish: 'licht', shadow: false });
    glow.position.set(p.x, p.y + up + h + 0.18, p.z);
    const hat = painted(new THREE.ConeGeometry(0.34, 0.24, 10), '#3d3344');
    hat.position.set(p.x, p.y + up + h + 0.48, p.z);
    g.add(post, glow, hat);
  }

  private tunnel(): void {
    const [a, b] = PLACES.tunnel.map((u) => Math.round((u * LAP) / 2) * 2);
    const n = 16;
    const R = EDGE + 1.2;
    const inner = [...Array(n + 1)].map((_, i): [number, number] => {
      const w = Math.PI * (1 - i / n);
      return [Math.cos(w) * R, Math.max(-0.5, Math.sin(w) ** 0.8 * 7.2 - 0.3)];
    });
    const outer = [...Array(n + 1)].map((_, i): [number, number] => {
      const w = Math.PI * (1 - i / n);
      return [Math.cos(w) * (R + 6.5), Math.sin(w) ** 0.9 * 11.5 - 3];
    });
    const bump = (s: number, d: number) => (wave(s * 1.7, d * 3) * 0.8 + wave(s * 4 + d, d * 5) * 0.35) * smooth(a - 2, a + 6, s) * smooth(b + 2, b - 6, s);
    // Aussen: ein Hügel mit Wiese und Fels
    const hill = own(new THREE.Mesh(strip(outer, a, b, bump), landMat()));
    hill.castShadow = hill.receiveShadow = true;
    this.group.add(hill);
    // Innen: dunkler Fels
    const cave = strip(inner, a, b, (s, d) => wave(s * 3, d * 4) * 0.28);
    cave.deleteAttribute('bahn');
    tint(cave, (x, y, z) => ['#4a3550', '#5d4260', '#3f2f4b', '#6b4b66'][Math.abs(Math.floor(noiseish(x, y, z) * 4)) % 4]);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
    const inside = own(new THREE.Mesh(cave, mat));
    // Der Berg hält die Sonne ab.
    inside.castShadow = true;
    mat.shadowSide = THREE.DoubleSide;
    this.group.add(inside);
    // Portale
    const g = new THREE.Group();
    for (const [s, dir] of [[a, -1], [b, 1]] as const) {
      const pos: number[] = [];
      const idx: number[] = [];
      inner.forEach(([d, y], i) => {
        for (const [q, h] of [[d, y], outer[i]]) {
          const p = onTrack(s, q);
          const c = trackAt(s);
          pos.push(p.x + (c.x - c.x), p.y + h, p.z);
        }
        if (i > 0) idx.push(i * 2 - 2, i * 2 - 1, i * 2 + 1, i * 2 - 2, i * 2 + 1, i * 2);
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('bahn', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const face = landMat();
      face.side = THREE.DoubleSide;
      const m = own(new THREE.Mesh(geo, face));
      m.receiveShadow = true;
      this.group.add(m);
      // Bogen aus Quadern, Holzschild und Laternen
      for (let i = 0; i <= n; i++) {
        const [d, y] = inner[i];
        const p = onTrack(s + dir * 0.4, d * 1.03);
        const c = trackAt(s);
        const stone = box(1.25, 1.5, 1.4, i % 2 ? '#e2c199' : '#cfa67b', p.x, p.y + y + 0.2, p.z);
        stone.rotation.set(0, c.a, -Math.PI * (1 - i / n) + Math.PI, 'YXZ');
        g.add(stone);
      }
      const c = onTrack(s + dir * 1.2, 0);
      const sign = box(5.6, 1.5, 0.3, '#8a5a3c', c.x, c.y + 8.1, c.z);
      sign.rotation.y = c.a;
      g.add(sign);
      for (let i = -2; i <= 2; i++) {
        const gem = painted(new THREE.OctahedronGeometry(0.42).scale(0.8, 1.3, 0.6), ['#66e0ff', '#ff8fd0', '#ffd35a', '#a58bff', '#7dffb0'][i + 2], { finish: 'licht', shadow: false });
        const e = onTrack(s + dir * 1.45, i * 1.02);
        gem.position.set(e.x, c.y + 8.1, e.z);
        g.add(gem);
      }
      for (const side of [-1, 1]) this.lamp(g, onTrack(s + dir * 2.4, side * (EDGE + 0.6)));
    }
    // Stützbalken und Kristalle
    for (let s = a + 5; s < b - 2; s += 7) {
      const c = trackAt(s);
      for (const side of [-1, 1]) {
        const p = onTrack(s, side * (EDGE + 0.55));
        const post = box(0.55, 5.4, 0.55, '#a8703f', p.x, p.y + 2.6, p.z);
        post.rotation.y = c.a;
        g.add(post);
      }
      const top = box(EDGE * 2 + 1.6, 0.6, 0.6, '#b97f4a', c.x, onTrack(s, 0).y + 5.5, c.z);
      top.rotation.y = c.a;
      g.add(top);
      const lantern = painted(new THREE.SphereGeometry(0.34, 12, 9), '#ffd98a', { finish: 'licht', shadow: false });
      lantern.position.set(c.x, onTrack(s, 0).y + 4.8, c.z);
      g.add(lantern);
    }
    this.group.add(bake(g));
    const colors = ['#4fd6ff', '#ff6fc4', '#8f7bff', '#5dffa8'];
    colors.forEach((color, k) => {
      const list: THREE.Matrix4[] = [];
      for (let s = a + 3 + k * 1.4; s < b - 2; s += 5.6) {
        for (const side of [-1, 1]) {
          for (let i = 0; i < 4; i++) {
            const p = onTrack(s + Math.sin(i * 5 + s) * 0.7, side * (EDGE + 0.35 + (i % 2) * 0.4));
            const h = 0.5 + ((i * 7 + k * 3 + Math.floor(s)) % 5) * 0.28;
            list.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y + h * 0.5, p.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.sin(i * 3 + s) * 0.45, i, side * 0.3)), new THREE.Vector3(0.3, h, 0.3)));
          }
        }
      }
      const inst = own(new THREE.InstancedMesh(new THREE.OctahedronGeometry(1), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.25, roughness: 0.2 }), list.length));
      list.forEach((m, i) => inst.setMatrixAt(i, m));
      inst.computeBoundingSphere();
      this.group.add(inst);
    });
    for (const u of [0.25, 0.75]) {
      const p = onTrack(a + (b - a) * u, 0);
      const l = new THREE.PointLight('#ffc27a', 95, 34, 1.7);
      l.position.set(p.x, p.y + 4.4, p.z);
      this.group.add(l);
    }
  }

  /** Reifenstapel und Richtungsschilder in den Kurven, sonst Holzzaun. */
  private barriers(): void {
    const tires: { m: THREE.Matrix4; red: boolean }[] = [];
    const posts: THREE.Matrix4[] = [];
    const rails: THREE.Matrix4[] = [];
    const signs = new THREE.Group();
    const up = new THREE.Vector3(0, 1, 0);
    const Q = new THREE.Quaternion();
    for (let s = 0; s < LAP; s += 2.4) {
      if (inPlace('bruecke', s, 3) || inPlace('tunnel', s, 2)) continue;
      const k = trackAt(s).k;
      for (const side of [-1, 1]) {
        const outside = Math.abs(k) > 0.022 && Math.sign(k) !== side;
        if (outside && !inPlace('dorf', s)) {
          for (let i = 0; i < 2; i++) {
            const p = onTrack(s + i * 1.2, side * (EDGE + 0.62));
            tires.push({ m: new THREE.Matrix4().makeTranslation(p.x, p.y + 0.42, p.z), red: Math.floor(tires.length / 2) % 2 === 0 });
          }
        } else {
          const [a, b] = [onTrack(s, side * (EDGE + 0.7)), onTrack(s + 2.4, side * (EDGE + 0.7))];
          posts.push(new THREE.Matrix4().compose(new THREE.Vector3(a.x, a.y + 0.4, a.z), Q.setFromAxisAngle(up, a.a), new THREE.Vector3(1, 1, 1)));
          for (const h of [0.42, 0.75]) {
            const va = new THREE.Vector3(a.x, a.y + h, a.z);
            const vb = new THREE.Vector3(b.x, b.y + h, b.z);
            const len = va.distanceTo(vb);
            const m = new THREE.Matrix4().lookAt(vb, va, up);
            m.setPosition(va.lerp(vb, 0.5)).scale(new THREE.Vector3(1, 1, len));
            rails.push(m);
          }
        }
      }
    }
    for (let s = 6; s < LAP; s += 11) {
      const k = trackAt(s).k;
      if (Math.abs(k) < 0.024 || inPlace('dorf', s) || inPlace('tunnel', s, 6) || inPlace('bruecke', s, 4)) continue;
      const side = -Math.sign(k);
      const p = onTrack(s, side * (EDGE + 1.7));
      const one = new THREE.Group();
      one.add(box(2.6, 1.15, 0.14, '#e5402f', 0, 1.75, 0), box(2.8, 0.1, 0.18, '#fff0d2', 0, 2.36, 0), box(2.8, 0.1, 0.18, '#fff0d2', 0, 1.15, 0), box(0.14, 1.9, 0.14, '#7a4a33', -0.95, 0.8, 0.05), box(0.14, 1.9, 0.14, '#7a4a33', 0.95, 0.8, 0.05));
      for (let i = -1; i <= 1; i++) {
        for (const v of [-1, 1]) {
          const arrow = box(0.6, 0.17, 0.05, '#fffaf0', i * 0.78, 1.75 + v * 0.18, -0.09);
          arrow.rotation.z = -v * side * 0.75;
          one.add(arrow);
        }
      }
      one.position.set(p.x, p.y, p.z);
      // Schaut den Fahrern entgegen, leicht zur Bahn gedreht
      one.rotation.y = p.a - side * 0.55;
      signs.add(one);
    }
    this.group.add(bake(signs));
    const tire = new THREE.CylinderGeometry(0.6, 0.6, 0.28, 10);
    const parts = [-1, 0, 1].map((i) => tire.clone().translate(0, i * 0.3, 0));
    const colors = [['#33232e', 0], ['#e5402f', 1], ['#fff0d2', 1]] as const;
    for (const red of [true, false]) {
      const list = tires.filter((t) => t.red === red);
      parts.forEach((geo, i) => {
        const color = i === 1 ? '#3a2d38' : red ? colors[1][0] : colors[2][0];
        this.inst(painted(geo.clone(), color).geometry, list.map((t) => t.m), 24, false);
      });
    }
    this.inst(painted(new THREE.BoxGeometry(0.2, 1.1, 0.2), '#fff0d2').geometry, posts);
    this.inst(painted(new THREE.BoxGeometry(0.08, 0.17, 1), '#d9a56c').geometry, rails);
  }

  /** Viele gleiche Teile, abschnittsweise, damit nur Nahes gezeichnet wird. */
  private inst(geo: THREE.BufferGeometry, list: THREE.Matrix4[], size = 60, shadow = true): void {
    for (let i = 0; i < list.length; i += size) {
      const part = list.slice(i, i + size);
      const m = new THREE.InstancedMesh(geo, finish('bemalt'), part.length);
      part.forEach((q, k) => m.setMatrixAt(k, q));
      m.castShadow = shadow;
      m.receiveShadow = true;
      m.computeBoundingSphere();
      this.group.add(m);
    }
  }

  private village(): void {
    const rnd = mulberry32(21);
    const walls = ['#fbe9c6', '#f3b8a0', '#f6cf8f', '#cfe3cf', '#f7d7d0', '#bfd9e6'];
    const roofs = ['#c9573a', '#d3694a', '#8f5a7a', '#3f8f93', '#b8473a'];
    const [a, b] = PLACES.dorf.map((u) => u * LAP);
    const fixed = new THREE.Group();
    const people: Spot[] = [];
    let i = 0;
    for (const side of [-1, 1]) {
      for (const [row, off, step] of [[0, 5.6, 6.6], [1, 13.5, 8.5]]) {
        for (let s = a - 2 + row * 3; s < b + 2; s += step * (1 + side * trackAt(s).k * 12 * 0.5)) {
          const w = 4.4 + rnd() * 1.4;
          const h = 3.8 + rnd() * 2.8 + row;
          const at = this.at(s, side * (EDGE + off), side > 0 ? Math.PI / 2 : -Math.PI / 2, 1, 0.15);
          // Auf der Innenseite der Kurve wird es eng: Häuser, die einem anderen zu nah kämen, bleiben weg.
          if (this.taken.some((t) => Math.hypot(t.x - at.x, t.z - at.z) < 5.6)) continue;
          this.taken.push({ x: at.x, z: at.z });
          const one = house(w, h, 4, walls[i % walls.length], roofs[(i * 2) % roofs.length]);
          one.add(box(w + 0.3, 3, 4.3, '#a98a74', 0, -1.35, 0));
          one.add(box(0.6, 1.9, 0.6, '#b46a4c', w * 0.24, h + w * 0.42, -0.9), box(0.75, 0.2, 0.75, '#7a4a33', w * 0.24, h + w * 0.42 + 0.95, -0.9));
          this.put(one, at, fixed);
          i++;
          if (row === 0 && i % 2) {
            const n = 2 + Math.floor(rnd() * 3);
            for (let q = 0; q < n; q++) people.push(this.at(s + 1.6 + q * 0.75, side * (EDGE + 1.75 + rnd() * 0.4), side > 0 ? Math.PI / 2 : -Math.PI / 2, 1.35));
          }
        }
      }
      for (let s = a; s < b; s += 9) this.lamp(fixed, this.at(s, side * (EDGE + 1.65)) as { x: number; y: number; z: number }, 0, 3);
    }
    // Wimpel quer über die Strasse
    for (let s = a + 3; s < b; s += 10) {
      const [p, q] = [onTrack(s, -EDGE - 2.2), onTrack(s, EDGE + 2.2)];
      fixed.add(bunting(new THREE.Vector3(p.x, p.y + 6.2, p.z), new THREE.Vector3(q.x, q.y + 6.2, q.z), 1));
    }
    this.group.add(bake(fixed), crowd(people, 5));
    const mid = (a + b) / 2;
    const tower = this.stage.prop('uhrturm');
    this.put(tower, this.at(mid, -EDGE - 9, -Math.PI / 2, 2.1, 0.3));
    const stands: Spot[] = [];
    for (const [s, d] of [[a - 5, 11], [b + 4, -11.2], [b + 5, 11.4]]) stands.push(this.at(s, d, d > 0 ? Math.PI / 2 : -Math.PI / 2, 1.35));
    this.group.add(this.stage.many('marktstand', stands), this.stage.many('fass', [this.at(a - 1.8, 9.9, 0, 1.2), this.at(a - 2.8, 10.3, 1, 1.2), this.at(b + 1.4, -10, 1, 1.2)]), this.stage.many('brunnen', [this.at(b + 9, 12.5, 0, 1.6)]));
  }

  private readonly taken: { x: number; z: number }[] = [];

  private start(): void {
    const wood = new THREE.Group();
    const people: Spot[] = [];
    [[START - 14, 1], [START + 4, 1], [START - 4, -1], [START + 14, -1]].forEach(([s, side], i) => {
      const p = this.at(s, side * (EDGE + 2.9), side > 0 ? Math.PI / 2 : -Math.PI / 2);
      const back = onTrack(s, side * (EDGE + 2.9));
      people.push(...placeTribune(wood, tribune(14, 5, i + 3, 0.85), p.x, back.y - 0.2, p.z, p.r!));
      this.taken.push({ x: p.x, z: p.z });
    });
    // Startgerüst mit Ampel
    const p = onTrack(START, 0);
    const gate = new THREE.Group();
    for (const s of [-1, 1]) {
      gate.add(box(0.9, 7.4, 0.9, '#2b78d8', s * (EDGE + 0.7), 3.6, 0), box(1.3, 0.8, 1.3, '#fff0d2', s * (EDGE + 0.7), 0.3, 0));
      for (let i = 0; i < 6; i++) gate.add(box(0.94, 0.5, 0.94, '#fff0d2', s * (EDGE + 0.7), 1.3 + i * 1.1, 0));
    }
    gate.add(box(EDGE * 2 + 3, 1.9, 0.9, '#2b78d8', 0, 7.7, 0), box(EDGE * 2 + 3.3, 0.24, 1.1, '#ffb928', 0, 8.75, 0), box(EDGE * 2 + 3.3, 0.24, 1.1, '#ffb928', 0, 6.65, 0));
    for (let i = 0; i < 30; i++) for (let k = 0; k < 3; k++) gate.add(box(0.5, 0.5, 0.06, (i + k) % 2 ? '#33232e' : '#fffaf0', -7.25 + i * 0.5, 7.2 + k * 0.5, -0.48), box(0.5, 0.5, 0.06, (i + k) % 2 ? '#33232e' : '#fffaf0', -7.25 + i * 0.5, 7.2 + k * 0.5, 0.48));
    gate.position.set(p.x, p.y, p.z);
    gate.rotation.y = p.a;
    wood.add(gate);
    for (let s = START + 24; s < START + 60; s += 9) {
      for (const side of [-1, 1]) {
        const q = onTrack(s, side * (EDGE + 1.5));
        const pole = box(0.14, 5, 0.14, '#fff0d2', q.x, q.y + 2.4, q.z);
        const flag = box(0.06, 0.9, 1.5, ['#e5402f', '#ffb928', '#2b78d8', '#3f9b3c'][Math.floor(s / 9) % 4], q.x, q.y + 4.4, q.z + 0.8);
        wood.add(pole, flag);
      }
    }
    this.group.add(bake(wood), crowd(people, 9));

    // Riesenrad am Meer
    const at = this.at(START + 34, EDGE + 17, Math.PI / 2);
    const wheel = this.stage.prop('rad_netz');
    wheel.scale.setScalar(4);
    wheel.position.set(at.x, at.y! + 13, at.z);
    wheel.rotation.y = 0;
    const spin = new THREE.Group();
    spin.position.copy(wheel.position);
    wheel.position.set(0, 0, 0);
    spin.add(wheel);
    this.group.add(spin);
    spin.rotation.y = Math.PI / 2 - 0.5;
    this.turning.push({ o: wheel, axis: 'z', v: 0.16 });
    const legs = new THREE.Group();
    for (const q of [-1, 1]) for (const k of [-1, 1]) {
      const leg = box(0.7, 16, 0.7, k > 0 ? '#168f93' : '#fff0d2', k * 3.6, -7.4, q * 3.4);
      leg.rotation.z = k * 0.45;
      legs.add(leg);
    }
    legs.position.copy(spin.position);
    legs.rotation.copy(spin.rotation);
    this.group.add(bake(legs));
    this.taken.push({ x: at.x, z: at.z });
  }

  private landmarks(): void {
    const fixed = new THREE.Group();
    // Windmühle in der grossen Schleife
    const [mx, mz] = [82, 28];
    const my = terrain(mx, mz);
    const body = painted(new THREE.CylinderGeometry(2.4, 3.7, 12, 18), '#fbe9c6');
    body.position.set(mx, my + 5.6, mz);
    const cap = painted(new THREE.SphereGeometry(2.75, 18, 10, 0, 6.29, 0, 1.6), '#c9573a');
    cap.position.set(mx, my + 11.4, mz);
    fixed.add(body, cap);
    for (const y of [2.6, 6, 9.2]) for (const w of [-0.5, 1.2, 2.9]) fixed.add(this.turn(box(0.9, 1.2, 0.4, '#5c95ad'), mx, my + y, mz, w, 3.5 - y * 0.11));
    fixed.add(this.turn(box(1.7, 2.8, 0.4, '#8a4a33'), mx, my + 1.2, mz, 0.2, 3.5));
    const balcony = painted(new THREE.TorusGeometry(3.5, 0.16, 8, 28).rotateX(Math.PI / 2), '#fff0d2');
    balcony.position.set(mx, my + 5.1, mz);
    const floor = painted(new THREE.CylinderGeometry(3.6, 3.2, 0.3, 24), '#a8703f');
    floor.position.set(mx, my + 4.4, mz);
    fixed.add(balcony, floor);
    const wings = new THREE.Group();
    const w = -2.3;
    wings.position.set(mx + Math.sin(w) * 3.4, my + 11.6, mz + Math.cos(w) * 3.4);
    wings.rotation.set(0, w, 0, 'YXZ');
    const cross = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const arm = new THREE.Group();
      arm.add(box(0.24, 8, 0.2, '#7a4a33', 0, 4, 0));
      for (let k = 0; k < 6; k++) arm.add(box(1.5, 0.95, 0.07, k % 2 ? '#fff6e4' : '#ffb0a0', 0.8, 2.1 + k * 1.05, 0));
      arm.rotation.z = (i * Math.PI) / 2;
      cross.add(arm);
    }
    wings.add(bake(cross));
    this.group.add(wings);
    this.turning.push({ o: wings.children[0], axis: 'z', v: 0.55 });

    // Leuchtturm
    const [lx, lz] = [128, 70];
    const ly = Math.max(0.4, terrain(lx, lz));
    for (let i = 0; i < 7; i++) {
      const r = 2.9 - i * 0.2;
      const seg = painted(new THREE.CylinderGeometry(r - 0.2, r, 2.6, 20), i % 2 ? '#fffaf0' : '#e5402f');
      seg.position.set(lx, ly + 1 + i * 2.6, lz);
      fixed.add(seg);
    }
    const deck = painted(new THREE.CylinderGeometry(2.3, 1.9, 0.5, 20), '#33232e');
    deck.position.set(lx, ly + 18.2, lz);
    const light = painted(new THREE.CylinderGeometry(1.1, 1.1, 1.7, 16), '#ffe08a', { finish: 'licht' });
    light.position.set(lx, ly + 19.2, lz);
    const hood = painted(new THREE.ConeGeometry(1.7, 1.5, 18), '#e5402f');
    hood.position.set(lx, ly + 20.8, lz);
    fixed.add(deck, light, hood);
    const rnd = mulberry32(8);
    for (let i = 0; i < 26; i++) {
      const a = rnd() * 6.28;
      const rock = painted(new THREE.DodecahedronGeometry(1 + rnd() * 1.6, 0), ['#a88f86', '#8d766f', '#bda79c'][i % 3]);
      const r = 3.5 + rnd() * 7;
      rock.position.set(lx + Math.cos(a) * r, Math.max(-0.4, terrain(lx + Math.cos(a) * r, lz + Math.sin(a) * r)), lz + Math.sin(a) * r);
      rock.rotation.set(a, a * 2, 0);
      fixed.add(rock);
    }
    // Felsen im Meer und am Fluss
    for (let i = 0; i < 90; i++) {
      const [x, z] = [-135 + rnd() * 300, -150 + rnd() * 280];
      const h = terrain(x, z);
      if (h > 0.9 || h < -4.4) continue;
      const rock = painted(new THREE.DodecahedronGeometry(0.7 + rnd() * 1.5, 0).scale(1, 0.7, 1), ['#a88f86', '#8d766f', '#bda79c'][i % 3]);
      rock.position.set(x, Math.max(h, -0.3), z);
      rock.rotation.set(rnd() * 6, rnd() * 6, 0);
      fixed.add(rock);
    }
    this.group.add(bake(fixed));

    // Ferne grüne Berge
    const far = new THREE.Group();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * 6.283 + rnd() * 0.25;
      const r = 250 + rnd() * 90;
      const h = 20 + rnd() * 34;
      const hill = painted(new THREE.SphereGeometry(1, 18, 9, 0, 6.29, 0, 1.6), ['#6f9f86', '#7fae8a', '#6d95a0'][i % 3], { shadow: false });
      hill.scale.set(34 + rnd() * 38, h, 30 + rnd() * 26);
      hill.position.set(10 + Math.sin(a) * r, -2, -10 + Math.cos(a) * r);
      far.add(hill);
    }
    this.group.add(bake(far));

    // Heissluftballons
    [[-30, 34, 30, 0], [58, 40, 6, 2], [-112, 30, 60, 4], [20, 36, -80, 1], [130, 44, -30, 3]].forEach(([x, y, z, k], i) => {
      const b = new THREE.Group();
      const env = new THREE.SphereGeometry(4.4, 24, 16);
      const pos = env.getAttribute('position');
      for (let q = 0; q < pos.count; q++) if (pos.getY(q) < 0) pos.setXYZ(q, pos.getX(q) * (1 + pos.getY(q) * 0.13), pos.getY(q) * 1.35, pos.getZ(q) * (1 + pos.getY(q) * 0.13));
      env.computeVertexNormals();
      const pal = [['#e5402f', '#fff0d2'], ['#ffb928', '#2b78d8'], ['#8d49c4', '#ffb0c8'], ['#3f9b3c', '#fff0d2'], ['#0fa3a3', '#ffb928']][k];
      const skin = painted(env, pal[0]);
      tint(env, (px, _py, pz) => pal[Math.floor(((Math.atan2(pz, px) + 3.15) / 6.3) * 12) % 2]);
      b.add(skin, box(1.5, 1, 1.5, '#a8703f', 0, -8, 0), box(1.7, 0.2, 1.7, '#7a4a33', 0, -7.45, 0));
      for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.add(box(0.06, 2.2, 0.06, '#7a4a33', px * 0.7, -6.5, pz * 0.7));
      const o = bake(b);
      o.position.set(x, y, z);
      this.group.add(o);
      this.floating.push({ o, y, f: i * 2, r: 1.3 });
    });
    // Segelboote
    [[-122, -70, 0.4], [70, -58, 2], [30, -118, 1], [150, 10, 2.6], [-20, 122, 1.6], [-128, 30, 0]].forEach(([x, z, r], i) => {
      const b = new THREE.Group();
      const hull = painted(new THREE.SphereGeometry(1, 16, 8, 0, 6.29, 1.5, 1.7).scale(1.25, 1.2, 3.2), i % 2 ? '#e5402f' : '#2b78d8');
      const sail = painted(new THREE.ConeGeometry(2.4, 6, 3).scale(0.12, 1, 1), i % 2 ? '#fff6e4' : '#ffd98a');
      sail.position.set(0, 4.2, -0.1);
      hull.position.y = 0.35;
      b.add(hull, box(2, 0.14, 5.2, '#c98a55', 0, 0.42, 0), box(0.16, 7.4, 0.16, '#7a4a33', 0, 3.8, 0.5), sail);
      const o = bake(b);
      o.position.set(x, 0, z);
      o.rotation.y = r;
      this.group.add(o);
      this.floating.push({ o, y: 0, f: i * 1.7, r: 0.16 });
    });
  }

  private turn(m: THREE.Mesh, x: number, y: number, z: number, a: number, r: number): THREE.Mesh {
    m.position.set(x + Math.sin(a) * r, y, z + Math.cos(a) * r);
    m.rotation.y = a;
    return m;
  }

  private plants(): void {
    const rnd = mulberry32(17);
    const cells = new Map<string, Spot[]>();
    const free = (x: number, z: number, r: number) => {
      const h = terrain(x, z);
      if (h < 1.5) return null;
      const n = near(x, z);
      if (n.dist < EDGE + 2.6 + r) return null;
      if (inPlace('tunnel', n.s, 9) && n.dist < EDGE + 9.5) return null;
      if (inPlace('dorf', n.s, 8) && n.dist < EDGE + 20) return null;
      if (inPlace('bruecke', n.s, 3) && n.dist < EDGE + 4) return null;
      if (Math.hypot(x - 82, z - 28) < 7 || Math.hypot(x - 128, z - 70) < 8 || this.taken.some((t) => Math.hypot(t.x - x, t.z - z) < 8)) return null;
      return { h, n };
    };
    for (let i = 0; i < 1500; i++) {
      const [x, z] = [-130 + rnd() * 290, -146 + rnd() * 270];
      const at = free(x, z, 1);
      if (!at) continue;
      const wood = wave(x * 1.4 + 9, z * 1.4);
      const edge = at.n.dist < 19;
      if (rnd() > (edge ? 0.62 : 0.3) + wood * 0.25) continue;
      const kind = x > 60 && z > 0 ? (rnd() < 0.75 ? 'baum_rosa' : 'baum') : z > 45 || wood > 0.9 ? (rnd() < 0.8 ? 'tanne' : 'baum') : rnd() < 0.24 ? 'busch' : rnd() < 0.85 ? 'baum' : 'baum_rosa';
      const key = `${kind}:${Math.floor(x / 34)}:${Math.floor(z / 34)}`;
      if (!cells.has(key)) cells.set(key, []);
      const list = cells.get(key)!;
      if (list.some((q) => Math.hypot(q.x - x, q.z - z) < 3.4)) continue;
      list.push({ x, y: at.h - 0.1, z, r: rnd() * 6, s: kind === 'busch' ? 1.1 + rnd() * 0.7 : 1.7 + rnd() * 1.1 });
    }
    for (const [key, spots] of cells) this.group.add(this.stage.forest(key.split(':')[0], spots, this.detail, 330));

    // Gras und Blumen am Strassenrand, nur in der Nähe gezeichnet
    for (let s = 0; s < LAP; s += 22) {
      if (inPlace('tunnel', s + 11, 8) || inPlace('dorf', s + 11, 8) || inPlace('bruecke', s + 11, 8)) continue;
      const blades: Blade[] = [];
      const blooms: Blade[] = [];
      const mid = onTrack(s + 11, 0);
      for (let i = 0; i < 260; i++) {
        const side = rnd() < 0.5 ? -1 : 1;
        const d = side * (i % 3 ? EDGE + 0.2 + rnd() ** 1.5 * 7 : ROAD + 1 + rnd() * 1.6);
        const w = s + rnd() * 22;
        const p = onTrack(w, d);
        const y = Math.abs(d) < EDGE + 1.7 ? p.y - 0.03 : terrain(p.x, p.z);
        if (y < 1.4) continue;
        (i % 13 ? blades : blooms).push({ x: p.x - mid.x, y: y - mid.y, z: p.z - mid.z });
      }
      const lod = new THREE.LOD();
      lod.position.set(mid.x, mid.y, mid.z);
      const near_ = new THREE.Group();
      if (blades.length) near_.add(grass(blades, '#a3cf4e', 1.3, Math.floor(s)));
      if (blooms.length) near_.add(flowers(blooms, undefined, 1.7, Math.floor(s)));
      lod.addLevel(near_, 0);
      lod.addLevel(new THREE.Group(), this.detail + 8);
      this.group.add(lod);
    }
    // Sonnenblumen- und Kornfeld bei der Mühle
    const corn: Blade[] = [];
    for (let i = 0; i < 1500; i++) {
      const [x, z] = [70 + rnd() * 26, 36 + rnd() * 14];
      if (Math.round(x / 1.1) % 6 === 0) continue;
      const at = near(x, z);
      if (at.dist > EDGE + 3) corn.push({ x, y: terrain(x, z), z });
    }
    this.group.add(grass(corn, '#e0b23f', 3.1, 4));
    this.group.add(this.stage.many('heuballen', [...Array(9)].map((_, i) => ({ x: 74 + (i % 5) * 4.4, z: 16 + Math.floor(i / 5) * 4, r: i * 1.3, s: 2.2 })).map((p) => ({ ...p, y: terrain(p.x, p.z) }))));
    const cows: Spot[] = [];
    for (let i = 0; i < 16; i++) {
      const [x, z] = [-74 + rnd() * 60, 14 + rnd() * 42];
      if (free(x, z, 1)) cows.push({ x, y: terrain(x, z), z, r: rnd() * 6, s: 1.5 });
    }
    this.group.add(this.stage.forest('schaf', cows.slice(0, 8), 30, 160), this.stage.forest('schaf', cows.slice(8), 30, 160));
  }
}

const noiseish = (x: number, y: number, z: number) => Math.abs(Math.sin(x * 1.7 + y * 2.3 + z * 1.1) * 0.99);
