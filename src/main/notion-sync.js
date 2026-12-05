'use strict';
// Sinkron 2 arah balBul <-> satu database Notion.
// - Token integrasi Notion disimpan terenkripsi (safeStorage), bukan di settings.json.
// - Kolom yang dipakai di database: judul (Name/Nama), "Selesai" (checkbox),
//   "Deadline" (tanggal), dan "balBul ID" (teks, penanda baris). Kolom yang belum ada dibuat otomatis.
// - Perubahan dideteksi dengan "snapshot" terakhir yang sama di kedua sisi (3-arah):
//   yang berubah sejak snapshot dianggap paling baru; kalau dua-duanya berubah, yang
//   terakhir diedit menang.

const fs = require('fs');
const path = require('path');

const API = 'https://api.notion.com/v1';
const NOTION_VERSION = '2022-06-28';
const SYNC_EVERY_MS = 2 * 60 * 1000;
const LOCAL_DEBOUNCE_MS = 4000;
const REQUEST_GAP_MS = 350; // batas Notion ±3 permintaan/detik
const PROP_DONE = 'Selesai';
const PROP_DATE = 'Deadline';
const PROP_ID = 'balBul ID';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Ambil ID database dari link Notion atau ID mentah (32 karakter hex, boleh pakai tanda -).
function parseDatabaseId(input) {
  const text = String(input || '').trim();
  const clean = text.split('?')[0].replace(/-/g, '');
  const matches = clean.match(/[0-9a-f]{32}/gi);
  if (!matches) return null;
  const id = matches[matches.length - 1].toLowerCase();
  return `${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`;
}

const dayOrIso = (v) => (v ? String(v) : null);
const sameDate = (a, b) => {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return Date.parse(a) === Date.parse(b);
};

// Nilai yang disinkronkan, dari sisi balBul
function localValues(t) {
  return {
    title: String(t.title || ''),
    done: t.status === 'done',
    date: dayOrIso(t.kind === 'reminder' ? t.reminder_at : t.deadline),
  };
}

// Nilai yang disinkronkan, dari sisi Notion
function remoteValues(page, schema) {
  const props = page.properties || {};
  const titleProp = props[schema.title];
  const title = (titleProp?.title || []).map((x) => x.plain_text || '').join('').trim();
  const done = !!props[PROP_DONE]?.checkbox;
  const date = dayOrIso(props[PROP_DATE]?.date?.start);
  const balbulId = (props[PROP_ID]?.rich_text || []).map((x) => x.plain_text || '').join('').trim() || null;
  return { title, done, date, balbulId };
}

const sameValues = (a, b) => !!a && !!b && a.title === b.title && a.done === b.done && sameDate(a.date, b.date);

