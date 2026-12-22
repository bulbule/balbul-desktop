'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const { createServer } = require('node:http');
const { ShareService, MAX_RECEIVE_BYTES, MAX_RECEIVE_TOTAL_BYTES, parseRange, safeName } = require('../src/main/share-service');
const ShareCard = require('../web/share-card');

test('share message cards round-trip safely within the chat message limit', async () => {
  const url = `https://${'optional-occasionally-filling'}.trycloudflare.com/d/${'a'.repeat(32)}`;
  const qr = await require('qrcode').toDataURL(url, { errorCorrectionLevel: 'M', margin: 4, width: 192 });
  const payload = { sender: 'A'.repeat(60), name: `${'Laporan-'.repeat(14)}-final.pdf`.slice(0, 120), size: 32800000, url, qr, expiresAt: Date.now() + 600000 };
  const body = ShareCard.encode(payload);
  assert.ok(body.length <= 3900);
  assert.deepEqual(ShareCard.parse(body), { version: 1, ...payload });
  assert.equal(ShareCard.parse(`${ShareCard.PREFIX}{"version":1,"url":"https://evil.example"}`), null);
  assert.deepEqual(ShareCard.links('lihat https://example.com/path?q=1. dan javascript:alert(1)').map((item) => item.host), ['example.com']);
});

test('phone receive route serves BalBul Drop page and streams files into the receive folder', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'balbul-receive-'));
  const logo = path.join(directory, 'logo.png');fs.writeFileSync(logo, Buffer.from('png'));
  const token = 'c'.repeat(32), received = [];
  const service = new ShareService({ app: {}, onEvent: (channel, payload) => { if (channel === 'receive:file') received.push(payload); } });
  const session = { mode:'receive', directory, logoPath:logo, token, stopped:false, expiring:false, maxBytes:MAX_RECEIVE_BYTES, maxTotalBytes:MAX_RECEIVE_TOTAL_BYTES, badRequests:[], activeUploads:0, activeDownloads:0, receivedFiles:0, totalReceivedBytes:0, uploading:false, sockets:new Set() };
  const server = createServer((request, response) => service.serve(session, request, response));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise((resolve) => server.close(resolve));fs.rmSync(directory,{recursive:true,force:true}); });
  const base=`http://127.0.0.1:${server.address().port}/upload/${token}`;
  const page=await request(`${base}`);
  assert.equal(page.status,200);assert.match(page.body,/BalBul Drop/);assert.match(page.body,/KIRIM FILE KE KOMPUTER/);
  const script=page.body.match(/<script>([\s\S]*?)<\/script>/)?.[1];assert.ok(script);assert.doesNotThrow(()=>new vm.Script(script));
  const icon=await request(`${base}/logo`);assert.equal(icon.status,200);assert.equal(icon.body,'png');
  const data=Buffer.from('foto dari hp');
  const upload=await request(`${base}`,{method:'POST',headers:{'Content-Type':'application/octet-stream','Content-Length':String(data.length),'X-Balbul-Filename':encodeURIComponent('Foto HP.txt'),'X-Balbul-Upload-Id':'uji-foto-1','X-Balbul-Size':String(data.length),'X-Balbul-Offset':'0'},body:data});
  assert.equal(upload.status,200);assert.equal(fs.readFileSync(path.join(directory,'Foto HP.txt'),'utf8'),'foto dari hp');
  assert.equal(received[0].name,'Foto HP.txt');assert.equal(received[0].size,data.length);
  const invalid=await request(`http://127.0.0.1:${server.address().port}/upload/${'d'.repeat(32)}`);
  assert.equal(invalid.status,404);
});

test('large files arrive in chunks, resume after a mismatch, and are never saved twice', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'balbul-chunk-'));
  const token = 'e'.repeat(32), received = [];
  const service = new ShareService({ app: {}, onEvent: (channel, payload) => { if (channel === 'receive:file') received.push(payload); } });
  const session = { mode:'receive', directory, token, stopped:false, expiring:false, maxBytes:MAX_RECEIVE_BYTES, maxTotalBytes:MAX_RECEIVE_TOTAL_BYTES, badRequests:[], activeUploads:0, activeDownloads:0, receivedFiles:0, totalReceivedBytes:0, uploading:false, sockets:new Set() };
  const server = createServer((req, res) => service.serve(session, req, res));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise((resolve) => server.close(resolve)); fs.rmSync(directory, { recursive: true, force: true }); });
  const send = (body, offset, size = 11, id = 'uji-potong-1') => request(`http://127.0.0.1:${server.address().port}/upload/${token}`, { method: 'POST', body, headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(body.length), 'X-Balbul-Filename': 'a.txt', 'X-Balbul-Upload-Id': id, 'X-Balbul-Size': String(size), 'X-Balbul-Offset': String(offset) } });
  assert.equal((await send('hello ', 0)).body, 'LANJUT');
  assert.equal(fs.existsSync(path.join(directory, 'a.txt')), false);
  const again = await send('hello ', 0);
  assert.equal(again.status, 409);
  assert.equal(again.headers['x-balbul-offset'], '6');
  assert.equal((await send('world', 6)).body, 'OK');
  assert.equal((await send('world', 6)).body, 'OK');
  assert.equal(fs.readFileSync(path.join(directory, 'a.txt'), 'utf8'), 'hello world');
  assert.deepEqual(fs.readdirSync(directory), ['a.txt']);
  assert.equal(received.length, 1);
  assert.equal((await send('x', 0, MAX_RECEIVE_BYTES + 1, 'uji-besar-1')).status, 413);
});

