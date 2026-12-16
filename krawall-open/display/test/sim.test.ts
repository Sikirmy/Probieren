import { beforeAll, describe, expect, it } from 'vitest';
import { getHole } from '@krawall/shared';
import { initPhysics } from '../src/sim/physics';
import { previewPoints, rollDistance, shotVelocity } from '../src/sim/shot';
import { createHarness, flatHole, shootAndSettle } from './helpers';

beforeAll(async () => {
  await initPhysics();
});

describe('Schlagmechanik', () => {
  it('lädt in chargeTime auf 100 % und überlädt bis zum Maximum', () => {
    const h = createHarness(flatHole());
    const player = h.sim.players[0];
    expect(player.inShotRange).toBe(false); // erst nach dem ersten Schritt bekannt
    h.intent.shotHeld = true;
    h.run(h.bal.shot.chargeTime / 2);
    expect(player.charge).toBeCloseTo(0.5, 1);
    h.run(h.bal.shot.chargeTime / 2);
    expect(player.charge).toBeCloseTo(1, 1);
    h.run(2);
    expect(player.charge).toBeCloseTo(h.bal.shot.overchargeMax, 5);
    expect(player.strokes).toBe(0);
    h.intent.shotHeld = false;
    h.run(0.05);
    expect(player.charge).toBeNull();
    expect(player.strokes).toBe(1);
    expect(h.events.some((e) => e.type === 'shot')).toBe(true);
  });

  it('trifft die Zielweiten: flach ca. 120 m, Lob ca. 90 m', () => {
    const flat = shootAndSettle(createHarness(flatHole()), 1, 1.2);
    const lob = shootAndSettle(createHarness(flatHole()), 4, 1.2);
    expect(flat).toBeGreaterThan(105);
    expect(flat).toBeLessThan(135);
    expect(lob).toBeGreaterThan(80);
    expect(lob).toBeLessThan(100);
  });

  it('schlägt mit halber Ladung deutlich kürzer und mit Overcharge weiter', () => {
    const half = shootAndSettle(createHarness(flatHole()), 2, 0.6);
    const full = shootAndSettle(createHarness(flatHole()), 2, 1.2);
    const over = shootAndSettle(createHarness(flatHole()), 2, 1.9);
    expect(half).toBeLessThan(full * 0.6);
    expect(over).toBeGreaterThan(full * 1.05);
  });

  it('gibt dem überladenen Schlag Seitendrall', () => {
    const h = createHarness(flatHole());
    shootAndSettle(h, 3, 1.9);
    expect(Math.abs(h.sim.players[0].ball.pos.x)).toBeGreaterThan(1);
    const straight = createHarness(flatHole());
    shootAndSettle(straight, 3, 1.2);
    expect(Math.abs(straight.sim.players[0].ball.pos.x)).toBeLessThan(0.5);
  });

  it('schlägt nur, wenn der Ball in Reichweite liegt', () => {
    const h = createHarness(flatHole());
    const player = h.sim.players[0];
    h.intent.moveY = -1; // rückwärts vom Ball weg
    h.run(1);
    h.intent.moveY = 0;
    h.run(0.2);
    expect(player.inShotRange).toBe(false);
    h.intent.shotHeld = true;
    h.run(0.5);
    h.intent.shotHeld = false;
    h.run(0.1);
    expect(player.strokes).toBe(0);
    expect(player.ball.phase).toBe('resting');
  });

  it('stellt den Golfer ohne Eingabe seitlich neben den Ball, Ziel zu seiner Linken', () => {
    const h = createHarness(flatHole());
    const player = h.sim.players[0];
    h.run(0.6);
    const off = h.bal.shot.stanceOffset;
    expect(player.stance).toBe(true);
    // Zielrichtung +Z: links davon ist +X, der Golfer schaut zum Ball (nach -X).
    expect(player.pos.x - player.ball.pos.x).toBeCloseTo(off, 2);
    expect(player.pos.z - player.ball.pos.z).toBeCloseTo(0, 2);
    expect(player.yaw).toBeCloseTo(-Math.PI / 2, 2);
    // Zielrichtung drehen: Der Golfer wandert um den Ball mit.
    h.intent.aimDelta = Math.PI / 2;
    h.run(0.6);
    expect(player.pos.x - player.ball.pos.x).toBeCloseTo(0, 2);
    expect(player.pos.z - player.ball.pos.z).toBeCloseTo(-off, 2);
    // Mit Stick-Eingabe läuft er normal weiter.
    h.intent.moveY = 1;
    h.run(0.2);
    expect(player.stance).toBe(false);
  });

  it('weicht in der Schlaghaltung nicht ins Wasser aus', () => {
    const hole = flatHole('fairway', {
      waterLevel: -0.5,
      // Graben direkt links (+X) neben dem Ball
      terrain: [{ op: 'rect', x: 6, z: 1.3, w: 10, d: 30, h: -3, blend: 0 }],
    });
    const h = createHarness(hole);
    const player = h.sim.players[0];
    h.run(1);
    expect(player.mode).toBe('normal');
    expect(player.stance).toBe(true);
    expect(player.pos.x).toBeLessThan(player.ball.pos.x); // rechte Seite gewählt
  });

  it('bricht das Aufladen bei Sprung ab, ohne zu schlagen', () => {
    const h = createHarness(flatHole());
    const player = h.sim.players[0];
    h.intent.shotHeld = true;
    h.run(0.4);
    expect(player.charge).not.toBeNull();
    h.intent.jump = true;
    h.run(0.1);
    expect(player.charge).toBeNull();
    expect(player.strokes).toBe(0);
    expect(h.events.some((e) => e.type === 'chargeCancel')).toBe(true);
  });

  it('zeigt in der Vorschau die ersten 30 % der Flugkurve', () => {
    const h = createHarness(flatHole());
    const v = shotVelocity(h.bal, 2, 1, 0);
    const pts = previewPoints(h.bal, { x: 0, y: 0, z: 0 }, v, 'fairway', 10);
    const carry = (2 * v.y * v.z) / h.bal.world.gravity;
    expect(pts).toHaveLength(10);
    expect(pts[9].z).toBeCloseTo(carry * h.bal.shot.previewFraction, 3);
    expect(pts[9].y).toBeGreaterThan(0);
    const putt = previewPoints(h.bal, { x: 0, y: 0, z: 0 }, shotVelocity(h.bal, 0, 1, 0), 'green', 10);
    expect(putt[9].y).toBe(0);
    expect(putt[9].z).toBeCloseTo(rollDistance(h.bal, 'green', shotVelocity(h.bal, 0, 1, 0).z) * 0.3, 3);
  });
});

