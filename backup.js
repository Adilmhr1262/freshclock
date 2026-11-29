// FreshClock — JSON backup export/import and CSV export (no DOM).
// Import is strictly validated: bad shape or any bad record rejects the
// whole file and leaves current data untouched. CSV cells that start with
// =, +, -, @, tab or CR are neutralised against formula injection.
'use strict';

var Logic = (typeof require === 'function')
  ? require('./logic.js')
  : (typeof window !== 'undefined' ? window.FreshClockLogic : null);
var Dates = (typeof require === 'function')
  ? require('./date-utils.js')
  : (typeof window !== 'undefined' ? window.FreshClockDates : null);

function buildBackup(state) {
  return {
    app: 'freshclock',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: {
      theme: state.settings.theme,
      threshold: state.settings.threshold
    },
    items: state.items
  };
}

// Validate a parsed backup object. Returns { state } or { errors }.
function validateBackup(data, todayStr) {
  var errors = [];
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { errors: ['Backup file is not a FreshClock backup.'] };
  }
  if (data.app !== 'freshclock') errors.push('Backup file is not a FreshClock backup.');
  if (data.version !== 1) errors.push('Backup version is not supported.');
  if (!Array.isArray(data.items)) errors.push('Backup has no food list.');
  if (errors.length) return { errors: errors };

  var today = todayStr || Dates.todayString();
  var items = [];
  var seenIds = {};
  for (var i = 0; i < data.items.length; i++) {
    var raw = data.items[i];
    if (!raw || typeof raw !== 'object') {
      errors.push('Food record ' + (i + 1) + ' is not an object.');
      continue;
    }
    var res = Logic.normaliseItem(raw, today);
    if (res.errors) {
      errors.push('Food record ' + (i + 1) + ' (' + (raw.name || 'unnamed') + '): ' + res.errors.join(' '));
      continue;
    }
    var item = res.item;
    if (!item.id) {
      // crypto may not exist in old Node; fall back to a timestamp id.
      item.id = 'imported-' + Date.now() + '-' + i;
    }
    if (seenIds[item.id]) {
      errors.push('Food record ' + (i + 1) + ' has a duplicate id.');
      continue;
    }
    seenIds[item.id] = true;
    // Consumed/discarded records must carry a resolved date.
    if (item.status !== 'active' && !item.resolvedAt) {
      item.resolvedAt = item.createdAt;
    }
    items.push(item);
  }
  if (errors.length) return { errors: errors };

  var settings = { theme: 'system', threshold: 3 };
  if (data.settings && typeof data.settings === 'object') {
    if (['light', 'dark', 'system'].indexOf(data.settings.theme) !== -1) settings.theme = data.settings.theme;
    if (Logic.THRESHOLDS.indexOf(data.settings.threshold) !== -1) settings.threshold = data.settings.threshold;
  }
  return { state: { version: 1, items: items, settings: settings } };
}

function csvCell(value) {
  var s = value === null || value === undefined ? '' : String(value);
  // Neutralise spreadsheet formula injection.
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function itemsCsv(items) {
  var lines = ['Name,Category,Location,Purchase date,Opened date,Expiry date,Status,Notes'];
  items.forEach(function (item) {
    lines.push([
      csvCell(item.name),
      csvCell(item.category),
      csvCell(item.location),
      csvCell(item.purchaseDate || ''),
      csvCell(item.openedDate || ''),
      csvCell(item.expiryDate),
      csvCell(item.status),
      csvCell(item.notes || '')
    ].join(','));
  });
  return lines.join('\n') + '\n';
}

function historyCsv(items) {
  var lines = ['Name,Category,Expiry date,Status,Resolved date,Notes'];
  items.filter(function (item) { return item.status === 'consumed' || item.status === 'discarded'; })
    .forEach(function (item) {
      lines.push([
        csvCell(item.name),
        csvCell(item.category),
        csvCell(item.expiryDate),
        csvCell(item.status),
        csvCell(item.resolvedAt ? item.resolvedAt.slice(0, 10) : ''),
        csvCell(item.notes || '')
      ].join(','));
    });
  return lines.join('\n') + '\n';
}

var EXPORTS = {
  buildBackup: buildBackup,
  validateBackup: validateBackup,
  csvCell: csvCell,
  itemsCsv: itemsCsv,
  historyCsv: historyCsv
};

// Browser global: window.FreshClockBackup
if (typeof window !== 'undefined') {
  window.FreshClockBackup = EXPORTS;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = EXPORTS;
}
