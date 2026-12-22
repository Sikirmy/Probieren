# Wobble Fair – Plan und Stand

## Stand: Kern, zehn Spiele und Golf im Turnier sind spielbar

| Teil | Stand |
|---|---|
| Lobby mit QR-Code, vier Figuren, acht Farben mit Symbol | fertig |
| Turnier: 3, 5 oder 8 Spiele, Abstimmung, Glücksrad, Letzter wählt, Joker, Sonderpreise, letzte Runde doppelt | fertig |
| Einzelspiele direkt aus der Lobby | fertig |
| Weitere Bildschirme bei Freunden zu Hause (`/?room=ABCD`) | fertig, ohne Vorausberechnung: Die eigene Figur reagiert online um die Laufzeit der Leitung plus etwa 0,1 s später |
| Bauch-Sumo, Pfannen-Tennis, Tomaten-Kommando, Karacho-Karts, Duell um zwölf, Kellner-Chaos, Tortenschlacht, Dach-Rennen, Riesenball, Heisse Kartoffel | fertig, je mit Bots, Bewegung und Tipp-Bedienung |
| Krawall-Golf | im Turnier als „Ein Loch Golf“ (zufälliges Loch mit Par 3 oder 4), ganze Kurse über die Lobby (`/golf`); Grafik und Figuren noch die alten |
| Der Schwindler | offen |
| Kritzelkampf, Tresorknacker, Angelkönig | gebaut und wieder entfernt: zu viel Blick aufs Handy, zu wenig Action |
| Probelauf der Bewegung vor jedem Spiel, eigene Musik je Spiel, Rückblick am Ende | offen |

### So funktioniert es

- `display/src/fair/Fair.ts` führt das Turnier, `display/src/fair/games/` rechnet die Spiele (ohne Grafik, mit Tests), `display/src/fair/views/` zeichnet sie. Der Zustand jedes Spiels ist reines JSON.
- Der Hauptbildschirm rechnet alles und schickt den Stand 20-mal pro Sekunde an die anderen Bildschirme. Die zeichnen das Spiel selbst und zeigen nur die Kacheln der Leute, die davor sitzen.
- Ein Handy gehört zu dem Bildschirm, dessen QR-Code es gescannt hat.
- Golf läuft auf seiner eigenen Seite. `display/src/fair/golf.ts` packt den Turnierstand in den Sitzungsspeicher, `Game.ts` spielt ein Loch und kommt mit den Plätzen zurück. Bildschirme zu Hause sehen das Loch als Live-Bild (`/sicht`).
- Ein neues Spiel braucht eine Klasse in `games/`, eine Ansicht in `views/`, einen Eintrag in `shared/src/fair.ts` und eine Bedienfläche in `controller/src/fair/pads.ts`.
- `/?debug` legt `window.fair` offen, zum Beispiel für Tests.

---

> Ab hier der abgestimmte Plan. Alles in [eckigen Klammern] ist ein Vorschlag und noch nicht ausdrücklich bestätigt.

## 1. Ziel

Baue aus Krawall Open das grössere Partyspiel **Wobble Fair**: viele verschiedene Minispiele, die zusammen ein Turnier ergeben. Es soll das perfekte Spiel für einen lustigen Abend mit Freunden sein. Das bestehende Golfspiel wird eines der Spiele darin.

- **Spieler:** höchstens **4 an einem Bildschirm**, online zusammen [bis zu 8]. Bots füllen auf.
- **Dauer eines Turniers:** wählbar, [kurz 20 Minuten, normal 45 Minuten, lang 90 Minuten]
- **Einstieg:** QR-Code scannen, Namen und Figur wählen, losspielen. Keine Installation, kein Konto.
- **Verständlichkeit:** Jedes Minispiel ist in 10 Sekunden erklärt.
- **Eigenständig:** Eigene Namen, Figuren, Welten, Musik und Spielideen. Bekannte Partyspiele dienen nur als Beispiel für das Genre, nichts wird nachgebaut.