describe('Ballphysik', () => {
  it('rollt auf ebenem Boden gerade und ohne Hüpfer', () => {
    const h = createHarness(flatHole());
    const ball = h.sim.players[0].ball;
    const y0 = ball.pos.y;
    ball.launch({ x: 0, y: 0, z: 15 }, 0, 'p1');
    let maxDy = 0;
    h.run(8, () => {
      maxDy = Math.max(maxDy, Math.abs(ball.pos.y - y0));
    });
    expect(maxDy).toBeLessThan(0.03);
    expect(Math.abs(ball.pos.x)).toBeLessThan(0.05);
    expect(ball.phase).toBe('resting');
  });

  it('rollt so weit, wie die Vorschau-Formel verspricht', () => {
    for (const surface of ['fairway', 'green', 'rough'] as const) {
      const h = createHarness(flatHole(surface));
      const ball = h.sim.players[0].ball;
      const z0 = ball.pos.z;
      ball.launch({ x: 0, y: 0, z: 12 }, 0, 'p1');
      h.runUntil(() => ball.phase === 'resting');
      const expected = rollDistance(h.bal, surface, 12);
      expect(Math.abs(ball.pos.z - z0 - expected) / expected).toBeLessThan(0.06);
    }
  });

  it('bleibt auf Sand fast sofort liegen und rollt auf Eis sehr weit', () => {
    const roll = (surface: 'sand' | 'fairway' | 'ice') => {
      const h = createHarness(flatHole(surface));
      const ball = h.sim.players[0].ball;
      const z0 = ball.pos.z;
      ball.launch({ x: 0, y: 0, z: 10 }, 0, 'p1');
      h.runUntil(() => ball.phase === 'resting', 120);
      return ball.pos.z - z0;
    };
    const sand = roll('sand');
    const fairway = roll('fairway');
    const ice = roll('ice');
    expect(sand).toBeLessThan(4);
    expect(fairway).toBeGreaterThan(sand * 3);
    expect(ice).toBeGreaterThan(fairway * 4);
  });

  it('locht einen langsamen Ball ein', () => {
    const h = createHarness(flatHole());
    const player = h.sim.players[0];
    const ball = player.ball;
    ball.place(0, ball.pos.y, 295);
    ball.launch({ x: 0, y: 0, z: 5 }, 0, 'p1');
    h.runUntil(() => ball.phase !== 'moving');
    expect(ball.phase).toBe('holed');
    expect(player.mode).toBe('finished');
    expect(player.holedAt).not.toBeNull();
    expect(h.events.some((e) => e.type === 'holeIn')).toBe(true);
  });

  it('lässt einen zu schnellen Ball auslippen', () => {
    const h = createHarness(flatHole());
    const ball = h.sim.players[0].ball;
    ball.place(0, ball.pos.y, 295);
    ball.launch({ x: 0, y: 0, z: 16 }, 0, 'p1');
    h.run(1);
    expect(h.events.some((e) => e.type === 'lipOut')).toBe(true);
    expect(ball.phase).not.toBe('holed');
  });

  it('prallt von Objekten mit etwa halber Geschwindigkeit ab', () => {
    const hole = flatHole('ice', {
      props: [{ type: 'box', x: 0, z: 20, y: 1, size: [20, 4, 1], surface: 'rock' }],
    });
    const h = createHarness(hole);
    const ball = h.sim.players[0].ball;
    ball.launch({ x: 0, y: 0, z: 12 }, 0, 'p1');
    h.runUntil(() => ball.vel.z < 0, 5);
    expect(ball.vel.z).toBeLessThan(-4.5);
    expect(ball.vel.z).toBeGreaterThan(-6.5);
  });
});

