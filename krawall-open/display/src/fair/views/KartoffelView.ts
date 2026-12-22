// Heisse Kartoffel: eine riesige Bratpfanne über dem Lagerfeuer. Der Rand glüht und kriecht nach innen.

import * as THREE from 'three';
import type { FairFx, PlayerId } from '@krawall/shared';
import { MILLS, PAN } from '../games/kartoffel';
import type { PotatoState } from '../games/kartoffel';
import { bake, box, horizon, island, painted, ring } from '../stage/build';
import { crowd, placeTribune, tribune } from '../stage/crowd';
import { flowers, meadow, water } from '../stage/nature';
import { NOISE, clock } from '../stage/surface';
import type { Tile } from '../stage/Stage';
import { act } from './act';
import { View, damp, node, setText } from './View';
import type { ViewInit } from './View';

const LOW = -3.6;
const RIMW = PAN + 1.25;

export class KartoffelView extends View<PotatoState> {
  private readonly cam = new THREE.PerspectiveCamera(35, 1, 0.1, 400);
  private readonly banner = node('div', 'f-ruf', this.hud);
  private readonly heat: THREE.Mesh<THREE.CircleGeometry, THREE.ShaderMaterial>;
  private readonly flames: THREE.Mesh[] = [];
  private readonly potatoes = new Map<number, { o: THREE.Group; skin: THREE.MeshStandardMaterial; at: THREE.Vector3; beat: number }>();
  private readonly rolls = new Map<number, THREE.Object3D>();
  private readonly rings = new Map<PlayerId, THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>>();
  private readonly arrow: THREE.Mesh[] = [];
  private word = 0;
  private bout = 0;

