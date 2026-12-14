// Renderer, Szene und Licht. Zeichnet eine Kachel pro Kamera (Viewport/Scissor in einem Renderer).

import * as THREE from 'three';
import { viewLayout } from './layout';
import type { ViewRect } from './layout';
import { SKY_COLOR, SUN_DIR } from './palette';
import { Sky } from './Sky';

export interface StageView {
  camera: THREE.PerspectiveCamera;
  /** Wird direkt vor dem Zeichnen der Kachel aufgerufen (z. B. Sichtbarkeit pro Betrachter). */
  prepare?: () => void;
  /** Punkt, dem die Schattenkarte in dieser Kachel folgt (der Spieler der Kachel). */
  focus?: () => { x: number; y: number; z: number };
}

/**
 * Echte Schatten kosten pro Kachel einen zusätzlichen Durchgang über die ganze Szene.
 * Bis zu dieser Kachelzahl gibt es sie, darüber nur noch Schatten-Kleckse unter Golfern und Bällen.
 */
export const MAX_SHADOW_VIEWS = 2;

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly sun: THREE.DirectionalLight;
  readonly sky = new Sky();
  views: StageView[] = [];
  /** Aktuelle Kachel-Aufteilung, für das HUD. */
  rects: ViewRect[] = [];
  private width = 1;
  private height = 1;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    // Die Schattenkarte wird einmal pro Frame berechnet, nicht einmal pro Kachel.
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.setScissorTest(true);

    this.renderer.setClearColor(SKY_COLOR);
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.scene.fog = new THREE.Fog(SKY_COLOR, 170, 950);
    this.scene.add(this.sky.root);

    this.scene.add(new THREE.HemisphereLight(0xd8f0ff, 0x5a8a3c, 1.35));
    this.sun = new THREE.DirectionalLight(0xffeccc, 2.7);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -55;
    sc.right = sc.top = 55;
    sc.near = 1;
    sc.far = 260;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.04;
    this.scene.add(this.sun, this.sun.target);

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  /** Einstellung "Schatten" (Lobby-Option bzw. Taste M). Ob sie wirklich gezeichnet werden, sagt `realShadows`. */
  shadows = true;

  /** Werden gerade echte Schatten gezeichnet? Sonst zeichnet das Spiel Schatten-Kleckse. */
  get realShadows(): boolean {
    return this.shadows && this.views.length <= MAX_SHADOW_VIEWS;
  }

  /** Die Schattenkarte folgt einem Punkt (dem Spieler der Kachel). */
  focusShadow(x: number, y: number, z: number): void {
    this.sun.target.position.set(x, y, z);
    this.sun.position.set(x + SUN_DIR.x, y + SUN_DIR.y, z + SUN_DIR.z);
  }

  resize(): void {
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.renderer.setSize(this.width, this.height, false);
  }

  render(): void {
    const rects = (this.rects = viewLayout(this.views.length));
    const real = this.realShadows;
    if (this.sun.castShadow !== real) this.sun.castShadow = real;
    // Ganzes Bild leeren: Eine freie Kachel (3, 5, 7 Spieler) zeigt sonst das Bild von vorhin.
    this.renderer.setViewport(0, 0, this.width, this.height);
    this.renderer.setScissor(0, 0, this.width, this.height);
    this.renderer.clear();
    for (let i = 0; i < this.views.length; i++) {
      const view = this.views[i];
      const r = rects[i];
      if (real) {
        // Die Schattenkarte deckt nur die Umgebung eines Spielers ab: pro Kachel neu ausrichten.
        const f = view.focus?.();
        if (f) this.focusShadow(f.x, f.y, f.z);
        this.sun.updateMatrixWorld();
        this.sun.target.updateMatrixWorld();
        this.renderer.shadowMap.needsUpdate = true;
      }
      const w = Math.round(r.w * this.width);
      const h = Math.round(r.h * this.height);
      const x = Math.round(r.x * this.width);
      // WebGL zählt y von unten.
      const y = this.height - Math.round(r.y * this.height) - h;
      this.renderer.setViewport(x, y, w, h);
      this.renderer.setScissor(x, y, w, h);
      view.camera.aspect = w / h;
      view.camera.updateProjectionMatrix();
      view.prepare?.();
      this.renderer.render(this.scene, view.camera);
    }
  }
}
