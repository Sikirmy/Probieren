# Wobble Fair

Das Partyspiel für einen lustigen Abend: Ein Bildschirm, jedes Handy ist ein Controller, und aus vielen kleinen
Spielen wird ein Turnier. Bis zu vier Leute teilen sich einen Bildschirm, bis zu acht spielen zusammen, auch von
verschiedenen Orten aus. Bots füllen auf.

| | |
|---|---|
| ![Lobby: vier Figuren stehen auf einem Rummelplatz vor dem Schild „Wobble Fair“, links der QR-Code, rechts die Spielauswahl](docs/bild-fair-lobby.jpg) | ![Karacho-Karts im Splitscreen mit vier Kacheln, jede hinter einem eigenen Kart](docs/bild-fair-rennen.jpg) |
| ![Tomaten-Kommando in einem Marktviertel, vier Kacheln in Ich-Sicht](docs/bild-fair-tomaten.jpg) | ![Bauch-Sumo: vier Figuren schubsen sich auf einer runden Scheibe über einem Suppentopf](docs/bild-fair-sumo.jpg) |
| ![Tortenschlacht: zwei Teams bewerfen sich über ein langes Kuchenbuffet mit Torten](docs/bild-fair-torten.jpg) | ![Dach-Rennen im Splitscreen: Figuren springen über die Dächer einer Altstadt](docs/bild-fair-dach.jpg) |
| ![Riesenball: vier Figuren und ein riesiger Wasserball in einem kleinen Stadion](docs/bild-fair-ball.jpg) | ![Heisse Kartoffel: vier Figuren in einer riesigen Pfanne mit glühendem Rand](docs/bild-fair-kartoffel.jpg) |

| Spiel | Mit Bewegung | Nur mit Tippen |
|---|---|---|
| **Bauch-Sumo** – die anderen von der Scheibe schubsen | Handy nach vorn stossen | „Bauchstoss“ halten lädt auf, „Stemmen“ im letzten Moment kontert |
| **Pfannen-Tennis** – bis 5 Punkte, zwei Kacheln | Handy schwingen, die Richtung lenkt | Wischen |
| **Tomaten-Kommando** – Taktik-Shooter, 2 gegen 2 in Runden, drei Waffen, vier Fähigkeiten; geschossen wird von selbst, sobald ein Gegner im Fadenkreuz ist | neigen zielt fein, schütteln lädt nach | wischen zielt, „Zoom“ gilt, solange man hält, dazu Sprung, Rutschen, Dash |
| **Karacho-Karts** – drei Runden mit Drifts und Paketen | wie ein Lenkrad drehen | links lenken, „Driften“ halten |
| **Duell um zwölf** – Reaktion | beim Signal hochreissen | grosser Knopf |
| **Kellner-Chaos** – Teller balancieren | Handy ist das Tablett | sachte laufen, „Dash“ drängt andere weg |
| **Tortenschlacht** – zwei Teams am Buffet, drei Treffer und man steckt in der Sahne | schwingen wirft flach | „Werfen“ halten wirft flach, kurz tippen im Bogen, „Fangen“ macht die Torte golden |
| **Dach-Rennen** – zu Fuss über die Dächer, jedes Mal eine neue Strecke | nach vorn stossen schubst | „Sprung“ an der Kante, „Dash“ schubst |
| **Riesenball** – ein Ball, grösser als die Spieler, am Ende sogar zwei | nach vorn stossen haut den Ball weg | „Dash“ haut den Ball weg, „Sprung“ rettet vor dem Plattwalzen |
| **Heisse Kartoffel** – weitergeben, bevor sie platzt; der Pfannenrand wird heiss | nach vorn stossen macht einen Satz | „Dash“; wer geplatzt ist, rollt vom Rand Knödel hinein |
| **Ein Loch Golf** – ein kurzes Loch aus Krawall-Golf | neigen zielt fein | ziehen und loslassen |

