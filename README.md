# TCG Stream Kit

A scoreboard for a store's stream table: Riftbound, Flesh and Blood, Magic: The Gathering, Duel Masters, Pokémon, One Piece, Gundam, Marvel Hero Rush, Disney Lorcana and Yu-Gi-Oh!. One laptop runs the server, phones on the same Wi-Fi change the score, and the OBS overlay updates instantly.

A community project, free and noncommercial. Works on Windows and macOS.

![The stream screen: table camera at the top left, player names and scores below it, the played card and store logos on the right](docs/images/overlay-match.jpg)

*What viewers see. The green area is where your table camera goes.*

## Step by step: from download to OBS

You do not need to know programming. Follow the parts in order. Parts 1 to 3 are only needed once.

### Part 1. Install two free programs

1. **Node.js** runs the scoreboard. Open [nodejs.org](https://nodejs.org), download the **LTS** version, open the file and keep clicking **Next** or **Continue** until it is finished. Do this too if Node.js is already on the computer: versions 26.0 to 26.15.0 have a security hole, and the scoreboard refuses to start on them.
2. **OBS Studio** sends the video. Open [obsproject.com](https://obsproject.com), download it for your computer and install it the same way. Use version 33.0 or newer: older ones show web pages with a browser from 2024 that has known holes.

### Part 2. Download and start the scoreboard

1. At the top of this page, click the green **Code** button, then **Download ZIP**. Only download it here, from `github.com/KevinC76/TCG-stream-kit`: a copy from a chat or another site could have been changed.
2. Extract the ZIP. On Windows, right-click it and choose **Extract All**. On a Mac, double-click it.
3. Open the extracted folder and double-click:
   - Windows: **Start (Windows).bat**
   - Mac: **Start (Mac).command**
4. Wait. The first time takes a few minutes and needs internet, because it downloads the cards.
5. A text window shows a **PIN**, and the operator page opens in your browser. Type the PIN there.

**Do not close the text window.** Closing it turns the scoreboard off.

![The operator page with player names, points, cards, format and logos](docs/images/operator.jpg)

*The operator page. Here you choose the game, names, cards and logos.*

> **Is your computer blocking the file?**
> Only go on if the file came from `github.com/KevinC76/TCG-stream-kit`.
> - Windows: click **More info**, then **Run anyway**. If Windows asks about network access for Node.js, click **Allow**.
> - Mac: open **System Settings** > **Privacy & Security**, scroll down and click **Open Anyway**.

### Part 3. Connect it to OBS

1. Plug in the camera that points at the table.
2. Open OBS. If it shows a setup wizard, you can cancel it.
3. In the menu at the top, click **Tools**, then **WebSocket Server Settings**.
4. Check **Enable WebSocket server**, click **Apply**, then **OK**. This lets the scoreboard talk to OBS.
5. On the operator page, click **Stream**, then **Send to OBS**.
6. **Mac only:** the first time, the page asks you to add one **Browser** source in OBS yourself. Follow the steps in the box, then click **I added it**.
7. Choose the **Table camera** and click **Send to OBS** again. If the computer asks whether OBS may use the camera, click **Allow**.

OBS now has these scenes, in the **Scenes** box at the bottom left:

| Scene | When to use it |
| --- | --- |
| **TCG Caster** | The people who comment on the match, with one or two cameras |
| **TCG Waiting Screen** | Before and between matches |
| **TCG Match** | Two players, or two teams |
| **TCG Match (3-4 players)** | Commander and other games with 3 or 4 separate players |
| **TCG Metagame** | How many players brought each deck, from the **Metagame** view |
| **TCG Top Cut** | The bracket, from the **Top cut** view |

Click a scene to show it, in OBS or on the operator page. If the button does not work, double-click **Connect OBS (Windows).bat** or **Connect OBS (Mac).command** in the scoreboard folder: it makes the same scenes.

![The stream screen for four players, with the camera between the top and bottom player bars](docs/images/overlay-commander.jpg)

*TCG Match (3-4 players), here with Commander.*

### Part 4. Connect the players' phones

1. Connect the phones to the **same Wi-Fi** as the computer.
2. On the operator page, find **Addresses** and type the address for your game into the phone's browser. It looks like `http://192.168.1.10:3000/score/fab`.
3. Tap **+** on the phone. The number in OBS changes right away.

![The score page on three phones: Riftbound, Flesh and Blood, and four-player Commander](docs/images/phones.jpg)

*The score page on a phone. Players do not need to sign in.*

### Part 5. Go live

1. In OBS, open **Settings** > **Stream** and sign in to YouTube, Twitch or another service. This is needed once.
2. Check that the microphone bar moves in the **Audio Mixer** box.
3. Click **TCG Match**. On the operator page, find **Waiting screen** and click **Show waiting screen**.
4. In OBS, click **Start Streaming**.
5. When the match begins, click **Back to the match** on the operator page. OBS stays on the same scene, so the person at OBS only has to look after the camera.

### The look of the stream

On the operator page, press **Stream** in the top bar. There you:

- switch between the match, the casters, the waiting screen, the metagame and the top cut,
- pick one of four layouts: **Right column**, **Full camera**, **Two sides** or **Player cameras**,
- show or hide the timer, card, logos, round wins and event name,
- type the names of one or two casters,
- choose the background: the look of your game, a colour, a gradient or your own picture.

A new layout or another camera needs **Send to OBS**. Everything else shows right away. [Every page, explained](docs/pages.md#stream-view) has the details.

### Metagame and top cut

For tournaments, the operator page has two more views:

- **Metagame:** choose an Excel or CSV file, or paste a list, and viewers see how many players brought each deck. The names of the players stay in your browser.
- **Top cut:** type, paste or load 2 to 32 players and press the winner of each match. **Play on the table** fills in the names and the round on the scoreboard.

![A bracket of eight players on stream](docs/images/top-cut.jpg)

[Every page, explained](docs/pages.md#metagame-view) shows each step, and [Tournament files](docs/tournament-files.md) has examples to fill in.

### The waiting screen

![The waiting screen: both heroes with player names, round and round wins](docs/images/waiting.jpg)

It shows each player's hero, name, game wins and round wins, plus the event, round and your logos. The operator page controls all of it. Pick a headline such as **Starting soon** or **Be right back**, or type your own.

Card art moves by itself, for every game, so you do not need any video. **The app does not include hero videos.** If you have your own, from a game's official site for example, you can use them instead. They stay on your computer.

1. On the operator page, choose the hero for a player.
2. Under **Waiting screen**, click **Add video**, then either:
   - click **Upload a video** and pick a file from the computer you are using, or
   - pick a file from **your video folder**. This is `data/videos` in the scoreboard folder. Copy as many videos there as you like.
3. If the hero is not in the middle, move the **Hero position in the video** slider.

The video stays linked to that hero, so you only do this once. Use MP4 or WebM, up to 200 MB each, about 1920 pixels wide; larger ones can stutter on an older laptop. The sound is not played. Check the game publisher's rules before you use their videos on a stream.

### Every time you stream

1. Double-click **Start** and leave the text window open.
2. Open OBS.
3. Click the scene you need, then **Start Streaming**.

### Something is not working?

| Problem | What to do |
| --- | --- |
| The scoreboard is empty in OBS | Check that the **Start** window is open. Then, in OBS, right-click **TCG Overlay** > **Properties** > **Refresh cache of current page**. |
| "Could not connect to OBS" | Check that OBS is open, then repeat steps 3 to 5 in Part 3. |
| The camera is black or missing | Close other programs that use the camera, then double-click **Connect OBS** again and choose the camera. |
| The phone cannot open the address | Check that the phone is on the same Wi-Fi, and not on a guest Wi-Fi. |

**More help**

- [Every page, explained](docs/pages.md): what each page and button does.
- [OBS guide](docs/obs-guide.md): OBS settings and troubleshooting.

## Formats

- **Riftbound:** 1v1 Match, 1v1 Duel, Sealed, Draft, 2v2, Skirmish, War.
- **Flesh and Blood:** Classic Constructed, Living Legend, Silver Age, Blitz, Commoner, Sealed, Draft, Ultimate Pit Fight, Round the Table.
- **Magic:** Standard, Commander/EDH, Booster Draft, Sealed, Pick-Two Draft, Pioneer, Modern, Legacy, Vintage, Pauper, Duel Commander, Commander Limited, Brawl, Oathbreaker, Two-Headed Giant, Planechase, Conspiracy.
- **Duel Masters:** Original, Advance, 2 Block, Hall of Fame Zero, Duel Party.
- **Pokémon:** Standard, Expanded, Unlimited, Gym Leader Challenge, Prerelease/Sealed, Booster Draft. The number shows the Prize cards left: 6, or 4 in Prerelease and Draft.
- **One Piece:** Standard, Extra Regulation, Top Cut, Sealed, Booster Draft, 2-on-2 Battle. Choosing a Leader sets the starting life (2 less in 2-on-2).
- **Gundam:** Standard, Top Cut, Sealed, Booster Draft, Team Battle, Battle Royale. The number shows the shields left: 6, or 8 per team. The Base is not counted.
- **Marvel Hero Rush:** Standard, Top Cut, Sealed. The number shows the Rush Points, counting up to 9. If a player wins because the other deck is empty, the operator presses **Win game**.
- **Disney Lorcana:** Core Constructed, Infinity Constructed, Top Cut, Sealed, Draft, Pack Rush. The number shows the lore, counting up to 20.
- **Yu-Gi-Oh!:** Advanced, Top 8, Traditional, Sealed. The number shows the Life Points, starting at 8000.

![Pokémon on stream: Prize cards left for each player and a Pikachu card on the right](docs/images/overlay-pokemon.jpg)

*Pokémon, with the Prize cards left.*

![One Piece on stream: each player's Leader and life, and a Monkey.D.Luffy card on the right](docs/images/overlay-one-piece.jpg)

*One Piece, with each player's Leader and life.*

![Gundam on stream: shields left for each player and an Aile Strike Gundam card on the right](docs/images/overlay-gundam.jpg)

*Gundam, with the shields left.*

![Marvel Hero Rush on stream: each player's Rush Points and a Hulk card on the right](docs/images/overlay-hero-rush.jpg)

*Marvel Hero Rush, with each player's Rush Points.*

The format sets the number of players, starting score and number of games. The operator can still change every number.

Each player can have a main card on the overlay: a legend, hero, commander, partner or Leader. Formats without one have a **Key card** slot that accepts any card.

## Low-end laptops

The server uses about 100 MB of RAM and almost no CPU while the score is idle. OBS is usually the heavy part, so:

- Do not add Browser sources you do not need. During a match only two or three are at work: the overlay, and backgrounds that never move. The caster and waiting pages only load while their scene is shown.
- Set the Browser source FPS to 30.
- Open the operator page on a phone or tablet, and close the browser on the laptop.

## Legends without a background (optional)

```bash
uv run --python 3.12 --exclude-newer 2026-12-28 --with "rembg[cpu]==2.0.98" scripts/cutout-legends.py
```

This needs [uv](https://docs.astral.sh/uv/), about 10 minutes and a reasonably powerful computer. For the store laptop, run it on another computer and copy the `data/legends` folder. Without this step the overlay shows the normal legend card. Replace any untidy result with **Replace image** on the operator page.

The card library is not included in this repo; each user downloads it from the original sources. The screenshots in this README show a few cards as examples, and those belong to their owners.

## Good to know

- Anyone on the same Wi-Fi can change the score. Use a Wi-Fi network just for staff and players if needed; the operator can correct the numbers in `/control`.
- The PIN and scores travel over plain HTTP. Do not open this port to the internet.
- When a new set is released: run `npm run cards -- --images` again, then the background script, then restart the server.
- The PIN is stored in `data/config.json`. Delete that file to get a new PIN.
- Scoring works without internet. Card images that were never opened and new MTG searches need internet.

## Development

What each address shows is in [docs/pages.md](docs/pages.md).

From a terminal: `npm install`, `npm run build`, `npm run cards -- --images`, then `npm start`. Needs Node.js 22.24, 24.24, 26.15.1 or newer. `npm run obs` sets up OBS.

- `/control`: operator page (PIN).
- `/score/riftbound`, `/score/fab`, `/score/mtg`, `/score/duel-masters`, `/score/pokemon`, `/score/one-piece`, `/score/gundam`, `/score/hero-rush`, `/score/lorcana`, `/score/yugioh`: score on phones, no sign-in.
- `/waiting`: the waiting screen on its own, for a separate OBS scene.
- `/caster`: names over one or two caster cameras.
- `/background/match`, `/background/caster`: the background, for a Browser source behind the camera.
- `/overlay`: everything for OBS, including the waiting screen when it is on. Use `/overlay/scoreboard` and `/overlay/spotlight` for separate sources.

`npm test` checks the rules and the server. `npm run e2e` tests through Google Chrome, in three files at the same time (`E2E_PORT` and the two ports after it). `npm run typecheck` checks types.

## Copyright and identity

**TCG Stream Kit** © 2026 KevinC76. Created and maintained by [KevinC76](https://github.com/KevinC76).

The name "TCG Stream Kit" is the identity of this project. You may make derivatives under the license, keeping the copyright notice, but do not use a name that suggests yours is this official project.

## License

The code is licensed under [MIT](LICENSE). The license does not cover game names, data, images or card artwork, which remain the property of their owners.

## Data sources and rights

Riot's official gallery and Riftcodex (Riftbound), the-fab-cube including its branches for new sets (Flesh and Blood), Scryfall (MTG), the Duel Masters Wiki through dabu/duelmasters-cockatrice (Duel Masters), PokemonTCG/pokemon-tcg-data (Pokémon), OPTCG API and the official site (One Piece), deckodex/tcg-data (Gundam), the official card list (Marvel Hero Rush), [Lorcast](https://lorcast.com) (Disney Lorcana), and [YGOPRODeck](https://ygoprodeck.com) (Yu-Gi-Oh!). Card back images: Riftbound-TTS, Talishar, Scryfall, Wikipedia, the official Pokémon TCG site, MOOgiwara and YGOPRODeck. Pokémon type logos: partywhale/pokemon-type-icons (MIT). Yu-Gi-Oh! attribute logos: Yugipedia.

YGOPRODeck does not allow hotlinking, so the app downloads each Yu-Gi-Oh! picture once, the first time a card is shown, and serves it from `data/cache` after that. The first time you open the gallery it fills in a few seconds.

One Piece, Gundam and Marvel Hero Rush pictures carry the publisher's "SAMPLE" mark. There is no Gundam or Marvel Hero Rush card back yet, so the overlay shows the game's name; upload one with **Replace the … card back** on the operator page.

TCG Stream Kit was created under Riot Games' "Legal Jibber Jabber" policy using assets owned by Riot Games. Riot Games does not endorse or sponsor this project.

Riot's policy limits use to noncommercial projects. Read <https://www.riotgames.com/en/legal> and <https://developer.riotgames.com/policies/riftbound> before making a derivative of this project.

Disney Lorcana is © Disney and published by Ravensburger. Yu-Gi-Oh! is © Studio Dice/SHUEISHA, TV TOKYO, KONAMI. This project is not made, approved or sponsored by any of them.
