# Prompt: Neuer Skin „Nagra SN" aus den freigestellten Fotos

## Auftrag

Baue für FLAC Commander einen neuen Foto-Skin „Nagra SN": das Miniatur-Tonbandgerät von oben, beide Spulen drehen
sich, der Zeiger des Messinstruments zeigt die Position im Titel. Vorbild für den Aufbau ist der Foto-Skin „Nano 2"
(`photoSkin` in `scripts/make-designer-skins.mjs`, Ergebnis in `local-skins/nano2/`).

Lies zuerst:

- `docs/SKIN-FORMAT.md` (maßgeblich für alle Felder und Grenzen)
- `scripts/make-designer-skins.mjs`, Abschnitt „a skin from a photograph" (`photoSkin`, `recorderPhotoSkin`)
- `local-skins/nano2/skin.json` als Beispiel für einen fertigen Foto-Skin
- `docs/design/TODO_nagra/nagra_masse.txt` (alle Maße der Bilder unten)

## Ausgangsmaterial

Alles liegt in `docs/design/TODO_nagra/`:

| Datei | Größe | Inhalt |
| --- | --- | --- |
| `nagra_geraet_ohne_spulen_ohne_zeiger.png` | 1958 × 1286 | Gerät ohne Spulen und ohne Zeiger, Hintergrund transparent → Hintergrund des Skins |
| `nagra_spule_rot.png` | 872 × 873 | linke Spule, Löcher transparent |
| `nagra_spule_silber.png` | 868 × 868 | rechte Spule, Löcher transparent |
| `nagra_zeiger.png` | 109 × 113 | Zeiger, Drehpunkt bei 102, 106 |
| `nagra_geraet_ohne_spulen.png` | 1958 × 1286 | wie der Hintergrund, aber mit Zeiger (nur zum Vergleich) |
| `nagrasocial_freigestellt.png` | 1958 × 1286 | Original mit Spulen (nur zum Vergleich, so soll der Skin im Ruhezustand aussehen) |

Die Positionen, Mittelpunkte, Radien und der Drehpunkt stehen in `nagra_masse.txt`, dort auch ein durchgerechnetes
Beispiel für 640 Pixel Fensterbreite. Rechne mit diesen Werten, miss nicht neu.

## Was der Skin zeigen soll

1. **Hintergrund:** das Gerät ohne Spulen und ohne Zeiger auf einer ruhigen, hellen Fläche (das Gerätebild ist
   freigestellt; lege es wie bei Nano 2 auf einen passenden Grund mit weichem Schatten). Darunter der Bereich für
   Titel, Zeit, Regler und Titelliste.
2. **Spulen:** zwei `spinner`, links `nagra_spule_rot.png`, rechts `nagra_spule_silber.png`, deckungsgleich mit dem
   Original. Beide Bilder sind quadratisch bzw. praktisch quadratisch und um ihre Mitte zentriert; die Kästen
   quadratisch anlegen, damit nichts gestaucht wird.
3. **Bandwickel:** unter jeder Spule ein `pack`, sodass das Band mit dem Titel von links nach rechts wandert (wie in
   Reel). Dafür ein rundes Bandbild erzeugen (dunkles Band, feine Ringe). Durchmesser: leer = Nabe (Radius ca. 133 im
   Gerätebild), voll = ca. Radius 258. Reihenfolge der Bausteine: Hintergrund, `pack`, `spinner`.
4. **Zeiger:** ein `needle` mit `nagra_zeiger.png`, Drehpunkt aus `nagra_masse.txt`. `from` 0 (linker Anschlag, so
   ist der Zeiger fotografiert), `to` etwa +86 (rechtes Ende der Skala, im Uhrzeigersinn), `rest` 0. Das Format
   koppelt `needle` an die Position im Titel, nicht an den Pegel; der Zeiger ist also Positionsanzeige und zum
   Spulen ziehbar.
5. **Tasten:** Das Gerät hat keine Laufwerkstasten. Lege wie bei Nano 2 die Aktionen auf Teile des Geräts (z. B.
   Andruckrolle, Tonköpfe, der Hebel „REWIND & LOAD", der runde Knopf neben dem Instrument) und schneide die
   Zustandsbilder (`normal`, `hover`, `pressed`, `active`) aus dem Foto. Pflicht sind `player.togglePlay` und
   `app.skins`; dazu `player.stop`, `player.previous`, `player.next`, `player.open`, `player.repeat`,
   `player.shuffle`, `window.equalizer`, `app.playlist`. Keine Taste unter einer Spule.
6. **Texte und Regler:** Titel, Interpret, Status, Position, Dauer, `seekbar`, `volume` und `playlist` unter dem
   Gerät, Aufteilung wie bei Nano 2. `collapsedHeight` endet über der Titelliste, `resize.stretchY` läuft durch die
   Titelliste.
7. **Farben (`theme`):** aus dem Foto ableiten: helles Aluminiumgrau als Fläche, dunkles Rot der Beschriftung als
   Akzent. Alle Textpaare mindestens 4,5 : 1 (WCAG AA).

## Technische Vorgaben

- Fensterbreite 640 CSS-Pixel (Gerät dann 640 × 420), Grafiken in doppelter Auflösung, wie die anderen Skins.
- `id` `local.nagra-sn`, Name „Nagra SN", Stichwörter u. a. `reel`, `photograph`, `miniature`, `landscape`.
- Erweitere `scripts/make-designer-skins.mjs` um einen eigenen Aufruf (z. B. `--nagra <Ordner>`) nach dem Muster von
  `--photo`; kein handgeschriebenes `skin.json`.
- Ausgabe nach `local-skins/nagra-sn/` und als `local-skins/nagra-sn.fcskin`, dazu ein Entwurfsbild
  `local-skins/nagra-sn-entwurf.png`. Nicht nach `skins/` und nicht in `BUILT_IN`: Die Fotos stammen von Dritten
  und werden nicht mitgeliefert.
- Der Skin muss die Prüfung in `crates/fc-core/src/skins/manifest.rs` bestehen und sich importieren lassen.

## Bekannte Schwächen der Bilder

- Die Flächen unter den Spulen stammen aus einem zweiten Foto desselben Modells; sie sind etwas weicher als der
  Rest, der Kreisrand ist schwach zu sehen. Unter den drehenden Spulen fällt das kaum auf, nicht nachbessern.
- Links unten hängt noch ein loses Bandende (von der roten Spule zur Andruckrolle). Wenn es stört, im Hintergrund
  retuschieren.
- Der Zeiger ist klein und leicht unscharf (das Instrument misst im Original nur etwa 90 Pixel). Ist er im Skin zu
  schwach, als sauberen schwarzen Strich gleicher Länge und Lage neu zeichnen.

## Abnahme

- Entwurfsbild zeigen, bevor der Skin fertig gepackt wird.
- Im laufenden Programm prüfen: Spulen drehen rund und sitzen auf den Naben, der Zeiger dreht um die Achse des
  Messwerks und bleibt innerhalb der Skala, das Band wandert von links nach rechts, jede Taste ist per Maus und
  Tastatur erreichbar, die Titelliste lässt sich ausblenden und aufziehen.
- `cargo test -p fc-core` läuft durch.
