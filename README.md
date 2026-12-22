# balBul Desktop Assistant

**Nggak usah setel alarm. Chat aja, balBul yang ngingetin.**

Sekarang aplikasi notes, reminder, dan alarm itu banyak banget. Masalahnya bukan kurang aplikasi, tapi kita **males nyetelnya**: buka app, isi judul, pilih tanggal, pilih jam, atur ulang tiap hari... ujung-ujungnya nggak dipakai. Orang sekarang lebih gampang **nyuruh lewat chat**.

balBul adalah robot pixel art kecil yang melayang di desktop Windows/Mac kamu (dan ada di HP lewat web app). Fungsi utamanya: **asisten reminder & to-do yang cukup kamu ajak ngobrol**. Contohnya:

> "bul, ingetin gua minum air putih 2 liter di jam kerja 9 sampai 5"
> → balBul bikin 9 pengingat hari kerja, tiap jam: 💧 Minum 1 gelas (250 ml)

> "gw lagi program gym, ingetin latihan Senin Rabu Jumat jam 7 malam sama minum protein abis latihan"
> → jadwal latihan + pengingat protein, berulang tiap minggu

> "bikinin reminder semua hari besar Islam & nasional tahun depan, sekalian to-do feed ucapan buat toko online gw"
> → folder 📅 Konten Hari Besar, reminder H-1 tiap hari besar, plus to-do feed lengkap dengan ide konten & teks ucapannya

balBul hafal kalender Indonesia: libur nasional & cuti bersama (SKB 3 Menteri), hari besar Islam beserta tanggal Hijriah, sampai hari peringatan yang **nggak libur** tapi penting buat kerjaan & konten (Hari Ibu, Hari Guru, Hari Santri, Hari Pahlawan, dll).

**Versi terbaru: v1.0.24** (desktop) · **Web app v1.6.0** — lihat [CHANGELOG](CHANGELOG.md)