## 2. Turnier

- Zwischen den Spielen sind alle auf einem gemeinsamen Schauplatz: [einem wackeligen Rummelplatz auf einer schwebenden Insel]. Jedes Minispiel ist dort eine Bude oder Attraktion.
- Ablauf einer Runde: Spiel auswählen, kurze Erklärung mit Probelauf, spielen, Siegerehrung, Punkte.
- Wer das nächste Spiel aussucht: [abwechselnd Abstimmung am Handy, Glücksrad und der Letztplatzierte].
- Punkte: [Platz 1 bis 8 bringt 10, 8, 6, 5, 4, 3, 2, 1]. Dazu kleine Sonderpreise, zum Beispiel „Pechvogel der Runde“.
- Damit es bis zum Schluss spannend bleibt: [Vor jedem Spiel setzt jeder am Handy geheim einen Joker oder nicht. Das letzte Spiel zählt doppelt.]
- Ausser dem Turnier gibt es „Einzelspiel“, um ein Minispiel direkt zu starten.
- Nach dem Finale: Siegerehrung mit Statistik und den lustigsten Momenten des Abends.

## 3. Lokal und online

- **Lokal:** ein Bildschirm (Fernseher oder PC) mit höchstens 4 Spielern, jeder steuert mit seinem Handy.
- **Online:** Freunde an anderen Orten treten mit demselben Raumcode bei. Jeder Ort hat seinen eigenen Bildschirm, der das Spiel **selbst** darstellt und nur die Spieler an diesem Ort zeigt. Es ist kein Videostream.
- **Gemischt:** zum Beispiel 3 Leute auf dem Sofa und 2 zu Hause, im selben Turnier.
- Ein Gerät (oder der Server) berechnet das Spiel für alle. Die eigene Figur reagiert trotzdem sofort.
- Bricht eine Verbindung ab, übernimmt ein Bot, bis der Spieler zurück ist.

## 4. Übersicht auf dem Bildschirm

Übersicht geht vor Effekten.

- **Höchstens 4 Spieler und damit höchstens 4 Kacheln pro Bildschirm.**
- Splitscreen gibt es dort, wo jeder seine eigene Sicht braucht, sonst eine gemeinsame Kamera:

| Spiel | 1 gegen 1 | 2 gegen 2 |
|---|---|---|
| Tomaten-Kommando (Shooter) | 2 Kacheln | 4 Kacheln, eine pro Spieler |
| Pfannen-Tennis | 2 Kacheln, eine pro Seite | 2 Kacheln, eine pro Seite. Das Team teilt sich die Sicht. |
| Golf und Rennen | 2 Kacheln | 4 Kacheln, eine pro Spieler |

- Online zeigt jeder Bildschirm nur die Kacheln der Spieler, die davor sitzen. Wer allein davor sitzt, hat das ganze Bild.
- Jeder Spieler hat eine feste Farbe **und** ein Symbol, auf dem Bildschirm und am Handy.
- Persönliches (Punkte, Items, geheime Infos) steht am Handy. Auf dem Bildschirm steht nur, was alle angeht.
- Schrift und Figuren müssen aus 3 Metern Entfernung erkennbar sein.

## 5. Minispiele

Jedes Spiel hat eine eigene Handy-Steuerung. Jede Bewegungssteuerung hat zusätzlich eine Variante zum Tippen, falls ein Handy keinen Sensor hat oder jemand nicht herumfuchteln will.

