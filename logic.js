// FreshClock — pure business logic (no DOM, no storage).
// Status, validation, sorting, filtering and monthly waste stats.
'use strict';

var Dates = (typeof require === 'function')
  ? require('./date-utils.js')
  : (typeof window !== 'undefined' ? window.FreshClockDates : null);

var CATEGORIES = ['Dairy', 'Meat', 'Vegetables', 'Fruit', 'Leftovers', 'Snacks', 'Other'];
var LOCATIONS = ['Fridge', 'Freezer', 'Pantry', 'Other'];
var THRESHOLDS = [1, 2, 3, 5, 7];
var DEFAULT_THRESHOLD = 3;
var STATUSES = ['active', 'consumed', 'discarded'];

// Expiry status of one ACTIVE item, from its expiry date, today and the
// warning threshold (days). Consumed/discarded items have no expiry status.
function statusFor(item, todayStr, threshold) {
  if (!item || item.status !== 'active') return null;
  var days = Dates.daysUntilExpiry(item.expiryDate, todayStr);
  if (days === null) return null;
  if (days < 0) return 'past-expiry';
  if (days === 0) return 'expires-today';
  if (days <= threshold) return 'expiring-soon';
  return 'within-date';
}

var STATUS_LABELS = {
  'within-date': 'Within Date',
  'expiring-soon': 'Expiring Soon',
  'expires-today': 'Expires Today',
  'past-expiry': 'Past Expiry'
};

// "3 days left" / "Expires today" / "2 days past expiry" for an active item.
function daysLabel(item, todayStr) {
  if (!item || item.status !== 'active') return '';
  var days = Dates.daysUntilExpiry(item.expiryDate, todayStr);
  if (days === null) return '';
  if (days < 0) return Math.abs(days) === 1 ? '1 day past expiry' : Math.abs(days) + ' days past expiry';
  if (days === 0) return 'Expires today';
  if (days === 1) return '1 day left';
  return days + ' days left';
}

// Validate a food record. Returns an array of error strings (empty = valid).
// `todayStr` defaults to today; dates must never be in the future.
function validateItem(input, todayStr) {
  var errors = [];
  var today = todayStr || Dates.todayString();

  if (!input || typeof input !== 'object') return ['Food record is missing.'];

  var name = typeof input.name === 'string' ? input.name.trim() : '';
  if (name.length < 2) errors.push('Name must be at least 2 characters.');
  if (name.length > 100) errors.push('Name must be at most 100 characters.');

  if (CATEGORIES.indexOf(input.category) === -1) errors.push('Category is required.');
  if (LOCATIONS.indexOf(input.location) === -1) errors.push('Storage location is required.');

  if (!Dates.isValidDateString(input.expiryDate)) {
    errors.push('Expiry date is required and must be a valid date.');
  }

  if (input.purchaseDate !== undefined && input.purchaseDate !== null && input.purchaseDate !== '') {
    if (!Dates.isValidDateString(input.purchaseDate)) {
      errors.push('Purchase date must be a valid date.');
    } else if (input.purchaseDate > today) {
      errors.push('Purchase date cannot be in the future.');
    }
  }

  if (input.openedDate !== undefined && input.openedDate !== null && input.openedDate !== '') {
    if (!Dates.isValidDateString(input.openedDate)) {
      errors.push('Opened date must be a valid date.');
    } else if (input.openedDate > today) {
      errors.push('Opened date cannot be in the future.');
    }
  }

  if (input.notes !== undefined && input.notes !== null && String(input.notes).length > 500) {
    errors.push('Notes must be at most 500 characters.');
  }

  if (input.status !== undefined && STATUSES.indexOf(input.status) === -1) {
    errors.push('Status is not recognised.');
  }

  return errors;
}

// Normalise a raw record into a clean item (used on import and on save).
// Returns { item } or { errors }.
function normaliseItem(raw, todayStr) {
  var input = {
    name: typeof raw.name === 'string' ? raw.name.trim() : raw.name,
    category: raw.category,
    location: raw.location,
    purchaseDate: raw.purchaseDate === '' ? null : (raw.purchaseDate || null),
    openedDate: raw.openedDate === '' ? null : (raw.openedDate || null),
    expiryDate: raw.expiryDate,
    notes: typeof raw.notes === 'string' ? raw.notes : (raw.notes == null ? '' : String(raw.notes)),
    status: raw.status || 'active'
  };
  var errors = validateItem(input, todayStr);
  if (errors.length) return { errors: errors };
  var item = {
    id: typeof raw.id === 'string' && raw.id ? raw.id : null,
    name: input.name,
    category: input.category,
    location: input.location,
    purchaseDate: input.purchaseDate,
    openedDate: input.openedDate,
    expiryDate: input.expiryDate,
    notes: input.notes,
    status: input.status,
    createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : new Date().toISOString(),
    resolvedAt: typeof raw.resolvedAt === 'string' ? raw.resolvedAt : null
  };
  return { item: item };
}