| | |
|---|---|
| ⬇️ Download installer | [Releases terbaru](https://github.com/bulbule/balbul-desktop/releases/latest) (`balBul-Setup.exe` untuk Windows, `.dmg` untuk Mac) |
| 🌐 Web app / HP | [bulbule.github.io/balbul-desktop](https://bulbule.github.io/balbul-desktop/) — bisa di-*Add to Home Screen* di iPhone/Android |
| ☕ Dukung balBul | Tombol **Traktir balBul** di web (QRIS) |

## Fitur utama

**Tanya balBul (AI) — fitur utama**
- Suruh lewat chat: "ingetin aku …", "tambahin to-do …", "bikin folder proyek …". balBul langsung bikin To-Do, Pengingat, dan folder Proyek tanpa kamu isi form
- Paham hari besar: libur nasional, cuti bersama, hari besar Islam (Hijriah), dan hari peringatan non-libur
- Rutinitas kesehatan: minum air (takaran gelas/liter, jam produktif), program diet, jadwal gym/bulking
- Ada di panel kanan Dashboard, di robot (klik 1x), dan menu **BalBul AI** di web app. Ketik "hapus chat" untuk mulai dari awal

**Robot di desktop**
- Karakter floating, selalu di atas jendela lain, bisa digeser sampai pojok layar (balon chat otomatis bergeser ke dalam)
- Buka Dashboard (klik 2x robot) → balBul **terbang ke bawah chat Tanya balBul**, lalu bereaksi: tanda tanya saat kamu ngetik, mikir saat menunggu, mata ^ ^ saat menjawab, loncat senang saat berhasil bikin to-do. Dashboard ditutup → balik lagi ke desktop
- 15 ekspresi (idle, happy, reminder, urgent, marah, thinking, working, proud, encourage, wait, sleep, AFK, lembur, error, offline)
- Mata & badan bisa mengikuti kursor, warna balBul bisa diganti (ikut terlihat oleh teman)
- Countdown di atas kepala: ketik "countdown 5 menit", "timer 1 jam buat masak", atau "countdown sampai jam 15:30"

**To-Do & Pengingat (beda jelas)**
- 📝 **To-Do**: pekerjaan yang dicentang. Klik lingkaran centang → judul dicoret lalu turun ke bagian "Sudah selesai". Boleh pakai deadline + prioritas; balBul ngomel kalau telat
- 🔔 **Pengingat**: cuma bunyi di jam tertentu, tanpa centang (🔁 kalau berulang: tiap hari, hari kerja, atau tiap minggu)
- Notifikasi Windows/Mac + balon chat dengan tombol **Oke**, **Selesai**, **Tunda 10 mnt**
- Folder **Proyek** dengan deadline & progress bar, bisa dikerjakan bareng teman
- Kalender popup: libur nasional, cuti bersama, hari besar Islam, hari peringatan, tanggal Hijriah, dan deadline kamu
- Buat to-do/reminder dari HP atau web, robot di desktop langsung bilang "Oke, sudah kucatat …"
- Sinkron 2 arah dengan database Notion (opsional)

**Akun & teman**
- Login akun (Supabase): tugas, pengingat, dan warna balBul sinkron antara desktop, web, dan HP (Realtime + sinkron cadangan tiap 45 detik)
- **Pesan Teman**: tambah teman pakai kode teman, chat realtime dengan tanda terkirim / dibaca, notifikasi push ke HP
- **BalBul Share**: drag file ke robot → muncul QR; tombol **Share ke Teman** langsung membuka daftar teman untuk dipilih
- **BalBul Drop**: scan QR dari HP untuk kirim sampai 500 file ke laptop (masuk ke `Downloads/BalBul Drop`)

**Lainnya**
- Dashboard baru dengan sidebar, mode Terang / Gelap / Ikuti Windows, efek suara UI
- Cek update di Pengaturan → **Pasang & mulai ulang**

## Pasang (pengguna biasa)

1. Buka [Releases terbaru](https://github.com/bulbule/balbul-desktop/releases/latest), download `balBul-Setup.exe`.
2. Jalankan installer. Kalau muncul "Windows protected your PC", klik **More info → Run anyway** (aplikasinya belum ditandatangani).
3. Buka balBul, daftar/masuk akun di Dashboard supaya data sinkron ke HP.
4. Di HP: buka [web app](https://bulbule.github.io/balbul-desktop/), masuk dengan akun yang sama, lalu *Add to Home Screen*.

Tombol **X** di Dashboard hanya menyembunyikan jendela, balBul tetap jalan supaya pengingat tetap bunyi. Untuk benar-benar keluar: klik kanan balBul → **Keluar**.

## Jalankan dari kode (developer)

Syarat: Node.js sudah terpasang (cek dengan `node -v`).

```
npm install     # sekali saja, butuh internet
npm start       # jalankan balBul
npm test        # jalankan tes
npm run dist:win   # bikin installer Windows di folder dist/
npm run dist:mac   # bikin installer Mac (.dmg), harus di Mac
```

Push ke `main` otomatis membangun installer Windows (GitHub Actions) dan men-deploy folder `web/` ke GitHub Pages.

## Kalau ada masalah

| Masalah | Solusi |
|---|---|
| Link verifikasi email bilang "expired / invalid" | Link hanya bisa dipakai sekali dan ada batas waktunya. Coba langsung **Masuk**; kalau belum terverifikasi, daftar ulang untuk dapat link baru dan klik secepatnya |
| Karakter tidak kelihatan | Klik ikon balBul di system tray → **Tampilkan karakter**, atau Pengaturan → **Reset posisi** |
| Notifikasi tidak muncul | Windows: Settings → System → Notifications, pastikan tidak dalam mode Focus/Do Not Disturb |
| Tugas dari HP belum masuk ke desktop | Pastikan login akun yang sama dan ada internet; desktop menarik ulang data tiap 45 detik |
| `npm` tidak dikenali | Tutup dan buka lagi VS Code, atau install ulang Node.js |
| Mau lihat/hapus data lokal | `%APPDATA%\balbul-desktop\` |

## Struktur proyek

```
balbul-desktop/
├─ assets/               # ikon, 15 sprite ekspresi, efek suara
├─ src/
│  ├─ main.js            # otak: jendela, penyimpanan, pengingat, sinkron, share
│  ├─ preload.js         # jembatan aman antara tampilan dan otak
│  ├─ character/         # robot + balon chat + Tanya BalBul
│  └─ dashboard/         # Dashboard, akun, Pesan Teman, Pengaturan
├─ web/                  # web app (GitHub Pages)
├─ supabase/
│  ├─ functions/         # balbul-chat (AI via Groq), push (notifikasi HP)
│  └─ migrations/        # tabel & aturan keamanan database (RLS)
├─ resources/cloudflared # untuk BalBul Share / Drop
└─ test/
```

API key AI hanya disimpan sebagai secret di Supabase, tidak pernah ada di kode. Web app hanya memakai publishable key, keamanan data dijaga oleh RLS database.

## Donasi (untuk pemilik)

Bukti transfer dari tombol **Traktir balBul** masuk ke Supabase:
- Data donatur: Table Editor → `donations` (status awal `pending`)
- File bukti: Storage → bucket `donation-receipts` (privat), sesuai kolom `receipt_path`
- Ubah `status` jadi `approved` supaya nama donatur muncul di running text. Centang `hide_name` = tampil sebagai "Hamba Allah"
- Gambar QRIS: simpan sebagai `web/assets/qris.png`

## Rencana berikutnya

- Edit/hapus to-do lewat chat Tanya balBul
- Tugas bersama dengan teman lewat chat
- Animasi multi-frame
