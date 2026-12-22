'use strict';
// "Otak" balBul: jendela karakter, dashboard, penyimpanan tugas, dan penjadwal pengingat.
const {
  app, BrowserWindow, ipcMain, Menu, Notification, Tray, screen, powerMonitor, nativeImage, safeStorage, dialog, clipboard, shell,
} = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { autoUpdater } = require('electron-updater');
const { ShareService } = require('./main/share-service');
const { NotionSync } = require('./main/notion-sync');
const ShareCard = require('../web/share-card');
const QRCode = require('qrcode');

app.setAppUserModelId('com.balbul.desktop'); // wajib di Windows supaya notifikasi muncul

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

// ---------------------------------------------------------------- konstanta
const ROOT = path.join(__dirname, '..');
const colorLib = require('./color');
const dragMath = require('./drag-math');
const sprite = (name) => path.join(ROOT, 'assets', 'sprites', `${name}.png`);
const WIN_W = 420; // ruang horizontal agar bubble tetap utuh di tepi layar
const BUBBLE_H = 440; // ruang dinamis untuk bubble chat dan QR Share
const PRIORITIES = ['low', 'medium', 'high', 'urgent'];
const REPEATS = ['none', 'daily', 'weekdays', 'weekly'];

const DEFAULT_SETTINGS = {
  size: 150, // ukuran karakter (px)
  opacity: 100, // transparansi karakter (30-100)
  sound: true,
  uiSound: true, // efek suara UI sci-fi (klik, chat, dll)
  theme: 'light', // tampilan Dashboard: light | dark | system
  showCharacter: true,
  quietStart: '22:00', // jam tidur balBul
  quietEnd: '06:00',
  encourageEveryMin: 60, // 0 = mati
  autoStart: false,
  trackCursor: false, // mata & badan balBul mengikuti kursor
  dockInDashboard: true, // robot pindah ke panel chat saat Dashboard dibuka
  color: '#35e0ff', // warna balBul & aksen tampilan (biru = asli)
  x: null,
  y: null,
  edge: null,
};

// ---------------------------------------------------------------- state
let settings = { ...DEFAULT_SETTINGS };
let tasks = [];
let cloudTasksLoaded = false; // sinkron pertama setelah buka app tidak dianggap "catatan baru"
let charWin = null;
let dashWin = null;
let tray = null;
let quitting = false;
let override = null; // ekspresi sementara { state, text, until, sound, taskId }
let lastKey = '';
let lastEncourage = Date.now();
let pendingError = null;
let dragStart = null;
let dragTimer = null;
let bubbleBelow = false;
let characterEdge = 'right';
let shareQuitPending = false;
const shareService = new ShareService({
  app,
  logoPath: path.join(ROOT, 'assets', 'icon.png'),
  onEvent: (channel, payload) => {
    if (charWin && !charWin.isDestroyed()) charWin.webContents.send(channel, payload);
    if (channel.startsWith('receive:') && dashWin && !dashWin.isDestroyed()) dashWin.webContents.send(channel, payload);
    if (channel === 'receive:file') notifyReceived(payload);
  },
  log: (message) => {
    console.error(`[BalBul Share] ${message}`);
    try {
      const file = path.join(app.getPath('userData'), 'balbul-share.log');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      if (fs.existsSync(file) && fs.statSync(file).size > 512 * 1024) fs.writeFileSync(file, '');
      fs.appendFileSync(file, `${new Date().toISOString()} ${String(message).replace(/[\r\n\x00-\x1f\x7f]/g, ' ')}\n`);
    } catch (_) { /* logging must not stop sharing */ }
  },
});

// Kiriman banyak file digabung jadi satu notifikasi setelah jeda, bukan satu per file.
let receiveBatch = [];
let receiveNotifyTimer = null;
function notifyReceived(file) {
  receiveBatch.push(file);
  clearTimeout(receiveNotifyTimer);
  receiveNotifyTimer = setTimeout(() => {
    const files = receiveBatch;
    receiveBatch = [];
    if (!Notification.isSupported()) return;
    const total = ShareCard.formatSize(files.reduce((sum, item) => sum + item.size, 0));
    const body = files.length === 1 ? `${files[0].name} · ${total}` : `${files.length} file masuk · ${total}`;
    try { new Notification({ title: 'File baru di BalBul Drop', body, icon: nativeImage.createFromPath(sprite('idle')) }).show(); } catch (_) { /* no notification permission */ }
  }, 5000);
}

// ---------------------------------------------------------------- penyimpanan (file JSON)
const tasksPath = () => path.join(app.getPath('userData'), 'tasks.json');
const settingsPath = () => path.join(app.getPath('userData'), 'settings.json');
const firstLaunchPath = () => path.join(app.getPath('userData'), 'first-launch.json');
const authSessionPath = () => path.join(app.getPath('userData'), 'auth-session.enc');

function readJson(file, fallback, label) {
  try {
    if (!fs.existsSync(file)) return fallback;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    console.error(`Gagal baca ${label}:`, err);
    try { fs.copyFileSync(file, `${file}.rusak-${Date.now()}`); } catch (_) { /* abaikan */ }
    pendingError = `File ${label} rusak. Sudah dicadangkan, mulai dari kosong.`;
    return fallback;
  }
}

function writeJson(file, data) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, file);
    return true;
  } catch (err) {
    console.error('Gagal simpan:', err);
    pendingError = 'Gagal menyimpan data. Cek izin folder.';
    return false;
  }
}

// Keamanan: jendela app tidak boleh pindah ke situs lain atau membuka jendela baru.
// Tautan luar tetap dibuka lewat app:open-external-link (browser biasa).
function lockNavigation(win) {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // Juga mencegah jendela "pindah" ke file yang tidak sengaja di-drop di luar robot.
  win.webContents.on('will-navigate', (event) => event.preventDefault());
}

function broadcast(channel, payload) {
  for (const win of [charWin, dashWin]) {
    if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
  }
}

function saveTasks() {
  writeJson(tasksPath(), tasks);
  broadcast('tasks-changed', tasks);
  refreshState(true);
  if (notionSync) notionSync.localChanged();
}

// ---------------------------------------------------------------- sinkron Notion
let notionSync = null;
// Terapkan perubahan dari Notion ke tugas lokal (tanpa memicu sinkron balik).
function applyNotionEdits(edits) {
  const now = new Date().toISOString();
  for (const e of edits) {
    if (e.type === 'delete-local') { tasks = tasks.filter((t) => t.id !== e.taskId); continue; }
    const v = e.values;
    const date = isoOrNull(v.date);
    if (e.type === 'create-local') {
      if (tasks.some((t) => t.id === e.taskId)) continue;
      tasks.push({
        id: e.taskId, kind: 'task', repeat: 'none', title: v.title.slice(0, 200), description: null,
        priority: 'medium', status: v.done ? 'done' : 'pending', deadline: date, reminder_at: null,
        created_at: now, updated_at: now, reminded: true, overdue_notified: isPast(date), snooze_until: null, project_id: null,
      });
      continue;
    }
    const t = tasks.find((x) => x.id === e.taskId);
    if (!t) continue;
    if (v.title) t.title = v.title.slice(0, 200);
    t.status = v.done ? 'done' : 'pending';
    if (t.kind === 'reminder') {
      if (date && date !== t.reminder_at) { t.reminder_at = date; t.reminded = isPast(date); t.snooze_until = null; }
    } else if ((t.deadline || null) !== date) {
      t.deadline = date; t.overdue_notified = isPast(date);
    }
    t.updated_at = now;
  }
  writeJson(tasksPath(), tasks);
  broadcast('tasks-changed', tasks);
  refreshState(true);
}