describe('Spielersteuerung', () => {
  it('läuft 8,5 m/s, im Sand halb so schnell', () => {
    const speed = (surface: 'fairway' | 'sand') => {
      const h = createHarness(flatHole(surface));
      h.intent.moveY = 1;
      h.run(1);
      const z1 = h.sim.players[0].pos.z;
      h.run(2);
      return (h.sim.players[0].pos.z - z1) / 2;
    };
    expect(speed('fairway')).toBeCloseTo(8.5, 1);
    expect(speed('sand')).toBeCloseTo(4.25, 1);
  });

  it('läuft relativ zur Zielrichtung', () => {
    const h = createHarness(flatHole());
    const player = h.sim.players[0];
    h.intent.aimDelta = Math.PI / 2; // 90° nach links drehen: vorwärts ist jetzt +X
    h.run(0.8); // Schlaghaltung einnehmen lassen, dann steht der Golfer still
    const start = { ...player.pos };
    h.intent.moveY = 1;
    h.run(1);
    expect(player.pos.x - start.x).toBeGreaterThan(5);
    expect(Math.abs(player.pos.z - start.z)).toBeLessThan(0.1);
  });

  it('springt und landet wieder', () => {
    const h = createHarness(flatHole());
    const player = h.sim.players[0];
    h.run(0.2);
    const y0 = player.pos.y;
    h.intent.jump = true;
    let peak = 0;
    h.run(1.5, () => {
      peak = Math.max(peak, player.pos.y - y0);
    });
    const expected = h.bal.player.jumpSpeed ** 2 / (2 * h.bal.player.gravity);
    expect(peak).toBeGreaterThan(expected * 0.85);
    expect(peak).toBeLessThan(expected * 1.1);
    expect(player.grounded).toBe(true);
    expect(player.pos.y).toBeCloseTo(y0, 1);
  });

  it('hechtet rund 5,5 m weit, mit i-Frames und Cooldown', () => {
    const h = createHarness(flatHole());
    const player = h.sim.players[0];
    h.run(0.2);
    const z0 = player.pos.z;
    h.intent.dive = true;
    h.run(0.05);
    expect(player.mode).toBe('dive');
    expect(player.iframesLeft).toBeGreaterThan(0);
    h.run(0.3);
    expect(player.pos.z - z0).toBeGreaterThan(4.8);
    expect(player.pos.z - z0).toBeLessThan(6.6);
    expect(player.mode).toBe('normal');
    const dives = () => h.events.filter((e) => e.type === 'dive').length;
    h.intent.dive = true;
    h.run(0.1);
    expect(dives()).toBe(1); // Cooldown läuft noch
    h.run(h.bal.player.dive.cooldown);
    h.intent.dive = true;
    h.run(0.1);
    expect(dives()).toBe(2);
  });
});

