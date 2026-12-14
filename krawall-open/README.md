# ⛳ Krawall Open

Couch-Multiplayer-Party-Golf für den Browser: Das Spiel läuft auf einem grossen Bildschirm (PC/TV), bis zu
8 Spieler steuern ihren Golfer mit dem Handy. Alle schlagen gleichzeitig ab, rennen zum eigenen Ball und
versuchen, als Erste einzulochen.

**Stand: Meilenstein 5 – Items, Nahkampf, Stun und Trefferschutz.** Bis zu 8 Spieler treten per QR-Code bei.
Ein Match geht über drei Löcher (einstellbar 3, 6, 9 oder 18). Jedes Loch hat ein Zeitlimit; wer zuerst
einlocht, bekommt die meisten Punkte und setzt alle anderen unter Zeitdruck. Unterwegs liegen Item-Koffer:
Sechs Items sind spielbar, dazu der Schlägerschwung im Nahkampf. Wer getroffen wird, ist kurz gestunnt – ein
dreistufiger Schutz verhindert Dauer-Stuns. Bots füllen freie Plätze. Golfcart, die übrigen elf Items und Wind
folgen in Meilenstein 6.

| Lobby | Im Loch: acht Spieler, acht Kacheln |
|---|---|
| ![Lobby auf dem Display: Golfer in einer Reihe, darunter Namenskarten, oben rechts QR-Code und Raum-Code](docs/bild-lobby.png) | ![Splitscreen mit acht Kacheln im 4x2-Raster, jede mit Name, Punkten, Schlägen und Schlag-Anzeige](docs/bild-splitscreen.png) |

| Schlussphase | Ergebnis nach dem Loch |
|---|---|
| ![Die letzten Sekunden der Schlussphase stehen gross in der Bildmitte, die Uhr oben ist rot](docs/bild-schlussphase.png) | ![Ergebnistafel: Rang, Name, Erklärung der Punkte, Punkte dieses Lochs, Gesamtpunkte](docs/bild-ergebnis.png) |

| Nahkampf | Items am Handy |
|---|---|
| ![Zwei Kacheln: links der Angreifer mit „Knockout! +5“, rechts das Opfer mit Sternen über dem Kopf, oben links der Killfeed](docs/bild-kampf.png) | ![Handy: eine Item-Karte wird gehalten, darüber erklärt ein Panel den Suchdackel und nennt das Ziel Lena; rechts die Knöpfe Schläger, Schleichen, Hecht und Sprung](docs/bild-handy-items.png) |

Architektur, Datenmodelle und alle Nachrichtentypen: [docs/ARCHITEKTUR.md](docs/ARCHITEKTUR.md).

## Starten

