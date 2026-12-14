// Kosmetik am Golfer: Hüte, Gesichter, Outfit-Muster und alberne Schläger – alles aus Primitives.
// Koordinaten wie in GolferView: Kopfmitte auf 1,6 m, Gesicht schaut nach +Z.

import * as THREE from 'three';

function mesh(geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

const lambert = (color: number, extra: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ color, ...extra });

/** Hut. Liefert die Gruppe und (beim Propeller) das Teil, das sich drehen soll. */
export function buildCosmeticHat(id: string): { group: THREE.Group; spinner: THREE.Object3D | null } {
  const group = new THREE.Group();
  let spinner: THREE.Object3D | null = null;
  switch (id) {
    case 'party': {
      const tex = stripeTexture(['#ff4fa3', '#ffe14a', '#3bc8ff'], 6, true);
      group.add(mesh(new THREE.ConeGeometry(0.2, 0.5, 12), new THREE.MeshLambertMaterial({ map: tex }), 0, 2.05, 0));
      group.add(mesh(new THREE.SphereGeometry(0.07, 6, 5), lambert(0xffffff), 0, 2.32, 0));
      group.children[0].rotation.z = 0.18;
      group.children[1].position.x = -0.05;
      break;
    }
    case 'koch': {
      const white = lambert(0xffffff);
      group.add(mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.26, 12), white, 0, 1.92, 0));
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        group.add(mesh(new THREE.SphereGeometry(0.16, 8, 6), white, Math.cos(a) * 0.14, 2.12, Math.sin(a) * 0.14));
      }
      group.add(mesh(new THREE.SphereGeometry(0.18, 8, 6), white, 0, 2.18, 0));
      break;
    }
    case 'blume': {
      const colors = [0xff5fb7, 0xffe14a, 0xffffff, 0xa35bff];
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        group.add(mesh(new THREE.SphereGeometry(0.07, 6, 5), lambert(colors[i % colors.length]), Math.cos(a) * 0.27, 1.78, Math.sin(a) * 0.27));
      }
      group.add(mesh(new THREE.TorusGeometry(0.26, 0.025, 4, 18).rotateX(Math.PI / 2), lambert(0x3a9b3a), 0, 1.78, 0));
      break;
    }
    case 'propeller': {
      const cap = new THREE.SphereGeometry(0.285, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
      const tex = stripeTexture(['#ff4b4b', '#ffd53b', '#3b8cff', '#19d3c5'], 4, false);
      group.add(mesh(cap, new THREE.MeshLambertMaterial({ map: tex }), 0, 1.64, 0));
      group.add(mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.14, 5), lambert(0x888888), 0, 1.98, 0));
      const blades = new THREE.Group();
      blades.position.y = 2.05;
      const blade = lambert(0xff4b4b);
      blades.add(mesh(new THREE.BoxGeometry(0.5, 0.015, 0.07), blade, 0, 0, 0));
      blades.add(mesh(new THREE.BoxGeometry(0.07, 0.015, 0.5), lambert(0x3b8cff), 0, 0, 0));
      group.add(blades);
      spinner = blades;
      break;
    }
    case 'cowboy': {
      const brown = lambert(0x8a5a2b);
      group.add(mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.04, 14), brown, 0, 1.8, 0));
      group.add(mesh(new THREE.CylinderGeometry(0.2, 0.25, 0.26, 10), brown, 0, 1.94, 0));
      group.add(mesh(new THREE.CylinderGeometry(0.255, 0.255, 0.05, 10), lambert(0x2c1d10), 0, 1.84, 0));
      break;
    }
    case 'hoerner': {
      const steel = lambert(0x9aa3ad);
      group.add(mesh(new THREE.SphereGeometry(0.3, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), steel, 0, 1.64, 0));
      const horn = lambert(0xfff3d6);
      const l = mesh(new THREE.ConeGeometry(0.07, 0.34, 7), horn, 0.32, 1.86, 0);
      const r = mesh(new THREE.ConeGeometry(0.07, 0.34, 7), horn, -0.32, 1.86, 0);
      l.rotation.z = -0.9;
      r.rotation.z = 0.9;
      group.add(l, r);
      break;
    }
    case 'krone': {
      const gold = lambert(0xffc81e, { emissive: 0x5a3c00 });
      group.add(mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.14, 12, 1, true), gold, 0, 1.86, 0));
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        group.add(mesh(new THREE.ConeGeometry(0.05, 0.14, 5), gold, Math.cos(a) * 0.2, 2.0, Math.sin(a) * 0.2));
      }
      group.add(mesh(new THREE.SphereGeometry(0.04, 6, 5), lambert(0xff3355), 0, 1.86, 0.22));
      break;
    }
    default:
      break;
  }
  return { group, spinner };
}