  constructor(init: ViewInit) {
    super(init);
    this.stage.mood({ top: '#3b6fb8', mid: '#f0a27c', low: '#ffd9a0', sun: '#ffc98a', sunPower: 3.3, sunFrom: [-9, 13, 9], ground: '#c8703c', fog: ['#f3c9a2', 45, 170] });
    this.stage.shadowArea(13);
    const land = island(20, 17, '#86b552', '#b9825a', 10, 12);
    land.position.y = LOW;
    const sea = water(new THREE.CircleGeometry(170, 48).rotateX(-Math.PI / 2), { deep: '#2a6f9c', light: '#f0a98c' });
    sea.position.y = -11;
    this.group.add(land, sea, horizon(this.stage, 56, -3));
    // Die Pfanne: Eisen, innen glatt, mit Stiel und Ausguss
    const wall = [[0, -0.5], [PAN + 0.5, -0.5], [PAN + 1.2, 0.05], [RIMW, 0.28], [RIMW + 0.55, 0.3], [RIMW + 0.55, 0.12], [PAN + 1.5, -0.3], [PAN + 0.7, -0.9], [0, -0.9]].map(([x, y]) => new THREE.Vector2(x, y));
    const pan = painted(new THREE.LatheGeometry(wall, 72), '#4d4750', { finish: 'metall' });
    (pan.material as THREE.Material).side = THREE.DoubleSide;
    const floor = painted(new THREE.CircleGeometry(PAN + 1.1, 72).rotateX(-Math.PI / 2), '#5b5560', { finish: 'metall' });
    const inner = painted(new THREE.CircleGeometry(PAN, 72).rotateX(-Math.PI / 2), '#6d6570');
    inner.position.y = 0.004;
    this.group.add(pan, floor, inner);
    const grooves = new THREE.Group();
    for (const r of [2.2, 4.4, 6.6]) {
      const q = ring(r - 0.05, r + 0.05, '#4a434d', 0.8);
      q.position.y = 0.012;
      grooves.add(q);
    }
    this.group.add(grooves);
    this.heat = new THREE.Mesh(
      new THREE.CircleGeometry(PAN + 1, 72).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, toneMapped: false, uniforms: { r: { value: PAN }, zeit: clock },
        vertexShader: 'varying vec3 w;void main(){w=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: `varying vec3 w;uniform float r,zeit;${NOISE}
          void main(){float d=length(w.xz),n=noise3(vec3(w.x*1.1,w.z*1.1,zeit*.9)),e=noise3(vec3(w.x*3.,w.z*3.,-zeit*1.6));
          float in1=smoothstep(r-.25,r+.35,d+(n-.5)*.35);
          vec3 c=mix(vec3(.75,.07,.02),vec3(1.,.42,.06),smoothstep(.3,.8,n*.6+e*.4)); c=mix(c,vec3(1.,.85,.35),smoothstep(.16,.0,abs(d-r-.12))*(.6+.4*sin(zeit*7.)));
          gl_FragColor=vec4(c,in1*.9);}`,
      }),
    );
    this.heat.position.y = 0.02;
    this.heat.userData.own = true;
    this.group.add(this.heat);
    this.build();
    for (const id of this.players.keys()) {
      this.figure(id, 1.42).tag(true, true, 0.9);
      const r = ring(0.62, 0.82, this.hex(id), 0.85);
      this.rings.set(id, r);
      this.group.add(r);
    }
  }

  private build(): void {
    const g = new THREE.Group();
    // Stiel nach rechts hinten
    const handle = new THREE.Group();
    handle.add(box(6.4, 0.34, 1.5, '#4d4750', 13.4, 0.2, 0), painted(new THREE.CapsuleGeometry(0.85, 4.4, 8, 18).rotateZ(Math.PI / 2).scale(1, 0.5, 1), '#a5603a').translateX(17.6).translateY(0.3));
    handle.rotation.y = 0.55;
    g.add(handle);
    // Feuerstelle: Steine und Scheite
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const s = painted(new THREE.DodecahedronGeometry(1.1 + (i % 3) * 0.2, 0), i % 2 ? '#a39382' : '#8c7c6e');
      s.position.set(Math.sin(a) * 9.8, LOW + 0.5, Math.cos(a) * 9.8);
      s.rotation.set(i, i * 2, 0);
      g.add(s);
      if (i % 2) continue;
      const log = painted(new THREE.CylinderGeometry(0.42, 0.42, 5, 12).rotateZ(Math.PI / 2), '#7a4a33');
      log.position.set(Math.sin(a) * 7.4, LOW + 0.7, Math.cos(a) * 7.4);
      log.rotation.set(0.25, a + Math.PI / 2, 0.2);
      g.add(log);
    }
    // Pfeffermühlen
    const mill = [[0, 0], [0.62, 0], [0.62, 0.2], [0.46, 0.5], [0.56, 0.95], [0.4, 1.35], [0.5, 1.6], [0.5, 1.75], [0.3, 1.8], [0.46, 2.05], [0.36, 2.35], [0, 2.45]].map(([x, y]) => new THREE.Vector2(x, y));
    MILLS.forEach((m, i) => {
      const q = painted(new THREE.LatheGeometry(mill, 28), ['#9a5a36', '#e9c48c', '#5d4436'][i]);
      q.position.set(m.x, 0, m.z);
      const knob = painted(new THREE.SphereGeometry(0.17, 16, 12), '#d9a53a', { finish: 'metall' });
      knob.position.set(m.x, 2.55, m.z);
      g.add(q, knob);
    });
    const t = tribune(8, 5, 6, 0.9);
    const spots = [[0, -14.4, 0], [-10.4, -11.8, 0.55]].flatMap(([x, z, r]) => placeTribune(g, { wood: t.wood.clone(), spots: t.spots }, x, LOW, z, r));
    this.group.add(bake(g), crowd(spots));
    // Flammen lecken am Pfannenboden hoch
    const flame = new THREE.ConeGeometry(0.75, 3, 9, 4);
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2;
      const m = new THREE.Mesh(flame, new THREE.MeshBasicMaterial({ color: ['#ff7a1f', '#ffb52e', '#ff4d1a'][i % 3], transparent: true, opacity: 0.85, toneMapped: false }));
      m.position.set(Math.sin(a) * 9.2, LOW + 1.7, Math.cos(a) * 9.2);
      m.userData.own = true;
      this.flames.push(m);
      this.group.add(m);
    }
    this.group.add(
      this.stage.many('baum', [{ x: 9.5, y: LOW, z: -12, s: 1.8 }, { x: -16.4, y: LOW, z: -5, s: 1.7, r: 1 }, { x: 16.4, y: LOW, z: 4.4, s: 1.4 }]),
      this.stage.many('baum_rosa', [{ x: 6.2, y: LOW, z: -14, s: 1.6 }, { x: -16.8, y: LOW, z: 3, s: 1.6 }]),
      this.stage.many('heuballen', [{ x: -13.6, y: LOW, z: 7.4, s: 1.4, r: 0.4 }, { x: 13.4, y: LOW, z: 8, s: 1.4, r: 2 }]),
    );
    const free = (x: number, z: number) => (Math.hypot(x, z) > 11.4 && (x / 19) ** 2 + (z / 16) ** 2 < 1 ? LOW : false);
    this.group.add(meadow(1100, -19, -16, 19, 16, free));
    this.group.add(flowers([...Array(80)].map((_, i) => ({ x: Math.sin(i * 2.4) * (12 + (i % 6)), y: LOW, z: Math.cos(i * 2.4) * (12 + (i % 4)) })).filter((q) => free(q.x, q.z) !== false)));
  }

  private potato(n: number) {
    const geo = new THREE.SphereGeometry(0.5, 28, 20);
    const pos = geo.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
      const k = 1 + 0.09 * Math.sin(x * 9 + y * 5) * Math.cos(z * 8 - y * 6);
      pos.setXYZ(i, x * k * 1.32, y * k * 0.92, z * k);
    }
    geo.computeVertexNormals();
    const skin = new THREE.MeshStandardMaterial({ color: '#c78a45', roughness: 0.75, emissive: '#ff3a10', emissiveIntensity: 0 });
    const m = new THREE.Mesh(geo, skin);
    m.castShadow = true;
    m.userData.own = true;
    const o = new THREE.Group();
    o.add(m);
    for (const [x, y, z] of [[0.36, 0.2, 0.36], [-0.3, 0.3, 0.32], [0.05, -0.1, 0.5], [-0.5, -0.08, 0.26], [0.2, 0.36, -0.3]]) {
      const e = painted(new THREE.SphereGeometry(0.055, 8, 6), '#7d5227', { shadow: false });
      e.position.set(x, y, z);
      o.add(e);
    }
    const q = { o, skin, at: new THREE.Vector3(NaN, 0, 0), beat: 0 };
    this.group.add(o);
    this.potatoes.set(n, q);
    // Grosser Pfeil: Der hat sie!
    if (this.arrow.length < 2) {
      const a = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.6, 4).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: '#ff4a2a', toneMapped: false }));
      a.userData.own = true;
      this.arrow.push(a);
      this.group.add(a);
    }
    return q;
  }

  update(s: PotatoState, fx: FairFx[], dt: number, time: number): void {
    if (s.bout !== this.bout) {
      this.bout = s.bout;
      this.shout(s.bouts > 1 ? `Runde ${s.bout} von ${s.bouts}` : 'Wer hält durch?', 1.2);
    }
    this.heat.material.uniforms.r.value = damp(this.heat.material.uniforms.r.value, s.r, 5, dt);
    for (const p of s.p) {
      const f = this.figures.get(p.id);
      if (!f) continue;
      act(f, p, dt, time, { win: s.winner === p.id, floor: p.out ? 0.3 : 0 });
      const r = this.rings.get(p.id)!;
      r.visible = !p.out;
      r.position.set(p.x, 0.035, p.z);
      r.material.color.set(p.hot && Math.sin(time * 16) > 0 ? '#ff4a2a' : this.hex(p.id));
      if (p.out) {
        // Verkohlt und beleidigt auf dem Rand
        if (Math.random() < dt * 5) this.stage.fx.burst({ x: p.x, y: p.y + 1.9, z: p.z }, ['#6b6470', '#8d8590'], { n: 1, speed: 0.4, up: 1.6, g: -0.6, size: 0.16, life: 1.1 });
      } else if (p.hot && p.hit <= 0) {
        f.arm('L', [0.35, 1, 0.25], 1);
        f.arm('R', [-0.35, 1, 0.25], 1);
        f.mouth(true);
      }
      if (p.dash > 0 && Math.random() < dt * 30) this.stage.fx.puff({ x: p.x, y: 0.1, z: p.z }, 1);
    }
    for (const [n, q] of this.potatoes) {
      if (s.k.some((k) => k.n === n)) continue;
      this.potatoes.delete(n);
      this.stage.remove(q.o);
      this.group.remove(q.o);
    }
    this.arrow.forEach((a) => (a.visible = false));
    s.k.forEach((k, i) => {
      const p = s.p.find((o) => o.hot === k.n);
      if (!p) return;
      const q = this.potatoes.get(k.n) ?? this.potato(k.n);
      const to = new THREE.Vector3(p.x, p.y + 3.35, p.z);
      if (Number.isNaN(q.at.x)) q.at.copy(to);
      // Beim Weitergeben fliegt sie im Bogen hinüber.
      q.at.lerp(to, 1 - Math.exp(-13 * dt));
      q.beat += dt * (3 + k.heat ** 2 * 26);
      const pulse = 0.5 + 0.5 * Math.sin(q.beat * 2);
      q.o.position.copy(q.at);
      q.o.position.y += Math.min(1.4, q.at.distanceTo(to) * 0.35);
      q.o.position.x += Math.sin(time * 70) * 0.05 * k.heat ** 2;
      q.o.rotation.set(Math.sin(time * 3) * 0.2, time * 1.5, Math.cos(time * 2.6) * 0.2);
      q.o.scale.setScalar(1.15 + k.heat * 0.55 + pulse * 0.16 * k.heat);
      q.skin.emissiveIntensity = k.heat * 0.5 + pulse * k.heat * 1.5;
      if (Math.random() < dt * (4 + k.heat * 26)) this.stage.fx.burst(q.o.position, k.heat > 0.6 ? ['#ffb52e', '#ff5a1f', '#ffffff'] : ['#fff6e4'], { n: 1, speed: 1.2, up: 2, g: k.heat > 0.6 ? 3 : -0.5, size: 0.12, life: 0.6 });
      const a = this.arrow[i];
      if (a) {
        a.visible = true;
        a.position.set(q.at.x, q.at.y + 1.35 + Math.sin(time * 9) * 0.14, q.at.z);
        a.rotation.y = time * 3;
      }
    });
    for (const [n, o] of this.rolls) {
      if (s.d.some((d) => d.n === n)) continue;
      this.rolls.delete(n);
      this.group.remove(o);
    }
    for (const d of s.d) {
      let o = this.rolls.get(d.n);
      if (!o) {
        o = this.stage.prop('knoedel');
        o.scale.setScalar(1.9);
        this.rolls.set(d.n, o);
        this.group.add(o);
      }
      o.position.set(d.x, 0.05, d.z);
      o.rotation.y = Math.atan2(d.vx, d.vz);
      o.rotation.x += dt * 13;
    }
    this.flames.forEach((m, i) => {
      const k = 0.7 + 0.35 * Math.sin(time * (7 + (i % 4)) + i * 2) + 0.2 * Math.sin(time * 13 + i);
      m.scale.set(0.8 + k * 0.25, k, 0.8 + k * 0.25);
      m.position.y = LOW + 0.3 + 1.5 * k;
    });
    for (const e of fx) this.event(e);
    this.word -= dt;
    this.banner.classList.toggle('an', this.word > 0);
    this.score(s.p.map((p) => ({ id: p.id, text: String(p.pts), off: p.out })));
    const wide = Math.max(1, 1.55 / this.cam.aspect);
    this.cam.position.set(Math.sin(time * 0.12) * 1, 18.6 * wide, 20.4 * wide);
    this.cam.lookAt(0, 0.1, 0.7);
  }

  private shout(text: string, seconds = 1.3): void {
    setText(this.banner, text);
    this.word = seconds;
  }

  private event(e: FairFx): void {
    const at = { x: e.x ?? 0, y: e.y ?? 0, z: e.z ?? 0 };
    const { fx } = this.stage;
    switch (e.k) {
      case 'heiss':
        this.shout(`${this.name(e.id)} hat die Kartoffel!`, 1.5);
        break;
      case 'gegeben':
        fx.word('DA, FÜR DICH!', { ...at, y: 4.4 }, '#ffb928', 0.05, 0.8);
        fx.burst(at, ['#ffb928', '#ff5a1f'], { n: 14, speed: 3.5, size: 0.11 });
        break;
      case 'autsch':
        fx.word('AUTSCH!', { ...at, y: 3 }, '#ff7a4a', 0.055, 0.8);
        fx.burst(at, ['#ff7a1f', '#ffd35a', '#6b6470'], { n: 16, speed: 3, up: 4, size: 0.13 });
        break;
      case 'peng':
        fx.word('PENG!', { ...at, y: 3.4 }, '#ff4a2a', 0.11, 1.1);
        fx.burst(at, ['#ffe9a8', '#ffb52e', '#ff5a1f', '#c78a45'], { n: 70, speed: 9, up: 5, size: 0.2, life: 1.3 });
        fx.burst(at, ['#6b6470', '#8d8590'], { n: 24, speed: 3, up: 3, g: -0.4, size: 0.4, life: 1.6 });
        for (let i = 0; i < 9; i++) fx.blob({ x: at.x + (Math.random() - 0.5) * 3.4, y: 0.03, z: at.z + (Math.random() - 0.5) * 3.4 }, '#e8c069', 0.5, 9);
        this.stage.rumble(1.2);
        this.shout(`${this.name(e.id)} ist geplatzt!`, 1.4);
        break;
      case 'bumm':
        fx.burst(at, ['#fff6e4', '#ffb928'], { n: 9, speed: 3.4, size: 0.1 });
        break;
      case 'knoedel':
        fx.word('GEKEGELT!', { ...at, y: 3 }, '#ffffff', 0.05, 0.8);
        fx.burst(at, ['#f3dca4', '#fff6e4'], { n: 18, speed: 4, size: 0.14 });
        break;
      case 'sieg':
        this.shout(`${this.name(e.id)} bleibt übrig!`, 2.2);
        fx.burst({ ...at, y: 3 }, ['#e5402f', '#ffb928', '#2b78d8', '#3f9b3c'], { n: 50, speed: 5, up: 5, g: 5, life: 1.8, size: 0.14 });
        break;
    }
  }

  tiles(): Tile[] {
    return [{ cam: this.cam }];
  }
}

