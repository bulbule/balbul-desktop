# Changelog

## v1.0.27 — 22 Desember 2026

- **BalBul Drop bisa banyak foto:** dari HP ke komputer sekarang sampai 500 file per sesi (sebelumnya 20), total tetap 2 GB.
- Kiriman banyak file cuma memunculkan satu notifikasi ringkasan, dan halaman di HP menampilkan hitungan file yang sedang dikirim.

## v1.0.26 — 22 Desember 2026

- **BalBul Drop muat file lebih besar:** dari HP ke komputer sekarang maksimal 500 MB per file (sebelumnya 95 MB) dan 2 GB per sesi (sebelumnya 500 MB). File dikirim per potongan, dan potongan yang gagal diulang otomatis.
- QR tidak mati di tengah kirim: masa berlaku 10 menit diperpanjang selama file masih dikirim (paling lama 1 jam).

## v1.0.25 — 8 Desember 2026

- **Pembatas tanggal di chat** (desktop & web), seperti WhatsApp: "Hari ini", "Kemarin", lalu "Senin, 8 Desember 2026" untuk yang lebih lama.
- **Foto proyek.** Di form proyek ada tombol foto (maks 12 MB). Fotonya otomatis dikompres di aplikasi sebelum diunggah: dipotong persegi di bagian tengah, dikecilkan ke 512x512, lalu disimpan sebagai WebP, jadi biasanya hanya puluhan KB dan tidak makan tempat di database. Fotonya tampil di chip folder dan kartu proyek, dan **otomatis jadi foto grup chat proyek** di daftar Pesan maupun di kepala percakapan. Tanpa foto, tetap memakai emoji seperti sebelumnya. Sama persis di desktop dan web.
- **Web di HP:** tombol **Home** dan **Keluar** dipindah dari header ke halaman **Profil**, supaya header tidak sesak. Di layar lebar tetap di header seperti biasa.
- Ikut terbawa: `balbul-chat` v8 (chat tidak lagi gagal saat jumlah tugas makin banyak) dan installer uji sekarang bernomor `-test.N` supaya auto-update tidak nyangkut di versi yang sama.

## v1.0.24 — 7 Desember 2026

- **To-Do dan Pengingat dibedakan jelas.** Daftar dibagi jadi To-Do dan Pengingat, dengan ikon garis (bukan emoji). To-Do punya kotak centang: diklik, judulnya dicoret lalu turun ke bagian "Sudah selesai". Pengingat tidak dicentang, pakai ikon lonceng dan tombol **Oke** kalau jamnya sudah lewat.
- **Filter Semua / To-Do / Pengingat** di halaman Hari ini dan Semua tugas (pilihan terakhir diingat).
- **Share ke Teman langsung ke daftar teman.** Setelah drag file ke robot dan klik Share ke Teman, halaman Teman langsung menampilkan daftar teman paling atas (disorot) dengan tombol "Kirim link". Judul & deskripsi halaman Teman dihapus, dan teks "null" yang nyasar di halaman itu sudah hilang.
- **balBul naik ke Dashboard.** Gambar robot di bawah chat Tanya balBul diganti robot aslinya: saat Dashboard dibuka, balBul di desktop terbang ke situ, lalu bereaksi waktu kamu ngobrol (tanda tanya saat mengetik, mikir saat menunggu, mata ^ ^ saat menjawab, loncat senang saat berhasil bikin to-do/pengingat). Dashboard ditutup atau di-minimize → balBul terbang balik ke tempatnya. Ukurannya ikut pengaturan **Ukuran karakter** dan berubah langsung saat slider digeser; kolom chat di atasnya ikut naik-turun memberi ruang. Bisa dimatikan di Pengaturan → "balBul pindah ke Dashboard".
- **balBul tidak terpotong lagi:** ada ruang aman di sekeliling robot, jadi cahaya, bayangan, badan condong ke kursor, dan animasi loncat tidak kepotong tepi jendela (di desktop maupun di Dashboard).
- **Tanya balBul paham kalender Indonesia.** AI sekarang membaca daftar libur nasional, cuti bersama, hari besar Islam (dengan tanggal Hijriah), dan hari peringatan yang tidak libur (Hari Ibu, Hari Guru, Hari Santri, dll) untuk 13 bulan ke depan. Bisa disuruh bikin reminder H-1 semua hari besar sekaligus dalam satu folder, plus to-do feed ucapan (ide konten + teks ucapan) kalau diminta. Satu chat bisa membuat sampai 80 item.
- **Tanya balBul bisa hapus & ubah:** "hapus yang tadi lalu bikin lagi", pindahkan ke folder, ganti jam/catatan. Program berisi 4 item atau lebih (diet, gym, belajar, minum air) otomatis dibuatkan folder; detail menu/gerakan masuk ke catatan, judul tetap singkat.
- **Fix bikin folder proyek** yang gagal tanpa pesan (aturan keamanan database menolak folder baru dibaca balik). Kalau ada error, pesannya sekarang tampil.
- Contoh/placeholder di app & web diganti yang umum.
- **Kelola proyek langsung di Dashboard** (sama dengan web app): Edit (nama, ikon, deadline), Arsipkan/Aktifkan, Hapus (pemilik) atau Keluar (anggota), ajak teman, keluarkan anggota, dan tampilkan proyek yang diarsipkan.
- **Chat grup proyek:** begitu teman diajak ke proyek, otomatis ada grup chat dengan nama proyek di Pesan Teman (desktop & web). Teman yang diajak dapat notifikasi (balon robot desktop + notifikasi HP) lewat pesan sambutan di grup. Nama pengirim tampil di tiap pesan grup.
- **Rutinitas kesehatan lewat chat:** minum air (takaran gelas/liter, tiap jam di jam produktif), program diet, dan jadwal gym.
- **Installer baru:** Bahasa Indonesia, halaman sapaan balBul, header bergambar balBul di langit malam, ikon installer balBul, halaman selesai dengan centang "Buka balBul sekarang", dan halaman hapus aplikasi yang senada.
- Kalender popup: titik ungu untuk hari peringatan, ditambah awal Rajab, 10 malam terakhir Ramadhan, awal Dzulhijjah, dan Tarwiyah (perkiraan).

