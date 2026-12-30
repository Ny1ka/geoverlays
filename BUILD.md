# GeoGuessr rank overlay: build guide

This guide takes the prototype in this folder and turns it into a live web app. A streamer opens the site, pastes their GeoGuessr profile link, picks a look, and copies one link into OBS or Streamlabs. The overlay then keeps itself up to date.

You can hand this whole folder to Claude Code. There is a starter prompt at the end.

## 1. What's in this folder

| Path | What it is |
|---|---|
| `prototype/index.html` | The setup page. Double-click to open it. Everything works, with sample stats |
| `prototype/overlay.html` | The overlay itself, on a transparent background |
| `prototype/cards.js`, `cards.css` | The three layouts. **This is the finished design. Keep it as is** |
| `prototype/assets/` | All 17 rank icons, every country flag, the Geist font and a sample avatar |
| `data/ranks.json` | Rank order, names, colors, icon files and the original icon addresses |
| `data/fonts.json` | 44 fonts for the font picker |
| `screenshots/` | How each layout should look |

The prototype is tested: all 512 on/off combinations in all three layouts, with 0, 1 and 5 recent games, have no missing, overlapping or spilling items. The overlay was also tested at every size in section 14 with every stat on and a 25-character name, and nothing was cut off.

## 2. Do this first: check your own rank data (2 minutes)

GeoGuessr has no official public API. The app reads the same addresses that GeoGuessr's own site uses, so they can change without notice. This is what was found on 29 December 2026.

**Works without logging in**

| Address | Gives you |
|---|---|
| `/api/v4/ranked-system/progress/{id}` | `divisionName`, `rating`, `tier`, `winStreak`, and `latestGames` (up to 10 true/false results, newest first) |
| `/api/v3/profiles/profile/{id}` | `user.nick`, `user.countryCode`, `user.fullBodyPin` (current avatar), and `extendedStats.duelsTotal.numGamesPlayed` and `.numWins` for ranked duels |
| `/api/v4/ranked-system/peak-rating/{id}` | Best rating ever |

So one profile link gives you everything the overlay shows. For one ranked player, all of it was compared with their GeoGuessr profile page, and the division, rating, best rating, game count and win rate matched.

**Two traps**

- **`rating` can be `null`.** Several players checked had no rating or division here. They most likely have no current rank, but that isn't confirmed.
- **Don't use `user.competitive.rating`.** On the player checked, that number was their **team** duels rating.

**What to do.** Find your ID in your profile link (`geoguessr.com/user/THIS_PART`), then open this in your browser. You don't need to log in:

```
https://www.geoguessr.com/api/v4/ranked-system/progress/YOUR_ID
```

- [ ] `rating` matches the "Current rating" under Ranked Duels on your profile
- [ ] `divisionName` matches a `name` in `data/ranks.json`, such as `Gold II`. Only a Champion was seen with a rating, so check how your division is written
- [ ] After you play one ranked duel, the new result is first in `latestGames`, and `numGamesPlayed` goes up by one

**If your rating is `null` but you do have a rank:** GeoGuessr's site code also has a newer ranked system at `/api/v4/ranked-v2/`, which needs a login. Use the helper script in section 10. If your rating shows up, skip section 10 completely.

## 3. Before you share it with other streamers

- **Rank icons and avatars are GeoGuessr's artwork.** Their terms restrict copying graphics from the service. Ask GeoGuessr for permission before you launch it publicly. If they say no, swap in your own rank badges.
- **Never collect anyone's GeoGuessr password or login cookie.** Their terms say login details must not be shared with third parties. The design below doesn't need them.
- **Never read round or location data.** The app may only read profile and rank information. Outside tools that help during a game count as cheating.
- **Go easy on requests.** GeoGuessr's site stopped returning data for a short while after a burst of quick requests during testing.

