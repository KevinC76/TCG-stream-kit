# TCG Stream Kit

Papan skor untuk stream table toko: Riftbound, Flesh and Blood, Magic: The Gathering, dan Duel Masters. Satu laptop menjalankan server, HP di Wi-Fi yang sama mengubah skor, dan overlay OBS ikut berubah seketika.

Proyek komunitas, gratis dan nonkomersial. Bisa dipakai di Windows dan macOS.

## Mulai

1. Pasang [Node.js LTS](https://nodejs.org) (minimal 22.18).
2. Unduh repo ini lewat **Code > Download ZIP**, lalu ekstrak. Bisa juga dengan `git clone`.
3. Klik dua kali **Mulai (Windows).bat** atau **Mulai (Mac).command**.

Pertama kali butuh internet dan beberapa menit untuk menyiapkan aplikasi dan kartu. Setelah itu halaman operator terbuka sendiri. Jendela terminal harus tetap terbuka selama stream.

Lewat terminal: `npm install`, `npm run build`, `npm run cards -- --images`, lalu `npm start`.

Terminal menampilkan alamat dan PIN operator.

- `/control`: halaman operator (PIN).
- `/score/riftbound`, `/score/fab`, `/score/mtg`, `/score/duel-masters`: skor di HP, tanpa login.
- `/overlay`: semua elemen untuk OBS. `/overlay/scoreboard` dan `/overlay/spotlight` untuk source terpisah.

Cara menghubungkan ke OBS: [docs/panduan-obs.md](docs/panduan-obs.md).

## Format

- **Riftbound:** 1v1 Match, 1v1 Duel, Sealed, Draft, 2v2, Skirmish, War.
- **Flesh and Blood:** Classic Constructed, Living Legend, Silver Age, Blitz, Commoner, Sealed, Draft, Ultimate Pit Fight, Round the Table.
- **Magic:** Standard, Commander/EDH, Booster Draft, Sealed, Pick-Two Draft, Pioneer, Modern, Legacy, Vintage, Pauper, Duel Commander, Commander Limited, Brawl, Oathbreaker, Two-Headed Giant, Planechase, Conspiracy.
- **Duel Masters:** Original, Advance, 2 Block, Hall of Fame Zero, Duel Party.

Format mengisi jumlah pemain, skor awal, dan jumlah game. Semua angka tetap bisa diubah operator.

## Laptop spesifikasi rendah

Server memakai sekitar 100 MB RAM dan hampir tidak memakai CPU saat skor diam. Yang berat biasanya OBS, jadi:

- Pakai satu Browser source (`/overlay`), bukan dua.
- Isi FPS Browser source dengan 30.
- Buka halaman operator dari HP atau tablet lain, dan tutup browser di laptop.

## Legend tanpa background (opsional)

```bash
uv run --python 3.12 --with "rembg[cpu]" scripts/cutout-legends.py
```

Butuh [uv](https://docs.astral.sh/uv/), sekitar 10 menit, dan komputer yang cukup kuat. Untuk laptop toko, jalankan di komputer lain lalu salin folder `data/legends`. Tanpa langkah ini, overlay menampilkan kartu legend biasa. Hasil yang kurang rapi bisa diganti lewat **Ganti gambar** di halaman operator.

Gambar kartu tidak disertakan di repo ini; tiap pengguna mengunduhnya dari sumber aslinya.

## Perlu diketahui

- Siapa pun di Wi-Fi yang sama bisa mengubah skor. Pakai Wi-Fi khusus staf dan pemain bila perlu; operator bisa mengoreksi angkanya di `/control`.
- PIN dan skor dikirim lewat HTTP biasa. Jangan buka port ini ke internet.
- Set baru rilis: jalankan lagi `npm run cards -- --images`, lalu script background, lalu restart server.
- PIN ada di `data/config.json`. Hapus file itu untuk membuat PIN baru.
- Skor tetap berjalan tanpa internet. Kartu yang gambarnya belum pernah dibuka dan pencarian MTG baru butuh internet.

## Pengembangan

`npm test` menguji aturan dan server. `npm run e2e` menguji lewat Google Chrome. `npm run typecheck` memeriksa tipe.

## Hak cipta dan identitas

**TCG Stream Kit** © 2026 KevinC76. Dibuat dan dikelola oleh [KevinC76](https://github.com/KevinC76).

Nama "TCG Stream Kit" adalah identitas proyek ini. Turunan proyek boleh dibuat sesuai lisensi, dengan tetap menyertakan pemberitahuan hak cipta, tetapi jangan memakai nama yang memberi kesan sebagai proyek resmi ini.

## Lisensi

Kode proyek ini berlisensi [MIT](LICENSE). Lisensi itu tidak mencakup nama game, data, gambar, dan artwork kartu, yang tetap milik pemegang haknya.

## Sumber data dan hak cipta

Galeri resmi Riot dan Riftcodex (Riftbound), the-fab-cube termasuk branch set terbaru (Flesh and Blood), Scryfall (MTG), Duel Masters Wiki lewat dabu/duelmasters-cockatrice (Duel Masters). Gambar belakang kartu: Riftbound-TTS, Talishar, Scryfall, dan Wikipedia.

TCG Stream Kit was created under Riot Games' "Legal Jibber Jabber" policy using assets owned by Riot Games. Riot Games does not endorse or sponsor this project.

Kebijakan Riot membatasi pemakaian pada proyek nonkomersial. Baca <https://www.riotgames.com/en/legal> dan <https://developer.riotgames.com/policies/riftbound> sebelum membuat turunan proyek ini.
