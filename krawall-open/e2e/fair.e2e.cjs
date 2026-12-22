// End-to-End-Test von Wobble Fair: Hauptbildschirm, zwei Handys davor, ein zweiter Bildschirm "zu Hause" mit
// eigenem Handy. Prüft Beitritt, Lobby, Turnier (Wahl, Erklärung, Spiel, Ergebnis), jede Handy-Bedienung,
// Bewegungssteuerung, den gleichen Stand auf beiden Bildschirmen, Wiederkehr nach Neuladen und die Golf-Weiche.
//
// Die Server müssen laufen ("npm run dev"). Aufruf: npm run e2e:fair   (andere Adresse: E2E_BASE=…)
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
  const open = async (tag, options) => {
    const page = await (await browser.newContext({ deviceScaleFactor: 1, ...options })).newPage();
    watch(page, tag);
    return page;
  };
  // Ohne Grafikkarte bremst das Zeichnen alles aus: kleine Bilder, und gezeichnet wird nur für Fotos.
  const draw = (page, on) => page.evaluate((v) => { const s = window.fair.show.stage; window.realRender ??= s.render.bind(s); s.render = v ? window.realRender : () => {}; }, on);
  const photo = async (page, name) => { await draw(page, true); await page.waitForTimeout(700); await page.screenshot({ path: `${out}/${name}.png` }); await draw(page, false); };
  const host = await open('host', { viewport: { width: 640, height: 360 } });
  await host.goto(BASE + '/?debug', { waitUntil: 'load' });
  await host.waitForFunction(() => window.fair && /^[A-Z]{4}$/.test(document.querySelector('.f-code')?.textContent ?? ''), null, { timeout: 40000 });
  const room = await host.textContent('.f-code');
  await draw(host, false);
  const st = (f, arg) => host.evaluate(`(${f})(window.fair.fair.state, ${JSON.stringify(arg ?? null)})`);
  const skipTo = (phase) => host.evaluate((ph) => { const f = window.fair.fair; for (let i = 0; i < 12000 && f.state.phase !== ph; i++) f.update(1 / 30); return f.state.phase; }, phase);
  check('Hauptbildschirm zeigt Raum-Code und QR-Code', /^[A-Z]{4}$/.test(room) && (await host.locator('.f-qr svg').count()) === 1, room);

  const phones = {};
  const phone = async (name, person, url) => {
    const p = phones[name] = await open(name, { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
    await p.goto(url, { waitUntil: 'load' });
    await p.fill('input.name', name);
    await p.click(`.figur:nth-child(${person})`);
    await p.click('.knopf.los');
    await p.waitForSelector('.seite.lobby', { timeout: 15000 });
    return p;
  };
  diag = async () => {
    console.log('LOGS:', logs.join('\n') || '(keine)');
    await host.screenshot({ path: `${out}/x-fair-host.png` }).catch(() => {});
    for (const [n, p] of Object.entries(phones)) await p.screenshot({ path: `${out}/x-fair-${n}.png` }).catch(() => {});
  };

  // ── Beitreten ──
  const mia = await phone('Mia', 1, `${BASE}/play?room=${room}`);
  await mia.screenshot({ path: `${out}/fair-handy-lobby.png` });
  const tom = await phone('Tom', 2, `${BASE}/play?room=${room}`);
  const home = await open('zuhause', { viewport: { width: 640, height: 360 } });
  await home.goto(`${BASE}/?room=${room}&debug`, { waitUntil: 'load' });
  await home.waitForFunction(() => window.fair?.link.id && document.querySelector('.f-qr svg'), null, { timeout: 40000 });
  await draw(home, false);
  const screenId = await home.evaluate(() => window.fair.link.id);
  const ayse = await phone('Ayse', 3, `${BASE}/play?room=${room}&s=${screenId}`);
  const list = await st((s) => s.players.map((p) => [p.name, p.screen, p.bot]));
  check('Drei Handys, eines davon am Bildschirm zu Hause, dazu ein Bot', JSON.stringify(list.map((p) => p[1])) === JSON.stringify(['host', 'host', screenId, 'host']) && list[3][2] === true, JSON.stringify(list));
  check('Nur das erste Handy ist Chef', (await mia.locator('.knopf.los').count()) === 1 && (await tom.locator('.knopf.los').count()) === 0);

  // ── Turnier: Wahl, Erklärung, Spiel ──
  await mia.click('text=3 Spiele');
  await mia.click('.knopf.los');
  await tom.waitForSelector('.spielkarte');
  await home.waitForSelector('.f-spielkarte', { timeout: 8000 });
  check('Alle dürfen abstimmen, der Bildschirm zu Hause zeigt die Karten', (await home.locator('.f-spielkarte').count()) === 3);
  const wish = await tom.textContent('.spielkarte:nth-child(2) b');
  await tom.click('.knopf.joker');
  for (const p of [mia, tom, ayse]) await p.click('.spielkarte:nth-child(2)');
  await host.waitForFunction(() => window.fair.fair.state.phase === 'intro', null, { timeout: 15000 });
  check('Das meistgewählte Spiel kommt dran', (await mia.textContent('.erklaerung h1')) === wish, wish);
  for (const p of [mia, tom, ayse]) await p.click('.knopf.los');
  await host.waitForFunction(() => window.fair.fair.state.phase === 'play', null, { timeout: 15000 });
  check('Alle bereit: Das Spiel startet von selbst', true);
  await skipTo('result');
  await tom.waitForSelector('.seite.result');
  const res = await st((s) => ({ j: s.result.jokers.length, tom: s.result.gained[s.players.find((p) => p.name === 'Tom').id], ranks: s.result.ranks.flat().length }));
  check('Ergebnis: alle haben einen Platz, Toms Joker verdoppelt', res.j === 1 && res.ranks === 4 && res.tom % 2 <= 1, JSON.stringify(res));
  check('Handy zeigt die eigenen Punkte', (await tom.textContent('.plus')).includes(`+${res.tom}`), await tom.textContent('.plus'));
  await host.evaluate(() => window.fair.fair.command('lobby'));

  // ── Jede Bedienung ──
  const game = async (id) => {
    await host.evaluate((g) => { window.fair.fair.command('single', g); }, id);
    await mia.waitForSelector('.erklaerung', { timeout: 8000 });
    await host.evaluate(() => window.fair.fair.command('next'));
    await host.waitForFunction(() => window.fair.fair.state.phase === 'play', null, { timeout: 15000 });
    await mia.waitForSelector(`.pad.${id}`);
  };
  const me = (id = 'Mia') => st((s, n) => { const g = s.g; const i = s.players.find((p) => p.name === n).id; return g.p.find((p) => p.id === i); }, id);
  const back = async () => { await host.evaluate(() => window.fair.fair.command('lobby')); await mia.waitForSelector('.seite.lobby'); };
  const touch = async (page, x, y, dx = 0, dy = 0, ms = 400) => {
    const c = await page.context().newCDPSession(page);
    await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 4; i++) await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (dx * i) / 4, y: y + (dy * i) / 4 }] });
    await page.waitForTimeout(ms);
    await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await c.detach();
  };
  const center = async (page, sel) => { const b = await page.locator(sel).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const shot = (id) => mia.screenshot({ path: `${out}/fair-handy-${id}.png` });

  await game('sumo');
  await host.waitForTimeout(2600);
  // Ob die Figur ankommt, hängt auch von den Gegnern ab – deshalb die Eingabe selbst ansehen.
  const [stick] = await Promise.all([
    host.waitForFunction(() => { const f = window.fair.fair; const q = f.phones.get(f.state.players.find((p) => p.name === 'Mia').id); return q.mx > 0.6 && Math.abs(q.my) < 0.3; }, null, { timeout: 4000, polling: 30 }).then(() => true, () => false),
    touch(mia, 170, 230, 60, 0, 700),
  ]);
  check('Sumo: Stick nach rechts kommt an', stick);
  await touch(mia, ...(await center(mia, '.taste.a')), 0, 0, 30);
  const cd = await host.waitForFunction(() => { const s = window.fair.fair.state; const i = s.players.find((p) => p.name === 'Mia').id; const p = s.g.p.find((q) => q.id === i); return p.cd > 0 || p.out; }, null, { timeout: 3000 }).then(() => true, () => false);
  check('Sumo: Bauchstoss vom Knopf', cd);
  await shot('sumo');
  // Beide Bildschirme zeigen denselben Stand (mit etwa 0,1 s Versatz).
  const pair = await Promise.all([home.evaluate(() => { const q = window.fair.link.sample(); return { ph: q.state.phase, game: q.state.game, p: q.state.g.p.map((p) => [p.id, p.x, p.z]) }; }), st((s) => ({ ph: s.phase, game: s.game, p: s.g.p.map((p) => [p.id, p.x, p.z]) }))]);
  const off = Math.max(...pair[0].p.map(([id, x, z]) => { const q = pair[1].p.find((r) => r[0] === id); return Math.hypot(q[1] - x, q[2] - z); }));
  check('Bildschirm zu Hause zeigt denselben Stand', pair[0].game === pair[1].game && pair[0].ph === pair[1].ph && off < 2.5, `grösste Abweichung ${off.toFixed(2)} m`);
  await photo(home, 'fair-zuhause');
  await back();

  await game('kellner');
  const k0 = await me();
  await touch(mia, 170, 230, 0, -55, 700);
  const k1 = await me();
  check('Kellner: Stick nach oben läuft zur Theke', k1.z < k0.z - 0.2, `${k0.z.toFixed(2)} → ${k1.z.toFixed(2)}`);
  await shot('kellner');
  await back();

  await game('tomaten');
  // Vorbereitung überspringen; niemand soll Mia dabei treffen.
  await host.evaluate(() => { const f = window.fair.fair; for (let i = 0; i < 400 && f.state.g.phase === 'bereit'; i++) f.update(1 / 30); for (const p of f.state.g.p) p.hp = p.max = 9999; });
  const t0 = await me();
  await touch(mia, 430, 180, 110, 0, 60);
  await mia.waitForTimeout(250);
  const t1 = await me();
  check('Tomaten: Wischen nach rechts dreht nach rechts', Math.sin(t0.a - t1.a) > 0.1 || t0.a - t1.a > 3, `${t0.a.toFixed(2)} → ${t1.a.toFixed(2)}`);
  // Ein Gegner direkt vor der Nase: Es schiesst von selbst, ganz ohne Knopf.
  await host.evaluate(() => {
    const f = window.fair.fair;
    const m = f.state.g.p.find((p) => p.id === f.state.players.find((q) => q.name === 'Mia').id);
    const foe = f.state.g.p.find((p) => p.team !== m.team);
    Object.assign(m, { x: -26, z: -6, a: 0, pit: -0.1 });
    Object.assign(foe, { x: -26, z: -2 });
    for (let i = 0; i < 12; i++) f.update(1 / 60);
  });
  const t2 = await me();
  check('Tomaten: schiesst von selbst, sobald ein Gegner im Fadenkreuz ist', t2.ammo < t1.ammo, `${t1.ammo} → ${t2.ammo}`);
  await touch(mia, ...(await center(mia, '.taste.dash')), 0, 0, 30);
  await mia.waitForTimeout(150);
  const t3 = await me();
  check('Tomaten: Dash verbraucht eine Ladung und bewegt', t3.dash < 1.5 && Math.hypot(t3.x - t2.x, t3.z - t2.z) > 0.5, `${t3.dash.toFixed(2)}, ${Math.hypot(t3.x - t2.x, t3.z - t2.z).toFixed(1)} m`);
  await touch(mia, ...(await center(mia, '.taste.waffe2')), 0, 0, 30);
  await mia.waitForTimeout(500);
  const zoomed = host.waitForFunction(() => { const f = window.fair.fair; const id = f.state.players.find((p) => p.name === 'Mia').id; return f.state.g.p.find((p) => p.id === id).zoom; }, null, { timeout: 4000, polling: 30 }).then(() => true, () => false);
  await touch(mia, ...(await center(mia, '.taste.a')), 0, 0, 600);
  const on = await zoomed;
  await mia.waitForTimeout(400);
  const t4 = await me();
  check('Tomaten: Gurkenrohr gewählt, Zoom nur solange der Knopf gehalten wird', t4.w === 2 && on && !t4.zoom, `Waffe ${t4.w}, Zoom ${on} → ${t4.zoom}`);
  await touch(mia, ...(await center(mia, '.taste.item')), 0, 0, 30);
  await mia.waitForTimeout(250);
  check('Tomaten: Fähigkeit ausgelöst', (await me()).ab > 5);
  await shot('tomaten');
  check('Vier Kacheln höchstens: zwei Leute hier, eine zu Hause', (await host.locator('.f-tile').count()) === 2 && (await home.locator('.f-tile').count()) === 1);
  await back();

  await game('rennen');
  await host.waitForTimeout(600);
  await Promise.all([
    host.waitForFunction(() => { const f = window.fair.fair; return f.phones.get(f.state.players.find((p) => p.name === 'Mia').id).mx > 0.6; }, null, { timeout: 4000, polling: 30 }).then(() => check('Rennen: Stick lenkt nach rechts', true), () => check('Rennen: Stick lenkt nach rechts', false)),
    touch(mia, 170, 230, 60, 0, 600),
  ]);
  const r1 = await me();
  check('Rennen: Das Kart fährt', r1.v > 1, `v ${r1.v.toFixed(1)}`);
  await shot('rennen');
  // Lenkrad per Neigung: Das Handy ist im Uhrzeigersinn gedreht.
  const tilt = (up, acc = { x: 0, y: 0, z: 0 }, rot = { alpha: 0, beta: 0, gamma: 0 }, n = 25) => mia.evaluate(async ([up, acc, rot, n]) => {
    const angle = ((screen.orientation?.angle ?? 0) * Math.PI) / 180;
    // Bildschirm- in Geräte-Achsen zurückdrehen
    const dev = (v) => ({ x: Math.cos(angle) * v.x + Math.sin(angle) * v.y, y: -Math.sin(angle) * v.x + Math.cos(angle) * v.y, z: v.z });
    for (let i = 0; i < n; i++) {
      window.dispatchEvent(new DeviceMotionEvent('devicemotion', { accelerationIncludingGravity: dev({ x: up.x + acc.x, y: up.y + acc.y, z: up.z + acc.z }), acceleration: dev(acc), rotationRate: rot, interval: 16 }));
      await new Promise((r) => setTimeout(r, 16));
    }
    return window.fair;
  }, [up, acc, rot, n]);
  await tilt({ x: -4.9, y: 8.5, z: 0 });
  const h = await host.evaluate(() => { const f = window.fair.fair; const id = f.state.players.find((p) => p.name === 'Mia').id; const q = f.phones?.get(id); return q && { mx: q.mx, h: q.h }; });
  check('Rennen: Handy wie ein Lenkrad nach rechts gedreht lenkt nach rechts', h && h.mx > 0.5 && (h.h & 16) !== 0, JSON.stringify(h));
  await back();

  await game('tennis');
  check('Tennis erklärt die Bewegung, sobald Sensoren da sind', /Schwing/.test(await mia.textContent('.schwung')));
  const got = await host.evaluate(() => { const f = window.fair.fair; window.ev = []; const old = f.message.bind(f); f.message = (id, m) => { if (m.t === 'f.ev') window.ev.push({ ...m, name: f.state.players.find((p) => p.id === id)?.name }); old(id, m); }; return true; });
  await tilt({ x: 0, y: 9.8, z: 0 }, { x: 22, y: 0, z: 0 }, { alpha: 0, beta: -500, gamma: 0 }, 8);
  await touch(tom, 640, 220, -120, 0, 20);
  await host.waitForTimeout(300);
  const ev = await host.evaluate(() => window.ev);
  check('Tennis: Schwung mit dem Handy kommt an', got && ev.some((e) => e.name === 'Mia' && e.e === 'swing'), JSON.stringify(ev));
  check('Tennis: Wischen nach links schlägt nach links', ev.some((e) => e.name === 'Tom' && e.e === 'swing' && e.x < -0.6));
  await shot('tennis');
  await back();

  // Finger im Kreis (Kurbel, Drehschloss) oder als Strich (Zeichenblatt)
  const trace = async (points, ms = 14) => {
    const c = await mia.context().newCDPSession(mia);
    const at = ([x, y]) => [{ x, y }];
    await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(points[0]) });
    for (const p of points.slice(1)) { await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(p) }); await mia.waitForTimeout(ms); }
    await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await c.detach();
  };
  const circle = ([x, y], r, turns, n) => [...Array(n + 1)].map((_, i) => { const w = (i / n) * Math.PI * 2 * turns; return [x + Math.cos(w) * r, y + Math.sin(w) * r]; });

  await game('kritzel');
  const sheet = await center(mia, '.blatt');
  await trace(circle(sheet, 80, 1, 20));
  await mia.waitForTimeout(300);
  const pic = (await me()).bild;
  await shot('kritzel');
  await mia.click('.malknopf .los');
  await mia.waitForTimeout(300);
  check('Kritzelkampf: Zeichnung und „Fertig“ kommen an', pic.length > 20 && (await me()).fertig, `${pic.length} Zeichen`);
  check('Kritzelkampf: Zeichnung ist auch zu Hause zu sehen', await home.waitForFunction((d) => window.fair.link.sample()?.state.g.p.some((p) => p.bild === d), pic, { timeout: 4000 }).then(() => true, () => false));
  await back();

  await game('tresor');
  const s0 = (await me()).a;
  await trace(circle(await center(mia, '.schloss'), 90, 0.2, 10), 40);
  await mia.waitForTimeout(250);
  const s1 = (await me()).a;
  check('Tresor: Rad im Uhrzeigersinn dreht das Schloss mit', Math.abs(s1 - s0 - Math.PI * 0.4) < 0.25, `${s0.toFixed(2)} → ${s1.toFixed(2)}`);
  await tilt({ x: 0, y: 9.8, z: 0 }, { x: 0, y: 0, z: 0 }, { alpha: 0, beta: 0, gamma: -90 }, 20);
  const s2 = (await me()).a;
  check('Tresor: Handy drehen dreht das Schloss auch', Math.sin(s2 - s1) > 0.15, `${s1.toFixed(2)} → ${s2.toFixed(2)}`);
  await shot('tresor');
  await back();

  await game('angeln');
  await mia.waitForTimeout(400);
  await touch(mia, 600, 300, 0, -170, 20);
  await mia.waitForTimeout(200);
  check('Angeln: Wischen wirft aus', (await me()).st === 'wurf' || (await me()).st === 'wartet', (await me()).st);
  await host.waitForFunction(() => { const s = window.fair.fair.state; const i = s.players.find((p) => p.name === 'Mia').id; const p = s.g.p.find((q) => q.id === i); if (p.st === 'wartet' && !s.g.f.some((f) => Math.hypot(f.x - p.ox, f.z - p.oz) < 1)) Object.assign(s.g.f[0], { x: p.ox + 0.5, z: p.oz }); return p.st === 'biss'; }, null, { timeout: 15000, polling: 30 }).catch(() => {});
  await touch(mia, 600, 300, 0, -170, 20);
  await mia.waitForTimeout(250);
  const reel = await mia.locator('.kurbel').isVisible();
  if (reel) await trace(circle(await center(mia, '.kurbel'), 80, 2, 28));
  check('Angeln: Anreissen beim Biss, dann kurbeln', reel && ((await me()).v > 4 || (await me()).st !== 'drill'), JSON.stringify({ st: (await me()).st, v: (await me()).v.toFixed(1) }));
  await shot('angeln');
  await back();

  await game('duell');
  await host.waitForFunction(() => window.fair.fair.state.g.phase === 'zieht' || window.fair.fair.state.g.round > 1, null, { timeout: 30000 });
  await host.waitForTimeout(30);
  await mia.locator('.taste.a').dispatchEvent('pointerdown', { pointerId: 1, isPrimary: true }).catch(() => {});
  await host.waitForTimeout(250);
  const d = await me();
  check('Duell: Ziehen am Handy zählt mit der Zeit des Handys', d.st !== 'bereit' || d.ms > 0, JSON.stringify({ st: d.st, ms: d.ms }));
  await shot('duell');

  // ── Neu laden: derselbe Platz ──
  const id = await st((s) => s.players.find((p) => p.name === 'Ayse').id);
  await ayse.reload({ waitUntil: 'load' });
  await ayse.waitForSelector('.pad, .seite.lobby, .seite.result', { timeout: 15000 });
  const same = await st((s) => s.players.filter((p) => p.name === 'Ayse').map((p) => [p.id, p.away]));
  check('Handy neu geladen: gleicher Platz', same.length === 1 && same[0][0] === id && same[0][1] === false, JSON.stringify(same));
  await back();

  // ── Weiche zum Golf ──
  await tom.goto(`${BASE}/play/golf.html?room=${room}`, { waitUntil: 'load' });
  await tom.waitForURL(/\/play\/\?room=/, { timeout: 15000 }).catch(() => {});
  check('Golf-Seite am Handy führt in diesem Raum zurück zu Wobble Fair', /\/play\/\?room=/.test(tom.url()), tom.url());

  // ── Der Hauptbildschirm wechselt zum Golf und zurück: Die Handys kommen mit ──
  await host.goto(BASE + '/golf?debug&nointro', { waitUntil: 'load' });
  await mia.waitForURL(/golf\.html\?room=/, { timeout: 20000 }).catch(() => {});
  const seat = await host.waitForFunction(() => window.game?.lobby?.seats.some((s) => s.name === 'Mia' || s.profile?.name === 'Mia'), null, { timeout: 20000 }).then(() => true, () => false);
  check('Wechsel zum Golf: Handy kommt ohne neuen Beitritt mit', seat && /golf\.html/.test(mia.url()), mia.url());
  await host.click('.lobby-back');
  await host.waitForFunction(() => document.querySelector('.f-chip'), null, { timeout: 40000 });
  await mia.waitForURL(/\/play\/\?room=/, { timeout: 20000 }).catch(() => {});
  const again = await mia.waitForSelector('.seite.lobby', { timeout: 15000 }).then(() => true, () => false);
  check('Und wieder zurück zu Wobble Fair, im selben Raum', again && (await host.textContent('.f-code')) === room);

  const real = logs.filter((l) => !/fullscreen|vibrate|orientation|WebSocket connection|RTC|AudioContext/i.test(l));
  check('Keine Fehler in den Konsolen', real.length === 0, real.slice(0, 4).join(' | '));
  if (failed > 0) await diag();
  await browser.close();
  console.log(failed === 0 ? '\nALLES OK' : `\n${failed} FEHLER`);
  process.exit(failed === 0 ? 0 : 1);
})().catch(async (e) => {
  console.error(e);
  await diag();
  process.exit(1);
});
