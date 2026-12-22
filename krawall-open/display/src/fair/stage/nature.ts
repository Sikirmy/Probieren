// Gras, Blumen und Wasser. Gras ist ein einziges Netz aus vielen Halmen, die sich im Wind wiegen.

import * as THREE from 'three';
import { mulberry32 } from '@krawall/shared';
import { NOISE, clock } from './surface';

export interface Blade {
  x: number;
  y: number;
  z: number;
}

const tuft = (() => {
  // Büschel aus fünf Halmen, je zwei Dreiecke übereinander
  const pos: number[] = [];
  const h: number[] = [];
  const nor: number[] = [];
  const rnd = mulberry32(5);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + rnd();
    const r = 0.05 + rnd() * 0.1;
    const cx = Math.cos(a) * r;
    const cz = Math.sin(a) * r;
    const w = 0.022 + rnd() * 0.012;
    const tall = 0.2 + rnd() * 0.16;
    const lean = 0.07 + rnd() * 0.08;
    const [tx, tz] = [Math.cos(a + 1.57) * w, Math.sin(a + 1.57) * w];
    const [mx, mz] = [cx + Math.cos(a) * lean * 0.35, cz + Math.sin(a) * lean * 0.35];
    const [ex, ez] = [cx + Math.cos(a) * lean, cz + Math.sin(a) * lean];
    const quad = [
      [cx - tx, 0, cz - tz, 0], [cx + tx, 0, cz + tz, 0], [mx + tx * 0.8, tall * 0.55, mz + tz * 0.8, 0.55],
      [cx - tx, 0, cz - tz, 0], [mx + tx * 0.8, tall * 0.55, mz + tz * 0.8, 0.55], [mx - tx * 0.8, tall * 0.55, mz - tz * 0.8, 0.55],
      [mx - tx * 0.8, tall * 0.55, mz - tz * 0.8, 0.55], [mx + tx * 0.8, tall * 0.55, mz + tz * 0.8, 0.55], [ex, tall, ez, 1],
    ];
    for (const [x, y, z, k] of quad) {
      pos.push(x, y, z);
      h.push(k);
      nor.push(0, 1, 0);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('halm', new THREE.Float32BufferAttribute(h, 1));
  return g;
})();

const grassMat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
grassMat.onBeforeCompile = (s) => {
  s.uniforms.zeit = clock;
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float halm; varying float vH; uniform float zeit;').replace(
    '#include <begin_vertex>',
    `#include <begin_vertex>
    vH=halm; vec3 o=instanceMatrix[3].xyz;
    float wind=sin(zeit*1.9+o.x*.55+o.z*.4)*.5+sin(zeit*3.7+o.x*1.7)*.2+.35;
    transformed.x+=wind*halm*halm*.16; transformed.z+=wind*halm*halm*.07;`,
  );
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vH;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb*=mix(vec3(.62,.72,.62),vec3(1.22,1.2,.98),vH);');
};

/** Grasbüschel an den genannten Stellen. Dicht nur in der Nähe des Geschehens setzen. */
export function grass(spots: Blade[], color = '#7fb548', size = 1, seed = 1): THREE.InstancedMesh {
  const rnd = mulberry32(seed);
  const mesh = new THREE.InstancedMesh(tuft, grassMat, spots.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const c = new THREE.Color();
  spots.forEach((p, i) => {
    const s = size * (0.75 + rnd() * 0.7);
    m.compose(new THREE.Vector3(p.x, p.y, p.z), q.setFromAxisAngle(up, rnd() * 6.28), new THREE.Vector3(s * 1.15, s, s * 1.15));
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, c.set(color).offsetHSL((rnd() - 0.5) * 0.035, 0, (rnd() - 0.5) * 0.06));
  });
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}

/** Zufällige Stellen in einem Rechteck, die `ok` erlaubt. */
export function scatter(n: number, x0: number, z0: number, x1: number, z1: number, ok: (x: number, z: number) => boolean | number, seed = 3): Blade[] {
  const rnd = mulberry32(seed);
  const out: Blade[] = [];
  for (let i = 0; i < n * 3 && out.length < n; i++) {
    const x = x0 + rnd() * (x1 - x0);
    const z = z0 + rnd() * (z1 - z0);
    const y = ok(x, z);
    if (y === false) continue;
    out.push({ x, y: y === true ? 0 : y, z });
  }
  return out;
}

