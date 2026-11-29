// FreshClock — date helpers (no DOM, no storage).
// All dates are local "YYYY-MM-DD" strings; never compare UTC instants.
'use strict';

var MS_PER_DAY = 24 * 60 * 60 * 1000;

function pad2(n) {
  return String(n).padStart(2, '0');
}

// Local YYYY-MM-DD for a Date object (no UTC shift).
function toLocalDateString(date) {
  return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
}

function todayString() {
  return toLocalDateString(new Date());
}

// Parse "YYYY-MM-DD" into a local-midnight Date, or null when invalid.
// Rejects impossible dates (2026-02-30) and wrong shapes.
function parseDate(str) {
  if (typeof str !== 'string') return null;
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  if (!m) return null;
  var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (d.getFullYear() !== Number(m[1]) || d.getMonth() !== Number(m[2]) - 1 || d.getDate() !== Number(m[3])) return null;
  return d;
}

function isValidDateString(str) {
  return parseDate(str) !== null;
}

// Whole calendar days from date A to date B (B - A). Negative when B is earlier.
function daysBetween(aStr, bStr) {
  var a = parseDate(aStr);
  var b = parseDate(bStr);
  if (!a || !b) return null;
  return Math.round((b.getTime() - a.getTime()) / MS_PER_DAY);
}

// Days from today until the expiry date. Negative = already past.
function daysUntilExpiry(expiryStr, todayStr) {
  var today = todayStr || todayString();
  return daysBetween(today, expiryStr);
}

// Human date for display, e.g. "29 Nov 2026". Falls back to the raw string.
var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function formatDate(str) {
  var d = parseDate(str);
  if (!d) return String(str == null ? '' : str);
  return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();
}

// "YYYY-MM" for a date string, for monthly grouping.
function monthKey(str) {
  var d = parseDate(str);
  if (!d) return null;
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1);
}

// "Nov 2026" label for a "YYYY-MM" key.
function formatMonthKey(key) {
  if (typeof key !== 'string') return '';
  var m = /^(\d{4})-(\d{2})$/.exec(key);
  if (!m) return key;
  return MONTHS[Number(m[2]) - 1] + ' ' + m[1];
}

// Add n days to a YYYY-MM-DD string, returning a YYYY-MM-DD string.
function addDays(str, n) {
  var d = parseDate(str);
  if (!d) return null;
  return toLocalDateString(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
}

var EXPORTS = {
  pad2: pad2,
  toLocalDateString: toLocalDateString,
  todayString: todayString,
  parseDate: parseDate,
  isValidDateString: isValidDateString,
  daysBetween: daysBetween,
  daysUntilExpiry: daysUntilExpiry,
  formatDate: formatDate,
  monthKey: monthKey,
  formatMonthKey: formatMonthKey,
  addDays: addDays
};

// Browser global: window.FreshClockDates
if (typeof window !== 'undefined') {
  window.FreshClockDates = EXPORTS;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = EXPORTS;
}
