// FreshClock — Node unit tests (dates, logic, storage, backup).
// Run: node tests/freshclock-unit.js
'use strict';

const assert = require('assert');
const Dates = require('../date-utils.js');
const Logic = require('../logic.js');
const { createStore } = require('../storage.js');
const Backup = require('../backup.js');

let passed = 0;
function check(name, fn) {
  try {
    fn();
    passed++;
    console.log('PASS ' + name);
  } catch (e) {
    console.log('FAIL ' + name + ' — ' + e.message);
    process.exitCode = 1;
  }
}

// Fake localStorage-shaped backend.
function fakeStorage(initial) {
  const data = Object.assign({}, initial || {});
  return {
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
    removeItem: (k) => { delete data[k]; },
    _data: data
  };
}

const TODAY = '2026-11-29';

function item(over) {
  return Object.assign({
    id: 'x1', name: 'Milk', category: 'Dairy', location: 'Fridge',
    purchaseDate: '2026-11-27', openedDate: '2026-11-28', expiryDate: '2026-12-02',
    notes: '', status: 'active', createdAt: '2026-11-28T10:00:00.000Z', resolvedAt: null
  }, over || {});
}

// ---------- date-utils ----------
check('todayString is a local YYYY-MM-DD date', () => {
  assert.match(Dates.todayString(), /^\d{4}-\d{2}-\d{2}$/);
});
check('parseDate rejects 2026-02-29 (not a leap year)', () => {
  assert.strictEqual(Dates.parseDate('2026-02-29'), null);
});
check('parseDate accepts 2028-02-29 (leap year)', () => {
  assert.notStrictEqual(Dates.parseDate('2028-02-29'), null);
});
check('parseDate rejects wrong shapes', () => {
  assert.strictEqual(Dates.parseDate('2026-11-9'), null);
  assert.strictEqual(Dates.parseDate('11/29/2026'), null);
  assert.strictEqual(Dates.parseDate('2026-13-01'), null);
  assert.strictEqual(Dates.parseDate('2026-11-31'), null);
  assert.strictEqual(Dates.parseDate(null), null);
});
check('daysBetween counts whole calendar days', () => {
  assert.strictEqual(Dates.daysBetween('2026-11-29', '2026-12-02'), 3);
  assert.strictEqual(Dates.daysBetween('2026-12-02', '2026-11-29'), -3);
  assert.strictEqual(Dates.daysBetween('2026-11-29', '2026-11-29'), 0);
  assert.strictEqual(Dates.daysBetween('2026-02-27', '2026-03-01'), 2);
  assert.strictEqual(Dates.daysBetween('2028-02-28', '2028-03-01'), 2);
});
check('daysUntilExpiry is negative past expiry', () => {
  assert.strictEqual(Dates.daysUntilExpiry('2026-11-28', TODAY), -1);
  assert.strictEqual(Dates.daysUntilExpiry('2026-11-29', TODAY), 0);
  assert.strictEqual(Dates.daysUntilExpiry('2026-12-02', TODAY), 3);
});
check('formatDate renders 29 Nov 2026', () => {
  assert.strictEqual(Dates.formatDate('2026-11-29'), '29 Nov 2026');
});
check('monthKey and formatMonthKey round-trip', () => {
  assert.strictEqual(Dates.monthKey('2026-11-29'), '2026-11');
  assert.strictEqual(Dates.formatMonthKey('2026-11'), 'Nov 2026');
  assert.strictEqual(Dates.monthKey('bad'), null);
});
check('addDays crosses month boundary', () => {
  assert.strictEqual(Dates.addDays('2026-11-29', 3), '2026-12-02');
  assert.strictEqual(Dates.addDays('2026-11-29', -1), '2026-11-28');
});

