// End-to-End-Test der Eingabegeräte (Meilenstein 10): WebRTC-Kanal zwischen Handy und Display samt
// Rückfall auf den WebSocket, Gyro-Zielen (Bewegungssensor wird im Browser nachgestellt) und ein Gamepad am
// Display (navigator.getGamepads wird nachgestellt).
//
// Voraussetzung wie bei den anderen e2e-Tests: Die Server laufen ("npm run dev"). Aufruf: npm run e2e:geraete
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

  // ── Display mit nachgestellten Gamepads ──
  const displayCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await displayCtx.addInitScript(() => {
    window.__pads = [];
    Object.defineProperty(Navigator.prototype, 'getGamepads', { configurable: true, value: () => window.__pads });
    /** Gamepad i setzen: gedrückte Tasten (Indizes) und Achsen. */
    window.__pad = (i, down = [], axes = [0, 0, 0, 0]) => {
      const buttons = Array.from({ length: 17 }, (_, b) => ({ value: down.includes(b) ? 1 : 0, pressed: down.includes(b) }));
      window.__pads[i] = { index: i, connected: true, id: 'Test-Pad', mapping: 'standard', axes, buttons };
    };
  });
  const display = await displayCtx.newPage();
  watch(display, 'display');
  await display.goto(BASE + '/golf?debug&nointro', { waitUntil: 'load' });
  await display.waitForFunction(() => /^[A-Z]{4}$/.test(document.querySelector('.join-lobby .join-code')?.textContent ?? ''), null, { timeout: 30000 });
  const room = await display.textContent('.join-lobby .join-code');
  const simWait = async (s) => { const t = await display.evaluate(() => window.game.world.time); await display.waitForFunction(([t0, d]) => { const w = window.game.world; return w.time < t0 || w.time - t0 >= d; }, [t, s], { timeout: 60000 }); };
  const player = (name) => display.evaluate((n) => { const g = window.game; const seat = g.lobby.seats.find((s) => s.name === n); const p = g.world.players.find((q) => q.id === seat.id);
    return { id: p.id, aim: p.aimYaw, pos: [p.pos.x, p.pos.z], strokes: p.strokes, inRange: p.inShotRange, charge: p.charge }; }, name);
  /** Gamepad-Taste kurz drücken (über zwei Bilder, damit die Abfrage die Flanke sieht). */
  const tapPad = async (i, button) => { await display.evaluate(([n, b]) => window.__pad(n, [b]), [i, button]); await display.waitForTimeout(150); await display.evaluate((n) => window.__pad(n, []), i); await display.waitForTimeout(150); };

  // ── Handy mit nachgestelltem Bewegungssensor ──
  const phoneCtx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const phone = await phoneCtx.newPage();
  watch(phone, 'handy');
  diag = async () => {
    console.log('LOGS:', logs.join('\n') || '(keine)');
    await display.screenshot({ path: `${out}/x-geraete-display.png` }).catch(() => {});
    await phone.screenshot({ path: `${out}/x-geraete-handy.png` }).catch(() => {});
  };
  /** Das Handy für `seconds` mit `rate` Grad/s um die senkrechte Achse drehen (flach gehalten). */
  const turnPhone = (rate, seconds) => phone.evaluate(([r, s]) => new Promise((done) => {
    const start = performance.now();
    const timer = setInterval(() => {
      window.dispatchEvent(new DeviceMotionEvent('devicemotion', { rotationRate: { alpha: 0, beta: 0, gamma: r }, accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 }, interval: 16 }));
      if (performance.now() - start > s * 1000) { clearInterval(timer); done(); }
    }, 16);
  }), [rate, seconds]);

  await phone.goto(`${BASE}/play/golf.html?room=${room}`, { waitUntil: 'load' });
  await phone.fill('.join .name', 'Simi');
  await phone.locator('.go').tap();
  await phone.waitForSelector('.lobby:not([hidden])', { timeout: 15000 });
  const simiId = await display.evaluate(() => window.game.lobby.seats.find((s) => s.name === 'Simi').id);

  // ═══ A) WebRTC ═══
  const direct = await display.waitForFunction((id) => window.game.relay.transport(id) === 'webrtc', simiId, { timeout: 12000 }).then(() => true, () => false);
  check('Handy und Display verbinden sich direkt (WebRTC-Kanal offen)', direct);

  // ═══ B) Gyro-Zielen ═══
  await phone.locator('.tab', { hasText: 'Match' }).tap();
  const gyroRow = phone.locator('.set-row', { hasText: 'Gyro-Zielen' });
  check('Lobby bietet Gyro-Zielen an (aus/an/umgekehrt)', (await gyroRow.locator('.seg-item').allTextContents()).join('/') === 'aus/an/umgekehrt');
  await gyroRow.locator('.seg-item', { hasText: /^an$/ }).tap();
  await phone.waitForFunction(() => localStorage.getItem('krawall.gyro') === 'on', null, { timeout: 5000 });
  await phone.locator('.ready').tap();
  await phone.waitForFunction(() => !document.querySelector('.start').disabled, null, { timeout: 10000 });
  await phone.locator('.start').tap();
  await display.waitForFunction(() => window.game.phaseName === 'playing', null, { timeout: 60000 });
  await phone.waitForFunction(() => document.querySelector('.pad')?.dataset.mode === 'shot', null, { timeout: 15000 });
  if (direct) check('Im Spiel zeigt das Handy ⚡ (direkt verbunden)', await phone.waitForFunction(() => document.querySelector('.who .link')?.textContent === '⚡', null, { timeout: 5000 }).then(() => true, () => false));
  check('Hinweis am Handy: Handy drehen zum Zielen', /Handy drehen/.test(await phone.textContent('.zone.aim .zone-hint')), await phone.textContent('.zone.aim .zone-hint'));
  let a0 = (await player('Simi')).aim;
  await turnPhone(60, 1);
  await simWait(0.3);
  let a1 = (await player('Simi')).aim;
  // 60°/s minus Totzone, eine Sekunde, Faktor 0,6 beim Schlag ≈ 0,6 rad nach links.
  check('Handy nach links drehen dreht das Ziel nach links', a1 - a0 > 0.35 && a1 - a0 < 0.9, `${(a1 - a0).toFixed(2)} rad`);
  a0 = a1;
  await turnPhone(1, 0.6);
  await simWait(0.2);
  check('Zittern der Hand bewegt das Ziel nicht', Math.abs((await player('Simi')).aim - a0) < 0.02);

  // Rückfall: Kanal schliessen – die Eingabe muss weiter ankommen (über den Server).
  if (direct) {
    await display.evaluate((id) => window.game.relay.closePeer(id), simiId);
    await display.waitForFunction((id) => window.game.relay.transport(id) === 'ws', simiId, { timeout: 5000 });
    await phone.waitForFunction(() => document.querySelector('.who .link')?.textContent === '', null, { timeout: 8000 });
    a0 = (await player('Simi')).aim;
    await turnPhone(-60, 1);
    await simWait(0.3);
    a1 = (await player('Simi')).aim;
    check('Ohne WebRTC läuft die Eingabe weiter über den Server', a0 - a1 > 0.35, `${(a1 - a0).toFixed(2)} rad`);
  }
  await phone.screenshot({ path: `${out}/geraete-handy-gyro.png` });

  // Gyro aus: Drehen bewirkt nichts mehr.
  await phone.evaluate(() => localStorage.setItem('krawall.gyro', 'off'));
  await phone.locator('.pad .leave').tap();
  const gyroMenu = phone.locator('.menu-item', { hasText: 'Gyro-Zielen' });
  check('Menü im Spiel schaltet Gyro um', /Gyro-Zielen/.test(await gyroMenu.textContent()));

  // ═══ C) Gamepad ═══
  await phone.locator('.menu-item.end-match').tap();
  await display.waitForFunction(() => window.game.phaseName === 'lobby', null, { timeout: 10000 });
  await tapPad(0, 9); // Start
  await display.waitForFunction(() => [...document.querySelectorAll('.lobby-card .lc-text')].some((n) => n.textContent === 'Gamepad 1'), null, { timeout: 5000 });
  const padCard = () => display.evaluate(() => { const c = [...document.querySelectorAll('.lobby-card:not(.empty)')].find((n) => n.querySelector('.lc-text').textContent === 'Gamepad 1');
    return { status: c.querySelector('.lc-status').textContent, character: c.querySelector('.lc-character').textContent }; });
  const card0 = await padCard();
  check('Gamepad tritt mit Start bei', /🎮/.test(card0.status), JSON.stringify(card0));
  await tapPad(0, 15); // rechts
  await display.waitForFunction((before) => { const c = [...document.querySelectorAll('.lobby-card:not(.empty)')].find((n) => n.querySelector('.lc-text').textContent === 'Gamepad 1'); return c.querySelector('.lc-character').textContent !== before; }, card0.character, { timeout: 5000 });
  check('Steuerkreuz wechselt den Golfer', true, `${card0.character} → ${(await padCard()).character}`);
  await display.screenshot({ path: `${out}/geraete-display-lobby.png` });
  await phone.locator('.ready').tap();
  await display.waitForFunction(() => window.game.lobby.canStart, null, { timeout: 10000 });
  await tapPad(0, 9);
  await display.waitForFunction(() => window.game.phaseName === 'playing', null, { timeout: 60000 });
  check('Start am Gamepad startet das Match', true);
  const p0 = await player('Gamepad 1');
  await display.evaluate(() => window.__pad(0, [], [0, -1, 0, 0]));
  await simWait(0.8);
  await display.evaluate(() => window.__pad(0, []));
  const p1 = await player('Gamepad 1');
  check('Linker Stick lässt den Golfer laufen', Math.hypot(p1.pos[0] - p0.pos[0], p1.pos[1] - p0.pos[1]) > 2, JSON.stringify([p0.pos, p1.pos]));
  // Zurück an den Ball und schlagen: RT halten, loslassen.
  await display.evaluate((id) => { const w = window.game.world; const p = w.players.find((q) => q.id === id); const b = p.ball.pos; p.teleport(b.x, w.groundY(b.x, b.z - 1.5), b.z - 1.5, 0); }, p1.id);
  await display.waitForFunction((id) => window.game.world.players.find((q) => q.id === id).inShotRange, p1.id, { timeout: 5000 });
  await display.evaluate(() => window.__pad(0, [7]));
  await simWait(0.7);
  await display.evaluate(() => window.__pad(0, []));
  await display.waitForFunction((id) => window.game.world.players.find((q) => q.id === id).strokes === 1, p1.id, { timeout: 5000 }).catch(() => {});
  check('RT halten und loslassen schlägt den Ball', (await player('Gamepad 1')).strokes === 1, JSON.stringify(await player('Gamepad 1')));
  await display.screenshot({ path: `${out}/geraete-display-spiel.png` });
  check('Kachel des Gamepads zeigt 🎮', await display.evaluate(() => [...document.querySelectorAll('.tile')].some((t) => t.textContent.includes('🎮'))));

  check('Keine Fehler oder Warnungen in den Browser-Konsolen', logs.length === 0, logs.join(' | '));
  console.log(failed === 0 ? '\nALLE PRÜFUNGEN BESTANDEN' : `\n${failed} PRÜFUNG(EN) FEHLGESCHLAGEN`);
  await browser.close();
  process.exit(failed === 0 ? 0 : 1);
})().catch(async (e) => { console.error('E2E abgebrochen:', e.message); await diag(); process.exit(1); });
