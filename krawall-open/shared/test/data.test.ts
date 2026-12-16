import { describe, expect, it } from 'vitest';
import {
  BALANCING,
  COURSES,
  COURSE_CHOICES,
  TOUR_ID,
  courseHoleIds,
  courseOfHole,
  HOLES,
  ITEMS,
  MAX_PLAYERS,
  SURFACE_TYPES,
  buildTerrain,
  generateScatter,
  itemBoxPositions,
  teePosition,
} from '../src/index';

describe('Balancing', () => {
  it('hat Werte für jeden Untergrund', () => {
    for (const surface of SURFACE_TYPES) expect(BALANCING.surfaces[surface], surface).toBeDefined();
  });

  it('hat fünf Winkelstufen von Putt bis Lob', () => {
    expect(BALANCING.shot.angles.map((a) => a.deg)).toEqual([0, 15, 30, 45, 60]);
  });

  it('vergibt Platzierungspunkte für alle acht Plätze', () => {
    expect(BALANCING.scoring.placement).toHaveLength(MAX_PLAYERS);
  });
});

describe('Items', () => {
  it('enthält 14 Items mit eindeutigen Ids und gültigem Tier', () => {
    expect(ITEMS).toHaveLength(14);
    expect(new Set(ITEMS.map((i) => i.id)).size).toBe(14);
    for (const item of ITEMS) {
      expect(['common', 'rare', 'epic']).toContain(item.tier);
      expect(['angriff', 'schutz', 'bewegung', 'schlag'], item.id).toContain(item.category);
      expect(['self', 'aim', 'auto', 'area', 'place', 'scope'], item.id).toContain(item.use);
      // Die Kurzbeschreibung muss auf eine Item-Karte passen.
      expect(item.short.length, item.id).toBeGreaterThan(2);
      expect(item.short.length, item.id).toBeLessThanOrEqual(18);
      expect(item.targeted, item.id).toBe(item.use === 'area');
      expect(Object.keys(item.params).length, item.id).toBeGreaterThan(0);
      for (const value of Object.values(item.params)) expect(typeof value).toBe('number');
    }
  });
});