// ---------- logic: status ----------
check('status: within date beyond threshold', () => {
  assert.strictEqual(Logic.statusFor(item({ expiryDate: '2026-12-05' }), TODAY, 3), 'within-date');
});
check('status: expiring soon inside threshold', () => {
  assert.strictEqual(Logic.statusFor(item({ expiryDate: '2026-12-02' }), TODAY, 3), 'expiring-soon');
  assert.strictEqual(Logic.statusFor(item({ expiryDate: '2026-11-30' }), TODAY, 3), 'expiring-soon');
});
check('status: threshold edge — exactly threshold days is soon, threshold+1 is within', () => {
  assert.strictEqual(Logic.statusFor(item({ expiryDate: '2026-12-02' }), TODAY, 3), 'expiring-soon');
  assert.strictEqual(Logic.statusFor(item({ expiryDate: '2026-12-03' }), TODAY, 3), 'within-date');
  assert.strictEqual(Logic.statusFor(item({ expiryDate: '2026-12-06' }), TODAY, 5), 'expiring-soon');
  assert.strictEqual(Logic.statusFor(item({ expiryDate: '2026-11-30' }), TODAY, 1), 'expiring-soon');
  assert.strictEqual(Logic.statusFor(item({ expiryDate: '2026-12-01' }), TODAY, 1), 'within-date');
});
check('status: expires today', () => {
  assert.strictEqual(Logic.statusFor(item({ expiryDate: '2026-11-29' }), TODAY, 3), 'expires-today');
});
check('status: past expiry', () => {
  assert.strictEqual(Logic.statusFor(item({ expiryDate: '2026-11-28' }), TODAY, 3), 'past-expiry');
});
check('status: consumed/discarded have no expiry status', () => {
  assert.strictEqual(Logic.statusFor(item({ status: 'consumed' }), TODAY, 3), null);
  assert.strictEqual(Logic.statusFor(item({ status: 'discarded' }), TODAY, 3), null);
});
check('daysLabel wording', () => {
  assert.strictEqual(Logic.daysLabel(item({ expiryDate: '2026-12-02' }), TODAY), '3 days left');
  assert.strictEqual(Logic.daysLabel(item({ expiryDate: '2026-11-30' }), TODAY), '1 day left');
  assert.strictEqual(Logic.daysLabel(item({ expiryDate: '2026-11-29' }), TODAY), 'Expires today');
  assert.strictEqual(Logic.daysLabel(item({ expiryDate: '2026-11-28' }), TODAY), '1 day past expiry');
  assert.strictEqual(Logic.daysLabel(item({ expiryDate: '2026-11-25' }), TODAY), '4 days past expiry');
});

// ---------- logic: validation ----------
check('validation accepts a full valid record', () => {
  assert.deepStrictEqual(Logic.validateItem(item(), TODAY), []);
});
check('validation accepts minimal record (no optional dates, no notes)', () => {
  const minimal = { name: 'Rice', category: 'Other', location: 'Pantry', expiryDate: '2027-01-01' };
  assert.deepStrictEqual(Logic.validateItem(minimal, TODAY), []);
});
check('validation rejects 1-char name and 101-char name', () => {
  assert.ok(Logic.validateItem(item({ name: 'A' }), TODAY).length > 0);
  assert.ok(Logic.validateItem(item({ name: 'x'.repeat(101) }), TODAY).length > 0);
  assert.deepStrictEqual(Logic.validateItem(item({ name: 'xx' }), TODAY), []);
});
check('validation rejects missing/invalid category and location', () => {
  assert.ok(Logic.validateItem(item({ category: 'Fish' }), TODAY).length > 0);
  assert.ok(Logic.validateItem(item({ category: '' }), TODAY).length > 0);
  assert.ok(Logic.validateItem(item({ location: 'Garden' }), TODAY).length > 0);
});
check('validation rejects missing or invalid expiry date', () => {
  assert.ok(Logic.validateItem(item({ expiryDate: '' }), TODAY).length > 0);
  assert.ok(Logic.validateItem(item({ expiryDate: '2026-02-29' }), TODAY).length > 0);
});
check('validation rejects future purchase and opened dates', () => {
  assert.ok(Logic.validateItem(item({ purchaseDate: '2026-11-30' }), TODAY).length > 0);
  assert.ok(Logic.validateItem(item({ openedDate: '2026-12-01' }), TODAY).length > 0);
  assert.deepStrictEqual(Logic.validateItem(item({ purchaseDate: '2026-11-29', openedDate: '2026-11-29' }), TODAY), []);
});
check('validation rejects notes over 500 chars', () => {
  assert.ok(Logic.validateItem(item({ notes: 'n'.repeat(501) }), TODAY).length > 0);
  assert.deepStrictEqual(Logic.validateItem(item({ notes: 'n'.repeat(500) }), TODAY), []);
});
check('normaliseItem trims name and drops empty optional dates', () => {
  const res = Logic.normaliseItem({ name: '  Milk  ', category: 'Dairy', location: 'Fridge', purchaseDate: '', openedDate: '', expiryDate: '2026-12-02', notes: '' }, TODAY);
  assert.strictEqual(res.errors, undefined);
  assert.strictEqual(res.item.name, 'Milk');
  assert.strictEqual(res.item.purchaseDate, null);
});

