// End-to-End-Test für Meilenstein 5: Items, Nahkampf, Stun und Trefferschutz mit zwei Handys.
// Prüft Item-Boxen und Roulette, Item-Karten am Handy (Tippen = einsetzen, Halten = zielen mit Vorschau auf dem
// Display, nach oben ziehen = wegwerfen, nach unten = abbrechen), Käseglocke, Nahkampf mit
// Stun und dreistufigem Schutz, Suchdackel mit Lock-on-Warnung, Korkenknaller, Tröööte, den Killfeed und
// die Punkte für Knockouts samt Erklärung auf der Ergebnistafel.
//
// Die Spieler werden für jede Szene an eine freie Stelle des Fairways gestellt (window.game.world), damit
// der Test nicht vom Zufall der Boxen abhängt. Wirkung und Zahlen der Items prüfen die Unit-Tests.
//
// Meldungen des GPU-Treibers ("GL Driver Message … GPU stall due to ReadPixels") kommen vom Software-Renderer
// beim Screenshot und zählen nicht als Fehler.
//
// Voraussetzung: Die Server laufen ("npm run dev" oder "npm run build && npm start") und Playwright
// samt Chromium ist installiert. Aufruf:  npm run e2e:kampf   (andere Adresse: E2E_BASE=http://localhost:8787)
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
  const calm = (i) => display.evaluate((index) => { const p = window.game.world.players[index]; p.invulnerableLeft = 0; p.shieldLeft = 0; p.stunLeft = 0; if (p.mode === 'stunned') { p.mode = 'normal'; p.koPhase = null; } }, i);
  const waitSim = (fn, arg, timeout = 30000) => display.waitForFunction(fn, arg, { timeout });
  const feed = () => display.evaluate(() => [...document.querySelectorAll('.feed-entry')].map((n) => n.textContent));

  const phones = [];
  diag = async () => {
    console.log('LOGS:', logs.join('\n') || '(keine)');
    console.log('Phase:', await display.evaluate(() => window.game.phaseName).catch(() => '?'), '| Spieler:', JSON.stringify([await st(0).catch(() => null), await st(1).catch(() => null)]));
    await display.screenshot({ path: `${out}/x-kampf-display.png` }).catch(() => {});
    for (const p of phones) await p.page.screenshot({ path: `${out}/x-kampf-${p.name}.png` }).catch(() => {});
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
    /** Karte halten und zu einem anderen Element ziehen (✕ oder 🗑) – ohne loszulassen. */
    const dragTo = async (selector, target, holdMs = 400) => {
      const c = await center(selector);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y, id: 1 }] });
      await page.waitForTimeout(holdMs);
      const t = await center(target);
      for (let i = 1; i <= 8; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: c.x + ((t.x - c.x) * i) / 8, y: c.y + ((t.y - c.y) * i) / 8, id: 1 }] });
        await page.waitForTimeout(16);
      }
    };
    const phone = { name, page, cdp, center, down, up, tap, drag, dragTo };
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

  // ═══ A) Item-Boxen einsammeln ═══
  const crates = await display.evaluate(() => window.game.world.items.crates.map((c) => [c.pos.x, c.pos.z, c.respawnLeft, c.row, c.pos.y - window.game.world.groundY(c.pos.x, c.pos.z)]));
  check('Auf dem Loch schweben Item-Boxen in Reihen quer zum Weg und einzeln', crates.length >= 10 && crates.filter((c) => c[3]).length >= 6 && crates.some((c) => !c[3]) && crates.every((c) => c[2] === 0 && c[4] > 0.8), `${crates.length} Boxen, ${crates.filter((c) => c[3]).length} in Reihen`);
  const single = crates.findIndex((c) => !c[3]);
  await put(0, crates[single][0], crates[single][1]);
  await waitSim(() => window.game.world.players[0].roulette !== null, null, 15000);
  await simi.page.waitForFunction(() => document.querySelector('.pad .slot.spinning') !== null, null, { timeout: 5000 });
  check('Durchlaufen lässt die Box platzen; Display und Handy drehen ein kurzes Item-Roulette', (await st(0)).items.every((x) => x === null) && (await display.evaluate(() => document.querySelector('.tile .slot.spinning') !== null)));
  await waitSim(() => window.game.world.players[0].items.some((x) => x !== null), null, 15000);
  const picked = (await st(0)).items[0];
  const respawn = await display.evaluate((i) => window.game.world.items.crates[i].respawnLeft, single);
  check('Nach dem Roulette steckt das Item im Slot; die Box kommt nach rund 6 s zurück', picked !== null && respawn > 1 && respawn <= 6, `${picked}, noch ${respawn.toFixed(1)} s`);
  await simi.page.waitForFunction(() => document.querySelector('.pad .slot.filled') !== null, null, { timeout: 10000 });
  check('Handy zeigt das Item als Karte mit Kurzbeschreibung', (await simi.page.locator('.pad .slot.filled').count()) === 1 && (await simi.page.textContent('.pad .slot.filled .slot-label')).length > 3, await simi.page.textContent('.pad .slot.filled'));
  await simi.page.waitForFunction(() => document.querySelector('.pad .pickup-card.show') !== null, null, { timeout: 10000 });
  const pickupCard = await simi.page.textContent('.pad .pickup-card');
  check('Handy erklärt beim Einsammeln auf einer Karte, was das Item tut und wie man es einsetzt', /Neu!/.test(pickupCard) && /ntippen|halten/.test(pickupCard) && pickupCard.length > 40, pickupCard);
  await simi.page.screenshot({ path: `${out}/m5-0-handy-pickup.png` });
  check('Display zeigt das Item in der Kachel, mit Kurzbeschreibung', (await display.evaluate(() => [...document.querySelectorAll('.tile')[0].querySelectorAll('.slot.filled')].map((n) => n.textContent)))[0]?.length > 4);

  // ═══ B) Item-Karten: Antippen setzt ein, Halten zielt, auf ✕ bricht ab, auf 🗑 wirft weg ═══
  await put(0, 0, 14);
  await put(1, 6, 14);
  await run(simi);
  await give(0, 'espresso', 'kaeseglocke', 'suchdackel');
  await simi.page.waitForFunction(() => document.querySelectorAll('.pad .slot.filled').length === 3, null, { timeout: 10000 });
  const cards = await simi.page.evaluate(() => [...document.querySelectorAll('.pad .slot')].map((s) => s.textContent));
  check('Drei Karten mit Icon und Kurzbeschreibung', cards.join(' | ').replace(/\u00a0/g, ' ') === '☕Tempo +40 % | 🛡️Schild 6 s | 🐕Zielsuch-Rakete', cards.join(' | '));
  check('Es gibt keinen extra Item-Knopf mehr', (await simi.page.locator('.run .item').count()) === 0);
  await simi.page.screenshot({ path: `${out}/m5-1-handy-items.png` });
  await simi.tap('.pad .slot:nth-child(2)');
  await waitSim(() => window.game.world.players[0].shieldLeft > 4);
  let s = await st(0);
  check('Antippen setzt das Item sofort ein: Käseglocke aktiv, Karte leer', s.shield > 4 && s.items[1] === null && s.items[0] === 'espresso', JSON.stringify(s.items));
  await display.waitForFunction(() => /🛡️ \d s/.test(document.querySelectorAll('.tile')[0].querySelector('.chips').textContent), null, { timeout: 10000 });
  check('Kachel zeigt die Restzeit der Käseglocke', true);
  await display.screenshot({ path: `${out}/m5-2-kaeseglocke.png` });
  // Halten: Detail-Panel und die Felder ✕/🗑 am Handy – eingesetzt wird noch nichts.
  await simi.drag('.pad .slot:nth-child(1)', 0, 0, 450);
  await waitSim(() => window.game.world.players[0].aimingItem === true);
  await simi.page.waitForSelector('.item-detail.show', { timeout: 5000 });
  const detail = await simi.page.textContent('.item-detail');
  check('Halten zeigt am Handy, was das Item tut und wie man es einsetzt', /Doppelter Espresso/.test(detail) && /Loslassen = einsetzen/.test(detail) && /✕/.test(detail), detail);
  check('Beim Zielen erscheinen die Felder ✕ (abbrechen) und 🗑 (wegwerfen)', await simi.page.locator('.item-zone.cancel').isVisible() && await simi.page.locator('.item-zone.drop').isVisible());
  check('Halten setzt nichts ein', (await st(0)).espresso === 0);
  await simi.up();
  await waitSim(() => window.game.world.players[0].espressoLeft > 0);
  s = await st(0);
  check('Loslassen nach dem Halten setzt ein', s.espresso > 0 && s.items[0] === null && !(await display.evaluate(() => window.game.world.players[0].aimingItem)), JSON.stringify(s.items));
  await give(0, 'espresso', 'suchdackel');
  await display.evaluate(() => { const p = window.game.world.players[0]; p.espressoLeft = 0; });
  await simi.page.waitForFunction(() => document.querySelectorAll('.pad .slot.filled').length === 2, null, { timeout: 10000 });
  await simi.dragTo('.pad .slot:nth-child(1)', '.item-zone.drop');
  await simi.page.waitForFunction(() => document.querySelector('.item-detail.show')?.dataset.action === 'drop', null, { timeout: 5000 });
  check('Auf 🗑 gezogen wird die Karte rot', await simi.page.evaluate(() => document.querySelector('.pad .slot:nth-child(1)').classList.contains('dropping') && document.querySelector('.item-zone.drop').classList.contains('hot')));
  await simi.page.screenshot({ path: `${out}/m5-1b-handy-wegwerfen.png` });
  await simi.up();
  await waitSim(() => window.game.world.players[0].items[0] === null);
  s = await st(0);
  check('Auf 🗑 loslassen wirft das Item weg', s.items[0] === null && s.items[1] === 'suchdackel' && s.espresso === 0, JSON.stringify(s.items));
  // Auf ✕ ziehen bricht ab – das Item bleibt.
  await simi.dragTo('.pad .slot:nth-child(2)', '.item-zone.cancel');
  await simi.page.waitForFunction(() => document.querySelector('.item-zone.cancel.hot') !== null, null, { timeout: 5000 });
  await simi.page.screenshot({ path: `${out}/m11-handy-abbrechen.png` });
  await simi.up();
  await display.waitForTimeout(300);
  s = await st(0);
  check('Auf ✕ loslassen bricht ab: Item bleibt, kein Dackel unterwegs', s.items[1] === 'suchdackel' && (await display.evaluate(() => window.game.world.items.rockets.length)) === 0 && !(await display.evaluate(() => window.game.world.players[0].aimingItem)), JSON.stringify(s.items));
  // Beim Zielen weiterlaufen: ein Daumen hält die Karte, der andere schiebt den Joystick.
  {
    const c = await simi.center('.pad .slot:nth-child(2)');
    const j = await simi.center('.zone.stick');
    const touch = (type, points) => simi.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    await touch('touchStart', [{ x: c.x, y: c.y, id: 1 }]);
    await simi.page.waitForTimeout(300);
    await touch('touchStart', [{ x: c.x, y: c.y, id: 1 }, { x: j.x, y: j.y, id: 2 }]);
    const before = (await st(0)).pos;
    for (let i = 1; i <= 25; i++) {
      await touch('touchMove', [{ x: c.x, y: c.y, id: 1 }, { x: j.x, y: j.y - Math.min(60, i * 10), id: 2 }]);
      await simi.page.waitForTimeout(30);
    }
    const aiming = await display.evaluate(() => window.game.world.players[0].aimingItem);
    const after = (await st(0)).pos;
    const z = await simi.center('.item-zone.cancel');
    await touch('touchMove', [{ x: z.x, y: z.y, id: 1 }, { x: j.x, y: j.y, id: 2 }]);
    await simi.page.waitForTimeout(50);
    await touch('touchEnd', []);
    check('Beim Zielen läuft man mit dem Joystick weiter', aiming && Math.hypot(after[0] - before[0], after[1] - before[1]) > 1.5, `${Math.hypot(after[0] - before[0], after[1] - before[1]).toFixed(1)} m`);
    await display.waitForTimeout(200);
    check('… und auf ✕ abgebrochen bleibt das Item', (await st(0)).items[1] === 'suchdackel');
  }

  // ═══ C) Nahkampf: leichter Knockout (~5 m), Punkte, danach kurz nicht treffbar ═══
  await calm(0);
  await put(0, 0, 14, 0);
  await put(1, 0, 15.3, Math.PI);
  await run(lena);
  await simi.tap('.run .club');
  await waitSim(() => window.game.world.players[1].mode === 'stunned');
  const koMelee = await display.evaluate(() => window.game.world.players[1].koLevel);
  check('Schlägerschwung: leichter Knockout (Stufe 1), der Gegner fliegt davon', koMelee === 1, `Stufe ${koMelee}`);
  await lena.page.waitForFunction(() => /Weggeflogen/.test(document.querySelector('.veil-text')?.textContent ?? ''), null, { timeout: 10000 });
  check('Das Handy der Getroffenen zeigt den Flug', true, await lena.page.textContent('.veil-text'));
  check('Killfeed nennt Angreifer und Opfer', (await feed()).includes('🏌️ Simi → Lena'), (await feed()).join(' | '));
  await simi.page.waitForFunction(() => /Platz · 5 P ·/.test(document.querySelector('.bar .stats')?.textContent ?? ''), null, { timeout: 10000 });
  check('Knockout gibt sofort 5 Punkte', (await st(0)).total === 5 && (await st(0)).speedMul > 1.2, await simi.page.textContent('.bar .stats'));
  await display.screenshot({ path: `${out}/m5-3-nahkampf.png` });
  await lena.page.screenshot({ path: `${out}/m5-4-handy-stun.png` });
  // Gleich nach dem Aufstehen: 1 s nicht treffbar.
  await waitSim(() => window.game.world.players[1].mode === 'normal');
  s = await st(1);
  check('Nach dem Aufstehen 1 s geschützt', s.invulnerable > 0.5, `${s.invulnerable.toFixed(2)} s`);
  await waitSim(() => window.game.world.players[1].invulnerableLeft <= 0);
  await display.waitForTimeout(500); // Cooldown des Schlägers
  await put(1, 0, 15.3, Math.PI);
  await put(0, 0, 14, 0);
  await simi.tap('.run .club');
  await waitSim(() => window.game.world.players[1].mode === 'stunned');
  check('Danach trifft der Schläger wieder', (await st(0)).total === 10, `${(await st(0)).total} Punkte`);

  // ═══ D) Käseglocke blockt ═══
  await waitSim(() => window.game.world.players[1].mode === 'normal');
  await calm(1);
  await give(1, 'kaeseglocke');
  await put(1, 0, 15.3, Math.PI);
  await lena.page.waitForFunction(() => document.querySelector('.pad .slot.filled') !== null, null, { timeout: 10000 });
  await lena.tap('.pad .slot:nth-child(1)');
  await waitSim(() => window.game.world.players[1].shieldLeft > 4);
  await display.waitForTimeout(700); // Cooldown des Schlägers
  await put(0, 0, 14, 0);
  await simi.tap('.run .club');
  await display.waitForFunction(() => [...document.querySelectorAll('.feed-entry')].some((n) => /Lena lässt Simi abprallen/.test(n.textContent)), null, { timeout: 10000 });
  s = await st(1);
  check('Unter der Käseglocke prallt der Schläger ab – kein Knockout, keine Punkte', s.mode === 'normal' && (await st(0)).total === 10, (await feed()).join(' | '));

  // ═══ E) Suchdackel: zielen, Lock-on-Warnung, Treffer ═══
  await calm(1);
  await put(0, 0, 4, 0);
  await put(1, 3, 24, Math.PI);
  await run(lena);
  // Halten: Das Display zeigt Reichweite und Ziel, Handy und Kachel nennen das Ziel.
  await simi.drag('.pad .slot:nth-child(2)', 0, 0, 450);
  await simi.page.waitForFunction(() => /Trifft: Lena/.test(document.querySelector('.item-detail .detail-target')?.textContent ?? ''), null, { timeout: 5000 });
  check('Beim Zielen nennt das Handy das Ziel', true, await simi.page.textContent('.item-detail .detail-target'));
  await display.waitForFunction(() => /🎯 Lena/.test(document.querySelectorAll('.tile')[0].querySelector('.aim-hint.show')?.textContent ?? ''), null, { timeout: 5000 });
  check('Die Kachel zeigt beim Zielen, wen es trifft', true, await display.evaluate(() => document.querySelectorAll('.tile')[0].querySelector('.aim-hint').textContent));
  await display.screenshot({ path: `${out}/m5-4b-zielen.png` });
  await simi.page.screenshot({ path: `${out}/m5-4c-handy-zielen.png` });
  await simi.up(); // loslassen = feuern
  await waitSim(() => window.game.world.items.rockets.length === 1);
  await lena.page.waitForSelector('.lock-alert.show', { timeout: 10000 });
  check('Handy des Ziels warnt vor dem Suchdackel', await lena.page.evaluate(() => document.querySelector('.pad').classList.contains('locked')));
  check('Die Kachel des Ziels warnt ebenfalls', await display.evaluate(() => document.querySelectorAll('.tile')[1].querySelector('.alert').classList.contains('show')));
  await lena.page.screenshot({ path: `${out}/m5-6-handy-lockon.png` });
  const hit = await (await waitSim(() => { const p = window.game.world.players[1]; return p.mode === 'stunned' ? { ko: p.koLevel, feed: [...document.querySelectorAll('.feed-entry')].map((n) => n.textContent) } : false; })).jsonValue();
  check('Der Suchdackel trifft: mittlerer Knockout (Stufe 2)', hit.ko === 2, `Stufe ${hit.ko}`);
  check('Killfeed und Punkte nach dem Dackel-Treffer', hit.feed.includes('🐕 Simi → Lena') && (await st(0)).total === 15, `${hit.feed.join(' | ')} · ${(await st(0)).total} Punkte`);
  await display.screenshot({ path: `${out}/m5-5-suchdackel.png` });
  await lena.page.waitForFunction(() => !document.querySelector('.lock-alert.show'), null, { timeout: 10000 });
  check('Nach dem Treffer ist die Warnung weg', (await st(1)).locked === false);

  // ═══ F) Korkenknaller: Antippen mit Zielhilfe auf den Gegner vorn ═══
  await waitSim(() => window.game.world.players[1].mode === 'normal');
  await calm(1);
  await give(0, 'korkenknaller');
  await put(0, 0, 4, 0);
  await put(1, -8, 24, Math.PI); // gut 20° links: die Zielhilfe dreht hin
  await simi.page.waitForFunction(() => document.querySelector('.pad .slot:nth-child(1)')?.textContent.startsWith('🍾'), null, { timeout: 10000 });
  await simi.tap('.pad .slot:nth-child(1)');
  await waitSim(() => window.game.world.players[1].mode === 'stunned');
  check('Korkenknaller: Antippen trifft den Gegner vorn mit Zielhilfe', (await feed()).includes('🍾 Simi → Lena') && (await st(0)).total === 20, (await feed()).join(' | '));

  // ═══ G) Sniper (Adlerauge): Antippen feuert nicht, Halten = Zielfernrohr, Laser warnt das Ziel ═══
  await waitSim(() => window.game.world.players[1].mode === 'normal');
  await calm(1);
  await give(0, 'adlerauge');
  await put(0, 0, 4, 0);
  await put(1, 0, 34, Math.PI);
  await simi.page.waitForFunction(() => document.querySelector('.pad .slot:nth-child(1)')?.textContent.startsWith('🔭'), null, { timeout: 10000 });
  await simi.tap('.pad .slot:nth-child(1)');
  await display.waitForTimeout(400);
  check('Sniper: Antippen feuert nicht und kostet keine Munition', (await st(1)).mode === 'normal' && (await display.evaluate(() => window.game.world.players[0].items[0]?.charges)) === 2);
  await simi.drag('.pad .slot:nth-child(1)', 0, 0, 300);
  await display.waitForFunction(() => document.querySelectorAll('.tile')[0].querySelector('.scope-overlay.show') !== null, null, { timeout: 5000 });
  check('Halten öffnet das Zielfernrohr in der Kachel', true);
  await lena.page.waitForFunction(() => /Laser/.test(document.querySelector('.lock-alert.show')?.textContent ?? ''), null, { timeout: 5000 });
  check('Das Ziel sieht die Laser-Warnung am Handy', true, await lena.page.textContent('.lock-alert'));
  await display.waitForFunction(() => document.querySelectorAll('.tile')[0].querySelector('.scope-overlay.ready') !== null, null, { timeout: 5000 });
  await simi.page.waitForFunction(() => /Geladen/.test(document.querySelector('.item-detail .detail-target')?.textContent ?? ''), null, { timeout: 5000 });
  await display.screenshot({ path: `${out}/m11-sniper-zielfernrohr.png` });
  await simi.page.screenshot({ path: `${out}/m11-handy-sniper.png` });
  await simi.up();
  await waitSim(() => window.game.world.players[1].mode === 'stunned');
  check('Sniper trifft genau: starker Knockout (Stufe 3)', (await display.evaluate(() => window.game.world.players[1].koLevel)) === 3 && (await st(0)).total === 25, `${(await st(0)).total} Punkte`);

  // ═══ G2) Schrotflinte (Donnerbüchse): auf kurze Distanz, mit Rückstoss ═══
  await waitSim(() => window.game.world.players[1].mode === 'normal', null, 60000);
  await calm(1);
  await give(0, 'donnerbuechse');
  await put(0, 0, 4, 0);
  await put(1, 0.5, 7.5, Math.PI);
  await simi.page.waitForFunction(() => document.querySelector('.pad .slot:nth-child(1)')?.textContent.startsWith('💥'), null, { timeout: 10000 });
  await simi.tap('.pad .slot:nth-child(1)');
  await waitSim(() => window.game.world.players[1].mode === 'stunned');
  check('Schrotflinte: Gegner ganz nah fliegt am weitesten (Stufe 3), noch 1 Schuss übrig', (await display.evaluate(() => [window.game.world.players[1].koLevel, window.game.world.players[0].items[0]?.charges].join())) === '3,1' && (await st(0)).total === 30, `${(await st(0)).total} Punkte`);
  await display.screenshot({ path: `${out}/m11-schrotflinte.png` });

  // ═══ H) Ergebnistafel erklärt die Knockout-Punkte ═══
  await display.evaluate(() => { const w = window.game.world; const h = w.holePos; w.players.forEach((p, i) => { p.strokes = 4; p.ball.place(h.x, h.y + p.ball.radius, h.z - 0.9 - i * 0.6); p.ball.launch({ x: 0, y: 0, z: 1.5 + i * 0.4 }, 0, p.id); }); });
  await waitSim(() => window.game.phaseName === 'holeResult', null, 60000);
  await display.evaluate(() => { window.game.currentMatch.phaseLeft = 600; });
  const rows = await display.evaluate(() => [...document.querySelectorAll('.result-row')].map((r) => `${r.querySelector('.rr-name').textContent}: ${r.querySelector('.rr-detail').textContent} = ${r.querySelector('.rr-total').textContent}`));
  check('Ergebnistafel erklärt die Knockouts', rows.some((r) => /^Simi: .*6 Knockouts \+30/.test(r)), rows.join(' || '));
  await simi.page.waitForFunction(() => /Loch 1\/3/.test(document.querySelector('.veil-text')?.textContent ?? ''), null, { timeout: 10000 });
  check('Handy erklärt die Knockouts', /6 Knockouts \+30/.test(await simi.page.textContent('.veil-sub')), await simi.page.textContent('.veil-sub'));
  await display.waitForTimeout(400);
  await display.screenshot({ path: `${out}/m5-7-ergebnis.png` });

  check('Keine Fehler oder Warnungen in den Browser-Konsolen', logs.length === 0, logs.join(' | '));
  console.log(failed === 0 ? '\nALLE PRÜFUNGEN BESTANDEN' : `\n${failed} PRÜFUNG(EN) FEHLGESCHLAGEN`);
  await browser.close();
  process.exit(failed === 0 ? 0 : 1);
})().catch(async (e) => { console.error('E2E abgebrochen:', e.message); await diag(); process.exit(1); });
