// Wasser: Farbe nach Tiefe (hell am Ufer, dunkel in der Mitte), wandernder Schaumrand am Ufer und
// Glitzern. Die Tiefe kommt aus einer Höhen-Textur des Geländes – keine Tiefenpuffer-Tricks, darum auch in
// acht Kacheln billig.

import * as THREE from 'three';
import type { Terrain } from '@krawall/shared';
import { windUniforms } from './trees';

export function buildWaterMaterial(t: Terrain, level: number, colors: { shallow: number; deep: number; lava?: boolean }): THREE.ShaderMaterial {
  const w = t.nx + 1;
  const h = t.nz + 1;
  // Halbe Genauigkeit: lässt sich überall linear filtern (Float32 nicht auf jedem Gerät).
  const data = new Uint16Array(w * h);
  for (let i = 0; i < data.length; i++) data[i] = THREE.DataUtils.toHalfFloat(THREE.MathUtils.clamp(level - t.heights[i], -50, 50));
  const depth = new THREE.DataTexture(data, w, h, THREE.RedFormat, THREE.HalfFloatType);
  depth.magFilter = THREE.LinearFilter;
  depth.minFilter = THREE.LinearFilter;
  depth.wrapS = depth.wrapT = THREE.ClampToEdgeWrapping;
  depth.needsUpdate = true;

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uDepth: { value: depth },
        // Weltkoordinate -> Texturkoordinate (Mitte der Texel).
        uOrigin: { value: new THREE.Vector2(t.minX - t.cell / 2, t.minZ - t.cell / 2) },
        uSize: { value: new THREE.Vector2(w * t.cell, h * t.cell) },
        uShallow: { value: new THREE.Color(colors.shallow) },
        uDeep: { value: new THREE.Color(colors.deep) },
        uFoam: { value: new THREE.Color(colors.lava ? 0x2a1c22 : 0xffffff) },
        uLava: { value: colors.lava ? 1 : 0 },
      },
    ]),
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      varying vec3 vWorld;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vec4 mvPosition = viewMatrix * world;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform sampler2D uDepth;
      uniform vec2 uOrigin;
      uniform vec2 uSize;
      uniform vec3 uShallow;
      uniform vec3 uDeep;
      uniform vec3 uFoam;
      uniform float uTime;
      uniform float uLava;
      varying vec3 vWorld;
      void main() {
        vec2 uv = (vWorld.xz - uOrigin) / uSize;
        // Ausserhalb des Platzes: tiefes Wasser.
        float d = (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) ? 6.0 : texture2D(uDepth, uv).r;
        if (d < -0.05) discard;
        // Sanfte, grosse Wellen; Glitzern nur auf tiefem Wasser.
        float waves = sin(vWorld.x * 0.21 + uTime * 0.9) * sin(vWorld.z * 0.18 - uTime * 0.7);
        float sparkle = sin(vWorld.x * 0.9 - uTime * 1.5 + sin(vWorld.z * 0.5 + uTime * 0.4) * 2.0) * sin(vWorld.z * 0.8 + uTime * 1.2);
        vec3 col = mix(uShallow, uDeep, smoothstep(0.0, 2.6, d));
        col += vec3(0.035) * waves;
        col += vec3(1.0) * smoothstep(0.93, 1.0, sparkle) * 0.25 * smoothstep(0.5, 2.0, d);
        // Schaum: ein Band am Ufer, das mit den Wellen atmet
        float edge = 0.28 + 0.07 * sin(uTime * 1.4 + vWorld.x * 0.35 + vWorld.z * 0.27);
        float foam = 1.0 - smoothstep(edge * 0.6, edge, d);
        col = mix(col, uFoam, foam * 0.9);
        float alpha = mix(0.55, 0.88, smoothstep(0.0, 1.5, d));
        alpha = max(alpha, foam * 0.95);
        if (uLava > 0.5) {
          // Lava: zähe, langsam fliessende Adern (hell) zwischen dunkleren Schollen, am Ufer eine schwarze Kruste.
          vec2 p = vWorld.xz * 0.12;
          float flow = sin(p.x * 1.7 + uTime * 0.35 + sin(p.y * 1.3 + uTime * 0.2) * 1.6) * sin(p.y * 1.9 - uTime * 0.27 + sin(p.x * 0.9) * 1.4);
          float veins = smoothstep(0.55, 0.95, 1.0 - abs(flow));
          float pulse = 0.85 + 0.15 * sin(uTime * 1.3 + vWorld.x * 0.05);
          col = mix(uDeep, uShallow, veins) * pulse;
          col = mix(col, uFoam, (1.0 - smoothstep(0.1, 0.55, d)) * 0.85);
          alpha = 1.0;
        }
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  material.uniforms.uDepth.value = depth; // merge() hätte die Textur kopiert
  // Die Zeit teilt sich das Wasser mit dem Wiegen der Bäume (dasselbe Uniform-Objekt).
  material.uniforms.uTime = windUniforms.uTime;
  return material;
}