## Web v1.6.0 — 7 Desember 2026

- **Traktir balBul (donasi QRIS):** tombol di menu (Donate), footer, dan tombol melayang di pojok kiri bawah. Popup berisi QRIS, ucapan terima kasih, running text nama donatur, dan form unggah bukti transfer (nama, nominal & pesan opsional, bisa tampil sebagai "Hamba Allah"). Bukti disimpan privat di Supabase; nama tampil di running text setelah disetujui pemilik.

## v1.0.23 — 5 Desember 2026

- **Sinkron Notion (2 arah):** di Pengaturan → Sinkron Notion, tempel token integrasi Notion dan link database. To-do & pengingat balBul masuk ke Notion, baris baru di Notion masuk ke balBul, dan centang/judul/tanggal/hapus ikut di kedua sisi (cek tiap 2 menit, dan beberapa detik setelah ada perubahan di balBul). Kolom "Selesai", "Deadline", dan "balBul ID" dibuat otomatis di database. Token disimpan terenkripsi di komputer. Tugas bersama teman tidak ikut.

## v1.0.22 — 5 Desember 2026

- **BalBul Drop di Mac:** file yang diseret ke robot sekarang bisa diterima. Sebelumnya di Mac jendela robot yang "tembus klik" tidak menerima event drag dari macOS, jadi drop tidak pernah terdeteksi. Sekarang posisi kursor dicek tiap 60 ms (khusus Mac) dan robot langsung siap menerima file begitu kursor ada di atasnya.

## Web v1.5.0 — 5 Desember 2026

- **Hero pixel art:** gambar booth BalBul sekarang versi pixel art (±95 KB total). BalBul punya satu tangan bulat di samping yang geser-geser kayak pegang mouse, donat putih di bawahnya dengan cahaya biru berdenyut, mata kedip dan ngikutin kursor per 1 piksel. Ruangan dalam booth lebih terang, tepi gambar bersih tanpa titik hitam.
- **Daun pixel** di pojok hero, goyang 2 frame.
- **Tema pixel di seluruh landing:** latar lavender nyambung dari hero sampai footer; kartu fitur, nomor langkah, tab, dan panel Cara Pasang bergaya pixel (sudut tegas, bayangan kotak); judul section pakai font Pixelify Sans. Section Cara Pasang tidak lagi navy gelap.
- **Link download Mac Intel** dipasang lagi di panduan Mac (sempat hilang di v1.4.2 bersama section download).

## Web v1.4.2 — 5 Desember 2026

- Section "Get balBul for Desktop" dihapus karena tombol download sudah ada di hero. Menu **Download** dan tombol **Download App** di header sekarang mengarah ke tombol download di hero.
- Chip **How to Install** (menggantikan "Sync with Friends") langsung turun ke bagian cara pasang.
- Chip versi **Latest v1.0.xx** (menggantikan "Always with You") otomatis mengikuti rilis terbaru di GitHub; tanggal rilis muncul saat disorot.
- **3 Platforms** menampilkan info Windows 10/11, macOS 12+ (Apple Silicon & Intel), dan Web (HP & browser) saat disorot mouse atau di-tap.

