# Connecting the overlay to OBS

## 1. Start the server

On the store laptop, double-click **Start (Windows).bat** or **Start (Mac).command**. Keep the window open during the stream. Note the PIN and the addresses it shows.

## 2. Set up OBS

### From the operator page (recommended)

OBS and the server must run on the same laptop.

1. In OBS, open **Tools** > **WebSocket Server Settings**, check **Enable WebSocket server**, then click **OK**. This is needed once. Keep the password on: the server reads it from OBS on the same laptop and never shows it or sends it to a browser.
2. Open `http://localhost:3000/control`, enter the PIN and open **Stream**. The page says when it is connected to OBS. If OBS was closed, this can take up to 30 seconds.
3. Click **Send to OBS**. It adds these scenes:

   | Scene | What is in it, bottom to top |
   | --- | --- |
   | **TCG Match** | Background, table camera, overlay. For two players or two teams. With the layout **Player cameras** also a camera for each player |
   | **TCG Match (3-4 players)** | The same, with the camera between the player bars. For Commander and other games with 3 or 4 separate players |
   | **TCG Caster** | Background, one or two caster cameras, names |
   | **TCG Waiting Screen** | The waiting screen on its own |
   | **TCG Metagame** | The chart of the decks |
   | **TCG Top Cut** | The bracket |

4. **Mac only, once:** OBS for Mac crashes when another program adds the first Browser source, so the page asks you to do it. In OBS, select the scene **TCG Match**. Under **Sources**, click **+** > **Browser**, name it exactly `TCG Overlay`, then click **OK** twice. Back on the page, click **I added it**.
5. Choose the table camera, and the caster cameras if you use them, then click **Send to OBS** again. The list of cameras is empty until OBS has its first camera source, which the first Send adds. If the system asks, allow OBS to use the camera.

After that:

- **Right away:** switching scenes, showing or hiding parts, backgrounds and caster names. When the number of players changes while a match scene is live, OBS switches to the match scene that fits. When you turn the card and logos off, the camera moves by itself. The last two only work after the first **Send to OBS**: until then the app changes nothing in OBS.
- **After Send to OBS:** the layout and the cameras. The page lists what OBS does not have yet.
- **Moved something in OBS yourself?** Send asks first: keep your position, or use the one from the app.
- **If a Send fails,** the page says at which step. The overlay keeps its old layout. Fix the cause and click **Send to OBS** again; it continues where it stopped.

Send only touches scenes and sources whose name starts with `TCG`. It never deletes anything and never starts or stops a stream or recording. The sound and the streaming account are still set in OBS.

**Coming from an older version?** Click **Send to OBS** once. Your scenes and the chosen camera stay; the background goes above the old **TCG Backdrop**. If you still have **TCG Starting Soon** and **TCG Break**, you can delete them.

### With the Connect OBS file

Use this when you want to set up OBS without the operator page.

1. Turn on the WebSocket server as in step 1 above.
2. Double-click **Connect OBS (Windows).bat** or **Connect OBS (Mac).command**. It adds the same scenes, with the layout that is on the stream now. On macOS it asks you to add one Browser source by hand first. Follow the steps in the window, then press Enter.
3. Type the number of the table camera, then press Enter.

From a terminal: `npm run obs`, or `npm run obs -- --camera "Logitech"` to choose the camera by part of its name.

It is safe to run again. It only adds or updates the app's own scenes, and keeps anything you moved.

### By hand

1. Select the scene with the table camera.
2. In the **Sources** panel, click **+**, choose **Browser**, name it `Overlay`, then click **OK**.
3. Fill in:
   - **URL**: `http://localhost:3000/overlay`
   - **Width**: `1920`
   - **Height**: `1080`
   - **Use custom frame rate**: checked, set to `30` (lighter)
   - **Custom CSS**: keep the OBS default
   - **Shutdown source when not visible**: unchecked
   - **Refresh browser when scene becomes active**: unchecked
4. Click **OK**, then drag `Overlay` above the camera source.
5. Right-click `Overlay` > **Transform** > **Fit to screen**.

The overlay background is already transparent, so no chroma key is needed.

If OBS runs on another computer, replace `localhost` with the server laptop's IP, for example `http://192.168.1.10:3000/overlay`.

### Placing the card spotlight yourself

Use two Browser sources instead of `/overlay`:

- `http://localhost:3000/overlay/scoreboard`
- `http://localhost:3000/overlay/spotlight` (card in the centre, free to move and resize)

The **Show waiting screen** button does not cover these two. Make a scene with `http://localhost:3000/waiting` and switch to it in OBS.

## 3. Connect the phones