function saveSettings() {
  writeJson(settingsPath(), settings);
}

// ---------------------------------------------------------------- helper tugas
const isoOrNull = (v) => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const isPast = (iso) => !!iso && Date.parse(iso) <= Date.now();
const isReminder = (t) => t.kind === 'reminder';
// "tugas" = yang punya deadline/dikerjakan; pengingat biasa tidak ikut dihitung
const pendingTasks = () => tasks.filter((t) => t.status === 'pending' && !isReminder(t));

// jadwal berikutnya untuk pengingat berulang (selalu di masa depan)
function nextOccurrence(iso, repeat) {
  const d = new Date(iso);
  const now = Date.now();
  let guard = 0;
  do {
    d.setDate(d.getDate() + (repeat === 'weekly' ? 7 : 1));
    if (repeat === 'weekdays') {
      while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
    }
    guard += 1;
  } while (d.getTime() <= now && guard < 4000);
  return d.toISOString();
}

// id proyek (folder) dari akun: uuid atau null = "Umum"
function validProjectId(value) {
  return typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value) ? value.toLowerCase() : null;
}

function addTask(data) {
  const title = String((data && data.title) || '').trim().slice(0, 200);
  if (!title) return null;
  const now = new Date().toISOString();
  const kind = data.kind === 'reminder' ? 'reminder' : 'task';
  const deadline = kind === 'reminder' ? null : isoOrNull(data.deadline);
  const reminderAt = isoOrNull(data.reminder_at);
  if (kind === 'reminder' && !reminderAt) return null; // pengingat wajib punya waktu
  const task = {
    id: crypto.randomUUID(),
    kind,
    repeat: kind === 'reminder' && REPEATS.includes(data.repeat) ? data.repeat : 'none',
    title,
    description: String(data.description || '').trim().slice(0, 2000) || null,
    priority: PRIORITIES.includes(data.priority) ? data.priority : 'medium',
    status: 'pending',
    deadline,
    reminder_at: reminderAt,
    created_at: now,
    updated_at: now,
    // penanda lokal: sudah pernah dikasih tahu atau belum
    reminded: isPast(reminderAt),
    overdue_notified: isPast(deadline),
    snooze_until: null,
    project_id: validProjectId(data.project_id),
  };
  // pengingat berulang yang waktunya sudah lewat: langsung loncat ke jadwal berikutnya
  if (task.kind === 'reminder' && task.repeat !== 'none' && task.reminded) {
    task.reminder_at = nextOccurrence(task.reminder_at, task.repeat);
    task.reminded = false;
  }
  tasks.push(task);
  saveTasks();
  setOverride('thinking', 'Oke, dicatat!', 2500);
  return task;
}

function updateTask(id, patch) {
  const t = tasks.find((x) => x.id === id);
  if (!t || !patch) return null;
  if (typeof patch.title === 'string' && patch.title.trim()) t.title = patch.title.trim().slice(0, 200);
  if ('description' in patch) t.description = String(patch.description || '').trim().slice(0, 2000) || null;
  if (PRIORITIES.includes(patch.priority)) t.priority = patch.priority;
  if (patch.kind === 'task' || patch.kind === 'reminder') t.kind = patch.kind;
  if ('project_id' in patch) t.project_id = validProjectId(patch.project_id);
  if ('repeat' in patch) t.repeat = REPEATS.includes(patch.repeat) ? patch.repeat : 'none';
  if (t.kind === 'reminder') {
    t.deadline = null;
    t.overdue_notified = true;
  } else {
    t.repeat = 'none';
  }
  if ('deadline' in patch && t.kind !== 'reminder') {
    t.deadline = isoOrNull(patch.deadline);
    t.overdue_notified = isPast(t.deadline);
  }
  if ('reminder_at' in patch) {
    t.reminder_at = isoOrNull(patch.reminder_at);
    t.reminded = isPast(t.reminder_at);
    t.snooze_until = null;
    if (t.kind === 'reminder' && t.repeat !== 'none' && t.reminded && t.reminder_at) {
      t.reminder_at = nextOccurrence(t.reminder_at, t.repeat);
      t.reminded = false;
    }
  }
  t.updated_at = new Date().toISOString();
  saveTasks();
  return t;
}

function toggleTask(id) {
  const t = tasks.find((x) => x.id === id);
  if (!t) return null;
  t.status = t.status === 'done' ? 'pending' : 'done';
  t.updated_at = new Date().toISOString();
  clearTaskOverride(id);
  saveTasks();
  if (t.status === 'done' && !isReminder(t)) {
    const left = pendingTasks().length;
    if (left === 0) setOverride('proud', 'Semua tugas beres! Kerja bagus.', 8000, { sound: true });
    else setOverride('happy', `Mantap! Tinggal ${left} tugas lagi.`, 5000, { sound: true });
  }
  return t;
}

function deleteTask(id) {
  tasks = tasks.filter((x) => x.id !== id);
  saveTasks();
  return true;
}

function snoozeTask(id, minutes) {
  const t = tasks.find((x) => x.id === id);
  const m = Math.min(Math.max(Number(minutes) || 10, 1), 1440);
  if (!t) return null;
  t.snooze_until = new Date(Date.now() + m * 60000).toISOString();
  t.updated_at = new Date().toISOString();
  clearTaskOverride(id);
  saveTasks();
  setOverride('thinking', `Oke, aku ingatkan lagi ${m} menit lagi.`, 4000);
  return t;
}

// tombol "Oke" pada pengingat: pengingat sekali jalan jadi selesai, yang berulang tetap hidup
function ackTask(id) {
  const t = tasks.find((x) => x.id === id);
  if (!t) return null;
  t.snooze_until = null;
  if (t.repeat === 'none' && t.status === 'pending') t.status = 'done';
  t.updated_at = new Date().toISOString();
  clearTaskOverride(id); // tanpa ini balon pengingat yang sama langsung muncul lagi
  saveTasks();
  return t;
}

// Hapus balon pengingat yang sedang tampil untuk tugas ini (dipakai tombol Oke / Tunda / Selesai).
function clearTaskOverride(id) {
  if (override && override.taskId === id) override = null;
}

// Gabungkan data dari cloud dengan status lokal pengingat (sudah diingatkan / ditunda).
// Status lokal ini tidak disimpan di Supabase, jadi jangan sampai tertimpa data sinkron.
function mergeCloudTask(incoming, prev) {
  const sameTime = (a, b) => (Date.parse(a || '') || 0) === (Date.parse(b || '') || 0);
  if (prev && (Date.parse(prev.updated_at || '') || 0) > (Date.parse(incoming.updated_at || '') || 0)) {
    return { task: { ...prev, visibility: 'personal' }, changed: true }; // versi di komputer lebih baru
  }
  const t = { ...incoming, visibility: 'personal' };
  let changed = false;
  if (prev && sameTime(prev.reminder_at, t.reminder_at)) {
    t.reminded = !!(prev.reminded || t.reminded);
    t.snooze_until = prev.snooze_until || null;
  } else {
    t.reminded = isPast(t.reminder_at);
    t.snooze_until = null;
  }
  if (prev && sameTime(prev.deadline, t.deadline)) t.overdue_notified = !!(prev.overdue_notified || t.overdue_notified);
  else t.overdue_notified = isPast(t.deadline);
  // pengingat berulang yang jadwalnya sudah lewat: lompat ke jadwal berikutnya, jangan bunyi berulang-ulang
  if (t.kind === 'reminder' && t.repeat && t.repeat !== 'none' && t.reminder_at && t.reminded && t.status === 'pending') {
    t.reminder_at = nextOccurrence(t.reminder_at, t.repeat);
    t.reminded = false;
    t.updated_at = new Date().toISOString();
    changed = true;
  }
  return { task: t, changed };
}