// ---------- logic: stats and lists ----------
check('dashboardStats excludes consumed/discarded', () => {
  const items = [
    item({ id: 'a', expiryDate: '2026-12-10' }),
    item({ id: 'b', expiryDate: '2026-12-01' }),
    item({ id: 'c', expiryDate: '2026-11-29' }),
    item({ id: 'd', expiryDate: '2026-11-20', status: 'consumed' }),
    item({ id: 'e', expiryDate: '2026-11-20', status: 'discarded' }),
    item({ id: 'f', expiryDate: '2026-11-28' })
  ];
  assert.deepStrictEqual(Logic.dashboardStats(items, TODAY, 3), { total: 4, withinDate: 1, expiringSoon: 2, pastExpiry: 1 });
});
check('attentionItems caps at 5, past expiry first, then today, then soon', () => {
  const items = [
    item({ id: 'a', name: 'A', expiryDate: '2026-12-02' }),
    item({ id: 'b', name: 'B', expiryDate: '2026-11-28' }),
    item({ id: 'c', name: 'C', expiryDate: '2026-11-29' }),
    item({ id: 'd', name: 'D', expiryDate: '2026-12-10' }),
    item({ id: 'e', name: 'E', expiryDate: '2026-11-27' }),
    item({ id: 'f', name: 'F', expiryDate: '2026-11-30' }),
    item({ id: 'g', name: 'G', expiryDate: '2026-12-01' })
  ];
  const got = Logic.attentionItems(items, TODAY, 3, 5).map((i) => i.id);
  assert.deepStrictEqual(got, ['e', 'b', 'c', 'f', 'g']);
});
check('filterItems: search matches name, category, notes', () => {
  const items = [
    item({ id: 'a', name: 'Milk', notes: 'full fat' }),
    item({ id: 'b', name: 'Chicken', category: 'Meat' }),
    item({ id: 'c', name: 'Rice', notes: 'basmati' })
  ];
  assert.deepStrictEqual(Logic.filterItems(items, { search: 'milk' }, TODAY, 3).map((i) => i.id), ['a']);
  assert.deepStrictEqual(Logic.filterItems(items, { search: 'meat' }, TODAY, 3).map((i) => i.id), ['b']);
  assert.deepStrictEqual(Logic.filterItems(items, { search: 'basmati' }, TODAY, 3).map((i) => i.id), ['c']);
  assert.deepStrictEqual(Logic.filterItems(items, { search: 'zzz' }, TODAY, 3), []);
});
check('filterItems: category/location/status filters combine', () => {
  const items = [
    item({ id: 'a', category: 'Dairy', location: 'Fridge', expiryDate: '2026-12-10' }),
    item({ id: 'b', category: 'Dairy', location: 'Freezer', expiryDate: '2026-12-10' }),
    item({ id: 'c', category: 'Meat', location: 'Fridge', expiryDate: '2026-11-28' })
  ];
  assert.deepStrictEqual(Logic.filterItems(items, { category: 'Dairy' }, TODAY, 3).map((i) => i.id), ['a', 'b']);
  assert.deepStrictEqual(Logic.filterItems(items, { category: 'Dairy', location: 'Fridge' }, TODAY, 3).map((i) => i.id), ['a']);
  assert.deepStrictEqual(Logic.filterItems(items, { status: 'past-expiry' }, TODAY, 3).map((i) => i.id), ['c']);
  assert.deepStrictEqual(Logic.filterItems(items, { status: 'consumed' }, TODAY, 3), []);
});
check('filterItems: sorts nearest, recent, alpha', () => {
  const items = [
    item({ id: 'a', name: 'Banana', expiryDate: '2026-12-05', createdAt: '2026-11-25T00:00:00.000Z' }),
    item({ id: 'b', name: 'Apple', expiryDate: '2026-12-01', createdAt: '2026-11-28T00:00:00.000Z' }),
    item({ id: 'c', name: 'Carrot', expiryDate: '2026-12-03', createdAt: '2026-11-20T00:00:00.000Z' })
  ];
  assert.deepStrictEqual(Logic.filterItems(items, { sort: 'nearest' }, TODAY, 3).map((i) => i.id), ['b', 'c', 'a']);
  assert.deepStrictEqual(Logic.filterItems(items, { sort: 'recent' }, TODAY, 3).map((i) => i.id), ['b', 'a', 'c']);
  assert.deepStrictEqual(Logic.filterItems(items, { sort: 'alpha' }, TODAY, 3).map((i) => i.id), ['b', 'a', 'c']);
});
check('monthlyWaste groups discarded/consumed by resolved month, newest first', () => {
  const items = [
    item({ id: 'a', status: 'discarded', resolvedAt: '2026-11-20T10:00:00.000Z' }),
    item({ id: 'b', status: 'discarded', resolvedAt: '2026-11-21T10:00:00.000Z' }),
    item({ id: 'c', status: 'consumed', resolvedAt: '2026-11-22T10:00:00.000Z' }),
    item({ id: 'd', status: 'consumed', resolvedAt: '2026-10-05T10:00:00.000Z' }),
    item({ id: 'e', status: 'active' })
  ];
  assert.deepStrictEqual(Logic.monthlyWaste(items, 6), [
    { month: '2026-11', discarded: 2, consumed: 1 },
    { month: '2026-10', discarded: 0, consumed: 1 }
  ]);
});

