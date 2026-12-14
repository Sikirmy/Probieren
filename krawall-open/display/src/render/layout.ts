// Adaptiver Splitscreen: Aufteilung des Bildschirms in Kacheln (Anteile 0..1, Ursprung oben links).

export interface ViewRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function grid(count: number): { n: number; cols: number; rows: number } {
  const n = Math.max(1, Math.min(8, count));
  return { n, cols: n === 1 ? 1 : n <= 4 ? 2 : n <= 6 ? 3 : 4, rows: n <= 2 ? 1 : 2 };
}

function cell(index: number, cols: number, rows: number): ViewRect {
  return { x: (index % cols) / cols, y: Math.floor(index / cols) / rows, w: 1 / cols, h: 1 / rows };
}

/** 1 = Vollbild, 2 = nebeneinander, 3–4 = 2x2, 5–6 = 3x2, 7–8 = 4x2. */
export function viewLayout(count: number): ViewRect[] {
  const { n, cols, rows } = grid(count);
  const rects: ViewRect[] = [];
  for (let i = 0; i < n; i++) rects.push(cell(i, cols, rows));
  return rects;
}

/** Bei 3, 5 und 7 Spielern bleibt die letzte Kachel frei – dort steht die Rangliste. */
export function spareRect(count: number): ViewRect | null {
  const { n, cols, rows } = grid(count);
  return n < cols * rows ? cell(n, cols, rows) : null;
}