Useful pages: [Terms](https://www.geoguessr.com/terms), [Community rules](https://www.geoguessr.com/community-rules).

## 4. How it works

```
Setup page ──saves settings──▶ Your server ◀──every 15-60 s── Overlay in OBS
                                    │
                                    │ public profile and rank data
                                    ▼
                              geoguessr.com
```

1. The streamer pastes their profile link. Nobody logs in to anything.
2. Your server fetches their public data, because GeoGuessr doesn't let other websites read it directly from a browser.
3. The overlay asks your server for updates and redraws when something changes.
4. If a player's rating comes back `null`, show "Unranked" or let them pick a rank and type a rating on the setup page. The helper script in section 10 is the last resort.

**Stack:** Cloudflare Workers, Vite and plain TypeScript. One project holds the site and the server, and it all fits the free plan to start:

| Need | Use | Free limit per day |
|---|---|---|
| Site files | Workers static assets | Unlimited |
| Server requests | Workers | 100,000 |
| Overlays and settings | D1 database | 5 million rows read, 100,000 written |
| Imported fonts | KV storage | 1,000 writes, 1 GB stored in total |

One overlay polling every 15 seconds for a 4-hour stream uses about 960 requests, so the free plan covers roughly 100 streams that long each day.

```
geoguessr-rank-overlay/
  wrangler.jsonc
  migrations/0001_start.sql
  public/ranks/  public/flags/  public/fonts/
  src/
    client/index.html  setup.ts  setup.css
    client/overlay.html  overlay.ts
    client/cards.ts  cards.css
    client/session.ts  fonts.ts
    server/index.ts  geoguessr.ts  overlays.ts  fonts.ts
    shared/types.ts  ranks.ts
  helper/rank-helper.user.js
  test/
```

## 5. Data shapes

`cards.js` already expects this player object, so keep the names:

```ts
type Player = {
  name: string;
  countryCode: string;
  avatarUrl: string;
  avatarIsFullBody: boolean;
  rankName: string;
  rating: number | string;
  sessionChange: number;
  wins: number;
  losses: number;
  recentGames: boolean[];
};

type Settings = {
  layout: 'halo' | 'climb' | 'classic';
  background: number;
  show: Record<'avatar' | 'name' | 'country' | 'rankIcon' | 'rankName' | 'rating' | 'session' | 'record' | 'recent', boolean>;
  font: { source: 'library' | 'imported'; id: string };
  manualRank: { rankName: string; rating: number } | null;
};
```

`background` is 0 to 1. `recentGames` runs oldest to newest, so the latest game is last.

Use the highest-priority rank you have: public data first, then the helper, then the manual rank.

## 6. Database

```sql
CREATE TABLE overlays (
  id TEXT PRIMARY KEY,
  edit_key_hash TEXT NOT NULL,
  rank_key_hash TEXT NOT NULL,
  geoguessr_id TEXT NOT NULL,
  settings TEXT NOT NULL,
  session_id TEXT NOT NULL,
  rank TEXT,
  rank_updated_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE fonts (
  id TEXT PRIMARY KEY,
  overlay_id TEXT NOT NULL REFERENCES overlays(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  format TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX fonts_by_overlay ON fonts(overlay_id);
```

There are no user accounts. Creating an overlay makes three random values:

- **Overlay ID:** goes in the OBS link. Anyone with it can only look.
- **Edit key:** lets the owner change settings. Keep it in the setup page's local storage and offer a "Copy private edit link" button. Put it after a `#` in that link so it never reaches server logs.
- **Rank key:** lets the helper update the rank and nothing else. Only needed for section 10.

Generate each with `crypto.getRandomValues` (at least 16 bytes) and store only SHA-256 hashes of the two keys.

## 7. Server addresses

| Method and path | Key | Does |
|---|---|---|
| `POST /api/overlays` | none | Takes a profile link and returns the ID and both keys |
| `GET /api/overlays/:id/state` | none | Returns settings, session ID, player data and `nextPollSeconds` |
| `PATCH /api/overlays/:id` | edit | Saves settings. Check every field against the allowed values |
| `POST /api/overlays/:id/session` | edit | Starts a new session by making a new `session_id` |
| `PUT /api/overlays/:id/rank` | rank | Saves the rank sent by the helper. Only build this if you need section 10 |
| `POST /api/overlays/:id/fonts` | edit | Imports a font |
| `DELETE /api/overlays/:id/fonts/:fontId` | edit | Deletes an imported font |
| `GET /fonts/:fontId` | none | Serves an imported font |

Because settings live on the server, the OBS link never changes. Changing the layout on the setup page updates the stream within one poll.

Send keys as `Authorization: Bearer <key>`. Limit overlay creation and font uploads per IP address with Cloudflare's rate limiting.

## 8. Reading GeoGuessr's public data

**Profile link.** Accept a full link or a bare ID, and take only the 24-character ID. Never fetch an address the user typed.

**Avatar.** Use `fullBodyPin` and crop to the head. Don't use `pin.url`: for some players it's a real photo they uploaded instead of their avatar. The crop is already in `cards.css` as `.avatar.full-body`, and was checked against several hats and heads. Fall back to `pin.url` with `avatarIsFullBody: false` if `fullBodyPin` is missing. Fetch the profile again on every poll so a new outfit shows up during the stream.

**Flag.** `countryCode` matches the flag file names. Show the full 4:3 flag and never crop it to a circle.

```js public-data
const GEOGUESSR = 'https://www.geoguessr.com';

function readProfileId(input) {
  const match = String(input).trim().match(/^(?:(?:https?:\/\/)?(?:www\.)?geoguessr\.com\/(?:[a-z-]+\/)?user\/)?([0-9a-f]{24})(?:[/?#].*)?$/i);
  return match ? match[1].toLowerCase() : null;
}

function buildPublicPlayer(profile, progress) {
  const user = profile.user;
  const duels = profile.extendedStats?.duelsTotal ?? {};
  const avatarIsFullBody = /^pin\/[0-9a-f]+\.png$/.test(user.fullBodyPin ?? '');
  const avatarPath = avatarIsFullBody ? user.fullBodyPin : user.pin?.url;
  return {
    name: user.nick,
    countryCode: user.countryCode,
    avatarUrl: avatarPath ? `${GEOGUESSR}/images/resize:fit:512:512/gravity:ce/plain/${avatarPath}` : '',
    avatarIsFullBody,
    rank: progress.rating == null ? null : { rankName: progress.divisionName, rating: progress.rating },
    gamesPlayed: duels.numGamesPlayed ?? 0,
    gamesWon: duels.numWins ?? 0,
    latestGames: (progress.latestGames ?? []).slice(0, 5).reverse(),
  };
}
```

**Caching and polling.** Cache each player's data for 10 seconds, so several overlays for one player cause one fetch. Set `nextPollSeconds` to 15 for 30 minutes after a game finishes, 60 otherwise, and 300 after 4 hours with no games. If GeoGuessr returns an error or a web page instead of JSON, keep the last good data, wait 60 seconds, and double the wait each time up to 10 minutes.

**Never blank the stream.** If a fetch fails, the overlay keeps showing the last good card. Errors belong on the setup page.

## 9. Session change, win/loss and last five games

The session change is the current rating minus the rating when the session started. If you use the helper and the newer system gives you a division and points instead, `ratingTotal` turns them into one number so moving up a division still counts as progress. `order` comes from `data/ranks.json`, where Bronze IV is 0 and Champion is 16.

Keep the session in the overlay's local storage. It then survives an OBS crash. Start a new one when the server's `session_id` changes or after 12 hours without a game.

```js session
const TWELVE_HOURS = 12 * 60 * 60 * 1000;

function ratingTotal(rank) {
  if (!rank) return null;
  return rank.order === undefined ? rank.rating : rank.order * 100 + rank.points;
}

function updateSession(saved, sessionId, snapshot, now) {
  const total = ratingTotal(snapshot.rank);
  const isExpired = saved && now - saved.lastGameAt > TWELVE_HOURS;
  if (!saved || saved.sessionId !== sessionId || isExpired) {
    return {
      sessionId,
      startGames: snapshot.gamesPlayed,
      startWins: snapshot.gamesWon,
      startTotal: total,
      games: snapshot.gamesPlayed,
      wins: snapshot.gamesWon,
      latestGames: snapshot.latestGames,
      recentGames: snapshot.latestGames,
      listIsAhead: false,
      lastGameAt: now,
    };
  }

  const newGames = Math.max(0, snapshot.gamesPlayed - saved.games);
  const newWins = Math.min(newGames, Math.max(0, snapshot.gamesWon - saved.wins));
  const listChanged = JSON.stringify(snapshot.latestGames) !== JSON.stringify(saved.latestGames);
  const newResults = [...Array(newGames - newWins).fill(false), ...Array(newWins).fill(true)];
  return {
    ...saved,
    startTotal: saved.startTotal ?? total,
    games: Math.max(saved.games, snapshot.gamesPlayed),
    wins: Math.max(saved.wins, snapshot.gamesWon),
    latestGames: snapshot.latestGames,
    recentGames: listChanged || saved.listIsAhead ? snapshot.latestGames : [...saved.recentGames, ...newResults].slice(-5),
    listIsAhead: newGames === 0 && (saved.listIsAhead || listChanged),
    lastGameAt: newGames > 0 ? now : saved.lastGameAt,
  };
}

function sessionStats(session, rank) {
  const wins = session.wins - session.startWins;
  const total = ratingTotal(rank);
  return {
    wins,
    losses: session.games - session.startGames - wins,
    sessionChange: total === null || session.startTotal === null ? 0 : total - session.startTotal,
    recentGames: session.recentGames,
  };
}
```

`latestGames` gives the true order when GeoGuessr updates it. If only the game counts move, the code works out each result from those. A single new game is always exact. If two games finish between checks, their order is a guess.

"New session" resets the session change and win/loss. The last five games stay, because they're the last five ranked games and not the last five of the stream.

## 10. Rank helper (skip this unless your rating was null)

This runs in the streamer's own browser through a userscript manager such as Tampermonkey. It reads their own rank and sends only that. The setup page should fill in `SITE`, `OVERLAY_ID` and `RANK_KEY`, and offer it as a one-click install.

The field names here come from GeoGuessr's site code and haven't been checked against a real response. To see yours, log in to geoguessr.com, open the developer console, and run `await (await fetch('/api/v4/ranked-v2/me')).json()`. Then change `readRank` to match.

```js rank-helper
// ==UserScript==
// @name         GeoGuessr rank overlay helper
// @match        https://www.geoguessr.com/*
// @grant        GM_xmlhttpRequest
// @connect      YOUR-SITE.example
// @noframes
// ==/UserScript==

const SITE = 'https://YOUR-SITE.example';
const OVERLAY_ID = 'OVERLAY_ID';
const RANK_KEY = 'RANK_KEY';
let lastSent = '';

function readRank(response) {
  if (response.divisionId) return { divisionId: response.divisionId, points: response.points ?? 0 };
  if (response.divisionName) return { divisionName: response.divisionName, rating: response.rating ?? 0 };
  return null;
}

async function sendRank() {
  let rank = null;
  for (const path of ['/api/v4/ranked-v2/me', '/api/v4/ranked-system/me']) {
    const response = await fetch(path);
    if (!response.ok) continue;
    rank = readRank(await response.json());
    if (rank) break;
  }
  const body = JSON.stringify(rank);
  if (!rank || body === lastSent) return;
  GM_xmlhttpRequest({
    method: 'PUT',
    url: `${SITE}/api/overlays/${OVERLAY_ID}/rank`,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RANK_KEY}` },
    data: body,
    onload: (result) => {
      if (result.status === 200) lastSent = body;
    },
  });
}