// Rencana sinkron (fungsi murni, mudah dites).
// tasks: tugas lokal; pages: [{ id, last_edited_time, values }]; state: { snapshots: { taskId: {pageId, values} } }
function planSync(tasks, pages, snapshots) {
  const actions = [];
  const byTask = new Map(tasks.map((t) => [t.id, t]));
  const pageByTask = new Map();
  for (const p of pages) if (p.values.balbulId) pageByTask.set(p.values.balbulId, p);
  const seenPages = new Set();

  for (const [taskId, snap] of Object.entries(snapshots)) {
    const task = byTask.get(taskId);
    const page = pageByTask.get(taskId) || pages.find((p) => p.id === snap.pageId);
    if (page) seenPages.add(page.id);
    if (!task && !page) { actions.push({ type: 'forget', taskId }); continue; }
    if (!task && page) { actions.push({ type: 'archive-page', taskId, pageId: page.id }); continue; }
    if (task && !page) { actions.push({ type: 'delete-local', taskId }); continue; }
    const local = localValues(task);
    const remote = page.values;
    const localChanged = !sameValues(local, snap.values);
    const remoteChanged = !sameValues(remote, snap.values);
    if (localChanged && remoteChanged) {
      if (sameValues(local, remote)) actions.push({ type: 'snapshot', taskId, pageId: page.id, values: local });
      else if ((Date.parse(task.updated_at || '') || 0) >= (Date.parse(page.last_edited_time || '') || 0)) {
        actions.push({ type: 'push', taskId, pageId: page.id, values: local });
      } else actions.push({ type: 'pull', taskId, pageId: page.id, values: remote });
    } else if (localChanged) actions.push({ type: 'push', taskId, pageId: page.id, values: local });
    else if (remoteChanged) actions.push({ type: 'pull', taskId, pageId: page.id, values: remote });
    else if (!remote.balbulId) actions.push({ type: 'push', taskId, pageId: page.id, values: local });
  }

  // tugas balBul yang belum pernah masuk Notion
  for (const t of tasks) {
    if (snapshots[t.id]) continue;
    const page = pageByTask.get(t.id);
    if (page) { seenPages.add(page.id); actions.push({ type: 'pull', taskId: t.id, pageId: page.id, values: page.values }); continue; }
    actions.push({ type: 'create-page', taskId: t.id, values: localValues(t) });
  }

  // baris Notion yang belum ada di balBul
  for (const p of pages) {
    if (seenPages.has(p.id)) continue;
    if (p.values.balbulId && byTask.has(p.values.balbulId)) continue;
    if (!p.values.title) continue;
    actions.push({ type: 'create-local', pageId: p.id, taskId: p.values.balbulId || null, values: p.values });
  }
  return actions;
}

class NotionSync {
  // deps: { userDataDir, safeStorage, getTasks, applyLocal(fn), newId(), onStatus(status) }
  constructor(deps) {
    this.deps = deps;
    this.statePath = path.join(deps.userDataDir, 'notion.json');
    this.tokenPath = path.join(deps.userDataDir, 'notion-token.enc');
    this.state = this.readState();
    this.timer = null;
    this.debounce = null;
    this.running = false;
    this.again = false;
    this.status = { connected: !!this.state.databaseId, databaseTitle: this.state.databaseTitle || '', lastSync: this.state.lastSync || null, error: null, busy: false };
  }

  readState() {
    try { return { snapshots: {}, ...JSON.parse(fs.readFileSync(this.statePath, 'utf8')) }; }
    catch (_) { return { snapshots: {} }; }
  }

  writeState() {
    try {
      fs.mkdirSync(path.dirname(this.statePath), { recursive: true });
      fs.writeFileSync(`${this.statePath}.tmp`, JSON.stringify(this.state, null, 2));
      fs.renameSync(`${this.statePath}.tmp`, this.statePath);
    } catch (err) { console.error('Gagal simpan notion.json:', err); }
  }

  readToken() {
    try {
      if (!fs.existsSync(this.tokenPath)) return null;
      const raw = fs.readFileSync(this.tokenPath);
      return this.deps.safeStorage.isEncryptionAvailable() ? this.deps.safeStorage.decryptString(raw) : raw.toString('utf8');
    } catch (_) { return null; }
  }

  writeToken(token) {
    const data = this.deps.safeStorage.isEncryptionAvailable() ? this.deps.safeStorage.encryptString(token) : Buffer.from(token, 'utf8');
    fs.mkdirSync(path.dirname(this.tokenPath), { recursive: true });
    fs.writeFileSync(this.tokenPath, data);
  }

  setStatus(patch) {
    this.status = { ...this.status, ...patch };
    try { this.deps.onStatus(this.getStatus()); } catch (_) { /* abaikan */ }
  }

  getStatus() { return { ...this.status }; }

