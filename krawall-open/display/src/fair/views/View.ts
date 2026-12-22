// Grundlage aller Ansichten: Figuren, Kacheln und Anzeigen. Eine Ansicht liest nur den Zustand des Spiels –
// darum sieht es auf dem Hauptbildschirm und bei Freunden zu Hause gleich aus.

import * as THREE from 'three';
import { FAIR_COLORS, FAIR_SVG } from '@krawall/shared';
import type { FairFx, FairPlayer, PlayerId } from '@krawall/shared';
import { Figure } from '../stage/Figure';
import { tileRects } from '../stage/Stage';
import type { Stage, Tile } from '../stage/Stage';

export function node<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement | null, text?: string): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  parent?.appendChild(n);
  return n;
}

export function symbolSvg(color: number): string {
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${FAIR_SVG[FAIR_COLORS[color].symbol]}"/></svg>`;
}

/** Schildchen mit Farbe, Symbol, Name und Wert. */
export function chip(p: FairPlayer, value = ''): HTMLDivElement {
  const c = node('div', 'f-chip');
  c.style.setProperty('--c', FAIR_COLORS[p.color].hex);
  c.innerHTML = symbolSvg(p.color);
  node('span', '', c, p.name);
  node('b', '', c, value);
  return c;
}

export interface ViewInit {
  stage: Stage;
  players: FairPlayer[];
  /** Wer vor diesem Bildschirm sitzt. Leer: nur zuschauen. */
  local: PlayerId[];
  hud: HTMLElement;
}

export abstract class View<S> {
  readonly group = new THREE.Group();
  protected readonly stage: Stage;
  protected readonly players = new Map<PlayerId, FairPlayer>();
  protected readonly local: PlayerId[];
  protected readonly hud: HTMLElement;
  protected readonly figures = new Map<PlayerId, Figure>();
  private readonly chips = new Map<PlayerId, HTMLElement>();
  private board: HTMLElement | null = null;
  private tileNodes: HTMLElement[] = [];
  private readonly onResize = () => this.placeTiles();
  /** Nahaufnahme der Zeitlupe am Ende. */
  ended = false;

  constructor(init: ViewInit) {
    this.stage = init.stage;
    this.local = init.local;
    this.hud = init.hud;
    for (const p of init.players) this.players.set(p.id, p);
    this.stage.scene.add(this.group);
    window.addEventListener('resize', this.onResize);
  }

  abstract update(s: S, fx: FairFx[], dt: number, time: number): void;
  abstract tiles(): Tile[];

  protected hex(id: PlayerId | undefined): string {
    const p = id ? this.players.get(id) : undefined;
    return p ? FAIR_COLORS[p.color].hex : '#ffffff';
  }

  protected name(id: PlayerId | undefined): string {
    return (id && this.players.get(id)?.name) || '';
  }

  protected figure(id: PlayerId, size = 1.2): Figure {
    const f = new Figure(this.stage, this.players.get(id)!, size);
    this.figures.set(id, f);
    this.group.add(f.root);
    return f;
  }

  /** Wem gehören die Kacheln? Ohne Leute vor diesem Bildschirm: dem, der gerade vorn liegt. */
  protected owners(fallback: PlayerId): PlayerId[] {
    const here = this.local.filter((id) => this.players.has(id)).slice(0, 4);
    return here.length > 0 ? here : [fallback];
  }

  /** Leiste mit allen Spielern und ihren Punkten. */
  protected score(values: { id: PlayerId; text: string; off?: boolean }[]): void {
    this.board ??= node('div', 'f-board', this.hud);
    for (const v of values) {
      const p = this.players.get(v.id);
      if (!p) continue;
      let c = this.chips.get(v.id);
      if (!c) {
        c = chip(p);
        this.chips.set(v.id, c);
        this.board.appendChild(c);
      }
      const b = c.querySelector('b')!;
      if (b.textContent !== v.text) {
        b.textContent = v.text;
        c.classList.remove('pop');
        void c.offsetWidth;
        c.classList.add('pop');
      }
      c.classList.toggle('off', v.off ?? false);
    }
  }

  /** HTML-Rahmen je Kachel, für Fadenkreuz, Platz, Munition … */
  protected tileHud(n: number): HTMLElement[] {
    if (this.tileNodes.length !== n) {
      this.tileNodes.forEach((t) => t.remove());
      this.tileNodes = [...Array(n)].map(() => node('div', 'f-tile', this.hud));
      this.placeTiles();
    }
    return this.tileNodes;
  }

  private placeTiles(): void {
    const rects = tileRects(this.tileNodes.length, window.innerWidth, window.innerHeight);
    this.tileNodes.forEach((t, i) => {
      const q = rects[i];
      t.classList.toggle('rechts', q.x > 0);
      Object.assign(t.style, { left: `${q.x}px`, top: `${q.y}px`, width: `${q.w}px`, height: `${q.h}px` });
      t.style.setProperty('--u', `${Math.min(q.w * 0.62, q.h) / 100}px`);
    });
  }

  dispose(): void {
    window.removeEventListener('resize', this.onResize);
    this.stage.tags.clear();
    for (const f of this.figures.values()) f.dispose();
    this.stage.remove(this.group);
    this.hud.textContent = '';
  }
}

/** Setzt Text nur, wenn er sich geändert hat (sonst rechnet der Browser unnötig neu). */
export function setText(n: HTMLElement, text: string): void {
  if (n.textContent !== text) n.textContent = text;
}

export const damp = (a: number, b: number, k: number, dt: number): number => a + (b - a) * (1 - Math.exp(-k * dt));