sendRank().catch(() => {});
setInterval(() => sendRank().catch(() => {}), 30000);
```

On the server, accept only a known `divisionId` or `divisionName` and a sensible number, and reject everything else. Convert it to `rankName`, `order` and `points` using `data/ranks.json`. On the setup page, show "Rank updated 20 seconds ago" so people can tell the helper is working.

## 11. Setup page

Start from `prototype/index.html` and add:

1. **Profile link** that works. Show the player's avatar and name once found, and "We couldn't find that profile" if not.
2. **Rank:** filled in automatically. If GeoGuessr has no rating for them, offer "Pick my rank".
3. **Font picker** (section 12).
4. **Copy overlay link**, pointing to `/overlay?id=...`.
5. **New session** button connected to the server.
6. Automatic saving half a second after a change, with a small "Saved" note.

The **"?" button** ("What size do I make my overlay?") is already built. Keep it under Copy overlay link, and keep its numbers in sync with section 14.

Keep "Preview rank", "Test a win" and "Test a loss" for the preview only. They must never touch the live overlay.

## 12. Fonts

Two ways to change the overlay's text. The setup page itself stays in Geist.

### Font library

Offer all 44 fonts in `data/fonts.json`, grouped by its `category`, with a search box. Show each name in its own font. Geist is the default.

- Install them from the `@fontsource` packages listed in the file and serve them from your own site. All were confirmed to exist. Copy each package's license file too.
- Load only the font being used, plus previews as they scroll into view.
- Use the `weight` in the file as the heavy weight. For fonts with one weight, use it everywhere. Turn off fake bold with `font-synthesis: none`, which `cards.css` already does.

### Import font

- Accept `.woff2`, `.woff`, `.ttf` and `.otf`, up to 2 MB, and up to 5 fonts per overlay.
- Preview it before uploading, using the browser's `FontFace`.
- Ask the user to tick "I have the right to use this font on my stream."
- Let them rename and delete imported fonts. Deleting one that's in use switches the overlay back to Geist.
- **The font has to be uploaded, not just kept in their browser.** OBS is a separate browser and can't see fonts loaded on the setup page.

On the server, check what the file really is and ignore its name:

```js font-check
function detectFontFormat(bytes) {
  const signature = [...bytes.slice(0, 4)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return {
    '774f4632': 'woff2',
    '774f4646': 'woff',
    '00010000': 'truetype',
    '74727565': 'truetype',
    '4f54544f': 'opentype',
  }[signature] ?? null;
}
```

Store the file in KV under a random ID. Serve it from `/fonts/:fontId` with the matching `Content-Type`, `X-Content-Type-Options: nosniff` and `Cache-Control: public, max-age=31536000, immutable`. Never put the original file name into a page or stylesheet without escaping it.

### Applying a font

```js apply-font
async function applyFont(card, { url, weight }) {
  const family = 'Overlay font';
  const face = new FontFace(family, `url(${JSON.stringify(url)})`);
  await face.load();
  for (const previous of [...document.fonts]) {
    if (previous.family.replaceAll('"', '') === family) document.fonts.delete(previous);
  }
  document.fonts.add(face);
  card.style.setProperty('--overlay-font', `"${family}"`);
  card.style.setProperty('--overlay-weight', weight);
  card.style.setProperty('--overlay-weight-soft', Math.min(weight, 700));
}
```

`cards.css` already uses those three variables. Wait for the font to load before switching, so the stream never flashes the wrong one. If it fails, stay on Geist.

**Very wide fonts** such as Press Start 2P make the cards much wider. Add a "Text size" slider from 70% to 120%, and start wide fonts lower. Missing letters fall back to Geist on their own.

## 13. Design rules to keep

- **Halo:** the card is a rounded rectangle, **not a pill**. Only the ring is round. The latest game sits at the top of the ring with a white outline. Older games run back around it and fade. The flag sits by the name, or on the avatar if the name is off.
- **Climb:** the graph fills its row, so it stays centered with only the avatar, name and country on. The rank icon always sits to its left.
- **Classic:** the five pills line up with both edges of the text above them. The latest is on the right.
- **The rating** is always the same color as the rank, in all three layouts.
- **Wins** are green and thick. **Losses** are coral and thin, so color isn't the only clue.
- **Background at 0%** must leave no border, glow or tint. `renderCard` scales all three with the slider.
- **Don't use `backdrop-filter`.** A browser source can't blur the game behind it.
- **Never use blank space for something that's turned off.** The card shrinks to fit.
- **Escape every name.** `escapeHtml` in `cards.js` does this. Keep it.

When data changes, move the ring by one step or draw the new line segment over about 400 ms. Skip that for people with reduced motion turned on.

## 14. OBS and Streamlabs sizes

The setup page has a **"?"** button, "What size do I make my overlay?", that shows this table and highlights the chosen layout. The canvas is the Base (Canvas) Resolution in OBS under Settings, then Video. Most people use 1920 x 1080.

| Layout | 1080p canvas | 1440p canvas | 4K canvas |
|---|---|---|---|
| Halo | **750 x 225** | 1000 x 300 | 1500 x 450 |
| Climb | **750 x 300** | 1000 x 400 | 1500 x 600 |
| Classic | **600 x 225** | 800 x 300 | 1200 x 450 |

**Setting it up**

1. Add a **Browser Source** and paste the overlay link.
2. Type in the width and height from the table.
3. Leave the Custom CSS box as it is. The page is already transparent.
4. Turn **off** "Shutdown source when not visible" so the session keeps counting.

**Want it bigger?** Raise both numbers by the same amount, such as 1.5 times each. Dragging the corners outward stretches the picture and makes it blurry. Dragging it smaller is fine.

**Why these sizes work**

- They leave room for the fullest version of each layout: every stat on, a long username, a 4-digit rating, a 3-digit session change and a 3-digit win/loss. The card is usually smaller, and the rest of the source is transparent.
- The overlay page scales itself to fill the source, so a bigger source draws sharper text instead of stretching it. This is `fitToSource` in `overlay.html`. Keep it.
- It scales to the fullest size in `FULL_SIZES` (`cards.js`), not the current card. That way the overlay doesn't change size when a rating goes from 999 to 1,000.
- If a wide imported font makes the card larger than that, it shrinks to fit instead of getting cut off. Run `fitToSource` again after each data update and after the font loads.

If you change a layout, measure its fullest version again, add 20 px on every side for the glow, and update `FULL_SIZES`.

## 15. Build order

Finish and check each step before the next.

| Step | Done when |
|---|---|
| 1. Check rank data (section 2) | Your rating shows up at the public address |
| 2. Move the prototype into Vite and TypeScript | It looks identical to `screenshots/` |
| 3. Public data | Your real name, avatar, flag, rank, rating and last five games show up |
| 4. Overlays and saving | Changing the layout updates an open overlay without a new link |
| 5. Sessions | One real duel changes win/loss and the last five correctly |
| 6. Manual rank, plus the helper only if needed | A player with no public rating can still use the overlay |
| 7. Font library | Every font shows in all three layouts without spilling |
| 8. Import font | An imported font shows up inside OBS, not only in your browser |
| 9. Launch | Permission, rate limits and error handling are sorted |

## 16. Run and publish

```bash
npm create cloudflare@latest geoguessr-rank-overlay
npx wrangler d1 create overlays
npx wrangler kv namespace create FONTS
npx wrangler d1 migrations apply overlays --local
npm run dev
```

Add the database and KV details that Wrangler prints to `wrangler.jsonc`, as `DB` and `FONTS`. To publish:

```bash
npx wrangler d1 migrations apply overlays --remote
npx wrangler deploy
```

## 17. Test checklist

- [ ] All 512 on/off combinations in all three layouts with 0, 1 and 5 games
- [ ] Every size in section 14 with every stat on, in OBS, checking for sharp text and nothing cut off
- [ ] Background at 0% over light and dark gameplay
- [ ] A 25-character username, and one containing `<img src=x onerror=alert(1)>`
- [ ] A country without a flag file, and a player with no avatar
- [ ] An unranked player, and one still in placement games
- [ ] Moving up and down a division, and reaching Champion
- [ ] Two games finishing between checks
- [ ] GeoGuessr being down, slow, or returning a web page instead of data
- [ ] OBS closed and reopened mid-session
- [ ] A renamed `.exe` and a 10 MB file sent to Import font
- [ ] An overlay ID used to try to change settings, which must fail
- [ ] Current OBS and Streamlabs, since their built-in browsers can be older than Chrome

## 18. Starter prompt for Claude Code

> Read BUILD.md, then open prototype/index.html to see the finished design. Build the app step by step in the order in section 15, and stop after each step so I can check it. Keep the design in cards.js and cards.css exactly as it is. Use clear variable names, no code comments, and keep logic inline instead of splitting it into tiny helper functions. Begin with section 2: tell me what to run, then wait for me to paste the result. Don't guess GeoGuessr's field names.

## Credits

Country flags: [flag-icons](https://github.com/lipis/flag-icons), MIT license. Geist: SIL Open Font License. Rank icons and avatars belong to GeoGuessr. This project isn't affiliated with or endorsed by GeoGuessr.