/** Gesicht: Brille, Bart, Nase … sitzt vor dem Kopf. */
export function buildFace(id: string): THREE.Group {
  const group = new THREE.Group();
  const black = new THREE.MeshBasicMaterial({ color: 0x111111 });
  switch (id) {
    case 'sonnenbrille': {
      group.add(mesh(new THREE.BoxGeometry(0.13, 0.08, 0.03), black, 0.1, 1.645, 0.255));
      group.add(mesh(new THREE.BoxGeometry(0.13, 0.08, 0.03), black, -0.1, 1.645, 0.255));
      group.add(mesh(new THREE.BoxGeometry(0.34, 0.02, 0.02), black, 0, 1.67, 0.255));
      break;
    }
    case 'schnauz': {
      const brown = lambert(0x4a2a12);
      const l = mesh(new THREE.CapsuleGeometry(0.03, 0.1, 3, 6), brown, 0.06, 1.54, 0.26);
      const r = mesh(new THREE.CapsuleGeometry(0.03, 0.1, 3, 6), brown, -0.06, 1.54, 0.26);
      l.rotation.z = 1.2;
      r.rotation.z = -1.2;
      group.add(l, r);
      group.add(mesh(new THREE.SphereGeometry(0.05, 6, 5), lambert(0xf0b48a), 0, 1.59, 0.27));
      break;
    }
    case 'monokel': {
      const gold = lambert(0xffc81e, { emissive: 0x3a2800 });
      group.add(mesh(new THREE.TorusGeometry(0.07, 0.012, 5, 14), gold, -0.1, 1.64, 0.25));
      group.add(mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.3, 3), gold, -0.16, 1.48, 0.23));
      break;
    }
    case 'clown':
      group.add(mesh(new THREE.SphereGeometry(0.075, 8, 6), lambert(0xff2a2a, { emissive: 0x500000 }), 0, 1.58, 0.27));
      break;
    case 'augenklappe': {
      group.add(mesh(new THREE.CircleGeometry(0.07, 10), black, 0.1, 1.645, 0.258));
      const band = mesh(new THREE.TorusGeometry(0.275, 0.012, 4, 20, Math.PI), black, 0, 1.6, 0);
      band.rotation.set(0.35, 0, -0.35);
      group.add(band);
      break;
    }
    default:
      break;
  }
  return group;
}

/** Outfit-Muster auf dem Hemd; null = einfarbig. */
export function outfitMaterial(id: string, colorHex: string): THREE.Material | null {
  const base = new THREE.Color(colorHex);
  const light = '#' + base.clone().lerp(new THREE.Color(0xffffff), 0.75).getHexString();
  const hex = '#' + base.getHexString();
  switch (id) {
    case 'streifen':
      return new THREE.MeshLambertMaterial({ map: stripeTexture([hex, light], 6, false) });
    case 'karo':
      return new THREE.MeshLambertMaterial({ map: patternTexture(hex, (g, s) => {
        g.fillStyle = light;
        for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if ((x + y) % 2 === 0) g.fillRect((x * s) / 8, (y * s) / 8, s / 8, s / 8);
      }) });
    case 'tupfen':
      return new THREE.MeshLambertMaterial({ map: patternTexture(hex, (g, s) => {
        g.fillStyle = light;
        for (let y = 0; y < 5; y++) for (let x = 0; x < 6; x++) {
          g.beginPath();
          g.arc(((x + (y % 2) * 0.5) * s) / 6, ((y + 0.5) * s) / 5, s / 26, 0, Math.PI * 2);
          g.fill();
        }
      }) });
    case 'hawaii':
      return new THREE.MeshLambertMaterial({ map: patternTexture(hex, (g, s) => {
        const petals = ['#ff5fb7', '#ffe14a', '#ffffff', '#ff8a1f'];
        for (let i = 0; i < 14; i++) {
          const cx = ((i * 37) % 100) / 100 * s;
          const cy = ((i * 61) % 100) / 100 * s;
          g.fillStyle = petals[i % petals.length];
          for (let p = 0; p < 5; p++) {
            const a = (p / 5) * Math.PI * 2;
            g.beginPath();
            g.arc(cx + Math.cos(a) * s * 0.035, cy + Math.sin(a) * s * 0.035, s * 0.03, 0, Math.PI * 2);
            g.fill();
          }
          g.fillStyle = '#3a9b3a';
          g.beginPath();
          g.arc(cx, cy, s * 0.02, 0, Math.PI * 2);
          g.fill();
        }
      }) });
    case 'gold':
      return new THREE.MeshLambertMaterial({ color: 0xffc81e, emissive: 0x6a4a00 });
    default:
      return null;
  }
}

/**
 * Schläger-Skin, hängt am rechten Arm wie der normale Schläger.
 * `head` bekommt beim Düsen-Driver die Glut-Farbe (nur beim Eisen sichtbar sinnvoll).
 */
