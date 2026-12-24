# Panduan menghubungkan overlay ke OBS

## 1. Nyalakan server

Di laptop toko, klik dua kali **Mulai (Windows).bat** atau **Mulai (Mac).command**. Biarkan jendelanya terbuka selama stream. Catat PIN dan alamat yang muncul.

## 2. Tambahkan overlay di OBS

1. Pilih scene yang berisi kamera meja.
2. Di panel **Sources**, klik **+**, pilih **Browser**, beri nama `Overlay`, lalu **OK**.
3. Isi:
   - **URL**: `http://localhost:3000/overlay`
   - **Width**: `1920`
   - **Height**: `1080`
   - **Use custom frame rate**: centang, isi `30` (lebih ringan)
   - **Custom CSS**: biarkan bawaan OBS
   - **Shutdown source when not visible**: tidak dicentang
   - **Refresh browser when scene becomes active**: tidak dicentang
4. Klik **OK**, lalu geser `Overlay` ke atas sumber kamera.
5. Klik kanan `Overlay` > **Transform** > **Fit to screen**.

Latar overlay sudah transparan, jadi tidak perlu chroma key.

Kalau OBS ada di komputer lain, ganti `localhost` dengan IP laptop server, misalnya `http://192.168.1.10:3000/overlay`.

### Spotlight kartu di posisi sendiri

Pakai dua Browser source, bukan `/overlay`:

- `http://localhost:3000/overlay/scoreboard`
- `http://localhost:3000/overlay/spotlight` (kartu di tengah, bebas digeser dan diperkecil)

## 3. Hubungkan HP

1. Sambungkan HP ke Wi-Fi yang sama dengan laptop.
2. Buka alamat dari terminal atau bagian **Alamat** di halaman operator, misalnya `http://192.168.1.10:3000/score/fab`.

`localhost` hanya berlaku di laptop server. Di HP selalu pakai IP laptop.

## 4. Cek sebelum live

1. Buka `http://localhost:3000/control`, masukkan PIN, pilih permainan.
2. Tekan +1 di HP. Angka di OBS harus langsung berubah.
3. Klik satu kartu di Spotlight, pastikan terbuka di OBS, lalu **Tutup kartu**.
4. Klik **Pertandingan baru** untuk memulai dari awal.

## Saat pertandingan

- Papan pemain memakai 3/4 lebar layar. Seperempat di kanan transparan untuk kartu dan logo di bawahnya, jadi susun kamera meja di 3/4 kiri (1440 piksel dari 1920).
- Upload sampai 6 logo sekaligus di bagian Pertandingan. Tepi kosong dipotong dan ukurannya disesuaikan otomatis.
- Saat mencari kartu spotlight, klik logo warna untuk menyaring: domain, pitch, mana, atau civilization. Dua warna berarti kartu yang punya keduanya. Filter bisa dipakai tanpa mengetik nama.
- `/control` boleh dibuka di beberapa laptop sekaligus. Perubahan dan upload dari satu laptop langsung muncul di laptop lain.
- **Format** dipilih di bagian Pertandingan. Mengganti format mengembalikan skor dan game wins ke awal.
- Di Flesh and Blood dan Magic, tahan + atau − di HP untuk mengubah 5 sekaligus.
- Kartu yang tidak ditampilkan terlihat tertutup. Pakai **Hilangkan dari overlay** bila kartunya mengganggu.
- **Menang game** menambah game win dan mengembalikan skor ke awal. Ganti legend, hero, atau battlefield setelahnya bila perlu.
- **Menang ronde** menambah round win dan mengosongkan game win.
- Angka game wins dan round wins juga bisa diketik langsung atau diubah dengan tombol − dan +.
- Salah tekan di `/control`: klik **Undo**. Hanya aksi operator yang dibatalkan; ketukan pemain dari HP tetap terhitung.
- Pemain salah menekan di HP: pemain menekan tombol sebaliknya, atau operator mengetik skor yang benar di `/control`.

## Kalau ada masalah

**Overlay kosong di OBS.** Biasanya OBS dibuka sebelum server menyala. Klik kanan `Overlay` > **Properties** > **Refresh cache of current page**.

**HP tidak bisa membuka alamat.**
- Pastikan HP dan laptop di Wi-Fi yang sama, dan bukan Wi-Fi tamu. Wi-Fi tamu sering memblokir koneksi antarperangkat (*client isolation*).
- Windows: saat muncul pertanyaan firewall untuk Node.js, izinkan jaringan **Private**. Kalau terlewat, buka **Windows Security** > **Firewall & network protection** > **Allow an app through firewall**.
- macOS: **System Settings** > **Network** > **Firewall**, izinkan koneksi masuk untuk `node`.

**Alamat berubah setiap hari.** Minta router memberi IP tetap (DHCP reservation) untuk laptop server.

**HP menampilkan "Koneksi terputus".** Tombol terkunci sampai tersambung lagi, dan skor di OBS tetap tampil. Ketukan saat terputus tidak dikirim belakangan.

**Port 3000 sedang dipakai.** Di terminal, jalankan `PORT=3001 npm start` (macOS) atau `$env:PORT=3001; npm start` (Windows PowerShell), lalu sesuaikan URL di OBS dan HP.

**Windows menampilkan "Windows protected your PC".** File `.bat` dari internet memang diperingatkan. Klik **More info** > **Run anyway** bila kamu mengunduhnya dari repo resmi.

**macOS menolak membuka file `.command`.** Klik kanan filenya > **Open**, atau izinkan di **System Settings** > **Privacy & Security**.