// ---------------------------------------------------------------- pengaturan
function sanitizeSettings(p) {
  const out = {};
  const num = (v, min, max) => Math.min(Math.max(Math.round(Number(v)), min), max);
  const time = (v) => (/^\d{2}:\d{2}$/.test(v) ? v : null);
  if ('size' in p) out.size = num(p.size, 100, 260);
  if ('opacity' in p) out.opacity = num(p.opacity, 30, 100);
  if ('sound' in p) out.sound = !!p.sound;
  if ('uiSound' in p) out.uiSound = !!p.uiSound;
  if ('theme' in p && ['light', 'dark', 'system'].includes(p.theme)) out.theme = p.theme;
  if ('showCharacter' in p) out.showCharacter = !!p.showCharacter;
  if ('autoStart' in p) out.autoStart = !!p.autoStart;
  if ('trackCursor' in p) out.trackCursor = !!p.trackCursor;
  if ('dockInDashboard' in p) out.dockInDashboard = !!p.dockInDashboard;
  if ('color' in p && colorLib.normalizeHex(p.color)) out.color = colorLib.normalizeHex(p.color);
  if ('encourageEveryMin' in p) out.encourageEveryMin = num(p.encourageEveryMin, 0, 240);
  if ('quietStart' in p && time(p.quietStart)) out.quietStart = p.quietStart;
  if ('quietEnd' in p && time(p.quietEnd)) out.quietEnd = p.quietEnd;
  if ('x' in p) out.x = Number.isFinite(p.x) ? Math.round(p.x) : null;
  if ('y' in p) out.y = Number.isFinite(p.y) ? Math.round(p.y) : null;
  if ('edge' in p) out.edge = p.edge === 'left' || p.edge === 'right' ? p.edge : null;
  if (p.x === null && p.y === null) out.edge = null;
  return out;
}

function applySettings(patch) {
  const prev = settings;
  settings = { ...settings, ...sanitizeSettings(patch || {}) };
  saveSettings();

  if (charWin && !charWin.isDestroyed()) {
    if (patch && patch.x === null && patch.y === null) {
      characterEdge = 'right';
      bubbleBelow = false;
      const b = defaultBounds();
      charWin.setBounds(b);
      charWin.webContents.send('character:edge', characterEdge);
      charWin.webContents.send('character:placement', { bubbleBelow });
    } else if (prev.size !== settings.size && !docked) {
      const b = charWin.getBounds();
      const h = settings.size + BUBBLE_H;
      const charTop = bubbleBelow ? b.y : b.y + BUBBLE_H;
      const x = characterEdge === 'right' ? b.x + settings.size - prev.size : b.x;
      charWin.setBounds({ x, y: bubbleBelow ? charTop : charTop - BUBBLE_H, width: WIN_W, height: h });
    }
    if (settings.showCharacter && !charWin.isVisible()) charWin.showInactive();
    if (!settings.showCharacter && charWin.isVisible()) charWin.hide();
    if (!settings.showCharacter && shareService.active) shareService.stop('character-hidden');
  }
  if (prev.autoStart !== settings.autoStart && app.isPackaged) {
    app.setLoginItemSettings({ openAtLogin: settings.autoStart });
  }
  broadcast('settings-changed', settings);
  if (!settings.dockInDashboard || !settings.showCharacter) undock(false);
  else if (prev.dockInDashboard !== settings.dockInDashboard || prev.size !== settings.size) maybeDock();
  updateCursorPolling();
  refreshState(true);
  if (tray) tray.setContextMenu(buildMenu());
  return settings;
}