// ---------- storage ----------
check('storage starts empty with default settings', () => {
  const s = createStore(fakeStorage());
  assert.deepStrictEqual(s.state.items, []);
  assert.deepStrictEqual(s.state.settings, { theme: 'system', threshold: 3 });
  assert.strictEqual(s.corrupted, null);
});
check('storage round-trips items and settings', () => {
  const backend = fakeStorage();
  const s1 = createStore(backend);
  s1.state.items.push(item());
  s1.state.settings.threshold = 5;
  s1.save();
  const s2 = createStore(backend);
  assert.strictEqual(s2.state.items.length, 1);
  assert.strictEqual(s2.state.items[0].name, 'Milk');
  assert.strictEqual(s2.state.settings.threshold, 5);
});
check('storage preserves corrupt data and starts empty', () => {
  const backend = fakeStorage({ 'freshclock-v1': '{not json' });
  const s = createStore(backend);
  assert.strictEqual(s.corrupted, '{not json');
  assert.deepStrictEqual(s.state.items, []);
  assert.strictEqual(backend._data['freshclock-v1.corrupt'], '{not json');
});
check('storage rejects wrong-shaped JSON as corrupt', () => {
  const backend = fakeStorage({ 'freshclock-v1': '{"items":"nope"}' });
  const s = createStore(backend);
  assert.notStrictEqual(s.corrupted, null);
  assert.deepStrictEqual(s.state.items, []);
});
check('storage falls back to memory when backend throws', () => {
  const throwing = {
    getItem: () => { throw new Error('denied'); },
    setItem: () => { throw new Error('denied'); },
    removeItem: () => { throw new Error('denied'); }
  };
  const s = createStore(throwing);
  s.state.items.push(item());
  s.save();
  assert.strictEqual(s.isMemoryFallback(), true);
  assert.strictEqual(s.state.items.length, 1);
});
check('storage sanitises bad theme/threshold on load', () => {
  const backend = fakeStorage({ 'freshclock-v1': JSON.stringify({ items: [], settings: { theme: 'pink', threshold: 99 } }) });
  const s = createStore(backend);
  assert.deepStrictEqual(s.state.settings, { theme: 'system', threshold: 3 });
});