const petal = (() => {
  const pos: number[] = [];
  const col: number[] = [];
  const nor: number[] = [];
  const push = (x: number, y: number, z: number, r: number, g: number, b: number) => {
    pos.push(x, y, z);
    nor.push(0, 1, 0);
    col.push(r, g, b);
  };
  const N = 6;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * 6.283;
    const b = a + 0.42;
    const c = a - 0.42;
    push(0, 0.2, 0, 1, 1, 1);
    push(Math.cos(b) * 0.075, 0.225, Math.sin(b) * 0.075, 1, 1, 1);
    push(Math.cos(c) * 0.075, 0.225, Math.sin(c) * 0.075, 1, 1, 1);
    push(Math.cos(b) * 0.075, 0.225, Math.sin(b) * 0.075, 1, 1, 1);
    push(Math.cos(a) * 0.115, 0.215, Math.sin(a) * 0.115, 1, 1, 1);
    push(Math.cos(c) * 0.075, 0.225, Math.sin(c) * 0.075, 1, 1, 1);
    // Mitte, liegt etwas höher
    push(0, 0.245, 0, 1.6, 1.1, 0.1);
    push(Math.cos(a + 1.05) * 0.036, 0.235, Math.sin(a + 1.05) * 0.036, 1.6, 1.1, 0.1);
    push(Math.cos(a) * 0.036, 0.235, Math.sin(a) * 0.036, 1.6, 1.1, 0.1);
  }
  push(-0.008, 0, 0, 0.3, 0.6, 0.2);
  push(0.008, 0, 0, 0.3, 0.6, 0.2);
  push(0, 0.22, 0, 0.3, 0.6, 0.2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
})();
const petalMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });

export function flowers(spots: Blade[], colors = ['#ffffff', '#ff8fb0', '#ffd35a', '#8fd0ff'], size = 1.2, seed = 4): THREE.InstancedMesh {
  const rnd = mulberry32(seed);
  const mesh = new THREE.InstancedMesh(petal, petalMat, spots.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const c = new THREE.Color();
  spots.forEach((p, i) => {
    const s = size * (0.8 + rnd() * 0.6);
    m.compose(new THREE.Vector3(p.x, p.y, p.z), q.setFromEuler(new THREE.Euler((rnd() - 0.5) * 0.4, rnd() * 6, (rnd() - 0.5) * 0.4)), new THREE.Vector3(s, s, s));
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, c.set(colors[Math.floor(rnd() * colors.length)]));
  });
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}

/** Ein ganzes Stück Wiese: Halme und ein paar Blumen. */
export function meadow(n: number, x0: number, z0: number, x1: number, z1: number, ok: (x: number, z: number) => boolean | number, color = '#7fb548', seed = 3): THREE.Group {
  const g = new THREE.Group();
  // In Felder teilen, damit nur Sichtbares gezeichnet wird.
  const parts = Math.max(1, Math.round(Math.sqrt(n / 500)));
  for (let i = 0; i < parts; i++) {
    for (let j = 0; j < parts; j++) {
      const [a, b] = [x0 + ((x1 - x0) * i) / parts, z0 + ((z1 - z0) * j) / parts];
      const [c, d] = [x0 + ((x1 - x0) * (i + 1)) / parts, z0 + ((z1 - z0) * (j + 1)) / parts];
      const s = scatter(Math.round(n / parts / parts), a, b, c, d, ok, seed + i * 31 + j * 7);
      if (s.length) g.add(grass(s, color, 1, seed + i + j));
      const f = scatter(Math.round(n / parts / parts / 14), a, b, c, d, ok, seed + 99 + i * 13 + j * 5);
      if (f.length) g.add(flowers(f));
    }
  }
  return g;
}

/** Wasser mit gemalten Wellenlinien und Glitzern. `foam` = heller Saum, wo die Form den Rand hat (0..1 in uv.x). */
export function water(geo: THREE.BufferGeometry, o: { deep?: string; light?: string; scale?: number; flow?: number } = {}): THREE.Mesh {
  const { deep = '#1b8fb5', light = '#5cd3d6', scale = 0.35, flow = 0.25 } = o;
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.16, metalness: 0 });
  mat.onBeforeCompile = (s) => {
    s.uniforms.zeit = clock;
    s.uniforms.tief = { value: new THREE.Color(deep) };
    s.uniforms.hell = { value: new THREE.Color(light) };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWelt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWelt=(modelMatrix*vec4(position,1.)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWelt; uniform float zeit; uniform vec3 tief,hell;${NOISE}`)
      .replace('#include <color_fragment>', `
        vec2 w=vWelt.xz*${scale.toFixed(3)}; float zt=zeit*${flow.toFixed(3)};
        float n1=noise3(vec3(w*1.2+zt,zt)),n2=noise3(vec3(w*2.7-zt*1.3,zt*1.7+4.));
        float linie=1.-smoothstep(.0,.055,abs(n1*.65+n2*.35-.5));
        diffuseColor.rgb=mix(tief,hell,smoothstep(.25,.75,n1));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.),linie*.42*smoothstep(90.,15.,length(vViewPosition)));`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal=normalize(normal+(viewMatrix*vec4(n1-.5,0.,n2-.5,0.)).xyz*.35);`);
  };
  mat.customProgramCacheKey = () => `wasser${deep}${light}${scale}${flow}`;
  const m = new THREE.Mesh(geo, mat);
  m.receiveShadow = true;
  m.userData.own = true;
  return m;
}