// ---------------------------------------------------------------- ekspresi karakter
function toMin(s) {
  const [h, m] = String(s).split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function inQuietHours() {
  const d = new Date();
  const cur = d.getHours() * 60 + d.getMinutes();
  const a = toMin(settings.quietStart);
  const b = toMin(settings.quietEnd);
  if (a === b) return false;
  return a < b ? cur >= a && cur < b : cur >= a || cur < b;
}

function baseState() {
  const now = Date.now();
  if (inQuietHours()) return { state: 'sleep' };
  if (powerMonitor.getSystemIdleTime() > 600) return { state: 'afk' };

  const pending = pendingTasks();
  const overdue = pending.filter((t) => t.deadline && Date.parse(t.deadline) < now);
  if (overdue.length) return { state: 'marah', text: `${overdue.length} tugas sudah terlambat!` };

  const soon = pending.filter((t) => t.deadline && Date.parse(t.deadline) - now < 60 * 60000);
  if (soon.length) return { state: 'urgent', text: `Deadline dekat: ${soon[0].title}` };

  if (dashWin && !dashWin.isDestroyed() && dashWin.isVisible()) return { state: 'working' };
  if (new Date().getHours() >= 20 && pending.length) return { state: 'overtime', text: 'Masih lembur nih? Jangan lupa istirahat.' };
  return { state: 'idle' };
}

function currentView() {
  if (override && Date.now() < override.until) return override;
  override = null;
  return baseState();
}

function refreshState(force) {
  if (!charWin || charWin.isDestroyed()) return;
  const v = currentView();
  const key = JSON.stringify([v.state, v.text || '', v.taskId || '', v.until || 0]);
  if (key === lastKey && !force) return;
  lastKey = key;
  charWin.webContents.send('character:state', {
    state: v.state,
    text: v.text || '',
    sound: !!v.sound && settings.sound,
    taskId: v.taskId || null,
    kind: v.kind || 'task',
    ttl: v.until ? Math.max(v.until - Date.now(), 1000) : 8000,
  });
}

function setOverride(state, text, ms, opts = {}) {
  override = {
    state, text, until: Date.now() + ms, sound: !!opts.sound, taskId: opts.taskId || null, kind: opts.kind || 'task',
  };
  refreshState(true);
}

// ---------------------------------------------------------------- mata ikut kursor
let cursorTimer = null;
let lastLook = { x: 99, y: 99 };

function sendCursor() {
  if (!charWin || charWin.isDestroyed() || !charWin.isVisible()) return;
  const p = screen.getCursorScreenPoint();
  const b = charWin.getBounds();
  const cx = b.x + b.width / 2; // titik tengah kepala karakter
  const cy = b.y + b.height - settings.size * 0.5;
  const R = 300; // jarak (px) sampai mata mentok ke pojok
  const nx = Math.max(-1, Math.min(1, (p.x - cx) / R));
  const ny = Math.max(-1, Math.min(1, (p.y - cy) / R));
  if (Math.abs(nx - lastLook.x) < 0.02 && Math.abs(ny - lastLook.y) < 0.02) return;
  lastLook = { x: nx, y: ny };
  charWin.webContents.send('character:cursor', { x: +nx.toFixed(3), y: +ny.toFixed(3) });
}

function updateCursorPolling() {
  const want = settings.trackCursor && settings.showCharacter && charWin && !charWin.isDestroyed();
  if (want && !cursorTimer) {
    cursorTimer = setInterval(sendCursor, 50);
  } else if (!want && cursorTimer) {
    clearInterval(cursorTimer);
    cursorTimer = null;
    lastLook = { x: 99, y: 99 };
    if (charWin && !charWin.isDestroyed()) charWin.webContents.send('character:cursor', { x: 0, y: 0 });
  }
}

// ---------------------------------------------------------------- notifikasi + penjadwal
function notify(title, body) {
  try {
    if (process.platform === 'darwin' && app.dock) { try { app.dock.bounce('informational'); } catch (_e) {} }
    if (!Notification.isSupported()) return;
    const n = new Notification({ title, body, icon: nativeImage.createFromPath(sprite('idle')) });
    n.on('click', showDashboard);
    n.show();
  } catch (err) {
    console.error('Notifikasi gagal:', err);
  }
}

function deadlineText(t) {
  if (!t.deadline) return '';
  return new Date(t.deadline).toLocaleString('id-ID', {
    weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  });
}

function fireReminder(t) {
  if (isReminder(t)) {
    // pengingat biasa: santai, bukan deadline
    const jam = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    notify(`Pengingat: ${t.title}`, t.description || `Sekarang jam ${jam}`);
    setOverride('reminder', `Pengingat: ${t.title}`, 20000, { sound: true, taskId: t.id, kind: 'reminder' });
    return;
  }
  const soon = t.deadline && Date.parse(t.deadline) - Date.now() < 60 * 60000;
  const state = t.priority === 'urgent' || soon ? 'urgent' : 'reminder';
  notify(`Pengingat: ${t.title}`, t.deadline ? `Deadline ${deadlineText(t)}` : 'Jangan lupa ya!');
  setOverride(state, `Jangan lupa! ${t.title}`, 20000, { sound: true, taskId: t.id });
}

function fireOverdue(t) {
  notify(`Terlambat: ${t.title}`, `Deadline ${deadlineText(t)} sudah lewat.`);
  setOverride('marah', `"${t.title}" sudah lewat deadline!`, 20000, { sound: true, taskId: t.id });
}

function maybeEncourage(now) {
  const every = settings.encourageEveryMin * 60000;
  if (!every || now - lastEncourage < every) return;
  lastEncourage = now;
  if (inQuietHours() || powerMonitor.getSystemIdleTime() > 600) return;
  const n = pendingTasks().length;
  if (!n) return;
  setOverride('encourage', `Semangat! Masih ada ${n} tugas yang menunggu.`, 8000);
}

function tick() {
  const now = Date.now();
  let changed = false;
  for (const t of tasks) {
    if (t.status !== 'pending') continue;
    if (t.reminder_at && !t.reminded && Date.parse(t.reminder_at) <= now) {
      if (isReminder(t) && t.repeat !== 'none') {
        t.reminder_at = nextOccurrence(t.reminder_at, t.repeat); // jadwal berikutnya
        t.reminded = false;
        // wajib: tanpa updated_at baru, sinkron cloud mengembalikan jam lama dan pengingat bunyi tiap 10 detik
        t.updated_at = new Date().toISOString();
      } else {
        t.reminded = true;
      }
      changed = true;
      fireReminder(t);
    }
    if (t.snooze_until && Date.parse(t.snooze_until) <= now) {
      t.snooze_until = null;
      changed = true;
      fireReminder(t);
    }
    if (!isReminder(t) && t.deadline && !t.overdue_notified && Date.parse(t.deadline) < now) {
      t.overdue_notified = true;
      changed = true;
      fireOverdue(t);
    }
  }
  if (changed) saveTasks();
  if (pendingError && charWin) {
    setOverride('error', pendingError, 12000);
    pendingError = null;
  }
  maybeEncourage(now);
  refreshState(false);
}

// ---------------------------------------------------------------- jendela
function defaultBounds() {
  const h = settings.size + BUBBLE_H;
  const wa = screen.getPrimaryDisplay().workArea;
  return { x: wa.x + wa.width - WIN_W - 20, y: wa.y + wa.height - h - 10, width: WIN_W, height: h };
}

function initialBounds() {
  const def = defaultBounds();
  if (!Number.isFinite(settings.x) || !Number.isFinite(settings.y)) {
    characterEdge = 'right';
    bubbleBelow = false;
    return def;
  }
  // Newer saved positions track the robot itself, so switching edge alignment
  // never makes the character jump sideways after a restart.
  if (settings.edge === 'left' || settings.edge === 'right') {
    characterEdge = settings.edge;
    const display = screen.getDisplayNearestPoint({ x: settings.x + settings.size / 2, y: settings.y + settings.size / 2 });
    bubbleBelow = settings.y - display.workArea.y < BUBBLE_H;
    const x = settings.x - (characterEdge === 'right' ? WIN_W - settings.size : 0);
    const y = settings.y - (bubbleBelow ? 0 : BUBBLE_H);
    return { ...def, x, y };
  }
  // Backward compatibility with positions saved by older releases.
  const cx = settings.x + WIN_W / 2;
  const cy = settings.y + def.height / 2;
  const visible = screen.getAllDisplays().some((d) => {
    const a = d.workArea;
    return cx >= a.x && cx <= a.x + a.width && cy >= a.y && cy <= a.y + a.height;
  });
  characterEdge = 'right';
  bubbleBelow = false;
  return visible ? { ...def, x: settings.x, y: settings.y } : def;
}

function createCharacterWindow({ firstRun = false } = {}) {
  const b = initialBounds();
  charWin = new BrowserWindow({
    ...b,
    transparent: true,
    frame: false,
    resizable: false,
    hasShadow: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  charWin.setAlwaysOnTop(true, 'screen-saver');
  charWin.setIgnoreMouseEvents(true, { forward: true });
  charIgnoring = true;
  lockNavigation(charWin);
  charWin.loadFile(path.join(__dirname, 'character', 'index.html'));
  charWin.once('ready-to-show', () => {
    if (settings.showCharacter) charWin.showInactive();
  });
  charWin.webContents.on('did-finish-load', () => {
    charWin.webContents.send('settings-changed', settings);
    const b = charWin.getBounds();
    const area = screen.getDisplayMatching(b).workArea;
    if (settings.edge !== 'left' && settings.edge !== 'right') {
      characterEdge = b.x + WIN_W / 2 < area.x + area.width / 2 ? 'left' : 'right';
    }
    charWin.webContents.send('character:edge', characterEdge);
    charWin.webContents.send('character:placement', { bubbleBelow });
    updateCursorPolling();
    startHoverProbe();
    refreshState(true);
    if (firstRun) setTimeout(() => {
      setOverride('happy', 'Halo, saya BalBul, asisten reminder kecilmu.', 6000);
    }, 1500);
  });
  charWin.webContents.on('render-process-gone', () => { if (shareService.active) shareService.stop('renderer-gone'); });
  charWin.on('closed', () => {
    if (dragTimer) clearInterval(dragTimer);
    dragTimer = null; dragStart = null; charWin = null;
    stopHoverProbe();
    if (shareService.active) shareService.stop('character-closed');
  });
}

function showDashboard({ silent = false } = {}) {
  if (dashWin && !dashWin.isDestroyed()) {
    if (dashWin.isMinimized()) dashWin.restore();
    dashWin.show();
    dashWin.focus();
    return;
  }
  dashWin = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: 'balBul',
    backgroundColor: '#f6f8f8',
    autoHideMenuBar: true,
    show: false,
    icon: sprite('idle'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // Dashboard tetap menerima Realtime meski jendelanya disembunyikan/minimize.
      backgroundThrottling: false,
    },
  });
  dashWin.setMenu(null);
  lockNavigation(dashWin);
  dashWin.loadFile(path.join(__dirname, 'dashboard', 'index.html'));
  dashWin.once('ready-to-show', () => { if (!silent && dashWin && !dashWin.isDestroyed()) dashWin.show(); });
  // tombol X hanya menyembunyikan, balBul tetap jalan di tray
  dashWin.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
      dashWin.hide();
    }
  });
  dashWin.on('show', () => { refreshState(true); maybeDock(); });
  dashWin.on('hide', () => { refreshState(true); undock(); });
  dashWin.on('minimize', () => undock());
  dashWin.on('restore', () => maybeDock());
  for (const ev of ['move', 'resize', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) dashWin.on(ev, () => followDock());
  dashWin.on('closed', () => { undock(false); dashWin = null; dockSlot = null; });
}

