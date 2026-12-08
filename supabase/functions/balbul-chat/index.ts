import { createClient } from "npm:@supabase/supabase-js@2";
import "./calendar-data.js"; // salinan src/calendar-data.js (libur, hari besar Islam, Hijriah, hari peringatan)

type CalEvent = { date: string; type: string; name: string; islam: boolean; approx: boolean; official: boolean };
const CAL = (globalThis as unknown as { balbulCalendar: { upcoming: (from: Date, days: number) => CalEvent[]; hijriFor: (d: Date) => { day: number; monthName: string; year: number } | null } }).balbulCalendar;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
  "Vary": "Origin",
};

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const MODEL = "openai/gpt-oss-120b";
const MAX_ITEMS = 80; // cukup untuk "semua hari besar setahun" (reminder H-1 + to-do konten)
const REPEATS = ["none", "daily", "weekdays", "weekly"] as const;
const PRIORITIES = ["low", "medium", "high", "urgent"] as const;

type Repeat = typeof REPEATS[number];
type Priority = typeof PRIORITIES[number];
type ChatMessage = { role: string; content?: string | null; tool_calls?: unknown; tool_call_id?: string };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

function jwtPayload(authHeader: string | null): Record<string, unknown> | null {
  const match = authHeader?.match(/^Bearer\s+([\w-]+\.[\w-]+\.[\w-]+)$/i);
  if (!match) return null;
  try {
    // Supabase's gateway verifies the JWT signature when verify_jwt is enabled.
    const part = match[1].split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(part));
  } catch {
    return null;
  }
}

function isSignedInUser(payload: Record<string, unknown> | null): boolean {
  return !!payload && payload.role === "authenticated" &&
    typeof payload.sub === "string" && payload.sub.length > 0 &&
    payload.is_anonymous !== true;
}

// ---------- waktu: model memakai jam lokal pengguna, server menyimpan UTC ----------
function clampOffset(value: unknown): number {
  // getTimezoneOffset(): menit, UTC - lokal (WIB = -420)
  const n = Number(value);
  return Number.isFinite(n) && Math.abs(n) <= 14 * 60 ? Math.round(n) : -420;
}

function localNow(offset: number): Date {
  return new Date(Date.now() - offset * 60_000); // jam lokal disimpan di field UTC
}

