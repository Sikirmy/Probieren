// End-to-End-Test der Fernsicht: Ein Bildschirm "zu Hause" öffnet /sicht, bekommt das Bild des Displays per
// WebRTC (Video + Ton) und schneidet es auf die Kachel des gewählten Golfers zu. Dazu der Teilen-Knopf am Handy.
//
// Voraussetzung wie bei den anderen e2e-Tests: Die Server laufen ("npm run dev"). Aufruf: npm run e2e:fernsicht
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
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const logs = [];
  const watch = (page, tag) => {
    page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/GL Driver Message/.test(m.text())) logs.push(`[${tag} ${m.type()}] ${m.text()}`); });
    page.on('pageerror', (e) => logs.push(`[${tag} pageerror] ${e.message}\n${e.stack}`));
  };

  const display = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })).newPage();
  watch(display, 'display');
  await display.goto(BASE + '/golf?debug&nointro', { waitUntil: 'load' });
  await display.waitForFunction(() => /^[A-Z]{4}$/.test(document.querySelector('.join-lobby .join-code')?.textContent ?? ''), null, { timeout: 30000 });
  const room = await display.textContent('.join-lobby .join-code');

  // ── Bildschirm zu Hause ──
  const home = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })).newPage();
  watch(home, 'sicht');
  const phones = [];
  diag = async () => {
    console.log('LOGS:', logs.join('\n') || '(keine)');
    await display.screenshot({ path: `${out}/x-fernsicht-display.png` }).catch(() => {});
    await home.screenshot({ path: `${out}/x-fernsicht-sicht.png` }).catch(() => {});
    console.log('sicht:', JSON.stringify(await home.evaluate(() => window.sicht?.state).catch(() => null)));
  };
  const sicht = () => home.evaluate(() => window.sicht.state);

  const page = await home.goto(`${BASE}/sicht?room=${room}`, { waitUntil: 'load' });
  check('/sicht liefert die Zuschauer-Seite', page.ok() && (await home.title()).includes('Fernsicht'));
  check('Raum-Code aus dem Link ist eingetragen', (await home.inputValue('.start .room')) === room);
  await home.locator('.start .go').click();
  const playing = await home.waitForFunction(() => { const s = window.sicht.state; return s.connection === 'connected' && s.width > 0 && s.time > 0.5; }, null, { timeout: 20000 }).then(() => true, () => false);
  check('Bild vom Display läuft (WebRTC verbunden, Video spielt)', playing, JSON.stringify(await sicht()));
  const st = await sicht();
  check('Ton-Spur kommt mit', st.audio === 1);
  // Der Sender passt die Auflösung an Leitung und Rechenleistung an – das Seitenverhältnis bleibt.
  check('Bild hat das Seitenverhältnis des Displays', Math.abs(st.width / st.height - 16 / 9) < 0.02, `${st.width}x${st.height}`);
  const states = await display.evaluate(() => window.game.viewerStates);
  check('Display meldet einen verbundenen Zuschauer', Object.values(states).length === 1 && Object.values(states)[0] === 'connected', JSON.stringify(states));
  await home.waitForFunction(() => /Lobby/.test(window.sicht.state.label), null, { timeout: 5000 }).catch(() => {});
  check('Leiste zeigt die Lobby', /Lobby/.test((await sicht()).label), (await sicht()).label);
  check('Zuschauer belegt keinen Platz im Raum', await display.evaluate(() => window.game.lobby.seats.length === 0));

  // ── Zwei Spieler; der Teilen-Knopf am Handy ──
  for (const name of ['Anna', 'Ben']) {
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, permissions: ['clipboard-read', 'clipboard-write'] });
    const phone = await ctx.newPage();
    watch(phone, name);
    await phone.goto(`${BASE}/play/golf.html?room=${room}`, { waitUntil: 'load' });
    await phone.fill('.join .name', name);
    await phone.locator('.go').tap();
    await phone.waitForSelector('.lobby:not([hidden])', { timeout: 15000 });
    phones.push(phone);
  }
  const anna = phones[0];
  const annaId = await display.evaluate(() => window.game.lobby.seats.find((s) => s.name === 'Anna').id);
  await anna.evaluate(() => { delete Navigator.prototype.share; });
  await anna.locator('.lobby-bar .sicht').tap();
  const link = await anna.locator('.lobby-bar .sicht').getAttribute('data-link');
  check('Handy teilt den Fernsicht-Link mit Raum und Spieler', link === `${BASE}/sicht?room=${room}&p=${annaId}`, link);
  const copied = await anna.evaluate(() => navigator.clipboard.readText()).catch(() => '');
  check('Link liegt in der Zwischenablage', copied === link);
  check('Lobby-Leiste der Zuschauer zeigt beide Spieler', await home.waitForFunction(() => document.querySelectorAll('.chips .chip').length === 3, null, { timeout: 5000 }).then(() => true, () => false));

  // ── Match starten: zwei Kacheln nebeneinander ──
  for (const phone of phones) await phone.locator('.ready').tap();
  await anna.waitForFunction(() => !document.querySelector('.start').disabled, null, { timeout: 10000 });
  await anna.locator('.start').tap();
  await display.waitForFunction(() => window.game.stage.views.length === 2, null, { timeout: 30000 });

  // Wie über den Link mit &p=…: Anna folgen.
  await home.locator('.chips .chip', { hasText: 'Anna' }).click();
  const follows = await home.waitForFunction((id) => { const t = window.sicht.state.tile; return t && t.id === id; }, annaId, { timeout: 8000 }).then(() => true, () => false);
  const tile = (await sicht()).tile;
  check('Zuschauer folgt Anna: ihre Kachel (linke Bildhälfte)', follows && tile.x === 0 && tile.w === 0.5 && tile.h === 1, JSON.stringify(tile));
  const box = await home.evaluate(() => { const f = document.querySelector('.frame').getBoundingClientRect(); const v = document.querySelector('.video').getBoundingClientRect(); return { fw: f.width, fh: f.height, vw: v.width, vx: v.x - f.x }; });
  // Kachel 640x720 auf 1280x720: Höhe füllt, Breite 640; das Video ist doppelt so breit, linker Rand bündig.
  check('Ausschnitt füllt die Höhe und zeigt nur die Kachel', Math.abs(box.fh - 720) < 2 && Math.abs(box.fw - 640) < 2 && Math.abs(box.vw - 1280) < 2 && Math.abs(box.vx) < 2, JSON.stringify(box));
  await home.waitForFunction(() => /Loch 1\//.test(window.sicht.state.label), null, { timeout: 10000 }).catch(() => {});
  check('Leiste zeigt Loch, Par und Annas Punkte', /Loch 1\/\d+ · Par \d.*Anna: \d+ P/.test((await sicht()).label), (await sicht()).label);
  await home.mouse.move(300, 300);
  await home.waitForTimeout(1500);
  await home.screenshot({ path: `${out}/fernsicht-zuhause.png` });
  const res = await sicht();
  console.log(`  (Auflösung beim Zuschauer nach dem Anlaufen: ${res.width}x${res.height})`);

  await home.locator('.chips .chip', { hasText: 'Ben' }).click();
  await home.waitForTimeout(200);
  check('Wechsel auf Ben: rechte Kachel', (await sicht()).tile?.x === 0.5);
  await home.locator('.chips .chip', { hasText: 'Alles' }).click();
  await home.waitForTimeout(200);
  const all = await home.evaluate(() => document.querySelector('.frame').getBoundingClientRect().width);
  check('"Alles" zeigt das ganze Bild', (await sicht()).tile === null && Math.abs(all - 1280) < 2);

  // ── Display lädt neu: der Zuschauer bekommt wieder Bild ──
  await display.reload({ waitUntil: 'load' });
  await home.waitForFunction(() => window.sicht.state.connection !== 'connected', null, { timeout: 15000 }).catch(() => {});
  const back = await home.waitForFunction(() => { const s = window.sicht.state; return s.connection === 'connected' && s.width > 0 && s.status === ''; }, null, { timeout: 30000 }).then(() => true, () => false);
  const t0 = (await sicht()).time;
  await home.waitForTimeout(1000);
  const moving = (await sicht()).time > t0 + 0.5;
  check('Nach Neuladen des Displays läuft das Bild wieder', back && moving, JSON.stringify(await sicht()));

  if (logs.some((l) => /pageerror/.test(l))) { failed++; console.log('✗ FEHLER Seitenfehler:\n' + logs.filter((l) => /pageerror/.test(l)).join('\n')); }
  if (failed) await diag();
  await browser.close();
  console.log(failed ? `\n${failed} Prüfung(en) fehlgeschlagen` : '\nAlle Prüfungen bestanden');
  process.exit(failed ? 1 : 0);
})().catch(async (e) => { console.error(e); await diag(); process.exit(1); });