function toggleDashboard() {
  if (dashWin && !dashWin.isDestroyed() && dashWin.isVisible() && dashWin.isFocused()) dashWin.hide();
  else showDashboard();
}

function buildMenu() {
  return Menu.buildFromTemplate([
    { label: 'Buka balBul', click: showDashboard },
    {
      label: settings.showCharacter ? 'Sembunyikan karakter' : 'Tampilkan karakter',
      click: () => applySettings({ showCharacter: !settings.showCharacter }),
    },
    { type: 'separator' },
    { label: 'Keluar', click: () => { quitting = true; app.quit(); } },
  ]);
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(sprite('idle')).resize({ width: 20, height: 20 }));
  tray.setToolTip('balBul');
  tray.setContextMenu(buildMenu());
  tray.on('click', showDashboard);
}

// ---------------------------------------------------------------- IPC
ipcMain.handle('tasks:list', () => tasks);
ipcMain.handle('tasks:replace-cloud-personal', (event, list) => {
  if (!dashWin || event.sender !== dashWin.webContents || !Array.isArray(list) || list.length > 2000) return false;
  const keep = tasks.filter((task) => task.visibility === 'shared');
  const prevById = new Map(tasks.map((task) => [task.id, task]));
  let changed = false;
  const valid = list.filter((task) => task && typeof task.id === 'string' && typeof task.title === 'string')
    .map((task) => {
      const result = mergeCloudTask(task, prevById.get(task.id));
      if (result.changed) changed = true;
      return result.task;
    });
  // Catatan baru dari HP/web (bukan dari komputer ini): balBul bilang sudah dicatat.
  const fresh = cloudTasksLoaded
    ? valid.filter((task) => !prevById.has(task.id) && task.status === 'pending'
      && Date.now() - (Date.parse(task.created_at || '') || 0) < 10 * 60000)
    : [];
  cloudTasksLoaded = true;
  tasks = [...keep, ...valid];
  writeJson(tasksPath(), tasks);
  if (notionSync) notionSync.localChanged();
  if (fresh.length === 1) {
    const t = fresh[0];
    const label = t.kind === 'reminder' ? 'pengingat' : 'to-do';
    setOverride('happy', `Oke, sudah kucatat ${label}: ${t.title}`, 6000, { sound: true });
  } else if (fresh.length > 1) {
    setOverride('happy', `Oke, ${fresh.length} catatan baru sudah kucatat!`, 6000, { sound: true });
  }
  // kalau versi komputer lebih baru, kirim balik ke dashboard supaya ikut diunggah ke cloud
  if (charWin && !charWin.isDestroyed()) charWin.webContents.send('tasks-changed', tasks);
  // ditunda sedikit supaya dashboard sudah selesai menerapkan data cloud lalu menjadwalkan unggah
  if (changed) setTimeout(() => { if (dashWin && !dashWin.isDestroyed()) dashWin.webContents.send('tasks-changed', tasks); }, 400);
  refreshState(true);
  return true;
});
ipcMain.handle('tasks:add', (_e, data) => addTask(data));
ipcMain.handle('tasks:update', (_e, id, patch) => updateTask(id, patch));
ipcMain.handle('tasks:toggle', (_e, id) => toggleTask(id));
ipcMain.handle('tasks:delete', (_e, id) => deleteTask(id));
ipcMain.handle('tasks:snooze', (_e, id, minutes) => snoozeTask(id, minutes));
ipcMain.handle('tasks:ack', (_e, id) => ackTask(id));
ipcMain.handle('share:start', (event, filePath) => {
  if (!charWin || event.sender !== charWin.webContents) return { ok: false, code: 'denied' };
  return shareService.start(filePath);
});
ipcMain.handle('share:stop', (event) => {
  if (!charWin || event.sender !== charWin.webContents) return { ok: false, code: 'denied' };
  return shareService.stop('closed');
});
ipcMain.handle('receive:start', (event) => {
  if (!dashWin || event.sender !== dashWin.webContents) return { ok: false, code: 'denied' };
  return shareService.startReceive();
});
ipcMain.handle('receive:stop', (event) => {
  if (!dashWin || event.sender !== dashWin.webContents) return { ok: false, code: 'denied' };
  return shareService.stop('receive-closed');
});
ipcMain.handle('receive:open-folder', async (event) => {
  if (!dashWin || event.sender !== dashWin.webContents) return false;
  const folder = path.join(app.getPath('downloads'), 'BalBul Drop');
  await fs.promises.mkdir(folder, { recursive: true });
  return shell.openPath(folder);
});
ipcMain.on('app:share-to-friend', (event, value) => {
  if (!charWin || event.sender !== charWin.webContents) return;
  const share = ShareCard.normalize(value);
  if (!share || share.expiresAt <= Date.now()) return;
  clipboard.writeText(share.url);
  if (charWin && !charWin.isDestroyed()) charWin.webContents.send('share:copied');
  showDashboard();
  const sendPicker = () => {
    if (dashWin && !dashWin.isDestroyed()) dashWin.webContents.send('share:pick-friend', share);
  };
  if (dashWin.webContents.isLoading()) dashWin.webContents.once('did-finish-load', sendPicker);
  else setTimeout(sendPicker, 50);
});
ipcMain.on('app:open-share-download', (event, url) => {
  if (event.sender !== charWin?.webContents && event.sender !== dashWin?.webContents) return;
  if (typeof url !== 'string' || !ShareCard.URL_PATTERN.test(url)) return;
  shell.openExternal(url).catch((error) => console.error('Gagal membuka download Share:', error.message));
});
ipcMain.on('app:open-external-link', (event, value) => {
  if (event.sender !== charWin?.webContents && event.sender !== dashWin?.webContents) return;
  if (typeof value !== 'string' || value.length > 2048) return;
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return;
    shell.openExternal(url.href).catch((error) => console.error('Gagal membuka tautan:', error.message));
  } catch (_) { /* invalid URL */ }
});
// ---- sprite berwarna: biru asli diputar ke warna pilihan, hasilnya disimpan sementara (cache)
const SPRITE_NAMES = ['idle', 'happy', 'reminder', 'urgent', 'marah', 'thinking', 'working', 'proud',
  'encourage', 'wait', 'sleep', 'afk', 'overtime', 'error', 'offline'];
const spriteCache = new Map();
function coloredDataUrl(file, color) {
  color = colorLib.normalizeHex(color) || settings.color;
  const key = file + '|' + color;
  if (spriteCache.has(key)) return spriteCache.get(key);
  let img = nativeImage.createFromPath(file);
  if (!img.isEmpty() && color !== colorLib.DEFAULT) {
    const { width, height } = img.getSize();
    const buf = Buffer.from(img.toBitmap());
    colorLib.recolorPixels(buf, color, 'bgra');
    img = nativeImage.createFromBitmap(buf, { width, height });
  }
  const url = img.toDataURL();
  if (spriteCache.size > 80) spriteCache.clear();
  spriteCache.set(key, url);
  return url;
}
ipcMain.handle('sprite:get', (_e, name, noeyes) => {
  if (!SPRITE_NAMES.includes(name)) return null;
  return coloredDataUrl(sprite(name + (noeyes ? '-noeyes' : '')));
});
ipcMain.handle('avatar:get', (_e, color) => coloredDataUrl(path.join(ROOT, 'assets', 'avatar.png'), color));
ipcMain.handle('settings:get', () => settings);
ipcMain.handle('notion:status', () => (notionSync ? notionSync.getStatus() : { connected: false }));
ipcMain.handle('notion:connect', async (_e, token, database) => {
  try { return { ok: true, status: await notionSync.connect(token, database) }; }
  catch (err) { return { ok: false, error: err.message }; }
});
ipcMain.handle('notion:disconnect', () => notionSync.disconnect());
ipcMain.handle('notion:sync', () => notionSync.syncNow());
ipcMain.handle('settings:set', (_e, patch) => applySettings(patch));

