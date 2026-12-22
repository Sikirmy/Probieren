// Ein Loch Golf mitten im Turnier von Wobble Fair: Hauptbildschirm, Handy und der Bildschirm zu Hause wechseln zum
// Golf und kommen mit den Punkten zurück. Die Server müssen laufen ("npm run dev"). Aufruf: npm run e2e:ausflug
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
  const open = async (tag, options) => {
    const page = await (await browser.newContext({ deviceScaleFactor: 1, ...options })).newPage();
    page.on('pageerror', (e) => logs.push(`[${tag}] ${e.message}`));
    return page;
  };
  const host = await open('host', { viewport: { width: 640, height: 360 } });
  await host.goto(BASE + '/?debug', { waitUntil: 'load' });
  await host.waitForFunction(() => /^[A-Z]{4}$/.test(document.querySelector('.f-code')?.textContent ?? ''), null, { timeout: 40000 });
  // Ohne Grafikkarte bremst das Zeichnen alles aus.
  const still = (page) => page.evaluate(() => { window.fair.show.stage.render = () => {}; });
  await still(host);
  const room = await host.textContent('.f-code');
  const phone = async (name, url) => {
    const p = await open(name, { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
    await p.goto(url, { waitUntil: 'load' });
    await p.fill('input.name', name);
    await p.click('.knopf.los');
    await p.waitForSelector('.seite.lobby', { timeout: 15000 });
    return p;
  };
  const mia = await phone('Mia', `${BASE}/play?room=${room}`);
  const home = await open('zuhause', { viewport: { width: 640, height: 360 } });
  await home.goto(`${BASE}/?room=${room}&debug`, { waitUntil: 'load' });
  await home.waitForFunction(() => window.fair?.link.id && document.querySelector('.f-qr svg'), null, { timeout: 40000 });
  await still(home);
  const screenId = await home.evaluate(() => window.fair.link.id);
  const ayse = await phone('Ayse', `${BASE}/play?room=${room}&s=${screenId}`);
  diag = async () => {
    console.log(logs.join('\n'), '\n', host.url(), mia.url(), home.url(), ayse.url());
    for (const [n, p] of Object.entries({ host, mia, home, ayse })) await p.screenshot({ path: `${out}/x-ausflug-${n}.png` }).catch(() => {});
  };

  // Turnier starten, Golf ist dran.
  await mia.click('.knopf.los');
  await host.waitForFunction(() => window.fair.fair.state.phase === 'wahl');
  await host.evaluate(() => { const f = window.fair.fair; f.state.players.find((p) => p.name === 'Mia').points = 12; f.intro('golf'); });
  await mia.waitForSelector('.erklaerung', { timeout: 8000 });
  check('Golf wird im Turnier erklärt', /Golf/.test(await mia.textContent('.erklaerung h1')));
  for (const p of [mia, ayse]) await p.click('.knopf.los');
  await host.waitForURL(/golf\?turnier/, { timeout: 30000, waitUntil: 'commit' });
  await host.waitForFunction(() => window.game?.currentMatch, null, { timeout: 40000 });
  const seats = await host.evaluate(() => window.game.lobby.seats.map((s) => [s.name, s.kind, s.connected]));
  check('Alle stehen am Abschlag, die Handys sind verbunden', seats.length === 4 && seats.filter((s) => s[1] === 'phone' && s[2]).length === 2, JSON.stringify(seats));
  check('Es ist genau ein Loch', (await host.evaluate(() => window.game.currentMatch.holeOrder.length)) === 1);
  await mia.waitForSelector('.pad:not([hidden])', { timeout: 15000 });
  check('Handy zeigt die Golf-Bedienung', /golf\.html/.test(mia.url()));
  const far = await home.waitForURL(/sicht\?room=/, { timeout: 15000 }).then(() => true, () => false);
  check('Der Bildschirm zu Hause schaltet auf das Live-Bild', far, home.url());
  await host.waitForTimeout(1500);
  await host.screenshot({ path: `${out}/ausflug-golf.png` });

  // Loch beenden: Mia locht ein, die Zeit läuft ab.
  await host.evaluate(() => {
    const g = window.game;
    if (g.flyover) g.endFlyover();
    const id = g.lobby.seats.find((s) => s.name === 'Mia').id;
    for (let i = 0; i < 60 * 12 && g.currentMatch.phase === 'holeIntro'; i++) g.handleMatchEvents(g.currentMatch.update(1 / 60));
    g.handleMatchEvents(g.currentMatch.playerHoled(id, 2));
    for (let i = 0; i < 60 * 400 && g.currentMatch.phase !== 'holeResult'; i++) g.handleMatchEvents(g.currentMatch.update(1 / 60));
  });
  await host.waitForURL((u) => u.pathname === '/', { timeout: 20000 });
  await host.waitForFunction(() => document.querySelector('.f-chip, .f-tafel, .f-karte'), null, { timeout: 40000 });
  const back = await mia.waitForSelector('.seite.result, .seite.wahl', { timeout: 20000 }).then(() => true, () => false);
  check('Handy ist zurück im Turnier', back, mia.url());
  const text = await mia.textContent('.seite');
  check('Mia hat das Loch gewonnen und ihre Punkte behalten', /22/.test(text) || /\+10/.test(text), text.slice(0, 120));
  const again = await home.waitForURL((u) => u.pathname === '/' && u.searchParams.get('room') === room, { timeout: 25000 }).then(() => true, () => false);
  check('Der Bildschirm zu Hause ist von selbst zurück', again, home.url());
  await ayse.waitForSelector('.seite.result, .seite.wahl, .seite.intro', { timeout: 15000 }).catch(() => {});
  check('Auch das Handy zu Hause spielt weiter', /\/play\/\?room=/.test(ayse.url()), ayse.url());
  check('Keine Fehler auf den Seiten', logs.length === 0, logs.slice(0, 3).join(' | '));
  if (failed) await diag();
  await browser.close();
  console.log(failed === 0 ? '\nALLES OK' : `\n${failed} FEHLER`);
  process.exit(failed === 0 ? 0 : 1);
})().catch(async (e) => { console.error(e); await diag(); process.exit(1); });
