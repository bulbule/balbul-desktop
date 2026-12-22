'use strict';

const { createServer } = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const { Transform } = require('stream');
const { pipeline } = require('stream/promises');
const QRCode = require('qrcode');

const SHARE_TTL_MS = 10 * 60 * 1000;
const TUNNEL_TIMEOUT_MS = 15 * 1000;
const MAX_BAD_REQUESTS = 30;
const BAD_REQUEST_WINDOW_MS = 60 * 1000;
const MAX_ACTIVE_GRACE_MS = 2 * 60 * 1000;
const INVALID_RESPONSE = Buffer.from('Not found');
const MAX_RECEIVE_BYTES = 500 * 1024 * 1024;
const MAX_RECEIVE_TOTAL_BYTES = 2 * 1024 * 1024 * 1024;
// Tunnel Cloudflare menolak request di atas ~100 MB, jadi HP mengirim file per potongan.
const RECEIVE_CHUNK_BYTES = 16 * 1024 * 1024;
const RECEIVE_IDLE_MS = 90 * 1000;
const RECEIVE_HARD_LIMIT_MS = 60 * 60 * 1000;
const MAX_RECEIVE_FILES = 500;
const MAX_SHARE_FILES = 20;

function safeName(name) {
  return String(name).replace(/[\\/\x00-\x1f\x7f]/g, '_').replace(/^\.+$/, 'file').slice(0, 180) || 'file';
}

function contentType(file) {
  const ext = path.extname(file).toLowerCase();
  return ({
    '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8',
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
    '.webp': 'image/webp', '.zip': 'application/zip', '.doc': 'application/msword',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.xls': 'application/vnd.ms-excel', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.ppt': 'application/vnd.ms-powerpoint', '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.json': 'application/json; charset=utf-8',
  })[ext] || 'application/octet-stream';
}

function parseRange(header, size) {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || (!match[1] && !match[2])) return false;
  let start, end;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return false;
    start = Math.max(0, size - suffix); end = size - 1;
  } else {
    start = Number(match[1]); end = match[2] ? Number(match[2]) : size - 1;
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size) return false;
  return { start, end: Math.min(end, size - 1) };
}

class ShareService {
  constructor({ app, onEvent, log = () => {}, logoPath = '' }) {
    this.app = app;
    this.onEvent = onEvent;
    this.log = log;
    this.logoPath = logoPath;
    this.session = null;
    this.starting = false;
    this.generation = 0;
    this.stopping = Promise.resolve();
  }

  get active() { return !!this.session || this.starting; }

  emit(type, payload = {}) {
    try { this.onEvent(type, payload); } catch (_) { /* closing window */ }
  }

  binaryPath() {
    const arch = process.arch === 'arm64' ? 'arm64' : process.arch === 'x64' ? 'x64' : null;
    if (!arch) throw new Error('unsupported-platform');
    const platform = process.platform === 'win32' ? 'win-x64' : process.platform === 'darwin' ? `mac-${arch}` : null;
    if (!platform) throw new Error('unsupported-platform');
    const filename = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';
    const root = this.app.isPackaged ? process.resourcesPath : path.join(__dirname, '..', '..', 'resources');
    const binary = path.join(root, 'cloudflared', platform, filename);
    if (!fs.existsSync(binary)) throw new Error('binary-missing');
    return binary;
  }

  async validate(filePath) {
    if (typeof filePath !== 'string' || !filePath || filePath.length > 32768) throw new Error('bad-path');
    const stat = await fs.promises.stat(filePath);
    if (stat.isDirectory()) throw new Error('folder');
    if (!stat.isFile()) throw new Error('bad-file');
    if (!stat.size) throw new Error('empty');
    await fs.promises.access(filePath, fs.constants.R_OK);
    const handle = await fs.promises.open(filePath, 'r');
    await handle.close();
    return { path: filePath, name: safeName(path.basename(filePath)), size: stat.size };
  }

  async validateMany(input) {
    const list = (Array.isArray(input) ? input : [input]).filter((item) => typeof item === 'string' && item);
    if (!list.length) throw new Error('bad-path');
    if (list.length > MAX_SHARE_FILES) throw new Error('too-many');
    const unique = [...new Set(list)];
    const files = [];
    for (const item of unique) files.push(await this.validate(item));
    return files;
  }

