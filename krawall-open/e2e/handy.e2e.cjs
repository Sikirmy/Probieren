// End-to-End-Test: ein Display und ein Handy-Controller im Headless-Browser (echte Touch-Punkte über CDP).
// Prüft Beitritt per QR-Link, Lobby (Bereit, Start), Zielen, Winkel, Schlag, Laufen, Sprung,
// Hechtsprung, Einlochen mit Punkten, Weiter zum nächsten Loch, Nachzügler als Zuschauer, Reconnect,
// Verlassen und die Tastatur-Hilfe. Acht Handys: lobby.e2e.cjs. Ganzes Match mit Bots: match.e2e.cjs.
//
// Voraussetzung: Die Server laufen ("npm run dev" oder "npm run build && npm start") und Playwright
// samt Chromium ist installiert. Aufruf:  npm run e2e   (andere Adresse: E2E_BASE=http://localhost:8787)
// Mit den Paketen "jsqr" und "pngjs" wird zusätzlich der QR-Code vom Bildschirm gelesen.
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

function optional(name) {
  try {
    return require(name);
  } catch {
    return null;
  }
}
const jsQR = optional('jsqr');
const PNG = optional('pngjs')?.PNG;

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
  await display.goto(BASE + '/golf?debug&nointro', { waitUntil: 'load' }); // ?debug legt window.game offen
  await display.waitForFunction(() => /^[A-Z]{4}$/.test(document.querySelector('.join-lobby .join-code')?.textContent ?? ''), null, { timeout: 30000 });
  const room = await display.textContent('.join-lobby .join-code');
  check('Display startet in der Lobby', (await display.evaluate(() => window.game.phaseName)) === 'lobby');
  await display.waitForTimeout(600);
  await display.screenshot({ path: `${out}/1-display-join.png` });

  // Web-App und Vollbild
  const pwa = await display.evaluate(async () => {
    const get = async (u) => { const r = await fetch(u); return { ok: r.ok, type: r.headers.get('content-type') ?? '', body: r.ok && u.endsWith('webmanifest') ? await r.json() : null }; };
    const phone = await get('/play/manifest.webmanifest');
    const host = await get('/manifest.webmanifest');
    const icons = await Promise.all(['/play/icons/icon-192.png', '/play/icons/icon-512.png', '/play/icons/apple-touch-icon.png', '/icons/icon-512.png'].map((u) => fetch(u).then((r) => r.ok)));
    return { phone: phone.body, host: host.body, icons, link: !!document.querySelector('link[rel=manifest]') };
  });
  check('Handy-Web-App: Manifest mit Vollbild, Querformat, Start unter /play/ und Symbolen', pwa.phone?.display === 'fullscreen' && pwa.phone.orientation === 'landscape' && pwa.phone.start_url === '/play/' && pwa.phone.icons.length >= 3 && pwa.icons.every(Boolean), JSON.stringify(pwa.phone?.display));
  check('Display als App installierbar (Manifest, Vollbild)', pwa.link && pwa.host?.display === 'fullscreen');
  check('Display zeigt den Vollbild-Knopf', await display.locator('.fullscreen-btn.show').isVisible());
  await display.keyboard.press('KeyP');
  await display.waitForFunction(() => document.fullscreenElement !== null, null, { timeout: 5000 }).catch(() => {});
  check('Taste P schaltet das Display ins Vollbild', await display.evaluate(() => document.fullscreenElement !== null));
  await display.keyboard.press('KeyP');
  await display.waitForFunction(() => document.fullscreenElement === null, null, { timeout: 5000 }).catch(() => {});
  check('… und wieder heraus', await display.evaluate(() => document.fullscreenElement === null));

  // QR-Code vom Bildschirm lesen (falls die Hilfspakete da sind)
  let joinUrl = `${BASE}/play/golf.html?room=${room}`;
  if (jsQR && PNG) {
    const qrPng = PNG.sync.read(await display.locator('.join-lobby .join-qr').screenshot());
    const qr = jsQR(new Uint8ClampedArray(qrPng.data), qrPng.width, qrPng.height);
    check('QR-Code lesbar und enthält den Beitritts-Link', !!qr && new RegExp(`/play/golf\\.html\\?room=${room}$`).test(qr.data), qr ? qr.data : 'nicht lesbar');
    // Im Test läuft alles auf einem Rechner: denselben Pfad über die Test-Adresse öffnen.
    if (qr) joinUrl = qr.data.replace(/^https?:\/\/[^/]+/, BASE);
  } else {
    console.log('– QR-Prüfung übersprungen (jsqr/pngjs nicht installiert)');
  }

  const sim = () => display.evaluate(() => {
    const p = window.game.world.players[0]; const r = (v) => Math.round(v * 100) / 100;
    return { t: r(window.game.world.time), mode: p.mode, pos: [r(p.pos.x), r(p.pos.z)], aim: r(p.aimYaw), strokes: p.strokes, charge: p.charge, inRange: p.inShotRange, grounded: p.grounded, angle: p.angleIndex, ball: [r(p.ball.pos.x), r(p.ball.pos.z)], phase: p.ball.phase };
  });
  const simWait = async (s) => { const t = await display.evaluate(() => window.game.world.time); await display.waitForFunction(([t0, d]) => { const w = window.game.world; return w.time < t0 || w.time - t0 >= d; }, [t, s], { timeout: 60000 }); };
  const tag = () => display.textContent('.tile .tag');
  let phone;
  diag = async () => {
    console.log('LOGS:', logs.join('\n') || '(keine)');
    console.log('Display-Tag:', await tag().catch(() => '?'), '| health:', await (await fetch(BASE + '/health')).text());
    await display.screenshot({ path: `${out}/x-display.png` }).catch(() => {});
    if (phone && !phone.isClosed()) {
      console.log('Handy:', await phone.evaluate(() => ({ join: !document.querySelector('.join')?.hidden, pad: !!document.querySelector('.pad'), mode: document.querySelector('.pad')?.dataset.mode, veil: document.querySelector('.veil-text')?.textContent, msg: document.querySelector('.join .message')?.textContent })).catch((e) => e.message));
      await phone.screenshot({ path: `${out}/x-handy.png` }).catch(() => {});
    }
  };

  // ── Handy ──
  const phoneCtx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  phone = await phoneCtx.newPage();
  watch(phone, 'handy');
  await phone.goto(joinUrl, { waitUntil: 'load' });
  await phone.waitForSelector('.join .room');
  check('Handy-Seite verlinkt Manifest und Home-Bildschirm-Symbol', await phone.evaluate(() => !!document.querySelector('link[rel=manifest][href$="/play/manifest.webmanifest"]') && !!document.querySelector('link[rel=apple-touch-icon]')));
  check('Kein Doppeltippen-Zoom auf der Beitritts-Seite', await phone.evaluate(() => getComputedStyle(document.body).touchAction === 'manipulation'));
  check('Raum-Code aus dem Link vorbelegt', (await phone.inputValue('.join .room')) === room);
  await phone.fill('.join .name', 'Simi');
  await phone.locator('.swatch').nth(4).tap();
  await phone.screenshot({ path: `${out}/2-handy-join.png` });
  await phone.locator('.go').tap();
  // Lobby: Der erste Spieler ist VIP, meldet sich bereit und startet.
  await phone.waitForSelector('.lobby:not([hidden])', { timeout: 15000 });
  await display.waitForFunction(() => document.querySelector('.lobby-card .lc-text')?.textContent === 'Simi', null, { timeout: 15000 });
  check('Lobby auf dem Display zeigt den Spieler mit VIP-Krone', await display.evaluate(() => !document.querySelector('.lobby-card .lc-crown').hidden));
  check('Start ist gesperrt, solange nicht alle bereit sind', await phone.locator('.start').isDisabled());
  await phone.locator('.ready').tap();
  await phone.waitForFunction(() => !document.querySelector('.start').disabled, null, { timeout: 10000 });
  await phone.screenshot({ path: `${out}/2b-handy-lobby.png` });
  await phone.locator('.start').tap();
  await phone.waitForSelector('.pad:not([hidden])', { timeout: 15000 });
  check('Countdown auf dem Handy vor dem Abschlag', await phone.waitForSelector('.count.show', { timeout: 10000 }).then(() => true, () => false));
  await display.waitForFunction(() => window.game.phaseName === 'playing', null, { timeout: 60000 });
  await display.waitForFunction(() => document.querySelector('.tile .tag')?.textContent.includes('Simi'), null, { timeout: 15000 });
  await phone.waitForFunction(() => document.querySelector('.pad')?.dataset.mode === 'shot', null, { timeout: 15000 });
  await simWait(1.0);
  check('Kachel zeigt den Namen des Spielers', (await tag()).includes('Simi'), await tag());
  check('Raum-Code steht während der Runde beim Timer', (await display.textContent('.timer .sub')).includes(`RAUM ${room}`) || (await display.textContent('.timer .sub')).includes(`Raum ${room}`), await display.textContent('.timer .sub'));
  check('Handy startet am Ball im Schlag-Modus', (await sim()).inRange);
  await phone.waitForTimeout(300);
  await phone.screenshot({ path: `${out}/3-handy-shot.png` });

  // Touch per CDP (echte Touch-Punkte, auch mehrere gleichzeitig)
  let cdp = await phoneCtx.newCDPSession(phone);
  let points = [];
  const send = (type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p) => ({ x: p.x, y: p.y, id: p.id, radiusX: 8, radiusY: 8, force: 1 })) });
  const down = async (id, x, y) => { points.push({ id, x, y }); await send(points.length === 1 ? 'touchStart' : 'touchMove'); };
  const move = async (id, x, y) => { const p = points.find((q) => q.id === id); p.x = x; p.y = y; await send('touchMove'); };
  const up = async (id) => { points = points.filter((q) => q.id !== id); await send(points.length === 0 ? 'touchEnd' : 'touchMove'); };
  const center = async (selector, page = phone) => { const b = await page.locator(selector).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, b }; };
  const tapAt = async (selector) => { const c = await center(selector); await down(9, c.x, c.y); await up(9); };

  // 1) Winkel: über die Reihe wischen bis 0° (Putt)
  const angles = await center('.angles');
  await down(1, angles.b.x + angles.b.width * 0.5, angles.y);
  await move(1, angles.b.x + angles.b.width * 0.3, angles.y);
  await move(1, angles.b.x + angles.b.width * 0.08, angles.y);
  await up(1);
  await simWait(0.3);
  check('Winkel per Wischen gewählt (0° Putt)', (await sim()).angle === 0, 'Index ' + (await sim()).angle);

  // 2) Fein zielen: 120 px nach links wischen = +0,3 rad
  const aim0 = (await sim()).aim;
  const map = await center('.zone.aim');
  await down(1, map.x + 60, map.y);
  for (let i = 1; i <= 6; i++) { await move(1, map.x + 60 - i * 20, map.y); await phone.waitForTimeout(20); }
  await up(1);
  await simWait(0.5);
  const turned = (await sim()).aim - aim0;
  check('Wischen dreht die Zielrichtung (fein im Schlag-Modus)', Math.abs(turned - 0.3) < 0.01, `Δ ${turned.toFixed(3)} rad`);

  // 3) Putt: halten bis ~35 %, loslassen
  const shotBtn = await center('.shotbtn');
  await down(1, shotBtn.x, shotBtn.y);
  await display.waitForFunction(() => (window.game.world.players[0].charge ?? 0) >= 0.35, null, { timeout: 15000 });
  await phone.screenshot({ path: `${out}/4-handy-charging.png` });
  await display.screenshot({ path: `${out}/5-display-charging.png` });
  await up(1);
  await simWait(0.3);
  check('Schlag vom Handy zählt', (await sim()).strokes === 1);
  await phone.waitForFunction(() => document.querySelector('.pad')?.dataset.mode === 'run', null, { timeout: 15000 });
  check('Handy wechselt nach dem Schlag in die Lauf-Ansicht', true);
  check('Platz, Punkte und Schläge stehen auf dem Handy', /^1\. Platz · 0 P · 1 Schlag ·/.test(await phone.textContent('.bar .stats')), await phone.textContent('.bar .stats'));
  check('Uhr des Lochs läuft auf Display und Handy rückwärts', /^[45]:\d\d$/.test(await display.textContent('.timer .time')) && /⏱ [45]:\d\d/.test(await phone.textContent('.bar .clock')), `${await display.textContent('.timer .time')} / ${await phone.textContent('.bar .clock')}`);
  await display.waitForFunction(() => window.game.world.players[0].ball.phase === 'resting', null, { timeout: 30000 });

  // 4) Zum Ball laufen: Joystick nach vorn, unterwegs springen (zweiter Finger)
  const stick = await center('.zone.stick');
  const before = await sim();
  await down(1, stick.x, stick.y);
  await move(1, stick.x, stick.y - 60);
  await simWait(0.5);
  const jump = await center('.run .jump');
  await down(2, jump.x, jump.y);
  const jumped = await display.waitForFunction(() => !window.game.world.players[0].grounded, null, { timeout: 5000 }).then(() => true, () => false);
  check('Sprung während des Laufens (zwei Finger gleichzeitig)', jumped);
  await phone.screenshot({ path: `${out}/6-handy-run.png` });
  await up(2);
  await simWait(0.5);
  const mid = await sim();
  const speed = Math.hypot(mid.pos[0] - before.pos[0], mid.pos[1] - before.pos[1]) / (mid.t - before.t);
  check('Joystick bewegt den Golfer mit Lauftempo', speed > 6.5 && speed <= 8.6, `${speed.toFixed(1)} m/s`);
  // Weiter bis an den Ball: Stick laufend auf den Ball ausrichten (wie ein Spieler, der hinschaut).
  let reached = false;
  for (let i = 0; i < 60 && !reached; i++) {
    const s = await sim();
    const dx = s.ball[0] - s.pos[0], dz = s.ball[1] - s.pos[1]; const len = Math.hypot(dx, dz) || 1;
    const mx = (dx / len) * -Math.cos(s.aim) + (dz / len) * Math.sin(s.aim);
    const my = (dx / len) * Math.sin(s.aim) + (dz / len) * Math.cos(s.aim);
    await move(1, stick.x + mx * 56, stick.y - my * 56);
    reached = await phone.waitForFunction(() => document.querySelector('.pad')?.dataset.mode === 'shot', null, { timeout: 250 }).then(() => true, () => false);
  }
  await up(1);
  check('Am Ball schaltet das Handy von selbst in den Schlag-Modus', reached, JSON.stringify(await sim()));
  await simWait(0.8);
  const s1 = await sim(); await simWait(0.4); const s2 = await sim();
  check('Golfer steht nach dem Loslassen', Math.hypot(s2.pos[0] - s1.pos[0], s2.pos[1] - s1.pos[1]) < 0.05);

  // 5) Weg vom Ball und Hechtsprung
  await down(1, stick.x, stick.y); await move(1, stick.x, stick.y + 60);
  await phone.waitForFunction(() => document.querySelector('.pad')?.dataset.mode === 'run', null, { timeout: 15000 });
  await up(1);
  await tapAt('.run .dive');
  check('Hechtsprung', await display.waitForFunction(() => window.game.world.players[0].mode === 'dive', null, { timeout: 3000 }).then(() => true, () => false));

  // 6) Latenz
  await display.keyboard.press('KeyB');
  await simWait(2.2);
  const debug = (await display.textContent('.debug')).split('\n').find((line) => line.startsWith('Handy Simi')) ?? '';
  check('Latenz pro Handy im Debug-Overlay', /Umlauf \d+ ms/.test(debug), debug);
  check('Latenz steht mit Debug-Overlay auch in der Kachel', /\d+ ms/.test(await tag()), await tag());
  await display.keyboard.press('KeyB');

  // 7) Nachzügler: Wer mitten in der Runde beitritt, schaut zu und sieht die Rangliste
  const otherCtx = await browser.newContext({ viewport: { width: 800, height: 360 }, hasTouch: true, isMobile: true });
  const other = await otherCtx.newPage();
  watch(other, 'handy-b');
  await other.goto(joinUrl, { waitUntil: 'load' });
  await other.fill('.join .name', 'Zweiter');
  await other.locator('.go').tap();
  const watching = await other.waitForSelector('.watch:not([hidden])', { timeout: 10000 }).then(() => true, () => false);
  check('Nachzügler landet in der Zuschauer-Ansicht', watching);
  await other.waitForFunction(() => document.querySelectorAll('.watch .rank-row').length === 1, null, { timeout: 10000 }).catch(() => {});
  check('Zuschauer sieht die Rangliste', (await other.textContent('.watch .rank-list')).includes('Simi'), await other.textContent('.watch .rank-list'));
  await other.screenshot({ path: `${out}/6b-handy-zuschauer.png` });
  check('Runde läuft mit einem Golfer weiter', (await display.evaluate(() => window.game.world.players.length)) === 1 && (await tag()).includes('Simi'));
  await otherCtx.close();

  // 8) Einlochen und "Nochmal"
  await display.evaluate(() => { const w = window.game.world; const p = w.players[0]; const h = w.holePos;
    const bx = h.x - 1.0, bz = h.z - 0.7; const yaw = Math.atan2(h.x - bx, h.z - bz);
    p.ball.place(bx, w.groundY(bx, bz) + p.ball.radius, bz);
    p.teleport(bx - Math.sin(yaw) * 1.5, w.groundY(bx, bz), bz - Math.cos(yaw) * 1.5, yaw); });
  await phone.waitForFunction(() => document.querySelector('.pad')?.dataset.mode === 'shot', null, { timeout: 15000 });
  await simWait(0.8);
  await phone.screenshot({ path: `${out}/7-handy-putt.png` });
  // Kurzer Tipp = schwächster Putt
  const btn2 = await center('.shotbtn');
  await down(1, btn2.x, btn2.y);
  await phone.waitForTimeout(50);
  await up(1);
  const holed = await display.waitForFunction(() => window.game.world.players[0].mode === 'finished', null, { timeout: 30000 }).then(() => true, () => false);
  check('Putt vom Handy locht ein', holed, JSON.stringify(await sim()));
  await phone.waitForSelector('.again.show:not(.second)', { timeout: 10000 });
  await phone.waitForTimeout(300);
  await phone.screenshot({ path: `${out}/8-handy-holed.png` });
  await display.screenshot({ path: `${out}/9-display-holed.png` });
  // Der einzige Spieler hat eingelocht: Das Loch ist sofort vorbei, die Punkte werden erklärt.
  await display.waitForFunction(() => window.game.phaseName === 'holeResult', null, { timeout: 15000 });
  await display.evaluate(() => { window.game.currentMatch.phaseLeft = 600; }); // Zeit zum Prüfen
  check('Handy erklärt die eigenen Punkte', /Loch 1\/3: \+120 Punkte/.test(await phone.textContent('.veil-text')) && (await phone.textContent('.veil-sub')) === '1. im Loch +100 · 2 Schläge unter Par +20', `${await phone.textContent('.veil-text')} | ${await phone.textContent('.veil-sub')}`);
  check('Display zeigt die Ergebnistafel mit Erklärung und Summe', await display.evaluate(() => { const r = document.querySelector('.result'); return r.classList.contains('show') && r.querySelector('.rr-name').textContent === 'Simi' && r.querySelector('.rr-detail').textContent === '1. im Loch +100 · 2 Schläge unter Par +20' && r.querySelector('.rr-gain').textContent === '+120' && r.querySelector('.rr-total').textContent === '120'; }), await display.textContent('.result'));
  check('Kachel zeigt die Punkte sofort beim Einlochen', /1\. im Loch \+100/.test(await display.textContent('.tile .place')), await display.textContent('.tile .place'));
  await tapAt('.again:not(.second)');
  const advanced = await display.waitForFunction(() => window.game.phaseName === 'playing' && window.game.currentMatch.holeIndex === 1 && window.game.world.players[0].strokes === 0, null, { timeout: 60000 }).then(() => true, () => false);
  check('"Weiter" am Handy überspringt die Wartezeit: Loch 2 beginnt (mit Countdown)', advanced);
  await phone.waitForFunction(() => document.querySelector('.pad')?.dataset.mode === 'shot', null, { timeout: 15000 });
  check('Punkte bleiben über die Löcher stehen', /Platz · 120 P ·/.test(await phone.textContent('.bar .stats')), await phone.textContent('.bar .stats'));
  check('Handy zeigt das neue Loch', /2\/3 Bachsprung · Par 3/.test(await phone.textContent('.bar .hole')), await phone.textContent('.bar .hole'));

  // 9) Verbindung weg und zurück: derselbe Golfer
  await simWait(0.8);
  const sb = await center('.shotbtn');
  await down(1, sb.x, sb.y); await display.waitForFunction(() => (window.game.world.players[0].charge ?? 0) >= 0.1); await up(1);
  await simWait(0.5);
  await phone.close();
  await display.waitForFunction(() => document.querySelector('.tile .lost.show')?.textContent.includes('getrennt'), null, { timeout: 40000 });
  check('Display meldet das getrennte Handy mit Restzeit', /Platz bleibt noch \d+ s frei/.test(await display.textContent('.tile .lost')), await display.textContent('.tile .lost'));
  await display.screenshot({ path: `${out}/10-display-lost.png` });
  const kbBefore = await sim();
  await display.keyboard.down('KeyW'); await simWait(0.6); await display.keyboard.up('KeyW');
  const kbAfter = await sim();
  check('Golfer bleibt stehen, solange das Handy getrennt ist', Math.hypot(kbAfter.pos[0] - kbBefore.pos[0], kbAfter.pos[1] - kbBefore.pos[1]) < 0.05);
  phone = await phoneCtx.newPage();
  watch(phone, 'handy-neu');
  await phone.goto(joinUrl, { waitUntil: 'load' });
  // Seite neu geladen: Das Handy kehrt mit dem gespeicherten Token von selbst zurück – ohne Tippen.
  const resumed = await phone.waitForSelector('.pad:not([hidden])', { timeout: 15000 }).then(() => true, () => false);
  check('Handy kehrt nach dem Neuladen von selbst in die Runde zurück', resumed);
  await display.waitForFunction(() => !document.querySelector('.tile .lost.show'), null, { timeout: 15000 });
  check('Reconnect in denselben Golfer (Schläge bleiben)', (await sim()).strokes === 1, 'Schläge ' + (await sim()).strokes);
  await phone.waitForFunction(() => /Bachsprung/.test(document.querySelector('.bar .hole')?.textContent ?? ''), null, { timeout: 10000 });
  check('Loch-Infos kommen nach dem Reconnect erneut', true);

  // 10) Verlassen über das Menü: Ohne Spieler geht das Display zurück in die Lobby
  cdp = await phoneCtx.newCDPSession(phone); points = [];
  await tapAt('.bar .leave');
  await phone.waitForSelector('.menu.show', { timeout: 3000 });
  check('VIP sieht im Menü "Match beenden"', await phone.locator('.menu-item').first().isVisible());
  await tapAt('.menu-item.danger');
  await display.waitForFunction(() => window.game.phaseName === 'lobby', null, { timeout: 10000 });
  check('Nach dem Verlassen des letzten Spielers zeigt das Display wieder die Lobby', await display.evaluate(() => document.querySelectorAll('.lobby-card:not(.empty)').length === 0));
  await phone.waitForSelector('.join:not([hidden])', { timeout: 5000 });
  check('Handy ist zurück auf dem Beitritts-Bildschirm', true);

  // 11) Dev-Hilfe: Tastatur-Spieler in der Lobby (T), Start mit Enter
  await display.keyboard.press('KeyT');
  await display.waitForFunction(() => document.querySelector('.lobby-card .lc-text')?.textContent === 'Tastatur', null, { timeout: 5000 });
  await display.keyboard.press('Enter');
  await display.waitForFunction(() => window.game.phaseName === 'playing', null, { timeout: 60000 });
  const k0 = await sim();
  await display.keyboard.down('KeyS'); await simWait(0.8); await display.keyboard.up('KeyS');
  const k1 = await sim();
  check('Tastatur-Spieler läuft', Math.hypot(k1.pos[0] - k0.pos[0], k1.pos[1] - k0.pos[1]) > 2, JSON.stringify([k0.pos, k1.pos]));
  await display.keyboard.press('Escape');
  await display.waitForFunction(() => window.game.phaseName === 'lobby', null, { timeout: 10000 });
  check('Esc beendet das Match und führt zurück in die Lobby', true);

  check('Keine Fehler oder Warnungen in den Browser-Konsolen', logs.length === 0, logs.join(' | '));
  console.log(failed === 0 ? '\nALLE PRÜFUNGEN BESTANDEN' : `\n${failed} PRÜFUNG(EN) FEHLGESCHLAGEN`);
  await browser.close();
  process.exit(failed === 0 ? 0 : 1);
})().catch(async (e) => { console.error('E2E abgebrochen:', e.message); await diag(); process.exit(1); });
