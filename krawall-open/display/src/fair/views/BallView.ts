// Riesenball: ein kleines Stadion mit Holzbande, Tribünen und einem Ball, der alle überragt.

import * as THREE from 'three';
import type { FairFx, PlayerId } from '@krawall/shared';
import { FIELD } from '../games/ball';
import type { BallState } from '../games/ball';
import { bake, box, horizon, island, painted, ring, tint } from '../stage/build';
import { bunting, crowd, placeTribune, tribune } from '../stage/crowd';
import { flowers, meadow, water } from '../stage/nature';
import { worldMat } from '../stage/racetrack';
import { finish } from '../stage/Stage';
import type { Tile } from '../stage/Stage';
import { TEAMS, act, scarf } from './act';
import { View, damp, node, setText } from './View';
import type { ViewInit } from './View';

/** Rasen in Bahnen mit weissen Linien. */
const turf = () => worldMat(`
  vec2 p=vW.xz; float k=noise3(vec3(p.x*6.,1.,p.y*6.)),g=noise3(vec3(p.x*.3,2.,p.y*.3));
  float bahn=step(.5,fract(p.x/5.2+.25));
  vec3 c=mix(vec3(.20,.42,.07),vec3(.29,.52,.10),bahn)*(.84+.3*k)*(.9+.2*g);
  float aa=fwidth(p.x)+fwidth(p.y); vec3 weiss=vec3(.93,.95,.86)*(.86+.2*k);
  float r=length(p); float l=(1.-smoothstep(.07,.07+aa,abs(p.x)))+(1.-smoothstep(.07,.07+aa,abs(r-2.6)))+(1.-smoothstep(.26,.26+aa,r));
  vec2 q=vec2(${FIELD.x.toFixed(1)}-abs(p.x),abs(p.y)); float box2=max(q.x-3.1,q.y-4.3); l+=1.-smoothstep(.07,.07+aa,abs(box2));
  l+=1.-smoothstep(.07,.07+aa,abs(q.x-.12));
  c=mix(c,weiss,clamp(l,0.,1.)*step(abs(p.x),${(FIELD.x + 0.1).toFixed(2)})*.92);
  diffuseColor.rgb=c;`, 'rasen');

export class BallView extends View<BallState> {
  private readonly cam = new THREE.PerspectiveCamera(33, 1, 0.1, 400);
  private readonly points = node('div', 'f-stand', this.hud);
  private readonly clock = node('div', 'f-uhr neben', this.hud);
  private readonly banner = node('div', 'f-ruf', this.hud);
  private readonly balls = new Map<number, { o: THREE.Group; skin: THREE.Object3D; mark: THREE.Mesh; squash: number }>();
  private readonly rings = new Map<PlayerId, THREE.Mesh>();
  private readonly nets: THREE.Mesh[] = [];
  private readonly shake = [0, 0];
  private word = 0;
  private focus = 0;

  constructor(init: ViewInit) {
    super(init);
    this.stage.mood({ low: '#ffe7bd', ground: '#8fae5a' });
    this.stage.shadowArea(19);
    const land = island(26, 20, '#8cc257', '#b9825a', 11, 9);
    land.position.y = -0.12;
    const sea = water(new THREE.CircleGeometry(170, 48).rotateX(-Math.PI / 2));
    sea.position.y = -9;
    this.group.add(land, sea, horizon(this.stage, 64, 2));
    const grass = new THREE.Mesh(new THREE.PlaneGeometry((FIELD.x + FIELD.deep) * 2, FIELD.z * 2).rotateX(-Math.PI / 2), turf());
    grass.geometry.setAttribute('bahn', new THREE.BufferAttribute(new Float32Array(grass.geometry.getAttribute('position').count * 3), 3));
    grass.receiveShadow = true;
    grass.userData.own = true;
    this.group.add(grass);
    this.build();
    for (const id of this.players.keys()) {
      this.figure(id, 1.42).tag(true, true, 0.85);
      const r = ring(0.62, 0.8, this.hex(id), 0.85);
      this.rings.set(id, r);
      this.group.add(r);
    }
  }