## Web v1.4.1 — 5 Desember 2026

- **Landing page baru:** header kapsul melayang (Features, How to Use, Download, Support, Log in, Download App), background gradasi lavender dengan sinar halus, judul "Your Little Assistant, Everywhere.", tombol Download for Windows/macOS, chip fitur, dan baris info. Gambar 3D booth BalBul (render Blender, WebP ±64 KB / ±127 KB untuk layar retina) dengan mata BalBul yang kedip, lirik-lirik sendiri, dan ngikutin kursor. Daun blur di pojok layar bergoyang pelan. Animasi mati otomatis kalau pengguna memilih "kurangi gerakan".
- **Tanya BalBul di HP:** chat sekarang satu layar penuh, tanpa kotak di dalam kotak. Sapaan, tombol Home/Keluar, judul, dan teks petunjuk disembunyikan saat di tab BalBul AI; menu tab dirampingkan; tombol contoh cepat jadi satu baris yang bisa digeser; kolom ketik menempel di bawah. Tampilan desktop tidak berubah.

## v1.0.21 — 4 Desember 2026

- **Kalender popup:** klik hari & tanggal di bawah "Selamat pagi" (Dashboard) untuk membuka kalender bulanan. Tiap tanggal menampilkan tanggal Hijriah kecil dan titik penanda: merah = libur nasional, oranye = cuti bersama, hijau = hari besar Islam, biru = deadline/pengingat (termasuk deadline proyek). Klik tanggal untuk melihat rinciannya, ada juga daftar "Tanggal penting" per bulan.
- Libur nasional & cuti bersama 2026 dan 2027 sesuai SKB 3 Menteri. Tanggal Hijriah mengikuti penetapan Indonesia (dikoreksi dari tanggal SKB, mis. 1 Syawal 1448 H = 10 Maret 2027); hari besar Islam yang bukan tanggal merah (awal Ramadhan, Nuzulul Quran, Arafah, Asyura, Nisfu Sya'ban) ditandai perkiraan.
- Di bawah "Selamat pagi" sekarang juga tampil tanggal Hijriah hari ini.
- Web: deploy web otomatis diulang setelah proses Pages bawaan GitHub selesai, supaya web app tidak tertimpa halaman README.

## v1.0.20 — 4 Desember 2026

- **Folder Proyek:** To-Do bisa dikelompokkan ke folder proyek (misal 🎉 Milad Malika) dengan deadline proyek dan progress bar (contoh: 1 dari 3 selesai). Reminder tetap satu daftar, tapi bisa "nempel" ke proyek supaya ikut terlihat di foldernya. Tugas yang tidak masuk proyek ada di **Umum**.
- **Kerja bareng:** pemilik proyek bisa mengajak teman (web app → pilih proyek → Ajak teman). Anggota bisa melihat, menambah, dan mencentang to-do di proyek itu; semuanya realtime.
- **BalBul AI bikin proyek:** "buat proyek Milad Malika deadline 20 Desember: edit video, desain poster" → folder + to-do langsung jadi. Bisa juga "tambahin ke proyek milad …".
- **Desktop:** di "Semua tugas" ada baris folder proyek, header proyek (deadline, progress, anggota), pilihan Proyek di form tugas, dan to-do teman di proyek bersama bisa dicentang.
- **Perbaikan geser robot:** setelah robot diseret lalu dilepas, tidak ada lagi "bayangan" robot 1 frame di atas sebelum pindah ke posisi kursor (isi jendela disembunyikan sebentar saat jendela dibesarkan lagi).
- **Web app v1.4.0:** folder proyek lengkap (buat, edit, arsip, hapus, ajak/keluarkan teman). Foto profil di **Pesan** sekarang ikut warna balBul custom teman. Perbaikan: web yang dibuka dalam keadaan sudah login tidak lagi error di percobaan masuk pertama.

## v1.0.19 — 3 Desember 2026

- **Catatan dari HP/web langsung disapa balBul:** begitu kamu menambah reminder atau to-do dari web/HP (atau lewat Tanya BalBul), robot di desktop bilang "Oke, sudah kucatat …" (dengan bunyi). Sinkron pertama saat app baru dibuka tidak ikut diumumkan.
- **Sinkron cadangan:** selain Realtime, desktop menarik data akun tiap 45 detik dan langsung saat internet kembali, jadi tetap up to date walau sinyal Realtime terlewat (laptop tidur, Wi-Fi putus).
- **Web app v1.3.0 – Tanya BalBul:** menu baru **BalBul AI** di web/HP. Chat untuk membuat reminder & to-do (fungsi `balbul-chat` yang sama dengan desktop), tombol contoh cepat, riwayat tersimpan di perangkat, ketik "hapus chat" untuk mulai dari awal.

## v1.0.18 — 3 Desember 2026

- **Perbaikan pengingat yang terus muncul lagi:** tombol **Oke** dan **Tunda 10 mnt** sekarang benar-benar menutup pengingat. Penyebab 1: pengingat berulang (harian/mingguan) memajukan jadwalnya tanpa memperbarui `updated_at`, sehingga sinkron akun mengembalikan jam lama dan pengingat berbunyi lagi setiap 10 detik. Penyebab 2: data dari cloud menimpa status lokal "sudah diingatkan / ditunda". Penyebab 3: setelah klik Oke, balon pengingat yang sama dikirim ulang ke robot. Sekarang jadwal maju ikut tersinkron, status lokal digabung (bukan ditimpa), versi di komputer yang lebih baru tidak tertimpa data lama, dan balon untuk tugas itu dihapus saat Oke/Tunda/Selesai diklik.
- **Tampilan notifikasi baru:** semua balon di robot (pengingat, deadline, chat teman, BalBul Drop) memakai gaya chat Tanya BalBul: panel navy agak transparan, garis tipis warna balBul yang menyala lembut.
- **BalBul Drop banyak file:** drag sampai 20 file sekaligus ke robot. QR sekarang membuka halaman **BalBul Drop** berisi daftar file, lalu tiap file di-download satu per satu (tidak langsung mengunduh).
- **Chat robot:** tanda tanya di kepala hanya muncul ±2,5 detik saat chat dibuka (dan tidak lagi terpotong di tepi layar). Saat BalBul selesai menjawab, matanya jadi senyum ^ ^ sebentar. Ketik "hapus chat" untuk menghapus percakapan (ikut terhapus di Dashboard). Panah scrollbar di riwayat chat disembunyikan.
- **Keamanan:** jendela robot & Dashboard tidak bisa lagi berpindah halaman atau membuka jendela baru (misalnya file yang tidak sengaja di-drop di luar robot).
- **Countdown:** ketik di chat robot "countdown 5 menit", "hitung mundur 30 detik", "timer 1 jam buat masak", atau "countdown sampai jam 15:30". Timer tampil di atas kepala BalBul, berbunyi saat habis. Klik 2x timer atau ketik "stop countdown" untuk berhenti.

## v1.0.17 — 3 Desember 2026

- **Tanya BalBul (AI):** klik sekali robot untuk membuka kolom chat, klik dua kali untuk membuka aplikasi. Jawaban dari Groq lewat Supabase Edge Function `balbul-chat` dengan sesi akun yang login; API key hanya tersimpan sebagai secret di server.
- **Buat To-Do & Reminder lewat chat:** contoh "buat reminder sholat 5 waktu" atau "tambahin to-do, deadline 25 Desember". Data benar-benar disimpan ke tabel tugas yang sudah ada (atas nama akun, mengikuti aturan keamanan database), lalu muncul di desktop dan web. BalBul hanya mengonfirmasi setelah data tersimpan; di panel chat muncul tombol "✅ … ditambahkan · Lihat".
- **Tampilan Dashboard baru:** sidebar dengan ikon, sapaan + ringkasan tugas, daftar tugas yang lebih bersih, dan panel **Tanya balBul** di kanan yang selalu tampil di semua halaman. Menu "Chat realtime" berganti nama menjadi **Pesan Teman**. Enter untuk kirim, Shift+Enter baris baru.
- **Mode Terang / Gelap / Ikuti Windows** di Pengaturan.
- **Efek suara UI sci-fi** (uisfx.com, lisensi CC0) untuk chat, klik menu, centang tugas, dll., dengan saklar "Efek suara UI" di Pengaturan. Bunyi pengingat dan pesan teman memakai suara notifikasi baru.
- **Cek update manual** di Pengaturan: lihat versi terpasang, cek versi terbaru, lalu "Pasang & mulai ulang".
- **Perbaikan sinkron tugas akun:** sebelumnya mengunggah tugas lokal memakai upsert yang ditolak database (403) sehingga seluruh sinkron berhenti dan tugas dari web/BalBul tidak masuk ke desktop. Sekarang tugas baru di-insert, perubahan hanya mengirim kolom yang boleh diubah, dan satu kegagalan tidak menghentikan sinkron.

## v1.0.16 — 24 November 2026

- Perbaiki halaman Pesan di dashboard yang berkedip dan menghapus teks yang sedang diketik. Penyebabnya app terus menyambung ulang channel chat dan menggambar ulang halaman (log Supabase: ratusan error "Too many joins on this socket"). Sekarang channel chat tidak digabung ulang kalau sudah tersambung, halaman chat tidak digambar ulang oleh event latar belakang (sinkron tugas, timer), dan draft ketikan, isi pesan, fokus, serta posisi scroll dipertahankan kalaupun digambar ulang. Jeda sambung ulang tidak lagi di-reset oleh satu channel.
- Balon QR Share dan balon chat dikecilkan; ruang kosong di balon chat (spasi antar elemen) dihapus; ikon pesan di depan nama pengirim diperbesar.

## v1.0.15 — 24 November 2026

- Perbaiki drag balBul yang berat dan tidak ikut kursor: selama diseret, jendela karakter yang besar dan transparan dikecilkan sebesar robot (robot tidak bergeser), posisi diambil dari kursor OS di proses utama dan digerakkan sekali per frame layar. Jendela dibesarkan lagi untuk balon chat/QR saat dilepas; balon disembunyikan selama diseret.
- Tambahkan migrasi database yang dibutuhkan sinkron akun: kolom tugas pribadi `kind`/`repeat`/`reminder_at`, `profiles` masuk Realtime (mencegah status macet di "Connecting"), dan `due_at` terisi otomatis dari `reminder_at` agar notifikasi push pengingat ke HP tetap jalan.

## v1.0.14 — 23 November 2026

- Gerakkan karakter dengan posisi kursor OS langsung agar drag tetap responsif dan tidak tertahan batas monitor awal; klik karakter dan file drop tetap tersedia.
- Tampilkan sapaan “Halo, saya BalBul, asisten reminder kecilmu.” hanya pada peluncuran pertama.

## v1.0.13 — 23 November 2026

- Tambahkan tanda pesan desktop sedang dikirim, terkirim, dan dibaca. Status dibaca mengikuti `last_read_at` anggota chat yang sudah dipakai web.

## v1.0.12 — 23 November 2026

- Sinkronkan warna BalBul dan tugas/pengingat personal antara desktop dan web memakai akun Supabase yang sama. Data tugas lokal dipisahkan per akun pada perangkat.
- Posisikan BalBul ke tepi layar dengan balon chat mengarah ke bagian dalam; gerakkan jendela dengan pembaruan per frame agar drag lebih ringan.
- Ganti scrollbar balon chat menjadi garis tipis minimalis dan tampilkan tautan pesan web sebagai banner yang bisa dibuka.

## BalBul Share

- Add drag-and-drop QR file sharing through a 10-minute Cloudflare Quick Tunnel.
- Bundle official Cloudflare `cloudflared` binaries for Windows x64 and macOS x64/arm64. Release binaries add about 55 MB raw to Windows and 82 MB raw to each Mac build before installer compression.
- Share one file at a time, with a random 128-bit download token, streamed transfer, expiry cleanup, and a friend-chat picker.
- Deliver shared files as rich chat cards with sender, filename, size, QR code, and a clickable download button in desktop and web chat; show the same QR and download action in the recipient's BalBul character notification.
- Add a BalBul Drop receiver in the desktop dashboard. A phone can scan a temporary QR, pick files in its browser, and upload directly into Downloads/BalBul Drop without installing an app or signing into a cloud drive.
- Limit receive links to 10 minutes, 95 MiB per file, 500 MiB total, and 20 files per session; stream uploads to disk and keep the local server bound to 127.0.0.1.
- Make ordinary HTTP and HTTPS URLs clickable in desktop and web chat, with a lightweight domain preview tile that does not contact a third-party preview service.
- Use the BalBul robot artwork on the Windows NSIS installer's welcome and completion sidebar.
- Load Supabase JS from the packaged dependency directly so the account screen works in both development and installed builds.
- Windows NSIS sidebar art is stored as a 164 × 314 BMP (154,542 bytes) to match the installer panel dimensions.
- Local Windows NSIS build with BalBul install artwork: `balBul-Setup.exe` is 139,097,513 bytes (132.66 MiB), about 202 KiB larger than the previous local build. No new npm dependency was added. The bundled Windows cloudflared binary itself is 55,483,112 bytes.
