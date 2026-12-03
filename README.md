# balBul Desktop Assistant

Robot pixel art kecil yang melayang di desktop Windows/Mac kamu. Tugasnya: nyimpen to-do list, ngingetin deadline, ngobrol lewat **Tanya BalBul (AI)**, chat sama teman, dan ngomel kalau tugas kamu ditunda-tunda.

**Versi terbaru: v1.0.19** (desktop) · **Web app v1.3.0** — lihat [CHANGELOG](CHANGELOG.md)

| | |
|---|---|
| ⬇️ Download installer | [Releases terbaru](https://github.com/bulbule/balbul-desktop/releases/latest) (`balBul-Setup.exe` untuk Windows) |
| 🌐 Web app / HP | [bulbule.github.io/balbul-desktop](https://bulbule.github.io/balbul-desktop/) — bisa di-*Add to Home Screen* di iPhone/Android |

## Fitur utama

**Robot di desktop**
- Karakter floating, selalu di atas jendela lain, bisa digeser sampai pojok layar (balon chat otomatis bergeser ke dalam)
- 15 ekspresi (idle, happy, reminder, urgent, marah, thinking, working, proud, encourage, wait, sleep, AFK, lembur, error, offline)
- Mata & badan bisa mengikuti kursor, warna balBul bisa diganti (ikut terlihat oleh teman)
- Klik 1x robot = kolom chat **Tanya BalBul**, klik 2x = buka Dashboard
- Countdown di atas kepala: ketik "countdown 5 menit", "timer 1 jam buat masak", atau "countdown sampai jam 15:30"

**To-do & pengingat**
- **Tugas** (ada deadline): diingatkan sebelum deadline, balBul marah kalau telat. Prioritas Low / Medium / High / Urgent
- **Pengingat biasa** (mis. "17.00 pulang ke MBS"): diulang sekali, tiap hari, hari kerja, atau tiap minggu
- Notifikasi Windows + balon chat dengan tombol **Oke**, **Selesai**, **Tunda 10 mnt**
- Buat to-do/reminder dari HP atau web, robot di desktop langsung bilang "Oke, sudah kucatat …"

**Tanya BalBul (AI)**
- Chat ke balBul untuk bikin reminder & to-do, contoh: "buat reminder sholat 5 waktu" atau "tambahin to-do, deadline 25 Desember"
- Ada di desktop dan menu **BalBul AI** di web app. Ketik "hapus chat" untuk mulai dari awal

**Akun & teman**
- Login akun (Supabase): tugas, pengingat, dan warna balBul sinkron antara desktop, web, dan HP (Realtime + sinkron cadangan tiap 45 detik)
- **Pesan Teman**: tambah teman pakai kode teman, chat realtime dengan tanda terkirim / dibaca, notifikasi push ke HP
- **BalBul Share**: drag file ke robot → muncul QR untuk dikirim ke teman
- **BalBul Drop**: scan QR dari HP untuk kirim sampai 20 file ke laptop (masuk ke `Downloads/BalBul Drop`)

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

## Rencana berikutnya

- Tugas bersama dengan teman lewat chat
- Installer Mac resmi di Releases
- Animasi multi-frame