**Loslegen:** `npm install`, `npm run dev`, dann **http://localhost:5173** öffnen und mit den Handys den QR-Code
scannen. Bewegungssteuerung gibt der Handy-Browser nur über HTTPS frei, also `npm run dev:https` oder ein
[Online-Server](#online-server-mit-echtem-https). Ohne HTTPS geht alles mit Tippen.

**Ohne Handy ausprobieren:** in der Lobby „Mit Tastatur mitspielen“. WASD läuft, die Pfeile zielen, Leertaste ist
die Aktion, Umschalt die zweite, E benutzt das Paket. Beim Tomaten-Kommando zielt die Maus (ins Bild klicken),
geschossen wird von selbst: Maustaste oder Q halten zoomt, Leertaste springt, Umschalt dasht, C rutscht, E Fähigkeit,
R lädt nach, 1 bis 3 Waffe.

**Freunde zu Hause:** Sie öffnen auf ihrem Computer oder Fernseher `https://<eure-adresse>/?room=ABCD` und scannen
dann den QR-Code auf **ihrem** Bildschirm. Der zeigt dasselbe Turnier mit ihren eigenen Kacheln.

**Turnier:** 3, 5 oder 8 Spiele. Abwechselnd entscheiden Abstimmung, Glücksrad oder wer hinten liegt. Jeder hat
einen Joker, der die Punkte eines Spiels verdoppelt. Das letzte Spiel zählt für alle doppelt.

Plan, Stand und Aufbau: [docs/WOBBLE-FAIR.md](docs/WOBBLE-FAIR.md).

Krawall-Golf, das ursprüngliche Spiel, ist in der Lobby verlinkt und liegt unter `/golf`. Alles ab hier beschreibt
das Golfspiel.

# ⛳ Krawall Open

Couch-Multiplayer-Party-Golf für den Browser: Das Spiel läuft auf einem grossen Bildschirm (PC/TV), bis zu
8 Spieler steuern ihren Golfer mit dem Handy. Alle schlagen gleichzeitig ab, rennen zum eigenen Ball und
versuchen, als Erste einzulochen.

**Stand: Meilenstein 13 – fünf Welten, Trickschuss-Tore, Item-Balance.** Zu Wald, Wüste und Schnee kommen zwei
neue Welten mit je drei langen, schweren Löchern: **Korallenbucht** (Strand mit Meer bis zum Horizont, Stegen,
Flössen und Inseln) und **Feuerschlund** (Vulkan mit fliessender Lava, Basaltplatten und Hängen zum Krater).
Schwebende Inseln und Hindernisse sind jetzt echte Abkürzungen: **Trickschuss-Tore** (schwebende Ringe)
schiessen Ball oder Spieler, die in Pfeilrichtung hindurchfliegen, im hohen Bogen bis kurz vor die Fahne –
manche mit **Propeller**, durch dessen Lücke man genau treffen muss. Wer von einer Insel abschlägt, schlägt
25 % weiter (**Hochabschlag**). **Zufällige Welten** mischt jedes Match neu: aus jeder Welt ein zufälliges Loch.
Die Welten haben mehr Leben (Zuschauer am Grün, Schmetterlinge, Möwen, Schneefall, Glut in der Luft, Deko pro
Welt, Schild und Bank am Abschlag), die Kurs-Vorschau ist ruhiger und länger. Items: Jedes Item hat ein eigenes
Gewicht – Blitzkamera und Espresso kommen seltener, Schuss, Sniper, Raketen und Golfcart öfter. Raketen fliegen
flach übers Gelände und lenken ein, Schuss (60 m) und Schrotflinte (14 m) haben ein **Fadenkreuz**,
die Blitzkamera reicht 25 m, und der **Feuerschläger** ersetzt den Düsen-Driver.

Feinschliff (13b): Wer getroffen wird, ist rund ein Drittel kürzer ausser Gefecht (schnellerer Flug, kürzer
liegen). Pro Loch schweben etwa ein Fünftel weniger Item-Boxen, und sie kommen nach 6 statt 4 s wieder. Die
Gewitterwolke blitzt im Umkreis von 6 m, der Schuss hat nur noch wenig Zielhilfe, die Schrotflinte reicht 14 m,
und wen der XXL-Riese umrennt, fliegt rund 15 m weit. Die Minikarte am Handy sitzt ganz aussen in der Ecke und
klappt beim Antippen nicht mehr auf.

Aus **Meilenstein 12:** schnelleres Laufen, Raketenwerfer, Bauchklatscher, Comic-Effekte, neues Handy-Layout und
Kurs-Vorschau. Die Golfer laufen rund 40 % schneller (8,5 m/s), bremsen und wenden sofort, fallen nach
Sprüngen knackiger und legen sich in die Kurve. Neu ist das **Knallrohr** (Raketenwerfer mit Explosion und
Raketensprung); der Riesensprung-Stiefel wird zum **Bauchklatscher**: flach durch die Luft, und beim Aufprall
fliegt jeder im grossen Umkreis weit weg. Treffer zeigen Comic-Wörter im Zackenstern („KAWUMM!“), Explosionen
Feuerball und Druckring. Am Handy liegt die Minikarte klein in der Ecke, Item-Karten und
Knöpfe sind grösser und farbig. Vor jedem Loch fliegt die Kamera einmal über den Kurs.

Aus **Meilenstein 11:** Überarbeitung von Kursen, Items und Kampf, dazu ein neuer Spielzeug-Look. Alles ist
rund, satt und warm beleuchtet: Golfer mit grossem Kopf, Gesicht, dicken Handschuhen und Schuhen, die beim
Springen, Schlagen und Wegfliegen gestaucht und gestreckt werden; jedes Loch hat eine eigene grosse Landmarke,
schwebende Inseln mit versteckten Sprungpilzen und bewegliche Plattformen. Die Löcher sind rund ein Drittel länger
und voller Box-Reihen, Sprungpilze, Hindernisse und Abzweigungen; alle Items bedient man gleich (antippen =
sofort mit Zielhilfe, halten = zielen); es gibt ein Sniper-Gewehr mit Zielfernrohr und eine Schrotflinte; wer
getroffen wird, fliegt als Ragdoll davon. Dazu aus Meilenstein 10 Gyro-Zielen, Gamepads und WebRTC, aus
Meilenstein 9 drei Kurse mit Kurswahl, aus Meilenstein 8 die überarbeitete Grafik und aus Meilenstein 7 Modi,
Teams, Übersichtskamera, Kosmetik, Emotes, Sound. Bis zu 8 Spieler treten per QR-Code bei. Ein Match geht über
drei Löcher (einstellbar 3, 6, 9 oder 18). Jedes Loch hat ein Zeitlimit; wer zuerst einlocht, bekommt die
meisten Punkte und setzt alle anderen unter Zeitdruck. Unterwegs schweben Item-Boxen, oft in Reihen quer über
den Weg: 14 Items vom Golfcart über Luftschlag und Raketenwerfer bis zum Sniper, dazu der Schlägerschwung im Nahkampf. Wer
getroffen wird, fliegt 5, 15 oder 30 m weit, steht wieder auf und ist danach 1 s geschützt. Wind lenkt Bälle in
der Luft ab. Bots füllen freie Plätze und setzen alle Items ein.
Gespielt wird **Jeder gegen jeden**, in **Teams** (2–4), als **Pure Golf** ohne Kampf oder mit **eigenen Regeln**.
Statt Splitscreen gibt es auf Wunsch eine **Übersichtskamera** für alle. Golfer tragen Hüte, Gesichter, Outfits,
alberne Schläger und Ball-Spuren, die man durch Spielen freischaltet, und schicken **Emotes** vom Handy. Das
Display spielt Musik und Geräusche. Die Welt hat einen Himmel mit Wolken, Hügel und Wald rund um den Platz,
Wasser mit Schaum am Ufer, Gras und Blumen; die Golfer sind kompakte Spielzeugfiguren mit Umriss und Mimik.
Fünf Kurse mit eigener Landschaft stehen zur Wahl – **Moosgrund** (Wald), **Sonnenkessel** (Wüste mit Oase,
Canyon und Dünen), **Frostspitz** (Schnee mit Eissee, Gletscherspalten und Gipfel), **Korallenbucht** (Strand)
und **Feuerschlund** (Vulkan) – oder **Zufällige Welten**: jedes Match ein zufälliges Loch aus jeder Welt.
Gezielt wird auf Wunsch per **Gyro** (Handy drehen), am Bildschirm können **Gamepads** mitspielen, und die
Eingabe läuft, wo das WLAN es zulässt, **direkt per WebRTC** vom Handy zum Display.

| Lobby | Im Loch: acht Spieler, acht Kacheln |
|---|---|
| ![Lobby auf dem Display: Golfer in einer Reihe, darunter Namenskarten, oben rechts QR-Code und Raum-Code](docs/bild-lobby.png) | ![Splitscreen mit acht Kacheln im 4x2-Raster, jede mit Name, Punkten, Schlägen und Schlag-Anzeige](docs/bild-splitscreen.png) |

| Schlussphase | Ergebnis nach dem Loch |
|---|---|
| ![Die letzten Sekunden der Schlussphase stehen gross in der Bildmitte, die Uhr oben ist rot](docs/bild-schlussphase.png) | ![Ergebnistafel: Rang, Name, Erklärung der Punkte, Punkte dieses Lochs, Gesamtpunkte](docs/bild-ergebnis.png) |

| Nahkampf | Items am Handy |
|---|---|
| ![Zwei Kacheln: links der Angreifer mit „Knockout! +5“, rechts das Opfer mit Sternen über dem Kopf, oben links der Killfeed](docs/bild-kampf.png) | ![Handy: Panel oben links erklärt den neu eingesammelten Bauchklatscher, unten die Item-Karten Luftschlag und „Flug + Aufprall“; rechts im Bogen die Knöpfe Schläger, Hecht und Sprung](docs/bild-handy-items.png) |

| Modus Teams in der Lobby | Übersichtskamera |
|---|---|
| ![Lobby: drei Golfer mit Krone, Kochmütze und Partyhut, Teamringe am Boden, Karten mit Team Feuer und Team Wasser, über einem Golfer ein Emote](docs/bild-lobby-teams.png) | ![Eine gemeinsame Kamera zeigt das ganze Loch von schräg oben, Namensschilder über den Golfern, unten eine Leiste mit Punkten pro Spieler](docs/bild-uebersicht.png) |

| Outfit am Handy | Match-Einstellungen am Handy |
|---|---|
| ![Handy, Reiter Outfit: Hut Krone, Gesicht, Outfit, Schläger Baguette, Ball-Spur; darunter die eigene Bilanz](docs/bild-handy-outfit.png) | ![Handy, Reiter Match: Teams 2/3/4, Eigenbeschuss, Kamera Splitscreen oder Übersicht, Wind, Musik, Schatten, Töne am Handy](docs/bild-handy-regeln.png) |

| Golfcart | |
|---|---|
| ![Kachel: Simi sitzt im Golfcart, darunter der Hinweis „Aussteigen“; im Info-Feld der Wind](docs/bild-cart.png) | |

| Sniper: Zielfernrohr und Laser-Warnung | Schrotflinte: Knockout aus der Nähe |
|---|---|
| ![Zwei Kacheln: links Simi blickt durchs Zielfernrohr mit Fadenkreuz auf Lena, unten „Bereit – loslassen = Schuss“; rechts sieht Lena den Laser auf sich und die Warnung „Sniper-Laser auf dir – weg da!“](docs/bild-sniper.png) | ![Zwei Kacheln: links „Knockout! +5“, Lena fliegt im Hintergrund durch die Luft; rechts Lenas Sicht im Flug mit „KAWUMM! Simi hat dich erwischt!“](docs/bild-schrotflinte.png) |

| Bauchklatscher: Flug in Seitenlage | Aufprall: alle im Kreis fliegen weg |
|---|---|
| ![Simi fliegt flach wie ein Brett hoch über das Fairway, am Boden zeigt ein roter Kreis, wo er einschlägt; darin stehen zwei Gegner](docs/bild-bauchklatscher.png) | ![Nach dem Aufprall: Comic-Wörter „KLATSCH!“ und „KAWUMM!“, Druckwellen-Ringe am Boden, die Gegner fliegen weg, oben links der Killfeed](docs/bild-klatsch.png) |

| Knallrohr (Raketenwerfer) | Kurs-Vorschau vor dem Loch |
|---|---|
| ![Eine rote Rakete mit Rauchspur fliegt auf zwei Gegner zu](docs/bild-knallrohr.png) | ![Kamerafahrt über das Wüstenloch Kaktusallee mit schwarzen Kinobalken; unten links die Karte „Sonnenkessel · Loch 1/3 – Kaktusallee – Par 4 · 219 m bis zur Fahne“, unten rechts der Hinweis zum Überspringen](docs/bild-vorschau.png) |

| Sprungpilz und Box-Reihe | Schwebende Insel und Lift |
|---|---|
| ![Links steht Simi auf einem pinken Sprungpilz, rechts schwebt vor Lena eine Reihe aus vier durchsichtigen Item-Würfeln quer über dem Fairway](docs/bild-sprungpilz.png) | ![Über der Oase schwebt eine Insel mit Grasdeckel und orangem Felszapfen, darauf ein Sprungpilz und eine Item-Box; daneben eine Sandsteinplatte, die als Lift auf und ab fährt](docs/bild-insel.png) |

| Moosgrund (Wald) | |
|---|---|
| ![Abschlag von Loch 1 Mooslichtung: runde Laubbäume und Tannen, ein Bach mit Insel und Floss, ein Holzzaun und Item-Boxen, hinten die Windmühle als Landmarke, am Himmel schwebende Inseln](docs/bild-welt.png) | |

| Sonnenkessel (Wüste) | Frostspitz (Schnee) |
|---|---|
| ![Wüstenloch Kaktusallee: grünes Fairway im orangen Sand, Kakteen und Palmen, eine Oase, schwebende Inseln mit Sandsteinzapfen und hinten ein riesiger Kaktus als Landmarke](docs/bild-wueste.png) | ![Schneeloch Gletscherspalte: grünes Fairway im Schnee, verschneite Tannen, eine Reihe Item-Boxen, hinten ein Eisschloss mit blauen Turmdächern als Landmarke](docs/bild-schnee.png) |

| Korallenbucht (Strand) | Feuerschlund (Vulkan) |
|---|---|
| ![Strandloch Lagunenlauf: grünes Fairway zwischen weissen Sandstränden, Palmen und Sonnenschirme, eine türkise Lagune mit Holzsteg, schwebende Inseln über dem Meer und hinten ein rot-weisser Leuchtturm als Landmarke](docs/bild-strand.png) | ![Vulkanloch Kraterrand: grünes Fairway windet sich durch dunkles Aschegelände an zwei Lavaseen vorbei, kahle Bäume und Tannen, glühende Funken in der Luft, hinten der Glutturm als Landmarke vor orangem Himmel](docs/bild-vulkan.png) |

![Handy, Reiter Match: unter den Modi die Kurs-Karten – Moosgrund, Sonnenkessel (gewählt), Frostspitz und die Tour (Bild aus Meilenstein 9; heute fünf Kurse und Zufällige Welten)](docs/bild-handy-kurswahl.png)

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

Dann **http://localhost:5173** (Wobble Fair) oder **http://localhost:5173/golf** auf dem PC/TV öffnen. Der eine Befehl startet Display, Controller und
Relay-Server zusammen.

| Adresse | Was |
|---|---|
| `http://localhost:5173/` | Wobble Fair |
| `http://localhost:5173/golf` | Krawall-Golf |
| `http://<IP-des-Rechners>:5173/play` | Handy-Controller für beide |
| `http://localhost:5173/health` | Relay-Server (Zahl der Räume und Handys) |

### Mit HTTPS starten (für Gyro-Zielen und „Bildschirm wach halten“)

Beides gibt der Handy-Browser nur über HTTPS frei. Statt `npm run dev`:

```bash
npm run dev:https
```

Dann **https://localhost:5173** auf dem PC/TV öffnen. Der QR-Code und der Link führen die Handys dann
automatisch auf `https://<IP-des-Rechners>:5173/play`. Das Zertifikat erzeugt der Rechner selbst, deshalb
warnt jeder Browser beim ersten Öffnen einmal:

- **PC (Chrome/Edge):** „Erweitert“ → „Weiter zu localhost (unsicher)“. Safari: „Details einblenden“ → „diese Website besuchen“.
- **iPhone (Safari):** „Details einblenden“ → „diese Website besuchen“ → nochmals bestätigen.
- **Android (Chrome):** „Erweitert“ → „Weiter zu … (unsicher)“.

Das ist nur im eigenen WLAN unbedenklich. Danach gelten die Seiten als sicher, und Gyro-Zielen und
„Bildschirm wach halten“ funktionieren.

## Mit dem Handy spielen

1. Handy und Rechner ins selbe WLAN.
2. Das Display zeigt die Lobby mit QR-Code, Adresse und Raum-Code (4 Buchstaben). **QR-Code scannen** – oder
   die Adresse im Handy-Browser öffnen und den Code eintippen.
3. Namen eingeben, **Beitreten**. Kein Login, keine App aus dem Store nötig (siehe „Als App auf dem Handy“).
4. In der Lobby am Handy **Farbe** und **Golfer** wählen. Der eigene Golfer steht sofort in der Reihe auf dem
   grossen Bildschirm. Farben, die schon jemand hat, sind gesperrt.
5. **Bereit** tippen – der Golfer jubelt.
6. Der erste Spieler ist **VIP** (👑). Er stellt die Länge des Matches ein, holt Bots dazu und tippt auf
   **Match starten**, sobald alle bereit sind.

![Lobby am Handy: links die Spielerliste, in der Mitte Farbe, Golfer und die Match-Einstellungen, rechts „Bereit“ und „Match starten“](docs/bild-handy-lobby.png)

### Als App auf dem Handy

Der Controller lässt sich als **Web-App** auf den Startbildschirm legen. Von dort startet er ohne Browserleiste im
Vollbild und im Querformat, und versehentliches Zoomen ist abgeschaltet.

- **Android (Chrome):** Auf der Beitritts-Seite erscheint **„📲 Als App installieren“**. Antippen, bestätigen –
  fertig. Alternativ im Menü ⋮ „App installieren“ bzw. „Zum Startbildschirm hinzufügen“.
- **iPhone (Safari):** unten auf **Teilen** ⬆︎ tippen, dann **„Zum Home-Bildschirm“**. Die Beitritts-Seite zeigt
  diesen Hinweis selbst an.
- Danach Krawall über das Symbol starten und den Raum-Code vom grossen Bildschirm eintippen (die App merkt sich
  Name und Farbe).

Android installiert eine echte App nur über **HTTPS** – also über den Online-Server (siehe „Online-Server mit
echtem HTTPS“). Im Heimnetz über `http://` legt Chrome nur eine Verknüpfung an, die im Browser öffnet; das
iPhone legt die Web-App auch über `http://` an. Auch ohne Installation gilt: Kein Zoomen mehr per Doppeltippen
oder Auseinanderziehen, und geht das Vollbild verloren (App gewechselt, Benachrichtigung), holt der nächste
Tipp es auf Android zurück.

Lädt die Seite auf dem Handy nicht, blockiert meist die Firewall des Rechners den Port 5173 (unter Windows beim
ersten Start „Zugriff zulassen“ wählen).

### Lobby und VIP

- Höchstens **8 Spieler**, Bots eingerechnet. Wer danach beitritt, schaut zu und rückt nach, sobald ein Platz
  frei wird.
- Der **VIP** wählt die Zahl der Löcher (3, 6, 9 oder 18), holt mit **+** Bots dazu, kann Leute und Bots aus dem
  Raum entfernen (✕ neben dem Namen, zweimal tippen) und stellt Modus und Regeln ein (siehe unten). Verlässt er den Raum
  oder ist sein Handy länger als 10 s weg, wird der nächste Spieler VIP.
- „Match starten“ ist erst frei, wenn alle verbundenen Spieler bereit sind. Ein getrenntes Handy hält die
  anderen nicht auf. Bots sind immer bereit.
- Der VIP wählt im Reiter **Match** den **Kurs**; die Lobby am Display wechselt sofort in dessen Landschaft.
  Jeder Kurs hat drei Löcher und wird bei 6, 9 oder 18 Löchern mehrmals hintereinander gespielt.
  **Zufällige Welten** wird bei jedem Match neu gemischt: aus jeder der fünf Welten ein zufälliges Loch, die
  Welten in zufälliger Reihenfolge – so kommen nicht immer dieselben Strecken.

  | Kurs | Landschaft | Löcher |
  |---|---|---|
  | Moosgrund | Wald | Mooslichtung (Par 4, Brücken über den See oder aussen herum, Waldpfad als Abkürzung), Bachsprung (Par 3), Holzweg (Par 5, zwei Seen, viele Wege) |
  | Sonnenkessel | Wüste | Kaktusallee (Par 4, Oase, Dünenpfad als zweiter Weg), Canyonsprung (Par 3, Schlucht mit Brücke oder per Sprungpilz drüber), Dünenmeer (Par 5, Pfade über zwei Dünen) |
  | Frostspitz | Schnee | Eisbahn (Par 4, glatter Eissee als Abkürzung), Gletscherspalte (Par 3, zwei Spalten – Brücke oder Sprungpilz), Gipfelsturm (Par 5, bergauf, zwei Seitenpfade) |
  | Korallenbucht | Strand | Lagunenlauf (Par 5, 355 m, aussen um die Lagune oder über den langen Steg), Palmenpfad (Par 4, 270 m, Bach mit Brücke, Bucht mit Floss), Schatzinsel (Par 5, 435 m, zwei Kanäle, das Grün hinter einem Graben) |
  | Feuerschlund | Vulkan | Aschepfad (Par 4, 300 m, zwei Lavaflüsse mit Brücken), Lavafälle (Par 5, 380 m, bergauf zwischen Lavaseen), Kraterrand (Par 5, 450 m, um den Lavasee herum oder über den Steg mit fahrender Basaltplatte) |

  Wer in eine Schlucht oder Spalte fällt, landet wie im Wasser am letzten sicheren Punkt.
- Die Löcher sind lang (Par 3 rund 155 m, Par 4 rund 215 m, Par 5 rund 310 m) und unterwegs voll: Reihen aus
  Item-Boxen quer über den Weg, Felsen und Zäune auf der Bahn, Abzweigungen und **Sprungpilze** – wer darauf
  tritt, fliegt rund 14 m weit in Pfeilrichtung (über Schluchten auch weiter), Bälle hüpfen darauf hoch.
- Die Lobby am Handy hat drei Reiter: **Golfer** (Name, Farbe, Figur), **Outfit** (Kosmetik) und **Match**
  (Einstellungen; ändern darf nur der VIP, alle anderen sehen sie). Rechts steht immer „Bereit“ und eine
  Zusammenfassung der Regeln; die Lobby am Display zeigt dieselbe Zusammenfassung.

### Modi

| Modus | Was gilt |
|---|---|
| ⚔️ Jeder gegen jeden | alle Items, Nahkampf an – wie bisher |
| 🤝 Teams | 2, 3 oder 4 Teams (Feuer, Wasser, Blitz, Wiese). Jeder Einlocher punktet fürs Team; das Team mit der höchsten Summe gewinnt, alle Mitglieder zählen als Sieger. **Eigenbeschuss** aus (Standard): Treffer auf Mitspieler prallen ab, Luftschläge verschonen sie. |
| ⛳ Pure Golf | nur die Items ohne Kampf (Käseglocke, Doppelter Espresso), kein Nahkampf |
| 🛠️ Eigene Regeln | Item-Liste (jedes Item an/aus), Nahkampf an/aus, Box-Respawn 2/4/8/15 s, Zeitfaktor 0,5–2× für Zeitlimit, Schlussphase und Verlängerung |

Für alle Modi wählt der VIP ausserdem Wind, **Kamera** (Splitscreen oder Übersicht), Musik und Schatten. Im
Modus Teams wählt jeder sein Team am Handy; Neue kommen ins kleinste Team, der VIP kann **mischen**. Das Ergebnis
zeigt oben die Team-Summen, darunter die Spieler mit Teamring.

### Übersichtskamera

Statt einer Kachel pro Spieler zeigt eine gemeinsame Kamera alle Golfer, ihre Bälle und das Loch und zoomt weich
mit. Über jedem Golfer steht ein Namensschild (mit Power-Leiste beim Aufladen und Hinweisen wie Knockout oder
Sniper-Laser), unten eine Leiste mit Punkten, Schlägen, Distanz und Items. Taste **O** schaltet auch mitten im Loch um.

### Kosmetik und Emotes

- Fünf Fächer: **Hut**, **Gesicht**, **Outfit** (Muster), **Schläger** (Baguette, Pfanne, Zuckerstange, Fisch,
  Schirm, Flamingo …) und **Ball-Spur** (Funken, Blasen, Herzen, Regenbogen, Feuer, Konfetti).
- Ein Teil ist von Anfang an frei, der Rest wird durch Spielen freigeschaltet (gespielte Matches, Siege,
  eingelochte Bälle, Knockouts). Die Bilanz und die Auswahl speichert das Handy im `localStorage` – es gibt kein
  Konto. Neu Freigeschaltetes meldet das Handy nach dem Match.
- **Emotes:** Der 😀-Knopf öffnet ein Rad mit acht Emotes (Hallo, Haha, Jaaa, Läuft, Grrr, Oh nein, Bravo, Gut
  gespielt). Sie erscheinen als Sprechblase über dem Golfer, in der Lobby und im Match. Auch Zuschauer können
  Emotes schicken; sie laufen dann im Emote-Feed am Rand. Kurze Sperre gegen Dauerfeuer. Bots jubeln mit.

### Sound

Musik und Geräusche kommen nur vom Display: eigene Musik für Lobby, Loch, Schlussphase und Ergebnis, dazu
Geräusche für Schläge, Einlochen, Countdown, Treffer und jedes Item. Alles wird im Browser erzeugt (WebAudio),
es gibt keine Audio-Dateien. Browser spielen Ton erst nach einer Eingabe – ein Klick oder Tastendruck am Display
genügt. Taste **K** schaltet die Musik, **L** alle Töne. Das Handy ist standardmässig stumm; im Menü (☰) bzw.
in den Match-Einstellungen lassen sich leise Klick-Töne einschalten.

## Das Match

Jedes Loch läuft so ab:

1. **Kurs-Vorschau.** Die Kamera zeigt das Loch in rund 15 Sekunden in fünf ruhigen Einstellungen mit
   weichen Überblendungen: Überblick vom Abschlag, Gleitflug über die Bahn, das erste Trickschuss-Tor, ein
   Bogen um die Fahne und zum Schluss die winkenden Golfer. Unten
   steht der Titel des Lochs mit Par und Länge. **Enter**, **Start** am Gamepad oder der VIP am Handy
   (**⏭ Überspringen**) kürzen ab.
2. **Countdown** 3–2–1. Umsehen und Winkel wählen geht schon, laufen und schlagen noch nicht.
3. **Spiel.** Alle schlagen gleichzeitig ab. Die Uhr oben zählt das Zeitlimit herunter: 3:50 bei Par 3,
   5:10 bei Par 4, 6:30 bei Par 5.
4. **Schlussphase.** Sobald der Erste einlocht, haben alle anderen noch **30 Sekunden**. Die Uhr wird rot, die
   letzten 10 Sekunden stehen gross in der Bildmitte und auf dem Handy.
5. **Verlängerung.** Läuft das Zeitlimit ab, ohne dass jemand eingelocht hat, gibt es **20 Sekunden** Verlängerung.
   Wer dann immer noch nicht im Loch ist, verliert Punkte.
6. **Ergebnis.** Haben alle eingelocht oder ist die Zeit um, zeigt die Tafel 8 Sekunden lang die Punkte dieses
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
| Knockout: du hast einen anderen Spieler weggeschleudert | +5 |
| Multi-KO: drei Knockouts in fünf Sekunden | +15 zusätzlich |

Alle Punkte zählen sofort: Sie stehen in der Kachel, auf dem Handy und in der Rangliste. Knockout-Punkte
behält man auch, wenn man selbst nicht einlocht. Wer einlocht, nachdem die Zeit abgelaufen ist, bekommt dafür
nichts mehr.

![Endstand nach drei Löchern: Rangliste mit Gesamtpunkten und Siegerin](docs/bild-endstand.png)

### Items

Über den Bahnen schweben drehende **Item-Boxen**: in **Reihen aus 2–4** quer über den Weg (mehrere pro Loch)
und einzeln an riskanten Stellen und Abkürzungen – am Seeufer, auf Seitenpfaden, hinter Sprungpilzen. Wer
hindurchläuft, lässt die Box platzen; danach rattert ein kurzes **Roulette** über Kachel und Item-Karte, bis
das Item feststeht. Die Box schwebt nach rund **6 Sekunden** wieder da. Jeder trägt bis zu **drei Items**.
Wer hinten liegt, bekommt eher Seltenes und Episches; wer führt, vor allem Gewöhnliches und kaum Episches.

Jedes Item erscheint als **Karte** – am Handy und in der Kachel auf dem grossen Bildschirm – mit Icon, einer
Kurzbeschreibung („Schuss · 40 m“) und der Farbe seiner Kategorie: **rot = Angriff**, **blau = Schutz**,
**grün = Bewegung**, **gelb = Golf**. Hat ein Item mehrere Ladungen, steht die Zahl in der Ecke (×2).

| Item | Karte | Was es tut | Zielen | Seltenheit |
|---|---|---|---|---|
| 🤸 Bauchklatscher | Flug + Aufprall | Du hebst ab und fliegst flach wie ein Brett 8 bis 22 m weit. Beim Aufprall fliegt jeder im Umkreis von 7 m rund 30 m weit weg. Alle sehen vorher den blinkenden Einschlagkreis. | Flugbogen mit Einschlagkreis; ↕ ziehen = Weite | selten |
| 🧨 Knallrohr | Raketen | Raketenwerfer, 2 Schuss: Die Rakete fliegt flach übers Gelände (bis 80 m), lenkt auf den Gegner vor dir ein und explodiert am Ziel oder knapp (2,6 m) an jemandem vorbei. Volltreffer = 30 m, im Umkreis von 4,5 m 15 m. Ganz nach unten gezielt = Raketensprung. | Linie mit Fadenkreuz | selten |
| 🍾 Korkenknaller | Schuss · 60 m | Ein Schuss, trifft sofort bis 60 m weit und schleudert den Gegner rund 15 m weg. Leichte Zielhilfe: Das Fadenkreuz rastet nur ein, wenn du schon fast genau auf einen Gegner zielst. | Linie mit Fadenkreuz | häufig |
| 🛡️ Käseglocke | Schild 6 s | 6 Sekunden lang prallt jeder Treffer an dir ab – sogar die Himmelspost. | wirkt sofort | selten |
| 🛺 Caddy-Karre | Golfcart | Ein Golfcart erscheint vor dir und du sitzt am Steuer. Bis zu 7 fahren mit (E). Rammen schleudert weg, nach 45 s ist Schluss. | Platz vor dir | selten |
| ☕ Doppelter Espresso | Tempo +40 % | 10 Sekunden lang 40 % schneller. Ein Treffer, und der Rausch ist vorbei. | wirkt sofort | häufig |
| 🛰️ Himmelspost | Luftschlag | Luftschlag mit Vorwarnung (2,5 s): Wer im Kreis steht, fliegt rund 30 m weit. | Zielkreis mit Wurfbogen; ↕ ziehen = Entfernung | episch |
| 💥 Omas Donnerbüchse | Schrot · 14 m | Sehr breiter Kegel (80°) bis 14 m, trifft alle darin – je näher, desto weiter fliegen sie (bis 30 m). 2 Schuss, geht im Laufen und Springen; der Rückstoss schiebt dich weg und ist in der Luft ein Sprung-Boost. | Kegel | selten |
| 🔥 Feuerschläger | Feuer + Feuerball | 12 s lang brennt dein Schläger: Jeder Schwung reicht weiter und schleudert Gegner rund 30 m weit. Dein nächster Schlag wird ein Feuerball: 30 % weiter, ohne Wind, lenkt in der Luft aufs Loch zu und explodiert beim ersten Aufprall (wer im Umkreis von 5 m steht, fliegt weg). | wirkt sofort | selten |
| 🥨 XXL-Brezel | Riesenwuchs | 8 s lang 2,5-mal so gross und etwas schneller: Wen du umrennst, der fliegt rund 15 m weit weg – Bälle kickst du auch davon. | wirkt sofort | episch |
| 📸 Paparazzo | Blitz · 25 m | Blitzlicht in Blickrichtung (25 m): Kachel und Handy aller Getroffenen sind 3 s lang weiss. | Kegel | häufig |
| 💨 Nebelkerze | Unsichtbar | Bis zu 10 s unsichtbar in den Kacheln der anderen – und kein Item kann dich anvisieren. Endet, wenn du schlägst, angreifst oder getroffen wirst. | wirkt sofort | selten |
| 🔭 Adlerauge | Sniper · 150 m | Präzisionsgewehr mit Zielfernrohr (2 Schuss), siehe unten. Trifft genau aufs Fadenkreuz und schleudert 30 m weit. | Zielfernrohr | selten |
| ⛈️ Miesepeter-Wolke | Gewitter | Eine Gewitterwolke folgt Gegnern 10 s lang und blitzt alle 1,5 s – wer im Umkreis von 6 m steht, fliegt rund 15 m weit. | Zielkreis; ↕ ziehen = Entfernung | episch |

**So setzt man Items ein – für alle Items gleich:**

- **Karte antippen** = sofort einsetzen, mit **Zielhilfe** auf den nächsten Gegner vor dir (ist keiner da,
  geradeaus). Selbst-Items wirken einfach sofort.
- **Karte halten und ziehen** = zielen. **Seitlich ziehen** dreht die Richtung, **hoch und runter ziehen**
  ändert die Entfernung (Zielkreis, Sprungweite) bzw. beim Sniper die Höhe. Auf dem grossen Bildschirm zeigt
  eine Vorschau in der Farbe des Items, was passiert: **Linie** (Schüsse), **Kegel** (Schrotflinte, Blitz),
  **Wurfbogen** (Bauchklatscher, mit Einschlagkreis), **Zielkreis** (Luftschlag, Wolke). Unter
  jedem, den es treffen würde, liegt ein rotes Fadenkreuz; Kachel und Handy nennen das Ziel („🎯 Lena“).
- **Loslassen** feuert. Auf das Feld **✕** ziehen und loslassen bricht ab – das Item bleibt. Auf **🗑** ziehen
  wirft es weg. Beide Felder erscheinen beim Zielen über der Karte.
- **Beim Zielen läuft man weiter:** Der andere Daumen bleibt auf dem Joystick.
- Beim Zielen nennt ein kleines Panel über den Karten den Namen des Items und wen es trifft – ohne
  Erklärtexte. Was die Items tun, steht in der Tabelle oben.
- Wer anvisiert wird, sieht das Fadenkreuz auch in der eigenen Kachel – Zeit für einen Hechtsprung.

**🔭 Sniper (Adlerauge):** Antippen feuert nicht. **Halten** öffnet das Zielfernrohr: Die Kachel zoomt heran,
Zielen wird feiner, der Golfer läuft langsamer. In der Nähe eines Gegners bremst das Fadenkreuz etwas ab,
rastet aber nicht ein. Nach **0,8 s** ist der Schuss geladen (der Ring im Fadenkreuz schliesst sich), Loslassen
feuert genau auf das Fadenkreuz – Wände, Bäume und Gelände halten den Schuss auf. Wer früher loslässt, bricht
ab und behält die Munition. Das Ziel sieht den roten **Laser** auf sich, Kachel und Handy warnen.

**🤸 Bauchklatscher:** Antippen springt auf den nächsten Gegner zu (innerhalb von 22 m), Halten zeigt Bogen und
Einschlagkreis, **↕ ziehen** ändert die Weite. Der Golfer fliegt in Seitenlage, die Arme nach vorn, und wer im
Kreis steht, sieht ihn rot-weiss blinken, bekommt eine Warnung aufs Handy und kann noch weghechten. Beim
Aufprall: Druckwellen, Staubkuppel, „KLATSCH!“ und Kamerastoss für alle in der Nähe.

**🧨 Raketenwerfer (Knallrohr):** Antippen schiesst mit Zielhilfe auf den nächsten Gegner, Halten zielt. Die
Rakete fliegt flach in Brusthöhe übers Gelände (auch bergauf und bergab), sucht sich im Flug einen Gegner vor
sich und lenkt sanft auf ihn ein. Ganz nach unten gezogen und losgelassen: Die Rakete schlägt vor den eigenen
Füssen ein und schleudert einen hoch (Raketensprung, ohne Knockout). Die Rakete ist rot-weiss, zieht
Rauch hinter sich her und explodiert mit Feuerball und Druckring.

**💥 Schrotflinte (Donnerbüchse):** für die Nähe, feuert praktisch sofort – auch im Laufen und Springen. Der
sehr breite Kegel reicht 14 m und trifft alle darin, auf jedem liegt ein Fadenkreuz; wer ganz nah steht, fliegt am weitesten. Jeder Schuss knallt mit
kurzem Standbild, Kamerastoss, Rauch, Ton und Vibration und schiebt den Schützen zurück – in der Luft wird
daraus ein Sprung-Boost.

| Item-Karten am Handy | Zielen: Vorschau auf dem grossen Bildschirm |
|---|---|
| ![Handy im Spiel: unten drei Item-Karten – „Tempo +40 %“, „Schild 6 s“, „Schuss · 60 m“ –, links Joystick und Minikarte, rechts Schläger, Hecht und Sprung](docs/bild-item-einsammeln.png) | ![Zwei Kacheln: Simi zielt mit dem Korkenknaller – links leuchtet die Item-Karte, unten „🎯 Lena“, die Schusslinie führt zu Lena; rechts sieht Lena das Fadenkreuz und den roten Zielring um sich selbst](docs/bild-item-zielen.png) |

Alle Werte der Items stehen in [`shared/data/items.json`](shared/data/items.json) und `balancing.json`.

Jedes Item hat eine eigene Geste am Golfer (werfen, anlegen, essen, hochhalten) und einen sichtbaren Effekt: ein
roter Ring füllt sich vor dem Luftschlag, der Riese wächst, der Feuerschläger lässt den Schläger brennen,
Unsichtbare sieht man selbst nur als Geist. Beim Einsammeln steigt das Symbol des Items auf einer Plakette in der
Farbe seiner Seltenheit über dem Kopf auf, beim Einsetzen ebenso, dazu ein farbiger Ring am Boden. Wer
getroffen wird, bekommt ein Comic-Wort im Zackenstern über den Kopf – „PLOPP!“, „WUMMS!“ oder „KAWUMM!“, je
nach Stärke grösser und röter –, dazu Druckring, kurzes Standbild und Kamerastoss. Abprallen und Ausweichen
haben eigene Wörter, Luftschlag und Raketen einen Feuerball.

### Golfcart

Die **Caddy-Karre** setzt dich ans Steuer eines Golfcarts. Am Handy wird die rechte Seite zu **Gas** und
**Bremse/Rückwärts**, der Joystick lenkt (am Display: W/S und A/D). Andere steigen mit dem Kontext-Knopf
(**🛺 Einsteigen**, am Display E) als Mitfahrer ein – bis zu 7. Das Cart rammt Gegner weg und schubst
Bälle weg, versinkt aber im Wasser. Nach 45 s blinkt es und verschwindet.

### Wind

Ist Wind in den Einstellungen an, bekommt jedes Loch eine zufällige Windrichtung und -stärke. Wind wirkt nur
auf fliegende Bälle. Die Kachel zeigt ihn im Info-Feld (Pfeil und Stärke), das Handy auf der Minikarte.

### Knockout: wegfliegen statt stehen bleiben

Wer getroffen wird, fliegt als **Ragdoll** davon – je nach Stärke des Treffers in drei Stufen:

| Stufe | Flugweite | Wodurch |
|---|---|---|
| leicht | ~5 m | Schlägerschwung, Rammen, fremder Ball |
| mittel | ~15 m | Korkenknaller, Blitz der Wolke, XXL-Riese, Schrot aus mittlerer Entfernung |
| stark | ~30 m | Sniper, Luftschlag, Schrot aus nächster Nähe |

- Ablauf: **Flug → liegen → aufstehen → 1 s geschützt** (der Golfer blinkt). Währenddessen nimmt er keine
  Eingabe an; wer gerade auflädt, verliert den Schlag, ohne dass er zählt. Dieser Schutz ersetzt den früheren
  dreistufigen Trefferschutz.
- Fliegt man gegen eine Wand, prallt man ab; man kann auch ins Wasser oder in eine Schlucht fliegen (dann
  zurück zum letzten sicheren Punkt). Der eigene Ball bleibt liegen, wo er liegt.
- Die Kamera folgt dem Flug, hinter dem Golfer zieht eine Farbspur, dazu ein Comic-Geräusch.
- **Schlägerschwung:** trifft Gegner bis 1,8 m vor dem Golfer, 0,6 s Abklingzeit; der Angreifer läuft danach
  2 s lang 30 % schneller.
- **Fremde Bälle:** Ein Ball, der schneller als 15 m/s fliegt, schleudert jeden weg, den er trifft (ausser
  seinen Besitzer), und prallt ab.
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
ein, wenn es passt (Käseglocke gegen einen Sniper-Laser, Espresso und Golfcart auf langen Wegen, Feuerschläger vor
dem Schlag, Brezel und Schrotflinte, wenn jemand nahe ist, Luftschlag und Wolke auf Gegner in Reichweite, den
Sniper mit Zielfernrohr auf Gegner in freier Sicht), und kommt ihnen jemand in
die Quere, schlagen sie manchmal zu. Wie genau sie zielen, wie lange sie überlegen und wie rauflustig sie
sind, steht in `balancing.json` unter `bots`.

### Steuerung am Handy (Querformat)

| Laufen | Schlag-Modus |
|---|---|
| ![Handy beim Laufen: oben links in der Ecke die kleine Minikarte, darunter der Joystick, unten drei grosse Item-Karten, rechts im Bogen die runden Knöpfe Schläger (blau), Hecht (orange) und Sprung (grün)](docs/bild-handy-laufen.png) | ![Handy im Schlag-Modus: Joystick, oben links die Karte des neuen Items Doppelter Espresso, unten die Item-Karten Raketen und Tempo, oben rechts Winkelstufen und Power-Leiste, darunter Schläger, Sprung, Hecht und der goldene SCHLAG-Knopf](docs/bild-handy-controller.png) |

| Zielen mit dem Luftschlag |
|---|
| ![Beim Halten der Luftschlag-Karte klappt die Karte von selbst mittig auf, oben die Felder Abbrechen und Wegwerfen, auf der Karte das rote Fadenkreuz des Zielkreises](docs/bild-handy-zielkreis.png) |

| Bereich | Aktion |
|---|---|
| Links: Joystick | laufen, relativ zur Kamera. Der Stick entsteht dort, wo der Daumen aufsetzt, und springt beim Loslassen zurück in die Mitte. |
| Oben links in der Ecke: Minikarte | klein, zeigt Golfer, Ball, Loch und Wind. Nur zum Anschauen: Antippen öffnet nichts, wer dort aufsetzt, steuert den Joystick. Beim Zielen mit Luftschlag, Wolke oder Bauchklatscher klappt sie von selbst gross auf. |
| Mitte: Wischfläche | **Wischen** dreht Kamera und Zielrichtung. |
| Mitte unten: drei Item-Karten | **Tippen** setzt sofort ein (Zielhilfe), **halten und ziehen** zielt (Vorschau auf dem Display), loslassen feuert; auf **✕** abbrechen, auf **🗑** wegwerfen. |
| Rechts im Bogen: Sprung (gross, grün), Hecht (orange), Schläger (blau) | Sprung, Hechtsprung, Schwung im Nahkampf. Alle Knöpfe zeigen Icon und Beschriftung und haben eine eigene Farbe. |
| Rechts: Kontext-Knopf | erscheint nur, wenn gerade etwas geht: **🛺 Einsteigen**, **Aussteigen**. |
| Im Golfcart | Fahrer: rechts **Gas** und **Bremse/Rückwärts** (gedrückt halten), Joystick lenkt. Mitfahrer: nur Aussteigen. |
| Über den Item-Karten: Effekt-Chips | laufende Effekte mit Restzeit (Schild, Espresso, Riese, Unsichtbar, Superschlag …). |
| Oben | Name, Platz, Punkte, Schläge, Distanz Ball–Loch, Uhr, Loch. **☰** öffnet das Menü. |

Liegt der eigene Ball näher als 2 m, wechselt die rechte Seite von selbst in den **Schlag-Modus**:

- **Winkelstufen** 0° / 15° / 30° / 45° / 60°: antippen oder über die Reihe wischen.
- Der goldene **SCHLAG**-Knopf: gedrückt halten lädt auf (er wird rot), loslassen schlägt. Die Power-Leiste läuft mit; rechts der Marke beginnt
  die Überladung (bis 110 %, mit zufälligem Seitendrall).
- Der Pfeil auf der Minikarte zeigt Zielrichtung und ungefähre Flugweite bei 100 %. Wischen zielt hier fein.
- Schläger, Sprung und Hecht bleiben als kleine Knöpfe erreichbar; Sprung, Hecht und Schläger brechen das Aufladen ab.
  Die Item-Karten funktionieren auch hier.

Hat ein Sniper-Laser einen
erfasst, blinkt der Rand rot und eine Warnung erscheint – jetzt hilft ein Hechtsprung oder Deckung. Wer
weggeflogen ist, sieht „Weggeflogen!“ mit der Zeit bis zum Aufstehen. Wer vom Paparazzo geblendet wird, dessen
Handy wird kurz weiss. Kurz vor einem
Luftschlag in der Nähe warnt das Handy mit Vibration.

Das Handy vibriert beim Countdown, zu Beginn der Schlussphase und in den letzten 5 Sekunden, bei Schlag,
Lip-out, Reset, Checkpoint, beim Einlochen, beim Einsammeln, bei eigenen Treffern, wenn man selbst getroffen
wird und bei der Laser-Warnung (iOS Safari kann nicht vibrieren, dort blitzt der Controller kurz auf). Nach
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
frei – dafür mit `npm run dev:https` starten (siehe „Mit HTTPS starten“). Über HTTP bleibt das Handy wach,
solange man spielt (den Bildschirm berührt).

### Gyro-Zielen

Eine Einstellung jedes Handys (Reiter **Match** → „Gyro-Zielen“, im Spiel auch im Menü ☰): **aus**, **an** oder
**umgekehrt**. Ist es an, dreht man in Schlaghaltung und beim Zielen mit einer Item-Karte das Handy nach links
oder rechts, und die Zielrichtung dreht mit – beim Schlag mit 60 % der Handy-Drehung (fein), beim Item 1:1.
Wischen geht weiter zusätzlich. Gemessen wird die Drehung um die senkrechte Achse, egal ob das Handy flach,
schräg oder aufrecht gehalten wird; leichtes Zittern der Hand bewirkt nichts. Auf dem iPhone fragt Safari beim
Einschalten nach der Erlaubnis für die Bewegungssensoren. Dreht das Ziel falsch herum: „umgekehrt“ wählen.

### Gamepads am Display

Jeder an den PC angeschlossene Controller (Xbox, PlayStation u. a.) kann mitspielen: In der Lobby **Start**
drücken, schon steht ein Golfer „Gamepad 1“ in der Reihe. Mit dem Steuerkreuz ◀ ▶ wählt man den Golfer, mit ▲ ▼ die
Farbe; **Back** verlässt die Lobby. Gamepad-Spieler sind sofort bereit; **Start** startet auch das Match und
überspringt später das Loch-Ergebnis.

| Taste | Aktion |
|---|---|
| linker Stick | laufen |
| rechter Stick | Zielrichtung drehen (am Ball feiner) |
| RT | Schlag: halten lädt auf, loslassen schlägt · im Golfcart: Gas |
| LT | im Golfcart: Bremse |
| A · B · X · Y | Sprung · Hechtsprung · Schlägerschwung · Kontext (Cart) |
| RB | gewähltes Item: antippen = sofort (Zielhilfe), halten = zielen (rechter Stick: Richtung und Entfernung), loslassen = einsetzen; B beim Halten bricht ab |
| Steuerkreuz ▲ ▼ | Schlagwinkel |
| Steuerkreuz ▶ · ◀ | nächstes Item · Item wegwerfen |

### WebRTC

Nach dem Beitritt versucht jedes Handy, eine direkte Verbindung zum Display aufzubauen (WebRTC-DataChannel; der
Server vermittelt nur). Klappt das, laufen Eingabe und Spieler-Zustand direkt durchs WLAN – am Handy steht dann
⚡ neben dem Namen, im Debug-Overlay (Taste B) „⚡ direkt (WebRTC)“. Klappt es nicht (manche Router oder Browser
lassen keine direkten Verbindungen zu), läuft alles wie bisher über den Server; bricht die direkte Verbindung
ab, wechselt das Spiel unbemerkt zurück. Zum Vergleichen lässt sich WebRTC am Handy abschalten:
`localStorage.setItem('krawall.rtc', 'off')` in der Browser-Konsole.

## Tasten am Display

| Wo | Taste | Aktion |
|---|---|---|
| Lobby | G | Bot dazuholen |
| Lobby | Backspace | letzten Bot wegschicken |
| Lobby | T | Tastatur-Spieler hinzufügen oder entfernen (zum Testen ohne Handy) |
| Lobby | Start (Gamepad) | Gamepad-Spieler hinzufügen (siehe „Gamepads am Display“) |
| Lobby | Enter | Match starten, wenn alle bereit sind |
| Match | Enter | Kurs-Vorschau oder Ergebnis überspringen; nach dem Endstand: nochmal spielen |
| Match | Esc | Match beenden, zurück zur Lobby |
| Match | Backspace | laufendes Loch neu starten (zum Testen) |
| überall | B | Debug-Overlay (FPS, Simulationszeit, Kacheln, Schatten-Art, Stand des Matches, Latenz pro Handy) |
| überall | N | Physik-Linien (alle Kollider) |
| überall | M | Schatten an/aus |
| überall | K | Musik an/aus |
| überall | L | alle Töne an/aus |
| überall | O | Kamera: Splitscreen ↔ Übersicht |
| Match | J | Beitritts-Karte mit QR-Code ein/aus |
| Match | H | Tastatur-Hilfe ein/aus |
| überall | P | Vollbild ein/aus (auch per Knopf **⛶ Vollbild** unten rechts) |

**Vollbild am Display:** Knopf **⛶ Vollbild** unten rechts oder Taste **P**. Im Vollbild verschwindet der
Knopf und kommt bei einer Mausbewegung zurück. Nach dem Neuladen holt der erste Tastendruck oder Klick das
Vollbild zurück. In Chrome und Edge lässt sich auch das Display als App installieren (Symbol in der
Adressleiste); dann startet es gleich im Vollbild.

Adress-Zusätze zum Testen: `?solo` überspringt die Lobby und startet sofort mit einem Tastatur-Spieler,
`?hole=wald-03` lässt den Kurs mit diesem Loch beginnen, `?botviews` gibt auch Bots eine Kachel. Ein Match nur
aus Bots (Taste G, dann Enter) läuft von selbst – gut, um die Löcher anzusehen.

Der Tastatur-Spieler steuert so:

| Taste | Aktion |
|---|---|
| W A S D | laufen, relativ zur Kamera |
| ← → oder Q | Zielrichtung drehen; am Ball feiner |
| Maus | Zielrichtung drehen; der erste Klick fängt die Maus, Esc gibt sie frei |
| Leertaste | springen |
| Shift | Hechtsprung (4 m, 1,5 s Cooldown) |
| F oder Mausklick | Schlag: halten lädt auf, loslassen schlägt |
| ↑ ↓ oder 1–5 | Schlagwinkel 0° / 15° / 30° / 45° / 60° |
| V | Schlägerschwung (Nahkampf) |
| X | gewähltes Item: antippen = sofort (Zielhilfe), halten = zielen (Vorschau; ← → Richtung, ↑ ↓ oder Maus hoch/runter Entfernung), loslassen = einsetzen |
| C (beim Halten von X) | Zielen abbrechen, das Item bleibt |
| Tab | zum nächsten Item wechseln |
| Z (auf deutscher Tastatur: Y) | gewähltes Item wegwerfen |
| E | Golfcart ein-/aussteigen |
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

### Welt: Landmarken, Inseln und Plattformen

Jedes Loch hat ein eigenes Wahrzeichen, das man schon vom Abschlag sieht. Es steht ausserhalb der Spielfläche
und ist reine Kulisse (keine Kollision):

| Kurs | Loch 1 | Loch 2 | Loch 3 |
|---|---|---|---|
| Moosgrund | Windmühle (Flügel drehen sich) | Pilzhaus (Rauch aus dem Kamin) | Baumriese mit Baumhaus |
| Sonnenkessel | Riesenkaktus (Blüte wippt) | Felsbogen | Sonnentempel (Sonne dreht sich) |
| Frostspitz | Schneemann | Eisschloss (Fahnen flattern) | Seilbahn (Gondel fährt) |
| Korallenbucht | Leuchtturm (Lichtkegel dreht sich) | Schiffswrack (Segel flattert) | Riesen-Sandburg mit Schaufel und Eimer |
| Feuerschlund | Feuerberg (raucht, spuckt Glut) | Riesenschmiede (Hammer schlägt, Funken) | Glutturm (Kristallring dreht sich) |

- **Schwebende Inseln** sind versteckte Abkürzungen: Ein Sprungpilz, oft hinter einem Felsen versteckt,
  schleudert auf die Insel; dort liegt eine Item-Box, und ein zweiter Pilz wirft einen weiter Richtung Loch.
  Inseln tragen Spieler und Bälle wie normaler Boden. Bots und die Rettung aus dem Wasser zählen sie nicht als
  festen Boden.
- **Bewegliche Plattformen** – Flösse auf Bächen und Seen, Eisschollen über Spalten, Sandsteinplatten, ein
  Lift neben der Oase – fahren auf fester Bahn hin und her. Wer darauf steht, fährt mit; ein Ball, der darauf
  liegt, auch.
- Über dem Horizont schweben weitere Deko-Inseln, teils mit Wasserfall (am Vulkan: Lavafall).
- **Trickschuss-Tore** machen Inseln und Hindernisse zu echten Abkürzungen. Jedes Loch hat zwei schwebende
  Ringe; ein gepunkteter Bogen zeigt, wohin es geht. Fliegt ein Ball in Pfeilrichtung hindurch, schiesst ihn
  das Tor ohne Wind im hohen Bogen in die Landezone (Zielscheibe) kurz vor der Fahne – „TRICKSCHUSS!“. Ein
  Spieler, der hindurchspringt, fliegt ebenso mit. Der **freie Ring** hängt genau in der Flugbahn des
  Sprungpilzes auf der Insel: Insel-Pilz nehmen, durch den Ring, und man landet vor dem Grün. Der zweite Ring
  hat einen **Propeller**: Trifft der Ball die Nabe oder einen Flügel, prallt er zurück („KLONK!“) – nur wer
  die Lücke trifft, kommt durch.
- **Hochabschlag:** Wer seinen Ball von einer Insel (mindestens 2,5 m über Boden oder Wasser) schlägt, schlägt
  25 % weiter („HOCHABSCHLAG!“).
- **Mehr Leben:** Jede Welt hat eigene Deko (Pilze und Baumstümpfe, Krüge und Steppenläufer, Schneewehen und
  Eiskristalle, Seesterne, Muscheln und Sonnenschirme, leuchtende Kristalle und dampfende Schlote), dazu
  Schmetterlinge, kreisende Möwen, Schneefall, aufsteigende Glut und rollende Steppenläufer. Am Grün hüpfen
  Zuschauer, am Abschlag stehen ein Schild mit Lochname und Par, eine Bank und ein Ballwäscher.

### Schatten und Leistung

Echte Schatten kosten pro Kachel einen zusätzlichen Durchgang über die ganze Szene. Deshalb gibt es sie nur
bei einer oder zwei Kacheln; ab drei Kacheln liegen stattdessen dunkle Kleckse unter Golfern und Bällen. Der
VIP kann Schatten in der Lobby ganz ausschalten (am Display: Taste M).

Ab fünf Kacheln schaltet das Display auf eine sparsamere Detailstufe: Grasbüschel und Blumen fehlen, und vom
Wald um den Platz wird nur die vordere Hälfte gezeichnet. Der Wald am Horizont hat ohnehin eine eigene,
einfachere Detailstufe (weniger Rundungen als die Bäume auf dem Platz).
Alles Grüne ist instanziert (ein Zeichenaufruf pro Sorte); Wasser, Himmel und Wind laufen im
Shader und kosten die CPU nichts. Läuft das Bild einige Sekunden unter 40 Bildern pro Sekunde, schaltet das
Display von selbst eine Stufe herunter (erst sparsame Details, dann etwas geringere Auflösung); die aktuelle
Stufe zeigt das Debug-Overlay (Taste B).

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
| `player.runSpeed`, `groundAccel`, `groundDecel`, `turnBoost`, `airControl`, `fallGravityMul`, `jumpSpeed`, `player.dive.*` | Bewegung: Tempo, Anfahren, Bremsen, Wenden, Lenken in der Luft, schnelleres Fallen, Sprunghöhe, Hechtsprung |
| `respawn.ballResetsWithPlayer` | ob der Ball mit zurückgesetzt wird, wenn nur der Spieler ins Wasser fällt |
| `match.timeLimitByPar`, `match.finishCountdown`, `match.overtime`, `match.resultDuration` | Zeitlimit je Par, Schlussphase, Verlängerung, Dauer der Ergebnistafel |
| `scoring.*` | Punkte je Platz, je Schlag unter Par, für Par, für abgelaufene Verlängerung |
| `bots.aimErrorDeg`, `bots.powerError`, `bots.thinkTime` | wie ungenau Bots zielen und wie lange sie am Ball überlegen |
| `bots.meleeChance`, `bots.itemDelay` | wie oft Bots zuschlagen und wie lange sie mit Items zögern |
| `melee.range`, `melee.cooldown`, `melee.ko`, `melee.speedBoost` | Schlägerschwung |
| `knockout.levels`, `knockout.lie`, `knockout.getUp`, `knockout.immuneAfter`, `knockout.wallBounce` | Knockout-Stufen (Flugweite, Winkel), Liegen, Aufstehen, Schutz danach, Abprall an Wänden |
| `ball.stunSpeed` | ab welchem Tempo ein fremder Ball wegschleudert |
| `items.respawnTime`, `items.rouletteTime`, `items.tierWeights`, `items.rubberBand` | Boxen, Roulette und Zufallsvergabe (Hintere bekommen mehr Seltenes, der Führende kaum Episches) |
| `items.tapHoldTime`, `items.tapAssistDeg`, `items.aimDistDefault` | ab wann Halten als Zielen gilt, Kegel der Zielhilfe beim Antippen, Startentfernung des Zielkreises |
| `pads.forward`, `pads.up`, `pads.ballUp` | Sprungpilze: Abwurf von Spielern und Hochprall von Bällen (pro Pilz überschreibbar mit `launch`) |

Aktuelle Weiten bei 100 % auf ebenem Fairway: Putt ca. 25 m (auf dem Grün ca. 50 m), Flach ca. 120 m,
Drive ca. 110 m, Hoch ca. 100 m, Lob ca. 90 m. `npx tsx display/test/probe.ts` misst sie nach einer Änderung neu.
`npx tsx display/test/botprobe.ts 6 1` lässt sechs Bots alle Löcher spielen und meldet Zeiten, Schläge und
Bälle im Wasser – nützlich nach Änderungen an Löchern oder an den Bot-Werten.

Die Empfindlichkeit des Wischens steht oben in [`controller/src/pad.ts`](controller/src/pad.ts)
(`AIM_SENSITIVITY`, `AIM_SENSITIVITY_SHOT`), Grösse und Totzone des Joysticks in
[`controller/src/joystick.ts`](controller/src/joystick.ts).

Löcher sind Daten-Dateien unter [`shared/data/courses/`](shared/data/courses/): Terrain-Formen, Objekte
(`props`, darunter Sprungpilze vom Typ `pad`), Checkpoints, einzelne Boxen (`itemSpawns`) und Box-Reihen
(`itemRows` mit Mitte, Anzahl und optional Winkel und Abstand). Die Wirkung jedes Items steht
unter `params` in [`shared/data/items.json`](shared/data/items.json): Reichweite, Knockout-Stufe, Dauer, Tempo und so
weiter lassen sich dort ändern, ohne den Code anzufassen. Dort stehen auch Name, Icon, Kurzbeschreibung
(`short`, höchstens 18 Zeichen), Kategorie (`category`: angriff, schutz, bewegung, schlag) und Einsatzart
(`use`: self, aim, auto, area, place, scope). Die Farben der Kategorien stehen in
[`shared/src/items.ts`](shared/src/items.ts).

## Tests und Build

```bash
npm test
```

Läuft ohne Browser und prüft: die Daten (Löcher, Items, Balancing), die Simulation (Schlagweiten, Rollen je
Untergrund, Einlochen und Lip-out, Laufen, Springen, Hechtsprung, Schlaghaltung, Wasser-Reset, Checkpoints,
Brücken, acht Spieler gleichzeitig), die Punktevergabe und den Ablauf eines Matches (Zeitlimit, Schlussphase,
Verlängerung, Ergebnis, Endstand, Knockouts), Knockout-Flug und Schutz danach, Nahkampf, Ball-Treffer,
Item-Boxen (Reihen, Roulette, Respawn, Rubber-Banding), Sprungpilze, die einheitliche Item-Steuerung (Antippen
mit Zielhilfe, Zielen, Abbrechen), Sniper, Schrotflinte, Raketenwerfer (Volltreffer, Umkreis,
Annäherungszünder, Raketensprung), Bauchklatscher (Flugweite, Aufprall im Umkreis) und jedes der Items, das Wegenetz und die Bots (lochen auf allen Löchern innerhalb des Zeitlimits ein), die
Lobby-Logik, die Modi (Regeln je Modus, Teams, Teamwertung, kein Eigenbeschuss), die Kosmetik, die
Splitscreen-Aufteilung, die Eingabe vom Handy und den Relay-Server.

```bash
npm run e2e
```

Zehn End-to-End-Tests im Headless-Browser, mit echten Touch-Punkten (das Display läuft dabei mit `?nointro`,
ohne Kurs-Vorschau, ausser im Intro-Test):

- `npm run e2e:fair` – Wobble Fair: zwei Handys, ein Bildschirm zu Hause mit eigenem Handy, Turnier mit Abstimmung
  und Joker, die Bedienung aller zehn Minispiele, nachgestellte Bewegungssensoren, Neuladen, Wechsel zum Golf und zurück.
- `npm run e2e:ausflug` – ein Loch Golf mitten im Turnier: Hauptbildschirm, Handys und der Bildschirm zu Hause wechseln
  hinüber und kommen mit den Punkten zurück
- `npm run e2e:handy` – ein Display und ein Handy: Beitritt per QR-Code, Lobby, Zielen, Schlag, Laufen,
  Einlochen mit Punkten, weiter zum nächsten Loch, Reconnect, Verlassen, Tastatur-Hilfe.
- `npm run e2e:lobby` – ein Display und zehn Handys: Farb- und Golferwahl, VIP, Entfernen und Nachrücken, acht
  Kacheln, gleichzeitiger Abschlag, Reconnect, Zuschauer, Ergebnis, VIP-Wechsel, Neuladen des Displays.
- `npm run e2e:match` – zwei Handys und zwei Bots: Match-Einstellungen, Zeitlimit, Schlussphase,
  Verlängerung, Punkte-Erklärung, Nachzügler ab dem nächsten Loch, Endstand, Nochmal, Match beenden.
- `npm run e2e:kampf` – zwei Handys: Box-Reihen, Roulette und Respawn, keine Erklär-Karte beim Einsammeln,
  Item-Karten (antippen, halten und zielen mit Vorschau, auf ✕ abbrechen, auf 🗑 wegwerfen, beim Zielen
  weiterlaufen), Käseglocke, Knockout-Flug in drei Stufen mit Schutz danach, Korkenknaller gezielt und
  angetippt mit Zielhilfe, Sniper mit Zielfernrohr und Laser-Warnung, Schrotflinte, Killfeed, Knockout-Punkte.
- `npm run e2e:chaos` – zwei Handys: Wind auf Minikarte und Kachel, Golfcart fahren (Gas, Lenken), Einsteigen als
  Mitfahrer und Aussteigen, Himmelspost mit Zielkreis per Ziehen, Paparazzo-Blendung, XXL-Brezel, Sprungpilz,
  Adlerauge-Zoom.
- `npm run e2e:modi` – zwei Handys und ein Bot: Modus Teams einstellen, Team wählen, Outfit mit freigeschalteter
  und gesperrter Kosmetik, Emotes in Lobby und Match, Übersichtskamera mit Namensschildern, kein Eigenbeschuss,
  Team-Ergebnis am Display und am Handy, Musik je Phase, Umschalten auf Splitscreen mit O.
- `npm run e2e:geraete` – ein Handy und ein (nachgestelltes) Gamepad: WebRTC-Kanal, Rückfall auf den Server,
  Gyro-Zielen mit nachgestelltem Bewegungssensor (Richtung, Totzone), Gamepad beitreten, Golfer wählen, Match
  starten, laufen und schlagen.
- `npm run e2e:intro` – ein Handy: Kurs-Vorschau vor dem Loch (Kamera fliegt, Countdown wartet), Schleier mit
  „Überspringen“ am Handy des VIP, Enter am Display, Ende von selbst.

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
Wobble Fair unter `/`, Golf unter `/golf`, Controller unter `/play`, WebSocket unter `/ws`.

- **Am Spielabend lokal:** `npm run build && npm start` auf dem Rechner am TV. Alle Wege bleiben im WLAN –
  das ist die Variante mit der kleinsten Latenz.
- **Online mit echtem HTTPS:** siehe den nächsten Abschnitt – Spiel und Caddy per `docker compose`.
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

## Online-Server mit echtem HTTPS

Mit [`docker-compose.yml`](docker-compose.yml) läuft das Spiel auf einem kleinen Server im Internet, davor
[Caddy](https://caddyserver.com) als Vorschalt-Server. Caddy holt für die Domain automatisch ein echtes
Zertifikat von Let's Encrypt und verlängert es selbst. Es gibt keine Zertifikatswarnung, das Handy kann
vibrieren und den Lagesensor nutzen, und auch Freunde ausserhalb des WLANs können beitreten.

**Was man braucht**

- Einen kleinen Server (VPS) mit Linux, z. B. Ubuntu, und mindestens 2 GB RAM (der Build braucht so viel).
  Das kostet bei den üblichen Anbietern einige Euro im Monat.
- Eine Domain oder Subdomain, deren DNS-Eintrag (A-Record) auf die IP-Adresse des Servers zeigt, z. B.
  `krawall.meine-domain.de`. Eine kostenlose Subdomain gibt es etwa bei DuckDNS.
- Offene Ports **80** und **443** (TCP, für HTTP/3 auch 443 UDP) in der Firewall des Anbieters. Für die
  Fernsicht zusätzlich **3478** (UDP und TCP) und **49160–49200** (UDP) für den TURN-Server.

**Einrichten** (einmal, auf dem Server)

1. Docker installieren:

   ```bash
   curl -fsSL https://get.docker.com | sh
   ```

2. Das Spiel hochladen – vom eigenen Rechner aus, mit der ZIP-Datei von Krawall Open:

   ```bash
   scp krawall-open.zip root@SERVER-IP:
   ```

   Dann auf dem Server entpacken:

   ```bash
   apt-get install -y unzip && unzip krawall-open.zip && cd krawall-open
   ```

3. Die Domain und ein eigenes Geheimnis für den TURN-Server (`TURN_SECRET`) eintragen. Ein zufälliges
   Geheimnis erzeugt `openssl rand -hex 32`:

   ```bash
   cp .env.example .env && nano .env
   ```

4. Starten (baut das Spiel, holt das Zertifikat und startet nach einem Neustart des Servers von selbst):

   ```bash
   docker compose up -d --build
   ```

Danach `https://krawall.meine-domain.de` am Fernseher oder PC öffnen. Der QR-Code führt die Handys auf
`https://krawall.meine-domain.de/play`. Ob das Zertifikat geklappt hat, zeigt das Protokoll von Caddy
(„certificate obtained successfully“):

```bash
docker compose logs caddy
```

**Aktualisieren:** Neue ZIP-Datei hochladen und mit `unzip -o krawall-open.zip` entpacken. Die Datei `.env` bleibt
dabei erhalten. Danach wieder `docker compose up -d --build`. Das Zertifikat liegt in einem eigenen
Docker-Volume und bleibt ebenfalls erhalten.

**Schutz im offenen Internet:** Der Server lässt pro Adresse höchstens 40 Verbindungen gleichzeitig zu. Wer
20 falsche Raum-Codes in 10 Minuten eingibt, muss warten („Zu viele falsche Raum-Codes“). So kann niemand
die vierstelligen Codes durchprobieren. Eine ganze Runde hinter einem Heim-Router teilt sich eine Adresse,
deshalb sind die Grenzen grosszügig.

**Gut zu wissen**

- Wer von zu Hause mitspielt, sieht das Bild über die **Fernsicht** (siehe unten).
- Handys im selben WLAN wie das Display verbinden sich weiterhin direkt (WebRTC), nur die Anmeldung läuft
  über den Server. Handys von ausserhalb schicken ihre Eingaben über den Server – die Verzögerung hängt von
  der Entfernung zum Server ab, ein Server im eigenen Land ist ideal.
- Sitzen alle im selben Raum, bleibt `npm run build && npm start` auf dem Rechner am TV die schnellste
  Variante.

## Fernsicht: von zu Hause mitschauen

Jeder Spieler kann das Bild des grossen Displays live auf einem eigenen Bildschirm sehen – Laptop, Fernseher
oder Tablet. Gesteuert wird weiter mit dem Handy.

1. Am Handy in der Lobby auf **📺** tippen (im Spiel: Menü → „📺 Fernsicht für zu Hause – Link teilen“). Das
   Handy teilt den Link oder legt ihn in die Zwischenablage. Er sieht so aus:
   `https://krawall.meine-domain.de/sicht?room=ABCD&p=…`
2. Den Link am Bildschirm zu Hause öffnen und **▶ Zuschauen** drücken. Der Klick erlaubt dem Browser auch den Ton.
3. Die Fernsicht zeigt nur die Kachel des eigenen Golfers, bildschirmfüllend. Oben in der Leiste stehen Loch, Uhr
   und Punkte. Dort lässt sich auch ein anderer Spieler wählen oder mit „🖥️ Alles“ das ganze Bild zeigen. ⛶ oder
   ein Doppelklick schalten auf Vollbild, 🔊 schaltet den Ton.

![Fernsicht: Annas Kachel am Bildschirm zu Hause](docs/bild-fernsicht.png)

**Gut zu wissen**

- Das Display schickt das Bild selbst, per WebRTC wie bei einem Videoanruf. Pro Bildschirm braucht es bis zu
  etwa **3,5 Mbit/s Upload** am Ort des Displays. Höchstens **6** Bildschirme schauen gleichzeitig zu.
- Das Bild kommt mit einer kleinen Verzögerung an (meist unter einer halben Sekunde). Bei knapper Leitung
  senkt der Browser Auflösung und Bildrate von selbst.
- Ton gibt es erst, wenn am Display einmal eine Taste gedrückt oder geklickt wurde. Vorher bleibt der Browser
  am Display stumm.
- Zuschauer belegen keinen Platz im Raum, auch nicht wenn er abgeschlossen ist. Lädt das Display neu, kommt das
  Bild von selbst wieder.
- Im selben WLAN geht es auch ohne Online-Server, z. B. `http://192.168.1.20:5173/sicht?room=ABCD`.
- Übers Internet verbinden sich Display und Bildschirm meist direkt. Lassen zwei Heim-Router das nicht zu,
  leitet der TURN-Server aus `docker-compose.yml` (coturn) das Bild weiter. Dann zählt der Upload des
  Servers. Die Zugänge dafür verteilt das Spiel selbst; sie gelten 12 Stunden.

## Aufbau

```
shared/      Nachrichtentypen, Datenmodelle, Konstanten, Balancing-/Item-/Loch-Daten, Terrain-Generator, Punkte
display/     Simulation (Rapier) und Grafik (Three.js) – host-autoritativ; Lobby, Match-Ablauf, Items, Bots, Splitscreen
controller/  Handy-Controller: Beitreten, Lobby, Joystick, Buttons, Items, Schlag-Modus, Minikarte, Ergebnis (kein 3D)
server/      Relay-Server: Räume, Beitritt, Rollen, Reconnect, Weiterleitung – keine Spiellogik
e2e/         End-to-End-Tests mit Display und Handys
docs/        Architektur
```

Alle Namen, Figuren, Grafiken, Landmarken und Daten sind selbst erstellt; die Grafik wird zur Laufzeit aus
Drehkörpern, Kugeln und verformten Grundformen erzeugt (Toon-Licht mit weichem Randlicht). Der Look orientiert
sich am Stil bunter Jump-'n'-Run-Spiele, übernimmt aber keine fremden Figuren, Objekte, Namen oder Sounds.

## Lizenz

Krawall Open ist **nicht** frei lizenziert: Copyright (c) 2026, alle Rechte vorbehalten (siehe
[LICENSE](LICENSE)). Mitgeliefert werden die freien Bibliotheken three.js (MIT), Rapier (Apache-2.0),
qrcode-generator (MIT) und ws (MIT); ihre Lizenztexte stehen in
[display/public/drittanbieter-lizenzen.txt](display/public/drittanbieter-lizenzen.txt) und sind im Spiel unter
`/drittanbieter-lizenzen.txt` abrufbar.
