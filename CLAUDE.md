# CLAUDE.md – FLAC Commander

## Promo-Webseite (`site/`) synchronisieren

- Die Promo-Webseite liegt in diesem Repo unter `site/` (`node site/build.mjs` baut Bilder/Galerie) und wird auf
  `krocon.de` über das lokale Astro-CV-Projekt unter
  `/Users/marckronberg/dev.nosync/astro-krocon-de/public/products/flac-commander/` ausgeliefert.
- **Pflicht bei jeder Änderung an `site/`:** Nach Änderungen (und ggf. `node site/build.mjs`) den Inhalt von `site/`
  (ohne `build.mjs` und `README.md`) als Kopie nach
  `/Users/marckronberg/dev.nosync/astro-krocon-de/public/products/flac-commander/` synchronisieren (sofern der Zielpfad
  lokal vorhanden ist), z. B. mit
  `rsync -a --delete --exclude 'build.mjs' --exclude 'README.md' site/ /Users/marckronberg/dev.nosync/astro-krocon-de/public/products/flac-commander/`.
