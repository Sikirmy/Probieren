// End-to-End-Test der Kurs-Vorschau (Meilenstein 12): Vor jedem Loch fliegt die Kamera über den Kurs,
// erst danach beginnt der Countdown. Der VIP überspringt sie am Handy, am Display geht es mit Enter.
//
// Voraussetzung wie bei den anderen e2e-Tests: Die Server laufen ("npm run dev"). Aufruf: npm run e2e:intro
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const BASE = process.env.E2E_BASE || 'http://localhost:5173';
const out = path.join(__dirname, 'out');
fs.mkdirSync(out, { recursive: true });
let failed = 0;
const check = (label, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? '✓' : '✗ FEHLER'} ${label}${detail ? ' – ' + detail : ''}`); };

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const logs = [];
  const watch = (page, tag) => {
    page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/GL Driver Message/.test(m.text())) logs.push(`[${tag} ${m.type()}] ${m.text()}`); });
    page.on('pageerror', (e) => logs.push(`[${tag} pageerror] ${e.message}\n${e.stack}`));
  };
  const display = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  watch(display, 'display');
  await display.goto(BASE + '/golf?debug', { waitUntil: 'load' }); // mit Vorschau
  await display.waitForFunction(() => /^[A-Z]{4}$/.test(document.querySelector('.join-lobby .join-code')?.textContent ?? ''), null, { timeout: 30000 });
  const room = await display.textContent('.join-lobby .join-code');

  const phone = await (await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true })).newPage();
  watch(phone, 'handy');
  await phone.goto(`${BASE}/play/golf.html?room=${room}`, { waitUntil: 'load' });
  await phone.fill('.join .name', 'Simi');
  await phone.locator('.go').tap();
  await phone.waitForSelector('.lobby:not([hidden])');
  await phone.locator('.ready').tap();
  await phone.waitForFunction(() => !document.querySelector('.start').disabled);
  await phone.locator('.start').tap();

  // ── Vorschau läuft ──
  await display.waitForFunction(() => window.game.flyover, null, { timeout: 60000 });
  const state = () => display.evaluate(() => ({ fly: !!window.game.flyover, phase: window.game.phaseName, left: window.game.match.phaseLeft, intro: document.querySelector('#hud').dataset.intro === '1', name: document.querySelector('.intro-name')?.textContent }));
  let s = await state();
  check('Vor dem Loch läuft die Kurs-Vorschau mit Titel', s.fly && s.intro && s.phase === 'holeIntro' && s.name.length > 2, JSON.stringify(s));
  const startPos = await display.evaluate(() => window.game.flyover.camera.position.toArray());
  await display.waitForTimeout(1500);
  s = await state();
  const moved = await display.evaluate((p) => window.game.flyover.camera.position.distanceTo({ x: p[0], y: p[1], z: p[2] }), startPos);
  check('Die Kamera fliegt, der Countdown wartet', s.fly && s.left === 3 && moved > 2, `${moved.toFixed(1)} m, Countdown ${s.left}`);
  await display.screenshot({ path: `${out}/intro-vorschau.png` });
  await phone.waitForFunction(() => document.querySelector('.veil.show .veil-text')?.textContent.includes('Kurs-Vorschau'), null, { timeout: 5000 });
  check('Handy zeigt "Kurs-Vorschau" und dem VIP "Überspringen"', await phone.evaluate(() => document.querySelector('.again.show')?.textContent.includes('Überspringen')));

  // ── Überspringen am Handy ──
  await phone.locator('.again.show').tap();
  await display.waitForFunction(() => !window.game.flyover, null, { timeout: 5000 });
  s = await state();
  check('VIP überspringt am Handy: Vorschau weg, Countdown läuft', !s.fly && !s.intro && s.phase === 'holeIntro');
  await display.waitForFunction(() => window.game.phaseName === 'playing', null, { timeout: 10000 });
  check('Danach beginnt das Loch', true);
  await phone.waitForFunction(() => !document.querySelector('.veil.show'), null, { timeout: 5000 }).then(() => check('Handy-Schleier ist wieder weg', true), () => check('Handy-Schleier ist wieder weg', false));

  // ── Nächstes Loch: Enter am Display überspringt ──
  await display.evaluate(() => window.game.startHole());
  await display.waitForFunction(() => window.game.flyover, null, { timeout: 10000 });
  await display.keyboard.press('Enter');
  await display.waitForFunction(() => !window.game.flyover, null, { timeout: 5000 }).then(() => check('Enter am Display überspringt die Vorschau', true), () => check('Enter am Display überspringt die Vorschau', false));
  // Ohne Eingriff endet sie von selbst.
  await display.evaluate(() => window.game.startHole());
  await display.waitForFunction(() => window.game.flyover, null, { timeout: 10000 });
  const t0 = Date.now();
  // Die Fahrt dauert gut 15 s Spielzeit; im Software-Renderer läuft sie langsamer.
  await display.waitForFunction(() => !window.game.flyover, null, { timeout: 90000 }).then(() => check('Ohne Eingriff endet die Vorschau von selbst', true, `${((Date.now() - t0) / 1000).toFixed(1)} s`), () => check('Ohne Eingriff endet die Vorschau von selbst', false));

  check('Keine Fehler oder Warnungen in den Browser-Konsolen', logs.length === 0, logs.join('\n'));
  console.log(failed === 0 ? '\nALLE PRÜFUNGEN BESTANDEN' : `\n${failed} PRÜFUNG(EN) FEHLGESCHLAGEN`);
  await browser.close();
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