  private build(): void {
    const g = new THREE.Group();
    const { x: X, z: Z, corner: C, goal: W, high: H, deep: D } = FIELD;
    // Bande: Bretter in Rot und Blau auf der jeweiligen Seite, dazwischen Creme
    const post = (x: number, z: number, a: number, len: number, i: number) => {
      const front = z > Z - C && Math.abs(x) < X;
      const h = front ? 0.55 : 1.1;
      const b = box(len, h, 0.22, i % 2 ? '#fff0d2' : x < 0 ? TEAMS[0] : TEAMS[1], x, h / 2, z);
      b.rotation.y = a;
      const cap = box(len + 0.04, 0.12, 0.36, '#9a6542', x, h + 0.04, z);
      cap.rotation.y = a;
      g.add(b, cap);
    };
    const n = 16;
    const len = ((X - C) * 2) / n;
    for (let i = 0; i < n; i++) for (const s of [-1, 1]) post(-(X - C) + len * (i + 0.5), s * (Z + 0.12), 0, len, i);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        for (let i = 0; i < 6; i++) {
          const a = ((i + 0.5) / 6) * (Math.PI / 2);
          const r = C + 0.12;
          post(sx * (X - C + Math.sin(a) * r), sz * (Z - C + Math.cos(a) * r), sx * sz * a, (r * Math.PI) / 12 + 0.03, i);
        }
        const rest = Z - C - W;
        if (rest > 0.05) post(sx * (X + 0.12), sz * (W + rest / 2), Math.PI / 2, rest, 0);
        // Torpfosten und Seiten
        g.add(painted(new THREE.CylinderGeometry(0.19, 0.22, H, 16), '#fff6e4').translateX(sx * X).translateY(H / 2).translateZ(sz * W));
        g.add(painted(new THREE.SphereGeometry(0.34, 16, 12), sx < 0 ? TEAMS[0] : TEAMS[1]).translateX(sx * X).translateY(H + 0.16).translateZ(sz * W));
        g.add(painted(new THREE.CylinderGeometry(0.1, 0.1, 2.2, 10), '#fff6e4').translateX(sx * (X + D)).translateY(1.1).translateZ(sz * W));
      }
      const bar = painted(new THREE.CylinderGeometry(0.18, 0.18, W * 2, 16).rotateX(Math.PI / 2), '#fff6e4');
      bar.position.set(sx * X, H, 0);
      g.add(bar);
      // Netz: ein Gitter aus Linien, das beim Tor ausbeult
      const net = new THREE.PlaneGeometry(1, 1, 18, 10);
      const pos = net.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        const u = pos.getX(i) * 2 * W;
        const v = pos.getY(i) + 0.5;
        // Unten hinten, oben vorn an der Latte
        const bend = v < 0.45 ? 1 : 1 - ((v - 0.45) / 0.55) ** 1.4;
        pos.setXYZ(i, sx * (X + D * bend), v < 0.45 ? (v / 0.45) * 2.2 : 2.2 + ((v - 0.45) / 0.55) * (H - 2.2), u);
      }
      const mesh = new THREE.Mesh(net, new THREE.MeshBasicMaterial({ color: '#fffaf0', wireframe: true, transparent: true, opacity: 0.55 }));
      mesh.userData.own = true;
      mesh.userData.x = sx;
      this.nets.push(mesh);
      this.group.add(mesh);
    }
    // Tribünen hinten und an den Seiten
    const t = tribune(9.4, 5, 4, 0.9);
    const spots = [[-10, -10.2, 0.12], [0, -10.6, 0], [10, -10.2, -0.12]].flatMap(([x, z, r]) => placeTribune(g, { wood: t.wood.clone(), spots: t.spots }, x, 0, z, r));
    const side = tribune(6.4, 4, 9, 0.9);
    for (const s of [-1, 1]) spots.push(...placeTribune(g, { wood: side.wood.clone(), spots: side.spots }, s * 18.6, 0, 0, -s * (Math.PI / 2)));
    for (const s of [-1, 1]) {
      g.add(box(0.26, 8.5, 0.26, '#8a5a3c', s * 16.3, 4.2, -9.2), box(0.26, 8.5, 0.26, '#8a5a3c', s * 5, 4.2, -9.6));
      g.add(bunting(new THREE.Vector3(s * 16.3, 8.2, -9.2), new THREE.Vector3(s * 5, 8.2, -9.6), 1.1));
      const drum = this.stage.prop('trommel');
      drum.position.set(s * 15.6, 0, 6.2);
      drum.rotation.y = -s * 0.7;
      drum.scale.setScalar(1.7);
      this.group.add(drum);
    }
    g.add(bunting(new THREE.Vector3(-5, 8.2, -9.6), new THREE.Vector3(5, 8.2, -9.6), 1.1));
    this.group.add(bake(g), crowd(spots));
    this.group.add(
      this.stage.many('baum', [{ x: -20.5, z: -9, s: 1.8 }, { x: 20.8, z: -8.4, s: 1.7, r: 2 }, { x: -21, z: 7.4, s: 1.5, r: 1 }]),
      this.stage.many('baum_rosa', [{ x: -17, z: -13.4, s: 1.6 }, { x: 16.4, z: -13.8, s: 1.8, r: 2 }, { x: 20.8, z: 8, s: 1.4 }]),
    );
    const free = (x: number, z: number) => (Math.abs(x) > X + D + 0.6 || Math.abs(z) > Z + 0.8) && (x / 25) ** 2 + (z / 19) ** 2 < 1;
    this.group.add(meadow(2200, -25, -19, 25, 19, free));
    this.group.add(flowers([...Array(70)].map((_, i) => ({ x: Math.sin(i * 2.4) * (17.5 + (i % 7) * 0.8), y: 0, z: Math.cos(i * 2.4) * (10 + (i % 5) * 1.2) })).filter((q) => free(q.x, q.z))));
  }

  /** Wasserball mit bunten Segmenten. */
  private newBall(n: number) {
    const geo = new THREE.SphereGeometry(1, 48, 32).toNonIndexed();
    const seg = ['#fff6e4', '#e5402f', '#fff6e4', '#2b78d8', '#fff6e4', '#ffb928'];
    const pos = geo.getAttribute('position');
    const pick: string[] = [];
    for (let i = 0; i < pos.count; i += 3) {
      const [x, y, z] = [0, 1, 2].map((k) => (pos.getComponent(i, k) + pos.getComponent(i + 1, k) + pos.getComponent(i + 2, k)) / 3);
      const c = Math.abs(y) > 0.95 ? '#fff6e4' : seg[Math.floor(((Math.atan2(z, x) + Math.PI) / (Math.PI * 2)) * 6) % 6];
      pick.push(c, c, c);
    }
    let i = 0;
    tint(geo, () => pick[i++]);
    const skin = new THREE.Mesh(geo, finish('ball'));
    skin.material = skin.material.clone();
    Object.assign(skin.material as THREE.MeshStandardMaterial, { roughness: 0.32 });
    skin.castShadow = skin.receiveShadow = true;
    skin.userData.own = true;
    const o = new THREE.Group();
    o.add(skin);
    const mark = ring(0.82, 1, '#ffffff', 0.5);
    this.group.add(o, mark);
    const b = { o, skin, mark, squash: 0 };
    this.balls.set(n, b);
    return b;
  }

  update(s: BallState, fx: FairFx[], dt: number, time: number): void {
    if (!this.points.dataset.los) {
      this.points.dataset.los = '1';
      this.points.style.setProperty('--a', TEAMS[0]);
      this.points.style.setProperty('--b', TEAMS[1]);
      for (const p of s.p) scarf(this.figures.get(p.id)!, p.team);
    }
    for (const p of s.p) {
      const f = this.figures.get(p.id);
      if (!f) continue;
      act(f, p, dt, time, { win: s.phase === 'tor' && s.last?.team === p.team });
      const r = this.rings.get(p.id)!;
      r.position.set(p.x, 0.03, p.z);
      if (p.flat > 0) {
        // Platt wie eine Briefmarke, dann springt man wieder auf.
        const k = p.flat > 0.25 ? 1 : p.flat / 0.25;
        f.body.scale.set(f.size * (1 + 0.45 * k), f.size * (1 - 0.9 * k), f.size * (1 + 0.45 * k));
        f.root.position.y = 0.04;
        f.arm('L', [1, 0, 0.2], 1);
        f.arm('R', [-1, 0, 0.2], 1);
      } else if (p.dash > 0 && Math.random() < dt * 30) this.stage.fx.puff({ x: p.x, y: 0.1, z: p.z }, 1);
    }
    for (const [n, q] of this.balls) {
      if (s.b.some((b) => b.n === n)) continue;
      this.balls.delete(n);
      this.stage.remove(q.o);
      this.stage.remove(q.mark);
      this.group.remove(q.o, q.mark);
    }
    for (const b of s.b) {
      const q = this.balls.get(b.n) ?? this.newBall(b.n);
      q.o.position.set(b.x, b.y, b.z);
      // Rollen: um die Achse quer zur Bewegung
      const v = Math.hypot(b.vx, b.vz);
      if (v > 0.05) q.skin.rotateOnWorldAxis(new THREE.Vector3(b.vz / v, 0, -b.vx / v), (v * dt) / b.r);
      q.squash = damp(q.squash, 0, 9, dt);
      q.o.scale.set(b.r * (1 + q.squash * 0.5), b.r * (1 - q.squash), b.r * (1 + q.squash * 0.5));
      q.mark.visible = b.y > b.r + 0.4;
      q.mark.position.set(b.x, 0.05, b.z);
      q.mark.scale.setScalar(b.r * Math.max(0.35, 1 - b.y * 0.06));
      if (v > 11 && Math.random() < dt * 40) this.stage.fx.burst({ x: b.x, y: b.y, z: b.z }, ['#fff6e4', b.by === null ? '#ffffff' : TEAMS[b.by]], { n: 1, speed: 1, up: 0.5, g: 1, size: 0.18, life: 0.5, spread: 1.6 });
    }
    this.nets.forEach((n, i) => {
      this.shake[i] = damp(this.shake[i], 0, 2.6, dt);
      n.position.x = n.userData.x * Math.abs(Math.sin(time * 13)) * this.shake[i] * 0.7;
      n.scale.y = 1 + Math.sin(time * 17) * this.shake[i] * 0.06;
    });
    for (const e of fx) this.event(e);
    this.word -= dt;
    this.banner.classList.toggle('an', this.word > 0);
    setText(this.points, `${s.score[0]} : ${s.score[1]}`);
    setText(this.clock, s.golden ? 'Nächstes Tor!' : `${Math.ceil(s.left)}`);
    this.clock.classList.toggle('eng', s.golden || s.left < 10);

    // Die Kamera zieht sanft mit dem Ball mit.
    const mid = s.b.length ? s.b.reduce((a, b) => a + b.x, 0) / s.b.length : 0;
    this.focus = damp(this.focus, mid * 0.16, 2, dt);
    const wide = Math.max(1, 1.72 / this.cam.aspect);
    this.cam.position.set(this.focus, 18.6 * wide, 23.6 * wide);
    this.cam.lookAt(this.focus, 0.2, 0.35);
  }

  private shout(text: string, seconds = 1.6): void {
    setText(this.banner, text);
    this.word = seconds;
  }

  private event(e: FairFx): void {
    const at = { x: e.x ?? 0, y: e.y ?? 0, z: e.z ?? 0 };
    const { fx } = this.stage;
    switch (e.k) {
      case 'gong':
        this.shout('Anpfiff!', 0.9);
        break;
      case 'gold':
        this.shout('Das nächste Tor entscheidet!', 2.4);
        break;
      case 'doppelt':
        this.shout('Zweiter Ball!', 2);
        break;
      case 'bumm':
        fx.burst(at, ['#fff6e4', '#ffb928'], { n: 9, speed: 3.4, size: 0.1 });
        break;
      case 'wumms':
        fx.word('WUMMS!', { ...at, y: 3.6 }, '#ffb928', 0.05, 0.55);
        fx.burst(at, ['#ffffff', '#ffb928', this.hex(e.id)], { n: 14, speed: 4.5, size: 0.11 });
        this.stage.rumble(0.25);
        for (const q of this.balls.values()) if (Math.hypot(q.o.position.x - at.x, q.o.position.z - at.z) < 2.4) q.squash = 0.3;
        break;
      case 'ballhops':
        fx.puff({ ...at, y: 0.1 }, Math.min(10, 3 + Math.round((e.v ?? 0) / 2)), 0.26);
        for (const q of this.balls.values()) if (Math.hypot(q.o.position.x - at.x, q.o.position.z - at.z) < 1) q.squash = Math.min(0.3, (e.v ?? 0) * 0.025);
        break;
      case 'platt':
        fx.word('PLATT!', { ...at, y: 2.6 }, '#7fdcff', 0.055, 0.9);
        fx.puff(at, 8, 0.26);
        this.stage.rumble(0.4);
        break;
      case 'tor': {
        const team = e.v ?? 0;
        this.shout(e.id ? `Tor! ${this.name(e.id)}!` : 'Tor!', 2.2);
        this.shake[team === 0 ? 1 : 0] = 1;
        this.stage.rumble(0.9);
        for (const z of [-3, 0, 3]) fx.burst({ x: Math.sign(at.x) * 12, y: 3.4, z }, [TEAMS[team], '#ffffff', '#ffb928'], { n: 34, speed: 6, up: 5, g: 5, life: 1.9, size: 0.14 });
        break;
      }
      case 'plopp':
        fx.puff(at, 5);
        break;
      case 'hopp':
        fx.puff({ ...at, y: 0.1 }, 3);
        break;
    }
  }

  tiles(): Tile[] {
    return [{ cam: this.cam }];
  }
}
