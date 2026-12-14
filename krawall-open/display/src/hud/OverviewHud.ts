// HUD der Übersichtskamera: Statt einer Kachel pro Spieler gibt es ein Namensschild über jedem Golfer
// (mit Power-Leiste beim Aufladen und Hinweisen wie Stun oder Lock-on) und unten eine Leiste mit einer
// kleinen Karte pro Spieler (Punkte, Schläge, Distanz, Items).

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent: HTMLElement, text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  parent.appendChild(node);
  return node;
}

export interface OverviewPlayer {
  id: string;
  name: string;
  colorHex: string;
  teamHex: string | null;
  /** Bildschirmposition über dem Kopf (Anteile 0..1) oder null (nicht im Bild). */
  screen: { x: number; y: number } | null;
  /** 0..1.1 beim Aufladen, sonst null. */
  charge: number | null;
  /** Kurzer Zustand für das Schild ("💫 2,1 s", "⚠ Suchdackel!", "🏁 1."). */
  status: string;
  alert: boolean;
  hidden: boolean;
  points: number;
  strokes: number;
  dist: number;
  items: string[];
  finished: boolean;
}

interface Nodes {
  label: HTMLDivElement;
  labelName: HTMLSpanElement;
  labelStatus: HTMLSpanElement;
  bar: HTMLDivElement;
  fill: HTMLDivElement;
  card: HTMLDivElement;
  cardName: HTMLSpanElement;
  cardInfo: HTMLSpanElement;
  cardItems: HTMLSpanElement;
  cardPoints: HTMLSpanElement;
  key: string;
}

export class OverviewHud {
  readonly root: HTMLDivElement;
  private readonly labels: HTMLDivElement;
  private readonly strip: HTMLDivElement;
  private readonly nodes = new Map<string, Nodes>();

  constructor(parent: HTMLElement) {
    this.root = el('div', 'overview hidden', parent);
    this.labels = el('div', 'ov-labels', this.root);
    this.strip = el('div', 'ov-strip', this.root);
  }

  setVisible(visible: boolean): void {
    this.root.classList.toggle('hidden', !visible);
  }

  clear(): void {
    this.nodes.clear();
    this.labels.textContent = '';
    this.strip.textContent = '';
  }

  update(players: readonly OverviewPlayer[]): void {
    const seen = new Set<string>();
    const lift = stackLabels(players);
    for (const p of players) {
      seen.add(p.id);
      let n = this.nodes.get(p.id);
      if (!n) n = this.create(p);
      const visible = p.screen !== null && !p.hidden;
      n.label.style.display = visible ? '' : 'none';
      if (visible && p.screen) {
        n.label.style.left = `${p.screen.x * 100}%`;
        n.label.style.top = `${(p.screen.y - (lift.get(p.id) ?? 0)) * 100}%`;
      }
      n.label.classList.toggle('alert', p.alert);
      if (n.labelStatus.textContent !== p.status) n.labelStatus.textContent = p.status;
      n.bar.style.display = p.charge === null ? 'none' : '';
      if (p.charge !== null) {
        n.fill.style.width = `${Math.min(100, (p.charge / 1.1) * 100)}%`;
        n.fill.classList.toggle('over', p.charge > 1);
      }
      const key = `${p.points}|${p.strokes}|${p.dist}|${p.items.join('')}|${p.finished}`;
      if (key !== n.key) {
        n.key = key;
        n.cardPoints.textContent = `${p.points} P`;
        n.cardInfo.textContent = p.finished ? `🏁 ${p.strokes} Schläge` : `${p.strokes} Schl. · ${p.dist} m`;
        n.cardItems.textContent = p.items.join(' ');
        n.card.classList.toggle('done', p.finished);
      }
    }
    for (const [id, n] of this.nodes) {
      if (seen.has(id)) continue;
      n.label.remove();
      n.card.remove();
      this.nodes.delete(id);
    }
  }

  private create(p: OverviewPlayer): Nodes {
    const label = el('div', 'ov-label', this.labels);
    label.style.setProperty('--player', p.colorHex);
    if (p.teamHex) label.style.setProperty('--team', p.teamHex);
    const labelName = el('span', 'ov-name', label);
    labelName.textContent = p.name; // Name vom Handy: nur als Text
    const labelStatus = el('span', 'ov-status', label);
    const bar = el('div', 'ov-bar', label);
    const fill = el('div', 'ov-fill', bar);
    const card = el('div', 'ov-card', this.strip);
    card.style.setProperty('--player', p.colorHex);
    if (p.teamHex) card.style.setProperty('--team', p.teamHex);
    const cardName = el('span', 'ov-card-name', card);
    cardName.textContent = p.name;
    const cardPoints = el('span', 'ov-card-points', card);
    const cardInfo = el('span', 'ov-card-info', card);
    const cardItems = el('span', 'ov-card-items', card);
    const nodes: Nodes = { label, labelName, labelStatus, bar, fill, card, cardName, cardInfo, cardItems, cardPoints, key: '' };
    this.nodes.set(p.id, nodes);
    return nodes;
  }
}

/** Schilder, die sich überdecken würden (alle am Abschlag), übereinander stapeln: Anteil der Bildhöhe nach oben. */
function stackLabels(players: readonly OverviewPlayer[]): Map<string, number> {
  const ROW = 0.042;
  const WIDTH = 0.09;
  const placed: { x: number; y: number }[] = [];
  const lift = new Map<string, number>();
  const visible = players.filter((p) => p.screen && !p.hidden).sort((a, b) => b.screen!.y - a.screen!.y);
  for (const p of visible) {
    const x = p.screen!.x;
    let y = p.screen!.y;
    while (placed.some((q) => Math.abs(q.x - x) < WIDTH && Math.abs(q.y - y) < ROW)) y -= ROW;
    placed.push({ x, y });
    lift.set(p.id, p.screen!.y - y);
  }
  return lift;
}