  async request(method, url, body, token = this.readToken()) {
    if (!token) throw new Error('Token Notion belum diisi.');
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const res = await fetch(`${API}${url}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Notion-Version': NOTION_VERSION, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (res.status === 429) { await sleep((Number(res.headers.get('retry-after')) || 1) * 1000); continue; }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(friendlyError(res.status, data));
        err.status = res.status;
        throw err;
      }
      await sleep(REQUEST_GAP_MS);
      return data;
    }
    throw new Error('Notion sedang sibuk, coba lagi sebentar.');
  }

  // Pastikan kolom Selesai / Deadline / balBul ID ada, lalu catat nama kolom judul.
  async ensureSchema(databaseId, token) {
    const db = await this.request('GET', `/databases/${databaseId}`, null, token);
    const props = db.properties || {};
    const titleName = Object.keys(props).find((k) => props[k].type === 'title');
    const add = {};
    if (!props[PROP_DONE]) add[PROP_DONE] = { checkbox: {} };
    else if (props[PROP_DONE].type !== 'checkbox') throw new Error(`Kolom "${PROP_DONE}" di Notion harus bertipe Checkbox.`);
    if (!props[PROP_DATE]) add[PROP_DATE] = { date: {} };
    else if (props[PROP_DATE].type !== 'date') throw new Error(`Kolom "${PROP_DATE}" di Notion harus bertipe Date.`);
    if (!props[PROP_ID]) add[PROP_ID] = { rich_text: {} };
    else if (props[PROP_ID].type !== 'rich_text') throw new Error(`Kolom "${PROP_ID}" di Notion harus bertipe Text.`);
    if (Object.keys(add).length) await this.request('PATCH', `/databases/${databaseId}`, { properties: add }, token);
    const title = (db.title || []).map((x) => x.plain_text || '').join('') || 'Database Notion';
    return { title: titleName, databaseTitle: title };
  }

  async connect(token, databaseInput) {
    const cleanToken = String(token || '').trim();
    const databaseId = parseDatabaseId(databaseInput);
    if (!cleanToken) throw new Error('Isi dulu token integrasi Notion.');
    if (!databaseId) throw new Error('Link database Notion tidak dikenali. Salin link dari tombol Share → Copy link.');
    this.setStatus({ busy: true, error: null });
    try {
      const schema = await this.ensureSchema(databaseId, cleanToken);
      this.writeToken(cleanToken);
      const sameDb = this.state.databaseId === databaseId;
      this.state = { databaseId, databaseTitle: schema.databaseTitle, titleProp: schema.title, snapshots: sameDb ? this.state.snapshots : {}, lastSync: null };
      this.writeState();
      this.setStatus({ connected: true, databaseTitle: schema.databaseTitle, busy: false });
      this.start();
      await this.syncNow();
      return this.getStatus();
    } catch (err) {
      this.setStatus({ busy: false, error: err.message });
      throw err;
    }
  }

  disconnect() {
    this.stop();
    try { fs.rmSync(this.tokenPath, { force: true }); } catch (_) { /* abaikan */ }
    this.state = { snapshots: {} };
    this.writeState();
    this.setStatus({ connected: false, databaseTitle: '', lastSync: null, error: null, busy: false });
    return this.getStatus();
  }

  start() {
    if (!this.state.databaseId || this.timer) return;
    this.timer = setInterval(() => this.syncNow().catch(() => {}), SYNC_EVERY_MS);
    setTimeout(() => this.syncNow().catch(() => {}), 5000);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    if (this.debounce) clearTimeout(this.debounce);
    this.timer = null; this.debounce = null;
  }

  // dipanggil setiap tugas lokal berubah
  localChanged() {
    if (!this.state.databaseId) return;
    if (this.debounce) clearTimeout(this.debounce);
    this.debounce = setTimeout(() => { this.debounce = null; this.syncNow().catch(() => {}); }, LOCAL_DEBOUNCE_MS);
  }

  async fetchPages() {
    const pages = [];
    let cursor;
    do {
      const data = await this.request('POST', `/databases/${this.state.databaseId}/query`, { page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) });
      for (const p of data.results || []) {
        if (p.archived || p.in_trash) continue;
        pages.push({ id: p.id, last_edited_time: p.last_edited_time, values: remoteValues(p, { title: this.state.titleProp }) });
      }
      cursor = data.has_more ? data.next_cursor : null;
    } while (cursor);
    return pages;
  }

  pageProps(taskId, values) {
    return {
      [this.state.titleProp]: { title: [{ text: { content: values.title.slice(0, 2000) } }] },
      [PROP_DONE]: { checkbox: !!values.done },
      [PROP_DATE]: { date: values.date ? { start: values.date } : null },
      [PROP_ID]: { rich_text: [{ text: { content: taskId } }] },
    };
  }

  async syncNow() {
    if (!this.state.databaseId) return this.getStatus();
    if (this.running) { this.again = true; return this.getStatus(); }
    this.running = true;
    this.setStatus({ busy: true });
    try {
      if (!this.state.titleProp) {
        const schema = await this.ensureSchema(this.state.databaseId);
        this.state.titleProp = schema.title;
      }
      const pages = await this.fetchPages();
      // tugas teman (shared) tidak ikut ke Notion pribadi
      const tasks = this.deps.getTasks().filter((t) => t.visibility !== 'shared');
      const actions = planSync(tasks, pages, this.state.snapshots);
      const localEdits = [];
      for (const a of actions) {
        if (a.type === 'forget') delete this.state.snapshots[a.taskId];
        else if (a.type === 'snapshot') this.state.snapshots[a.taskId] = { pageId: a.pageId, values: a.values };
        else if (a.type === 'push') {
          await this.request('PATCH', `/pages/${a.pageId}`, { properties: this.pageProps(a.taskId, a.values) });
          this.state.snapshots[a.taskId] = { pageId: a.pageId, values: a.values };
        } else if (a.type === 'create-page') {
          const page = await this.request('POST', '/pages', { parent: { database_id: this.state.databaseId }, properties: this.pageProps(a.taskId, a.values) });
          this.state.snapshots[a.taskId] = { pageId: page.id, values: a.values };
        } else if (a.type === 'archive-page') {
          await this.request('PATCH', `/pages/${a.pageId}`, { archived: true });
          delete this.state.snapshots[a.taskId];
        } else if (a.type === 'pull') {
          localEdits.push(a);
          this.state.snapshots[a.taskId] = { pageId: a.pageId, values: { title: a.values.title, done: a.values.done, date: a.values.date } };
        } else if (a.type === 'delete-local') {
          localEdits.push(a);
          delete this.state.snapshots[a.taskId];
        } else if (a.type === 'create-local') {
          const taskId = a.taskId || this.deps.newId();
          const values = { title: a.values.title, done: a.values.done, date: a.values.date };
          localEdits.push({ ...a, taskId });
          if (!a.taskId) await this.request('PATCH', `/pages/${a.pageId}`, { properties: { [PROP_ID]: { rich_text: [{ text: { content: taskId } }] } } });
          this.state.snapshots[taskId] = { pageId: a.pageId, values };
        }
        this.writeState();
      }
      if (localEdits.length) this.deps.applyLocal(localEdits);
      this.state.lastSync = new Date().toISOString();
      this.writeState();
      this.setStatus({ busy: false, error: null, lastSync: this.state.lastSync });
    } catch (err) {
      console.error('Sinkron Notion gagal:', err);
      this.setStatus({ busy: false, error: err.message });
    } finally {
      this.running = false;
      if (this.again) { this.again = false; setTimeout(() => this.syncNow().catch(() => {}), 1000); }
    }
    return this.getStatus();
  }
}

function friendlyError(status, data) {
  if (status === 401) return 'Token Notion salah atau sudah dicabut.';
  if (status === 404) return 'Database tidak ditemukan. Di Notion, buka database → ••• → Connections → tambahkan integrasi balBul.';
  if (status === 403) return 'Integrasi balBul belum diberi izin edit di database ini.';
  return data?.message || `Notion menolak permintaan (kode ${status}).`;
}

module.exports = { NotionSync, planSync, parseDatabaseId, localValues };