// Dashboard statistics over active items only.
function dashboardStats(items, todayStr, threshold) {
  var stats = { total: 0, withinDate: 0, expiringSoon: 0, pastExpiry: 0 };
  items.forEach(function (item) {
    if (item.status !== 'active') return;
    stats.total++;
    var s = statusFor(item, todayStr, threshold);
    if (s === 'within-date') stats.withinDate++;
    else if (s === 'expiring-soon' || s === 'expires-today') stats.expiringSoon++;
    else if (s === 'past-expiry') stats.pastExpiry++;
  });
  return stats;
}

// Items needing immediate attention: past expiry first, then expires today,
// then expiring soon, each by nearest expiry date. Capped at `limit`.
function attentionItems(items, todayStr, threshold, limit) {
  var scored = [];
  items.forEach(function (item) {
    if (item.status !== 'active') return;
    var s = statusFor(item, todayStr, threshold);
    if (s === 'within-date') return;
    var rank = s === 'past-expiry' ? 0 : s === 'expires-today' ? 1 : 2;
    scored.push({ item: item, rank: rank });
  });
  scored.sort(function (a, b) {
    if (a.rank !== b.rank) return a.rank - b.rank;
    if (a.item.expiryDate !== b.item.expiryDate) return a.item.expiryDate < b.item.expiryDate ? -1 : 1;
    return a.item.name.localeCompare(b.item.name);
  });
  return scored.slice(0, limit || 5).map(function (x) { return x.item; });
}

// Filter + sort the My Food list. opts: { search, category, location, status, sort }.
function filterItems(items, opts, todayStr, threshold) {
  var o = opts || {};
  var q = typeof o.search === 'string' ? o.search.trim().toLowerCase() : '';
  var out = items.filter(function (item) {
    if (o.category && item.category !== o.category) return false;
    if (o.location && item.location !== o.location) return false;
    if (o.status) {
      if (o.status === 'active' || o.status === 'consumed' || o.status === 'discarded') {
        if (item.status !== o.status) return false;
      } else if (statusFor(item, todayStr, threshold) !== o.status) {
        return false;
      }
    }
    if (q) {
      var hay = (item.name + ' ' + item.category + ' ' + item.location + ' ' + (item.notes || '')).toLowerCase();
      if (hay.indexOf(q) === -1) return false;
    }
    return true;
  });
  var sort = o.sort || 'nearest';
  out.sort(function (a, b) {
    if (sort === 'alpha') return a.name.localeCompare(b.name);
    if (sort === 'recent') return b.createdAt < a.createdAt ? -1 : b.createdAt > a.createdAt ? 1 : 0;
    // nearest expiry first; resolved items (no active expiry) go last.
    if (a.status !== 'active' && b.status === 'active') return 1;
    if (a.status === 'active' && b.status !== 'active') return -1;
    if (a.expiryDate !== b.expiryDate) return a.expiryDate < b.expiryDate ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  return out;
}

// Monthly waste statistics: for each YYYY-MM, counts of discarded and
// consumed items, from resolvedAt (falls back to createdAt when missing).
// Returns newest-first array, capped at `months` entries (default 6).
function monthlyWaste(items, months) {
  var byMonth = {};
  items.forEach(function (item) {
    if (item.status !== 'consumed' && item.status !== 'discarded') return;
    var ref = item.resolvedAt || item.createdAt;
    var key = null;
    if (typeof ref === 'string' && /^\d{4}-\d{2}-\d{2}/.test(ref)) key = ref.slice(0, 7);
    if (!key) return;
    if (!byMonth[key]) byMonth[key] = { month: key, discarded: 0, consumed: 0 };
    byMonth[key][item.status]++;
  });
  var keys = Object.keys(byMonth).sort().reverse();
  return keys.slice(0, months || 6).map(function (k) { return byMonth[k]; });
}

var EXPORTS = {
  CATEGORIES: CATEGORIES,
  LOCATIONS: LOCATIONS,
  THRESHOLDS: THRESHOLDS,
  DEFAULT_THRESHOLD: DEFAULT_THRESHOLD,
  STATUSES: STATUSES,
  STATUS_LABELS: STATUS_LABELS,
  statusFor: statusFor,
  daysLabel: daysLabel,
  validateItem: validateItem,
  normaliseItem: normaliseItem,
  dashboardStats: dashboardStats,
  attentionItems: attentionItems,
  filterItems: filterItems,
  monthlyWaste: monthlyWaste
};

// Browser global: window.FreshClockLogic
if (typeof window !== 'undefined') {
  window.FreshClockLogic = EXPORTS;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = EXPORTS;
}
