# Krawall Open – Architektur

Couch-Multiplayer-Party-Golf: Ein grosser Bildschirm zeigt das Spiel, bis zu 8 Handys sind die Controller.
Alle schlagen gleichzeitig ab, rennen zum eigenen Ball und sabotieren sich unterwegs.

Stand: **Meilenstein 7** (Modi mit Teams, Übersichtskamera, Kosmetik mit Freischalten, Emotes, Sound und Musik;
dazu alle 17 Items, Golfcart, Wind, Nahkampf, Stun und Trefferschutz).
Was schon läuft und was erst als Typ/Daten existiert, steht in [Abschnitt 8](#8-stand-der-meilensteine).

## 1. Überblick

```mermaid
flowchart LR
  subgraph Handy["Handy-Browser  /play"]
    C["Controller-Client<br/>Touch-Eingabe, persönliche Infos<br/>kein 3D"]
  end
  subgraph Host["Node.js"]
    S["Relay-Server<br/>Räume, Beitritt, Reconnect<br/>keine Spiellogik"]
  end
  subgraph TV["PC/TV-Browser  /"]
    D["Display-Client<br/>Simulation (Rapier) + Grafik (Three.js)<br/>host-autoritativ"]
  end
  C -- "Eingaben (30 Hz Zustand + Button-Events)" --> S
  S -- "relay.from" --> D
  D -- "relay.to (Phase, persönlicher Zustand, Feedback)" --> S
  S --> C
  C -. "optional: WebRTC-DataChannel, Server nur Signaling" .-> D
```

| Teil | Aufgabe | Enthält bewusst nicht |
|---|---|---|
| **Display** (`display/`) | Komplette Simulation: Physik, Treffer, Items, Scoring, Match-Ablauf. Rendert alle Kacheln, HUD, Audio. Zeigt Raum-Code und QR-Code. | Netzwerk-Sonderfälle wie Prediction – alle schauen auf denselben Bildschirm. |
| **Controller** (`controller/`) | Joystick, Buttons, Schlag-Modus, Minikarte, eigene Punkte. Vibration, Wake Lock. | Three.js, Spiellogik. |
| **Server** (`server/`) | Raum-Codes, Verbindungsaufbau, Weiterleiten in beide Richtungen, Reconnect-Fenster, WebRTC-Signaling. Liefert in Produktion die gebauten Clients aus. | Jede Spiellogik. Spiel-Nachrichten sind für ihn undurchsichtig. |
| **Shared** (`shared/`) | Nachrichtentypen, Datenmodelle, Konstanten, Balancing-/Item-/Loch-Daten, Terrain-Generator. | Abhängigkeiten (läuft in Browser und Node). |

### Warum host-autoritativ auf dem Display?

Alle Spieler sehen dasselbe Bild. Es gibt deshalb nur eine Wahrheit, und sie entsteht dort, wo sie angezeigt
wird. Die Latenz ist allein der Weg Handy → Display; Client-Prediction und Reconciliation entfallen.

### Latenz-Budget (Ziel unter 80 ms im WLAN)

| Abschnitt | Budget |
|---|---|
| Touch-Event → Senden (Buttons sofort, Zustand alle 33 ms) | 0–33 ms |
| WLAN + Relay (WebSocket, lokal) | 5–20 ms |
| Warten auf den nächsten Simulationsschritt (60 Hz) | 0–17 ms |
| Rendern + Bildausgabe | ca. 17 ms |

Buttons gehen als eigenes Ereignis sofort raus und warten nicht auf den 30-Hz-Takt. Das Display misst pro Handy
die Umlaufzeit (`ping`/`pong`, einmal pro Sekunde) und zeigt sie am Namen und im Debug-Overlay. Im Test auf einem
Rechner lag sie bei 5–15 ms.

**WebRTC-Upgrade.** Nach dem Beitritt bietet das Handy einen DataChannel an (`controller/src/rtc.ts`), das
Display nimmt an (`RelayClient`); der Server leitet nur `relay.signal` weiter. Keine STUN/TURN-Server – es geht
nur um das lokale Netz. Über den Kanal laufen ausschliesslich die häufigen Zustands-Nachrichten (`RTC_UP`: `in`,
`pong`; `RTC_DOWN`: `you`, `ping`), **ungeordnet und ohne Neuübertragung**: Ein verlorenes Paket ersetzt das
nächste, und keins kann die folgenden aufhalten. Alles andere bleibt auf dem WebSocket, damit Lobby, Phasen und
Ergebnisse zuverlässig und in Reihenfolge ankommen. Beide Seiten senden alle 0,5 s einen Herzschlag, der mitmeldet,
ob sie die Gegenseite hören; benutzt wird der Kanal nur, solange in den letzten 1,5 s beide Richtungen getragen
haben. Sonst geht alles über den WebSocket, und das Handy baut den Kanal neu auf. Weil Eingaben so auf zwei
Wegen kommen können, verwirft `RemoteInput` überholte (`s` kleiner als die letzte; ein grosser Rücksprung heisst
"Handy neu geladen").

## 2. Ordnerstruktur

```
krawall-open/
├── package.json            npm-Workspaces, "npm run dev" startet alles
├── tsconfig.base.json
├── docs/ARCHITEKTUR.md     dieses Dokument
├── shared/                 @krawall/shared – wird als TypeScript-Quelle direkt importiert
│   ├── src/
│   │   ├── constants.ts    Titel, Limits, Raten, Ports, Spielerfarben, Charaktere
│   │   ├── models.ts       Datenmodelle (Player, Ball, Item, Hole, MatchState, ...)
│   │   ├── protocol.ts     alle Nachrichten Handy ↔ Server ↔ Display
│   │   ├── balancing.ts    Typ der Balancing-Datei
│   │   ├── items.ts        Item-Register
│   │   ├── courses.ts      Kurs- und Loch-Register, Kurswahl (COURSE_CHOICES, Tour: courseHoleIds)
│   │   ├── terrain.ts      Terrain-Generator (Loch-Datei → Höhenraster + Untergrund)
│   │   ├── scoring.ts      Punkte eines Lochs als erklärte Zeilen (reine Funktion)
│   │   ├── rules.ts        Modi und Teams; rulesFor(): was im gewählten Modus gilt (Items, Nahkampf, Zeiten, Teams)
│   │   ├── cosmetics.ts    Kosmetik-Katalog mit Freischalt-Bedingungen, Bilanz, Emotes
│   │   └── math.ts
│   ├── data/
│   │   ├── balancing.json  alle Spielwerte
│   │   ├── items.json      17 Items mit eigenen Namen und Parametern
│   │   └── courses/        wald/, wueste/, schnee/: je kurs.json und loch-01.json bis loch-03.json
│   └── test/
├── display/                @krawall/display – Vite + Three.js + Rapier
│   ├── src/
│   │   ├── main.ts
│   │   ├── game/
│   │   │   ├── Game.ts       Spielschleife; zeigt, was Match und Simulation melden, und schickt es an die Handys
│   │   │   ├── Match.ts      Ablauf eines Matches: Löcher, Phasen, Zeiten, Punktestand (reine Logik)
│   │   │   ├── Roster.ts     Plätze: Spieler/Zuschauer/Bots, Farben, Bereit, VIP, Einstellungen (reine Logik)
│   │   │   └── ranking.ts    Fortschritt der Spieler im laufenden Loch
│   │   ├── sim/            Simulation ohne Grafik (läuft auch in Node-Tests)
│   │   │   ├── SimWorld.ts   Physikwelt, Terrain, Objekte, Checkpoints, Resets, Treffer (Nahkampf, Ball)
│   │   │   ├── PlayerSim.ts  Charakter-Controller, Schlaghaltung, Aufladen, Stun und Trefferschutz, Inventar
│   │   │   ├── BallSim.ts    Rollen, Aufsetzen, Loch, Gefahrenzonen
│   │   │   ├── shot.ts       Schlag-Mathematik, Flugbahn-Vorschau
│   │   │   ├── ItemSystem.ts Koffer, Inventar, Zufallsvergabe mit Rubber-Banding, Wirkung der Items, Suchdackel
│   │   │   ├── NavGrid.ts    Wegenetz für Bots: begehbare Zellen (1 m), Wegsuche (A*)
│   │   │   ├── Bot.ts        Bot: läuft zum Ball, wählt und führt Schläge aus – liefert PlayerIntent
│   │   │   ├── physics.ts    Rapier-Init, Kollisionsgruppen
│   │   │   └── types.ts      PlayerIntent, SimEvent
│   │   ├── input/          KeyboardInput (Tastatur + Maus), GamepadInput (Gamepads, Standard-Belegung)
│   │   ├── net/            RelayClient (Raum, Nachrichten), RemoteInput (Handy -> PlayerIntent),
│   │   │                   Minikarte als Bild, QR-Code als SVG
│   │   ├── audio/Sound.ts  WebAudio: Geräusche und Musik, alles erzeugt, keine Dateien
│   │   ├── render/         Stage (Renderer, Kacheln, Schatten-Regel), Kurs, Golfer, Ball, Kamera, Partikel,
│   │   │                   OverviewCamera (eine Kamera für alle), cosmetics (Hüte, Gesichter, Muster, Schläger),
│   │   │                   Sky (Himmel, Wolken), Surroundings (Landschaft, Wald, Berge), water (Wasser-Shader),
│   │   │                   trees und vegetation (Bäume, Gras, Blumen, Büsche mit Wind-Wiegen), biome (Look pro Landschaft),
│   │   │                   LobbyScene (Golfer-Reihe am Abschlag), BlobShadows (Schatten-Kleckse),
│   │   │                   ItemViews (Koffer, Suchdackel, Schusslinie)
│   │   ├── hud/            DOM-Overlay: Lobby, Kachel-HUD mit Item-Karten, Killfeed, Rangliste, Ergebnis,
│   │   │                   OverviewHud (Namensschilder und Spielerleiste der Übersichtskamera), Emote-Feed
│   │   └── debug/          Physik-Linien
│   └── test/               Headless-Tests: Simulation (auch mit acht Spielern), Kampf und Items, Match-Ablauf und
│                           Punkte, Wegenetz und Bots, Lobby-Logik, Kachel-Aufteilung, Eingabe vom Handy; dazu Mess-Skripte
│                           (probe.ts: Schlagweiten, botprobe.ts/bottrace.ts: Bots)
├── controller/             @krawall/controller – Vite, Vanilla TS, kein 3D
│   └── src/
│       ├── main.ts         zeigt je nach Phase und Rolle: Beitreten, Lobby, Controller oder Zuschauer-Ansicht
│       ├── connection.ts   WebSocket, Beitritt, Token, automatischer Reconnect
│       ├── join.ts         Raum-Code, Name, Farbe
│       ├── lobby.ts        Reiter Golfer/Outfit/Match, Team-Wahl, Bereit; für den VIP: Modus, Regeln, Start, Bots, Entfernen
│       ├── emotes.ts       Emote-Knopf mit Rad
│       ├── stats.ts        Bilanz (Matches, Siege, Einlochen, Knockouts) im localStorage, meldet Freischaltungen
│       ├── uisound.ts      leise Klick-Töne am Handy (standardmässig aus)
│       ├── pad.ts          Joystick, Wischen, Buttons, Item-Karten (Gesten), Schlag-Modus, Uhr und Punkte, Menü, Ergebnis
│       ├── watch.ts        Zuschauer: Rangliste
│       ├── ranking.ts, joystick.ts, minimap.ts
│       ├── device.ts       Vollbild, Querformat, Wake Lock, Vibration
│       └── profile.ts      Profil im localStorage
├── server/                 @krawall/server – Node.js + ws
│   ├── src/relay.ts        Räume, Beitritt, Rollen, Reconnect, Weiterleitung (ohne Transport, testbar)
│   ├── src/index.ts        HTTP, WebSocket unter /ws, Heartbeat, statische Dateien
│   └── test/               Relay-Logik mit Attrappen, echter Server mit WebSockets
├── e2e/handy.e2e.cjs       End-to-End-Test: Display + ein Handy im Headless-Browser
├── e2e/lobby.e2e.cjs       End-to-End-Test: Display + zehn Handys (Lobby, acht Kacheln, Reconnect)
├── e2e/match.e2e.cjs       End-to-End-Test: Display + zwei Handys + zwei Bots (ganzes Match über drei Löcher)
├── e2e/kampf.e2e.cjs       End-to-End-Test: Display + zwei Handys (Items, Nahkampf, Stun, Trefferschutz)
├── e2e/chaos.e2e.cjs       End-to-End-Test: Golfcart, Wind, Zielwahl, restliche Items
├── e2e/modi.e2e.cjs        End-to-End-Test: Teams, Outfit, Emotes, Übersichtskamera, Team-Ergebnis
├── e2e/geraete.e2e.cjs     End-to-End-Test: WebRTC samt Rückfall, Gyro-Zielen, Gamepad
└── Dockerfile
```

In der Entwicklung ist der Vite-Server des Displays (Port 5173) die gemeinsame Adresse: Er leitet `/play` an den
Controller-Server (5174) und `/ws`, `/health` an den Relay-Server (8787) weiter. Handys brauchen so nur eine
Adresse. In Produktion liefert der Relay-Server alles auf einem Port aus.

## 3. Simulation

- **Fester Zeitschritt, 60 Hz.** Die Grafik interpoliert zwischen den letzten beiden Schritten und läuft mit der
  Bildfrequenz des Monitors.
- **Eine Eingabe-Schnittstelle für alle Quellen.** Tastatur, Gamepad, Handy und Bots liefern pro Schritt einen
  `PlayerIntent` (Bewegung, Zieldrehung, Sprung, Hechtsprung, Schlag gehalten, Schleichen, Winkelstufe). Die
  Simulation kennt die Quelle nicht. Quellen: `KeyboardInput`, `PadState` (Gamepad), `RemoteInput` (Handy) und `BotBrain`.
- **Gyro-Zielen (`controller/src/gyro.ts`):** Drehrate aus `devicemotion` (`rotationRate`), projiziert auf die
  Richtung der Schwerkraft (`accelerationIncludingGravity`) – so zählt nur die Drehung um die senkrechte Achse,
  gleich wie das Handy gehalten wird. Totzone 2 °/s. Das Handy addiert sie zum aufsummierten Zielwinkel `ay`;
  das Display merkt keinen Unterschied zum Wischen. Persönliche Einstellung (localStorage), nicht Teil der
  Match-Einstellungen.
- **Eingabe vom Handy (`RemoteInput`):** Der Zustand kommt mit 30 Hz, die Simulation läuft mit 60 Hz. Die
  Zieldrehung wird deshalb über wenige Schritte verteilt (ruhige Kamera, rund 16 ms Verzögerung). Kommt 400 ms
  lang kein Zustand, bleibt der Golfer stehen. Ein sehr kurzer Tipp auf den Schlag-Button geht nicht verloren,
  auch wenn Drücken und Loslassen zwischen zwei Schritten eintreffen. Alle Werte aus dem Netz werden geprüft
  und begrenzt.
- **Spieler:** kinematischer Körper mit Rapiers Charakter-Controller (Steigungen, Stufen, Bodenhaftung). Laufen,
  Springen und Hechtsprung sind eigener Code mit Werten aus dem Balancing.
- **Ball:** dynamischer Rapier-Körper mit CCD. Kollision, Flug und Abprall an Objekten macht Rapier. Rollwiderstand,
  Aufsetzen je Untergrund, Loch und Gefahrenzonen sind eigene Regeln:
  - Reibung des Balls ist 0. Rollen bremst mit `rollDecel + rollDrag · Tempo` je Untergrund. Ist der Hangabtrieb
    grösser als `rollDecel`, rollt der Ball weiter bergab; sonst bleibt er liegen.
  - Beim Aufsetzen bleibt `impactKeep` der Vorwärtsgeschwindigkeit, `bounce` der Aufprallgeschwindigkeit springt
    zurück. Steile Aufschläge verlieren zusätzlich Tempo (ein Lob bleibt schneller liegen).
  - Wände und Objekte: Restitution 0,5 über Rapier.
  - Loch: Ball über dem Loch und langsamer als `captureSpeed` = eingelocht, sonst Lip-out (Ablenkung, Hüpfer).
- **Spieler schieben keine Bälle.** Die Kollisionsgruppen trennen sie. „Ball trifft Spieler“ wertet später die
  Spiellogik aus (Stun, Knockback), nicht der Physik-Löser – sonst könnte man den Ball zum Loch dribbeln.
- **Terrain:** Aus den Terrain-Operationen der Loch-Datei entsteht ein Höhenraster mit Untergrund pro Dreieck.
  Physik (Trimesh) und Grafik benutzen dieselben Dreiecke.
- **Ereignisse:** Die Simulation meldet `SimEvent`s (Schlag, Aufsetzen, Lip-out, Eingelocht, Gefahr, Respawn,
  Checkpoint, Treffer, Item-Ereignisse wie `mine`, `frost`, `strike`, `bolt`, `flash`, `freeze`, `cart`,
  `shove`, `reveal`, `blastCone`). HUD, Partikel, später Sound und Handy-Feedback hängen sich daran.
- **Items (`ItemSystem`):** ein Handler pro Item. Liegende Dinge (Minen, Frost-Bomben im Flug, angekündigte
  Luftschläge, Gewitterwolken) sind eigene Einträge mit Lebenszeit, die jeder Schritt weiterführt. Items mit
  Kartenziel (`use: "map"`) bekommen den Zielpunkt vom Handy (`item use` mit `target`); ohne Ziel nehmen sie
  den nächsten Gegner. Unsichtbare können nicht anvisiert werden.
- **Golfcart (`CartSystem`):** kinematisch, eigener Code wie beim Spieler: Gas/Bremse/Lenkung aus dem Intent des
  Fahrers, Hindernis-Strahl, Bodenfolge, versinkt im Wasser. Mitfahrer hängen über `player.ride` am Cart.
  `SimWorld.interactKind` entscheidet, was der Kontext-Knopf gerade tut (einsteigen, aussteigen, entschärfen).
- **Wind und Eis:** Wind beschleunigt nur fliegende Bälle (`balancing.wind`). Die Frostbeule legt über Wasser
  eine Eisfläche (eigener Kollider mit Untergrund `ice`), die nach 8 s wieder taut.

## 4. Datenmodelle

Vollständig in [`shared/src/models.ts`](../shared/src/models.ts). Die wichtigsten Felder:

### Player

| Typ | Zweck | Felder (Auswahl) |
|---|---|---|
| `PlayerProfile` | liegt im localStorage des Handys | `name`, `color`, `character`, `cosmetics` |
| `LobbyPlayer` | Spieler in der Lobby | `id`, `profile`, `role`, `ready`, `isVip`, `isBot`, `connected`, `team` |
| `PlayerState` | Golfer in der Simulation | `pos`, `vel`, `yaw`, `aimYaw`, `mode`, `grounded`, `sneaking`, `surface`, `inShotRange`, `charge`, `angleIndex`, `strokes`, `checkpoint`, `stunLeft`, `hitStreak`, `iframesLeft`, `effects`, `items`, `selectedSlot`, `cartId`, `holedAt` |

`PlayerMode`: `normal`, `dive`, `stunned`, `frozen`, `respawning`, `driving`, `passenger`, `finished`.

### Ball

`BallState`: `ownerId`, `pos`, `vel`, `phase` (`resting`, `moving`, `holed`, `respawning`, `frozen`), `grounded`,
`surface`, `sideAccel` (Seitendrall), `lastHitBy`.

### Item

| Typ | Zweck |
|---|---|
| `ItemDef` | Eintrag in `items.json`: `id`, `name`, `icon`, `tier`, `description`, `combat`, `targeted`, `params` |
| `ItemCrateState` | Item-Koffer an einem Spawnpunkt: `spawnIndex`, `respawnLeft` |
| `WorldEntityState` | Aktives Objekt in der Welt (Projektil, Mine, Wolke): `kind`, `ownerId`, `pos`, `vel`, `ttl`, `data` |

### Hole

`HoleDef` (eine JSON-Datei pro Loch): `id`, `name`, `biome`, `par`, `bounds`, `cell`, `waterLevel`, `killY`, `base`,
`border`, `shore`, `terrain` (Operationen), `props` (Objekte mit Kollision), `scatter` (Bäume/Felsen), `tee`,
`hole`, `checkpoints`, `itemSpawns`, `hazards`, `wind`.

Terrain-Operationen werden der Reihe nach gemalt:

| `op` | Wirkung |
|---|---|
| `noise` | sanfte Hügel (Amplitude, Wellenlänge, Seed) |
| `ellipse`, `rect` | Fläche mit Untergrund; `h` setzt die Höhe (läuft über `blend` Meter aus), `dh` hebt oder senkt (Hügel, Bunker), `slope` neigt sie |
| `path` | Weg entlang von Stützpunkten mit Breite; Höhen pro Punkt ergeben Gefälle |

Wasser ist alles unter `waterLevel`. `CourseDef` fasst Löcher zu einem Kurs zusammen.

### MatchState

| Typ | Zweck |
|---|---|
| `MatchSettings` | Lobby-Einstellungen: Modus, Kurs, Lochzahl, Kamera, Wind, Nahkampf, Items an/aus, Teams, Bots, Zeit-Überschreibungen |
| `MatchState` | `phase`, `settings`, `holeIndex`, `holeOrder`, `phaseLeft`, `holeTime`, `wind`, `players`, `finishOrder`, `lastResults` |
| `MatchPlayerState` | Punkte je Spieler: `totalPoints`, `holePoints[]`, `knockouts`, `team` |
| `ScoreLine`, `HoleResultRow` | Punkte-Breakdown: jede Zeile hat `reason`, `points`, `detail` |

`MatchPhase`: `lobby` → `settings` → `holeIntro` → `playing` → `finishCountdown` → (`overtime`) → `holeResult` →
nächstes Loch → `matchResult` → `lobby`.

## 5. Nachrichten

Vollständig typisiert in [`shared/src/protocol.ts`](../shared/src/protocol.ts). Format: JSON-Text pro Frame,
Unterscheidung über das Feld `t`.

Es gibt zwei Ebenen:

1. **Relay-Ebene** (`t` beginnt mit `relay.`): Diese Nachrichten versteht der Server.
2. **Spiel-Ebene** (alles andere): Der Server leitet sie nur weiter.

Ein Handy schickt Spiel-Nachrichten direkt. Der Server verpackt sie für das Display als
`relay.from { from, m }`. Das Display schickt `relay.to { to, m }`, und der Server stellt `m` dem Handy zu.

### 5.1 Relay-Ebene

| Nachricht | Richtung | Inhalt | Zweck |
|---|---|---|---|
| `relay.create` | Display → Server | `v`, `room?`, `hostToken?` | Raum anlegen; mit Token holt sich ein neu geladenes Display seinen Raum zurück |
| `relay.created` | Server → Display | `room`, `hostToken`, `lanAddresses` | Raum-Code (4 Buchstaben); Adressen des Servers im lokalen Netz für den QR-Link |
| `relay.join` | Handy → Server | `v`, `room`, `role`, `token?` | Beitreten als Spieler oder Zuschauer; Token = Reconnect. Läuft ein Match oder sind alle 8 Plätze belegt, wird ein Spieler zum Zuschauer |
| `relay.joined` | Server → Handy | `id`, `token`, `role`, `room` | Token im localStorage ablegen |
| `relay.clientJoined` | Server → Display | `id`, `role`, `reconnected` | neues oder zurückgekehrtes Handy |
| `relay.clientLeft` | Server → Display | `id`, `reason` | `disconnect` (60-s-Fenster läuft), `expired`, `leave`, `kicked` |
| `relay.from` | Server → Display | `from`, `m` | Spiel-Nachricht eines Handys |
| `relay.to` | Display → Server | `to`, `m` | Spiel-Nachricht an ein Handy, `players`, `spectators` oder `*` |
| `relay.kick` | Display → Server | `id`, `reason` | Spieler entfernen |
| `relay.lock` | Display → Server | `locked` | während eines Matches: Neue nur als Zuschauer (sie rücken vor dem nächsten Loch nach) |
| `relay.role` | Display → Server | `id`, `role` | Rolle ändern: Zuschauer rücken in der Lobby auf freie Plätze nach; nie mehr als 8 Spieler |
| `relay.leave` | Handy → Server | – | Platz sofort freigeben |
| `relay.host` | Server → Handy | `connected` | Display getrennt oder wieder da |
| `relay.closed` | Server → Handy | `reason` | Raum geschlossen |
| `relay.error` | Server → beide | `code`, `message` | `ROOM_NOT_FOUND`, `ROOM_FULL`, `SPECTATORS_FULL`, `BAD_VERSION`, `SERVER_BUSY`, `BAD_MESSAGE` |
| `relay.signal` | beide Richtungen | `to?`, `from?`, `data` | WebRTC-Signaling (SDP, ICE) für das DataChannel-Upgrade |

Der Server setzt die Obergrenzen durch (8 Spieler, 16 Zuschauer) und hält den Platz eines getrennten Handys 60 s
frei. Das ist Verbindungsverwaltung, keine Spiellogik. Weitere Regeln des Servers:

- Fehlt das Display, bleibt der Raum 2 Minuten offen. Ein neu geladenes Display holt ihn mit Code und Token
  zurück (beides liegt im `sessionStorage` des Tabs); der Server meldet ihm die verbundenen Handys und sagt
  den Handys Bescheid, die sich daraufhin erneut mit `hello` vorstellen.
- Alle 15 s geht ein WebSocket-Ping an jede Verbindung. Wer bis zum nächsten nicht antwortet, gilt als getrennt
  (Handy im Standby, WLAN weg).
- Handys dürfen nur Spiel-Nachrichten, `relay.leave` und `relay.signal` schicken. Nachrichten über 8 kB und
  mehr als 240 Nachrichten pro Sekunde werden verworfen.
- Läuft das Display unter `localhost`, baut es den Beitritts-Link aus `lanAddresses` – auf dem Handy wäre
  `localhost` das Handy selbst.

### 5.2 Spiel-Ebene: Handy → Display

| `t` | Rate | Inhalt | Zweck |
|---|---|---|---|
| `hello` | einmal nach Beitritt | `profile`, `caps { vibrate, gyro }` | Profil und Fähigkeiten des Geräts |
| `profile` | bei Änderung | `profile` | Name, Farbe, Charakter, Kosmetik |
| `ready` | bei Änderung | `ready` | „Bereit“ in der Lobby |
| `settings` | bei Änderung, nur VIP | `patch` | Lobby-Einstellungen |
| `vip` | Ereignis, nur VIP | `action` | `openSettings`, `start`, `next`, `backToLobby`, `addBot`, `removeBot` |
| `kick` | Ereignis, nur VIP | `id` | Spieler oder Zuschauer aus dem Raum entfernen |
| `in` | 30 Hz | `s`, `mx`, `my`, `ay`, `h` | Joystick, aufsummierte Zieldrehung, Bitmaske gehaltener Buttons |
| `btn` | sofort | `b`, `d` | Button gedrückt/losgelassen: `jump`, `dive`, `club`, `item`, `interact`, `sneak`, `shot`, `gas`, `brake` |
| `angle` | Ereignis | `i` | Winkelstufe 0–4 |
| `item` | Ereignis | `a`, `slot`, `target?` | Item-Karte: `use` (antippen oder loslassen), `aim` (gehalten: Vorschau auf dem Display), `drop` (nach oben gezogen), `cancel` (nach unten gezogen); `select` nur wählen; Zielpunkt von der Minikarte |
| `emote` | Ereignis | `id` | Emote über dem Golfer (auch von Zuschauern; Sperre 1,2 s) |
| `team` | Ereignis | `team?`, `shuffle?` | Team wählen (Modus Teams, Lobby); `shuffle` nur VIP: Teams mischen |
| `pong` | Antwort | `ts` | Latenzmessung |

`ay` ist die aufsummierte Drehung, nicht die Änderung pro Paket. Das Display wertet die Differenz zum letzten
Wert aus. So bleibt die Zielrichtung auch dann korrekt, wenn ein Paket verloren geht (WebRTC, unzuverlässig).
Gehaltene Buttons stehen zusätzlich in `in.h`, falls ein `btn`-Ereignis verloren geht.

Wer führt welchen Zustand: Schleichen (Umschalter) gehört dem Handy und steht in jedem `in.h`. Die Winkelstufe
gehört dem Display; das Handy schickt `angle` und übernimmt `you.angle`, ausser kurz nach eigenem Tippen.

### 5.3 Spiel-Ebene: Display → Handy

| `t` | Rate | Inhalt | Zweck |
|---|---|---|---|
| `welcome` | einmal | `id`, `resumed`, `phase`, `lobby` | Begrüssung, auch nach Reconnect |
| `lobby` | bei Änderung | `players`, `settings`, `vipId`, `canStart` | Lobby-Zustand |
| `phase` | bei Wechsel | `phase`, `left` | passenden Bildschirm zeigen |
| `hole` | je Loch | `index`, `total`, `name`, `par`, `timeLimit`, `bounds`, `minimap`, `hole`, `tee`, `wind` | Loch-Infos, Minikarte als Bild |
| `you` | 10 Hz + bei Moduswechsel | `mode`, `rank`, `score`, `strokes`, `dist`, `stun`, `charge`, `angle`, `items`, `charges`, `slot`, `aimTargets`, `interact`, `sneak`, `x`, `z`, `yaw`, `bx`, `bz`, `lock`, `blind`, `left` | persönlicher Zustand |
| `fx` | Ereignis | `k` | Vibration oder Blinken: `hit`, `stun`, `holeIn`, `lockOn`, `pickup`, ... |
| `ranking` | 2 Hz | `rows` (`id`, `name`, `color`, `score`, `holed`, `strokes`, `dist`, `time`) | Rangliste, auch für Zuschauer; die Reihenfolge der Zeilen ist die Platzierung |
| `holeResult` | je Loch | `rows`, `you?` | Punkte-Breakdown |
| `matchResult` | am Ende | `rows`, `winners` | Endstand |
| `notice` | Ereignis | `kind`, `text` | Hinweis, z. B. „Du spielst ab dem nächsten Loch mit“ |
| `emote` | Ereignis | `from`, `name`, `id` | Emote eines anderen – für die Zuschauer-Ansicht |
| `ping` | 1 Hz | `ts` | Latenzmessung |

`you.mode` bestimmt die Ansicht des Handys: `run`, `shot`, `cartDriver`, `cartPassenger`, `stunned`, `respawn`,
`spectate`. Dazu kommen in `you`: `interact` (was der Kontext-Knopf gerade tut), `blind` (Paparazzo) und
`effects` (laufende Effekte mit Restzeit, auch `frozen`). `btn` kennt zusätzlich `interact`, `gas` und `brake`
(gehaltene Knöpfe stehen als Bits in `in.held`), `item use` darf ein `target` (Weltpunkt) tragen, und `fx`
kennt `warn` (Luftschlag naht) und `boom`.

**Umfang in Meilenstein 5:** Verwendet werden `hello`, `profile`, `ready`, `settings` (`holes`, `shadows`), `vip`
(`start`, `next` = Ergebnis überspringen bzw. nach dem Endstand ein neues Match, `backToLobby`, `addBot`,
`removeBot`), `kick`, `in`, `btn` (`jump`, `dive`, `shot`, `sneak`, `club`, `item`), `angle`, `item` (`use`,
`aim`, `drop`, `cancel` mit `slot`) und `pong` sowie `welcome`, `lobby`, `phase` (alle Phasen ausser `settings`), `hole`,
`you` (mit `score`, `rank`, `left`, `items`, `slot`, `stun`, `lock`), `fx` (`shot`, `lipOut`, `holeIn`,
`respawn`, `checkpoint`, `countdown`, `pickup`, `hit`, `stun`, `lockOn`), `ranking`, `holeResult` (alle Zeilen,
dazu `you` = die eigene Punkte-Erklärung), `matchResult`, `notice` (beim Einsammeln: was das Item tut) und
`ping`. Die Minikarte in `hole.minimap` ist ein PNG als Data-URL mit +Z oben und +X links – so wie der Blick
vom Abschlag.

**Neu in Meilenstein 7:** `settings` kennt `mode` (`ffa`, `teams`, `pure`, `custom`), `teamCount`, `friendlyFire`,
`camera` (`split`, `overview`), `wind`, `melee`, `items` (Id → an/aus), `itemRespawn`, `timeScale`, `music`. Die
Lobby-Spieler tragen `cosmetics` (`hat`, `face`, `outfit`, `clubSkin`, `ballTrail`) und im Modus Teams `team`.
`ranking`, `holeResult` und `matchResult` tragen pro Zeile `team` und dazu `teams` (Team-Summen),
`matchResult` zusätzlich `winnerTeams`. Neu sind `team` (Handy → Display) und `emote` (Display → Zuschauer).
`PROTOCOL_VERSION` ist 3.

Die Regeln eines Matches leitet `rulesFor(settings, balancing)` aus den Einstellungen ab und friert sie beim
Start ein; Simulation (Nahkampf, Items, Respawn, Eigenbeschuss, Wind) und Match (Zeiten, Teamwertung) lesen
nur diese Regeln. Kein Eigenbeschuss heisst: `SimWorld.hitPlayer` meldet für Mitspieler `immune`, Items
wählen sie nicht als Ziel, Minen gehen bei ihnen nicht hoch.

Wer führt den gewählten Item-Slot: das Display. Es schaltet von selbst weiter, wenn ein Slot leer wird; das
Handy schickt pro Karte `item aim`/`use`/`drop`/`cancel` mit dem Slot; einen gewählten Slot gibt es am Handy nicht mehr. Beim Zielen meldet `you.aimTargets`, wen das Item treffen würde.

### 5.4 Abläufe

```mermaid
sequenceDiagram
  participant H as Handy
  participant S as Server
  participant D as Display
  D->>S: relay.create
  S->>D: relay.created (Raum ABCD)
  Note over D: zeigt Code + QR /play?room=ABCD
  H->>S: relay.join (room, token?)
  S->>H: relay.joined (id, token)
  S->>D: relay.clientJoined (id, reconnected)
  H->>S: hello (profile)
  S->>D: relay.from (hello)
  D->>S: relay.to (welcome, lobby)
  S->>H: welcome, lobby
  loop 30 Hz
    H->>S: in
    S->>D: relay.from (in)
  end
  H->>S: btn (shot, 1)
  S->>D: relay.from (btn)
  D->>S: relay.to (you)
  S->>H: you
```

**Reconnect:** Verliert ein Handy die Verbindung, meldet der Server `relay.clientLeft (disconnect)`. Der Golfer
bleibt stehen, seine Kachel zeigt den Hinweis und die Restzeit. Kommt das Handy innerhalb von 60 s mit seinem
Token zurück, bekommt es dieselbe `id` (`relay.clientJoined` mit `reconnected: true`) und vom Display `welcome`
mit `resumed: true`, danach `lobby`, `hole`, `phase` und `ranking` – also alles, was es für die aktuelle Phase
braucht. Nach 60 s folgt `relay.clientLeft (expired)`: Der Platz wird frei, in einem laufenden Loch
verschwinden Golfer und Kachel. Lädt jemand die Controller-Seite neu, tritt sie mit dem gespeicherten Token von
selbst wieder bei.

### 5.5 Lobby und Match

Das Display kennt die Lobby und das Match; im Match führt [`Match.ts`](../display/src/game/Match.ts) die Phasen.
Die Handys bekommen sie als `phase` (mit Restsekunden) und zeigen den passenden Bildschirm.

```mermaid
stateDiagram-v2
  [*] --> lobby
  lobby --> holeIntro: VIP "start" (alle verbundenen Spieler bereit)
  holeIntro --> playing: Countdown 3 s
  playing --> finishCountdown: der Erste locht ein (30 s für alle anderen)
  playing --> overtime: Zeitlimit abgelaufen, niemand im Loch (20 s)
  finishCountdown --> holeResult: Zeit um oder alle eingelocht
  overtime --> holeResult: Zeit um oder alle eingelocht
  playing --> holeResult: alle eingelocht
  holeResult --> holeIntro: nach 8 s oder VIP "next" (nächstes Loch)
  holeResult --> matchResult: nach dem letzten Loch
  matchResult --> holeIntro: VIP "next" (neues Match)
  matchResult --> lobby: VIP "backToLobby"
```

Der VIP kann ausserdem jederzeit mit `backToLobby` abbrechen; verlässt der letzte Spieler den Raum, geht es
ebenfalls zurück in die Lobby.

| `phase` | Spieler sieht | Zuschauer sieht |
|---|---|---|
| `lobby` | Lobby: Farbe, Golfer, Bereit; VIP zusätzlich Start, Lochzahl, Bots, Entfernen, Schatten | Lobby mit Hinweis, dass alle Plätze belegt sind |
| `holeIntro` | Controller mit Countdown; umsehen und Winkel wählen geht schon | Rangliste |
| `playing` | Controller mit Uhr; nach dem Einlochen Punkte, Platz und Rangliste | Rangliste |
| `finishCountdown`, `overtime` | wie `playing`, die Uhr ist rot, die letzten 10 s stehen gross auf dem Controller | Rangliste |
| `holeResult` | eigene Punkte mit Erklärung, Stand, „Nächstes Loch in … s“; VIP: „Weiter“ | Rangliste |
| `matchResult` | Sieger, eigener Platz, Endstand; VIP: „Nochmal spielen“, „Zur Lobby“ | Rangliste |

**Zeit.** Die Uhr des Matches läuft in Simulationsschritten (60 pro Sekunde), nicht in Bildern: Zeitlimit und
Spielgeschehen bleiben beisammen, auch wenn das Bild einmal stockt. Die Zeitwerte stehen im Balancing
(`match.introCountdown`, `timeLimitByPar`, `finishCountdown`, `overtime`, `resultDuration`).

**Punkte.** [`scoring.ts`](../shared/src/scoring.ts) liefert für jeden Spieler Zeilen aus Grund, Punkten und
Erklärung (`ScoreLine`): Platz beim Einlochen, Schläge unter Par, Par, „Nicht eingelocht“ (0) oder „Verlängerung
abgelaufen“ (−20). Dieselben Zeilen stehen in der Kachel (sofort beim Einlochen), auf der Ergebnistafel und auf
dem Handy – so ist jeder Punkt erklärt. Der Punktestand eines Spielers ist die Summe der abgeschlossenen Löcher
plus das, was er im laufenden Loch schon sicher hat. Wer den Raum verlässt, fällt aus der Wertung.

**Bots.** Ein Bot ist ein Platz der Art `bot` mit einem `BotBrain`, das pro Simulationsschritt einen
`PlayerIntent` liefert – die Simulation behandelt ihn wie jeden Spieler.

- *Laufen:* [`NavGrid.ts`](../display/src/sim/NavGrid.ts) legt ein Raster von 1 m über das Loch. Begehbar ist
  eine Zelle, wenn fester Boden über dem Wasser liegt (auch Stege), der Höhenunterschied zu den Nachbarn klein
  ist und kein Baum oder Fels darauf steht. A* sucht den Weg; Zellen nah an Kanten kosten mehr, damit Bots
  mittig über Stege laufen. Kommt ein Bot nicht voran, springt er, sucht neu und lässt sich zuletzt zum
  Checkpoint zurücksetzen.
- *Schlagen:* Für jede Kombination aus Richtung, Winkelstufe und Kraft sagt der Bot vorher, wo der Ball liegen
  bleibt (Flug, Aufsetzen und Weiterspringen wie in `BallSim`, Ausrollen mit Rollwiderstand und Hangabtrieb).
  Jeden Kandidaten würfelt er zehnmal mit seiner eigenen Streuung durch und nimmt den mit dem besten
  Durchschnitt; ein Ball im Wasser zählt dabei als verlorener Fortschritt. Ein genauer Bot wagt so den Schlag
  über den See, ein ungenauer spielt aussen herum. Danach kommt die tatsächliche Streuung dazu
  (`balancing.bots`).
- *Bild:* Bots haben keine Kachel, solange mindestens ein Mensch mitspielt.

Regeln der Lobby (alle in [`Roster.ts`](../display/src/game/Roster.ts), ohne Grafik und Netz getestet):

- **Plätze:** höchstens 8 Spieler (Bots eingerechnet), in Beitritts-Reihenfolge. Wer keinen Platz bekommt oder
  mitten in einem Loch beitritt, ist Zuschauer. Zuschauer rücken in der Lobby und vor jedem neuen Loch nach;
  das Display meldet den Wechsel dem Server mit `relay.role`, damit Gruppen-Nachrichten (`players`,
  `spectators`) stimmen.
- **Farben:** unter Spielern eindeutig. Ist die Wunschfarbe vergeben, gibt es die nächste freie. Ein Wechsel
  auf eine vergebene Farbe wird abgelehnt; das Handy bekommt dann den unveränderten Lobby-Zustand zurück.
  Farbe und Golfer lassen sich nur in der Lobby ändern.
- **Bereit:** Der Start ist frei, wenn mindestens ein Spieler verbunden ist und alle verbundenen Spieler bereit
  sind. Bots sind immer bereit. Nach jedem Match melden sich alle neu bereit.
- **Einstellungen:** Der VIP ändert die Zahl der Löcher (3, 6, 9, 18; nur in der Lobby) und Schatten. Gibt es
  weniger Löcher als gewünscht, wird der Kurs mehrmals gespielt.
- **VIP:** der erste Handy-Spieler. Er bleibt es, solange sein Handy verbunden ist. Verlässt er den Raum oder
  ist sein Handy länger als 10 s weg, übernimmt der nächste verbundene Spieler; kommt der alte zurück, behält
  der neue das Amt. Nur der VIP darf `vip`, `kick` und `settings` schicken – das Display prüft das bei jeder
  Nachricht.
- **Display neu geladen:** Die Beitritts-Reihenfolge kommt vom Server (er meldet die Handys in dieser
  Reihenfolge), der bisherige VIP steht im `sessionStorage`. So behalten alle ihren Platz und der VIP sein Amt,
  auch wenn sich die Handys in anderer Reihenfolge neu vorstellen.

Im Loch hat jeder Spieler einen Golfer und einen Ball, jeder Mensch dazu eine Kamera und eine Kachel. Die Simulation kennt nur
`PlayerIntent` pro Spieler; ein getrenntes Handy liefert „nichts tun“. Vor jeder Kachel stellt das Display ein,
was nur dieser Spieler sieht: seinen Wegweiser über dem Ball, seine Flugbahn-Vorschau, seine Checkpoints.

**Schatten:** Die Schattenkarte deckt nur die Umgebung eines Spielers ab und muss deshalb pro Kachel neu
gerechnet werden. Bis zwei Kacheln geschieht das; ab drei Kacheln ersetzen Schatten-Kleckse (eine instanzierte
Scheibe pro Golfer und Ball, per Strahl auf den Boden gelegt) die Schattenkarte.

### 5.6 Kampf und Items

**Treffer.** Alles, was einen Spieler trifft, läuft durch `SimWorld.hitPlayer()` und dort in `PlayerSim.hit()`.
Das Ergebnis (`HitResult`) entscheidet, was gezeigt und gewertet wird:

| Ergebnis | Wann | Folge |
|---|---|---|
| `stunned` | normaler Treffer | Stun, Rückstoss, Aufladen abgebrochen, Espresso vorbei; Knockout für den Verursacher |
| `blocked` | Käseglocke aktiv | nichts – der Treffer prallt ab |
| `protected` | dritter Treffer innerhalb von 6 s | kein Stun, 3 s unverwundbar |
| `dodged` | i-Frames des Hechtsprungs gegen Projektil, Schuss oder Ball | nichts; ein Suchdackel verliert die Spur |
| `immune` | unverwundbar, eingelocht oder im Reset | nichts |

Der Schutz zählt Treffer in Folge (`balancing.protection`): erster voller Stun, zweiter innerhalb des Fensters
halber Stun, dritter `protected`. Nach 6 s ohne Treffer beginnt die Zählung neu.

Trefferquellen: der **Schlägerschwung** (`SimWorld.melee`: alle Gegner in Reichweite vor dem Golfer; ein
Treffer gibt dem Angreifer kurz Tempo), **fremde Bälle** über 15 m/s (`checkBallHits`: Bälle und Spieler
stossen sich in der Physik nicht, deshalb wird die Strecke des Balls pro Schritt gegen jeden Spieler geprüft;
der Ball prallt ab) und **Items**.

**Items.** [`ItemSystem.ts`](../display/src/sim/ItemSystem.ts) hält die Koffer (aus `hole.itemSpawns`), vergibt
Items und führt ihre Wirkung aus. Jede Wirkung ist eine kleine Funktion, die ihre Zahlen aus `params` in
`items.json` liest – Reichweiten, Stun-Dauern und Tempi ändert man in der Datei, nicht im Code.

- *Vergabe:* Seltenheit nach `items.tierWeights`; wer weiter vom Loch entfernt ist als die anderen (gemessen am
  Ball, linear zwischen dem Nächsten und dem Letzten), bekommt bis zu `rubberBand.rareBonus` bzw. `epicBonus`
  mehr Gewicht auf seltene Items. Innerhalb der Seltenheit entscheidet der Zufall. Seltenheiten ohne spielbares
  Item (derzeit Epic) fallen aus der Wahl.
- *Inventar:* drei Slots pro Spieler (`balancing.items.slots`), ein gewählter Slot. Sind alle voll, bleibt der
  Koffer liegen.
- *Suchdackel:* ein eigenes Objekt in der Simulation. Er dreht mit begrenzter Wendegeschwindigkeit zum Ziel,
  bleibt knapp über dem Gelände, verpufft an Bäumen, Felsen und Stegen und kann nach kurzer Zeit auch den
  Schützen treffen. Solange er ein Ziel hat, ist dort `locked` gesetzt (Warnung in Kachel und Handy).
- *Korkenknaller:* Zielhilfe im Kegel um die Zielrichtung, danach ein Strahl gegen feste Hindernisse –
  hinter Deckung ist man sicher.

Die Simulation meldet alles als Ereignis (`hit`, `melee`, `pickup`, `itemUse`, `tracer`, `lockOn`, `rocketEnd`,
`horn`); `Game.ts` macht daraus Effekte, Killfeed, Handy-Feedback und – bei `stunned` durch einen anderen
Spieler – einen Knockout im Match (+5, drei in 5 s zusätzlich +15).

Spielbar sind: Suchdackel, Flummi-Treter, Korkenknaller, Käseglocke, Tröööte, Doppelter Espresso. Die übrigen
elf stehen als Daten bereit; `ItemSystem.implemented(id)` sagt, welche schon eine Wirkung haben.

## 6. Daten-Dateien

- **`shared/data/balancing.json`** – alle Spielwerte: Spieler, Schlag, Ball, Loch, Untergründe, Respawn,
  Nahkampf, Trefferschutz, Items, Cart, Wind, Match, Scoring. Der Typ `Balancing` stellt beim Kompilieren sicher,
  dass kein Feld fehlt.
- **`shared/data/items.json`** – die 17 Items. Jede Wirkung liest ihre Zahlen aus `params`.
- **`shared/data/courses/<kurs>/`** – `kurs.json` und eine Datei pro Loch. Ein neues Loch wird in
  `shared/src/courses.ts` eingetragen; die Tests prüfen es dann automatisch (Daten, Wegenetz, vier Bots müssen
  einlochen). Schluchten sind Gelände unter `killY` (`rect` mit `h: -22`), Brücken sind `box`-Objekte aus Holz.
  Messen: `npx tsx display/test/botprobe.ts 4 1 <Loch-Präfix>`.
- **Biom-Look** (`display/src/render/biome.ts`) – pro Landschaft Bodenfarben, Himmel/Nebel/Licht, Wasserfarbe,
  Baumarten (Tanne/Laubbaum, Kaktus/Palme, verschneite Tanne), Felsen, Landschaft (Hügel, Wald, Berge oder
  Tafelberge) und Kleinzeug (Gras, Blumen, Büsche). Unbekannte Biome sehen aus wie der Wald.

### Items (eigene Namen)

| Name | Funktion | Tier | Spielbar |
|---|---|---|---|
| Suchdackel | Zielsuchrakete | Rare | ja |
| Flummi-Treter | Sprungstiefel | Common | ja |
| Korkenknaller | Pistole, 1 Schuss | Common | ja |
| Käseglocke | Schild, blockt alles | Rare | ja |
| Tröööte | Lufthorn, stört das Aufladen | Common | ja |
| Caddy-Karre | Golfcart | Rare | ja |
| Doppelter Espresso | Tempo-Boost | Common | ja |
| Maulwurfshügel | 3 Landminen | Common | ja |
| Himmelspost | Orbitalschlag mit Zielpunkt | Epic | ja |
| Omas Donnerbüchse | Flinte mit Rückstoss | Rare | ja |
| Düsen-Driver | nächster Schlag 180 % | Rare | ja |
| Frostbeule | Frostbombe | Rare | ja |
| XXL-Brezel | Riesenwuchs | Epic | ja |
| Paparazzo | Blitzkamera | Common | ja |
| Nebelkerze | Unsichtbarkeit | Rare | ja |
| Adlerauge | Fernrohr-Schuss (ersetzt die Railgun) | Epic | ja |
| Miesepeter-Wolke | Gewitter mit Zielpunkt | Epic | ja |

## 7. Gewählte Standards

Wo die Vorgabe offen war, gilt Folgendes. Alles davon ist leicht zu ändern.

| Thema | Entscheidung | Grund |
|---|---|---|
| Name | **Krawall Open** (`GAME_TITLE`) | eigener Name; „Open“ wie ein Golfturnier, „Krawall“ sagt, worum es geht |
| Ort im Repo | Unterordner `krawall-open/` | Im Repo liegt bereits ein anderes Spiel (Turbo Kart) samt Deploy-Konfiguration; beides bleibt lauffähig |
| Zuschauer | 16 (`MAX_SPECTATORS`) | kosten nur eine Verbindung |
| Ballgrösse, Lochgrösse | Radius 0,18 m und 0,55 m | im Splitscreen noch erkennbar |
| Schwerkraft | Ball 14 m/s², Spieler 28 m/s² | kürzere Flugzeiten, knackigere Sprünge |
| Kraft → Tempo | `power^0.6` | halbe Ladung ergibt etwa halbe Weite; kurze Putts bleiben dosierbar |
| Schlaghaltung | Steht der Golfer ohne Eingabe am ruhenden Ball, tritt er seitlich daneben; die Kamera schaut über den Ball | sonst verdeckt der Golfer Ball und Flugbahn |
| Sprung/Hechtsprung beim Aufladen | bricht den Schlag ab, ohne Schlag zu zählen | einziger Weg, einem Angriff noch auszuweichen |
| Hechtsprung ohne Stick | nach vorn aus Sicht der Kamera | vorhersehbar am Handy |
| Reset | Fällt der Spieler ins Wasser, kommt auch sein Ball an den Checkpoint (`respawn.ballResetsWithPlayer`) | wörtlich nach Vorgabe; als Schalter im Balancing |
| Strafschlag bei Wasser | keiner (`respawn.penaltyStrokes: 0`) | der Zeitverlust ist die Strafe |
| Rapier-Paket | `@dimforge/rapier3d-compat` | WASM eingebettet, kein Bundler-Plugin, läuft auch in Node-Tests |
| Handy im Schlag-Modus | Joystick bleibt links; Sprung und Hecht bleiben als kleine Knöpfe | man muss vom Ball weglaufen und ausweichen können |
| Minikarte am Handy | immer sichtbar, der Zielpfeil nur im Schlag-Modus | hilft unterwegs, den Ball zu finden |
| Zielen am Handy | Wischen in der Mitte, beim Laufen auch auf freier Fläche rechts; im Schlag-Modus gut dreimal feiner | grob umsehen beim Laufen, genau zielen am Ball |
| Farbe, Charakter | Wunschfarbe beim Beitreten, endgültige Wahl von Farbe und Golfer in der Lobby | die Lobby weiss, welche Farben frei sind |
| Voller Raum | Der neunte Spieler wird Zuschauer statt abgewiesen und rückt in der Lobby nach | niemand steht vor einer Fehlermeldung |
| Beitritt mitten im Loch | zuschauen, ab dem nächsten Loch mitspielen (mit 0 Punkten) | kein Golfer taucht plötzlich auf dem Platz auf, und niemand wartet ein ganzes Match |
| VIP-Wechsel | sofort beim Verlassen, nach 10 s bei getrenntem Handy; kein Zurückwechseln | die Lobby darf nicht an einem gesperrten Handy hängen bleiben |
| Start mit getrenntem Handy | erlaubt; der Golfer steht am Abschlag und wartet auf die Rückkehr | ein einzelnes Handy blockiert nicht den ganzen Raum |
| Länge des Matches | Standard 3 Löcher statt 9 | es gibt erst drei Löcher; 9 hiesse dreimal derselbe Kurs. 6, 9 und 18 sind wählbar |
| Einstellungen | stehen in der Lobby des VIP, keine eigene Phase | ein Bildschirm weniger; alle sehen sofort, was gilt |
| Schlussphase | immer volle 30 s ab dem ersten Einlochen, auch wenn vom Zeitlimit weniger übrig ist | „alle anderen haben noch 30 s“ ist leicht zu merken |
| Verlängerung | genau 20 s; locht darin jemand ein, verlängert sich nichts mehr | danach gibt es Strafpunkte – die Frist soll hart sein |
| „Nicht eingelocht“ gegen „Strafpunkte“ | 0 Punkte, wenn die Schlussphase abläuft; −20, wenn die Verlängerung abläuft | wörtlich nach Vorgabe: Strafpunkte nur beim Timeout in der Verlängerung |
| Punkte fürs Einlochen | zählen sofort und stehen in Kachel, Handy und Rangliste | man sieht, was auf dem Spiel steht, solange noch gespielt wird |
| Rangfolge | nach Punkten; bei Gleichstand, wer im laufenden Loch weiter ist | im ersten Loch ordnet das nach Fortschritt, später nach Stand |
| Ergebnis-Dauer | 8 s, der VIP kann überspringen | nach Vorgabe; mit acht Spielern ist das knapp – `match.resultDuration` |
| Ende des Matches | Endstand bleibt stehen, bis der VIP „Nochmal“ oder „Zur Lobby“ wählt | Zeit zum Feiern und Fotografieren |
| Uhr des Matches | läuft in Simulationsschritten | Zeit und Spiel bleiben auch bei stockendem Bild beisammen |
| Bots | zählen als Spieler (höchstens 8 insgesamt), haben eigene Namen, punkten mit, ohne Kachel | sie füllen den Platz, nicht den Bildschirm |
| Stärke der Bots | rund 9° Streuung, 16 % Kraftfehler, 2–4 s Bedenkzeit: im Schnitt etwa eine Minute und fünf Schläge pro Loch | schlagbar für Einsteiger am Handy; alles in `balancing.bots` |
| Eingelochte Spieler | Kachel zeigt Platz und Ergebnis, die Kamera kreist nach 2,5 s ums Loch | man sieht die anderen ankommen |
| Freie Kachel (3, 5, 7 Spieler) | zeigt die Rangliste | der Platz wäre sonst leer |
| Schatten im Splitscreen | echte Schatten bis 2 Kacheln, darüber Schatten-Kleckse | pro Kachel wäre ein zusätzlicher Durchgang über die Szene nötig |
| Spieler untereinander | laufen durcheinander hindurch; Bälle stossen einander an | Rempeln und Treffer kommen mit dem Nahkampf (M5) |
| Platz freigeben | Lobby: „✕“ zweimal tippen; im Match: Menü ☰ → „Raum verlassen“ | sonst bliebe der Platz 60 s reserviert |
| Tastatur-Spieler | Dev-Hilfe in der Lobby (Taste T); `?solo` startet sofort | testen ohne Handy |
| Zielwahl für Himmelspost und Wolke | Karte antippen schaltet die Minikarte in den Zielmodus, Tippen auf die Karte setzt das Ziel | ein Zielpunkt auf 100 m ist mit Blickrichtung nicht zu treffen |
| Kontext-Knopf am Handy | ein einziger Knopf, der nur erscheint, wenn etwas geht (Einsteigen, Aussteigen, Entschärfen) | weniger Knöpfe, die man suchen muss |
| Eigene Minen | lösen beim Besitzer nicht aus | sonst legt man sich beim Weiterlaufen selbst herein |
| Strahlemann | ersetzt durch das Adlerauge (Fernrohr-Schuss) | ein Laser über die ganze Bahn wäre mit dem Daumen kaum zu kontern |
| Dritter Treffer | löst die Unverwundbarkeit aus und stunnt selbst nicht | sonst wären es drei Stuns am Stück – der Schutz soll Stunlocks verhindern |
| Schlägerschwung | trifft alle Gegner in 1,8 m in einem weiten Bogen (240°) vor dem Golfer | am Handy zielt man grob; wer hinter einem steht, bleibt verschont |
| Hechtsprung | weicht Projektilen, Schüssen und fliegenden Bällen aus, nicht dem Schläger | nach Vorgabe: i-Frames gegen Projektile und Laser |
| Eigener Ball | stunnt seinen Besitzer nie | sonst träfe man sich beim Abschlag gegen einen Baum selbst |
| Knockout | zählt jeder Stun, den ein anderer Spieler auslöst – auch durch seinen Ball; abgewehrte Treffer zählen nicht | „Stun durch dich“ |
| Abstand am Abschlag | 2,1 m | Nachbarn stehen gerade ausser Reichweite des Schlägers; sonst begänne jedes Loch mit einer Keilerei |
| Suchdackel und Deckung | verpufft an Bäumen, Felsen und Stegen | man kann sich retten, ohne dass es ein Hechtsprung sein muss |
| Zielhilfe des Korkenknallers | 8° um die Zielrichtung | mit dem Daumen am Handy zielt niemand auf den Punkt |
| Tröööte | wirkt nur auf Spieler, die gerade aufladen; unter der Käseglocke hört man nichts | nach Vorgabe; der Schlag zählt, fliegt aber falsch |
| Item wegwerfen | der Slot wird frei, das Item verschwindet | einfach und eindeutig |
| Lobby-Optionen für Items | jedes Item einzeln im Modus „Eigene Regeln“; „Pure Golf“ lässt nur Items ohne `combat` zu | ein Schalter pro Item ist eindeutig; Pure Golf braucht keine Liste |
| Teams | Neue ins kleinste Team, freie Wahl in der Lobby, VIP kann mischen; Team-Summe aller Punkte; Eigenbeschuss standardmässig aus | jeder Einlocher punktet fürs Team (Vorgabe); Mitspieler abschiessen soll nicht nebenbei passieren |
| Kosmetik | alles im Browser gezeichnet; Freischalten über eine Bilanz im `localStorage` des Handys, kein Konto | kein Server-Speicher nötig; das Display prüft nur, ob die Ids gültig sind |
| Grafik-Stil | Low-Poly-Cartoon: weiche Übergänge im Gelände, Cel-Shading und Umriss nur bei Golfern und Ball, Neutral Tone Mapping | Figuren heben sich vom Platz ab; Umriss per umgedrehter Hülle kostet keinen Nachbearbeitungs-Durchgang pro Kachel |
| Detailstufe | ab 5 Kacheln ohne Gras und Blumen, halber Wald | hält 8 Kacheln bei rund 1 Mio. Dreiecken pro Bild |
| Musik | prozedural mit WebAudio, eigene Stimmung je Phase | keine fremden Dateien, kein Download, keine Lizenzfragen |
| Übersichtskamera | rahmt alle aktiven Spieler, Bälle und das Loch; Blick vom Abschlag zum Loch | ein Bild ohne Splitscreen für viele Spieler auf kleinen Bildschirmen |
| Bots im Kampf | setzen Items ein, wenn es passt, und schlagen bei jeder Begegnung mit 35 % Wahrscheinlichkeit zu | sie sollen mitmischen, aber das Golfspielen nicht vergessen |
| Deployment | ein Port für alles; Dockerfile liegt bei, getestet | günstige Hoster bieten meist genau einen Port |

## 8. Stand der Meilensteine

| # | Inhalt | Stand |
|---|---|---|
| 1 | Display-Prototyp: Charakter, Kamera, Schlagmechanik, Ballphysik, 1 Loch, Tastatur | **fertig** |
| 2 | Handy-Controller: Relay-Server, Raum-Code/QR, 1 Spieler per Handy, Joystick + Schlag-Modus | **fertig** |
| 3 | 8 Handys, adaptiver Splitscreen, Lobby, Reconnect | **fertig** |
| 4 | Match-Flow: Timer, Countdown, Scoring, 3 Löcher, Bots | **fertig** |
| 5 | Item-System, erste 6 Items, Nahkampf, Stun/Schutz | **fertig** |
| 6 | Golfcart, restliche Items, Wind, Hazards | **fertig** |
| 7 | Modi, Übersichtskamera, Kosmetik, Emotes, UI-Polish, Sound | **fertig** |
| 8 | Grafik: Licht, Himmel, Gelände, Wasser, Vegetation, Golfer | **fertig** |
| 9 | Neue Kurse (Wüste, Schnee), Biom-Look und Kurswahl in der Lobby | **fertig** |
| 10 | Steuerung erweitern: Gyro-Zielen, Gamepad am Display, WebRTC | **fertig** |

Bereits enthalten, obwohl erst später gefordert: Checkpoints, Reset bei Wasser/Abgrund/Aus, Hechtsprung,
Schleichen, Debug-Overlay mit Physik-Linien und Latenz pro Handy, Zuschauer-Kamera für Eingelochte, Dockerfile.
Alle geplanten Meilensteine sind umgesetzt.

Noch nicht geprüft, weil es hier nur einen Headless-Browser mit Software-Grafik und Touch-Simulation gibt:
Bedienung unter iOS Safari und Android Chrome, Latenz im WLAN mit acht Geräten, Vollbild und
Querformat-Sperre, ob acht Kacheln auf einem Mittelklasse-Laptop 60 Bilder pro Sekunde halten, ob die
Stärke der Bots zu echten Spielern am Handy passt, ob Item- und Schläger-Knöpfe am Handy gut zu treffen sind, und
wie Musik und Geräusche über echte Lautsprecher klingen (im Test läuft der Ton nur stumm mit).
