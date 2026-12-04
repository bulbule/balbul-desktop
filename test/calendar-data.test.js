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