describe('Sprungpilz', () => {
  // Pilz bei z 20, schleudert nach +X (rot 90°).
  const padHole = () => flatHole('fairway', { props: [{ type: 'pad', x: 0, z: 20, size: [1.6, 0.5], rot: 90, surface: 'wood' }] });

  it('schleudert den Golfer hoch und in Pilzrichtung, einmal pro Betreten', () => {
    const h = createHarness(padHole());
    const player = h.sim.players[0];
    player.teleport(0, h.sim.groundY(0, 16), 16, 0);
    h.intent.moveY = 1;
    let peak = 0;
    h.runUntil(() => h.events.some((e) => e.type === 'pad'), 3);
    h.intent.moveY = 0;
    expect(h.events.find((e) => e.type === 'pad')).toMatchObject({ playerId: 'p1', who: 'player', index: 0 });
    h.run(0.6, () => (peak = Math.max(peak, player.pos.y)));
    expect(peak).toBeGreaterThan(3);
    expect(player.vel.x).toBeGreaterThan(h.bal.pads.forward * 0.8);
    h.runUntil(() => player.grounded, 3);
    // Landet rund forward · Flugzeit weiter in +X, nicht wieder auf dem Pilz.
    expect(player.pos.x).toBeGreaterThan(10);
    expect(h.events.filter((e) => e.type === 'pad')).toHaveLength(1);
  });

  it('lässt einen rollenden Ball hochhüpfen, er behält sein Tempo nach vorn', () => {
    const h = createHarness(padHole());
    const ball = h.sim.players[0].ball;
    ball.place(0, h.sim.groundY(0, 12) + ball.radius + 0.02, 12);
    ball.launch({ x: 0, y: 0, z: 9 }, 0, 'p1');
    let peak = 0;
    h.runUntil(() => h.events.some((e) => e.type === 'pad'), 3);
    expect(h.events.find((e) => e.type === 'pad')).toMatchObject({ who: 'ball' });
    h.run(0.5, () => (peak = Math.max(peak, ball.pos.y)));
    expect(peak).toBeGreaterThan(2);
    h.runUntil(() => ball.phase !== 'moving', 20);
    expect(ball.pos.z).toBeGreaterThan(24);
  });
});

