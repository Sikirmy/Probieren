// Oberflächen: Pinselstriche und feine Körnung direkt im Material, dazu ein warmer Lichtrand an Figuren. So wirkt auch
// eine schlichte Form gemalt statt wie glattes Plastik – ohne eine einzige Bilddatei.

import * as THREE from 'three';

/** Gemeinsame Zeit für alles, was sich im Wind oder auf dem Wasser bewegt. */
export const clock = { value: 0 };

export const NOISE = `
float hash3(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float noise3(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
return mix(mix(mix(hash3(i),hash3(i+vec3(1,0,0)),f.x),mix(hash3(i+vec3(0,1,0)),hash3(i+vec3(1,1,0)),f.x),f.y),mix(mix(hash3(i+vec3(0,0,1)),hash3(i+vec3(1,0,1)),f.x),mix(hash3(i+vec3(0,1,1)),hash3(i+vec3(1,1,1)),f.x),f.y),f.z);}
`;

export interface Brush {
  /** Wie stark die Farbe schwankt. */
  tone: number;
  /** Grösse der Striche (kleiner = gröber). */
  scale: number;
  /** Lichtrand. */
  rim: number;
  /** Bewegt sich im Wind (Laub). */
  sway?: number;
}

export const BRUSH: Record<string, Brush> = {
  bemalt: { tone: 0.2, scale: 2.6, rim: 0.05 },
  laub: { tone: 0.26, scale: 3.2, rim: 0.12, sway: 0.035 },
  stoff: { tone: 0.12, scale: 7, rim: 0.22 },
  spieler: { tone: 0.12, scale: 7, rim: 0.22 },
  haut: { tone: 0.05, scale: 4, rim: 0.26 },
  haar: { tone: 0.16, scale: 9, rim: 0.3 },
  metall: { tone: 0.08, scale: 5, rim: 0.05 },
};

export function brush(m: THREE.MeshStandardMaterial, b: Brush): void {
  m.onBeforeCompile = (s) => {
    s.uniforms.zeit = clock;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMal; uniform float zeit;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvMal=position;${b.sway ? `
        { float ph=position.x*1.7+position.z*1.3;
        #ifdef USE_INSTANCING
          ph+=instanceMatrix[3].x*.7+instanceMatrix[3].z*.5;
        #endif
        float hub=smoothstep(.3,1.6,position.y)*${b.sway.toFixed(3)};
        transformed.x+=sin(zeit*1.7+ph)*hub; transformed.z+=cos(zeit*1.3+ph)*hub; }` : ''}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vMal;${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        { float s=${b.scale.toFixed(2)};
          float strich=noise3(vMal*vec3(s,s*2.8,s)+7.)*.6+noise3(vMal*vec3(s*3.1,s*5.,s*3.1))*.4;
          float t=(strich-.5)*${(b.tone * 2).toFixed(3)};
          diffuseColor.rgb*=1.+t;
          diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(1.07,1.,.9),smoothstep(0.,.3,t)); }`)
      .replace('#include <opaque_fragment>', `{ float rand=pow(1.-saturate(dot(normal,normalize(vViewPosition))),3.);
          float oben=.45+.55*saturate((vec4(normal,0.)*viewMatrix).y);
          outgoingLight+=rand*oben*${b.rim.toFixed(3)}*(diffuseColor.rgb*.6+vec3(1.,.86,.66)*.5); }
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `mal${JSON.stringify(b)}`;
}