  async start(filePaths) {
    await this.stop('replaced', false);
    const generation = ++this.generation;
    this.starting = true;
    let files;
    try {
      files = await this.validateMany(filePaths);
      if (generation !== this.generation) return { ok: false, code: 'stopped' };
      const server = createServer();
      const session = {
        mode: 'download', files, file: files[0], server, child: null, logoPath: this.logoPath, token: crypto.randomBytes(16).toString('hex'),
        startedAt: null, expiresAt: null,
        badRequests: [], activeDownloads: 0, expiring: false, stopped: false,
        timer: null, graceTimer: null, sockets: new Set(), stopPromise: null,
      };
      this.session = session;
      server.on('connection', (socket) => {
        session.sockets.add(socket);
        socket.on('close', () => session.sockets.delete(socket));
      });
      server.on('request', (request, response) => this.serve(session, request, response));
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => { server.removeListener('error', reject); resolve(); });
      });
      if (session.stopped || generation !== this.generation) throw new Error('stopped');
      const address = server.address();
      const tunnelUrl = await this.openTunnel(session, address.port);
      if (session.stopped || generation !== this.generation) throw new Error('stopped');
      // QR membuka halaman BalBul Drop (daftar file), bukan langsung mengunduh.
      const url = `${tunnelUrl}/d/${session.token}`;
      const qr = await QRCode.toDataURL(url, { errorCorrectionLevel: 'M', margin: 4, width: 192, color: { dark: '#000000', light: '#ffffff' } });
      if (session.stopped || generation !== this.generation) throw new Error('stopped');
      session.startedAt = Date.now();
      session.expiresAt = session.startedAt + SHARE_TTL_MS;
      session.timer = setTimeout(() => this.expire(session), SHARE_TTL_MS);
      this.starting = false;
      const totalSize = files.reduce((sum, item) => sum + item.size, 0);
      this.emit('share:ready', {
        name: files.length === 1 ? files[0].name : `${files.length} file`,
        size: totalSize, count: files.length,
        files: files.map((item) => ({ name: item.name, size: item.size })),
        qr, url, expiresAt: session.expiresAt,
      });
      return { ok: true };
    } catch (error) {
      if (generation !== this.generation) return { ok: false, code: 'stopped' };
      this.starting = false;
      const code = error.message || 'failed';
      this.log(`Share start failed (${code})${error.diagnostic ? `: ${error.diagnostic}` : ''}`);
      const userMessage = ({ folder: 'Belum bisa kirim folder', empty: 'Ada file yang kosong', 'too-many': `Maksimal ${MAX_SHARE_FILES} file sekali kirim`, locked: 'File-nya lagi dipakai app lain', offline: 'Butuh internet buat bikin link', 'binary-missing': 'Fitur share belum bisa jalan', 'tunnel-timeout': 'Link belum siap. Coba lagi ya.', 'unsupported-platform': 'Fitur share belum tersedia di perangkat ini.' })[code] || 'File-nya lagi dipakai app lain';
      await this.stop('error', false);
      this.emit('share:error', { message: userMessage, code: ['binary-missing', 'unsupported-platform'].includes(code) ? 'unavailable' : 'failed' });
      return { ok: false, code };
    }
  }

  async startReceive() {
    await this.stop('replaced', false);
    const generation = ++this.generation;
    this.starting = true;
    try {
      const directory = path.join(this.app.getPath('downloads'), 'BalBul Drop');
      await fs.promises.mkdir(directory, { recursive: true });
      if (generation !== this.generation) return { ok: false, code: 'stopped' };
      const server = createServer();
      const session = {
        mode: 'receive', directory, server, child: null, logoPath: this.logoPath, token: crypto.randomBytes(16).toString('hex'),
        startedAt: null, expiresAt: null, maxBytes: MAX_RECEIVE_BYTES, maxTotalBytes: MAX_RECEIVE_TOTAL_BYTES,
        badRequests: [], activeDownloads: 0, activeUploads: 0, receivedFiles: 0, totalReceivedBytes: 0, uploading: false,
        expiring: false, stopped: false, timer: null, graceTimer: null, sockets: new Set(), stopPromise: null,
      };
      this.session = session;
      server.on('connection', (socket) => {
        session.sockets.add(socket);
        socket.on('close', () => session.sockets.delete(socket));
      });
      server.on('request', (request, response) => this.serve(session, request, response));
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => { server.removeListener('error', reject); resolve(); });
      });
      if (session.stopped || generation !== this.generation) throw new Error('stopped');
      const tunnelUrl = await this.openTunnel(session, server.address().port);
      if (session.stopped || generation !== this.generation) throw new Error('stopped');
      const url = `${tunnelUrl}/upload/${session.token}`;
      const qr = await QRCode.toDataURL(url, { errorCorrectionLevel: 'M', margin: 4, width: 240, color: { dark: '#000000', light: '#ffffff' } });
      if (session.stopped || generation !== this.generation) throw new Error('stopped');
      session.startedAt = Date.now();
      session.expiresAt = session.startedAt + SHARE_TTL_MS;
      session.timer = setTimeout(() => this.expire(session), SHARE_TTL_MS);
      this.starting = false;
      this.emit('receive:ready', { url, qr, expiresAt: session.expiresAt, maxBytes: MAX_RECEIVE_BYTES, maxTotalBytes: MAX_RECEIVE_TOTAL_BYTES, maxFiles: MAX_RECEIVE_FILES, folderName: 'BalBul Drop' });
      return { ok: true };
    } catch (error) {
      if (generation !== this.generation) return { ok: false, code: 'stopped' };
      this.starting = false;
      const code = error.message || 'failed';
      this.log(`Receive start failed (${code})${error.diagnostic ? `: ${error.diagnostic}` : ''}`);
      const userMessage = ({ offline: 'Butuh internet untuk menerima file', 'binary-missing': 'Fitur share belum bisa jalan', 'tunnel-timeout': 'QR belum siap. Coba lagi ya.', 'unsupported-platform': 'Fitur share belum tersedia di perangkat ini.' })[code] || 'Gagal menyiapkan penerimaan file';
      await this.stop('error', false);
      this.emit('receive:error', { message: userMessage, code });
      return { ok: false, code };
    }
  }

  serve(session, request, response) {
    if (session.mode === 'receive') return this.serveReceive(session, request, response);
    const files = session.files || (session.file ? [session.file] : []);
    const pathMatch = /^\/d\/([a-f0-9]{32})(?:\/(logo|f\/(\d{1,3})))?$/.exec(request.url || '');
    const valid = request.method === 'GET' && pathMatch && pathMatch[1] === session.token && !session.expiring && !session.stopped;
    const index = valid && pathMatch[3] !== undefined ? Number(pathMatch[3]) : -1;
    if (!valid || (pathMatch[3] !== undefined && !files[index])) {
      session.badRequests = session.badRequests.filter((time) => Date.now() - time < BAD_REQUEST_WINDOW_MS);
      session.badRequests.push(Date.now());
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': INVALID_RESPONSE.length, 'Cache-Control': 'no-store' });
      response.end(INVALID_RESPONSE);
      if (session.badRequests.length > MAX_BAD_REQUESTS) {
        this.stop('rate-limit', false).finally(() => this.emit('share:error', { message: 'Link dinonaktifkan untuk keamanan. Coba lagi ya.', code: 'rate-limit' }));
      }
      return;
    }
    if (pathMatch[2] === 'logo') {
      if (!session.logoPath || !fs.existsSync(session.logoPath)) { response.writeHead(404, { 'Cache-Control': 'no-store' }); response.end(); return; }
      response.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      fs.createReadStream(session.logoPath).pipe(response);
      return;
    }
    if (index < 0) {
      const html = downloadPage(session.token, files, session.expiresAt);
      response.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8', 'Content-Length': Buffer.byteLength(html),
        'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      });
      response.end(html);
      return;
    }
    const file = files[index];
    const range = parseRange(request.headers.range, file.size);
    if (range === false) {
      response.writeHead(416, { 'Content-Range': `bytes */${file.size}`, 'Cache-Control': 'no-store' });
      response.end();
      return;
    }
    const start = range ? range.start : 0;
    const end = range ? range.end : file.size - 1;
    const dispositionName = encodeURIComponent(file.name).replace(/['()]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
    const headers = {
      'Content-Type': contentType(file.path),
      'Content-Length': String(end - start + 1),
      'Content-Disposition': `attachment; filename*=UTF-8''${dispositionName}`,
      'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    };
    if (range) { headers['Content-Range'] = `bytes ${start}-${end}/${file.size}`; response.writeHead(206, headers); }
    else response.writeHead(200, headers);
    session.activeDownloads += 1;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      session.activeDownloads = Math.max(0, session.activeDownloads - 1);
      if (session.expiring && session.activeDownloads === 0) this.stop('expired');
    };
    response.once('finish', finish);
    response.once('close', finish);
    const stream = fs.createReadStream(file.path, { start, end });
    stream.once('error', (error) => {
      this.log(`Shared file read failed (${error.code || 'read error'})`);
      if (!response.destroyed) response.destroy();
      finish();
      if (!session.stopped) {
        this.stop('read-error', false).finally(() => this.emit('share:error', { message: 'File-nya lagi dipakai app lain', code: 'failed' }));
      }
    });
    stream.pipe(response);
  }

  serveReceive(session, request, response) {
    const logoRoute = /^\/upload\/([a-f0-9]{32})\/logo$/.exec(request.url || '');
    if (logoRoute && logoRoute[1] === session.token && request.method === 'GET' && !session.expiring && !session.stopped && session.logoPath && fs.existsSync(session.logoPath)) {
      response.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      fs.createReadStream(session.logoPath).pipe(response);
      return;
    }
    const route = /^\/upload\/([a-f0-9]{32})$/.exec(request.url || '');
    if (!route || route[1] !== session.token || session.expiring || session.stopped) { request.resume(); return this.reject(session, response); }
    if (request.method === 'GET') {
      const html = receivePage(session.maxBytes, session.token);
      response.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8', 'Content-Length': Buffer.byteLength(html),
        'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      });
      response.end(html);
      return;
    }
    if (request.method !== 'POST') return this.reject(session, response);
    this.receiveUpload(session, request, response).catch((error) => {
      this.log(`Incoming upload failed (${error.code || error.message || 'unknown'})`);
      if (!response.headersSent) response.writeHead(500, { 'Cache-Control': 'no-store' });
      if (!response.destroyed) response.end('Upload gagal. Coba lagi.');
    });
  }

  reject(session, response) {
    session.badRequests = session.badRequests.filter((time) => Date.now() - time < BAD_REQUEST_WINDOW_MS);
    session.badRequests.push(Date.now());
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': INVALID_RESPONSE.length, 'Cache-Control': 'no-store' });
    response.end(INVALID_RESPONSE);
    if (session.badRequests.length > MAX_BAD_REQUESTS) {
      this.stop('rate-limit', false).finally(() => this.emit('receive:error', { message: 'QR dinonaktifkan untuk keamanan. Buat QR baru ya.', code: 'rate-limit' }));
    }
  }

  // Satu request = satu potongan. Potongan ditulis ke file .part, baru diganti nama setelah lengkap.
  async receiveUpload(session, request, response) {
    const reply = (status, body, extra = {}) => {
      request.resume();
      response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': String(Buffer.byteLength(body)), 'Cache-Control': 'no-store', ...extra });
      response.end(body);
    };
    let name = '';
    try { name = safeName(decodeURIComponent(String(request.headers['x-balbul-filename'] || ''))); } catch (_) { name = ''; }
    const id = String(request.headers['x-balbul-upload-id'] || '');
    const size = Number(request.headers['x-balbul-size']);
    const offset = Number(request.headers['x-balbul-offset']);
    const length = Number(request.headers['content-length']);
    const validNumbers = Number.isSafeInteger(size) && size > 0 && Number.isSafeInteger(offset) && offset >= 0
      && Number.isSafeInteger(length) && length > 0 && length <= RECEIVE_CHUNK_BYTES && offset + length <= size;
    if (request.headers['content-type'] !== 'application/octet-stream' || !request.headers['x-balbul-filename'] || !name || !/^[a-z0-9-]{8,64}$/.test(id) || !validNumbers) return reply(400, 'File tidak valid. Muat ulang halaman lalu coba lagi.');
    // Balasan potongan terakhir bisa hilang di jalan; jangan sampai filenya tersimpan dua kali.
    if (session.lastUploadId === id) return reply(200, 'OK');
    if (session.uploading) return reply(429, 'Satu file sedang diunggah. Coba lagi sebentar.', { 'Retry-After': '2' });
    if (size > session.maxBytes || size + session.totalReceivedBytes > session.maxTotalBytes) return reply(413, 'Batas ukuran file atau sesi tercapai.');
    if (session.receivedFiles >= MAX_RECEIVE_FILES) return reply(429, `Batas ${MAX_RECEIVE_FILES} file per sesi sudah tercapai.`);
    session.uploading = true;
    session.activeUploads += 1;
    let written = 0;
    let partial = session.partial;
    try {
      if (!partial || partial.id !== id) {
        if (offset !== 0) return reply(409, 'Upload terputus. Kirim ulang file ini.');
        await this.discardPartial(session);
        partial = { id, name, size, received: 0, path: path.join(session.directory, `.balbul-${crypto.randomBytes(8).toString('hex')}.part`) };
        await fs.promises.writeFile(partial.path, '', { flag: 'wx', mode: 0o600 });
        session.partial = partial;
      }
      // Potongan yang sudah tersimpan dikirim ulang: beri tahu HP posisi sebenarnya.
      if (offset !== partial.received || size !== partial.size) return reply(409, 'Posisi upload tidak cocok.', { 'X-Balbul-Offset': String(partial.received) });
      const limiter = new Transform({ transform(chunk, _encoding, callback) {
        written += chunk.length;
        session.lastActivity = Date.now();
        if (written > length) callback(Object.assign(new Error('too-large'), { code: 'TOO_LARGE' }));
        else callback(null, chunk);
      } });
      await pipeline(request, limiter, fs.createWriteStream(partial.path, { flags: 'r+', start: offset }));
      if (written !== length) throw new Error('incomplete-chunk');
      partial.received += written;
      if (partial.received < partial.size) return reply(200, 'LANJUT');
      const finalPath = await this.freeName(session.directory, partial.name);
      await fs.promises.rename(partial.path, finalPath);
      session.partial = null;
      session.lastUploadId = id;
      session.receivedFiles += 1;
      session.totalReceivedBytes += partial.size;
      this.emit('receive:file', { name: path.basename(finalPath), size: partial.size, count: session.receivedFiles });
      return reply(200, 'OK');
    } catch (error) {
      // Buang sisa potongan yang gagal supaya bisa diulang dari posisi yang sama.
      if (partial) await fs.promises.truncate(partial.path, partial.received).catch(() => {});
      if (!response.headersSent && !response.destroyed) reply(error.code === 'TOO_LARGE' ? 413 : 500, 'Upload terputus. Coba lagi.');
    } finally {
      session.uploading = false;
      session.activeUploads = Math.max(0, session.activeUploads - 1);
      session.lastActivity = Date.now();
      if (session.stopped) await this.discardPartial(session);
      else if (session.expiring && session.activeUploads === 0 && session.activeDownloads === 0) this.stop('expired');
    }
  }

  async freeName(directory, name) {
    const ext = path.extname(name);
    const stem = path.basename(name, ext);
    for (let suffix = 0; suffix < 1000; suffix += 1) {
      const candidate = path.join(directory, suffix ? `${stem} (${suffix})${ext}` : name);
      try { await fs.promises.access(candidate); }
      catch (_) { return candidate; }
    }
    throw new Error('name-conflict');
  }

  async discardPartial(session) {
    const partial = session.partial;
    session.partial = null;
    if (partial) await fs.promises.unlink(partial.path).catch(() => {});
  }

  openTunnel(session, port) {
    return new Promise((resolve, reject) => {
      let settled = false;
      let output = '';
      let timer;
      const finish = (error, url) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (error) reject(error); else resolve(url);
      };
      let binary;
      try { binary = this.binaryPath(); }
      catch (error) { finish(error); return; }
      const child = spawn(binary, ['tunnel', '--url', `http://127.0.0.1:${port}`, '--no-autoupdate'], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
      session.child = child;
      const inspect = (chunk) => {
        output = (output + chunk.toString('utf8')).slice(-8192);
        const match = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i.exec(output);
        if (match) finish(null, match[0]);
      };
      const diagnostic = () => output
        .replace(/https:\/\/[a-z0-9-]+\.trycloudflare\.com[^\s]*/ig, '[tunnel-url]')
        .replace(/[\r\n\x00-\x1f\x7f]+/g, ' ').slice(-1200);
      child.stdout.on('data', inspect);
      child.stderr.on('data', inspect);
      const reportFailure = (failure) => {
        failure.diagnostic = failure.diagnostic || diagnostic();
        if (!settled) { finish(failure); return; }
        if (session.stopped || session.expiring) return;
        this.log(`cloudflared stopped after link was ready (${failure.message}): ${failure.diagnostic}`);
        this.stop('tunnel-failed', false).finally(() => this.emit('share:error', { message: 'Koneksi link terputus. Coba lagi ya.', code: 'failed' }));
      };
      child.once('error', (error) => {
        const failure = new Error(error.code === 'ENOENT' ? 'binary-missing' : 'failed');
        failure.diagnostic = `${error.code || 'spawn error'} ${diagnostic()}`.trim(); reportFailure(failure);
      });
      child.once('exit', (code) => {
        if (!session.stopped) { const failure = new Error('offline'); failure.diagnostic = `cloudflared exited ${code}; ${diagnostic()}`; reportFailure(failure); }
      });
      timer = setTimeout(() => { const failure = new Error('tunnel-timeout'); failure.diagnostic = diagnostic(); finish(failure); }, TUNNEL_TIMEOUT_MS);
    });
  }

  expire(session) {
    if (session.stopped) return;
    // Selama HP masih mengirim file, QR jangan dimatikan dulu (paling lama 1 jam).
    const now = Date.now();
    if (session.mode === 'receive' && session.lastActivity && now - session.lastActivity < RECEIVE_IDLE_MS && now - session.startedAt < RECEIVE_HARD_LIMIT_MS) {
      session.timer = setTimeout(() => this.expire(session), 30 * 1000);
      return;
    }
    session.expiring = true;
    session.server.close(); // no new requests; active streams can finish
    this.emit(session.mode === 'receive' ? 'receive:expired' : 'share:expired', {});
    if (session.activeDownloads === 0 && session.activeUploads === 0) { this.stop('expired'); return; }
    session.graceTimer = setTimeout(() => this.stop('expired'), MAX_ACTIVE_GRACE_MS);
  }

  stop(reason = 'closed', notify = true) {
    this.generation += 1;
    const session = this.session;
    if (!session) { this.starting = false; return this.stopping; }
    if (session.stopPromise) return session.stopPromise;
    session.stopped = true;
    clearTimeout(session.timer);
    clearTimeout(session.graceTimer);
    session.stopPromise = (async () => {
      try { session.server.close(); } catch (_) { /* not listening */ }
      for (const socket of session.sockets) socket.destroy();
      if (typeof session.server.closeAllConnections === 'function') session.server.closeAllConnections();
      const child = session.child;
      if (child && child.exitCode == null && !child.killed) {
        if (process.platform === 'win32' && child.pid) {
          await new Promise((resolve) => execFile('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true }, () => resolve()));
        } else {
          try { child.kill('SIGTERM'); } catch (_) { /* already gone */ }
          await new Promise((resolve) => {
            const timeout = setTimeout(() => { try { child.kill('SIGKILL'); } catch (_) {} resolve(); }, 1500);
            child.once('exit', () => { clearTimeout(timeout); resolve(); });
          });
        }
      }
      if (!session.uploading) await this.discardPartial(session);
      if (this.session === session) this.session = null;
      this.starting = false;
      if (notify) this.emit(session.mode === 'receive' ? 'receive:closed' : 'share:closed', { reason });
    })();
    return session.stopPromise;
  }

  emergencyKill() {
    const child = this.session?.child;
    if (!child || child.exitCode != null) return;
    try { child.kill(); } catch (_) { /* quit fallback */ }
    if (process.platform === 'win32' && child.pid) {
      try { spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' }); } catch (_) { /* quit fallback */ }
    }
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

function formatBytes(bytes) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toLocaleString('id-ID', { maximumFractionDigits: 1 })} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toLocaleString('id-ID', { maximumFractionDigits: 1 })} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toLocaleString('id-ID', { maximumFractionDigits: 2 })} GB`;
}

// Halaman yang terbuka saat QR dipindai: daftar file, unduh satu per satu.
function downloadPage(token, files, expiresAt) {
  const total = files.reduce((sum, item) => sum + item.size, 0);
  const rows = files.map((item, index) => {
    const ext = (path.extname(item.name).slice(1, 5) || 'file').toUpperCase();
    return `<li class="row"><span class="ext">${escapeHtml(ext)}</span><span class="meta"><strong title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</strong><small>${formatBytes(item.size)}</small></span><a class="dl" href="/d/${token}/f/${index}" download="${escapeHtml(item.name)}">Download</a></li>`;
  }).join('');
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#0b161c"><title>BalBul Drop</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;padding:28px 16px;background:radial-gradient(circle at 50% -10%,#123848 0,#0b161c 55%);color:#e2eef2;font:16px system-ui,-apple-system,Segoe UI,sans-serif}.card{width:min(100%,540px);margin:20px auto;padding:26px 20px 22px;background:rgba(17,30,37,.72);border:1px solid rgba(53,224,255,.38);border-radius:22px;box-shadow:0 0 22px rgba(53,224,255,.16),0 14px 34px rgba(0,0,0,.4)}.brand{display:flex;justify-content:center;align-items:center;gap:10px}.logo{width:42px;height:42px;border-radius:14px;background:#27d4e8;display:grid;place-items:center;overflow:hidden;box-shadow:0 0 12px rgba(53,224,255,.55)}.logo img{width:100%;height:100%;object-fit:contain}.brand-name{font-weight:850;font-size:26px;letter-spacing:-.7px}.subtitle{margin:6px 0 4px;text-align:center;color:#35e0ff;font-size:13px;font-weight:800;letter-spacing:1.2px}.summary{margin:0 0 18px;text-align:center;color:#9fb6bf;font-size:13px}ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px}.row{display:flex;align-items:center;gap:12px;padding:12px;border-radius:14px;background:rgba(255,255,255,.04);border:1px solid rgba(53,224,255,.18)}.ext{flex:none;width:44px;height:44px;border-radius:11px;display:grid;place-items:center;background:rgba(53,224,255,.12);color:#7aeaff;font:800 11px ui-monospace,Consolas,monospace}.meta{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}.meta strong{font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.meta small{color:#9fb6bf;font-size:12px}.dl{flex:none;padding:10px 14px;border-radius:11px;background:#35e0ff;color:#04202c;font-weight:800;font-size:13px;text-decoration:none}.dl:active{transform:scale(.97)}.dl.done{background:rgba(53,224,255,.16);color:#7aeaff}.hint{margin:18px 0 0;text-align:center;color:#7f949c;font-size:11.5px;line-height:1.45}#left{color:#35e0ff;font-weight:700}
</style></head><body><main class="card"><div class="brand"><span class="logo"><img src="/d/${token}/logo" alt=""></span><span class="brand-name">BalBul Drop</span></div><p class="subtitle">FILE UNTUK KAMU</p><p class="summary">${files.length} file · ${formatBytes(total)}</p><ul>${rows}</ul><p class="hint">Tap <b>Download</b> satu per satu. Link aktif <span id="left">10 menit</span> dan komputer pengirim harus tetap menyala.</p></main><script>
const end=${Number(expiresAt) || 0};const left=document.getElementById('left');function tick(){if(!end)return;const s=Math.max(0,Math.ceil((end-Date.now())/1000));left.textContent=s?Math.floor(s/60)+':'+String(s%60).padStart(2,'0'):'sudah habis';}tick();setInterval(tick,1000);document.querySelectorAll('.dl').forEach(a=>a.addEventListener('click',()=>{setTimeout(()=>{a.classList.add('done');a.textContent='✓ Diunduh';},300);}));
</script></body></html>`;
}

function receivePage(maxBytes, token) {
  const maxMb = Math.floor(maxBytes / (1024 * 1024));
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#f4f8ff"><title>BalBul Drop</title><style>
*{box-sizing:border-box}body{margin:0;padding:28px 16px;background:#f4f7fc;color:#18243a;font:16px system-ui,-apple-system,Segoe UI,sans-serif}.card{width:min(100%,540px);margin:24px auto;padding:30px 24px 26px;background:#fff;border:1px solid #e4e9f1;border-radius:24px;box-shadow:0 12px 34px #132c5010;text-align:center}.brand{display:flex;justify-content:center;align-items:center;gap:10px;margin:0 0 8px}.logo{width:42px;height:42px;border-radius:14px;background:#27d4e8;display:grid;place-items:center;overflow:hidden}.logo img{width:100%;height:100%;object-fit:contain}.brand-name{font-weight:850;font-size:26px;letter-spacing:-.7px}.subtitle{margin:0 0 24px;color:#3063cb;font-size:14px;font-weight:800;letter-spacing:1.2px}.drop{display:block;padding:28px 16px;border:2px dashed #cbd5e1;border-radius:18px;background:#f8fafc;cursor:pointer}.drop svg{width:48px;height:48px;fill:#70819a}.drop strong{display:block;margin:12px 0 4px;font-size:18px}.drop span{display:block;color:#64748b}.chosen{margin:14px 0 0;color:#334155;font-size:13px;overflow-wrap:anywhere}button{width:100%;margin-top:18px;padding:15px;border:0;border-radius:13px;background:#2863e8;color:#fff;font:700 17px system-ui;cursor:pointer}button:disabled{opacity:.6;cursor:wait}.hint{margin:14px 0 0;color:#718096;font-size:12px}.status{min-height:24px;margin-top:18px;color:#334155;font-weight:650}.progress{width:100%;height:8px;margin-top:9px;accent-color:#2863e8}.brandline{margin-top:22px;color:#718096;font-size:11px}@media(max-width:430px){body{padding:12px}.card{margin:20px auto;padding:24px 17px;border-radius:20px}.subtitle{font-size:13px}}
</style></head><body><main class="card"><div class="brand"><span class="logo"><img src="/upload/${token}/logo" alt=""></span><span class="brand-name">BalBul Drop</span></div><p class="subtitle">KIRIM FILE KE KOMPUTER</p><label class="drop" for="files"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.35 10.04A7.49 7.49 0 0 0 5 8a6 6 0 0 0 .5 12H19a5 5 0 0 0 .35-9.96ZM13 16v3h-2v-3H8l4-4 4 4Z"/></svg><strong>Tap di sini untuk memilih file</strong><span>Dokumen, foto, dan format file lain</span><div id="chosen" class="chosen">Maksimal ${maxMb} MB per file · total 2 GB / maksimal ${MAX_RECEIVE_FILES} file per sesi</div></label><input id="files" type="file" multiple hidden><button id="send" type="button" disabled>Kirim ke Komputer</button><div id="status" class="status" role="status" aria-live="polite"></div><progress id="progress" class="progress" max="100" value="0" hidden></progress><p class="hint">Pastikan BalBul tetap terbuka sampai file selesai dikirim. Siapa pun yang memindai QR ini bisa mengirim file selama sesi aktif.</p><div class="brandline">Terhubung langsung ke BalBul Drop · Link berlaku 10 menit, diperpanjang selama file masih dikirim</div></main><script>
const max=${maxBytes},step=${RECEIVE_CHUNK_BYTES},input=document.getElementById('files'),chosen=document.getElementById('chosen'),button=document.getElementById('send'),status=document.getElementById('status'),progress=document.getElementById('progress');
let selected=[];
const size=n=>n<1048576?(n/1024).toLocaleString('id-ID',{maximumFractionDigits:1})+' KB':(n/1048576).toLocaleString('id-ID',{maximumFractionDigits:1})+' MB';
const list=()=>selected.length>5?selected.length+' file · '+size(selected.reduce((a,f)=>a+f.size,0)):selected.map(f=>f.name+' · '+size(f.size)).join(' • ');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
input.addEventListener('change',()=>{selected=[...input.files];chosen.textContent=selected.length?list():'Maksimal ${maxMb} MB per file';button.disabled=!selected.length;progress.value=0;status.textContent='';});
function post(file,id,offset,onProgress){return new Promise(resolve=>{const xhr=new XMLHttpRequest();xhr.open('POST',location.pathname);xhr.setRequestHeader('Content-Type','application/octet-stream');xhr.setRequestHeader('X-Balbul-Filename',encodeURIComponent(file.name));xhr.setRequestHeader('X-Balbul-Upload-Id',id);xhr.setRequestHeader('X-Balbul-Size',file.size);xhr.setRequestHeader('X-Balbul-Offset',offset);xhr.upload.onprogress=e=>onProgress(e.loaded);xhr.onload=()=>resolve({status:xhr.status,text:xhr.responseText,offset:xhr.getResponseHeader('X-Balbul-Offset')});xhr.onerror=()=>resolve({status:0,text:'Koneksi terputus'});xhr.send(file.slice(offset,offset+step));});}
async function send(file,onProgress){const id=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);let offset=0,fails=0;while(offset<file.size){const res=await post(file,id,offset,n=>onProgress(offset+n));if(res.status===200){offset=Math.min(offset+step,file.size);fails=0;continue}if(res.status===409&&res.offset!==null&&Number(res.offset)!==offset){offset=Number(res.offset);continue}const retry=res.status===0||res.status>=500||(res.status===429&&res.text.startsWith('Satu file'));if(!retry||++fails>5)throw new Error(res.text||'Upload gagal');await wait(2000*fails);}}
button.addEventListener('click',async()=>{if(!selected.length)return;button.disabled=true;input.disabled=true;progress.hidden=false;let sent=0;const skipped=[],files=[...selected],total=files.reduce((a,f)=>a+f.size,0);for(const file of files){if(file.size>max){skipped.push(file.name);continue}status.textContent='Mengirim '+(files.indexOf(file)+1)+'/'+files.length+': '+file.name+'…';try{await send(file,n=>{progress.value=Math.round((sent+n)/(total||1)*100)});sent+=file.size;selected=selected.filter(item=>item!==file);chosen.textContent=selected.length?list():'File terkirim. Pilih file lagi untuk mengirim berikutnya.';status.textContent='Terkirim: '+file.name;progress.value=Math.round(sent/(total||1)*100);}catch(error){status.textContent=error.message;break}}if(skipped.length)status.textContent='Melebihi batas ${maxMb} MB: '+skipped.join(', ');if(!selected.length)input.value='';input.disabled=false;button.disabled=!selected.length;});
</script></body></html>`;
}

module.exports = { ShareService, SHARE_TTL_MS, RECEIVE_CHUNK_BYTES, MAX_SHARE_FILES, downloadPage, MAX_RECEIVE_BYTES, MAX_RECEIVE_TOTAL_BYTES, MAX_RECEIVE_FILES, parseRange, safeName };
