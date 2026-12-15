# Nightgrid

An idle game about lighting up a dark land. Crank a dynamo, connect a hut, a hamlet, villages and cities, and keep supply and demand in balance through day, evening peak and night. Five lands, each with one new mechanic, and a world grid finale on a globe.

Play: https://nightgrid.jorven.de (English and German, PC, tablet and phone, works offline).

## Development

```bash
npm ci
npm run dev        # http://localhost:5173
npm test           # unit and parity tests (TypeScript core against the Python simulation)
npm run build
npm run e2e        # Playwright on PC, tablet and phone sizes (WEBKIT=1 adds iPhone and iPad)
```

`?lang=de|en` picks the language, `?test=1` exposes `window.__ng` for tests (autoplay, catch-up, world grid).

## Structure

- `src/core` – economy and rules, no DOM (port of `sim/wirtschaft.py`, `sim/mechaniken.py`, `sim/weltnetz.py`)
- `src/render` – WebGL2 map renderer (tone map, light field, 4x4 Bayer dither), Canvas 2D fallback
- `src/ui` – HUD, buy list, dialogs, world grid screen
- `sim/` – Python simulations the numbers come from; `test/parity` checks the TypeScript core against their traces

## Deploy

Static assets only, served by the Cloudflare Worker `jorven-nightgrid` (`wrangler.jsonc`). Cloudflare Workers Builds deploys every push to `main` (build command `npm test && npm run build`, deploy command `npx wrangler deploy`). GitHub CI runs the browser tests on pull requests.

## Credits

Code under the MIT license. Fonts: Instrument Serif, Inter Tight, IBM Plex Mono (SIL Open Font License 1.1, see `public/fonts/OFL.txt`).