test('range parsing and filename sanitizing reject unsafe input', () => {
  assert.deepEqual(parseRange('bytes=2-5', 10), { start: 2, end: 5 });
  assert.deepEqual(parseRange('bytes=-3', 10), { start: 7, end: 9 });
  assert.equal(parseRange('bytes=12-13', 10), false);
  assert.equal(safeName('../x' + String.fromCharCode(0) + '.pdf'), '.._x_.pdf');
});

test('file validation rejects folders and zero-byte files', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'balbul-validate-'));
  const emptyFile = path.join(directory, 'kosong.txt');
  fs.writeFileSync(emptyFile, '');
  const service = new ShareService({ app: {}, onEvent: () => {} });
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  await assert.rejects(service.validate(directory), (error) => error.message === 'folder');
  await assert.rejects(service.validate(emptyFile), (error) => error.message === 'empty');
});

test('only the random-token GET route streams the file and range requests resume', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'balbul-share-'));
  const filename = 'Laporan (uji) é.txt';
  const file = path.join(directory, filename);
  fs.writeFileSync(file, 'hello world');
  const service = new ShareService({ app: {}, onEvent: () => {} });
  const session = {
    file: { path: file, name: filename, size: 11 }, token: 'a'.repeat(32), expiring: false,
    stopped: false, badRequests: [], activeDownloads: 0, sockets: new Set(),
  };
  const server = createServer((request, response) => service.serve(session, request, response));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const address = server.address();
  assert.equal(address.address, '127.0.0.1');
  const base = `http://127.0.0.1:${address.port}`;
  const page = await request(`${base}/d/${session.token}`);
  assert.equal(page.status, 200);
  assert.match(page.headers['content-type'], /text\/html/);
  assert.match(page.body, /BalBul Drop/);
  assert.match(page.body, new RegExp(`/d/${session.token}/f/0`));
  const full = await request(`${base}/d/${session.token}/f/0`);
  assert.equal(full.status, 200);
  assert.equal(full.body, 'hello world');
  assert.match(full.headers['content-disposition'], /filename\*=UTF-8''Laporan%20%28uji%29%20%C3%A9.txt/);
  assert.equal(full.headers['content-length'], '11');
  const missing = await request(`${base}/d/${session.token}/f/7`);
  assert.equal(missing.status, 404);
  const partial = await request(`${base}/d/${session.token}/f/0`, { headers: { Range: 'bytes=2-5' } });
  assert.equal(partial.status, 206);
  assert.equal(partial.body, 'llo ');
  assert.equal(partial.headers['content-range'], 'bytes 2-5/11');
  const unknown = await request(`${base}/wrong/path`);
  const wrongToken = await request(`${base}/d/${'b'.repeat(32)}`);
  assert.equal(unknown.status, 404);
  assert.equal(wrongToken.status, unknown.status);
  assert.equal(wrongToken.body, unknown.body);
  assert.equal(unknown.body.includes(file), false);
});

test('a multi-file share lists every file and serves each one by index', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'balbul-multi-'));
  const names = ['satu.txt', 'dua <b>.pdf', 'tiga.png'];
  names.forEach((name, i) => fs.writeFileSync(path.join(directory, name), 'isi-' + i));
  const service = new ShareService({ app: {}, onEvent: () => {} });
  const files = await service.validateMany(names.map((name) => path.join(directory, name)));
  const session = { files, token: 'c'.repeat(32), expiring: false, stopped: false, badRequests: [], activeDownloads: 0, sockets: new Set(), expiresAt: Date.now() + 60000 };
  const server = createServer((request, response) => service.serve(session, request, response));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise((resolve) => server.close(resolve)); fs.rmSync(directory, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const page = await request(`${base}/d/${session.token}`);
  assert.equal(page.status, 200);
  assert.match(page.body, /3 file/);
  assert.match(page.body, /dua &lt;b&gt;\.pdf/);
  assert.equal(page.body.includes('<b>.pdf'), false);
  for (let i = 0; i < names.length; i += 1) {
    const res = await request(`${base}/d/${session.token}/f/${i}`);
    assert.equal(res.status, 200);
    assert.equal(res.body, 'isi-' + i);
  }
  await assert.rejects(service.validateMany(Array.from({ length: 21 }, () => path.join(directory, 'satu.txt'))), (error) => error.message === 'too-many');
});

function request(url, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { ...options, method: options.method || 'GET' }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}
