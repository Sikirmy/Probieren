// End-to-End-Test für die Chaos-Items und das Gelände: Golfcart, Kontext-Knopf, Zielkreis per Ziehen,
// Blendung, Riese, Sprungpilz, Zielfernrohr-Zoom und Wind – mit zwei Handys.
//
// Die Spieler werden für jede Szene an eine freie Stelle gestellt (window.game.world); Wirkung und Zahlen
// der Items prüfen die Unit-Tests (display/test/items.test.ts).
//
// Voraussetzung: Die Server laufen ("npm run dev"). Aufruf:  npm run e2e:chaos
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const BASE = process.env.E2E_BASE || 'http://localhost:5173';
const out = path.join(__dirname, 'out');
fs.mkdirSync(out, { recursive: true });
let failed = 0;
const check = (label, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? '✓' : '✗ FEHLER'} ${label}${detail ? ' – ' + detail : ''}`); };

let diag = async () => {};
(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const logs = [];
  const watch = (page, tag) => {
    page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/GL Driver Message/.test(m.text())) logs.push(`[${tag} ${m.type()}] ${m.text()}`); });
    page.on('pageerror', (e) => logs.push(`[${tag} pageerror] ${e.message}\n${e.stack}`));
  };

  const displayCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const display = await displayCtx.newPage();
  watch(display, 'display');
  await display.goto(BASE + '/?debug&nointro', { waitUntil: 'load' });
  await display.waitForFunction(() => /^[A-Z]{4}$/.test(document.querySelector('.join-lobby .join-code')?.textContent ?? ''), null, { timeout: 30000 });
  const room = await display.textContent('.join-lobby .join-code');
  const joinUrl = `${BASE}/play?room=${room}`;

  /** Zustand eines Spielers in der Simulation (Index 0 = Simi, 1 = Lena). */
  const st = (i) => display.evaluate((index) => { const g = window.game; const p = g.world.players[index]; return { mode: p.mode, stun: p.stunLeft, shield: p.shieldLeft, invulnerable: p.invulnerableLeft, espresso: p.espressoLeft,
    locked: p.locked, selected: p.selected, items: p.items.map((x) => (x ? x.id : null)), strokes: p.strokes, speedMul: p.speedMul, total: g.currentMatch.total(p.id), pos: [p.pos.x, p.pos.z] }; }, i);
  /** Spieler auf den Fairway vor dem Abschlag stellen: x seitlich, z nach vorn, Blick/Zielrichtung yaw (0 = nach vorn). */
  const put = (i, x, z, yaw = 0) => display.evaluate(([index, px, pz, a]) => { const w = window.game.world; w.players[index].teleport(px, w.groundY(px, pz), pz, a); }, [i, x, z, yaw]);
  const give = (i, ...ids) => display.evaluate(([index, list]) => { const w = window.game.world; const p = w.players[index]; p.items.fill(null); p.selected = 0; for (const id of list) w.items.give(p, id); }, [i, ids]);
  /** Trefferschutz und Stun zurücksetzen, damit die nächste Szene bei null beginnt. */
  const calm = (i) => display.evaluate((index) => { const p = window.game.world.players[index]; p.hitCount = 0; p.lastHitAt = -1e9; p.invulnerableLeft = 0; p.shieldLeft = 0; p.stunLeft = 0; if (p.mode === 'stunned') p.mode = 'normal'; }, i);
  const waitSim = (fn, arg, timeout = 30000) => display.waitForFunction(fn, arg, { timeout });
  const feed = () => display.evaluate(() => [...document.querySelectorAll('.feed-entry')].map((n) => n.textContent));

  const phones = [];
  diag = async () => {
    console.log('LOGS:', logs.join('\n') || '(keine)');
    console.log('Phase:', await display.evaluate(() => window.game.phaseName).catch(() => '?'), '| Spieler:', JSON.stringify([await st(0).catch(() => null), await st(1).catch(() => null)]));
    await display.screenshot({ path: `${out}/x-chaos-display.png` }).catch(() => {});
    for (const p of phones) await p.page.screenshot({ path: `${out}/x-chaos-${p.name}.png` }).catch(() => {});
  };
  async function openPhone(name) {
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    watch(page, name);
    await page.goto(joinUrl, { waitUntil: 'load' });
    await page.fill('.join .name', name);
    await page.locator('.go').tap();
    await page.waitForSelector('.lobby:not([hidden])', { timeout: 20000 });
    const cdp = await ctx.newCDPSession(page);
    const center = async (selector) => { const b = await page.locator(selector).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
    const down = async (selector) => { const c = await center(selector); await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y, id: 1 }] }); };
    const up = () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const tap = async (selector) => { await down(selector); await up(); };
    /** Finger auf `selector` setzen, `holdMs` halten und um (dx, dy) ziehen – ohne loszulassen. */
    const drag = async (selector, dx, dy, holdMs = 400) => {
      const c = await center(selector);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y, id: 1 }] });
      await page.waitForTimeout(holdMs);
      for (let i = 1; i <= 6; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: c.x + (dx * i) / 6, y: c.y + (dy * i) / 6, id: 1 }] });
        await page.waitForTimeout(16);
      }
    };
    const phone = { name, page, down, up, tap, drag };
    phones.push(phone);
    return phone;
  }

  // ═══ Start: zwei Handys, ohne Bots ═══
  const simi = await openPhone('Simi');
  const lena = await openPhone('Lena');
  await simi.page.locator('.ready').tap();
  await lena.page.locator('.ready').tap();
  await simi.page.waitForFunction(() => !document.querySelector('.start').disabled, null, { timeout: 10000 });
  await simi.page.locator('.start').tap();
  await waitSim(() => window.game.phaseName === 'playing', null, 120000);
  await display.evaluate(() => { window.game.currentMatch.phaseLeft = 3000; }); // die Uhr soll dem Test nicht dazwischenkommen
  const run = (phone) => phone.page.waitForFunction(() => document.querySelector('.pad')?.dataset.mode === 'run', null, { timeout: 20000 });

  const mode = (phone) => phone.page.evaluate(() => document.querySelector('.pad')?.dataset.mode);
  const waitMode = (phone, m) => phone.page.waitForFunction((want) => document.querySelector('.pad')?.dataset.mode === want, m, { timeout: 15000 });
  // In Simulationszeit warten: ein langsamer (Software-)Renderer bremst sonst die Physik mit aus.
  const simWait = async (s) => { const t = await display.evaluate(() => window.game.world.time); await display.waitForFunction(([t0, d]) => { const w = window.game.world; return w.time < t0 || w.time - t0 >= d; }, [t, s], { timeout: 60000 }); };
  /** Eine freie Stelle auf dem Fairway: 30 m vor dem Abschlag, in Richtung Loch. */
  const spot = await display.evaluate(() => {
    const w = window.game.world;
    const tee = w.spawnPoint(-1, 0);
    return { x: tee.x, z: tee.z, yaw: tee.yaw };
  });
  const at = (d, side = 0) => ({ x: spot.x + Math.sin(spot.yaw) * d + Math.cos(spot.yaw) * side, z: spot.z + Math.cos(spot.yaw) * d - Math.sin(spot.yaw) * side });
  const putAt = (i, d, side = 0, yaw = spot.yaw) => { const p = at(d, side); return put(i, p.x, p.z, yaw); };

  // ═══ A) Wind ═══
  const wind = await display.evaluate(() => window.game.world.wind);
  check('Loch hat Wind aus dem Bereich des Lochs (Lobby-Option an)', wind.strength >= 0 && wind.strength <= 3, JSON.stringify(wind));

  // ═══ B) Golfcart: einsteigen, Gas geben, aussteigen, Mitfahrer ═══
  await putAt(0, 8);
  await putAt(1, 30, 6);
  await run(simi);
  await give(0, 'caddykarre');
  await simi.page.waitForFunction(() => document.querySelectorAll('.pad .slot.filled').length === 1, null, { timeout: 10000 });
  await simi.tap('.pad .slot:nth-child(1)');
  await waitMode(simi, 'cartDriver');
  check('Caddy-Karre: Cart steht da, Handy schaltet auf Fahren', (await display.evaluate(() => window.game.world.carts.carts.length)) === 1 && (await st(0)).mode === 'driving');
  check('Handy zeigt Gas, Bremse und Aussteigen', (await simi.page.locator('.cart .pedal.gas').isVisible()) && (await simi.page.locator('.cart .pedal.brake').isVisible()) && /Aussteigen/.test(await simi.page.textContent('.cart .ctx.show')));
  const before = await st(0);
  await simi.down('.cart .pedal.gas');
  await simWait(1.5);
  await simi.page.screenshot({ path: `${out}/m6-1-handy-cart.png` });
  await simi.up();
  const after = await st(0);
  const moved = Math.hypot(after.pos[0] - before.pos[0], after.pos[1] - before.pos[1]);
  check('Gas halten fährt los', moved > 3, `${moved.toFixed(1)} m`);
  await display.waitForTimeout(800);
  await display.screenshot({ path: `${out}/m6-2-cart.png` });
  // Lena läuft hin und steigt hinten ein.
  const cartPos = await display.evaluate(() => { const c = window.game.world.carts.carts[0]; return [c.pos.x, c.pos.z]; });
  // Rechts neben das Cart (links steht ein Zaun), erst landen lassen.
  await put(1, cartPos[0] - 2.4, cartPos[1], spot.yaw);
  await simWait(0.8);
  await lena.page.waitForFunction(() => /Einsteigen/.test(document.querySelector('.run .ctx.show')?.textContent ?? ''), null, { timeout: 10000 });
  check('Neben dem Cart zeigt das Handy "Einsteigen"', true);
  await lena.page.screenshot({ path: `${out}/m6-3-handy-einsteigen.png` });
  await lena.tap('.run .ctx.show');
  await waitMode(lena, 'cartPassenger');
  check('Einsteigen macht Lena zur Mitfahrerin', (await st(1)).mode === 'passenger');
  await simi.tap('.cart .ctx');
  await lena.tap('.cart .ctx');
  await waitMode(simi, 'run');
  await waitMode(lena, 'run');
  check('Aussteigen: beide laufen wieder', (await st(0)).mode === 'normal' && (await st(1)).mode === 'normal');
  await display.evaluate(() => { const w = window.game.world; for (const c of [...w.carts.carts]) c.age = 999; });

  // ═══ C) Himmelspost: Halten und Hochziehen schiebt den Zielkreis nach vorn ═══
  await putAt(0, 5);
  await putAt(1, 60, 12);
  await give(0, 'himmelspost');
  await simi.page.waitForFunction(() => document.querySelector('.pad .slot.filled') !== null, null, { timeout: 10000 });
  await simi.drag('.pad .slot:nth-child(1)', 0, -40, 300);
  await simi.page.waitForSelector('.pad.item-aiming', { timeout: 5000 });
  await display.waitForTimeout(500);
  check('Beim Zielen zeigt die Minikarte den Zielkreis', (await simi.page.evaluate(() => document.querySelector('.pad').classList.contains('item-aiming'))));
  await display.screenshot({ path: `${out}/m6-4-zielkreis.png` });
  await simi.page.screenshot({ path: `${out}/m6-4-handy-zielkreis.png` });
  await simi.up();
  await waitSim(() => window.game.world.items.strikes.length === 1, null, 5000);
  const strike = await display.evaluate(() => { const w = window.game.world; const s = w.items.strikes[0]; const p = w.players[0].pos; return [s.pos.x, s.pos.z, Math.hypot(s.pos.x - p.x, s.pos.z - p.z)]; });
  check('Loslassen setzt den Luftschlag dorthin, wo der Kreis lag', strike[2] > 12, `${strike[2].toFixed(0)} m entfernt`);
  await put(1, strike[0] + 1, strike[1] + 1, spot.yaw);
  await display.waitForTimeout(900);
  await display.screenshot({ path: `${out}/m6-5-luftschlag.png` });
  await waitSim(() => window.game.world.players[1].mode === 'stunned', null, 5000);
  check('Luftschlag trifft nach der Vorwarnung', true);
  await waitSim(() => window.game.world.players[1].mode === 'normal', null, 45000);
  await calm(1);

  // ═══ D) Paparazzo: Handy wird weiss ═══
  await putAt(0, 10, 0, spot.yaw + Math.PI);
  await putAt(1, 4, 0, spot.yaw);
  await display.waitForTimeout(300);
  await calm(0);
  await give(1, 'paparazzo');
  await lena.page.waitForFunction(() => document.querySelector('.pad .slot:nth-child(1)')?.textContent.startsWith('📸'), null, { timeout: 10000 });
  await lena.tap('.pad .slot:nth-child(1)');
  await waitSim(() => window.game.world.players[0].blindLeft > 0, null, 5000).catch(async () => {
    console.log('Paparazzo-Diagnose', JSON.stringify(await display.evaluate(() => { const w = window.game.world; const [a, b] = w.players; return { a: [a.pos, a.aimYaw, a.mode], b: [b.pos, b.aimYaw, b.mode, b.items], cone: w.items.inCone(b, 12, 80, true).map((p) => p.id), coneNoCover: w.items.inCone(b, 12, 80).map((p) => p.id) }; })));
  });
  await simi.page.waitForFunction(() => Number(getComputedStyle(document.querySelector('.pad .blind-veil')).opacity) > 0.5, null, { timeout: 5000 });
  check('Paparazzo: Das Handy des Opfers wird weiss', true);
  await display.waitForTimeout(200);
  await display.screenshot({ path: `${out}/m6-6-geblendet.png` });
  await display.waitForTimeout(3200);

  // ═══ E) XXL-Brezel ═══
  await putAt(0, 2);
  await give(0, 'xxlbrezel');
  await simi.page.waitForFunction(() => document.querySelector('.pad .slot.filled') !== null, null, { timeout: 10000 });
  await simi.tap('.pad .slot:nth-child(1)');
  await simi.page.waitForFunction(() => /Riese/.test(document.querySelector('.pad .effects')?.textContent ?? ''), null, { timeout: 5000 });
  check('XXL-Brezel: Effekt-Chip "Riese" am Handy', true);
  await simWait(1);
  check('Der Golfer wächst', (await display.evaluate(() => window.game.world.players[0].giantScale)) > 2);
  await display.screenshot({ path: `${out}/m6-9-riese.png` });
  await display.evaluate(() => { window.game.world.players[0].giantLeft = 0; });

  // ═══ F) Sprungpilz: schleudert hoch und in seine Richtung ═══
  const pad = await display.evaluate(() => { const p = window.game.world.pads[0]; return p ? { x: p.x, z: p.z, dirX: p.dirX, dirZ: p.dirZ } : null; });
  check('Das Loch hat Sprungpilze', pad !== null);
  if (pad) {
    await put(0, pad.x - pad.dirX * 4, pad.z - pad.dirZ * 4, Math.atan2(pad.dirX, pad.dirZ));
    await display.waitForTimeout(400);
    await display.screenshot({ path: `${out}/m11-sprungpilz.png` });
    await put(0, pad.x, pad.z, Math.atan2(pad.dirX, pad.dirZ));
    await waitSim(() => { const w = window.game.world; const p = w.players[0]; return p.pos.y > w.groundY(p.pos.x, p.pos.z) + 2.5; }, null, 3000);
    await display.screenshot({ path: `${out}/m11-sprungpilz-flug.png` });
    await waitSim(() => window.game.world.players[0].grounded, null, 5000);
    const landed = await st(0);
    const along = (landed.pos[0] - pad.x) * pad.dirX + (landed.pos[1] - pad.z) * pad.dirZ;
    check('Sprungpilz: Golfer fliegt hoch und landet gut 10 m weiter', along > 10, `${along.toFixed(1)} m`);
  }

  // ═══ G) Adlerauge: Halten zoomt die Kamera ═══
  await putAt(0, 5);
  // Weitester sicherer Punkt geradeaus mit freier Sicht (höchstens 90 m).
  const far = await display.evaluate(([sx, sz, yaw]) => {
    const w = window.game.world;
    const p0 = w.players[0].pos;
    for (let d = 90; d >= 25; d -= 5) {
      const x = sx + Math.sin(yaw) * d;
      const z = sz + Math.cos(yaw) * d;
      const y = w.groundY(x, z);
      if (!w.isSafeGround(x, z, y)) continue;
      const dx = x - p0.x, dy = y - p0.y, dz = z - p0.z;
      const len = Math.hypot(dx, dy, dz);
      if (w.rayStatic({ x: p0.x, y: p0.y + 1.1, z: p0.z }, { x: dx / len, y: dy / len, z: dz / len }, len) === null) return d;
    }
    return 25;
  }, [spot.x, spot.z, spot.yaw]);
  await putAt(1, far);
  await give(0, 'adlerauge');
  await simi.page.waitForFunction(() => document.querySelector('.pad .slot.filled') !== null, null, { timeout: 10000 });
  await simi.drag('.pad .slot:nth-child(1)', 0, 0, 450);
  await display.waitForTimeout(900);
  const fov = await display.evaluate(() => window.game.debugFov?.() ?? null);
  await display.screenshot({ path: `${out}/m6-10-fernrohr.png` });
  await simi.up();
  await waitSim(() => window.game.world.players[1].mode === 'stunned', null, 5000);
  check(`Adlerauge trifft auf ${far} m`, true, fov !== null ? `Sichtfeld ${fov.toFixed(0)}°` : '');
  if (fov !== null) check('Halten zoomt die Kamera heran', fov < 30, `${fov.toFixed(0)}°`);

  check('Keine Fehler oder Warnungen in den Browser-Konsolen', logs.length === 0, logs.join(' | '));
  console.log(failed === 0 ? '\nALLE PRÜFUNGEN BESTANDEN' : `\n${failed} PRÜFUNG(EN) FEHLGESCHLAGEN`);
  await browser.close();
  process.exit(failed === 0 ? 0 : 1);
})().catch(async (e) => { console.error('E2E abgebrochen:', e.message); await diag(); process.exit(1); });
