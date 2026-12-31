# Development

`BUILD.md` is the original design guide.

## Test it on your computer

Needs Node 22 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:8787, paste your profile link, and copy the overlay link into an OBS Browser Source. That link works in OBS on the same computer while `npm run dev` is running.

| Layout | Width x height on a 1080p canvas |
|---|---|
| Halo | 750 x 225 |
| Climb | 750 x 300 |
| Classic | 600 x 225 |

Leave "Shutdown source when not visible" off so the session keeps counting.

`npm test` runs the type checks and all tests.

## Deploy

The live site runs on Cloudflare Workers at https://geoguessr-rank-overlay.geoguessr-rank-overlay.workers.dev. After a change:

```bash
npm test
npm run deploy
```

To run your own copy, first run `npx wrangler login`, then `npx wrangler d1 create overlays` and `npx wrangler kv namespace create FONTS`. Put the two IDs they print into `wrangler.jsonc`, then run `npm run deploy`.

## Before you share it publicly

Rank icons and avatars are GeoGuessr's artwork. Ask GeoGuessr for permission first, or replace the images in `public/ranks`.

## Where things are

| Path | What it does |
|---|---|
| `src/client/cards.ts`, `cards.css` | The three layouts |
| `src/client/setup.ts` | Setup page |
| `src/client/overlay.ts` | The page OBS loads |
| `src/client/session.ts` | Session change, win/loss and last five games |
| `src/client/animate.ts` | Motion when stats change, on the overlay and in the setup preview |
| `src/server/` | API, GeoGuessr reading, fonts |
| `src/shared/types.ts` | Data shapes used by both sides |
| `reference/` | Original prototype and screenshots |

## How it differs from BUILD.md

- The rank helper (section 10) isn't built. Players without a public rank can pick one by hand.
- GeoGuessr data is cached in the database, so the last good stats survive an outage.
- If GeoGuessr gives a division but no rating, the card shows the rank and leaves out the rating and session change.
- Every stat animates when it changes, over about a second, not just the last five games.