export function buildClub(id: string, headMat: THREE.Material): { group: THREE.Group; tip: THREE.Vector3 } {
  const group = new THREE.Group();
  const tip = new THREE.Vector3(0, -1.0, 0.08);
  switch (id) {
    case 'baguette': {
      const bread = mesh(new THREE.CapsuleGeometry(0.06, 0.95, 4, 8), lambert(0xd9a15b), 0, -0.55, 0);
      group.add(bread);
      for (let i = 0; i < 4; i++) {
        const cut = mesh(new THREE.BoxGeometry(0.1, 0.015, 0.03), lambert(0xf3dcae), 0, -0.25 - i * 0.2, 0.055);
        cut.rotation.z = 0.5;
        group.add(cut);
      }
      break;
    }
    case 'pfanne': {
      group.add(mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.7, 5), lambert(0x3a2a1a), 0, -0.35, 0));
      const pan = mesh(new THREE.CylinderGeometry(0.22, 0.18, 0.06, 14), lambert(0x2a2d33), 0, -0.85, 0.05);
      pan.rotation.x = Math.PI / 2;
      group.add(pan);
      group.add(mesh(new THREE.SphereGeometry(0.06, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), lambert(0xffd53b), 0, -0.85, 0.09));
      group.children[2].rotation.x = Math.PI / 2;
      tip.set(0, -0.85, 0.05);
      break;
    }
    case 'zuckerstange': {
      const mat = new THREE.MeshLambertMaterial({ map: stripeTexture(['#ff2a2a', '#ffffff'], 10, true) });
      group.add(mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.95, 8), mat, 0, -0.5, 0));
      const hook = mesh(new THREE.TorusGeometry(0.1, 0.035, 6, 12, Math.PI), mat, 0, -0.98, 0.1);
      hook.rotation.y = Math.PI / 2;
      hook.rotation.z = Math.PI;
      group.add(hook);
      break;
    }
    case 'fisch': {
      const orange = lambert(0xff8a1f);
      const body = mesh(new THREE.SphereGeometry(0.12, 10, 8), orange, 0, -0.6, 0);
      body.scale.set(0.7, 3.2, 1);
      group.add(body);
      const tail = mesh(new THREE.ConeGeometry(0.12, 0.2, 4), orange, 0, -1.05, 0);
      tail.rotation.x = Math.PI;
      group.add(tail);
      group.add(mesh(new THREE.SphereGeometry(0.025, 5, 4), new THREE.MeshBasicMaterial({ color: 0x111111 }), 0.06, -0.3, 0.07));
      break;
    }
    case 'schirm': {
      group.add(mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.0, 5), lambert(0x333333), 0, -0.5, 0));
      group.add(mesh(new THREE.ConeGeometry(0.11, 0.75, 8), lambert(0x3b8cff), 0, -0.55, 0));
      const handle = mesh(new THREE.TorusGeometry(0.07, 0.02, 5, 10, Math.PI), lambert(0x6b3e1e), 0, -0.02, 0.07);
      handle.rotation.y = Math.PI / 2;
      group.add(handle);
      break;
    }
    case 'flamingo': {
      const pink = lambert(0xff7eb6);
      group.add(mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.6, 4), pink, 0, -0.3, 0));
      const body = mesh(new THREE.SphereGeometry(0.14, 10, 8), pink, 0, -0.7, 0.04);
      body.scale.set(0.8, 0.7, 1.4);
      group.add(body);
      const neck = mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.3, 5), pink, 0, -0.95, 0.12);
      neck.rotation.x = 0.4;
      group.add(neck);
      group.add(mesh(new THREE.SphereGeometry(0.05, 8, 6), pink, 0, -1.08, 0.18));
      group.add(mesh(new THREE.ConeGeometry(0.02, 0.07, 4), lambert(0x222222), 0, -1.12, 0.23));
      tip.set(0, -1.08, 0.18);
      break;
    }
    default: {
      const shaft = mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.0, 5), lambert(0xd9dde5), 0, -0.5, 0);
      group.add(shaft);
      group.add(mesh(new THREE.BoxGeometry(0.09, 0.08, 0.22), headMat, 0, -1.0, 0.08));
      break;
    }
  }
  return { group, tip };
}

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d') as CanvasRenderingContext2D];
}

function toTexture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Streifen quer (horizontal = false: senkrecht zum Umfang) oder schräg. */
function stripeTexture(colors: string[], count: number, diagonal: boolean): THREE.CanvasTexture {
  const [c, g] = canvas(128);
  const band = 128 / count;
  for (let i = 0; i < count + 2; i++) {
    g.fillStyle = colors[i % colors.length];
    if (diagonal) {
      g.beginPath();
      g.moveTo(i * band - band, 0);
      g.lineTo(i * band, 0);
      g.lineTo(i * band - 128, 128);
      g.lineTo(i * band - band - 128, 128);
      g.closePath();
      g.fill();
      g.beginPath();
      g.moveTo(i * band - band + 128, 0);
      g.lineTo(i * band + 128, 0);
      g.lineTo(i * band, 128);
      g.lineTo(i * band - band, 128);
      g.closePath();
      g.fill();
    } else {
      g.fillRect(0, i * band, 128, band);
    }
  }
  return toTexture(c);
}

function patternTexture(base: string, draw: (g: CanvasRenderingContext2D, size: number) => void): THREE.CanvasTexture {
  const [c, g] = canvas(128);
  g.fillStyle = base;
  g.fillRect(0, 0, 128, 128);
  draw(g, 128);
  return toTexture(c);
}