Voraussetzung: [Node.js](https://nodejs.org) 20 oder neuer.

```bash
cd krawall-open
```

```bash
npm install
```

```bash
npm run dev
```

Dann **http://localhost:5173** auf dem PC/TV öffnen. Der eine Befehl startet Display, Controller und
Relay-Server zusammen.

| Adresse | Was |
|---|---|
| `http://localhost:5173/` | Display (Lobby und Spiel) |
| `http://<IP-des-Rechners>:5173/play` | Handy-Controller |
| `http://localhost:5173/health` | Relay-Server (Zahl der Räume und Handys) |

## Mit dem Handy spielen

1. Handy und Rechner ins selbe WLAN.
2. Das Display zeigt die Lobby mit QR-Code, Adresse und Raum-Code (4 Buchstaben). **QR-Code scannen** – oder
   die Adresse im Handy-Browser öffnen und den Code eintippen.
3. Namen eingeben, **Beitreten**. Keine App, kein Login.
4. In der Lobby am Handy **Farbe** und **Golfer** wählen. Der eigene Golfer steht sofort in der Reihe auf dem
   grossen Bildschirm. Farben, die schon jemand hat, sind gesperrt.
5. **Bereit** tippen – der Golfer jubelt.
6. Der erste Spieler ist **VIP** (👑). Er stellt die Länge des Matches ein, holt Bots dazu und tippt auf
   **Match starten**, sobald alle bereit sind.

![Lobby am Handy: links die Spielerliste, in der Mitte Farbe, Golfer und die Match-Einstellungen, rechts „Bereit“ und „Match starten“](docs/bild-handy-lobby.png)

Lädt die Seite auf dem Handy nicht, blockiert meist die Firewall des Rechners den Port 5173 (unter Windows beim
ersten Start „Zugriff zulassen“ wählen).

### Lobby und VIP

- Höchstens **8 Spieler**, Bots eingerechnet. Wer danach beitritt, schaut zu und rückt nach, sobald ein Platz
  frei wird.
- Der **VIP** wählt die Zahl der Löcher (3, 6, 9 oder 18), holt mit **+** Bots dazu, kann Leute und Bots aus dem
  Raum entfernen (✕ neben dem Namen, zweimal tippen) und Schatten ein- oder ausschalten. Verlässt er den Raum
  oder ist sein Handy länger als 10 s weg, wird der nächste Spieler VIP.
- „Match starten“ ist erst frei, wenn alle verbundenen Spieler bereit sind. Ein getrenntes Handy hält die
  anderen nicht auf. Bots sind immer bereit.
- Der Kurs „Moosgrund“ hat drei Löcher. Bei 6, 9 oder 18 Löchern wird er mehrmals hintereinander gespielt.

## Das Match

Jedes Loch läuft so ab:

1. **Countdown** 3–2–1. Umsehen und Winkel wählen geht schon, laufen und schlagen noch nicht.
2. **Spiel.** Alle schlagen gleichzeitig ab. Die Uhr oben zählt das Zeitlimit herunter: 3 Minuten bei Par 3,
   4 bei Par 4, 5 bei Par 5.
3. **Schlussphase.** Sobald der Erste einlocht, haben alle anderen noch **30 Sekunden**. Die Uhr wird rot, die
   letzten 10 Sekunden stehen gross in der Bildmitte und auf dem Handy.
4. **Verlängerung.** Läuft das Zeitlimit ab, ohne dass jemand eingelocht hat, gibt es **20 Sekunden** Verlängerung.
   Wer dann immer noch nicht im Loch ist, verliert Punkte.
5. **Ergebnis.** Haben alle eingelocht oder ist die Zeit um, zeigt die Tafel 8 Sekunden lang die Punkte dieses
   Lochs mit Erklärung und den Gesamtstand. Der VIP kann mit **Weiter** überspringen.

Nach dem letzten Loch steht der **Endstand**. Der VIP wählt am Handy **Nochmal spielen** (neues Match mit
denselben Leuten) oder **Zur Lobby**. Über das Menü ☰ kann er ein Match jederzeit beenden.

### Punkte

| Wofür | Punkte |
|---|---|
| Einlochen als 1. / 2. / 3. / 4. / 5. / 6. / 7. / 8. | 100 / 75 / 60 / 50 / 40 / 30 / 20 / 10 |
| Jeder Schlag unter Par | +10 |
| Par gespielt | +5 |
| Nicht eingelocht (Schlussphase abgelaufen) | 0 |
| Verlängerung abgelaufen, ohne einzulochen | −20 |
| Knockout: ein anderer Spieler ist durch dich gestunnt | +5 |
| Multi-KO: drei Knockouts in fünf Sekunden | +15 zusätzlich |

Alle Punkte zählen sofort: Sie stehen in der Kachel, auf dem Handy und in der Rangliste. Knockout-Punkte
behält man auch, wenn man selbst nicht einlocht. Wer einlocht, nachdem die Zeit abgelaufen ist, bekommt dafür
nichts mehr.

![Endstand nach drei Löchern: Rangliste mit Gesamtpunkten und Siegerin](docs/bild-endstand.png)

### Items

An 6 bis 12 festen Stellen pro Loch liegen gelbe **Item-Koffer**. Wer darüberläuft, bekommt ein zufälliges
Item; der Koffer kommt nach 20 Sekunden wieder. Jeder trägt bis zu **drei Items**. Wer weiter vom Loch
entfernt ist als die anderen, bekommt eher seltene Items.

Jedes Item erscheint als **Karte** – am Handy und in der Kachel auf dem grossen Bildschirm – mit Icon, einer
Kurzbeschreibung („Schuss · 40 m“) und der Farbe seiner Kategorie: **rot = Angriff**, **blau = Schutz**,
**grün = Bewegung**, **gelb = Golf**. Hat ein Item mehrere Ladungen, steht die Zahl in der Ecke (×3).

| Item | Karte | Was es tut | Einsatz | Seltenheit |
|---|---|---|---|---|
| 🐕 Suchdackel | Zielsuch-Rakete | Fliegt zum nächsten Gegner in 60 m, 2,5 s Stun. Das Ziel wird gewarnt und kann mit einem Hechtsprung ausweichen. Bäume und Felsen geben Deckung. | sucht sich das Ziel selbst | selten |
| 🥾 Flummi-Treter | Riesensprung 25 m | Ein Riesensprung in Blickrichtung: rund 25 m weit und 8 m hoch. | in Blickrichtung | häufig |
| 🍾 Korkenknaller | Schuss · 40 m | Ein Schuss, trifft sofort auf bis zu 40 m, 1,5 s Stun. Mit Zielhilfe; hinter Deckung ist man sicher. | in Blickrichtung | häufig |
| 🛡️ Käseglocke | Schild 6 s | 6 Sekunden lang prallt jeder Treffer ab. | wirkt sofort auf dich | selten |
| 📯 Tröööte | Schreck-Hupe | Erschreckt alle im Kegel davor (15 m): Wer gerade auflädt, schlägt sofort – mit verzogener Richtung und Kraft. | in Blickrichtung | häufig |
| ☕ Doppelter Espresso | Tempo +40 % | 10 Sekunden lang 40 % schneller. Ein Treffer beendet den Rausch. | wirkt sofort auf dich | häufig |

**So setzt man Items ein (Handy):**

- **Karte antippen** = Item sofort einsetzen. Es gibt keinen extra Item-Knopf und kein vorheriges Auswählen.
- **Karte halten** = zielen. Auf dem grossen Bildschirm erscheint die Reichweite in der Farbe des Items (Linie
  für Schüsse, Kegel für die Tröööte, Landepunkt für den Riesensprung, Ring für den Suchdackel), und unter jedem,
  den es treffen würde, liegt ein rotes Fadenkreuz. Die Kachel und das Handy nennen das Ziel („🎯 Lena“).
  **Seitlich ziehen** dreht dabei die Zielrichtung, **Loslassen** setzt ein.
- **Nach oben ziehen** und loslassen wirft das Item weg (die Karte wird zum Mülleimer),
  **nach unten ziehen** bricht ab.
- Beim Halten erklärt ein Panel über den Karten, was das Item tut und welche Geste was bewirkt.
- **Beim Einsammeln** erscheint oben eine Erklär-Karte mit Name, Kategorie, Seltenheit, Wirkung und Bedienung.
  Ein Item, das das Handy noch nie gesehen hat, ist mit „Neu!“ markiert und bleibt länger stehen.
- Wer anvisiert wird, sieht das Fadenkreuz auch in der eigenen Kachel – Zeit für einen Hechtsprung.

| Einsammeln: Erklär-Karte am Handy | Zielen: Vorschau auf dem grossen Bildschirm |
|---|---|
| ![Handy nach dem Einsammeln: Karte mit Tröööte, Kategorie Angriff, „Neu!“, Wirkung und „Karte antippen = einsetzen · halten = zielen“; unten die Item-Karte „Schreck-Hupe“](docs/bild-item-einsammeln.png) | ![Zwei Kacheln: Simi hält den Suchdackel – links die Item-Karte leuchtet, unten „🎯 Lena“, eine rote Linie führt zu Lena; rechts sieht Lena den roten Ring um sich selbst](docs/bild-item-zielen.png) |

Die übrigen elf Items (Maulwurfshügel, Himmelspost, Frostbeule und andere) stehen schon als Daten in
[`shared/data/items.json`](shared/data/items.json) und kommen mit Meilenstein 6 ins Spiel.

### Nahkampf, Stun und Schutz

- **Schlägerschwung:** trifft Gegner bis 1,8 m vor dem Golfer, 0,6 s Abklingzeit. Der Getroffene ist 1,5 s
  gestunnt und fliegt ein Stück weg; der Angreifer läuft 2 s lang 30 % schneller.
- **Fremde Bälle:** Ein Ball, der schneller als 15 m/s fliegt, stunnt jeden, den er trifft (ausser seinen
  Besitzer), und prallt ab.
- **Stun:** Der Golfer taumelt und nimmt keine Eingabe an. Wer gerade auflädt, verliert den Schlag, ohne dass er zählt.
- **Trefferschutz in drei Stufen:** erster Treffer voller Stun, zweiter innerhalb von 6 s halber Stun, dritter
  kein Stun – dafür ist man 3 s unverwundbar (der Golfer blinkt). So kann niemand dauerhaft festgehalten werden.
- **Hechtsprung:** Während der ersten 0,3 s weicht er Projektilen, Schüssen und fliegenden Bällen aus – nicht dem Schläger.
- Eingelochte Spieler können nicht mehr getroffen werden.
- Der **Killfeed** oben links auf dem Bildschirm meldet, wer wen womit erwischt hat.

### Im Loch

- Jeder Mensch hat eine eigene Kamera: 1 = Vollbild, 2 = nebeneinander, 3–4 = 2x2, 5–6 = 3x2, 7–8 = 4x2.
  Bei 3, 5 und 7 Kacheln zeigt die freie Kachel die Rangliste. Bots haben keine Kachel, solange mindestens
  ein Mensch mitspielt.
- Die Rangliste ordnet nach Punkten. Bei Gleichstand liegt vorn, wer im laufenden Loch weiter ist.
- Wer eingelocht hat, sieht auf dem Handy seine Punkte und die Rangliste; seine Kamera wechselt zum Zuschauen
  ans Loch.
- **Nachzügler:** Wer mitten in einem Loch beitritt, sieht am Handy die Rangliste und spielt ab dem nächsten
  Loch mit – mit 0 Punkten. Taste **J** am Display blendet dafür den QR-Code ein.
- Verlässt jemand das Match (Menü ☰ → „Raum verlassen“), verschwinden sein Golfer und seine Kachel, und er
  fällt aus der Wertung.

### Bots

Bots laufen auf dem kürzesten trockenen Weg zu ihrem Ball (auch über die Stege) und suchen sich für jeden
Schlag Richtung, Winkelstufe und Kraft selbst aus. Dafür rechnen sie vor, wo der Ball liegen bleibt, und
berücksichtigen ihre eigene Ungenauigkeit: Ein Schlag über den See lohnt sich für sie nur, wenn er
wahrscheinlich ankommt. Im Schnitt brauchen sie gut eine Minute und fünf Schläge pro Loch. Items setzen sie
ein, wenn es passt (Käseglocke gegen den Suchdackel, Espresso auf langen Wegen), und kommt ihnen jemand in
die Quere, schlagen sie manchmal zu. Wie genau sie zielen, wie lange sie überlegen und wie rauflustig sie
sind, steht in `balancing.json` unter `bots`.

### Steuerung am Handy (Querformat)

![Handy im Schlag-Modus: Joystick, Minikarte mit Zielpfeil, Winkelstufen, Power-Leiste, Schlag-Button](docs/bild-handy-controller.png)

| Bereich | Aktion |
|---|---|
| Links: Joystick | laufen, relativ zur Kamera. Der Stick entsteht dort, wo der Daumen aufsetzt. |
| Mitte: Minikarte | zeigt Golfer, Ball und Loch. **Wischen** dreht Kamera und Zielrichtung. |
| Unter der Minikarte: drei Item-Karten | **Tippen** setzt ein, **halten** zielt (Vorschau auf dem Display), **nach oben ziehen** wirft weg, **nach unten ziehen** bricht ab. |
| Rechts: Schläger | Schwung im Nahkampf. |
| Rechts: Sprung, Hecht, Schleichen | Schleichen ist ein Umschalter. |
| Oben | Name, Platz, Punkte, Schläge, Distanz Ball–Loch, Uhr, Loch. **☰** öffnet das Menü. |

Liegt der eigene Ball näher als 2 m, wechselt die rechte Seite von selbst in den **Schlag-Modus**:

- **Winkelstufen** 0° / 15° / 30° / 45° / 60°: antippen oder über die Reihe wischen.
- **SCHLAG** gedrückt halten lädt auf, loslassen schlägt. Die Power-Leiste läuft mit; rechts der Marke beginnt
  die Überladung (bis 110 %, mit zufälligem Seitendrall).
- Der Pfeil auf der Minikarte zeigt Zielrichtung und ungefähre Flugweite bei 100 %. Wischen zielt hier fein.
- Schläger, Sprung und Hecht bleiben als kleine Knöpfe erreichbar; Sprung, Hecht und Schläger brechen das Aufladen ab.
  Die Item-Karten unter der Minikarte funktionieren auch hier.

Beim Einsammeln erklärt das Handy auf einer Karte, was das Item tut. Hat ein Suchdackel einen erfasst, blinkt der Rand
rot und eine Warnung erscheint – jetzt hilft ein Hechtsprung. Wer gestunnt ist, sieht die Restzeit.

Das Handy vibriert beim Countdown, zu Beginn der Schlussphase und in den letzten 5 Sekunden, bei Schlag,
Lip-out, Reset, Checkpoint, beim Einlochen, beim Einsammeln, bei eigenen Treffern, wenn man selbst getroffen
wird und bei der Lock-on-Warnung (iOS Safari kann nicht vibrieren, dort blitzt der Controller kurz auf). Nach
jedem Loch zeigt es die eigenen Punkte mit Erklärung und den Stand.

### Verbindung

- **Handy getrennt** (Standby, WLAN weg): Der Golfer bleibt stehen, seine Kachel zeigt „📵 Handy getrennt“ und
  wie lange der Platz noch frei bleibt (60 s). Das Handy verbindet sich von selbst neu und landet im selben
  Golfer – auch nach dem Neuladen der Seite, ohne erneutes Tippen. Nach 60 s wird der Platz frei.
- **Display neu geladen:** Der Raum-Code bleibt gleich, alle Handys melden sich von selbst wieder an, in
  derselben Reihenfolge und mit demselben VIP. Ein laufendes Match geht dabei verloren; es geht in der Lobby
  weiter.
- **Server neu gestartet:** Der Raum ist weg. Das Display bekommt einen neuen Code, die Handys treten neu bei.
- **Latenz:** Taste **B** am Display zeigt die Umlaufzeit Display → Handy → Display für jedes Handy. Im Test
  auf einem Rechner lag sie bei 15–30 ms; im WLAN bitte selbst nachmessen.

Hinweis zu HTTP im Heimnetz: „Bildschirm wach halten“ und der Gyrosensor gibt der Browser nur über HTTPS
frei. Solange man spielt (den Bildschirm berührt), bleibt das Handy trotzdem wach.

## Tasten am Display

| Wo | Taste | Aktion |
|---|---|---|
| Lobby | G | Bot dazuholen |
| Lobby | Backspace | letzten Bot wegschicken |
| Lobby | T | Tastatur-Spieler hinzufügen oder entfernen (zum Testen ohne Handy) |
| Lobby | Enter | Match starten, wenn alle bereit sind |
| Match | Enter | Ergebnis überspringen; nach dem Endstand: nochmal spielen |
| Match | Esc | Match beenden, zurück zur Lobby |
| Match | Backspace | laufendes Loch neu starten (zum Testen) |
| überall | B | Debug-Overlay (FPS, Simulationszeit, Kacheln, Schatten-Art, Stand des Matches, Latenz pro Handy) |
| überall | N | Physik-Linien (alle Kollider) |
| überall | M | Schatten an/aus |
| Match | J | Beitritts-Karte mit QR-Code ein/aus |
| Match | H | Tastatur-Hilfe ein/aus |

Adress-Zusätze zum Testen: `?solo` überspringt die Lobby und startet sofort mit einem Tastatur-Spieler,
`?hole=wald-03` lässt den Kurs mit diesem Loch beginnen, `?botviews` gibt auch Bots eine Kachel. Ein Match nur
aus Bots (Taste G, dann Enter) läuft von selbst – gut, um die Löcher anzusehen.

Der Tastatur-Spieler steuert so:

| Taste | Aktion |
|---|---|
| W A S D | laufen, relativ zur Kamera |
| ← → oder Q E | Zielrichtung drehen; am Ball feiner |
| Maus | Zielrichtung drehen; der erste Klick fängt die Maus, Esc gibt sie frei |
| Leertaste | springen |
| Shift | Hechtsprung (4 m, 1,5 s Cooldown) |
| C | schleichen an/aus |
| F oder Mausklick | Schlag: halten lädt auf, loslassen schlägt |
| ↑ ↓ oder 1–5 | Schlagwinkel 0° / 15° / 30° / 45° / 60° |
| V | Schlägerschwung (Nahkampf) |
| X | gewähltes Item: halten = zielen (Vorschau), loslassen = einsetzen |
| Tab | zum nächsten Item wechseln |
| Z (auf deutscher Tastatur: Y) | gewähltes Item wegwerfen |
| R | zurück zum letzten Checkpoint |

### So spielt es sich

- Liegt der eigene Ball näher als 2 m, erscheint die Schlag-Anzeige. Ohne Eingabe tritt der Golfer von selbst
  neben den Ball, und die Kamera schaut über den Ball entlang der Ziellinie.
- Die Power-Leiste läuft in 1,2 s auf 100 %. Weiterhalten überlädt bis 110 % – mehr Kraft, aber zufälliger
  Seitendrall. Die gepunktete Linie zeigt die ersten 30 % der Flugbahn; jeder sieht nur seine eigene.
- Fairway rollt normal, das Grün schnell, Rough und Sand bremsen stark. Im Sand läuft man halb so schnell.
- Ball oder Spieler im Wasser: nach 2 s Reset am letzten Checkpoint (grüner Marker), sonst am Abschlag.
- Über dem Loch und langsamer als 4 m/s = eingelocht. Schneller gibt es einen Lip-out.
- Spieler laufen durcheinander hindurch; Bälle stossen einander an.
- Am Abschlag stehen die Golfer 2,1 m auseinander – gerade ausser Reichweite des Schlägers.

### Die drei Löcher

| Loch | Par | Sicherer Weg | Abkürzung |
|---|---|---|---|
| 1 Mooslichtung | 4 | aussen herum über den Damm am Bach | mittendurch über die Insel mit zwei schmalen Stegen |
| 2 Bachsprung | 3 | rechts um den Teich herum | Schlag über den Teich aufs Grün, zu Fuss über den langen Steg |
| 3 Holzweg | 5 | S-Kurve um zwei Seen | geradeaus über beide Seen, verbunden durch zwei Stege |

### Schatten und Leistung

Echte Schatten kosten pro Kachel einen zusätzlichen Durchgang über die ganze Szene. Deshalb gibt es sie nur
bei einer oder zwei Kacheln; ab drei Kacheln liegen stattdessen dunkle Kleckse unter Golfern und Bällen. Der
VIP kann Schatten in der Lobby ganz ausschalten (am Display: Taste M).

## Werte tunen

Alle Spielwerte stehen in [`shared/data/balancing.json`](shared/data/balancing.json). Speichern genügt, das
Display lädt neu. Beispiele:

| Wert | Bedeutung |
|---|---|
| `shot.chargeTime` | Sekunden bis 100 % |
| `shot.maxSpeed`, `shot.angles[].speedMul` | Schlagweite je Winkelstufe |
| `shot.overchargeSideAccel` | Stärke des Seitendralls bei Überladung |
| `surfaces.<untergrund>.rollDecel` | wie schnell der Ball ausrollt |
| `hole.captureSpeed`, `hole.radius` | wie leicht der Ball fällt |
| `player.runSpeed`, `player.dive.*` | Bewegung |
| `respawn.ballResetsWithPlayer` | ob der Ball mit zurückgesetzt wird, wenn nur der Spieler ins Wasser fällt |
| `match.timeLimitByPar`, `match.finishCountdown`, `match.overtime`, `match.resultDuration` | Zeitlimit je Par, Schlussphase, Verlängerung, Dauer der Ergebnistafel |
| `scoring.*` | Punkte je Platz, je Schlag unter Par, für Par, für abgelaufene Verlängerung |
| `bots.aimErrorDeg`, `bots.powerError`, `bots.thinkTime` | wie ungenau Bots zielen und wie lange sie am Ball überlegen |
| `bots.meleeChance`, `bots.itemDelay` | wie oft Bots zuschlagen und wie lange sie mit Items zögern |
| `melee.range`, `melee.cooldown`, `melee.stun`, `melee.knockback`, `melee.speedBoost` | Schlägerschwung |
| `protection.window`, `protection.secondHitStunMul`, `protection.invulnerableDuration` | Trefferschutz in drei Stufen |
| `ball.stunSpeed`, `ball.stunDuration` | ab welchem Tempo ein Ball stunnt und wie lange |
| `items.respawnTime`, `items.tierWeights`, `items.rubberBand` | Koffer und Zufallsvergabe |

Aktuelle Weiten bei 100 % auf ebenem Fairway: Putt ca. 25 m (auf dem Grün ca. 50 m), Flach ca. 120 m,
Drive ca. 110 m, Hoch ca. 100 m, Lob ca. 90 m. `npx tsx display/test/probe.ts` misst sie nach einer Änderung neu.
`npx tsx display/test/botprobe.ts 6 1` lässt sechs Bots alle Löcher spielen und meldet Zeiten, Schläge und
Bälle im Wasser – nützlich nach Änderungen an Löchern oder an den Bot-Werten.

Die Empfindlichkeit des Wischens steht oben in [`controller/src/pad.ts`](controller/src/pad.ts)
(`AIM_SENSITIVITY`, `AIM_SENSITIVITY_SHOT`), Grösse und Totzone des Joysticks in
[`controller/src/joystick.ts`](controller/src/joystick.ts).

Löcher sind Daten-Dateien unter [`shared/data/courses/`](shared/data/courses/). Die Wirkung jedes Items steht
unter `params` in [`shared/data/items.json`](shared/data/items.json): Reichweite, Stun, Dauer, Tempo und so
weiter lassen sich dort ändern, ohne den Code anzufassen. Dort stehen auch Name, Icon, Kurzbeschreibung
(`short`, höchstens 18 Zeichen), Kategorie (`category`: angriff, schutz, bewegung, schlag) und Einsatzart
(`use`: self, aim, auto, map, place). Die Farben der Kategorien stehen in
[`shared/src/items.ts`](shared/src/items.ts).

## Tests und Build

```bash
npm test
```

Läuft ohne Browser und prüft: die Daten (Löcher, Items, Balancing), die Simulation (Schlagweiten, Rollen je
Untergrund, Einlochen und Lip-out, Laufen, Springen, Hechtsprung, Schlaghaltung, Wasser-Reset, Checkpoints,
Brücken, acht Spieler gleichzeitig), die Punktevergabe und den Ablauf eines Matches (Zeitlimit, Schlussphase,
Verlängerung, Ergebnis, Endstand, Knockouts), Stun und Trefferschutz, Nahkampf, Ball-Treffer, Koffer und jedes
der sechs Items, das Wegenetz und die Bots (lochen auf allen Löchern innerhalb des Zeitlimits ein), die
Lobby-Logik, die Splitscreen-Aufteilung, die Eingabe vom Handy und den Relay-Server.

```bash
npm run e2e
```

Vier End-to-End-Tests im Headless-Browser, mit echten Touch-Punkten:

- `npm run e2e:handy` – ein Display und ein Handy: Beitritt per QR-Code, Lobby, Zielen, Schlag, Laufen,
  Einlochen mit Punkten, weiter zum nächsten Loch, Reconnect, Verlassen, Tastatur-Hilfe.
- `npm run e2e:lobby` – ein Display und zehn Handys: Farb- und Golferwahl, VIP, Entfernen und Nachrücken, acht
  Kacheln, gleichzeitiger Abschlag, Reconnect, Zuschauer, Ergebnis, VIP-Wechsel, Neuladen des Displays.
- `npm run e2e:match` – zwei Handys und zwei Bots: Match-Einstellungen, Zeitlimit, Schlussphase,
  Verlängerung, Punkte-Erklärung, Nachzügler ab dem nächsten Loch, Endstand, Nochmal, Match beenden.
- `npm run e2e:kampf` – zwei Handys: Koffer, Erklär-Karte beim Einsammeln, Item-Karten (antippen, halten und
  zielen mit Vorschau, wegwerfen, abbrechen), Käseglocke, Nahkampf mit Stun und Trefferschutz, Suchdackel mit
  Lock-on-Warnung, Korkenknaller, Tröööte, Killfeed, Knockout-Punkte.

Die Server müssen dafür laufen (`npm run dev`), und [Playwright](https://playwright.dev) mit Chromium muss
installiert sein; es gehört bewusst nicht zu den Abhängigkeiten des Projekts. Screenshots landen in `e2e/out/`.

```bash
npm run typecheck
```

## Ausliefern

```bash
npm run build
```

```bash
npm start
```

`npm start` liefert nach dem Build alles auf **einem Port** aus (Standard 8787, einstellbar über `PORT`):
Display unter `/`, Controller unter `/play`, WebSocket unter `/ws`.

- **Am Spielabend lokal:** `npm run build && npm start` auf dem Rechner am TV. Alle Wege bleiben im WLAN –
  das ist die Variante mit der kleinsten Latenz.
- **Docker / Fly.io:** Ein [`Dockerfile`](Dockerfile) liegt bei.

  ```bash
  docker build -t krawall-open .
  ```

  ```bash
  docker run -p 8787:8787 krawall-open
  ```

- **Render und ähnliche Hoster:** als Node-Dienst mit Wurzelverzeichnis `krawall-open`, Build-Befehl
  `npm ci && npm run build`, Start-Befehl `npm start`, Health-Check `/health`. Die `render.yaml` im
  Repo-Wurzelverzeichnis gehört zu Turbo Kart und bleibt unberührt.

Über einen entfernten Server läuft jede Eingabe Handy → Server → Display; die Latenz hängt dann von der
Entfernung zum Server ab.

## Aufbau

```
shared/      Nachrichtentypen, Datenmodelle, Konstanten, Balancing-/Item-/Loch-Daten, Terrain-Generator, Punkte
display/     Simulation (Rapier) und Grafik (Three.js) – host-autoritativ; Lobby, Match-Ablauf, Items, Bots, Splitscreen
controller/  Handy-Controller: Beitreten, Lobby, Joystick, Buttons, Items, Schlag-Modus, Minikarte, Ergebnis (kein 3D)
server/      Relay-Server: Räume, Beitritt, Rollen, Reconnect, Weiterleitung – keine Spiellogik
e2e/         End-to-End-Tests mit Display und Handys
docs/        Architektur
```

Alle Namen, Figuren, Grafiken und Daten sind selbst erstellt; die Grafik besteht aus Primitives und wird zur
Laufzeit erzeugt.