// Token sesi Supabase disimpan terenkripsi memakai Windows DPAPI melalui safeStorage.
ipcMain.handle('auth-storage:get', () => {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Penyimpanan aman Windows tidak tersedia.');
  const file = authSessionPath();
  if (!fs.existsSync(file)) return null;
  try { return safeStorage.decryptString(fs.readFileSync(file)); }
  catch (err) { console.error('Gagal membuka sesi akun:', err); return null; }
});
ipcMain.handle('auth-storage:set', (_e, value) => {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Penyimpanan aman Windows tidak tersedia.');
  if (typeof value !== 'string' || value.length > 200000) throw new Error('Data sesi tidak valid.');
  fs.mkdirSync(path.dirname(authSessionPath()), { recursive: true });
  fs.writeFileSync(authSessionPath(), safeStorage.encryptString(value));
  return true;
});
ipcMain.handle('auth-storage:remove', () => {
  try { fs.rmSync(authSessionPath(), { force: true }); } catch (_) { /* abaikan */ }
  return true;
});

ipcMain.on('char:ignore', (_e, ignore) => {
  charIgnoring = !!ignore;
  if (charWin && !charWin.isDestroyed()) charWin.setIgnoreMouseEvents(!!ignore, { forward: true });
});

// macOS: jendela klik-tembus tidak menerima event mouse/drag dari OS (forward hanya jalan di
// Windows), jadi file yang diseret ke robot tidak pernah memicu dragenter. Proses utama
// mengintip posisi kursor dan memberi tahu renderer, supaya robot bisa jadi "padat" duluan.
let charIgnoring = true;
let hoverProbeTimer = null;
function startHoverProbe() {
  if (process.platform !== 'darwin' || hoverProbeTimer) return;
  hoverProbeTimer = setInterval(() => {
    if (!charWin || charWin.isDestroyed() || !charWin.isVisible() || !charIgnoring) return;
    const p = screen.getCursorScreenPoint();
    const b = charWin.getBounds();
    if (p.x < b.x || p.y < b.y || p.x >= b.x + b.width || p.y >= b.y + b.height) return;
    charWin.webContents.send('char:hover-probe', { x: p.x - b.x, y: p.y - b.y });
  }, 60);
}
function stopHoverProbe() {
  if (hoverProbeTimer) clearInterval(hoverProbeTimer);
  hoverProbeTimer = null;
}
// ---- geser karakter ----
// Jendela karakter besar dan transparan (ruang balon/QR), berat kalau digeser tiap frame.
// Selama diseret jendela dikecilkan sebesar robot (robot menempel di sudut jendela, jadi
// tidak bergeser). Posisi diambil dari kursor OS di proses utama (satu sumber koordinat,
// tanpa selisih skala layar) dan digerakkan tiap frame dari renderer (sinkron dengan layar).
function stopDragWatch() {
  if (dragTimer) clearInterval(dragTimer);
  dragTimer = null;
}

function moveDraggedCharacter() {
  if (!dragStart || !charWin || charWin.isDestroyed()) return;
  const cursor = screen.getCursorScreenPoint();
  const area = screen.getDisplayNearestPoint(cursor).workArea;
  const pos = dragMath.followCursor({ cursor, offset: dragStart.offset, size: settings.size, area });
  dragStart.area = area;
  if (pos.left === dragStart.left && pos.top === dragStart.top) return;
  dragStart.left = pos.left;
  dragStart.top = pos.top;
  charWin.setBounds({ x: pos.left, y: pos.top, width: settings.size, height: settings.size }, false);
}

function finishDrag() {
  stopDragWatch();
  if (!dragStart) return;
  const drag = dragStart;
  dragStart = null;
  if (!charWin || charWin.isDestroyed()) return;
  const size = settings.size;
  const area = drag.area || screen.getDisplayNearestPoint({ x: drag.left + size / 2, y: drag.top + size / 2 }).workArea;
  const place = dragMath.placementFor({ left: drag.left, top: drag.top, size, area, bubbleH: BUBBLE_H });
  characterEdge = place.edge;
  bubbleBelow = place.below;
  settings.x = drag.left;
  settings.y = drag.top;
  settings.edge = characterEdge;
  saveSettings();
  // jendela masih sebesar robot, jadi mengganti sisi/penempatan sekarang tidak terlihat;
  // beri renderer waktu menerapkannya sebelum jendela dibesarkan lagi untuk balon
  charWin.webContents.send('character:edge', characterEdge);
  charWin.webContents.send('character:placement', { bubbleBelow });
  // Saat jendela dibesarkan, Windows sempat menampilkan 1 frame lama yang menempel di pojok atas
  // (robot "nongol" di atas sekejap). Jadi: renderer sembunyikan isi dulu, baru jendela dibesarkan,
  // lalu renderer menampilkannya lagi setelah tata letak baru tergambar.
  const bounds = dragMath.fullBounds({
    left: drag.left, top: drag.top, edge: characterEdge, below: bubbleBelow, size, winW: WIN_W, bubbleH: BUBBLE_H,
  });
  let done = false;
  const expand = () => {
    if (done) return;
    done = true;
    clearTimeout(expandFallback);
    ipcMain.removeListener('char:expand-ready', onReady);
    if (!charWin || charWin.isDestroyed() || dragStart) return;
    charWin.setBounds(bounds, false);
  };
  const onReady = (event) => { if (charWin && event.sender === charWin.webContents) expand(); };
  ipcMain.on('char:expand-ready', onReady);
  const expandFallback = setTimeout(expand, 200);
  charWin.webContents.send('character:expand-prep');
}

ipcMain.on('char:drag-start', () => {
  if (!charWin || charWin.isDestroyed() || docked) return;
  if (dragStart) finishDrag();
  stopDragWatch();
  const size = settings.size;
  const cursor = screen.getCursorScreenPoint();
  const robotPos = dragMath.robotFromBounds({ bounds: charWin.getBounds(), edge: characterEdge, below: bubbleBelow, size });
  dragStart = {
    offset: { x: cursor.x - robotPos.left, y: cursor.y - robotPos.top },
    left: robotPos.left,
    top: robotPos.top,
    area: null,
    lastFrame: Date.now(),
  };
  charWin.setBounds({ x: robotPos.left, y: robotPos.top, width: size, height: size }, false);
  // cadangan: kalau renderer berhenti mengirim frame, tetap ikuti kursor
  dragTimer = setInterval(() => {
    if (dragStart && Date.now() - dragStart.lastFrame > 100) moveDraggedCharacter();
  }, 50);
});
ipcMain.on('char:drag-frame', () => {
  if (!dragStart) return;
  dragStart.lastFrame = Date.now();
  moveDraggedCharacter();
});
ipcMain.on('char:drag-end', () => {
  if (!dragStart) return;
  moveDraggedCharacter();
  finishDrag();
});
// ---- robot "naik" ke panel chat Dashboard ----
// Saat Dashboard terbuka, jendela robot dikecilkan sebesar robot lalu terbang ke kotak kosong
// di bawah chat Tanya balBul (posisinya dilaporkan Dashboard). Selama menempel, jendela robot
// jadi "anak" Dashboard: ikut di atas Dashboard saja, tidak menutupi aplikasi lain.
// Dashboard ditutup/minimize -> robot terbang balik ke posisi semula di desktop.
let dockSlot = null; // { x, y, width, height, visible } dalam koordinat isi jendela Dashboard
let docked = null; // { left, top } = posisi robot di desktop sebelum naik
let dockAnim = null;
let charBusy = false; // robot sedang menampilkan QR/chat sendiri: jangan dipindah
const easeOut = (t) => 1 - Math.pow(1 - t, 3);