| # | Spiel | Worum es geht | Steuerung am Handy | Kamera |
|---|---|---|---|---|
| 1 | **Krawall-Golf** | Das bestehende Spiel, als Turnierfassung mit [1 bis 3 Löchern] | Wie bisher, dazu [Handy wie einen Schläger schwingen] | Splitscreen |
| 2 | **Karacho-Karts** | Karts auf einem Rundkurs, mit Drift-Schub, Rempeln und eigenen Items | Handy quer halten und wie ein Lenkrad kippen, Daumen für Bremsen und Items | Splitscreen |
| 3 | **Pfannen-Tennis** | Tennis 1 gegen 1 oder 2 gegen 2 mit Bratpfannen, und der Ball wird immer verrückter | Im richtigen Moment schwingen. Die Richtung des Schwungs bestimmt den Schlag. Laufen geht von selbst. | Splitscreen: 2 Kacheln, je eine Kamera hinter jeder Seite |
| 4 | **Tomaten-Kommando** | Taktik-Shooter in 3D, 2 gegen 2 in Runden: Marktviertel mit zwei Plätzen, Nahkampf, Automatik und Zoomrohr, Dash, Rutschen, eine Fähigkeit pro Figur | Linker Daumen läuft, rechter Daumen zielt grob, das Handy neigen zielt fein. Geschossen wird von selbst, „Zoom“ gilt beim Halten, schütteln lädt nach. | Splitscreen: Ich-Sicht, eine Kachel pro Spieler |
| 5 | **Bauch-Sumo** | Dicke Anzüge, eine schrumpfende Plattform, wer runterfällt ist raus | Handy kippen zum Laufen, nach vorn stossen zum Rempeln | Gemeinsam |
| 6 | **Kellner-Chaos** | Ein volles Tablett durch ein überfülltes Restaurant tragen | Handy flach wie ein Tablett halten. Was man wackelt, wackelt auch auf dem Bildschirm. | Gemeinsam |
| 7 | **Kritzelkampf** | Jeder malt ein Wesen, danach kämpfen die Zeichnungen gegeneinander. Lange Beine laufen schneller, Stacheln tun weh. | Auf dem Handy malen, im Kampf nur ein Knopf | Gemeinsam |
| 8 | **Tresorknacker** | Alle knacken gleichzeitig einen Tresor, aber die Wache hört mit | Handy langsam drehen und auf das Klicken aus dem eigenen Handy hören | Gemeinsam |
| 9 | **Duell um zwölf** | Reaktionsduell: warten, warten, ziehen. Wer zu früh zuckt, verliert. | Handy an der Hüfte halten und beim Signal hochreissen | Gemeinsam |
| 10 | **Der Schwindler** | Alle bekommen am Handy dieselbe Aufgabe, nur einer nicht. Wer ist es? | Geheime Infos und Abstimmung am Handy | Gemeinsam |
| 11 | **Angelkönig** | Auswerfen, Biss abwarten, einholen, und den anderen die Fische klauen | Auswurfbewegung, danach mit dem Finger kurbeln | Gemeinsam |
| 12 | **Tortenschlacht** | Zwei Teams, viele Torten, wenig Deckung | Wurfbewegung zum Werfen, Handy zur Seite kippen zum Ausweichen | Gemeinsam |

## 6. Steuerung

- Das Handy ist der Controller, auch online. Zusätzlich gehen [Gamepads und Tastatur].
- Vor jedem Minispiel zeigt das Handy eine kurze Animation der Bewegung, und jeder probiert sie einmal aus.
- Bewegungen werden grosszügig erkannt. Niemand soll verlieren, weil der Sensor zickt.
- Rückmeldung am Handy: Töne, Farben und, wo das Gerät es kann, Vibration.
- Bei Wurf- und Schwungspielen kommt ein Hinweis: Handy gut festhalten, Platz schaffen.

## 7. Grafik