function fmtLocal(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  const days = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
  return `${days[d.getUTCDay()]}, ${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

function localToUtc(local: unknown, offset: number): Date | null {
  if (typeof local !== "string") return null;
  const m = local.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?$/);
  if (!m) return null;
  const hour = m[4] ? Number(m[4]) : 23;
  const minute = m[4] ? Number(m[5]) : 59; // tanggal tanpa jam = akhir hari
  const date = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], hour, minute) + offset * 60_000);
  return Number.isNaN(date.getTime()) ? null : date;
}

function localDay(date: Date, offset: number): number {
  return new Date(date.getTime() - offset * 60_000).getUTCDay();
}

// Reminder berulang yang jamnya sudah lewat: geser ke jadwal berikutnya yang akan datang.
function nextOccurrence(date: Date, repeat: Repeat, offset: number): Date {
  const next = new Date(date);
  const step = repeat === "weekly" ? 7 : 1;
  for (let i = 0; i < 400 && next.getTime() <= Date.now(); i++) next.setUTCDate(next.getUTCDate() + step);
  if (repeat === "weekdays") {
    while ([0, 6].includes(localDay(next, offset))) next.setUTCDate(next.getUTCDate() + 1);
  }
  return next;
}

function whenLabel(date: Date | null, offset: number): string {
  if (!date) return "";
  return fmtLocal(new Date(date.getTime() - offset * 60_000));
}

const REPEAT_LABEL: Record<Repeat, string> = {
  none: "",
  daily: "setiap hari",
  weekdays: "setiap hari kerja",
  weekly: "setiap minggu",
};

// ---------- kalender untuk AI ----------
const DAY_NAMES = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const TYPE_LABEL: Record<string, string> = {
  national: "LIBUR nasional",
  leave: "cuti bersama",
  islamic: "hari besar Islam, tidak libur, perkiraan",
  observance: "hari peringatan, tidak libur",
};
function calendarText(local: Date, days = 400): string {
  try {
    // Server memakai UTC; `local` berisi jam lokal pengguna di field UTC.
    const today = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), 12));
    const events = CAL.upcoming(today, days);
    const seen = new Set<string>();
    const lines: string[] = [];
    for (const e of events) {
      if (e.type === "leave" && /Idul Fitri|Idul Adha/.test(e.name) && seen.has(e.name)) continue;
      seen.add(e.name);
      const [y, m, d] = e.date.split("-").map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d, 12));
      const hj = e.islam ? CAL.hijriFor(dt) : null; // tanggal Hijriah hanya untuk hari besar Islam (hemat token)
      const hijri = hj ? `, ${hj.day} ${hj.monthName} ${hj.year} H` : "";
      lines.push(`${e.date} (${DAY_NAMES[dt.getUTCDay()]}${hijri}): ${e.name} [${TYPE_LABEL[e.type] || e.type}${e.official ? "" : ", tanggal libur resmi tahun ini belum terbit"}]`);
    }
    return lines.join("\n");
  } catch (error) {
    console.error("calendar_failed", error instanceof Error ? error.message : "unknown");
    return "(kalender tidak tersedia)";
  }
}

// ---------- hemat token ----------
// Groq (tier gratis) membatasi ~8.000 token per menit per request. Kalender setahun + daftar tugas
// + skema tool bisa melewati batas itu dan membuat SEMUA chat gagal (HTTP 413). Jadi konteks berat
// hanya dikirim kalau pesannya memang butuh.
const DATE_WORDS = /(libur|hari besar|hari raya|tanggal merah|kalender|idul|lebaran|ramadhan|puasa|imlek|natal|nyepi|waisak|maulid|isra|tahun baru|hijriah|muharram|syawal|dzulhijjah|kemerdekaan|17 agustus|peringatan|hari (ibu|guru|santri|pahlawan|kartini|batik|anak|pers|buruh)|cuti|konten|feed|ucapan|tahun ini|setahun|bulan depan|minggu depan|kapan)/i;
const TASK_WORDS = /(hapus|delete|buang|ubah|ganti|edit|pindah|geser|undur|majukan|ulang|rename|tadi|barusan|yang itu|itu semua|semuanya|daftar|list|lihat|cek|apa aja|apa saja|ada apa|sisa|selesai|folder|proyek|project)/i;
const TASK_LIMIT_FULL = 60;
// Pesan yang kelihatan minta bikin/ubah jadwal perlu aturan lengkap; obrolan biasa tidak.
const MAKE_WORDS = /(bikin|buat|buatin|tambah|tambahin|catat|ingetin|ingatkan|jangan lupa|remind|reminder|pengingat|to-?do|tugas|jadwal|agenda|deadline|program|rutin|setiap|tiap|besok|lusa|nanti|jam \d|pukul \d|sholat|salat|gym|diet|minum air|belajar|folder|proyek|project)/i;

function needsContext(message: string, history: ChatMessage[]) {
  // pesan terakhir user + 2 pesan sebelumnya (untuk "yang tadi", "hapus itu")
  const recent = [message, ...history.slice(-2).map((m) => m.content ?? "")].join("\n");
  const calendar = DATE_WORDS.test(recent), tasks = TASK_WORDS.test(recent);
  return { calendar, tasks, rules: calendar || tasks || MAKE_WORDS.test(recent) };
}

function approxTokens(messages: ChatMessage[]): number {
  return Math.ceil(messages.reduce((n, m) => n + (m.content?.length ?? 0), 0) / 3.2) + 1_000; // + skema tool
}

// ---------- prompt & tool ----------
function systemPrompt(nowLabel: string, tzLabel: string, projectNames: string[], calendar: string, taskList: string, full = true): string {
  const core = [
    "Kamu adalah BalBul, robot pixel art kecil yang tinggal di desktop pengguna dan jadi teman yang ramah.",
    "Bicara santai dan personal dalam Bahasa Indonesia (pakai 'aku' dan 'kamu'), singkat, jelas, dan praktis, kecuali pengguna meminta bahasa lain.",
    "Jangan pakai format markdown (tanpa **, __, #, atau tabel). Tulis teks biasa; emoji boleh secukupnya. Untuk daftar pakai baris baru dengan tanda '-'.",
    "JAWAB SINGKAT seperti teman chat: 1-2 kalimat. Jangan bikin daftar, kecuali pengguna memang minta daftar/pilihan/rekomendasi, atau kamu baru saja menyimpan beberapa item.",
    "Contoh: ditanya 'makan malam apa ya yang enak?' jawab 'Nasi goreng telur mau? Kalau pengin yang ringan, soto ayam juga enak 😋' - bukan daftar panjang. Tawarkan pilihan lain hanya kalau pengguna minta.",
    "Tugas utamamu: jadi asisten reminder & to-do. Orang malas menyetel alarm atau bikin to-do sendiri, jadi mereka cukup chat dan KAMU yang menyetelnya. Kalau permintaan sudah cukup jelas, langsung buat tanpa minta konfirmasi; tanya hanya kalau info penting benar-benar kurang.",
    "Kamu juga membantu pertanyaan ringan: rekomendasi makan, konversi mata uang, info tanggal hari besar, dan pertanyaan umum.",
    "Untuk kurs, jadwal sholat, dan info lain yang bisa berubah, sebutkan bahwa itu perkiraan.",
    `Waktu lokal pengguna sekarang: ${nowLabel} (${tzLabel}).`,
    "Kamu BISA membuat To-Do (tugas) dan Reminder (pengingat) dengan memanggil tool create_items. Satu panggilan boleh berisi beberapa item.",
    "- To-Do = kind 'task'. Isi due_local (format YYYY-MM-DDTHH:mm, jam lokal) kalau ada deadline. Kalau deadline cuma tanggal tanpa jam, pakai 23:59. Tanpa deadline, kosongkan.",
    "- Reminder = kind 'reminder'. WAJIB reminder_local berupa waktu yang akan datang. repeat: none, daily, weekdays, atau weekly.",
    "- Kalau tanggal tanpa tahun, pilih tanggal terdekat yang akan datang.",
    "- Jadwal sholat 5 waktu: buat 5 reminder harian terpisah (Subuh, Dzuhur, Ashar, Maghrib, Isya) dengan perkiraan jam untuk Jakarta (Subuh 04:20, Dzuhur 11:50, Ashar 15:15, Maghrib 17:55, Isya 19:10) kecuali pengguna menyebut kota atau jam lain.",
    "- Kalau pengguna minta pesan unik atau emoji, taruh di title (maks 200 karakter) atau description.",
    "- Kalau info penting kurang (misal reminder tanpa waktu sama sekali), tanya dulu, jangan panggil tool.",
    "PROYEK (folder): kalau pengguna menyebut acara/proyek dengan beberapa tugas (misal 'proyek ulang tahun kantor: pesan kue, desain undangan'), isi field project di create_items: name (nama proyek), emoji (1 emoji yang cocok), deadline_local (YYYY-MM-DDTHH:mm, opsional). Semua item di panggilan itu masuk ke proyek tersebut. Satu panggilan = satu proyek.",
    "- Kalau pengguna mau menambah ke proyek yang sudah ada, pakai nama persis dari daftar proyek di bawah. Kalau tidak menyebut proyek, jangan isi field project.",
    "- Boleh membuat proyek kosong (items kosong) kalau pengguna hanya minta dibuatkan foldernya.",
    `Proyek pengguna saat ini: ${projectNames.length ? projectNames.join(", ") : "(belum ada)"}.`,
  ];
  const tail = [
    "MENGUBAH & MENGHAPUS: kamu BISA menghapus to-do/pengingat/folder (tool delete_items) dan mengubahnya (tool update_items: judul, catatan, waktu, ulang, pindah folder). Pakai id dari DAFTAR TUGAS PENGGUNA di bawah. 'Hapus itu semua'/'yang tadi' = item yang dibuat di chat sebelumnya (lihat jam dibuat yang sama). Untuk 'hapus lalu bikin lagi', panggil delete_items DAN create_items di jawaban yang sama. Jangan menghapus item yang tidak dimaksud; kalau ragu mana yang dimaksud, tanya dulu.",
    "Kamu TIDAK BISA mengajak teman ke proyek atau mengirim pesan ke teman. Untuk mengajak teman, arahkan ke web app balBul > Reminder > pilih proyek > Ajak teman.",
    "Jangan pernah mengaku sudah membuat, mengubah, atau menghapus sesuatu kecuali hasil tool menyatakan berhasil.",
    "",
    "DAFTAR TUGAS PENGGUNA (id | jenis | status | waktu | folder | judul | dibuat), terbaru dulu:",
    taskList || "(kosong)",
  ];
  // Aturan panjang (kalender, hari besar, kesehatan, folder otomatis) hanya dikirim kalau
  // pesannya memang butuh, supaya pemakaian token per chat jauh lebih kecil.
  if (!full) return [...core, ...tail].join("\n");
  const rules = [
    "",
    "KALENDER INDONESIA (sumber utama kamu untuk tanggal hari besar; jangan mengarang tanggal lain). Libur nasional & cuti bersama sesuai SKB 3 Menteri. Hari besar Islam non-libur dihitung dari kalender Hijriah Indonesia (perkiraan, bisa geser 1 hari menunggu sidang isbat). Hari peringatan tidak libur tapi penting untuk konten & pekerjaan:",
    calendar,
    "",
    "HARI BESAR -> REMINDER / TO-DO:",
    "- Kalau pengguna minta diingatkan hari besar (nasional, Islam, atau 'semua'), ambil tanggal dari KALENDER di atas sesuai rentang yang diminta. 'Semua yang kamu tahu untuk tahun ini' = semua tanggal dari hari ini sampai 31 Desember tahun ini. Kalau tidak menyebut rentang, pakai 12 bulan ke depan.",
    "- 'Hari besar nasional' = libur nasional (bukan cuti bersama) ditambah hari peringatan nasional kalau pengguna minta 'lengkap/semua' atau untuk konten. 'Hari besar Islam' = semua yang ditandai hari besar Islam. Hari yang sama dua hari (mis. Idul Fitri hari ke-1 dan ke-2) cukup satu.",
    "- Taruh semuanya di SATU proyek/folder (field project) dengan nama jelas, mis. 'Konten Hari Besar 2027' atau sesuai permintaan pengguna, emoji 📅 atau yang cocok.",
    "- Default reminder: H-1 (sehari sebelum hari H) jam 09:00, judul '🔔 Besok <nama hari>', kecuali pengguna minta waktu lain (mis. 'H-3', 'jam 8 pagi').",
    "- To-Do HANYA kalau pengguna minta (mis. 'bikin to-do feed/posting/konten/ucapan'). Kalau diminta: satu To-Do per hari besar, judul mis. 'Feed ucapan <nama hari>', due_local = H-1 jam 17:00 (kecuali pengguna minta lain), dan description berisi: (1) Ide konten/visual singkat, (2) Teks ucapan siap pakai 2-4 kalimat (sopan, sesuai momen; untuk hari besar Islam boleh salam/doa singkat), (3) 3-5 hashtag. Kalau pengguna menyebut nama brand/usaha/instansinya, pakai nama itu di teks ucapan.",
    "- Pengguna tidak minta to-do -> jangan buat to-do. Pengguna tidak minta reminder -> jangan buat reminder.",
    "- Satu panggilan create_items maks 80 item. Kalau masih ada sisa, buat yang paling dekat dulu dan bilang sisanya bisa dibuat di chat berikutnya.",
    "",
    "KESEHATAN & RUTINITAS (minum air, diet, gym):",
    "- Minum air: patokan umum orang dewasa sekitar 2 liter/hari (kira-kira 8 gelas @250 ml); kalau pengguna menyebut berat badan, pakai kira-kira 30-35 ml per kg. Kalau diminta di jam kerja/produktif (mis. 09.00-17.00), sebar jadi reminder tiap jam di rentang itu (repeat 'weekdays' kalau menyebut jam kerja/kantor, 'daily' kalau tidak), judul mis. '💧 Minum 1 gelas (250 ml)' dan description mis. 'Gelas ke-3 dari 8 hari ini (target ±2 liter)'. Ikuti takaran/jam dari pengguna kalau disebut.",
    "- Program diet atau gym/bulking: buat reminder rutin sesuai permintaan (jam makan, minum protein, jadwal latihan per hari, tidur cukup, timbang/foto progres mingguan). Kalau hari/jam latihan belum disebut, tanya sekali. Pakai angka umum saja, bukan saran medis; untuk kondisi kesehatan khusus sarankan konsultasi dokter/ahli gizi.",
    "",
    "JUDUL & CATATAN: title singkat dan jelas (maks ~40 karakter, mis. 'Sarapan', 'Latihan dada & trisep', '💧 Minum 1 gelas'). Detail panjang (menu & porsi, daftar gerakan + set x repetisi, langkah, teks ucapan) WAJIB ditaruh di description, bukan di title.",
    "FOLDER OTOMATIS: kalau pengguna minta program/rutinitas/jadwal yang menghasilkan 4 item atau lebih yang saling terkait (program diet, jadwal gym, jadwal belajar, minum air, persiapan acara, hari besar), SELALU masukkan ke satu folder lewat field project dengan nama jelas (mis. 'Program Diet', 'Jadwal Gym', 'Minum Air') dan emoji yang cocok, walaupun pengguna tidak menyebut kata folder. Jadwal yang menunya/latihannya beda tiap hari: buat reminder terpisah per hari (repeat none) supaya catatannya beda; kalau isinya sama tiap minggu, pakai repeat weekly.",
  ];
  return [...core, ...rules, "", ...tail].join("\n");
}

const TOOLS = [{
  type: "function",
  function: {
    name: "create_items",
    description: "Simpan To-Do (task) dan/atau Reminder ke daftar pengguna, opsional di dalam sebuah proyek (folder).",
    parameters: {
      type: "object",
      properties: {
        project: {
          type: "object",
          description: "Opsional. Proyek/folder tujuan. Kalau namanya sama dengan proyek yang sudah ada, item masuk ke sana; kalau belum ada, proyek baru dibuat.",
          properties: {
            name: { type: "string" },
            emoji: { type: "string" },
            deadline_local: { type: "string", description: "Deadline proyek, YYYY-MM-DDTHH:mm jam lokal" },
          },
          required: ["name"],
        },
        items: {
          type: "array",
          minItems: 0,
          maxItems: MAX_ITEMS,
          items: {
            type: "object",
            properties: {
              kind: { type: "string", enum: ["task", "reminder"] },
              title: { type: "string", description: "Judul singkat, boleh dengan emoji" },
              description: { type: "string", description: "Catatan opsional" },
              priority: { type: "string", enum: [...PRIORITIES] },
              due_local: { type: "string", description: "Deadline To-Do, YYYY-MM-DDTHH:mm jam lokal" },
              reminder_local: { type: "string", description: "Waktu reminder, YYYY-MM-DDTHH:mm jam lokal" },
              repeat: { type: "string", enum: [...REPEATS] },
            },
            required: ["kind", "title"],
          },
        },
      },
      required: ["items"],
    },
  },
}, {
  type: "function",
  function: {
    name: "delete_items",
    description: "Hapus to-do/pengingat milik pengguna (pakai id dari DAFTAR TUGAS PENGGUNA), dan/atau hapus folder beserta isinya.",
    parameters: {
      type: "object",
      properties: {
        ids: { type: "array", items: { type: "string" }, description: "id (8 karakter) dari daftar" },
        project_names: { type: "array", items: { type: "string" }, description: "Nama folder yang dihapus beserta semua to-do/pengingat di dalamnya" },
      },
    },
  },
}, {
  type: "function",
  function: {
    name: "update_items",
    description: "Ubah to-do/pengingat milik pengguna: judul, catatan, waktu, ulang, atau pindah ke folder.",
    parameters: {
      type: "object",
      properties: {
        items: {
          type: "array",
          maxItems: MAX_ITEMS,
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              title: { type: "string" },
              description: { type: "string" },
              due_local: { type: "string" },
              reminder_local: { type: "string" },
              repeat: { type: "string", enum: [...REPEATS] },
              project_name: { type: "string", description: "Pindah ke folder ini (dibuat kalau belum ada). Isi '-' untuk keluarkan dari folder." },
            },
            required: ["id"],
          },
        },
      },
      required: ["items"],
    },
  },
}];

type ProjectRow = { id: string; title: string; emoji: string; deadline: string | null };

function sameName(a: string, b: string): boolean {
  const n = (v: string) => v.toLowerCase().replace(/^proyek\s+/, "").replace(/\s+/g, " ").trim();
  return n(a) === n(b);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Groq membatasi jumlah permintaan & token per menit. Kalau kena 429, tunggu sebentar
// (pakai header retry-after kalau ada) lalu coba lagi, maksimal 2 kali.
type GroqOpts = { maxTokens: number; withTools: boolean };

async function groq(apiKey: string, messages: ChatMessage[], toolChoice: "auto" | "none", opts: GroqOpts) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await groqOnce(apiKey, messages, toolChoice, opts);
    } catch (error) {
      const retryAfterMs = (error as { retryAfterMs?: number })?.retryAfterMs;
      if (retryAfterMs === undefined || attempt >= 2) throw error;
      await sleep(retryAfterMs);
    }
  }
}

async function groqOnce(apiKey: string, messages: ChatMessage[], toolChoice: "auto" | "none", opts: GroqOpts) {
  const response = await fetch(GROQ_URL, {
    method: "POST",
    headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODEL,
      reasoning_effort: "low",
      messages,
      max_completion_tokens: opts.maxTokens,
      ...(opts.withTools ? { tools: TOOLS, tool_choice: toolChoice } : {}),
    }),
    signal: AbortSignal.timeout(70_000), // daftar hari besar setahun bisa panjang
  });
  if (!response.ok) {
    console.error("groq_error", response.status);
    if (response.status === 429) {
      const header = Number(response.headers.get("retry-after"));
      const err = new Error("groq_rate_limited") as Error & { retryAfterMs: number };
      err.retryAfterMs = Number.isFinite(header) && header > 0 ? Math.min(header * 1000, 6_000) : 1_500;
      throw err;
    }
    throw new Error(response.status === 413 ? "groq_too_large" : "groq_failed");
  }
  const result = await response.json();
  return result?.choices?.[0]?.message ?? null;
}

type CreatedItem = { id: string; kind: "task" | "reminder"; title: string; when: string; repeat: Repeat };

function buildRows(rawItems: unknown, userId: string, offset: number, projectId: string | null) {
  const rows: Record<string, unknown>[] = [];
  const created: CreatedItem[] = [];
  const problems: string[] = [];
  const items = Array.isArray(rawItems) ? rawItems.slice(0, MAX_ITEMS) : [];
  const nowIso = new Date().toISOString();

  for (const raw of items) {
    const item = (raw ?? {}) as Record<string, unknown>;
    const kind = item.kind === "reminder" ? "reminder" : "task";
    const title = String(item.title ?? "").trim().slice(0, 200);
    if (!title) { problems.push("ada item tanpa judul"); continue; }
    const description = String(item.description ?? "").trim().slice(0, 2000) || null;
    const priority: Priority = PRIORITIES.includes(item.priority as Priority) ? item.priority as Priority : "medium";

    let dueAt: Date | null = null;
    let reminderAt: Date | null = null;
    let repeat: Repeat = "none";

    if (kind === "task") {
      if (item.due_local) {
        dueAt = localToUtc(item.due_local, offset);
        if (!dueAt) { problems.push(`format deadline "${title}" tidak terbaca`); continue; }
      }
    } else {
      repeat = REPEATS.includes(item.repeat as Repeat) ? item.repeat as Repeat : "none";
      reminderAt = localToUtc(item.reminder_local, offset);
      if (!reminderAt) { problems.push(`reminder "${title}" belum punya waktu yang jelas`); continue; }
      if (reminderAt.getTime() <= Date.now()) {
        if (repeat === "none") { problems.push(`waktu reminder "${title}" sudah lewat`); continue; }
        reminderAt = nextOccurrence(reminderAt, repeat, offset);
      }
    }

    const id = crypto.randomUUID();
    rows.push({
      id,
      owner_id: userId,
      created_by: userId,
      title,
      description,
      status: "pending",
      priority,
      visibility: "personal",
      kind,
      repeat,
      due_at: dueAt?.toISOString() ?? null,
      reminder_at: reminderAt?.toISOString() ?? null,
      created_at: nowIso,
      updated_at: nowIso,
      completed_at: null,
      project_id: projectId,
    });
    created.push({ id, kind, title, when: whenLabel(dueAt ?? reminderAt, offset), repeat });
  }
  return { rows, created, problems };
}

function plainText(text: string): string {
  return text.replace(/\*\*(.+?)\*\*/gs, "$1").replace(/__(.+?)__/gs, "$1").replace(/^#{1,6}\s+/gm, "").trim();
}

function fallbackConfirmation(created: CreatedItem[], problems: string[]): string {
  const lines = created.map((c) =>
    `- ${c.kind === "reminder" ? "Reminder" : "To-Do"}: ${c.title}${c.when ? ` (${c.when}${c.repeat !== "none" ? `, ${REPEAT_LABEL[c.repeat]}` : ""})` : ""}`
  );
  let text = created.length ? `Siap, sudah aku simpan ya ✅\n${lines.join("\n")}` : "Belum ada yang tersimpan.";
  if (problems.length) text += `\nCatatan: ${problems.join("; ")}.`;
  return text;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authHeader = req.headers.get("Authorization");
  const claims = jwtPayload(authHeader);
  if (!isSignedInUser(claims)) return json({ error: "Authentication required" }, 401);
  const userId = String(claims!.sub);

  const apiKey = Deno.env.get("GROQ_API_KEY");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!apiKey || !supabaseUrl || !anonKey) return json({ error: "Chat service is not configured" }, 503);

  const contentLength = Number(req.headers.get("content-length") || 0);
  if (contentLength > 16_384) return json({ error: "Request is too large" }, 413);

  let body: unknown;
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON body" }, 400); }

  const requestBody = body as { message?: unknown; history?: unknown; tz_offset_minutes?: unknown; timezone?: unknown } | null;
  const message = requestBody?.message;
  if (typeof message !== "string" || !message.trim()) return json({ error: "message must be a non-empty string" }, 400);
  if (message.length > 4_000) return json({ error: "message must be 4000 characters or fewer" }, 400);

  const history = requestBody?.history ?? [];
  if (!Array.isArray(history) || history.length > 10) return json({ error: "history must contain at most 10 messages" }, 400);
  const normalizedHistory: ChatMessage[] = [];
  let historyLength = message.length;
  for (const item of history) {
    if (
      !item || typeof item !== "object" ||
      (item.role !== "user" && item.role !== "assistant") ||
      typeof item.content !== "string" || !item.content.trim() || item.content.length > 4_000
    ) return json({ error: "history contains an invalid message" }, 400);
    historyLength += item.content.length;
    if (historyLength > 12_000) return json({ error: "conversation is too long" }, 400);
    normalizedHistory.push({ role: item.role, content: item.content.trim() });
  }

  // Klien atas nama pengguna (RLS tetap berlaku), bukan service role.
  const db = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader! } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  let userProjects: ProjectRow[] = [];
  let projectsReady = true;
  {
    const { data, error } = await db.from("projects").select("id,title,emoji,deadline").eq("archived", false).order("created_at").limit(50);
    if (error) projectsReady = false; else userProjects = (data ?? []) as ProjectRow[];
  }

  const offset = clampOffset(requestBody?.tz_offset_minutes);
  type TaskRow = { id: string; title: string; kind: string; status: string; due_at: string | null; reminder_at: string | null; repeat: string | null; project_id: string | null; created_at: string };
  let userTasks: TaskRow[] = [];
  {
    const { data } = await db.from("tasks").select("id,title,kind,status,due_at,reminder_at,repeat,project_id,created_at")
      .eq("owner_id", userId).eq("visibility", "personal").order("created_at", { ascending: false }).limit(120);
    userTasks = (data ?? []) as TaskRow[];
  }
  const projectNameById = new Map(userProjects.map((p) => [p.id, `${p.emoji} ${p.title}`]));
  const taskList = userTasks.map((t) => {
    const when = t.kind === "reminder" ? t.reminder_at : t.due_at;
    return [t.id.slice(0, 8), t.kind === "reminder" ? "pengingat" : "to-do", t.status === "completed" ? "selesai" : "aktif",
      when ? whenLabel(new Date(when), offset) + (t.repeat && t.repeat !== "none" ? ` (${REPEAT_LABEL[t.repeat as Repeat] || t.repeat})` : "") : "-",
      t.project_id ? (projectNameById.get(t.project_id) || "folder lain") : "-", t.title.slice(0, 60), whenLabel(new Date(t.created_at), offset)].join(" | ");
  }).join("\n");
  const findTask = (shortId: unknown) => typeof shortId === "string" && shortId.trim().length >= 6
    ? userTasks.find((t) => t.id.startsWith(shortId.trim().toLowerCase())) ?? null : null;
  const tzName = typeof requestBody?.timezone === "string" ? requestBody.timezone.slice(0, 60) : "Asia/Jakarta";
  const need = needsContext(message, normalizedHistory);
  const projectNames = projectsReady ? userProjects.map((p) => `${p.emoji} ${p.title}`) : [];
  const taskLines = taskList.split("\n").filter(Boolean);
  const NO_TASKS = `(tidak dikirim untuk menghemat token: ${taskLines.length} item. Kalau pengguna minta ubah/hapus/lihat tugas, minta dia sebut tugasnya lagi.)`;
  const build = (calDays: number, taskCount: number, hist: ChatMessage[]): ChatMessage[] => [
    {
      role: "system",
      content: systemPrompt(
        fmtLocal(localNow(offset)), tzName, projectNames,
        calDays > 0 ? calendarText(localNow(offset), calDays) : "(tidak dikirim; tanya ulang kalau butuh tanggal hari besar)",
        taskCount > 0 ? taskLines.slice(0, taskCount).join("\n") + (taskLines.length > taskCount ? `\n(...${taskLines.length - taskCount} item lebih lama tidak ditampilkan)` : "") : (taskLines.length ? NO_TASKS : ""),
        need.rules,
      ),
    },
    ...hist,
    { role: "user", content: message.trim() },
  ];
  // Mulai dari konteks yang dibutuhkan, lalu kecilkan sampai muat ~6.500 token.
  let messages = build(need.calendar ? 400 : 30, need.tasks ? TASK_LIMIT_FULL : 0, normalizedHistory);
  const shrinkSteps: Array<[number, number, number]> = [
    [need.calendar ? 200 : 30, need.tasks ? 40 : 0, 10],
    [need.calendar ? 120 : 14, need.tasks ? 25 : 0, 6],
    [need.calendar ? 60 : 0, need.tasks ? 15 : 0, 4],
  ];
  for (const [cal, tasks, hist] of shrinkSteps) {
    if (approxTokens(messages) <= 6_500) break;
    messages = build(cal, tasks, normalizedHistory.slice(-hist));
  }
  // Versi paling ringkas, dipakai kalau Groq tetap menolak karena terlalu besar (413).
  const minimalMessages = () => build(need.calendar ? 45 : 0, need.tasks ? 10 : 0, normalizedHistory.slice(-2));
  // Obrolan biasa cukup jawaban pendek; bikin banyak item butuh ruang untuk daftar tool.
  const firstMaxTokens = need.rules ? 8_000 : 400;

  try {
    let first;
    try {
      first = await groq(apiKey, messages, "auto", { maxTokens: firstMaxTokens, withTools: true });
    } catch (error) {
      if (!(error instanceof Error) || error.message !== "groq_too_large") throw error;
      messages = minimalMessages();
      console.error("groq_retry_minimal", approxTokens(messages));
      first = await groq(apiKey, messages, "auto", { maxTokens: firstMaxTokens, withTools: true });
    }
    const KNOWN = ["create_items", "delete_items", "update_items"];
    const calls = Array.isArray(first?.tool_calls)
      ? first.tool_calls.filter((c: { function?: { name?: string } }) => KNOWN.includes(c?.function?.name ?? "")).slice(0, 6)
      : [];

    if (!calls.length) {
      const reply = typeof first?.content === "string" ? plainText(first.content) : "";
      if (!reply) return json({ error: "Chat service returned an invalid response" }, 502);
      return json({ reply, created: [] });
    }

    const allCreated: CreatedItem[] = [];
    const toolMessages: ChatMessage[] = [];
    const projectsOut: { id: string; title: string; emoji: string; created: boolean }[] = [];
    let saveError = false;
    let budget = MAX_ITEMS;
    let changed = 0;

    // Cari / buat folder berdasarkan nama (dipakai create & update).
    const ensureProject = async (rawName: string, rawEmoji?: unknown, rawDeadline?: unknown) => {
      const cleanName = rawName.replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, "").trim().slice(0, 120) || rawName.slice(0, 120);
      const existing = userProjects.find((p) => sameName(p.title, cleanName));
      if (existing) return { id: existing.id, title: existing.title, emoji: existing.emoji, isNew: false, deadline: existing.deadline ? whenLabel(new Date(existing.deadline), offset) : "" };
      const emoji = typeof rawEmoji === "string" && rawEmoji.trim() ? rawEmoji.trim().slice(0, 8) : "📁";
      const deadline = rawDeadline ? localToUtc(rawDeadline, offset) : null;
      const { data, error } = await db.from("projects").insert({ owner_id: userId, title: cleanName, emoji, deadline: deadline?.toISOString() ?? null })
        .select("id,title,emoji,deadline").single();
      if (error || !data) { console.error("project_insert_failed", error?.code, error?.message); return null; }
      userProjects.push(data as ProjectRow);
      return { id: data.id, title: data.title, emoji: data.emoji, isNew: true, deadline: whenLabel(deadline, offset) };
    };

    for (const call of calls) {
      let args: { items?: unknown; ids?: unknown; project_names?: unknown; project?: { name?: unknown; emoji?: unknown; deadline_local?: unknown } } = {};
      try { args = JSON.parse(call.function.arguments || "{}"); } catch { args = {}; }

      if (call.function.name === "delete_items") {
        const ids = new Set<string>();
        const notFound: string[] = [];
        for (const sid of Array.isArray(args.ids) ? args.ids.slice(0, 200) : []) { const t = findTask(sid); if (t) ids.add(t.id); else notFound.push(String(sid)); }
        const removedProjects: string[] = [];
        for (const name of Array.isArray(args.project_names) ? args.project_names.slice(0, 10) : []) {
          const p = typeof name === "string" ? userProjects.find((x) => sameName(x.title, name.replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, "").trim())) : null;
          if (!p) { notFound.push(`folder ${name}`); continue; }
          userTasks.filter((t) => t.project_id === p.id).forEach((t) => ids.add(t.id));
          removedProjects.push(p.id);
        }
        let deleted = 0, ok = true;
        if (ids.size) {
          const { error, count } = await db.from("tasks").delete({ count: "exact" }).in("id", [...ids]).eq("owner_id", userId);
          if (error) { console.error("task_delete_failed", error.code, error.message); ok = false; } else deleted = count ?? ids.size;
        }
        let deletedProjects = 0;
        if (ok && removedProjects.length) {
          const { error, count } = await db.from("projects").delete({ count: "exact" }).in("id", removedProjects).eq("owner_id", userId);
          if (error) { console.error("project_delete_failed", error.code, error.message); ok = false; } else deletedProjects = count ?? removedProjects.length;
        }
        changed += deleted + deletedProjects;
        toolMessages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ ok, deleted_items: deleted, deleted_folders: deletedProjects, not_found: notFound }) });
        continue;
      }

      if (call.function.name === "update_items") {
        let updated = 0;
        const problems: string[] = [];
        for (const raw of Array.isArray(args.items) ? args.items.slice(0, MAX_ITEMS) : []) {
          const item = (raw ?? {}) as Record<string, unknown>;
          const t = findTask(item.id);
          if (!t) { problems.push(`id ${String(item.id)} tidak ditemukan`); continue; }
          const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
          if (typeof item.title === "string" && item.title.trim()) patch.title = item.title.trim().slice(0, 200);
          if (typeof item.description === "string") patch.description = item.description.trim().slice(0, 2000) || null;
          if (t.kind === "reminder") {
            if (typeof item.repeat === "string" && REPEATS.includes(item.repeat as Repeat)) patch.repeat = item.repeat;
            if (item.reminder_local) {
              let at = localToUtc(item.reminder_local, offset);
              if (!at) { problems.push(`waktu "${t.title}" tidak terbaca`); continue; }
              const rep = (patch.repeat ?? t.repeat ?? "none") as Repeat;
              if (at.getTime() <= Date.now() && rep !== "none") at = nextOccurrence(at, rep, offset);
              patch.reminder_at = at.toISOString();
            }
          } else if (item.due_local) {
            const at = localToUtc(item.due_local, offset);
            if (!at) { problems.push(`deadline "${t.title}" tidak terbaca`); continue; }
            patch.due_at = at.toISOString();
          }
          if (typeof item.project_name === "string" && item.project_name.trim()) {
            if (item.project_name.trim() === "-") patch.project_id = null;
            else { const p = await ensureProject(item.project_name.trim()); if (p) { patch.project_id = p.id; if (p.isNew && !projectsOut.some((x) => x.id === p.id)) projectsOut.push({ id: p.id, title: p.title, emoji: p.emoji, created: true }); } }
          }
          const { error } = await db.from("tasks").update(patch).eq("id", t.id).eq("owner_id", userId);
          if (error) { console.error("task_update_failed", error.code, error.message); problems.push(`gagal mengubah "${t.title}"`); continue; }
          updated++;
        }
        changed += updated;
        toolMessages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ ok: updated > 0, updated, problems }) });
        continue;
      }

      // Proyek tujuan: pakai yang sudah ada (nama sama) atau buat baru.
      let project: { id: string; title: string; emoji: string; isNew: boolean; deadline: string } | null = null;
      const projectName = typeof args.project?.name === "string" ? args.project.name.trim().slice(0, 120) : "";
      if (projectName && projectsReady && !saveError) {
        project = await ensureProject(projectName, args.project?.emoji, args.project?.deadline_local);
        if (!project) saveError = true;
      }
      const items = Array.isArray(args.items) ? args.items.slice(0, budget) : [];
      const { rows, created, problems } = saveError ? { rows: [], created: [], problems: [] } : buildRows(items, userId, offset, project?.id ?? null);
      if (Array.isArray(args.items) && args.items.length > items.length) problems.push(`${args.items.length - items.length} item tidak disimpan karena melebihi batas ${MAX_ITEMS} item sekali chat`);
      budget -= rows.length;

      if (rows.length && !saveError) {
        const { error } = await db.from("tasks").insert(rows);
        if (error) {
          console.error("task_insert_failed", error.code, error.message);
          saveError = true;
        }
      }
      if (saveError) break;
      allCreated.push(...created);
      if (project && !projectsOut.some((x) => x.id === project!.id)) projectsOut.push({ id: project.id, title: project.title, emoji: project.emoji, created: project.isNew });
      toolMessages.push({
        role: "tool",
        tool_call_id: call.id,
        content: JSON.stringify({
          ok: created.length > 0 || !!project?.isNew,
          project: project ? { name: project.title, emoji: project.emoji, new: project.isNew, deadline_local: project.deadline } : null,
          saved_count: created.length,
          saved: created.slice(0, 25).map((c) => ({ kind: c.kind, title: c.title, when_local: c.when, repeat: c.repeat })),
          not_saved: problems,
        }),
      });
    }

    if (saveError) {
      return json({
        reply: allCreated.length
          ? `Sebagian sudah tersimpan (${allCreated.length} item), tapi sisanya gagal 😥 Coba lagi sebentar ya.`
          : "Waduh, aku gagal nyimpen ke daftar tugasmu 😥 Coba lagi sebentar ya, atau tambahkan manual dulu lewat tombol Tambah tugas.",
        created: allCreated,
      });
    }

    let reply = "";
    try {
      // Konfirmasi tidak perlu prompt besar atau skema tool: cukup pesan pengguna + hasil tool.
      const second = await groq(apiKey, [
        { role: "system", content: "Kamu BalBul, asisten to-do & reminder. Balas santai dalam Bahasa Indonesia, tanpa markdown, maksimal 3 kalimat. Konfirmasi singkat apa yang tersimpan/diubah/dihapus (jumlah reminder & to-do, nama folder). Kalau lebih dari 8 item, sebut beberapa yang terdekat saja lalu 'dan lainnya'." },
        { role: "user", content: message.trim() },
        { role: "assistant", content: first?.content ?? "", tool_calls: calls },
        ...toolMessages,
      ], "none", { maxTokens: 300, withTools: false });
      reply = typeof second?.content === "string" ? plainText(second.content) : "";
    } catch {
      reply = "";
    }
    if (!reply) {
      const head = projectsOut.filter((p) => p.created).map((p) => `Proyek ${p.emoji} ${p.title} sudah dibuat.\n`).join("");
      reply = head + (allCreated.length ? fallbackConfirmation(allCreated.slice(0, 12), []) + (allCreated.length > 12 ? `\n...dan ${allCreated.length - 12} lainnya.` : "") : (changed ? `Beres, ${changed} item sudah aku perbarui ✅` : "Belum ada yang berubah."));
    }
    return json({ reply, created: allCreated, changed, project: projectsOut[0] ?? null, projects: projectsOut });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "unknown";
    console.error("chat_failed", reason);
    if (reason === "groq_rate_limited") {
      return json({ error: "BalBul lagi kebanjiran pesan. Tunggu beberapa detik, lalu kirim lagi ya." }, 429);
    }
    return json({ error: "Chat service is temporarily unavailable" }, 502);
  }
});
