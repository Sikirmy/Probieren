// Kleine Helfer für die Handy-Oberfläche.

import { FAIR_COLORS, FAIR_SVG } from '@krawall/shared';

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement | null, text = ''): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  parent?.appendChild(n);
  return n;
}

export function btn(parent: HTMLElement, cls: string, text: string, run?: () => void): HTMLButtonElement {
  const b = el('button', cls, parent, text);
  b.type = 'button';
  if (run) b.addEventListener('click', run);
  return b;
}

export const symbol = (color: number) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${FAIR_SVG[FAIR_COLORS[color].symbol]}"/></svg>`;

export function text(n: HTMLElement, value: string): void {
  if (n.textContent !== value) n.textContent = value;
}
