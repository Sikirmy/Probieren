// End-to-End-Test für Meilenstein 3: ein Display und bis zu zehn Handy-Controller im Headless-Browser.
// Prüft Lobby (Farben, Golfer, Bereit, VIP, Entfernen, Nachrücken), acht Handys gleichzeitig im
// 4x2-Splitscreen, gleichzeitigen Abschlag, Reconnect, Nachzügler als Zuschauer, Verlassen mitten in
// der Runde, Ergebnis, Rückkehr in die Lobby, VIP-Wechsel und das Neuladen des Displays.
//
// Voraussetzung: Die Server laufen ("npm run dev" oder "npm run build && npm start") und Playwright
// samt Chromium ist installiert. Aufruf:  npm run e2e:lobby   (andere Adresse: E2E_BASE=http://localhost:8787)
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const BASE = process.env.E2E_BASE || 'http://localhost:5173';
const out = path.join(__dirname, 'out');
fs.mkdirSync(out, { recursive: true });
let failed = 0;
const check = (label, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? '✓' : '✗ FEHLER'} ${label}${detail ? ' – ' + detail : ''}`); };
const NAMES = ['Simi', 'Thomas', 'Lena', 'Max', 'Nora', 'Paul', 'Mia', 'Jonas'];

let diag = async () => {};
(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const logs = [];
  const watch = (page, tag) => {
    page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/GL Driver Message/.test(m.text())) logs.push(`[${tag} ${m.type()}] ${m.text()}`); });
    page.on('pageerror', (e) => logs.push(`[${tag} pageerror] ${e.message}\n${e.stack}`));
  };

  // ── Display ──
  const displayCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const display = await displayCtx.newPage();
  watch(display, 'display');
  await display.goto(BASE + '/golf?debug&nointro', { waitUntil: 'load' }); // ?debug legt window.game offen
  await display.waitForFunction(() => /^[A-Z]{4}$/.test(document.querySelector('.join-lobby .join-code')?.textContent ?? ''), null, { timeout: 30000 });
  const room = await display.textContent('.join-lobby .join-code');
  const joinUrl = `${BASE}/play/golf.html?room=${room}`;

  const cards = () => display.evaluate(() => [...document.querySelectorAll('.lobby-card:not(.empty)')].map((c) => ({
    name: c.querySelector('.lc-text').textContent, vip: !c.querySelector('.lc-crown').hidden, character: c.querySelector('.lc-character').textContent,
    status: c.querySelector('.lc-status').textContent, color: c.style.getPropertyValue('--player'), x: Math.round(c.getBoundingClientRect().x) })));
  const players = () => display.evaluate(() => window.game.world.players.map((p) => ({ id: p.id, strokes: p.strokes, mode: p.mode, grounded: p.grounded,
    pos: [Math.round(p.pos.x * 100) / 100, Math.round(p.pos.z * 100) / 100], ball: [Math.round(p.ball.pos.x * 100) / 100, Math.round(p.ball.pos.z * 100) / 100], charge: p.charge })));
  const phase = () => display.evaluate(() => window.game.phaseName);
  const waitPhase = (name, timeout = 90000) => display.waitForFunction((n) => window.game.phaseName === n, name, { timeout });
  const simWait = async (s) => { const t = await display.evaluate(() => window.game.world.time); await display.waitForFunction(([t0, d]) => { const w = window.game.world; return w.time < t0 || w.time - t0 >= d; }, [t, s], { timeout: 120000 }); };
  const tileNames = () => display.evaluate(() => [...document.querySelectorAll('.tile .tag-name')].map((n) => n.textContent));
  /** Simulations-Index eines Spielers anhand seines Namens (Kacheln und Spieler stehen in derselben Reihenfolge). */
  const indexOf = async (name) => (await tileNames()).indexOf(name);

  // ── Handys ──
  const phones = [];
  diag = async () => {
    console.log('LOGS:', logs.join('\n') || '(keine)');
    console.log('Phase:', await phase().catch(() => '?'), '| health:', await (await fetch(BASE + '/health')).text());
    await display.screenshot({ path: `${out}/x-lobby-display.png` }).catch(() => {});
    for (const p of phones) {
      if (p.page.isClosed()) continue;
      console.log(p.name, await p.page.evaluate(() => ({ join: !document.querySelector('.join')?.hidden, lobby: !document.querySelector('.lobby')?.hidden, pad: !document.querySelector('.pad')?.hidden,
        watch: !document.querySelector('.watch')?.hidden, mode: document.querySelector('.pad')?.dataset.mode, veil: document.querySelector('.veil-text')?.textContent, msg: document.querySelector('.join .message')?.textContent })).catch((e) => e.message));
    }
  };

  /** Echte Touch-Punkte über CDP (auch mehrere gleichzeitig) für eine Handy-Seite. */
  async function touchFor(ctx, page) {
    const cdp = await ctx.newCDPSession(page);
    let points = [];
    const send = (type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p) => ({ x: p.x, y: p.y, id: p.id, radiusX: 8, radiusY: 8, force: 1 })) });
    const center = async (selector) => { const b = await page.locator(selector).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, b }; };
    const down = async (id, x, y) => { points.push({ id, x, y }); await send(points.length === 1 ? 'touchStart' : 'touchMove'); };
    const move = async (id, x, y) => { const p = points.find((q) => q.id === id); p.x = x; p.y = y; await send('touchMove'); };
    const up = async (id) => { points = points.filter((q) => q.id !== id); await send(points.length === 0 ? 'touchEnd' : 'touchMove'); };
    const tapAt = async (selector) => { const c = await center(selector); await down(9, c.x, c.y); await up(9); };
    return { center, down, move, up, tapAt };
  }

  async function openPhone(name) {
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
    if (process.env.E2E_NO_RTC) await ctx.addInitScript(() => localStorage.setItem('krawall.rtc', 'off'));
    const page = await ctx.newPage();
    watch(page, name);
    await page.goto(joinUrl, { waitUntil: 'load' });
    await page.fill('.join .name', name);
    await page.locator('.go').tap();
    const phone = { name, ctx, page, touch: await touchFor(ctx, page) };
    phones.push(phone);
    return phone;
  }
  const byName = (name) => phones.find((p) => p.name === name);
  const inLobby = (phone) => phone.page.waitForSelector('.lobby:not([hidden])', { timeout: 20000 });

  // ═══ A) Zwei Handys: Farbe und Golfer wählen ═══
  const simi = await openPhone('Simi');
  await inLobby(simi);
  const thomas = await openPhone('Thomas');
  await inLobby(thomas);
  await display.waitForFunction(() => document.querySelectorAll('.lobby-card:not(.empty)').length === 2, null, { timeout: 15000 });
  let c = await cards();
  check('Erster Spieler ist VIP, der zweite nicht', c[0].name === 'Simi' && c[0].vip && c[1].name === 'Thomas' && !c[1].vip, JSON.stringify(c.map((x) => [x.name, x.vip])));
  check('Nur der VIP sieht den Start-Knopf', (await simi.page.locator('.start').isVisible()) && !(await thomas.page.locator('.start').isVisible()));
  check('Zwei Spieler haben verschiedene Farben', c[0].color !== c[1].color, `${c[0].color} / ${c[1].color}`);

  // Thomas nimmt eine freie Farbe; die von Simi ist für ihn gesperrt.
  const swatches = await thomas.page.evaluate(() => [...document.querySelectorAll('.lobby .swatch')].map((s) => ({ taken: s.classList.contains('taken'), active: s.classList.contains('active'), disabled: s.disabled })));
  check('Vergebene Farbe ist am Handy gesperrt', swatches.filter((s) => s.taken && s.disabled).length === 1 && swatches.filter((s) => s.active).length === 1, JSON.stringify(swatches));
  const freeIndex = swatches.findIndex((s) => !s.taken && !s.active);
  const before = c[1].color;
  await thomas.page.locator('.lobby .swatch').nth(freeIndex).tap();
  await display.waitForFunction((old) => { const card = document.querySelectorAll('.lobby-card:not(.empty)')[1]; return card && card.style.getPropertyValue('--player') !== old; }, before, { timeout: 10000 });
  check('Farbwechsel am Handy erscheint auf dem Display', (await cards())[1].color !== before);
  await simi.page.waitForFunction((i) => document.querySelectorAll('.lobby .swatch')[i].classList.contains('taken'), freeIndex, { timeout: 10000 });
  check('Die neue Farbe ist sofort für die anderen gesperrt', true);
  // Golfer wechseln
  await thomas.page.locator('.char-step').nth(1).tap();
  await thomas.page.locator('.char-step').nth(1).tap();
  await display.waitForFunction(() => document.querySelectorAll('.lobby-card:not(.empty)')[1]?.querySelector('.lc-character').textContent === 'Putt-Paula', null, { timeout: 10000 });
  check('Golfer-Wahl am Handy erscheint auf dem Display', true);

  // ═══ B) Acht Spieler, der neunte schaut zu ═══
  for (const name of NAMES.slice(2)) await inLobby(await openPhone(name));
  await display.waitForFunction(() => document.querySelectorAll('.lobby-card:not(.empty)').length === 8, null, { timeout: 20000 });
  c = await cards();
  check('Acht Handys sind in der Lobby', c.map((x) => x.name).join(',') === NAMES.join(','), c.map((x) => x.name).join(','));
  check('Alle acht haben verschiedene Farben', new Set(c.map((x) => x.color)).size === 8, c.map((x) => x.color).join(' '));
  check('Karten stehen von links nach rechts in Beitritts-Reihenfolge', c.every((x, i) => i === 0 || x.x > c[i - 1].x));
  const neun = await openPhone('Neun');
  await inLobby(neun);
  await display.waitForFunction(() => /1 schaut zu/.test(document.querySelector('.lobby-spectators')?.textContent ?? ''), null, { timeout: 10000 });
  check('Der neunte ist Zuschauer (Display)', (await cards()).length === 8);
  check('Der neunte sieht den Hinweis und keinen Bereit-Knopf', /Alle 8 Plätze sind belegt/.test(await neun.page.textContent('.lobby-note')) && !(await neun.page.locator('.ready').isVisible()));

  // ═══ C) Bereit, Entfernen, Nachrücken ═══
  for (const name of NAMES.slice(0, 7)) await byName(name).page.locator('.ready').tap();
  await display.waitForFunction(() => document.querySelector('.lobby-status')?.textContent === '7 von 8 bereit', null, { timeout: 10000 });
  check('Display zählt mit: 7 von 8 bereit', true);
  check('Start bleibt gesperrt, bis alle bereit sind', await simi.page.locator('.start').isDisabled());
  check('VIP sieht, auf wen gewartet wird', /Warte auf: Jonas/.test(await simi.page.textContent('.lobby-note')), await simi.page.textContent('.lobby-note'));
  // VIP entfernt Jonas (zweimal tippen)
  const kick = simi.page.locator('.person', { hasText: 'Jonas' }).locator('.kick');
  await kick.tap();
  await simi.page.locator('.person', { hasText: 'Jonas' }).locator('.kick.sure').tap();
  const jonas = byName('Jonas');
  await jonas.page.waitForSelector('.join:not([hidden])', { timeout: 10000 });
  check('Entfernter Spieler landet mit Erklärung auf dem Beitritts-Bildschirm', /VIP hat dich aus dem Raum entfernt/.test(await jonas.page.textContent('.join .message')), await jonas.page.textContent('.join .message'));
  await display.waitForFunction(() => [...document.querySelectorAll('.lobby-card:not(.empty) .lc-text')].some((n) => n.textContent === 'Neun'), null, { timeout: 10000 });
  c = await cards();
  check('Zuschauer rückt auf den freien Platz nach', c.length === 8 && c[7].name === 'Neun' && new Set(c.map((x) => x.color)).size === 8, c.map((x) => x.name).join(','));
  await neun.page.waitForSelector('.ready:not([hidden])', { timeout: 10000 });
  await neun.page.locator('.ready').tap();
  await simi.page.waitForFunction(() => !document.querySelector('.start').disabled, null, { timeout: 10000 });
  await display.waitForFunction(() => /Alle bereit – 👑 Simi startet am Handy/.test(document.querySelector('.lobby-status')?.textContent ?? ''), null, { timeout: 10000 });
  check('Alle bereit: Display nennt den VIP, Start ist frei', true);
  await display.waitForTimeout(800);
  await display.screenshot({ path: `${out}/m3-1-lobby.png` });
  await simi.page.screenshot({ path: `${out}/m3-2-handy-lobby.png` });
  const order = [...NAMES.slice(0, 7), 'Neun'];

  // ═══ D) Start: Countdown, acht Kacheln ═══
  await simi.page.locator('.start').tap();
  await waitPhase('holeIntro');
  await display.waitForFunction(() => document.querySelectorAll('.tile').length === 8, null, { timeout: 30000 });
  const rects = await display.evaluate(() => [...document.querySelectorAll('.tile')].map((t) => { const r = t.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; }));
  check('Acht Kacheln im 4x2-Raster', rects.every((r) => r[2] === 320 && r[3] === 360) && new Set(rects.map((r) => `${r[0]}/${r[1]}`)).size === 8, JSON.stringify(rects));
  check('Kacheln tragen die Namen in Beitritts-Reihenfolge', (await tileNames()).join(',') === order.join(','), (await tileNames()).join(','));
  check('Acht Golfer stehen am Abschlag', (await players()).length === 8);
  for (const name of order) await byName(name).page.waitForSelector('.pad:not([hidden])', { timeout: 20000 });
  check('Alle acht Handys zeigen den Controller', true);
  // Im Countdown zählt ein Schlag noch nicht.
  const early = await simi.touch.center('.shotbtn');
  await simi.touch.down(1, early.x, early.y);
  await display.waitForTimeout(400);
  await display.screenshot({ path: `${out}/m3-3-countdown.png` });
  await simi.touch.up(1);
  await waitPhase('playing');
  await simWait(0.6);
  check('Vor dem "Los!" kann niemand schlagen', (await players()).every((p) => p.strokes === 0 && p.charge === null));

  // ═══ E) Alle acht schlagen gleichzeitig ab ═══
  const starts = await players();
  for (const name of order) { const p = byName(name); const b = await p.touch.center('.shotbtn'); await p.touch.down(1, b.x, b.y); }
  await display.waitForFunction(() => window.game.world.players.every((p) => (p.charge ?? 0) >= 0.3), null, { timeout: 60000 });
  await display.screenshot({ path: `${out}/m3-4-acht-laden.png` });
  for (const name of order) await byName(name).touch.up(1);
  await display.waitForFunction(() => window.game.world.players.every((p) => p.strokes === 1), null, { timeout: 30000 });
  check('Acht Handys schlagen gleichzeitig ab', true);
  await simWait(2);
  const after = await players();
  check('Jeder Ball ist unterwegs', after.every((p, i) => Math.hypot(p.ball[0] - starts[i].ball[0], p.ball[1] - starts[i].ball[1]) > 10));
  await simi.page.waitForFunction(() => /1 Schlag ·/.test(document.querySelector('.bar .stats')?.textContent ?? ''), null, { timeout: 10000 });
  check('Jedes Handy zeigt seinen eigenen Stand', /Platz · \d+ P · 1 Schlag ·/.test(await byName('Nora').page.textContent('.bar .stats')), await byName('Nora').page.textContent('.bar .stats'));

  // Jedes Handy steuert nur seinen Golfer: Max springt, Paul läuft.
  await byName('Max').page.waitForFunction(() => document.querySelector('.pad')?.dataset.mode === 'run', null, { timeout: 20000 });
  await byName('Max').touch.tapAt('.run .jump');
  const maxIndex = order.indexOf('Max');
  const jumped = await display.waitForFunction((i) => !window.game.world.players[i].grounded, maxIndex, { timeout: 10000 }).then(() => true, () => false);
  check('Sprung von Max bewegt nur Max', jumped);
  const paulIndex = order.indexOf('Paul');
  const paul = byName('Paul');
  // Ist Pauls Ball im Wasser gelandet (Wind ist zufällig), liegt er wieder neben ihm – dann wäre er im
  // Schlagmodus. Für diese Prüfung den Ball weit voraus legen, damit Paul läuft.
  await display.evaluate((i) => { const w = window.game.world; const b = w.players[i].ball; const x = b.pos.x; const z = b.pos.z + 40; b.place(x, w.groundY(x, z) + b.radius, z); }, paulIndex);
  await paul.page.waitForFunction(() => document.querySelector('.pad')?.dataset.mode === 'run', null, { timeout: 20000 });
  const p0 = await players();
  const stick = await paul.touch.center('.zone.stick');
  await paul.touch.down(1, stick.x, stick.y);
  await paul.touch.move(1, stick.x, stick.y - 60);
  // Bis Paul sichtbar unterwegs ist (das Lauftempo selbst prüft handy.e2e.cjs mit einem Handy).
  await display.waitForFunction(([i, x, z]) => { const p = window.game.world.players[i]; return Math.hypot(p.pos.x - x, p.pos.z - z) > 3.5; }, [paulIndex, p0[paulIndex].pos[0], p0[paulIndex].pos[1]], { timeout: 60000 }).catch(() => {});
  await paul.touch.up(1);
  const p1 = await players();
  const moved = p1.map((p, i) => Math.hypot(p.pos[0] - p0[i].pos[0], p.pos[1] - p0[i].pos[1]));
  // Steht ein anderer Golfer direkt neben Paul (Ball am Abschlag zurückgelegt), darf Paul ihn anrempeln.
  check('Joystick von Paul bewegt nur Paul', moved[paulIndex] > 3 && moved.every((d, i) => i === paulIndex || i === maxIndex || d < 2), moved.map((d) => d.toFixed(1)).join(' '));

  // Latenz pro Handy
  await display.keyboard.press('KeyB');
  await display.waitForFunction(() => (document.querySelector('.debug')?.textContent.match(/Umlauf \d+ ms/g) ?? []).length === 8, null, { timeout: 20000 }).catch(() => {});
  const debug = await display.textContent('.debug');
  check('Debug-Overlay zeigt die Latenz aller acht Handys', (debug.match(/Umlauf \d+ ms/g) ?? []).length === 8, debug.split('\n').filter((l) => l.startsWith('Handy')).join(' | '));
  check('Ab drei Kacheln: Schatten-Kleckse statt Schattenkarte', /Schatten Kleckse/.test(debug));
  await display.keyboard.press('KeyB');
  await display.waitForTimeout(600);
  await display.screenshot({ path: `${out}/m3-5-acht-kacheln.png` });
  await paul.page.screenshot({ path: `${out}/m3-6-handy-lauf.png` });

  // ═══ F) Verbindung weg und zurück ═══
  const lena = byName('Lena');
  const lenaIndex = order.indexOf('Lena');
  await lena.page.close();
  await display.waitForFunction((i) => document.querySelectorAll('.tile')[i].querySelector('.lost.show') !== null, lenaIndex, { timeout: 40000 });
  check('Display zeigt in Lenas Kachel das getrennte Handy', /Platz bleibt noch \d+ s frei/.test(await display.evaluate((i) => document.querySelectorAll('.tile')[i].querySelector('.lost').textContent, lenaIndex)));
  check('Die anderen Kacheln sind nicht betroffen', (await display.evaluate(() => document.querySelectorAll('.tile .lost.show').length)) === 1);
  await display.screenshot({ path: `${out}/m3-7-getrennt.png` });
  // Währenddessen spielt Nora weiter.
  const nora = byName('Nora');
  const noraIndex = order.indexOf('Nora');
  await display.evaluate((i) => { const w = window.game.world; const p = w.players[i]; const b = p.ball; p.teleport(b.pos.x, w.groundY(b.pos.x, b.pos.z - 1.2), b.pos.z - 1.2, 0); }, noraIndex);
  await nora.page.waitForFunction(() => document.querySelector('.pad')?.dataset.mode === 'shot', null, { timeout: 30000 });
  const nb = await nora.touch.center('.shotbtn');
  await nora.touch.down(1, nb.x, nb.y);
  await display.waitForFunction((i) => (window.game.world.players[i].charge ?? 0) >= 0.2, noraIndex, { timeout: 30000 });
  await nora.touch.up(1);
  await display.waitForFunction((i) => window.game.world.players[i].strokes === 2, noraIndex, { timeout: 20000 });
  check('Während ein Handy getrennt ist, spielen die anderen weiter', true);
  // Lena lädt die Seite neu: Das Handy kehrt von selbst in denselben Golfer zurück.
  lena.page = await lena.ctx.newPage();
  watch(lena.page, 'Lena-neu');
  await lena.page.goto(joinUrl, { waitUntil: 'load' });
  await lena.page.waitForSelector('.pad:not([hidden])', { timeout: 20000 });
  lena.touch = await touchFor(lena.ctx, lena.page);
  await display.waitForFunction(() => document.querySelectorAll('.tile .lost.show').length === 0, null, { timeout: 20000 });
  check('Reconnect: Lena ist zurück in ihrem Golfer (Schläge bleiben)', (await players())[lenaIndex].strokes === 1);
  await lena.page.waitForFunction(() => /Mooslichtung/.test(document.querySelector('.bar .hole')?.textContent ?? ''), null, { timeout: 10000 });
  check('Nach dem Reconnect hat das Handy wieder Loch-Infos und Farbe', (await lena.page.evaluate(() => getComputedStyle(document.querySelector('.pad')).getPropertyValue('--player'))) === (await display.evaluate((i) => document.querySelectorAll('.tile')[i].style.getPropertyValue('--player'), lenaIndex)));

  // ═══ G) Nachzügler schaut zu ═══
  const spaet = await openPhone('Spaet');
  await spaet.page.waitForSelector('.watch:not([hidden])', { timeout: 20000 });
  await spaet.page.waitForFunction(() => document.querySelectorAll('.watch .rank-row').length === 8, null, { timeout: 15000 }).catch(() => {});
  check('Nachzügler sieht die Rangliste aller acht', (await spaet.page.locator('.watch .rank-row').count()) === 8);
  check('Runde bleibt bei acht Golfern', (await players()).length === 8);
  await spaet.page.screenshot({ path: `${out}/m3-8-handy-zuschauer.png` });

  // ═══ H) Mia verlässt die Runde ═══
  const mia = byName('Mia');
  await mia.touch.tapAt('.bar .leave');
  await mia.page.waitForSelector('.menu.show', { timeout: 5000 });
  check('Nicht-VIP sieht im Menü kein "Match beenden"', !(await mia.page.locator('.menu-item').first().isVisible()));
  await mia.touch.tapAt('.menu-item.danger');
  await display.waitForFunction(() => document.querySelectorAll('.tile').length === 7, null, { timeout: 15000 });
  const left = order.filter((n) => n !== 'Mia');
  check('Golfer und Kachel von Mia sind weg', (await players()).length === 7 && (await tileNames()).join(',') === left.join(','), (await tileNames()).join(','));
  await display.waitForFunction(() => !document.querySelector('.spare').classList.contains('hidden') && document.querySelectorAll('.spare-row').length === 7, null, { timeout: 10000 }).catch(() => {});
  check('Freie Kachel zeigt die Rangliste', (await display.locator('.spare-row').count()) === 7 && (await display.locator('.spare').isVisible()));
  await display.waitForTimeout(500);
  await display.screenshot({ path: `${out}/m3-9-sieben-kacheln.png` });

  // ═══ I) Alle lochen ein -> Ergebnis ═══
  // Die Bälle werden nacheinander neben das Loch gelegt und rollen hinein (der Weg dorthin ist oben geprüft).
  const holeOrder = ['Nora', 'Simi', 'Neun', 'Thomas', 'Paul', 'Max', 'Lena'];
  for (const name of holeOrder) {
    const i = await indexOf(name);
    await display.evaluate((index) => { const w = window.game.world; const p = w.players[index]; const h = w.holePos;
      p.ball.place(h.x, h.y + p.ball.radius, h.z - 0.9); p.ball.launch({ x: 0, y: 0, z: 1.5 }, 0, p.id); }, i);
    await display.waitForFunction((index) => window.game.world.players[index].mode === 'finished', i, { timeout: 60000 });
    if (name === 'Nora') {
      await nora.page.waitForFunction(() => /Eingelocht/.test(document.querySelector('.veil-text')?.textContent ?? ''), null, { timeout: 15000 });
      check('Eingelocht: Handy zeigt Punkte und Platz, die anderen spielen noch', /120 Punkte · 1\. Platz/.test(await nora.page.textContent('.veil-sub')) && /Die anderen spielen noch/.test(await nora.page.textContent('.veil-wait')), `${await nora.page.textContent('.veil-sub')} | ${await nora.page.textContent('.veil-wait')}`);
      check('Das erste Einlochen startet die Schlussphase für die anderen', (await phase()) === 'finishCountdown');
      await display.evaluate(() => { window.game.currentMatch.phaseLeft = 600; }); // der Test legt die Bälle gemächlich ins Loch
    }
  }
  await waitPhase('holeResult');
  await display.evaluate(() => { window.game.currentMatch.phaseLeft = 600; }); // Zeit zum Prüfen
  const result = await display.evaluate(() => [...document.querySelectorAll('.result-row')].map((r) => `${r.querySelector('.rr-place').textContent}${r.querySelector('.rr-name').textContent}`));
  check('Ergebnistafel reiht alle sieben nach Punkten (hier: in der Reihenfolge des Einlochens)', result.join(',') === holeOrder.map((n, i) => `${i + 1}.${n}`).join(','), result.join(','));
  const first = await display.evaluate(() => { const r = document.querySelector('.result-row'); return [r.querySelector('.rr-detail').textContent, r.querySelector('.rr-gain').textContent, r.querySelector('.rr-total').textContent]; });
  check('Jeder Punkt ist erklärt', first.join(' | ') === '1. im Loch +100 · 2 Schläge unter Par +20 | +120 | 120', first.join(' | '));
  await simi.page.waitForSelector('.again.show:not(.second)', { timeout: 15000 });
  check('VIP kann die Wartezeit überspringen ("Weiter")', (await simi.page.locator('.again.show').count()) === 1 && (await simi.page.textContent('.again.show')) === 'Weiter');
  const max = byName('Max').page;
  await max.waitForFunction(() => /Loch 1\/3/.test(document.querySelector('.veil-text')?.textContent ?? ''), null, { timeout: 15000 });
  check('Alle anderen sehen ihre Punkte und warten', /Loch 1\/3: \+60 Punkte/.test(await max.textContent('.veil-text')) && /Nächstes Loch in \d+ s/.test(await max.textContent('.veil-wait')) && (await max.locator('.again.show').count()) === 0, `${await max.textContent('.veil-text')} | ${await max.textContent('.veil-wait')}`);
  await display.waitForTimeout(600);
  await display.screenshot({ path: `${out}/m3-10-ergebnis.png` });
  await simi.page.screenshot({ path: `${out}/m3-11-handy-ergebnis.png` });

  // ═══ J) Der VIP beendet das Match über das Menü: zurück in die Lobby, der Nachzügler rückt nach ═══
  await simi.touch.tapAt('.bar .leave');
  await simi.page.waitForSelector('.menu.show', { timeout: 5000 });
  await simi.touch.tapAt('.menu-item.end-match');
  await waitPhase('lobby');
  await display.waitForFunction(() => [...document.querySelectorAll('.lobby-card:not(.empty) .lc-text')].some((n) => n.textContent === 'Spaet'), null, { timeout: 15000 }).catch(() => {});
  c = await cards();
  check('Nachzügler spielt ab der nächsten Lobby mit', c.map((x) => x.name).join(',') === [...left, 'Spaet'].join(','), c.map((x) => x.name).join(','));
  check('Nach der Runde melden sich alle neu bereit', c.every((x) => x.status === 'wählt noch …'), c.map((x) => x.status).join(','));
  await spaet.page.waitForSelector('.lobby:not([hidden]) .ready:not([hidden])', { timeout: 10000 });
  check('Alle Handys sind zurück in der Lobby', (await Promise.all(left.map((n) => byName(n).page.locator('.lobby').isVisible()))).every(Boolean));

  // ═══ K) VIP geht: Der Nächste übernimmt ═══
  await simi.page.locator('.lobby .leave:not(.sicht)').tap();
  await simi.page.locator('.lobby .leave.sure').tap();
  await display.waitForFunction(() => { const first = document.querySelector('.lobby-card:not(.empty)'); return first?.querySelector('.lc-text').textContent === 'Thomas' && !first.querySelector('.lc-crown').hidden; }, null, { timeout: 15000 });
  check('Verlässt der VIP den Raum, wird der nächste Spieler VIP', true);
  await thomas.page.waitForSelector('.start:not([hidden])', { timeout: 10000 });
  check('Der neue VIP bekommt den Start-Knopf', true);

  // ═══ L) Display neu laden: Raum bleibt, Handys melden sich wieder ═══
  await display.reload({ waitUntil: 'load' });
  await display.waitForFunction((r) => document.querySelector('.join-lobby .join-code')?.textContent === r, room, { timeout: 30000 });
  check('Neu geladenes Display behält seinen Raum-Code', true);
  await display.waitForFunction(() => document.querySelectorAll('.lobby-card:not(.empty)').length === 7, null, { timeout: 20000 });
  c = await cards();
  check('Alle Handys melden sich beim neu geladenen Display wieder an – in der alten Reihenfolge', c.map((x) => x.name).join(',') === [...left.slice(1), 'Spaet'].join(','), c.map((x) => x.name).join(','));
  check('Der VIP bleibt nach dem Neuladen derselbe', c.filter((x) => x.vip).map((x) => x.name).join(',') === 'Thomas', c.filter((x) => x.vip).map((x) => x.name).join(','));
  await thomas.page.waitForSelector('.lobby:not([hidden])', { timeout: 10000 });
  check('Handys bleiben dabei in der Lobby', true);

  check('Keine Fehler oder Warnungen in den Browser-Konsolen', logs.length === 0, logs.join(' | '));
  console.log(failed === 0 ? '\nALLE PRÜFUNGEN BESTANDEN' : `\n${failed} PRÜFUNG(EN) FEHLGESCHLAGEN`);
  await browser.close();
  process.exit(failed === 0 ? 0 : 1);
})().catch(async (e) => { console.error('E2E abgebrochen:', e.message); await diag(); process.exit(1); });