1. Connect the phone to the same Wi-Fi as the laptop.
2. Open the address from the terminal or from **Addresses** on the operator page, for example `http://192.168.1.10:3000/score/fab`.

`localhost` only works on the server laptop. On phones, always use the laptop's IP.

## 4. Check before going live

1. Open `http://localhost:3000/control`, enter the PIN and choose the game.
2. Tap + on the phone. The number in OBS must change right away.
3. Click a card in Card spotlight, check that it appears in OBS, then click **Turn face down**.
4. Click **New match** to start clean.

## During a match

- The player bars use 3/4 of the screen width. The right quarter is for the card with the logos below it. If you set up OBS by hand, put a Browser source with `http://localhost:3000/background/match` at the back and make the table camera 1440 x 810 at the top left.
- Upload up to 6 logos at once in the Match section. Empty edges are trimmed and the size is adjusted automatically.
- When searching for a spotlight card, click the colour logos to filter by domain, pitch, mana, civilization, energy type, ink, attribute or card colour. For Duel Masters, Pokémon, One Piece, Gundam, Marvel Hero Rush and Disney Lorcana you can also search by set or card number, for example `pikachu 151` or `OP01-001`. For Yu-Gi-Oh! you can add the card type or the 8-digit number printed on the card. Two colours mean cards that have both. Filters work without typing a name.
- **Waiting screen** on the operator page covers the match with the players' heroes, names, round and round wins. Pick a headline, and add a video per hero if you have one. A hero without a video shows its card in motion.
- `/control` can be open on several laptops at once. Changes and uploads from one appear on the others right away.
- Choose the **Format** in the Match section. Changing it resets the score and game wins, and sets the round time unless the timer is in use.
- To change a player's legend, hero, commander, partner, Leader or key card, click **Choose** or **Change** in that player's panel.
- In Flesh and Blood and Magic, hold + or − on the phone to change the score by 5.
- Use Card spotlight to show the card a player is playing. When no card is shown, it appears face down.
- **Win game** adds a game win and resets the score. Change the main card or battlefields afterwards if needed.
- **Win round** adds a round win and clears game wins.
- You can also type game wins and round wins directly, or change them with − and +.
- Wrong click in `/control`: click **Undo**. It only reverts operator actions; taps from the players' phones still count.
- Wrong tap on a phone: the player taps the opposite button, or the operator types the correct score in `/control`.

## Troubleshooting

**The overlay is empty in OBS.** This can happen when OBS was opened before the scoreboard. The server loads such pages again by itself, a few seconds after it connects to OBS and after every **Send to OBS**. To do it by hand, click the source in OBS, for example **TCG Overlay**, and then **Refresh**.

**The operator page says OBS is closed, but it is open.** Check **Tools** > **WebSocket Server Settings** > **Enable WebSocket server** in OBS. If the page says OBS refused the password, click **OK** in that window so OBS saves it again.

**A caster or player camera stays black on Windows.** Close other programs that use the camera. Windows lets one program open it at a time.

**The server must not touch OBS on this computer.** Start it with `OBS_PORT=0`. Any other number is used as the port of OBS, and `OBS_PASSWORD` replaces the saved password.

**A hero video does not play.** The screen falls back to the moving card. Use an MP4 with H.264 video, or WebM. Videos recorded on an iPhone are often HEVC, which OBS cannot play.

**The overlay is empty in OBS.** OBS was probably opened before the server started. Right-click `Overlay` > **Properties** > **Refresh cache of current page**.

**The phone cannot open the address.**
- Check that the phone and laptop are on the same Wi-Fi, and that it is not guest Wi-Fi. Guest networks often block connections between devices (*client isolation*).
- Windows: when the firewall asks about Node.js, allow **Private** networks. If you missed it, open **Windows Security** > **Firewall & network protection** > **Allow an app through firewall**.
- macOS: **System Settings** > **Network** > **Firewall**, then allow incoming connections for `node`.

**The address changes every day.** Give the server laptop a fixed IP in the router (DHCP reservation).

**The phone shows "Connection lost".** The buttons stay locked until it reconnects, and the score stays visible in OBS. Taps made while disconnected are not sent later.

**Port 3000 is in use.** In a terminal, run `PORT=3001 npm start` (macOS) or `$env:PORT=3001; npm start` (Windows PowerShell), then update the URLs in OBS and on the phones.

**Windows shows "Windows protected your PC".** Windows warns about `.bat` files from the internet. Click **More info** > **Run anyway** if you downloaded it from the official repo.

**macOS refuses to open the `.command` file.** Right-click the file > **Open**, or allow it in **System Settings** > **Privacy & Security**.
