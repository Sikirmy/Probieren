// End-to-End-Test für Meilenstein 7: Modi und Regeln am Handy (VIP), Teams, Outfit, Emotes,
// Übersichtskamera, Team-Wertung, Musik – mit zwei Handys und einem Bot.
//
// Voraussetzung: Die Server laufen ("npm run dev"). Aufruf:  npm run e2e:modi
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
    page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/GL Driver Message|AudioContext/.test(m.text())) logs.push(`[${tag} ${m.type()}] ${m.text()}`); });
    page.on('pageerror', (e) => logs.push(`[${tag} pageerror] ${e.message}\n${e.stack}`));
  };

  const displayCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const display = await displayCtx.newPage();
  watch(display, 'display');
  await display.goto(BASE + '/', { waitUntil: 'load' });
  await display.waitForFunction(() => /^[A-Z]{4}$/.test(document.querySelector('.join-lobby .join-code')?.textContent ?? ''), null, { timeout: 30000 });
  const room = await display.textContent('.join-lobby .join-code');
  const joinUrl = `${BASE}/play?room=${room}`;
  // Ton freischalten (Klick am Display).
  await display.mouse.click(640, 360);
  const waitSim = (fn, arg, timeout = 30000) => display.waitForFunction(fn, arg, { timeout });
  const lobbyState = () => display.evaluate(() => window.game.lobby.lobbyState());

  const phones = [];
  diag = async () => {
    console.log('LOGS:', logs.join('\n') || '(keine)');
    console.log('Phase:', await display.evaluate(() => window.game.phaseName).catch(() => '?'));
    await display.screenshot({ path: `${out}/x-modi-display.png` }).catch(() => {});
    for (const p of phones) await p.page.screenshot({ path: `${out}/x-modi-${p.name}.png` }).catch(() => {});
  };
  async function openPhone(name) {
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    watch(page, name);
    await page.goto(joinUrl, { waitUntil: 'load' });
    await page.fill('.join .name', name);
    await page.locator('.go').tap();
    await page.waitForSelector('.lobby:not([hidden])', { timeout: 20000 });
    const phone = { name, page, ctx };
    phones.push(phone);
    return phone;
  }

  const simi = await openPhone('Simi');
  const lena = await openPhone('Lena');
  // Statistik vorbelegen: Simi hat schon ein Match gewonnen (schaltet Krone, Flamingo, Konfetti frei).
  await simi.page.evaluate(() => localStorage.setItem('krawall.stats', JSON.stringify({ matches: 3, wins: 1, holes: 6, knockouts: 2 })));

  // ═══ A) Reiter "Match": Modus Teams, Kamera Übersicht, Bot dazu ═══
  await simi.page.locator('.tab', { hasText: 'Match' }).tap();
  await simi.page.locator('.mode-card', { hasText: 'Teams' }).tap();
  await waitSim(() => window.game.lobby.settings.mode === 'teams');
  check('VIP stellt am Handy den Modus „Teams“ ein', true);
  await simi.page.locator('.set-row', { hasText: 'Kamera' }).locator('.seg-item', { hasText: 'Übersicht' }).tap();
  await waitSim(() => window.game.lobby.settings.camera === 'overview');
  check('Kamera „Übersicht“ gewählt', true);
  await simi.page.locator('.set-row', { hasText: 'Bots' }).locator('.seg-item', { hasText: '+' }).tap();
  await waitSim(() => window.game.lobby.players.length === 3);
  const s1 = await lobbyState();
  const teamsOf = s1.players.filter((p) => p.role === 'player').map((p) => p.team);
  check('Jeder Spieler ist in einem Team (2 Teams)', teamsOf.every((t) => t === 0 || t === 1), JSON.stringify(teamsOf));
  await lena.page.waitForSelector('.team-box:not([hidden]) .team-btn');
  check('Lena sieht die Teamwahl, aber nicht die Regel-Knöpfe', (await lena.page.locator('.team-btn').count()) === 2);
  await lena.page.locator('.tab', { hasText: 'Match' }).tap();
  check('Lena sieht die Regeln nur zum Lesen', await lena.page.locator('.page-match.readonly').isVisible());
  // Lena wechselt ins andere Team als Simi.
  const simiTeam = s1.players.find((p) => p.profile.name === 'Simi').team;
  await lena.page.locator(`.team-btn[data-team="${1 - simiTeam}"]`).tap();
  await waitSim((t) => window.game.lobby.lobbyState().players.find((p) => p.profile.name === 'Lena').team === t, 1 - simiTeam);
  check('Lena wechselt das Team', true);
  await simi.page.screenshot({ path: `${out}/m7-1-handy-regeln.png` });

  // ═══ B) Outfit: Hut und Schläger wählen ═══
  await simi.page.locator('.tab', { hasText: 'Outfit' }).tap();
  await simi.page.reload({ waitUntil: 'load' }); // Statistik neu laden
  await simi.page.waitForSelector('.lobby:not([hidden])', { timeout: 20000 });
  await simi.page.locator('.tab', { hasText: 'Outfit' }).tap();
  const hatRow = simi.page.locator('.outfit-row', { hasText: 'Hut' });
  for (let i = 0; i < 8; i++) {
    if ((await hatRow.locator('b').textContent()) === 'Krone') break;
    await hatRow.locator('.outfit-step').nth(0).tap();
    await simi.page.waitForTimeout(150);
  }
  await waitSim(() => window.game.lobby.players.find((s) => s.name === 'Simi')?.cosmetics.hat === 'krone');
  check('Simi trägt die Krone (freigeschaltet durch einen Sieg)', true);
  const clubRow = simi.page.locator('.outfit-row', { hasText: 'Schläger' });
  await clubRow.locator('.outfit-step').nth(1).tap();
  await waitSim(() => window.game.lobby.players.find((s) => s.name === 'Simi')?.cosmetics.clubSkin === 'baguette');
  check('Schläger-Skin „Baguette“', true);
  // Lena ohne Statistik: die Krone ist gesperrt und wird übersprungen.
  await lena.page.locator('.tab', { hasText: 'Outfit' }).tap();
  const lenaHat = lena.page.locator('.outfit-row', { hasText: 'Hut' });
  for (let i = 0; i < 9; i++) await lenaHat.locator('.outfit-step').nth(1).tap();
  const lenaCos = await display.evaluate(() => window.game.lobby.players.find((s) => s.name === 'Lena')?.cosmetics.hat);
  check('Gesperrte Hüte lassen sich nicht wählen', !['krone', 'hoerner', 'cowboy', 'propeller'].includes(lenaCos), lenaCos);
  check('Outfit-Reiter zeigt, was zum Freischalten fehlt', /🔒/.test(await lenaHat.textContent()));
  await simi.page.screenshot({ path: `${out}/m7-2-handy-outfit.png` });

  // ═══ C) Emote in der Lobby ═══
  await lena.page.locator('.lobby .emote-btn').tap();
  await lena.page.waitForSelector('.lobby .emote-wheel.show');
  await lena.page.screenshot({ path: `${out}/m7-3-handy-emotes.png` });
  await lena.page.locator('.lobby .emote-wheel.show .emote-item', { hasText: 'Haha' }).tap();
  await waitSim(() => window.game.emoteLog.some((e) => e.id === 'lachen'));
  check('Emote vom Handy kommt am Display an', true);
  await display.waitForTimeout(300);
  await display.screenshot({ path: `${out}/m7-4-lobby-teams.png` });
  check('Lobby-Karten zeigen die Teams', (await display.locator('.lobby-card .lc-team:not([hidden])').count()) === 3);
  check('Musik läuft in der Lobby', (await display.evaluate(() => window.game.musicMood)) === 'lobby');

  // ═══ D) Match mit Übersichtskamera ═══
  await simi.page.locator('.ready').tap();
  await lena.page.locator('.ready').tap();
  await simi.page.waitForFunction(() => !document.querySelector('.start').disabled, null, { timeout: 10000 });
  await simi.page.locator('.start').tap();
  await waitSim(() => window.game.phaseName === 'playing', null, 120000);
  check('Übersichtskamera: eine gemeinsame Ansicht statt Kacheln', (await display.evaluate(() => window.game.stageViewCount)) === 1 && (await display.locator('.tile').count()) === 0);
  await display.waitForSelector('.overview:not(.hidden) .ov-card');
  check('Spielerleiste und Namensschilder', (await display.locator('.ov-card').count()) === 3 && (await display.locator('.ov-label').count()) === 3);
  check('Musik im Spiel', (await display.evaluate(() => window.game.musicMood)) === 'play');
  // Teams: Kein Eigenbeschuss – ein Treffer auf den Mitspieler prallt ab.
  const ff = await display.evaluate(() => {
    const w = window.game.world;
    const [a, b, c] = w.players;
    const mate = [b, c].find((p) => w.teamOf.get(p.id) === w.teamOf.get(a.id));
    const foe = [b, c].find((p) => w.teamOf.get(p.id) !== w.teamOf.get(a.id));
    const r1 = mate ? w.hitPlayer(mate, { by: a.id, cause: 'melee', kind: 'melee', stun: 1, knockback: 1, dirX: 1, dirZ: 0 }) : 'kein Mitspieler';
    const r2 = w.hitPlayer(foe, { by: a.id, cause: 'melee', kind: 'melee', stun: 1, knockback: 1, dirX: 1, dirZ: 0 });
    return { r1, r2 };
  });
  check('Kein Eigenbeschuss im Team, Gegner werden getroffen', ff.r1 === 'immune' && ff.r2 === 'stunned', JSON.stringify(ff));
  // Emote im Spiel: Blase über dem Golfer.
  await simi.page.locator('.pad .emote-btn').tap();
  await simi.page.locator('.pad .emote-wheel.show .emote-item', { hasText: 'Jaaa' }).tap();
  await waitSim(() => window.game.emoteLog.some((e) => e.id === 'jubel'));
  await display.waitForTimeout(600);
  await display.screenshot({ path: `${out}/m7-5-uebersicht.png` });
  check('Emote im Spiel', true);

  // ═══ E) Loch zu Ende: Team-Wertung ═══
  await display.evaluate(() => { const m = window.game.currentMatch; m.phaseLeft = 0.05; });
  await waitSim(() => window.game.phaseName === 'overtime', null, 20000);
  await display.evaluate(() => { window.game.currentMatch.phaseLeft = 0.05; });
  await waitSim(() => window.game.phaseName === 'holeResult', null, 20000);
  await display.waitForSelector('.result.show .result-team');
  check('Ergebnis zeigt die Teams', (await display.locator('.result-team').count()) === 2);
  await display.waitForTimeout(500);
  await display.screenshot({ path: `${out}/m7-6-team-ergebnis.png` });
  await simi.page.waitForSelector('.veil.show .team-score span', { timeout: 10000 });
  check('Handy zeigt den Team-Stand', (await simi.page.locator('.veil.show .team-score span').count()) === 2);
  await simi.page.screenshot({ path: `${out}/m7-7-handy-team-stand.png` });

  // ═══ F) Taste O: zurück zum Splitscreen ═══
  await display.evaluate(() => window.game.lobby.settings);
  await simi.page.locator('.again.show').tap().catch(() => {});
  await waitSim(() => window.game.phaseName === 'playing' || window.game.phaseName === 'holeIntro', null, 60000);
  await display.keyboard.press('o');
  await waitSim(() => window.game.stageViewCount === 2, null, 10000).catch(() => {});
  check('Taste O schaltet auf Splitscreen (2 Kacheln für 2 Handys)', (await display.evaluate(() => window.game.stageViewCount)) === 2);

  check('Keine Fehler in den Konsolen', logs.length === 0, logs.slice(0, 5).join(' | '));
  console.log(failed === 0 ? '\nALLE PRÜFUNGEN BESTANDEN' : `\n${failed} PRÜFUNG(EN) FEHLGESCHLAGEN`);
  if (failed) await diag();
  await browser.close();
  process.exit(failed ? 1 : 0);
})().catch(async (e) => {
  console.error(e);
  await diag();
  process.exit(1);
});