function dockTarget() {
  if (!dashWin || dashWin.isDestroyed() || !dockSlot || !dockSlot.visible) return null;
  const c = dashWin.getContentBounds();
  const side = Math.round(Math.max(60, Math.min(dockSlot.width, dockSlot.height)));
  return {
    x: Math.round(c.x + dockSlot.x + (dockSlot.width - side) / 2),
    y: Math.round(c.y + dockSlot.y + dockSlot.height - side),
    width: side,
    height: side,
  };
}

function animateChar(to, ms, done) {
  if (dockAnim) clearInterval(dockAnim);
  dockAnim = null;
  if (!charWin || charWin.isDestroyed()) return;
  const from = charWin.getBounds();
  const t0 = Date.now();
  const step = () => {
    if (!charWin || charWin.isDestroyed()) { clearInterval(dockAnim); dockAnim = null; return; }
    const k = Math.min(1, (Date.now() - t0) / ms);
    const e = easeOut(k);
    const lerp = (a, b) => Math.round(a + (b - a) * e);
    charWin.setBounds({ x: lerp(from.x, to.x), y: lerp(from.y, to.y), width: lerp(from.width, to.width), height: lerp(from.height, to.height) }, false);
    if (k >= 1) { clearInterval(dockAnim); dockAnim = null; if (done) done(); }
  };
  dockAnim = setInterval(step, 16);
  step();
}

function canDock() {
  return settings.dockInDashboard && settings.showCharacter && !charBusy && !dragStart &&
    charWin && !charWin.isDestroyed() && dashWin && !dashWin.isDestroyed() &&
    dashWin.isVisible() && !dashWin.isMinimized() && !!dockTarget();
}

function maybeDock() {
  if (docked) { followDock(); return; }
  if (!canDock()) return;
  const target = dockTarget();
  const size = settings.size;
  const robot = dragMath.robotFromBounds({ bounds: charWin.getBounds(), edge: characterEdge, below: bubbleBelow, size });
  docked = { left: robot.left, top: robot.top };
  charWin.webContents.send('character:dock', { docked: true });
  charWin.setBounds({ x: robot.left, y: robot.top, width: size, height: size }, false);
  charWin.setAlwaysOnTop(false);
  try { charWin.setParentWindow(dashWin); } catch (_) { /* platform lama */ }
  if (!charWin.isVisible()) charWin.showInactive();
  sendDockMood('fly');
  animateChar(target, 480, () => sendDockMood('landed'));
}

function followDock() {
  if (!docked || dockAnim) return;
  if (!dashWin || dashWin.isDestroyed() || !dashWin.isVisible() || dashWin.isMinimized()) { undock(); return; }
  const target = dockTarget();
  if (!target) { undock(); return; }
  if (charWin && !charWin.isDestroyed()) charWin.setBounds(target, false);
}

function undock(animated = true) {
  if (!docked) return;
  const back = docked;
  docked = null;
  if (!charWin || charWin.isDestroyed()) return;
  try { charWin.setParentWindow(null); } catch (_) { /* abaikan */ }
  charWin.setAlwaysOnTop(true, 'screen-saver');
  const size = settings.size;
  const land = () => {
    if (!charWin || charWin.isDestroyed()) return;
    charWin.webContents.send('character:dock', { docked: false });
    // pakai alur "selesai diseret": hitung sisi balon lalu besarkan jendela tanpa kedip
    dragStart = { left: back.left, top: back.top, area: null };
    finishDrag();
    if (!settings.showCharacter) charWin.hide();
  };
  if (animated && settings.showCharacter) { sendDockMood('fly'); animateChar({ x: back.left, y: back.top, width: size, height: size }, 420, land); }
  else { if (dockAnim) clearInterval(dockAnim); dockAnim = null; charWin.setBounds({ x: back.left, y: back.top, width: size, height: size }, false); land(); }
}

function sendDockMood(mood) {
  if (charWin && !charWin.isDestroyed()) charWin.webContents.send('character:dock-mood', mood);
}

ipcMain.on('dock:slot', (event, slot) => {
  if (!dashWin || event.sender !== dashWin.webContents || !slot || typeof slot !== 'object') return;
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  dockSlot = { x: num(slot.x), y: num(slot.y), width: num(slot.width), height: num(slot.height), visible: !!slot.visible && num(slot.width) > 40 };
  if (dockSlot.visible) maybeDock(); else undock();
});
ipcMain.on('dock:mood', (event, mood) => {
  if (!dashWin || event.sender !== dashWin.webContents || !docked) return;
  if (['typing', 'idle', 'thinking', 'answer', 'happy', 'error'].includes(mood)) sendDockMood(mood);
});
ipcMain.on('char:busy', (event, busy) => {
  if (!charWin || event.sender !== charWin.webContents) return;
  charBusy = !!busy;
  if (charBusy) undock(); else setTimeout(maybeDock, 300);
});
ipcMain.on('char:click', toggleDashboard);
ipcMain.on('char:menu', () => {
  if (charWin && !charWin.isDestroyed()) buildMenu().popup({ window: charWin });
});
ipcMain.on('app:open-dashboard', () => showDashboard());
ipcMain.on('char:quick-reply', (_e, payload) => {
  if (!payload || typeof payload.conversationId !== 'string' || !dashWin || dashWin.isDestroyed()) return;
  const body = String(payload.body || '').trim().slice(0, 4000);
  if (body) dashWin.webContents.send('chat:quick-reply', { conversationId: payload.conversationId, body });
});
ipcMain.on('app:notify-chat', (_e, payload) => {
  if (!payload || typeof payload.conversationId !== 'string') return;
  const title = String(payload.title || 'Pesan baru').slice(0, 120);
  const rawBody = String(payload.body || '').slice(0, 4000);
  const share = ShareCard.parse(rawBody);
  const body = share ? `${share.name} · ${ShareCard.formatSize(share.size)}` : rawBody.slice(0, 500);
  if (share) {
    QRCode.toDataURL(share.url, { errorCorrectionLevel: 'M', margin: 4, width: 192, color: { dark: '#000000', light: '#ffffff' } })
      .then((qr) => {
        if (charWin && !charWin.isDestroyed()) charWin.webContents.send('character:share-received', { ...share, qr });
      })
      .catch((error) => console.error('QR notifikasi Share gagal:', error.message));
  } else if (charWin && !charWin.isDestroyed()) {
    charWin.webContents.send('character:chat-message', { conversationId: payload.conversationId, sender: title, body });
  }

  if (process.platform === 'darwin' && app.dock) { try { app.dock.bounce('informational'); } catch (_e) {} } // fallback kalau izin notifikasi Mac belum aktif
  if (!Notification.isSupported()) return;
  try {
    const notificationTitle = share ? `Ada file dari ${share.sender}!` : `Pesan baru · ${title}`;
    const notificationBody = share ? `${share.name} · ${ShareCard.formatSize(share.size)} · Buka balBul untuk scan QR` : body;
    const n = new Notification({ title: notificationTitle, body: notificationBody, icon: nativeImage.createFromPath(sprite('idle')) });
    n.on('click', () => {
      showDashboard();
      if (dashWin && !dashWin.isDestroyed()) {
        const conversationId = payload.conversationId;
        dashWin.webContents.send('chat:open-conversation', { conversationId });
      }
    });
    n.show();
  } catch (err) { console.error('Notifikasi chat gagal:', err); }
});