describe.each([...HOLES.values()])('Loch $id', (hole) => {
  const terrain = buildTerrain(hole);
  const water = hole.waterLevel ?? -Infinity;
  const dry = (p: { x: number; z: number }) => terrain.heightAt(p.x, p.z) > water + 0.2;

  it('gehört zu einem Kurs', () => {
    expect([...COURSES.values()].some((c) => c.holes.includes(hole.id))).toBe(true);
  });

  it('hat Par 3–5, 2–4 Checkpoints, 3–6 Box-Reihen à 3–5 und 4–12 Einzelboxen', () => {
    expect([3, 4, 5]).toContain(hole.par);
    expect(hole.checkpoints.length).toBeGreaterThanOrEqual(2);
    expect(hole.checkpoints.length).toBeLessThanOrEqual(4);
    expect(hole.itemRows?.length ?? 0).toBeGreaterThanOrEqual(3);
    expect(hole.itemRows?.length ?? 0).toBeLessThanOrEqual(6);
    for (const row of hole.itemRows ?? []) {
      expect(row.count).toBeGreaterThanOrEqual(3);
      expect(row.count).toBeLessThanOrEqual(5);
    }
    expect(hole.itemSpawns.length).toBeGreaterThanOrEqual(4);
    expect(hole.itemSpawns.length).toBeLessThanOrEqual(12);
  });

  it('ist lang genug und hat Sprungpilze und Hindernisse auf dem Weg', () => {
    // Abschlag bis Loch: Par 3 ≥ 140 m, Par 4 ≥ 200 m, Par 5 ≥ 300 m (vorher rund 110 / 155 / 230 m).
    const length = Math.hypot(hole.hole.x - hole.tee.x, hole.hole.z - hole.tee.z);
    expect(length).toBeGreaterThanOrEqual({ 3: 140, 4: 200, 5: 300 }[hole.par]);
    expect(hole.props.filter((p) => p.type === 'pad').length).toBeGreaterThanOrEqual(1);
    expect(hole.props.filter((p) => p.type !== 'pad').length).toBeGreaterThanOrEqual(5);
    for (const pad of hole.props.filter((p) => p.type === 'pad')) {
      expect(dry(pad), JSON.stringify(pad)).toBe(true);
      expect(terrain.inBounds(pad.x, pad.z, 10)).toBe(true);
    }
  });

  it('hat das Loch auf dem Grün und trocken', () => {
    expect(terrain.surfaceAt(hole.hole.x, hole.hole.z)).toBe('green');
    expect(dry(hole.hole)).toBe(true);
  });

  it('hat acht trockene Startplätze im Feld', () => {
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = teePosition(hole, terrain, i, MAX_PLAYERS);
      expect(terrain.inBounds(p.x, p.z, 10)).toBe(true);
      expect(terrain.surfaceAt(p.x, p.z)).toBe('fairway');
      expect(dry(p)).toBe(true);
    }
  });

  it('hat Checkpoints und Item-Boxen auf trockenem Boden im Feld', () => {
    for (const p of [...hole.checkpoints, ...itemBoxPositions(hole)]) {
      expect(terrain.inBounds(p.x, p.z, 10), JSON.stringify(p)).toBe(true);
      expect(dry(p), JSON.stringify(p)).toBe(true);
      expect(terrain.surfaceAt(p.x, p.z), JSON.stringify(p)).not.toBe('water');
    }
  });

  it('liefert Höhen, die zur Dreiecksgeometrie passen', () => {
    const { vertices, indices } = terrain.buildMesh();
    expect(indices.length).toBe(terrain.nx * terrain.nz * 6);
    // Schwerpunkt jedes 50. Dreiecks muss auf der von heightAt gelieferten Fläche liegen.
    for (let t = 0; t < indices.length; t += 150) {
      let x = 0;
      let y = 0;
      let z = 0;
      for (let k = 0; k < 3; k++) {
        x += vertices[indices[t + k] * 3] / 3;
        y += vertices[indices[t + k] * 3 + 1] / 3;
        z += vertices[indices[t + k] * 3 + 2] / 3;
      }
      expect(terrain.heightAt(x, z)).toBeCloseTo(y, 4);
    }
  });

  it('hat alle Dreiecke mit Normale nach oben', () => {
    const { vertices, indices } = terrain.buildMesh();
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3];
      const e1x = vertices[b] - vertices[a];
      const e1z = vertices[b + 2] - vertices[a + 2];
      const e2x = vertices[c] - vertices[a];
      const e2z = vertices[c + 2] - vertices[a + 2];
      expect(e1z * e2x - e1x * e2z).toBeGreaterThan(0);
    }
  });

  it('verteilt Deko deterministisch und nur auf erlaubtem Untergrund', () => {
    const a = generateScatter(hole, terrain);
    const b = generateScatter(hole, terrain);
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(0);
    for (const s of a) expect(terrain.surfaceAt(s.x, s.z)).not.toBe('fairway');
  });
});

describe('Kurswahl', () => {
  it('bietet jeden Kurs und die Tour an', () => {
    expect(COURSE_CHOICES.map((c) => c.id)).toEqual([...COURSES.keys(), TOUR_ID]);
    for (const course of COURSES.values()) expect(courseHoleIds(course.id)).toEqual(course.holes);
  });

  it('Tour: jedes Loch genau einmal, die Kurse im Wechsel', () => {
    const tour = courseHoleIds(TOUR_ID);
    expect(new Set(tour).size).toBe(HOLES.size);
    expect(tour).toHaveLength(HOLES.size);
    // Die ersten Löcher stammen aus lauter verschiedenen Kursen.
    const first = tour.slice(0, COURSES.size).map((id) => courseOfHole(id)?.id);
    expect(new Set(first).size).toBe(COURSES.size);
  });

  it('jedes Loch hat das Biom seines Kurses', () => {
    for (const hole of HOLES.values()) expect(hole.biome).toBe(courseOfHole(hole.id)?.biome);
  });
});
