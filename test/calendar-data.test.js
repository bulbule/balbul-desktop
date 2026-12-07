const test = require('node:test');
const assert = require('node:assert/strict');
const cal = require('../src/calendar-data.js');
const d = (s) => { const [y, m, dd] = s.split('-').map(Number); return new Date(y, m - 1, dd, 12); };

test('tanggal Hijriah cocok dengan penetapan SKB (Indonesia)', () => {
  const cases = [['2027-03-10', 10, 1], ['2027-05-17', 12, 10], ['2027-01-05', 7, 27], ['2027-06-06', 1, 1], ['2027-08-15', 3, 12], ['2026-03-21', 10, 1], ['2026-06-16', 1, 1]];
  for (const [date, month, day] of cases) {
    const h = cal.hijriFor(d(date));
    assert.equal(h.month, month, date);
    assert.equal(h.day, day, date);
  }
});

test('libur nasional, cuti bersama, dan hari besar Islam', () => {
  const lebaran = cal.eventsFor(d('2027-03-10'));
  assert.ok(lebaran.some((e) => e.type === 'national' && e.islam && /Idul Fitri 1448/.test(e.name)));
  assert.ok(cal.eventsFor(d('2027-03-09')).some((e) => e.type === 'leave'));
  assert.ok(cal.eventsFor(d('2027-08-17')).some((e) => /Kemerdekaan/.test(e.name)));
  assert.equal(cal.eventsFor(d('2027-03-03')).filter((e) => e.type !== 'islamic').length, 0);
  // Arafah = sehari sebelum Idul Adha
  assert.ok(cal.eventsFor(d('2027-05-16')).some((e) => e.name === 'Hari Arafah' && e.approx));
  assert.equal(cal.HOLIDAYS[2027].filter((x) => x[1] === 'national').length, 18);
  assert.equal(cal.HOLIDAYS[2027].filter((x) => x[1] === 'leave').length, 8);
  assert.equal(cal.HOLIDAYS[2026].filter((x) => x[1] === 'national').length, 17);
  assert.equal(cal.HOLIDAYS[2026].filter((x) => x[1] === 'leave').length, 8);
});

test('hari peringatan non-libur & daftar tanggal penting ke depan', () => {
  assert.ok(cal.eventsFor(d('2026-12-22')).some((e) => e.type === 'observance' && e.name === 'Hari Ibu'));
  assert.ok(cal.eventsFor(d('2027-10-22')).some((e) => e.name === 'Hari Santri Nasional'));
  const next = cal.upcoming(d('2026-12-07'), 30);
  assert.ok(next.some((e) => e.date === '2026-12-25' && e.type === 'national'));
  assert.ok(next.some((e) => e.date === '2026-12-22' && e.type === 'observance'));
  assert.ok(next.every((e, i) => i === 0 || next[i - 1].date <= e.date));
});

test('salinan kalender untuk AI (edge function) sama persis dengan aslinya', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const a = fs.readFileSync(path.join(__dirname, '../src/calendar-data.js'), 'utf8');
  const b = fs.readFileSync(path.join(__dirname, '../supabase/functions/balbul-chat/calendar-data.js'), 'utf8');
  assert.equal(b, a, 'jalankan: cp src/calendar-data.js supabase/functions/balbul-chat/');
});