// ---------------------------------------------------------------- chat AI dari robot
// Robot (jendela karakter) tidak punya sesi akun. Pertanyaan diteruskan ke Dashboard
// (yang memegang sesi Supabase), lalu jawabannya dikembalikan ke robot.
const aiPending = new Map();
let aiSeq = 0;
ipcMain.handle('ai:ask', (_e, message) => {
  const text = typeof message === 'string' ? message.trim().slice(0, 4000) : '';
  if (!text) return { error: 'Pesannya masih kosong.' };
  if (!dashWin || dashWin.isDestroyed()) showDashboard({ silent: true });
  const id = ++aiSeq;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      aiPending.delete(id);
      resolve({ error: 'BalBul kelamaan mikir. Coba lagi ya.' });
    }, 120000);
    aiPending.set(id, (result) => { clearTimeout(timer); resolve(result); });
    const send = () => {
      if (dashWin && !dashWin.isDestroyed()) dashWin.webContents.send('ai:request', { id, message: text });
    };
    if (dashWin.webContents.isLoading()) dashWin.webContents.once('did-finish-load', () => setTimeout(send, 1500));
    else send();
  });
});
ipcMain.on('ai:clear', (event) => {
  if (!charWin || event.sender !== charWin.webContents) return;
  if (dashWin && !dashWin.isDestroyed()) dashWin.webContents.send('ai:clear');
});
ipcMain.on('ai:respond', (event, payload) => {
  if (!dashWin || event.sender !== dashWin.webContents) return;
  const done = aiPending.get(payload?.id);
  if (!done) return;
  aiPending.delete(payload.id);
  done(typeof payload.reply === 'string'
    ? { reply: payload.reply, created: Number(payload.created) || 0 }
    : { error: typeof payload.error === 'string' ? payload.error : 'Balasan gagal dimuat.' });
});

// ---------------------------------------------------------------- update aplikasi
// Status update dibagikan ke Pengaturan agar user bisa cek & pasang versi terbaru manual.
let updateState = { status: 'idle', current: app.getVersion(), latest: null, percent: 0, message: '' };
let updateManual = false;
let updateCheckPromise = null;

function setUpdateState(patch) {
  updateState = { ...updateState, ...patch, current: app.getVersion() };
  if (dashWin && !dashWin.isDestroyed()) dashWin.webContents.send('update:state', updateState);
}

function checkForAppUpdate(manual = false) {
  if (!app.isPackaged) {
    setUpdateState({ status: 'dev', message: 'Cek update hanya tersedia di aplikasi hasil install (.exe).' });
    return Promise.resolve(updateState);
  }
  if (updateState.status === 'downloading' || updateState.status === 'downloaded') return Promise.resolve(updateState);
  if (manual) updateManual = true;
  if (updateCheckPromise) return updateCheckPromise;
  setUpdateState({ status: 'checking', message: '' });
  updateCheckPromise = autoUpdater.checkForUpdates()
    .catch((err) => {
      console.error('Cek update gagal:', err);
      setUpdateState({ status: 'error', message: 'Gagal cek update. Periksa koneksi internet lalu coba lagi.' });
    })
    .finally(() => { updateCheckPromise = null; })
    .then(() => updateState);
  return updateCheckPromise;
}

function setupAutoUpdater() {
  if (!app.isPackaged) { updateState = { ...updateState, status: 'dev' }; return; }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => setUpdateState({ status: 'checking', message: '' }));
  autoUpdater.on('update-available', (info) => setUpdateState({ status: 'downloading', latest: info?.version || null, percent: 0, message: '' }));
  autoUpdater.on('update-not-available', (info) => {
    updateManual = false;
    setUpdateState({ status: 'latest', latest: info?.version || app.getVersion(), message: '' });
  });
  autoUpdater.on('download-progress', (p) => setUpdateState({ status: 'downloading', percent: Math.round(p?.percent || 0) }));
  autoUpdater.on('error', (err) => {
    console.error('Auto-update gagal:', err);
    updateManual = false;
    setUpdateState({ status: 'error', message: 'Update gagal. Coba lagi nanti.' });
  });
  autoUpdater.on('update-downloaded', async (info) => {
    setUpdateState({ status: 'downloaded', latest: info?.version || updateState.latest, percent: 100, message: '' });
    // Kalau user cek manual dari Pengaturan, tombol "Pasang sekarang" sudah muncul di sana.
    if (updateManual) return;
    const result = await dialog.showMessageBox({
      type: 'info',
      title: 'Update balBul siap',
      message: `balBul versi ${info.version} sudah siap dipasang.`,
      detail: 'Simpan pekerjaanmu. balBul akan dimulai ulang untuk menyelesaikan update.',
      buttons: ['Update sekarang', 'Nanti saja'],
      defaultId: 0,
      cancelId: 1,
    });
    if (result.response === 0) installAppUpdate();
  });
  setTimeout(() => checkForAppUpdate(false), 15000);
  setInterval(() => checkForAppUpdate(false), 6 * 60 * 60 * 1000);
}

function installAppUpdate() {
  if (updateState.status !== 'downloaded') return false;
  quitting = true;
  setImmediate(() => autoUpdater.quitAndInstall());
  return true;
}

ipcMain.handle('update:get-state', () => ({ ...updateState, current: app.getVersion() }));
ipcMain.handle('update:check', () => checkForAppUpdate(true));
ipcMain.handle('update:install', () => installAppUpdate());

// ---------------------------------------------------------------- start
app.whenReady().then(() => {
  settings = { ...DEFAULT_SETTINGS, ...sanitizeSettings(readJson(settingsPath(), {}, 'pengaturan')) };
  const firstRun = !fs.existsSync(tasksPath());
  const firstInstall = !fs.existsSync(firstLaunchPath()) && firstRun && !fs.existsSync(settingsPath());
  if (!fs.existsSync(firstLaunchPath())) {
    fs.mkdirSync(path.dirname(firstLaunchPath()), { recursive: true });
    fs.writeFileSync(firstLaunchPath(), JSON.stringify({ completed: true }));
  }
  const loaded = readJson(tasksPath(), [], 'tugas');
  tasks = Array.isArray(loaded) ? loaded : [];
  notionSync = new NotionSync({
    userDataDir: app.getPath('userData'),
    safeStorage,
    getTasks: () => tasks,
    applyLocal: applyNotionEdits,
    newId: () => crypto.randomUUID(),
    onStatus: (status) => { if (dashWin && !dashWin.isDestroyed()) dashWin.webContents.send('notion:status', status); },
  });
  notionSync.start();

  createTray();
  createCharacterWindow({ firstRun: firstInstall });
  showDashboard({ silent: true });
  setupAutoUpdater();
  setInterval(tick, 10000);
  setTimeout(tick, 2000);
  if (firstRun) showDashboard();
});

app.on('second-instance', showDashboard);
app.on('before-quit', (event) => {
  quitting = true;
  if (!shareService.active) return;
  event.preventDefault();
  if (shareQuitPending) return;
  shareQuitPending = true;
  shareService.stop('quit', false).finally(() => {
    shareQuitPending = false;
    app.quit();
  });
});
app.on('will-quit', () => shareService.emergencyKill());
app.on('window-all-closed', () => { /* tetap hidup di tray */ });