// ---------- backup ----------
check('backup build and validated import round-trip', () => {
  const state = { items: [item()], settings: { theme: 'dark', threshold: 5 } };
  const data = Backup.buildBackup(state);
  const res = Backup.validateBackup(JSON.parse(JSON.stringify(data)), TODAY);
  assert.strictEqual(res.errors, undefined);
  assert.strictEqual(res.state.items.length, 1);
  assert.strictEqual(res.state.settings.theme, 'dark');
  assert.strictEqual(res.state.settings.threshold, 5);
});
check('backup import rejects wrong app', () => {
  const res = Backup.validateBackup({ app: 'other', version: 1, items: [] }, TODAY);
  assert.ok(res.errors.length > 0);
});
check('backup import rejects a bad record and keeps nothing', () => {
  const data = { app: 'freshclock', version: 1, items: [item(), item({ id: 'x2', name: 'A' })] };
  const res = Backup.validateBackup(data, TODAY);
  assert.ok(res.errors.length > 0);
  assert.strictEqual(res.state, undefined);
});
check('backup import rejects duplicate ids', () => {
  const data = { app: 'freshclock', version: 1, items: [item(), item()] };
  const res = Backup.validateBackup(data, TODAY);
  assert.ok(res.errors.length > 0);
});
check('backup import accepts missing settings with defaults', () => {
  const res = Backup.validateBackup({ app: 'freshclock', version: 1, items: [] }, TODAY);
  assert.strictEqual(res.errors, undefined);
  assert.deepStrictEqual(res.state.settings, { theme: 'system', threshold: 3 });
});
check('CSV export escapes quotes/commas and neutralises formulas', () => {
  const rows = Backup.itemsCsv([
    item({ name: '=cmd', notes: 'a,"b"' }),
    item({ id: 'x2', name: '+2', notes: '@evil' })
  ]);
  assert.ok(rows.includes("'=cmd"), 'formula cell neutralised');
  assert.ok(rows.includes("'+2"), 'plus cell neutralised');
  assert.ok(rows.includes("'@evil"), 'at cell neutralised');
  assert.ok(rows.includes('"a,""b"""'), 'quotes escaped');
  assert.ok(rows.startsWith('Name,Category,Location,Purchase date,Opened date,Expiry date,Status,Notes\n'));
});
check('history CSV only includes consumed/discarded', () => {
  const csv = Backup.historyCsv([
    item({ id: 'a' }),
    item({ id: 'b', status: 'consumed', resolvedAt: '2026-11-29T09:00:00.000Z' }),
    item({ id: 'c', status: 'discarded', resolvedAt: '2026-11-28T09:00:00.000Z' })
  ]);
  const lines = csv.trim().split('\n');
  assert.strictEqual(lines.length, 3);
  assert.ok(lines[0].startsWith('Name,Category,Expiry date,Status,Resolved date,Notes'));
});

console.log('\n' + passed + ' unit checks passed.');
