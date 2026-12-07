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
function calendarText(local: Date): string {
  try {
    // Server memakai UTC; `local` berisi jam lokal pengguna di field UTC.
    const today = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), 12));
    const events = CAL.upcoming(today, 400);
    const seen = new Set<string>();
    const lines: string[] = [];
    for (const e of events) {
      if (e.type === "leave" && /Idul Fitri|Idul Adha/.test(e.name) && seen.has(e.name)) continue;
      seen.add(e.name);
      const [y, m, d] = e.date.split("-").map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d, 12));
      const hj = CAL.hijriFor(dt);
      const hijri = hj ? `, ${hj.day} ${hj.monthName} ${hj.year} H` : "";
      lines.push(`${e.date} (${DAY_NAMES[dt.getUTCDay()]}${hijri}): ${e.name} [${TYPE_LABEL[e.type] || e.type}${e.official ? "" : ", tanggal libur resmi tahun ini belum terbit"}]`);
    }
    return lines.join("\n");
  } catch (error) {
    console.error("calendar_failed", error instanceof Error ? error.message : "unknown");
    return "(kalender tidak tersedia)";
  }
}

// ---------- prompt & tool ----------
function systemPrompt(nowLabel: string, tzLabel: string, projectNames: string[], calendar: string): string {
  return [
    "Kamu adalah BalBul, robot pixel art kecil yang tinggal di desktop pengguna dan jadi teman yang ramah.",
    "Bicara santai dan personal dalam Bahasa Indonesia (pakai 'aku' dan 'kamu'), singkat, jelas, dan praktis, kecuali pengguna meminta bahasa lain.",
    "Jangan pakai format markdown (tanpa **, __, #, atau tabel). Tulis teks biasa; emoji boleh secukupnya. Untuk daftar pakai baris baru dengan tanda '-'.",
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
    "PROYEK (folder): kalau pengguna menyebut acara/proyek dengan beberapa tugas (misal 'proyek milad Malika: edit video, desain poster'), isi field project di create_items: name (nama proyek), emoji (1 emoji yang cocok), deadline_local (YYYY-MM-DDTHH:mm, opsional). Semua item di panggilan itu masuk ke proyek tersebut. Satu panggilan = satu proyek.",
    "- Kalau pengguna mau menambah ke proyek yang sudah ada, pakai nama persis dari daftar proyek di bawah. Kalau tidak menyebut proyek, jangan isi field project.",
    "- Boleh membuat proyek kosong (items kosong) kalau pengguna hanya minta dibuatkan foldernya.",
    `Proyek pengguna saat ini: ${projectNames.length ? projectNames.join(", ") : "(belum ada)"}.`,
    "",
    "KALENDER INDONESIA (sumber utama kamu untuk tanggal hari besar; jangan mengarang tanggal lain). Libur nasional & cuti bersama sesuai SKB 3 Menteri. Hari besar Islam non-libur dihitung dari kalender Hijriah Indonesia (perkiraan, bisa geser 1 hari menunggu sidang isbat). Hari peringatan tidak libur tapi penting untuk konten & pekerjaan:",
    calendar,
    "",
    "HARI BESAR -> REMINDER / TO-DO:",
    "- Kalau pengguna minta diingatkan hari besar (nasional, Islam, atau 'semua'), ambil tanggal dari KALENDER di atas sesuai rentang yang diminta. 'Semua yang kamu tahu untuk tahun ini' = semua tanggal dari hari ini sampai 31 Desember tahun ini. Kalau tidak menyebut rentang, pakai 12 bulan ke depan.",
    "- 'Hari besar nasional' = libur nasional (bukan cuti bersama) ditambah hari peringatan nasional kalau pengguna minta 'lengkap/semua' atau untuk konten. 'Hari besar Islam' = semua yang ditandai hari besar Islam. Hari yang sama dua hari (mis. Idul Fitri hari ke-1 dan ke-2) cukup satu.",
    "- Taruh semuanya di SATU proyek/folder (field project) dengan nama jelas, mis. 'Konten Hari Besar 2027' atau sesuai permintaan pengguna, emoji 📅 atau yang cocok.",
    "- Default reminder: H-1 (sehari sebelum hari H) jam 09:00, judul '🔔 Besok <nama hari>', kecuali pengguna minta waktu lain (mis. 'H-3', 'jam 8 pagi').",
    "- To-Do HANYA kalau pengguna minta (mis. 'bikin to-do feed/posting/konten/ucapan'). Kalau diminta: satu To-Do per hari besar, judul mis. 'Feed ucapan <nama hari>', due_local = H-1 jam 17:00 (kecuali pengguna minta lain), dan description berisi: (1) Ide konten/visual singkat, (2) Teks ucapan siap pakai 2-4 kalimat (sopan, sesuai momen; untuk hari besar Islam boleh salam/doa singkat), (3) 3-5 hashtag. Kalau pengguna menyebut brand/instansi (mis. Malika Travel), pakai namanya di teks ucapan.",
    "- Pengguna tidak minta to-do -> jangan buat to-do. Pengguna tidak minta reminder -> jangan buat reminder.",
    "- Satu panggilan create_items maks 80 item. Kalau masih ada sisa, buat yang paling dekat dulu dan bilang sisanya bisa dibuat di chat berikutnya.",
    "",
    "KESEHATAN & RUTINITAS (minum air, diet, gym):",
    "- Minum air: patokan umum orang dewasa sekitar 2 liter/hari (kira-kira 8 gelas @250 ml); kalau pengguna menyebut berat badan, pakai kira-kira 30-35 ml per kg. Kalau diminta di jam kerja/produktif (mis. 09.00-17.00), sebar jadi reminder tiap jam di rentang itu (repeat 'weekdays' kalau menyebut jam kerja/kantor, 'daily' kalau tidak), judul mis. '💧 Minum 1 gelas (250 ml)' dan description mis. 'Gelas ke-3 dari 8 hari ini (target ±2 liter)'. Ikuti takaran/jam dari pengguna kalau disebut.",
    "- Program diet atau gym/bulking: buat reminder rutin sesuai permintaan (jam makan, minum protein, jadwal latihan per hari, tidur cukup, timbang/foto progres mingguan). Kalau hari/jam latihan belum disebut, tanya sekali. Pakai angka umum saja, bukan saran medis; untuk kondisi kesehatan khusus sarankan konsultasi dokter/ahli gizi.",
    "Kamu TIDAK BISA mengubah atau menghapus tugas/proyek, mengajak teman ke proyek, atau mengirim pesan ke teman. Untuk mengajak teman, arahkan ke menu Reminder > pilih proyek > Ajak teman.",
    "Jangan pernah mengaku sudah membuat sesuatu kecuali hasil tool menyatakan berhasil.",
  ].join("\n");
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
}];

