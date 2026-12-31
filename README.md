# GeoGuessr rank overlay

Show your GeoGuessr rank, rating and last five games on stream. Paste your profile link, pick a look, and add one link to OBS or Streamlabs. The overlay then updates itself while you play.

**Make yours: https://geoguessr-rank-overlay.geoguessr-rank-overlay.workers.dev**

![The Halo, Climb and Classic layouts over a road scene](docs/images/layouts.png)

- **No login.** It only reads your public GeoGuessr profile.
- **One link for good.** Change the look whenever you like and the overlay in OBS follows, without a new link.
- **Transparent background.** It sits on top of your gameplay or camera.

## Set it up

1. Open your profile on geoguessr.com and copy the address.
2. Paste it into the [setup page](https://geoguessr-rank-overlay.geoguessr-rank-overlay.workers.dev).
3. Pick a layout and turn stats on or off.
4. Click **Copy overlay link**.
5. In OBS or Streamlabs, add a **Browser Source**, paste the link, and type in the size for your layout.

| Layout | 1080p canvas | 1440p canvas | 4K canvas |
|---|---|---|---|
| Halo | 750 x 225 | 1000 x 300 | 1500 x 450 |
| Climb | 750 x 300 | 1000 x 400 | 1500 x 600 |
| Classic | 600 x 225 | 800 x 300 | 1200 x 450 |

Leave "Shutdown source when not visible" off so your session keeps counting.

![The setup page, with controls on the left and a live preview on the right](docs/images/setup-page.png)

## Layouts

| Layout | Your last five games are | Good for |
|---|---|---|
| **Halo** | A ring around your avatar, newest at the top | Putting your avatar front and center |
| **Climb** | A line that rises with wins and drops with losses | Showing how the session is going |
| **Classic** | A row of pills, newest on the right | A small corner of the screen |

## Example players

These players and their stats are made up.

![Six example overlays: two Champions, a Master II, a Gold III, a Silver II and a Bronze I](docs/images/example-players.png)

## What you can show

Each of these turns on or off on its own, in every layout. The card shrinks to fit what's left.

![Each of the nine stats shown by itself](docs/images/show-options.png)

"This stream" means your current session. It starts when the overlay first opens, and starts over after 12 hours without a game or when you click **New session**.

Some combinations to try:

![Six smaller overlays with different stats turned on](docs/images/mix-and-match.png)

## Ranks

The rating, border and glow take the color of your rank.

![All 17 rank icons, from Bronze IV to Champion](docs/images/ranks.png)

If GeoGuessr has no current rank for you, you can pick one by hand. If it shows your division but not your rating, the card leaves the rating out.

## Animations

Stats move to their new values over about a second:

- **Rating, session change and win/loss** count up or down.
- **Last five games** slide along as the new result comes in.
- **Rank changes** swap the icon and name and blend to the new color. Ranking up adds a glow and a shine across the card.

To see them, click **Test a win** or **Test a loss** on the setup page, or change **Preview rank**. If your computer is set to reduce motion (on Windows, **Animation effects** turned off), stats change without moving.

## Background

Any amount from 0% to 100%.

![The same card at 0%, 40% and 100% background](docs/images/background.png)

## Text size

From 70% to 120%.

![The same card at 70%, 100% and 120% text size](docs/images/text-size.png)

## Fonts

Choose from 44, or import up to five of your own (.woff2, .woff, .ttf or .otf, up to 2 MB each).

![All 44 fonts, grouped by style](docs/images/fonts.png)

## Good to know

- **Updates:** usually 15 to 60 seconds after a game ends.
- **If GeoGuessr goes down:** the overlay keeps showing your last stats.
- **Editing from another computer:** use **Copy private edit link** on the setup page. Anyone with that link can change your overlay. The overlay link itself is view-only.

## Run it yourself

See [DEVELOPMENT.md](DEVELOPMENT.md).

## Credits

Not affiliated with or endorsed by GeoGuessr. Rank icons and avatars belong to GeoGuessr. Flags are from [flag-icons](https://github.com/lipis/flag-icons) (MIT). Font licenses are in [public/fonts](public/fonts).
