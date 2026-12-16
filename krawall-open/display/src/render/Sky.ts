// Himmel: Kuppel mit Farbverlauf und Sonne (folgt jeder Kamera, damit sie nie abgeschnitten wird) und
// ziehende Low-Poly-Wolken. Alles in einem Shader bzw. einem instanzierten Mesh – kostet pro Kachel kaum etwas.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hash2 } from '@krawall/shared';
import { SKY_HORIZON, SKY_ZENITH, SUN_DIR } from './palette';

const SKY_RADIUS = 600;
const CLOUDS = 26;

export class Sky {
  readonly root = new THREE.Group();
  private readonly clouds: THREE.InstancedMesh;
  private readonly domeMaterial: THREE.ShaderMaterial;
  private readonly cloudData: { angle: number; radius: number; y: number; scale: number; speed: number }[] = [];
  private readonly matrix = new THREE.Matrix4();
  private readonly quat = new THREE.Quaternion();
  private readonly pos = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly center = new THREE.Vector3();

  constructor() {
    this.domeMaterial = new THREE.ShaderMaterial({
        uniforms: {
          zenith: { value: new THREE.Color(SKY_ZENITH) },
          horizon: { value: new THREE.Color(SKY_HORIZON) },
          ground: { value: new THREE.Color(0x9fd0b0) },
          sunDir: { value: new THREE.Vector3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z).normalize() },
        },
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            gl_Position = p.xyww; // immer ganz hinten
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 zenith;
          uniform vec3 horizon;
          uniform vec3 ground;
          uniform vec3 sunDir;
          varying vec3 vDir;
          void main() {
            vec3 d = normalize(vDir);
            float h = d.y;
            vec3 col = mix(horizon, zenith, pow(clamp(h, 0.0, 1.0), 0.55));
            col = mix(col, ground, smoothstep(0.0, -0.12, h));
            float s = max(dot(d, sunDir), 0.0);
            col += vec3(1.0, 0.92, 0.7) * (pow(s, 900.0) * 1.6 + pow(s, 12.0) * 0.22);
            gl_FragColor = vec4(col, 1.0);
            #include <colorspace_fragment>
          }`,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(SKY_RADIUS, 32, 16), this.domeMaterial);
    dome.name = 'sky';
    // Zuletzt zeichnen: Der Tiefentest lässt den Himmel nur dort durch, wo noch nichts ist (spart einen
    // ganzen Bildschirm voll Pixel pro Kachel).
    dome.renderOrder = 100;
    dome.frustumCulled = false;
    // Die Kuppel sitzt immer um die gerade zeichnende Kamera.
    dome.onBeforeRender = (_r, _s, camera) => {
      dome.position.copy(camera.position);
      dome.updateMatrixWorld();
    };
    this.root.add(dome);

    // Wolken: ein paar abgeflachte Kugel-Haufen.
    const puffs: THREE.BufferGeometry[] = [];
    // Dicke, runde Schönwetterwolken: fünf Kugeln in einer Reihe, darauf zwei kleinere.
    for (let i = 0; i < 5; i++) {
      const r = 1 - Math.abs(i - 2) * 0.2;
      puffs.push(new THREE.SphereGeometry(r, 14, 10).translate((i - 2) * 1.0, (r - 1) * 0.35, (hash2(i, 3, 1) - 0.5) * 0.6));
    }
    puffs.push(new THREE.SphereGeometry(0.75, 14, 10).translate(-0.5, 0.55, 0.1), new THREE.SphereGeometry(0.62, 14, 10).translate(0.55, 0.5, -0.1));
    const geo = mergeGeometries(puffs);
    geo.scale(1, 0.68, 0.8);
    geo.computeVertexNormals();
    // Schattierung fest eingebacken: oben weiss, unten leicht bläulich – wirkt weich und kostet kein Licht.
    const normals = geo.attributes.normal;
    const shade = new Float32Array(normals.count * 3);
    const top = new THREE.Color(0xffffff);
    const bottom = new THREE.Color(0xc6dced);
    const tint = new THREE.Color();
    for (let i = 0; i < normals.count; i++) {
      tint.copy(bottom).lerp(top, THREE.MathUtils.clamp(normals.getY(i) * 0.6 + 0.55, 0, 1));
      shade.set([tint.r, tint.g, tint.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(shade, 3));
    this.clouds = new THREE.InstancedMesh(
      geo,
      new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, transparent: true, opacity: 0.95 }),
      CLOUDS,
    );
    this.clouds.name = 'clouds';
    this.clouds.frustumCulled = false;
    for (let i = 0; i < CLOUDS; i++) {
      this.cloudData.push({
        angle: (i / CLOUDS) * Math.PI * 2 + hash2(i, 1, 7) * 0.5,
        radius: 380 + hash2(i, 2, 7) * 180,
        y: 120 + hash2(i, 5, 7) * 80,
        scale: 16 + hash2(i, 6, 7) * 16,
        speed: 0.004 + hash2(i, 8, 7) * 0.004,
      });
    }
    this.root.add(this.clouds);
    this.update(0);
  }

  setColors(zenith: number, horizon: number, ground: number): void {
    const u = this.domeMaterial.uniforms;
    (u.zenith.value as THREE.Color).setHex(zenith);
    (u.horizon.value as THREE.Color).setHex(horizon);
    (u.ground.value as THREE.Color).setHex(ground);
  }

  /** Wolken kreisen um diesen Punkt (Mitte des Lochs). */
  setCenter(x: number, z: number): void {
    this.center.set(x, 0, z);
  }

  update(dt: number): void {
    for (let i = 0; i < this.cloudData.length; i++) {
      const c = this.cloudData[i];
      c.angle += c.speed * dt;
      this.pos.set(this.center.x + Math.cos(c.angle) * c.radius, c.y, this.center.z + Math.sin(c.angle) * c.radius);
      this.quat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, -c.angle);
      this.scale.set(c.scale, c.scale, c.scale);
      this.matrix.compose(this.pos, this.quat, this.scale);
      this.clouds.setMatrixAt(i, this.matrix);
    }
    this.clouds.instanceMatrix.needsUpdate = true;
  }
}