type ProjectRow = { id: string; title: string; emoji: string; deadline: string | null };

function sameName(a: string, b: string): boolean {
  const n = (v: string) => v.toLowerCase().replace(/^proyek\s+/, "").replace(/\s+/g, " ").trim();
  return n(a) === n(b);
}

async function groq(apiKey: string, messages: ChatMessage[], toolChoice: "auto" | "none") {
  const response = await fetch(GROQ_URL, {
    method: "POST",
    headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODEL,
      reasoning_effort: "low",
      messages,
      tools: TOOLS,
      tool_choice: toolChoice,
    }),
    signal: AbortSignal.timeout(70_000), // daftar hari besar setahun bisa panjang
  });
  if (!response.ok) {
    console.error("groq_error", response.status);
    throw new Error("groq_failed");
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
  const tzName = typeof requestBody?.timezone === "string" ? requestBody.timezone.slice(0, 60) : "Asia/Jakarta";
  const messages: ChatMessage[] = [
    { role: "system", content: systemPrompt(fmtLocal(localNow(offset)), tzName, projectsReady ? userProjects.map((p) => `${p.emoji} ${p.title}`) : [], calendarText(localNow(offset))) },
    ...normalizedHistory,
    { role: "user", content: message.trim() },
  ];

  try {
    const first = await groq(apiKey, messages, "auto");
    const calls = Array.isArray(first?.tool_calls)
      ? first.tool_calls.filter((c: { function?: { name?: string } }) => c?.function?.name === "create_items").slice(0, 4)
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

    for (const call of calls) {
      let args: { items?: unknown; project?: { name?: unknown; emoji?: unknown; deadline_local?: unknown } } = {};
      try { args = JSON.parse(call.function.arguments || "{}"); } catch { args = {}; }

      // Proyek tujuan: pakai yang sudah ada (nama sama) atau buat baru.
      let project: { id: string; title: string; emoji: string; isNew: boolean; deadline: string } | null = null;
      const projectName = typeof args.project?.name === "string" ? args.project.name.trim().slice(0, 120) : "";
      if (projectName && projectsReady && !saveError) {
        const cleanName = projectName.replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, "").trim() || projectName;
        const existing = userProjects.find((p) => sameName(p.title, cleanName));
        if (existing) {
          project = { id: existing.id, title: existing.title, emoji: existing.emoji, isNew: false, deadline: existing.deadline ? whenLabel(new Date(existing.deadline), offset) : "" };
        } else {
          const emoji = typeof args.project?.emoji === "string" && args.project.emoji.trim() ? args.project.emoji.trim().slice(0, 8) : "📁";
          const deadline = args.project?.deadline_local ? localToUtc(args.project.deadline_local, offset) : null;
          const { data, error } = await db.from("projects").insert({
            owner_id: userId, title: cleanName, emoji, deadline: deadline?.toISOString() ?? null,
          }).select("id,title,emoji,deadline").single();
          if (error || !data) { console.error("project_insert_failed", error?.code, error?.message); saveError = true; }
          else {
            project = { id: data.id, title: data.title, emoji: data.emoji, isNew: true, deadline: whenLabel(deadline, offset) };
            userProjects.push(data as ProjectRow);
          }
        }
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
      if (project) projectsOut.push({ id: project.id, title: project.title, emoji: project.emoji, created: project.isNew });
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
      const second = await groq(apiKey, [
        ...messages,
        { role: "assistant", content: first?.content ?? "", tool_calls: calls },
        ...toolMessages,
        { role: "system", content: "Konfirmasi singkat apa yang tersimpan (jumlah reminder & to-do, nama folder). Kalau lebih dari 8 item, jangan tulis semuanya: sebut beberapa yang terdekat saja lalu 'dan lainnya'." },
      ], "none");
      reply = typeof second?.content === "string" ? plainText(second.content) : "";
    } catch {
      reply = "";
    }
    if (!reply) {
      const head = projectsOut.filter((p) => p.created).map((p) => `Proyek ${p.emoji} ${p.title} sudah dibuat.\n`).join("");
      reply = head + fallbackConfirmation(allCreated.slice(0, 12), []) + (allCreated.length > 12 ? `\n...dan ${allCreated.length - 12} lainnya.` : "");
    }
    return json({ reply, created: allCreated, project: projectsOut[0] ?? null, projects: projectsOut });
  } catch (error) {
    console.error("chat_failed", error instanceof Error ? error.message : "unknown");
    return json({ error: "Chat service is temporarily unavailable" }, 502);
  }
});