- **Ein Stil für alles:** eine bunte Cartoon-Welt mit weichem Licht und matten Oberflächen: Stoff, Haut, Haare, Blätter. Kein Spielzeug-Look.
- **Niedliche, lustige Leute:** Menschen mit grossem Kopf, riesigen Augen, Pausbacken und kurzen Beinen. Jede Person hat ein übertriebenes Merkmal, an dem man sie sofort erkennt:
  - Lotte: gewaltige rote Locken, Zahnlücke, Latzhose
  - Bruno: Riesenschnauzer, drei Haare, Hawaiihemd, Socken in Sandalen
  - Kofi: hoher Haarturm, Kapuzenpulli, zu grosse Turnschuhe
  - Oma Gerda: Riesenbrille, Dutt mit Haarnadeln, Trainingsjacke
- **Eine Figur für alle Spiele:** Jeder wählt am Anfang seine Person. Sie taucht in jedem Minispiel auf. Das Oberteil hat die Spielerfarbe, darauf ist das Symbol des Spielers.
- **Blender:** Figuren, Skelett, Animationen, Fahrzeuge, Requisiten und Kulissen entstehen in Blender und werden als glTF-Dateien (GLB) ins Spiel geladen. Die Blender-Skripte liegen mit im Projekt, damit man alles später ändern kann.
- **Golf wird überarbeitet:** neue Figur, neue Bäume, Gebäude und Hindernisse aus demselben Baukasten. Das Spielgefühl und die Strecken bleiben.
- **Technik:** flüssig mit 60 Bildern pro Sekunde auf einem normalen Laptop, mindestens 30 bei 4 Kacheln.
- **Zuerst ein Stilmuster:** Zeig mir eine Figur, eine Seifenkiste, einen Baum und eine kleine Szene, bevor alles andere gebaut wird. Ich gebe den Stil frei.

## 8. Ton und Humor

- Eigene Musik pro Minispiel, ein gemeinsames Thema fürs Turnier.
- Ein Moderator kommentiert mit [kurzen, frechen Texteinblendungen].
- Viel Slapstick: Umfallen, Fliegen, dumme Gesichter. Kein Blut.

## 9. Technik

- Es bleibt ein Browserspiel auf der jetzigen Basis: TypeScript, Three.js, Rapier, Node-Server.
- Es gibt einen gemeinsamen Kern für Räume, Spieler, Turnier, Punkte, Figuren, Ton und Netzwerk. Jedes Minispiel ist ein eigenes Modul mit derselben Schnittstelle. Ein neues Spiel kommt dazu, ohne die anderen anzufassen.
- Spielberechnung und Darstellung sind in jedem Minispiel getrennt, sonst funktioniert online nicht.
- Automatische Tests: Unit-Tests immer, bei kleinen Änderungen nur die betroffenen Browser-Tests.

## 10. Reihenfolge

Nach jedem Schritt bekomme ich eine spielbare Version und gebe Rückmeldung, bevor es weitergeht.

1. **Stilmuster** aus Blender zur Freigabe. *Liegt vor: `display/stilmuster.html`, im Spiel unter `/stilmuster.html`.*
2. **Kern:** Lobby, Figur, Turnier und Punkte, dazu Bauch-Sumo als erstes Spiel. Von Anfang an lokal **und** online.
3. **Pfannen-Tennis**, um die Bewegungssteuerung richtig gut zu machen.
4. **Golf** in den Kern einbauen und die Grafik überarbeiten.
5. **Karacho-Karts.**
6. **Tomaten-Kommando.**
7. Danach die kleinen Spiele, [Kritzelkampf zuerst].

## Modelle bauen

Die Blender-Skripte liegen in `art/`: `form.py` (Formen, Palette), `figuren.py` (Lotte, Bruno, Kofi, Oma Gerda), `kart.py`, `baeume.py`, `szene.py`, `requisiten.py`. Sie schreiben nach `display/public/models/`.

```bash
pip install -r art/requirements.txt
```

```bash
python art/bauen.py
```

Einzelne Modelle: `python art/bauen.py lotte`. Das Blender-Modul braucht Python 3.13.

![Stilmuster: die Figuren](bild-wobble-figuren.png)

![Stilmuster: der Rummelplatz](bild-wobble-rummel.png)
