# Tournament files

The operator page can read a file with the decks of your tournament, for the metagame chart and for the top cut.

## Start from a sample

Every game has four sample files, with invented players. Open one, replace the rows with your own, and save it. With the app running, they are at `http://localhost:3000/samples/`, followed by the file name:

| Game | One row per player | One row per deck |
| --- | --- | --- |
| Riftbound | `riftbound-players.xlsx` | `riftbound-decks.xlsx` |
| Flesh and Blood | `fab-players.xlsx` | `fab-decks.xlsx` |
| One Piece | `one-piece-players.xlsx` | `one-piece-decks.xlsx` |
| Magic: The Gathering | `mtg-players.xlsx` | `mtg-decks.xlsx` |
| Duel Masters | `duel-masters-players.xlsx` | `duel-masters-decks.xlsx` |
| Pokémon | `pokemon-players.xlsx` | `pokemon-decks.xlsx` |
| Gundam | `gundam-players.xlsx` | `gundam-decks.xlsx` |
| Hero Rush | `hero-rush-players.xlsx` | `hero-rush-decks.xlsx` |
| Lorcana | `lorcana-players.xlsx` | `lorcana-decks.xlsx` |
| Yu-Gi-Oh! | `yugioh-players.xlsx` | `yugioh-decks.xlsx` |

Each file also exists as `.csv`. In Excel, use the `.xlsx`: with Indonesian settings, Excel can put a whole `.csv` row in one cell.

## Which files work

| File | Works |
| --- | --- |
| Excel workbook (`.xlsx`) | Yes, also with several sheets |
| CSV (`.csv`), with commas, semicolons or tabs | Yes |
| Rows copied from Excel or Google Sheets | Yes, paste them |
| Google Sheets | Choose **File > Download > Microsoft Excel (.xlsx)** |
| Old Excel (`.xls`), LibreOffice (`.ods`), Numbers | Save or export as `.xlsx` first |
| A file with a password | Remove the password first |

The limits are 5 MB, 10,000 rows, 200 columns and 200,000 cells. Empty cells with a colour or border count too. If a file is too large, copy only the table into a new file.

## Two kinds of tables

**One row per player**, for the metagame and the top cut:

| Rank | Player | Hero |
| --- | --- | --- |
| 1 | Sample Player 01 | Bravo, Showstopper |
| 2 | Sample Player 02 | Kano, Dracai of Aether |

**One row per deck**, for the metagame only:

| Hero | Count |
| --- | --- |
| Bravo, Showstopper | 4 |
| Kano, Dracai of Aether | 3 |

- **Headings** can be English or Indonesian, in any order: Player, Name, Nama, Pemain; Deck, Dek, Hero, Legend, Leader, Archetype, Ink; Count, Total, Jumlah; Rank, Place, Seed, Peringkat. Other columns do no harm. If the app picks the wrong column, choose it yourself.
- **Titles** above the table and **total** lines below it are skipped. The app lists every row it skipped and why.
- **Counts** are whole numbers. `12` and `12.0` work; `23%` does not.
- **Hidden rows** are counted like any other row.

## Deck names

- Capitals and spaces do not matter: `Bravo` and `BRAVO` are one deck. For names that look like a typing mistake, the app asks before it merges them.
- **Riftbound, Flesh and Blood, One Piece:** write the name on the card to get its picture. The name without its title works when only one card fits.
- **One Piece:** many Leaders have the same name, so add the card number, as in `Monkey.D.Luffy (OP05-060)`. Without it there is no picture.
- **Lorcana:** write the inks in one column (`Amber/Steel`) or in two columns (`Ink 1` and `Ink 2`). The order does not matter.

## Names of players

For the metagame, the file is read in the operator's browser. Only deck names and totals go to the app. For the top cut, the names you put in the bracket do go to the app, because they are shown on stream.
