# TCG Stream Kit

A scoreboard for a store's stream table: Riftbound, Flesh and Blood, Magic: The Gathering and Duel Masters. One laptop runs the server, phones on the same Wi-Fi change the score, and the OBS overlay updates instantly.

A community project, free and noncommercial. Works on Windows and macOS.

## Getting started

1. Install [Node.js LTS](https://nodejs.org) (22.18 or newer).
2. Download this repo with **Code > Download ZIP** and extract it, or use `git clone`.
3. Double-click **Start (Windows).bat** or **Start (Mac).command**.

The first start needs internet and a few minutes to set up the app and the cards. The operator page then opens by itself. Keep the terminal window open during the stream.

From a terminal: `npm install`, `npm run build`, `npm run cards -- --images`, then `npm start`.

The terminal shows the addresses and the operator PIN.

- `/control`: operator page (PIN).
- `/score/riftbound`, `/score/fab`, `/score/mtg`, `/score/duel-masters`: score on phones, no sign-in.
- `/overlay`: everything for OBS. Use `/overlay/scoreboard` and `/overlay/spotlight` for separate sources.

`npm run obs` builds the OBS scenes for you. Full steps: [docs/obs-guide.md](docs/obs-guide.md).

## Formats

- **Riftbound:** 1v1 Match, 1v1 Duel, Sealed, Draft, 2v2, Skirmish, War.
- **Flesh and Blood:** Classic Constructed, Living Legend, Silver Age, Blitz, Commoner, Sealed, Draft, Ultimate Pit Fight, Round the Table.
- **Magic:** Standard, Commander/EDH, Booster Draft, Sealed, Pick-Two Draft, Pioneer, Modern, Legacy, Vintage, Pauper, Duel Commander, Commander Limited, Brawl, Oathbreaker, Two-Headed Giant, Planechase, Conspiracy.
- **Duel Masters:** Original, Advance, 2 Block, Hall of Fame Zero, Duel Party.

The format sets the number of players, starting score and number of games. The operator can still change every number.

Each player can have a main card on the overlay: a legend, hero, commander or partner. Magic and Duel Masters formats without one have a **Key card** slot that accepts any card.

## Low-end laptops

The server uses about 100 MB of RAM and almost no CPU while the score is idle. OBS is usually the heavy part, so:

- Use one Browser source (`/overlay`), not two.
- Set the Browser source FPS to 30.
- Open the operator page on a phone or tablet, and close the browser on the laptop.

## Legends without a background (optional)

```bash
uv run --python 3.12 --with "rembg[cpu]" scripts/cutout-legends.py
```

This needs [uv](https://docs.astral.sh/uv/), about 10 minutes and a reasonably powerful computer. For the store laptop, run it on another computer and copy the `data/legends` folder. Without this step the overlay shows the normal legend card. Replace any untidy result with **Replace image** on the operator page.

Card images are not included in this repo; each user downloads them from the original sources.

## Good to know

- Anyone on the same Wi-Fi can change the score. Use a Wi-Fi network just for staff and players if needed; the operator can correct the numbers in `/control`.
- The PIN and scores travel over plain HTTP. Do not open this port to the internet.
- When a new set is released: run `npm run cards -- --images` again, then the background script, then restart the server.
- The PIN is stored in `data/config.json`. Delete that file to get a new PIN.
- Scoring works without internet. Card images that were never opened and new MTG searches need internet.

## Development

`npm test` checks the rules and the server. `npm run e2e` tests through Google Chrome. `npm run typecheck` checks types.

## Copyright and identity

**TCG Stream Kit** © 2026 KevinC76. Created and maintained by [KevinC76](https://github.com/KevinC76).

The name "TCG Stream Kit" is the identity of this project. You may make derivatives under the license, keeping the copyright notice, but do not use a name that suggests yours is this official project.

## License

The code is licensed under [MIT](LICENSE). The license does not cover game names, data, images or card artwork, which remain the property of their owners.

## Data sources and rights

Riot's official gallery and Riftcodex (Riftbound), the-fab-cube including its branches for new sets (Flesh and Blood), Scryfall (MTG), and the Duel Masters Wiki through dabu/duelmasters-cockatrice (Duel Masters). Card back images: Riftbound-TTS, Talishar, Scryfall and Wikipedia.

TCG Stream Kit was created under Riot Games' "Legal Jibber Jabber" policy using assets owned by Riot Games. Riot Games does not endorse or sponsor this project.

Riot's policy limits use to noncommercial projects. Read <https://www.riotgames.com/en/legal> and <https://developer.riotgames.com/policies/riftbound> before making a derivative of this project.
