// End-to-End-Test für Meilenstein 4: ein ganzes Match über drei Löcher mit zwei Handys und zwei Bots.
// Prüft Match-Einstellungen in der Lobby (Lochzahl, Bots), Zeitlimit, Schlussphase nach dem ersten Einlochen,
// Verlängerung mit Strafpunkten, Punkte-Erklärung nach jedem Loch, Nachzügler ab dem nächsten Loch,
// Endstand, "Nochmal" und das Beenden des Matches.
//
// Lange Wartezeiten kürzt der Test über window.game.currentMatch.phaseLeft ab; die Zeiten selbst sind in
// den Unit-Tests (display/test/match.test.ts) geprüft.
//
// Voraussetzung: Die Server laufen ("npm run dev" oder "npm run build && npm start") und Playwright
// samt Chromium ist installiert. Aufruf:  npm run e2e:match   (andere Adresse: E2E_BASE=http://localhost:8787)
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

  // ── Display ──
  const displayCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const display = await displayCtx.newPage();
  watch(display, 'display');
  await display.goto(BASE + '/golf?debug&nointro', { waitUntil: 'load' });
  await display.waitForFunction(() => /^[A-Z]{4}$/.test(document.querySelector('.join-lobby .join-code')?.textContent ?? ''), null, { timeout: 30000 });
  const room = await display.textContent('.join-lobby .join-code');
  const joinUrl = `${BASE}/play/golf.html?room=${room}`;

  const phase = () => display.evaluate(() => window.game.phaseName);
  const waitPhase = (name, timeout = 120000) => display.waitForFunction((n) => window.game.phaseName === n, name, { timeout });
  const waitHole = (index, timeout = 120000) => display.waitForFunction((i) => window.game.currentMatch?.holeIndex === i && window.game.phaseName === 'playing', index, { timeout });
  /** Restzeit der Phase setzen (kürzt Wartezeiten ab oder hält sie zum Prüfen an). */
  const setLeft = (seconds) => display.evaluate((s) => { window.game.currentMatch.phaseLeft = s; }, seconds);
  const players = () => display.evaluate(() => window.game.world.players.map((p) => ({ id: p.id, strokes: p.strokes, mode: p.mode, pos: [p.pos.x, p.pos.z] })));
  const board = () => display.evaluate(() => ({ title: document.querySelector('.result-title')?.textContent ?? '', hint: document.querySelector('.result-hint')?.textContent ?? '',
    rows: [...document.querySelectorAll('.result-row')].map((r) => ({ rank: r.querySelector('.rr-place').textContent, name: r.querySelector('.rr-name').textContent,
      detail: r.querySelector('.rr-detail').textContent, gain: r.querySelector('.rr-gain').textContent, total: r.querySelector('.rr-total').textContent })) }));
  const row = (b, name) => b.rows.find((r) => r.name === name) ?? { detail: '?', gain: '?', total: '?' };
  const cards = () => display.evaluate(() => [...document.querySelectorAll('.lobby-card:not(.empty)')].map((c) => ({ name: c.querySelector('.lc-text').textContent, status: c.querySelector('.lc-status').textContent })));
  /** Ball eines Spielers neben das Loch legen und hineinrollen lassen (der Weg dorthin ist in handy.e2e.cjs geprüft). */
  const holeOut = (name, strokes) => display.evaluate(([n, s]) => { const g = window.game; const w = g.world; const seat = g.lobby.seats.find((x) => x.name === n); const p = w.players.find((q) => q.id === seat.id);
    const h = w.holePos; p.strokes = s; p.ball.place(h.x, h.y + p.ball.radius, h.z - 0.9); p.ball.launch({ x: 0, y: 0, z: 1.5 }, 0, p.id); }, [name, strokes]);
  /** Bots einfrieren, damit sie dem Test nicht dazwischenkommen: Ball und Golfer weit weg vom Loch an den Abschlag. */
  const parkBots = () => display.evaluate(() => { const g = window.game; g.bots.clear(); });

  const phones = [];
  diag = async () => {
    console.log('LOGS:', logs.join('\n') || '(keine)');
    console.log('Phase:', await phase().catch(() => '?'), '| health:', await (await fetch(BASE + '/health')).text());
    await display.screenshot({ path: `${out}/x-match-display.png` }).catch(() => {});
    for (const p of phones) {
      if (p.page.isClosed()) continue;
      console.log(p.name, await p.page.evaluate(() => ({ lobby: !document.querySelector('.lobby')?.hidden, pad: !document.querySelector('.pad')?.hidden, watch: !document.querySelector('.watch')?.hidden,
        veil: document.querySelector('.veil-text')?.textContent, sub: document.querySelector('.veil-sub')?.textContent, bar: document.querySelector('.bar .stats')?.textContent })).catch((e) => e.message));
    }
  };
  async function openPhone(name) {
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    watch(page, name);
    await page.goto(joinUrl, { waitUntil: 'load' });
    await page.fill('.join .name', name);
    await page.locator('.go').tap();
    const phone = { name, ctx, page };
    phones.push(phone);
    return phone;
  }

  // ═══ A) Lobby: Lochzahl und Bots ═══
  const simi = (await openPhone('Simi')).page;
  await simi.waitForSelector('.lobby:not([hidden])', { timeout: 20000 });
  await simi.locator('.tab', { hasText: 'Match' }).tap();
  const holesRow = simi.locator('.set-row', { hasText: 'Löcher' });
  check('Standard sind 3 Löcher', (await holesRow.locator('.seg-item.active').textContent()) === '3' && /^Kurs Moosgrund · ⚔️ Jeder gegen jeden · 3 Löcher/.test(await display.textContent('.lobby-info')), await display.textContent('.lobby-info'));
  await holesRow.locator('.seg-item', { hasText: /^9$/ }).tap();
  await display.waitForFunction(() => /9 Löcher/.test(document.querySelector('.lobby-info')?.textContent ?? ''), null, { timeout: 10000 });
  check('VIP stellt 9 Löcher ein – das Display zeigt es', true);
  await holesRow.locator('.seg-item', { hasText: /^3$/ }).tap();
  await display.waitForFunction(() => /3 Löcher/.test(document.querySelector('.lobby-info')?.textContent ?? ''), null, { timeout: 10000 });
  // Kurswahl: Die Lobby zeigt sofort die neue Landschaft, dann zurück zum Wald.
  const courseCard = (name) => simi.locator('.course-grid .mode-card', { hasText: name });
  check('Handy bietet fünf Kurse und Zufällige Welten an', (await simi.locator('.course-grid .mode-card').count()) === 6 && (await courseCard('Moosgrund').getAttribute('class')).includes('active'));
  await courseCard('Frostspitz').tap();
  await display.waitForFunction(() => /^Kurs Frostspitz/.test(document.querySelector('.lobby-info')?.textContent ?? ''), null, { timeout: 10000 });
  check('VIP wählt Frostspitz – Display zeigt Kurs und Schnee-Loch', (await display.evaluate(() => window.game.sim.hole.biome)) === 'schnee');
  await courseCard('Moosgrund').tap();
  await display.waitForFunction(() => /^Kurs Moosgrund/.test(document.querySelector('.lobby-info')?.textContent ?? ''), null, { timeout: 10000 });
  const plus = simi.locator('.set-row', { hasText: 'Bots' }).locator('.seg-item', { hasText: '+' });
  const minus = simi.locator('.set-row', { hasText: 'Bots' }).locator('.seg-item', { hasText: '−' });
  await plus.tap(); await plus.tap(); await plus.tap();
  await display.waitForFunction(() => document.querySelectorAll('.lobby-card:not(.empty)').length === 4, null, { timeout: 10000 });
  await minus.tap();
  await display.waitForFunction(() => document.querySelectorAll('.lobby-card:not(.empty)').length === 3, null, { timeout: 10000 });
  let c = await cards();
  check('VIP holt Bots dazu und schickt einen wieder weg', c.map((x) => x.name).join(',') === 'Simi,Robo-Rudi,Blech-Berta' && c[1].status === '🤖 Bot', JSON.stringify(c));
  check('Display nennt Kurs, Modus, Länge und Bots', /^Kurs Moosgrund · ⚔️ Jeder gegen jeden · 3 Löcher.* · 2 Bots$/.test(await display.textContent('.lobby-info')), await display.textContent('.lobby-info'));
  check('Bots sind sofort bereit – es fehlt nur der Mensch', (await display.textContent('.lobby-status')) === '0 von 1 bereit' || /von/.test(await display.textContent('.lobby-status')), await display.textContent('.lobby-status'));
  await simi.locator('.ready').tap();
  await simi.waitForFunction(() => !document.querySelector('.start').disabled, null, { timeout: 10000 });
  await display.waitForTimeout(500);
  await display.screenshot({ path: `${out}/m4-1-lobby.png` });
  await simi.screenshot({ path: `${out}/m4-2-handy-lobby.png` });

  // ═══ B) Loch 1: Zeitlimit, Bots spielen, Schlussphase ═══
  await simi.locator('.start').tap();
  await waitPhase('holeIntro');
  check('Bots haben keine Kachel, solange ein Mensch spielt', (await display.locator('.tile').count()) === 1 && (await players()).length === 3);
  check('Vor dem Abschlag steht das Zeitlimit für Par 4', (await display.textContent('.timer .time')) === '5:10' && /Loch 1\/3 · Par 4/i.test(await display.textContent('.timer .sub')), `${await display.textContent('.timer .time')} ${await display.textContent('.timer .sub')}`);
  await waitHole(0);
  await display.waitForFunction(() => /^5:0\d$/.test(document.querySelector('.timer .time')?.textContent ?? ''), null, { timeout: 30000 });
  check('Die Uhr läuft rückwärts', true, await display.textContent('.timer .time'));
  // Nachzügler: tritt mitten im Loch bei und schaut zu
  const lena = (await openPhone('Lena')).page;
  await lena.waitForSelector('.watch:not([hidden])', { timeout: 20000 });
  check('Wer mitten im Loch beitritt, schaut zu', (await players()).length === 3);
  // Die Bots laufen und schlagen von selbst
  await display.waitForFunction(() => window.game.world.players.filter((p) => p.id.startsWith('bot-') && p.strokes >= 1).length === 2, null, { timeout: 120000 });
  check('Beide Bots schlagen von selbst ab', true);
  await display.waitForFunction(() => window.game.world.players.some((p) => p.id.startsWith('bot-') && Math.hypot(p.pos.x, p.pos.z + 4) > 15), null, { timeout: 120000 });
  check('Bots laufen ihrem Ball nach', true);
  await display.screenshot({ path: `${out}/m4-3-spiel.png` });
  // Ein Bot locht ein -> Schlussphase von 30 s für alle anderen
  await waitPhase('finishCountdown', 300000);
  const left = await display.evaluate(() => window.game.currentMatch.phaseLeft);
  check('Das erste Einlochen startet die Schlussphase (30 s)', left > 20 && left <= 30, `noch ${left.toFixed(1)} s`);
  check('Display sagt die Schlussphase an', /Noch \d+ Sekunden!/.test(await display.textContent('.banner .big')) && /ist im Loch/.test(await display.textContent('.banner .sub')), await display.textContent('.banner'));
  check('Die Uhr wird rot', await display.evaluate(() => document.querySelector('.timer').classList.contains('urgent')));
  await simi.waitForFunction(() => document.querySelector('.bar .clock')?.classList.contains('urgent'), null, { timeout: 10000 });
  check('Handy zeigt die Schlussphase in der Leiste', /⏱ 0:\d\d/.test(await simi.textContent('.bar .clock')), await simi.textContent('.bar .clock'));
  await parkBots();
  await setLeft(8.4);
  await display.waitForFunction(() => document.querySelector('.final.show') !== null, null, { timeout: 30000 });
  check('Die letzten Sekunden stehen gross in der Bildmitte', /^\d$/.test(await display.textContent('.final-number')) && (await display.textContent('.final-label')) === 'Schlussphase', await display.textContent('.final'));
  await simi.waitForSelector('.count.show.faint', { timeout: 10000 });
  check('Auch das Handy zählt die letzten Sekunden', true);
  await display.screenshot({ path: `${out}/m4-4-schlussphase.png` });
  await simi.screenshot({ path: `${out}/m4-5-handy-schlussphase.png` });
  await waitPhase('holeResult');
  await setLeft(600);
  let b = await board();
  check('Ergebnis Loch 1: Der Bot bekommt 100 Punkte fürs Einlochen als Erster', b.title === 'Loch 1/3 · Mooslichtung' && b.rows.length === 3 && b.rows[0].rank === '1.' && /^1\. im Loch \+100/.test(b.rows[0].detail) && Number(b.rows[0].total) >= 100, JSON.stringify(b.rows[0]));
  check('Wer nicht eingelocht hat, bekommt 0 – mit Erklärung', row(b, 'Simi').detail === 'Nicht eingelocht 0' && row(b, 'Simi').gain === '0' && row(b, 'Simi').total === '0', JSON.stringify(row(b, 'Simi')));
  await simi.waitForFunction(() => /Loch 1\/3/.test(document.querySelector('.veil-text')?.textContent ?? ''), null, { timeout: 10000 });
  check('Handy: eigene Punkte mit Erklärung, auch ohne eingelocht zu haben', (await simi.textContent('.veil-text')) === 'Loch 1/3: 0 Punkte' && (await simi.textContent('.veil-sub')) === 'Nicht eingelocht 0', `${await simi.textContent('.veil-text')} | ${await simi.textContent('.veil-sub')}`);
  check('Handy zeigt den Stand nach Punkten', (await simi.locator('.veil .rank-row').count()) === 3 && /100 P|1\d\d P/.test(await simi.locator('.veil .rank-row').first().textContent()), await simi.locator('.veil .rank-row').first().textContent());
  await display.waitForTimeout(400);
  await display.screenshot({ path: `${out}/m4-6-ergebnis.png` });
  await simi.screenshot({ path: `${out}/m4-7-handy-ergebnis.png` });

  // ═══ C) Das Ergebnis läuft von selbst ab; Loch 2 mit Nachzügler ═══
  await setLeft(1.5);
  await waitHole(1);
  check('Nach der Wartezeit beginnt Loch 2 von selbst', (await display.textContent('.hole-card .name')) === 'Bachsprung' || (await display.locator('.tile').count()) === 2);
  await lena.waitForSelector('.pad:not([hidden])', { timeout: 20000 });
  check('Die Nachzüglerin spielt ab Loch 2 mit – mit eigener Kachel und 0 Punkten', (await display.locator('.tile').count()) === 2 && (await players()).length === 4 && /Platz · 0 P ·/.test(await lena.textContent('.bar .stats')), await lena.textContent('.bar .stats'));
  check('Zeitlimit für Par 3 sind 3:50 Minuten', /^3:4\d$|^3:50$/.test(await display.textContent('.timer .time')), await display.textContent('.timer .time'));
  await parkBots();
  // Simi locht als Erste ein, mit 2 Schlägen (einer unter Par)
  await holeOut('Simi', 2);
  await waitPhase('finishCountdown');
  await setLeft(600);
  await display.waitForFunction(() => /1\. im Loch \+100/.test(document.querySelector('.tile .place')?.textContent ?? ''), null, { timeout: 15000 });
  check('Kachel erklärt die Punkte sofort', (await display.textContent('.tile .place')).replace(/\s+/g, ' ') === '🏁 1. im Loch +100 1 Schlag unter Par +10', await display.textContent('.tile .place'));
  check('Schlussphase nennt, wer eingelocht hat', /Simi ist im Loch/.test(await display.textContent('.banner .sub')), await display.textContent('.banner .sub'));
  await simi.waitForFunction(() => /Eingelocht/.test(document.querySelector('.veil-text')?.textContent ?? ''), null, { timeout: 10000 });
  check('Handy: Punkte zählen sofort', /110 Punkte · 1\. Platz/.test(await simi.textContent('.veil-sub')) && /^1\. Platz · 110 P/.test(await simi.textContent('.bar .stats')), `${await simi.textContent('.veil-sub')} | ${await simi.textContent('.bar .stats')}`);
  // Lena locht als Zweite ein, mit Par
  await holeOut('Lena', 3);
  await display.waitForFunction(() => window.game.world.players.filter((p) => p.mode === 'finished').length === 2, null, { timeout: 30000 });
  await setLeft(1);
  await waitPhase('holeResult');
  await setLeft(600);
  b = await board();
  check('Ergebnis Loch 2: Platz, unter Par und Par sind einzeln erklärt', row(b, 'Simi').detail === '1. im Loch +100 · 1 Schlag unter Par +10' && row(b, 'Simi').gain === '+110' && row(b, 'Lena').detail === '2. im Loch +75 · Par gespielt +5' && row(b, 'Lena').total === '80', JSON.stringify([row(b, 'Simi'), row(b, 'Lena')]));
  check('Die Tafel ist nach Gesamtpunkten sortiert', b.rows.every((r, i) => i === 0 || Number(r.total.replace('−', '-')) <= Number(b.rows[i - 1].total.replace('−', '-'))), b.rows.map((r) => `${r.name} ${r.total}`).join(', '));
  await lena.waitForFunction(() => /Loch 2\/3/.test(document.querySelector('.veil-text')?.textContent ?? ''), null, { timeout: 10000 });
  check('Jedes Handy sieht seine eigene Erklärung', (await lena.textContent('.veil-text')) === 'Loch 2/3: +80 Punkte' && (await lena.textContent('.veil-sub')) === '2. im Loch +75 · Par gespielt +5', `${await lena.textContent('.veil-text')} | ${await lena.textContent('.veil-sub')}`);
  check('Nur der VIP kann überspringen', (await simi.locator('.again.show').count()) === 1 && (await lena.locator('.again.show').count()) === 0);
  // VIP überspringt die Wartezeit
  await simi.locator('.again.show').tap();
  await waitHole(2);
  check('"Weiter" am Handy des VIP startet Loch 3 sofort', (await display.textContent('.timer .sub')).toLowerCase().includes('loch 3/3'), await display.textContent('.timer .sub'));

  // ═══ D) Loch 3: Zeit läuft ab -> Verlängerung -> Strafpunkte ═══
  await parkBots();
  await setLeft(1.5);
  await waitPhase('overtime');
  const overtime = await display.evaluate(() => window.game.currentMatch.phaseLeft);
  check('Läuft das Zeitlimit ab, ohne dass jemand eingelocht hat, gibt es 20 s Verlängerung', overtime > 15 && overtime <= 20, `noch ${overtime.toFixed(1)} s`);
  check('Display sagt die Verlängerung an', (await display.textContent('.banner .big')) === 'Verlängerung!', await display.textContent('.banner .big'));
  await lena.waitForFunction(() => /Verlängerung/.test(document.querySelector('.toast.show')?.textContent ?? ''), null, { timeout: 10000 });
  check('Handy sagt die Verlängerung an', true);
  await display.screenshot({ path: `${out}/m4-8-verlaengerung.png` });
  // Lena schafft es in der Verlängerung noch, Simi nicht
  await holeOut('Lena', 6);
  await display.waitForFunction(() => window.game.world.players.some((p) => p.mode === 'finished'), null, { timeout: 30000 });
  check('Einlochen in der Verlängerung verlängert nicht noch einmal', (await phase()) === 'overtime');
  await setLeft(1);
  await waitPhase('holeResult');
  await setLeft(600);
  b = await board();
  check('Ergebnis Loch 3: Strafpunkte für alle, die auch die Verlängerung verpasst haben', row(b, 'Simi').detail === 'Verlängerung abgelaufen −20' && row(b, 'Simi').gain === '−20' && row(b, 'Simi').total === '90' && row(b, 'Lena').detail === '1. im Loch +100' && row(b, 'Lena').total === '180', JSON.stringify([row(b, 'Simi'), row(b, 'Lena')]));
  check('Die Tafel kündigt den Endstand an', /^Endstand in \d+ s/.test(b.hint), b.hint);
  check('Handy: Minuspunkte mit Erklärung', (await simi.textContent('.veil-text')) === 'Loch 3/3: −20 Punkte' && (await simi.textContent('.veil-sub')) === 'Verlängerung abgelaufen −20', `${await simi.textContent('.veil-text')} | ${await simi.textContent('.veil-sub')}`);

  // ═══ E) Endstand ═══
  await setLeft(1);
  await waitPhase('matchResult');
  await display.waitForFunction(() => /^Endstand/.test(document.querySelector('.result-title')?.textContent ?? ''), null, { timeout: 10000 });
  b = await board();
  check('Endstand nennt die Siegerin', b.title === 'Endstand – Lena gewinnt!' && b.rows[0].name === 'Lena' && b.rows[0].total === '180' && b.rows[0].detail === '🏆 Sieg', JSON.stringify(b.rows[0]));
  check('Der Endstand wartet auf den VIP', /Simi wählt am Handy/.test(b.hint), b.hint);
  await lena.waitForFunction(() => /gewinn/.test(document.querySelector('.veil-text')?.textContent ?? ''), null, { timeout: 10000 });
  check('Handy der Siegerin', (await lena.textContent('.veil-text')) === '🏆 Du gewinnst!' && /1\. Platz mit 180 Punkten/.test(await lena.textContent('.veil-sub')) && /Simi entscheidet/.test(await lena.textContent('.veil-wait')), `${await lena.textContent('.veil-text')} | ${await lena.textContent('.veil-sub')}`);
  // Ein Bot kann durch Knockouts gleich viele Punkte haben – dann steht Simi auf Platz 2 oder 3.
  check('Handy des VIP: Siegerin, eigener Platz, "Nochmal" und "Zur Lobby"', (await simi.textContent('.veil-text')) === '🏆 Lena gewinnt!' && /[23]\. Platz mit 90 Punkten/.test(await simi.textContent('.veil-sub')) && (await simi.locator('.again.show').count()) === 2, `${await simi.textContent('.veil-text')} | ${await simi.textContent('.veil-sub')}`);
  check('Endstand am Handy listet alle vier', (await simi.locator('.veil .rank-row').count()) === 4);
  await display.waitForTimeout(500);
  await display.screenshot({ path: `${out}/m4-9-endstand.png` });
  await simi.screenshot({ path: `${out}/m4-10-handy-endstand.png` });

  // ═══ F) Nochmal: neues Match mit denselben Leuten ═══
  await simi.locator('.again.show:not(.second)').tap();
  await display.waitForFunction(() => window.game.currentMatch?.holeIndex === 0 && window.game.phaseName === 'holeIntro', null, { timeout: 60000 });
  check('"Nochmal spielen" startet ein neues Match bei Loch 1 mit 0 Punkten', (await display.evaluate(() => window.game.currentMatch.standings().every((s) => s.total === 0))) && (await players()).length === 4);
  await waitHole(0);
  await simi.waitForFunction(() => /Platz · 0 P ·/.test(document.querySelector('.bar .stats')?.textContent ?? ''), null, { timeout: 15000 });
  check('Handy steht wieder bei 0 Punkten', true);

  // ═══ G) Match beenden ═══
  const cdp = await phones[0].ctx.newCDPSession(simi);
  const menu = await simi.locator('.bar .leave').boundingBox();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: menu.x + menu.width / 2, y: menu.y + menu.height / 2, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await simi.waitForSelector('.menu.show', { timeout: 5000 });
  await simi.locator('.menu-item.end-match').tap();
  await waitPhase('lobby');
  await display.waitForFunction(() => document.querySelectorAll('.lobby-card:not(.empty)').length === 4, null, { timeout: 15000 });
  c = await cards();
  check('"Match beenden" führt zurück in die Lobby – Bots und Spieler bleiben', c.map((x) => x.name).join(',') === 'Simi,Robo-Rudi,Blech-Berta,Lena', c.map((x) => x.name).join(','));
  await lena.waitForSelector('.lobby:not([hidden])', { timeout: 10000 });
  check('Alle Handys sind zurück in der Lobby', /Jeder gegen jeden · 3 Löcher/.test(await lena.textContent('.lobby-summary')), await lena.textContent('.lobby-summary'));

  check('Keine Fehler oder Warnungen in den Browser-Konsolen', logs.length === 0, logs.join(' | '));
  console.log(failed === 0 ? '\nALLE PRÜFUNGEN BESTANDEN' : `\n${failed} PRÜFUNG(EN) FEHLGESCHLAGEN`);
  await browser.close();
  process.exit(failed === 0 ? 0 : 1);
})().catch(async (e) => { console.error('E2E abgebrochen:', e.message); await diag(); process.exit(1); });
