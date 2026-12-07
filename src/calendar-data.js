'use strict';
// Data kalender balBul: libur nasional & cuti bersama (SKB 3 Menteri), hari besar Islam,
// dan tanggal Hijriah. Dipakai popup kalender di Dashboard. Fungsi murni supaya bisa dites.
//
// Sumber libur:
// - 2026: SKB 3 Menteri No. 1497/2/5 Tahun 2025 (17 libur nasional, 8 cuti bersama)
// - 2027: SKB 3 Menteri No. 1205/3/2 Tahun 2026, diumumkan Kemenko PMK 15 Sep 2026
//   (18 libur nasional, 8 cuti bersama)
// Tambahkan tahun berikutnya di HOLIDAYS saat SKB baru terbit.
(function (root) {
  // type: 'national' = libur nasional (tanggal merah), 'leave' = cuti bersama.
  // islam: true kalau termasuk hari besar Islam.
  const HOLIDAYS = {
    2026: [
      ['01-01', 'national', 'Tahun Baru 2026 Masehi'],
      ['01-16', 'national', "Isra Mi'raj Nabi Muhammad SAW", true],
      ['02-16', 'leave', 'Cuti bersama Tahun Baru Imlek'],
      ['02-17', 'national', 'Tahun Baru Imlek 2577 Kongzili'],
      ['03-18', 'leave', 'Cuti bersama Nyepi'],
      ['03-19', 'national', 'Hari Suci Nyepi (Tahun Baru Saka 1948)'],
      ['03-20', 'leave', 'Cuti bersama Idul Fitri', true],
      ['03-21', 'national', 'Idul Fitri 1447 H', true],
      ['03-22', 'national', 'Idul Fitri 1447 H', true],
      ['03-23', 'leave', 'Cuti bersama Idul Fitri', true],
      ['03-24', 'leave', 'Cuti bersama Idul Fitri', true],
      ['04-03', 'national', 'Wafat Yesus Kristus'],
      ['04-05', 'national', 'Kebangkitan Yesus Kristus (Paskah)'],
      ['05-01', 'national', 'Hari Buruh Internasional'],
      ['05-14', 'national', 'Kenaikan Yesus Kristus'],
      ['05-15', 'leave', 'Cuti bersama Kenaikan Yesus Kristus'],
      ['05-27', 'national', 'Idul Adha 1447 H', true],
      ['05-28', 'leave', 'Cuti bersama Idul Adha', true],
      ['05-31', 'national', 'Hari Raya Waisak 2570 BE'],
      ['06-01', 'national', 'Hari Lahir Pancasila'],
      ['06-16', 'national', 'Tahun Baru Islam 1448 H', true],
      ['08-17', 'national', 'Hari Kemerdekaan RI'],
      ['08-25', 'national', 'Maulid Nabi Muhammad SAW', true],
      ['12-24', 'leave', 'Cuti bersama Natal'],
      ['12-25', 'national', 'Hari Raya Natal'],
    ],
    2027: [
      ['01-01', 'national', 'Tahun Baru 2027 Masehi'],
      ['01-05', 'national', "Isra Mi'raj Nabi Muhammad SAW 1448 H", true],
      ['02-05', 'leave', 'Cuti bersama Tahun Baru Imlek'],
      ['02-06', 'national', 'Tahun Baru Imlek 2578 Kongzili'],
      ['03-08', 'national', 'Hari Suci Nyepi (Tahun Baru Saka 1949)'],
      ['03-09', 'leave', 'Cuti bersama Idul Fitri', true],
      ['03-10', 'national', 'Idul Fitri 1448 H', true],
      ['03-11', 'national', 'Idul Fitri 1448 H', true],
      ['03-12', 'leave', 'Cuti bersama Idul Fitri', true],
      ['03-15', 'leave', 'Cuti bersama Idul Fitri', true],
      ['03-25', 'leave', 'Cuti bersama Wafat Yesus Kristus'],
      ['03-26', 'national', 'Wafat Yesus Kristus'],
      ['03-28', 'national', 'Kebangkitan Yesus Kristus (Paskah)'],
      ['05-01', 'national', 'Hari Buruh Internasional'],
      ['05-06', 'national', 'Kenaikan Yesus Kristus'],
      ['05-17', 'national', 'Idul Adha 1448 H', true],
      ['05-18', 'leave', 'Cuti bersama Idul Adha', true],
      ['05-19', 'leave', 'Cuti bersama Waisak'],
      ['05-20', 'national', 'Hari Raya Waisak 2571 BE'],
      ['06-01', 'national', 'Hari Lahir Pancasila'],
      ['06-06', 'national', 'Tahun Baru Islam 1449 H', true],
      ['08-15', 'national', 'Maulid Nabi Muhammad SAW', true],
      ['08-17', 'national', 'Hari Kemerdekaan RI'],
      ['12-24', 'leave', 'Cuti bersama Natal'],
      ['12-25', 'national', 'Hari Raya Natal'],
      ['12-26', 'national', "Isra Mi'raj Nabi Muhammad SAW 1449 H", true],
    ],
  };

  // Titik acuan kalender Hijriah Indonesia (dari tanggal SKB). Intl memakai Umm al-Qura
  // yang kadang selisih 1 hari dengan penetapan Kemenag; dekat titik acuan, selisihnya dikoreksi.
  const HIJRI_ANCHORS = [
    ['2026-01-16', 7, 27], ['2026-03-21', 10, 1], ['2026-05-27', 12, 10], ['2026-06-16', 1, 1], ['2026-08-25', 3, 12],
    ['2027-01-05', 7, 27], ['2027-03-10', 10, 1], ['2027-05-17', 12, 10], ['2027-06-06', 1, 1], ['2027-08-15', 3, 12], ['2027-12-26', 7, 27],
  ];

  const HIJRI_MONTHS = ['Muharram', 'Safar', "Rabi'ul Awal", "Rabi'ul Akhir", 'Jumadil Awal', 'Jumadil Akhir', 'Rajab', "Sya'ban", 'Ramadhan', 'Syawal', "Dzulqa'dah", 'Dzulhijjah'];

  const pad = (n) => String(n).padStart(2, '0');
  const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const atNoon = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d, 12); };
  const DAY = 86400000;

  let fmt = null;
  function rawHijri(date) {
    try {
      fmt = fmt || new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { day: 'numeric', month: 'numeric', year: 'numeric' });
      const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
      return { day: Number(parts.day), month: Number(parts.month), year: Number(String(parts.year).replace(/\D/g, '')) };
    } catch (_) { return null; }
  }

  // Awal bulan Hijriah: default dari Umm al-Qura, lalu diganti dengan awal bulan versi Indonesia
  // yang diturunkan dari titik acuan SKB. Tanggal Hijriah = hari ke-n sejak awal bulan terakhir.
  let monthStarts = null;
  function buildMonthStarts() {
    const starts = new Map(); // "tahun-bulan" -> waktu tengah hari awal bulan
    const from = new Date(2025, 0, 1, 12), to = new Date(2029, 0, 1, 12);
    for (let t = from.getTime(); t <= to.getTime(); t += DAY) {
      const raw = rawHijri(new Date(t));
      if (raw && raw.day === 1) starts.set(`${raw.year}-${raw.month}`, { t, fixed: false });
    }
    for (const [key, month, day] of HIJRI_ANCHORS) {
      const date = atNoon(key);
      const raw = rawHijri(date);
      if (!raw) continue;
      // tahun Hijriah bulan acuan: ikuti raw, kecuali raw sudah/masih beda bulan di batas tahun
      let year = raw.year;
      if (raw.month === 12 && month === 1) year += 1;
      if (raw.month === 1 && month === 12) year -= 1;
      starts.set(`${year}-${month}`, { t: date.getTime() - (day - 1) * DAY, fixed: true });
    }
    monthStarts = [...starts.entries()].map(([k, v]) => { const [y, m] = k.split('-').map(Number); return { y, m, t: v.t, fixed: v.fixed }; }).sort((x, y) => x.t - y.t);
    // bulan Hijriah selalu 29 atau 30 hari: rapikan awal bulan non-acuan di sekitar titik acuan
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 1; i < monthStarts.length; i++) {
        const prev = monthStarts[i - 1], cur = monthStarts[i];
        const len = Math.round((cur.t - prev.t) / DAY);
        if (len > 30) { if (!prev.fixed) prev.t = cur.t - 30 * DAY; else if (!cur.fixed) cur.t = prev.t + 30 * DAY; }
        else if (len < 29) { if (!cur.fixed) cur.t = prev.t + 29 * DAY; else if (!prev.fixed) prev.t = cur.t - 29 * DAY; }
      }
    }
  }

  function hijriFor(date) {
    const t = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12).getTime();
    if (!monthStarts) buildMonthStarts();
    let cur = null;
    for (const s of monthStarts) { if (s.t <= t + DAY / 4) cur = s; else break; }
    if (cur && t - cur.t < 31 * DAY) {
      const day = Math.round((t - cur.t) / DAY) + 1;
      return { day, month: cur.m, year: cur.y, monthName: HIJRI_MONTHS[cur.m - 1] || '' };
    }
    const raw = rawHijri(new Date(t));
    if (!raw) return null;
    return { ...raw, monthName: HIJRI_MONTHS[raw.month - 1] || '' };
  }

  // Hari besar Islam lain (bukan tanggal merah), dihitung dari tanggal Hijriah: perkiraan.
  const ISLAMIC_DAYS = [
    [7, 1, 'Awal bulan Rajab'],
    [8, 15, "Nisfu Sya'ban"],
    [9, 1, 'Awal Ramadhan'],
    [9, 17, 'Nuzulul Quran'],
    [9, 21, 'Awal 10 malam terakhir Ramadhan (Lailatul Qadar)'],
    [12, 1, 'Awal Dzulhijjah (puasa 10 hari pertama)'],
    [12, 8, 'Hari Tarwiyah'],
    [12, 9, 'Hari Arafah'],
    [1, 10, "Hari Asyura"],
  ];

  // Hari peringatan nasional/internasional yang BUKAN tanggal merah (tanggal tetap tiap tahun).
  // Berguna untuk konten media sosial & reminder kerja walaupun kantor tidak libur.
  const OBSERVANCES = [
    ['01-03', 'Hari Amal Bakti Kementerian Agama'],
    ['01-25', 'Hari Gizi Nasional'],
    ['02-09', 'Hari Pers Nasional'],
    ['02-21', 'Hari Peduli Sampah Nasional'],
    ['03-08', 'Hari Perempuan Internasional'],
    ['03-09', 'Hari Musik Nasional'],
    ['03-30', 'Hari Film Nasional'],
    ['04-07', 'Hari Kesehatan Sedunia'],
    ['04-21', 'Hari Kartini'],
    ['04-22', 'Hari Bumi'],
    ['05-02', 'Hari Pendidikan Nasional'],
    ['05-20', 'Hari Kebangkitan Nasional'],
    ['06-05', 'Hari Lingkungan Hidup Sedunia'],
    ['06-29', 'Hari Keluarga Nasional'],
    ['07-01', 'Hari Bhayangkara'],
    ['07-23', 'Hari Anak Nasional'],
    ['08-14', 'Hari Pramuka'],
    ['08-18', 'Hari Konstitusi'],
    ['09-09', 'Hari Olahraga Nasional'],
    ['09-24', 'Hari Tani Nasional'],
    ['10-01', 'Hari Kesaktian Pancasila'],
    ['10-02', 'Hari Batik Nasional'],
    ['10-05', 'Hari TNI'],
    ['10-22', 'Hari Santri Nasional'],
    ['10-28', 'Hari Sumpah Pemuda'],
    ['11-10', 'Hari Pahlawan'],
    ['11-12', 'Hari Kesehatan Nasional & Hari Ayah Nasional'],
    ['11-25', 'Hari Guru Nasional'],
    ['12-03', 'Hari Disabilitas Internasional'],
    ['12-19', 'Hari Bela Negara'],
    ['12-22', 'Hari Ibu'],
  ];

  // Semua keterangan untuk satu tanggal (tanpa deadline): [{ type, name, islam, approx }]
  function eventsFor(date) {
    const list = [];
    const year = HOLIDAYS[date.getFullYear()] || [];
    const md = `${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    for (const [day, type, name, islam] of year) if (day === md) list.push({ type, name, islam: !!islam, approx: false });
    const h = hijriFor(date);
    if (h) for (const [m, d, name] of ISLAMIC_DAYS) {
      if (h.month === m && h.day === d && !list.some((e) => e.name.includes(name))) list.push({ type: 'islamic', name, islam: true, approx: true });
    }
    for (const [day, name] of OBSERVANCES) if (day === md) list.push({ type: 'observance', name, islam: false, approx: false });
    return list;
  }

  // Semua tanggal penting dari `from` sampai `days` hari ke depan (dipakai AI balBul).
  function upcoming(from, days) {
    const out = [];
    const start = new Date(from.getFullYear(), from.getMonth(), from.getDate(), 12);
    for (let i = 0; i < days; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i, 12);
      for (const e of eventsFor(d)) out.push({ date: keyOf(d), ...e, official: hasHolidayData(d.getFullYear()) || e.type === 'observance' || e.type === 'islamic' });
    }
    return out;
  }

  const hasHolidayData = (year) => !!HOLIDAYS[year];

  const api = { HOLIDAYS, OBSERVANCES, hijriFor, eventsFor, upcoming, hasHolidayData, keyOf, HIJRI_MONTHS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.balbulCalendar = api;
})(typeof window !== 'undefined' ? window : globalThis);
