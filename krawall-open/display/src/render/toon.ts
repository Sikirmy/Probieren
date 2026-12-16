// Spielzeug-Look: weiche Cartoon-Schattierung in vier Stufen und ein heller Randschimmer (Fresnel), wie bei
// lackiertem Plastik. Für Golfer, Item-Boxen, Hindernisse und Landmarken. Das Gelände bleibt Lambert.

import * as THREE from 'three';

let ramp: THREE.DataTexture | null = null;

/** Helligkeitsstufen der Schattierung: Schattenseite bleibt farbig, nicht grau. */
export function toonRamp(): THREE.DataTexture {
  if (ramp) return ramp;
  const steps = [150, 196, 232, 255];
  const data = new Uint8Array(steps.length * 4);
  steps.forEach((v, i) => data.set([v, v, v, 255], i * 4));
  ramp = new THREE.DataTexture(data, steps.length, 1);
  ramp.minFilter = ramp.magFilter = THREE.NearestFilter;
  ramp.needsUpdate = true;
  return ramp;
}

export interface ToyOptions {
  /** Stärke des Randschimmers (0 = aus). */
  rim?: number;
  map?: THREE.Texture | null;
  emissive?: THREE.ColorRepresentation;
  transparent?: boolean;
  opacity?: number;
  vertexColors?: boolean;
  side?: THREE.Side;
}

/** Spielzeug-Material: Toon-Schattierung plus Randschimmer. */
export function toy(color: THREE.ColorRepresentation, options: ToyOptions = {}): THREE.MeshToonMaterial {
  const material = new THREE.MeshToonMaterial({
    color,
    gradientMap: toonRamp(),
    map: options.map ?? null,
    emissive: options.emissive ?? 0x000000,
    transparent: options.transparent ?? false,
    opacity: options.opacity ?? 1,
    vertexColors: options.vertexColors ?? false,
    side: options.side ?? THREE.FrontSide,
  });
  const rim = options.rim ?? 0.32;
  if (rim > 0) {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uRim = { value: rim };
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uRim;')
        .replace(
          '#include <opaque_fragment>',
          `{
            float facing = clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0);
            float rimLight = smoothstep(0.55, 1.0, 1.0 - facing) * uRim;
            outgoingLight += vec3(1.0, 0.97, 0.9) * rimLight;
          }
          #include <opaque_fragment>`,
        );
    };
    material.customProgramCacheKey = () => `toy-rim-${rim}`;
  }
  return material;
}

/** Dunkler Umriss: dieselbe Form etwas grösser, nur die Rückseiten. */
export const OUTLINE_COLOR = 0x1d2233;
export function outlineShell(mesh: THREE.Mesh, grow: number, material?: THREE.Material): THREE.Mesh {
  const shell = new THREE.Mesh(mesh.geometry, material ?? new THREE.MeshBasicMaterial({ color: OUTLINE_COLOR, side: THREE.BackSide }));
  shell.position.copy(mesh.position);
  shell.rotation.copy(mesh.rotation);
  shell.scale.copy(mesh.scale).multiplyScalar(grow);
  shell.userData.outline = true;
  return shell;
}
