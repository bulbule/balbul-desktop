'use strict';
const assert = require('assert');
const { planSync, parseDatabaseId } = require('../src/main/notion-sync');

assert.strictEqual(parseDatabaseId('https://www.notion.so/bulbule/To-do-1a2b3c4d5e6f70818293a4b5c6d7e8f9?v=abc'), '1a2b3c4d-5e6f-7081-8293-a4b5c6d7e8f9');
assert.strictEqual(parseDatabaseId('nope'), null);

const task = (o) => ({ id: 't1', kind: 'task', title: 'Beli kopi', status: 'pending', deadline: null, updated_at: '2026-12-05T10:00:00Z', ...o });
const page = (v, o = {}) => ({ id: 'p1', last_edited_time: '2026-12-05T09:00:00Z', values: { title: 'Beli kopi', done: false, date: null, balbulId: 't1', ...v }, ...o });
const snap = { t1: { pageId: 'p1', values: { title: 'Beli kopi', done: false, date: null } } };
const types = (a) => a.map((x) => x.type);

// tugas baru di balBul -> buat di Notion
assert.deepStrictEqual(types(planSync([task()], [], {})), ['create-page']);
// baris baru di Notion -> buat di balBul
assert.deepStrictEqual(types(planSync([], [page({ balbulId: null })], {})), ['create-local']);
// dicentang di Notion -> ikut selesai di balBul
assert.deepStrictEqual(types(planSync([task()], [page({ done: true })], snap)), ['pull']);
// dicentang di balBul -> ikut di Notion
assert.deepStrictEqual(types(planSync([task({ status: 'done' })], [page()], snap)), ['push']);
// tidak ada perubahan -> diam
assert.deepStrictEqual(types(planSync([task()], [page()], snap)), []);
// dihapus di balBul -> arsipkan di Notion; dihapus di Notion -> hapus di balBul
assert.deepStrictEqual(types(planSync([], [page()], snap)), ['archive-page']);
assert.deepStrictEqual(types(planSync([task()], [], snap)), ['delete-local']);
// dua-duanya berubah: yang terakhir diedit menang
assert.deepStrictEqual(types(planSync([task({ title: 'A' })], [page({ title: 'B' }, { last_edited_time: '2026-12-05T11:00:00Z' })], snap)), ['pull']);
assert.deepStrictEqual(types(planSync([task({ title: 'A', updated_at: '2026-12-05T12:00:00Z' })], [page({ title: 'B' }, { last_edited_time: '2026-12-05T11:00:00Z' })], snap)), ['push']);
console.log('notion-sync ok');