describe('Loch "Mooslichtung"', () => {
  const hole = getHole('wald-01');

  it('startet mit ruhendem Ball in Schlagreichweite auf dem Abschlag', () => {
    const h = createHarness(hole);
    const player = h.sim.players[0];
    const start = { ...player.ball.pos };
    h.run(3);
    expect(player.grounded).toBe(true);
    expect(player.inShotRange).toBe(true);
    expect(player.surface).toBe('fairway');
    expect(player.ball.phase).toBe('resting');
    // Der Ball setzt sich höchstens ein paar Zentimeter und kriecht nicht den Hang hinunter.
    expect(Math.hypot(player.ball.pos.x - start.x, player.ball.pos.z - start.z)).toBeLessThan(0.01);
    expect(Math.abs(player.ball.pos.y - start.y)).toBeLessThan(0.05);
  });

  it('setzt Ball und Spieler nach einem Wasserschlag zum Abschlag zurück', () => {
    const h = createHarness(hole);
    const player = h.sim.players[0];
    h.run(0.1);
    // 30° direkt Richtung See, zu kurz für die Insel
    h.intent.angleIndex = 2;
    h.intent.shotHeld = true;
    h.run(0.8);
    h.intent.shotHeld = false;
    h.runUntil(() => h.events.some((e) => e.type === 'hazard'), 20);
    const hazard = h.events.find((e) => e.type === 'hazard');
    expect(hazard).toMatchObject({ reason: 'water', who: 'ball' });
    expect(player.mode).toBe('respawning');
    expect(player.ball.phase).toBe('respawning');
    h.run(h.bal.respawn.delay + 0.1);
    expect(player.mode).toBe('normal');
    expect(player.ball.phase).toBe('resting');
    expect(player.strokes).toBe(1);
    expect(Math.hypot(player.pos.x - hole.tee.x, player.pos.z - hole.tee.z)).toBeLessThan(2);
    h.run(0.1);
    expect(player.inShotRange).toBe(true);
  });

  it('aktiviert Checkpoints beim Durchlaufen und nutzt sie für den Reset', () => {
    const h = createHarness(hole);
    const player = h.sim.players[0];
    const cp = h.sim.checkpoints[1]; // Insel
    player.teleport(cp.x + 1, cp.y, cp.z, 0);
    h.run(0.1);
    expect(player.checkpoint).toBe(1);
    expect(h.events.some((e) => e.type === 'checkpoint' && e.index === 1)).toBe(true);
    // Von der Insel ins Wasser laufen
    h.intent.aimDelta = Math.PI / 2;
    h.intent.moveY = 1;
    h.runUntil(() => player.mode === 'respawning', 10);
    expect(player.mode).toBe('respawning');
    h.intent.moveY = 0;
    h.run(h.bal.respawn.delay + 0.5);
    expect(Math.hypot(player.pos.x - cp.x, player.pos.z - cp.z)).toBeLessThan(2);
    expect(player.ball.phase).toBe('resting');
    expect(Math.hypot(player.ball.pos.x - player.pos.x, player.ball.pos.z - player.pos.z)).toBeLessThan(2);
  });

  it('trägt Spieler über beide Brücken zur Insel und weiter', () => {
    const h = createHarness(hole);
    const player = h.sim.players[0];
    // Start am Südufer vor der ersten Brücke, Blick entlang der Brücke
    player.teleport(6, h.sim.groundY(6, 46), 46, Math.atan2(2, 39));
    h.intent.moveY = 1;
    h.run(6);
    expect(player.mode).toBe('normal');
    expect(player.pos.z).toBeGreaterThan(90);
    expect(h.sim.terrain.surfaceAt(player.pos.x, player.pos.z)).toBe('fairway');
    player.teleport(8, h.sim.groundY(8, 104), 104, Math.atan2(2, 44.5));
    h.run(6.5);
    expect(player.mode).toBe('normal');
    expect(player.pos.z).toBeGreaterThan(153);
  });

  it('lässt den Ball am steilen Randwall hinunterrollen', () => {
    const h = createHarness(hole);
    const ball = h.sim.players[0].ball;
    const x = -68;
    const z = 20;
    const y0 = h.sim.groundY(x, z) + ball.radius + 0.05;
    ball.place(x, y0, z);
    ball.launch({ x: 0, y: 0, z: 0.5 }, 0, 'p1');
    h.runUntil(() => ball.phase === 'resting', 30);
    expect(ball.phase).toBe('resting');
    expect(ball.pos.y).toBeLessThan(y0 - 1.5);
  });
});
