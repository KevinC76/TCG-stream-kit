# Every page, explained

The scoreboard is a small website that runs on your computer. Open **Start** first (see the [README](../README.md)), then use these pages.

| Page | Address | Who uses it | Sign-in |
| --- | --- | --- | --- |
| [Home](#home) | `/` | Anyone looking for the right page | No |
| [Operator](#operator) | `/control` | The person running the table | PIN |
| [Score](#score) | `/score/fab` and one per game | Players, on their phones | No |
| [Overlay](#overlay) | `/overlay` | OBS | No |
| [Overlay parts](#overlay-parts) | `/overlay/scoreboard`, `/overlay/spotlight` | OBS, for a layout of your own | No |
| [Waiting screen](#waiting-screen) | `/waiting` | OBS, or a preview | No |
| [Casters](#casters) | `/caster` | OBS | No |
| [Metagame](#metagame) | `/metagame` | OBS | No |
| [Top cut](#top-cut) | `/bracket` | OBS | No |
| [Background](#background) | `/background/match`, `/background/caster` | OBS, behind the camera | No |

**What to type before the address**

- On the computer that runs the scoreboard: `http://localhost:3000`, for example `http://localhost:3000/control`.
- On a phone or another computer on the same Wi-Fi: that computer's own address, for example `http://192.168.1.10:3000/score/fab`. The operator page lists it under **Addresses**.

All pages stay in step. A change on one appears on the others right away, and a page that loses its connection reconnects by itself.

## Home

`http://localhost:3000/`

![The home page with one button per game](images/home.jpg)

A list of all games. Each button opens that game's score page. The links below go to the operator page, the overlay and the waiting screen.

## Operator

`http://localhost:3000/control`

![The operator page: two player panels and the match settings](images/operator.jpg)

Everything on the stream is controlled here. Type the PIN shown in the **Start** window. After 8 wrong tries, sign-in is locked for 1 minute. You can open this page on several computers or phones at once.

### Top bar

- **Game names:** switch the table to another game. Game wins go back to 0. On a phone this is a list.
- **Match, Stream, Metagame, Top cut:** the four views of this page. **Match** has the players, format, timer, waiting screen and cards. **[Stream](#stream-view)** has everything about the look of the stream and OBS. **[Metagame](#metagame-view)** and **[Top cut](#top-cut-view)** fill the two tournament screens. The page remembers the view when you reload it.
- **On stream:** the scene viewers see now, or what is wrong with the connection to OBS.
- **P1, P2, Match, Timer, Waiting, Cards:** jump to that part of the **Match** view.
- **Undo:** takes back the last operator action. Taps from the players' phones are kept.
- **Connected:** shows whether this page is in touch with the scoreboard.

### Player panels

There is one panel per player, or per team.

| Control | What it does |
| --- | --- |
| **Player name** | The name on the stream. Press Enter to save. |
| Large number with − and + | The score: points, life, shields or prizes, depending on the game. You can also type it. Flesh and Blood and Magic have −5 and +5 too. |
| **Game wins** | Games won in this match. |
| **Round wins** | Rounds won in the tournament. |
| **Win game** | Adds a game win and resets the score. |
| **Win round** | Adds a round win, clears game wins and resets the score. |
| Legend, Hero, Commander, Leader or Key card | The player's main card. **Choose** or **Change** opens the card list. **Hide** turns it face down. |
| **Battlefield 1 to 3** | Riftbound only. |

### Match

| Setting | What it does |
| --- | --- |
| **Format** | Sets the number of players, starting score and games to win. Changing it resets the score and game wins. |
| **Players** | 2 to 4. Team formats have a fixed number. |
| **Event name**, **Round label** | Text on the stream. |
| **Games to win** | Best of 3 is 2. |
| **Points to win** or starting score | Riftbound has points to win; the other games have a starting score, used at the next reset. |
| **Reset** | Puts the score back to its starting value. |
| **Swap sides** | Moves the players, with their score and cards, to the other side. Only with two sides. |
| **New match** | Clears names, score, cards, game wins and round wins. The format, event and logos stay. |
| **Store and sponsor logos** | Up to 6 pictures (PNG, JPG or WebP). Sizes adjust by themselves. |
| **Replace the card back** | Uses your own picture for face-down cards in this game. |

### Waiting screen controls

![The waiting screen controls: headline, presets and one video per hero](images/operator-waiting.jpg)

- **Show waiting screen** covers the match on the stream. **Back to the match** removes it. You do not have to touch OBS.
- **Headline:** pick one of the four buttons or type your own.
- **Add video:** plays a video of the hero instead of the moving card. This is optional.
- **Hero position in the video:** appears once there is a video. Move it until the hero is in the middle.
- **Remove video** goes back to the moving card. The file stays in your folder.
- **Preview** opens the waiting screen in a new tab.

![Choosing a video: upload one, or pick a file from the video folder](images/video-picker.jpg)

The app includes no hero videos. **Upload a video** takes a file from the computer you are using. **From your video folder** lists the files in `data/videos` on the computer that runs the scoreboard, and you can copy files there yourself. Use MP4 (H.264) or WebM, up to 200 MB. A video stays linked to its card, so you choose it once.

### Card spotlight

![The card spotlight: search, colour filters and the card list](images/operator-cards.jpg)

Shows the card that is being played, large, on the right of the stream.

1. Type part of the card's name, or click the colour buttons. Two colours find cards that have both.
2. Click a card. It appears on the stream right away.
3. Click **Turn face down** when it is no longer needed, or simply click the next card.

For Duel Masters, Pokémon, One Piece, Gundam, Marvel Hero Rush and Disney Lorcana you can also search by set or number, for example `pikachu 151` or `OP01-001`. For Yu-Gi-Oh! you can add the card type or the 8-digit number printed on the card, for example `dragon fusion`. Magic cards are searched online, so that needs internet.

**Upload your own image** adds a card that is missing. **Replace image**, under a card, changes its picture (not for Magic).

### Addresses

The addresses to type on the players' phones and in OBS.

### Stream view

![The Stream view: scenes, match layout, what shows on stream, and OBS](images/operator-stream.jpg)

Press **Stream** in the top bar.

**Scenes.** Press **Match**, **Caster**, **Waiting**, **Metagame** or **Top cut** to put that scene on stream. **Match** also takes the waiting screen away if it still covers the match. The buttons work once OBS is connected and has the scenes. **Metagame** and **Top cut** also need a list first.

**Match layout**

| Layout | What it looks like | Players |
| --- | --- | --- |
| **Right column** | Player bars at the bottom, card and logos on the right | 2 to 4, or 2 teams |
| **Full camera** | The camera fills the screen, with a slim bar at the bottom. Keep the cards out of the bottom 172 of 1080 pixels | 2, or 2 teams |
| **Two sides** | Players in tall panels on the left and right, the camera in the middle | 2 to 4, or 2 teams |
| **Player cameras** | The same as Two sides, with a camera on each player's face instead of the main card | 2, or 2 teams |

A layout moves the camera, so it goes on stream together with the camera when you press **Send to OBS**. With 3 or 4 separate players, **Full camera** has no room and the stream shows **Right column**.

For **Player cameras**, choose the left and the right camera under **OBS**, then press **Send to OBS**. The table and the two players each need a camera of their own. With 3 or 4 players the stream shows Two sides.

In **Full camera**, **Two sides** and **Player cameras** the spotlight card lies over the table, so it is only there while it is face up.

**Show on stream** turns the timer, card, logos, round wins and event name on or off, at once. The rest closes the gap. In **Right column** with both the card and the logos off, the bars use the full width and the camera moves to the middle. With OBS connected that happens by itself, after the first **Send to OBS**.

**Casters** sets the names and social handles for the [caster page](#casters). They show at once.

**OBS**

| You see | What to do |
| --- | --- |
| **OBS is not connected** | Follow the steps in the box, then press **Try again**. |
| **One step by hand** | Only the first time on a Mac. Add the Browser source as the box says, then press **I added it**. |
| **Not sent yet** | The list shows what OBS does not have yet. Press **Send to OBS**. |
| **You moved things in OBS** | **Keep my position** leaves them where you put them. **Use the layout** puts them back. |
| **OBS has the newest version** | Nothing. Sending again is safe. |

Choose the table camera and up to two caster cameras from the lists. **Caster camera 2** on **None** gives one large camera. Only scenes that start with "TCG" are changed, and the stream is never started or stopped.

Without a connection to OBS you can still pick a layout and press **Use it without OBS**. Then place the camera yourself; the page shows the position and size, for a canvas of 1920 × 1080.

**Background** is what lies behind the camera. Changes show at once.

- The look of the current game, one colour, a gradient, your own picture (PNG, JPG or WebP) or transparent.
- **Darkness** makes a picture darker, from 0 to 90%.
- **Use for** gives one scene its own background. **Use the background for all scenes** takes that back.

### Metagame view

![The metagame on stream: one bar for each Leader with its share of the players](images/metagame.jpg)

Shows viewers how many players brought each deck. You need a list from your tournament software or a spreadsheet, as Excel (.xlsx) or CSV. It can have one row per player, or one row per deck with a count. The page links to examples for every game.

1. **Choose file.** Choose the file, or copy the cells in your spreadsheet, paste them and press **Use the pasted list**.
2. **Check columns.** The app guesses the columns and marks them. Change them if a guess is wrong. If the file has several sheets, pick the right one here. Disney Lorcana can take the two inks from one column or from two.
3. **Preview.** Lines that were skipped are listed with the reason. When two names look like the same deck, press **Merge** or **Keep apart**; nothing is merged without you.
4. **Show on stream**, or **Save for later**.

- The ten largest decks get a bar. The rest is added up as **Other**. A list can have up to 80 different decks.
- For Riftbound, Flesh and Blood and One Piece, a name that matches a card gets its picture.
- The file is read in your browser. Only deck names and totals go to the scoreboard; **names of players never leave your device**.
- **New list** starts again. **Clear** removes the chart.

### Top cut view

![The bracket of a top 8 on stream, with one finalist known](images/top-cut.jpg)

A knockout bracket for 2 to 32 players.

1. Type one player per line, best seed first: `name, deck`. The deck can be left out. When a name has a comma, put a semicolon before the deck. You can also paste cells from a spreadsheet, or press **Load from a file** and check the columns.
2. Choose 4, 8 or 16 players, or type any number from 2 to 32. When the number does not fill the bracket, the best seeds get a bye.
3. Check the seeds. The arrows move a player up or down.
4. Press **Make bracket**, then **Show bracket on stream**.

| Control | What it does |
| --- | --- |
| A player's name | That player wins the match and moves on. Press again to clear the result. If the player already moved on, the page asks first, because later results are cleared. |
| **Play on the table** | Puts both names and the round on the scoreboard, with a fresh score. It asks first when the table has a score, a card or round wins. Only for formats with two players. |
| **Edit players** | Corrects a name or deck. The results stay. **New bracket** and **Clear bracket** are here too. |
| **Take turns**, **Top half**, **Bottom half** | Above 16 players the stream shows half of the bracket. The halves change every 20 seconds, or stay on the one you choose. |

On a phone one round shows at a time.

## Score

| Game | Address |
| --- | --- |
| Riftbound | `/score/riftbound` |
| Flesh and Blood | `/score/fab` |
| Magic: The Gathering | `/score/mtg` |
| Duel Masters | `/score/duel-masters` |
| Pokémon | `/score/pokemon` |
| One Piece | `/score/one-piece` |
| Gundam | `/score/gundam` |
| Marvel Hero Rush | `/score/hero-rush` |
| Disney Lorcana | `/score/lorcana` |
| Yu-Gi-Oh! | `/score/yugioh` |

![The score page on three phones](images/phones.jpg)

Made for phones, upright or sideways. Players do not sign in.

- Tap **+** or **−** to change the score by 1.
- In Flesh and Blood and Magic, hold the button to change it by 5.
- Every player is on the same page, so one phone on the table is enough. Each player can also use their own.
- If the table is playing another game, the page says so and gives a button to the right one.
- If the connection is lost, the buttons lock until it is back. Nothing is sent late.

Players can only change the score. Everything else needs the operator PIN.

## Overlay

`http://localhost:3000/overlay`

![The overlay during a match](images/overlay-match.jpg)

The picture for OBS. **Connect OBS** adds it for you, so you normally never open it yourself. The background is transparent and the table camera shows through.

It has four layouts, chosen in the [Stream view](#stream-view). The first one, **Right column**, has:

- **Bottom left, 3/4 of the width:** names, main cards, scores, game wins, round wins, timer, event and round.
- **Right:** the spotlight card, with your logos below it.
- **3 or 4 players:** bars at the top and bottom, with the camera between them.

In every layout:

- **Waiting screen on:** it covers everything.

There are no buttons here. Use the operator page.

### Overlay parts

For people who build their own OBS layout, with one Browser source each:

- `/overlay/scoreboard`: the players and logos in the chosen layout, without the card.
- `/overlay/spotlight`: only the card.

The **Show waiting screen** button does not cover these two. Use `/waiting` in a separate OBS scene instead.

## Waiting screen

`http://localhost:3000/waiting`

![The waiting screen with two heroes](images/waiting.jpg)

Always shows the waiting screen, whether or not it is on in the overlay. Use it as a preview, or in the OBS scene **TCG Waiting Screen**.

It shows the event, headline, round and format at the top; each player's hero, name, round wins and game wins below; and your logos at the bottom. All of it comes from the operator page. With 3 or 4 players the screen is split into columns.

The background you choose for **Waiting** shows behind the heroes. With **Transparent** the screen stays dark, because it has to cover the match.

## Casters

`http://localhost:3000/caster`

The names of one or two casters over their cameras, with the event and timer above and your logos below. There is no match score on this page. The places for the cameras are transparent.

- An empty name shows no name plate, and an empty handle leaves out the second line.
- The timer, logos and event name follow the switches under **Show on stream**.
- To place the cameras yourself on a canvas of 1920 × 1080: one camera at x 256, y 144, 1408 × 792. Two cameras at x 48 and x 984, both y 207, 888 × 666.

## Metagame

`http://localhost:3000/metagame`

The share of each deck as a bar chart, largest first. It is filled in the [Metagame view](#metagame-view). Without a list the page shows only the background.

## Top cut

`http://localhost:3000/bracket`

The bracket from first round to final, with the winner in a box of its own. It is filled in the [Top cut view](#top-cut-view). Without players the page shows only the background.

Both pages have their own background, so they need no camera and no other source in OBS.

## Background

`http://localhost:3000/background/match` and `http://localhost:3000/background/caster`

Only the background, for a Browser source **behind** the camera. Nothing on it moves, so it is light for an older laptop. With **Transparent** the page is empty and OBS shows whatever is behind it.

## Round timer

Set on the operator page, under **Timer** in the top bar. The time shows on the overlay and the caster page, next to the headline on the waiting screen, and small on the players' phones.

| Control | What it does |
| --- | --- |
| **Use timer** | Off hides the timer on every screen and leaves no empty space. It also pauses the clock. |
| **Start**, **Pause** | Runs or stops the clock. |
| **Reset** | Stops the clock and puts back the full length. |
| **−1 min**, **+1 min** | Changes the time left, also while the clock runs. |
| **Length in minutes** | 1 to 240. A new length also resets the clock. |

- A paused clock is dimmed and says **Paused**.
- At the end the clock shows **0:00 Time** in red. The score and rounds do not change by themselves.
- Each format brings its own round time. Choosing another format or game sets it, unless a clock is in use: that one keeps its time, and the new length applies after **Reset**.
- Top cuts without a time limit, such as in Disney Lorcana and Yu-Gi-Oh!, hide the timer, also when a clock is running or paused. It comes back with the next timed format. If you turned the timer off yourself, it stays off.
- **Undo**, **Win round** and **New match** do not change a clock in use. Undo of a wrong game or format also puts its round time back.
- After an update from a version without a timer, it starts switched off.
- The computer that runs the scoreboard keeps the time, so a phone with a wrong clock still shows the right time. The clock also keeps counting while the scoreboard restarts.

## Yu-Gi-Oh! number pad

`/score/yugioh` has a number pad for each player instead of + and −.

1. Type an amount, such as `1`, `2`, `00`. The buttons **100**, **500** and **1000** add to the amount.
2. Tap **−** or **+**. The whole amount is taken off or added at once.

- **Half** halves the player's Life Points right away. With an odd total, what is left is rounded up: 2501 becomes 1251.
- **⌫** deletes the last digit.
- **Turn** turns one player's side around, for a phone that lies between two players. Each phone has its own setting.
- With 3 or 4 players, scroll to reach every pad.

On the operator page, the Yu-Gi-Oh! player panels have −1000, −500, −100, +100, +500 and +1000. You can also type the total.

## Which page do I need?

| I want to… | Go to |
| --- | --- |
| Change a name, format or round | Operator > player panel or **Match** |
| Change the score from the table | Score, on a phone |
| Show a card on the stream | Operator > **Cards** |
| Take a break | Operator > **Waiting** > **Show waiting screen** |
| Fix a mistake | Operator > **Undo**, or type the right number |
| Change the layout or background, or switch scenes | Operator > **Stream** |
| Show which decks were played | Operator > **Metagame** |
| Run a top 4, 8 or 16 | Operator > **Top cut** |
| Set up OBS | [OBS guide](obs-guide.md) |
