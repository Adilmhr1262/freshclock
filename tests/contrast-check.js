// Contrast check for FreshClock tokens. Run: node tests/contrast-check.js
'use strict';
function lum(hex) {
  const c = hex.replace('#', '');
  const r = parseInt(c.slice(0, 2), 16) / 255, g = parseInt(c.slice(2, 4), 16) / 255, b = parseInt(c.slice(4, 6), 16) / 255;
  const f = (v) => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function ratio(a, b) {
  const l1 = lum(a), l2 = lum(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
const pairs = [
  ['#FFFFFF', '#0D9488', 'white on primary #0D9488'],
  ['#FFFFFF', '#0F766E', 'white on primary-strong #0F766E'],
  ['#0F172A', '#F8FAFC', 'text on light bg'],
  ['#475569', '#F8FAFC', 'muted on light bg'],
  ['#92400E', '#F8FAFC', 'warning text on light bg'],
  ['#DC2626', '#F8FAFC', 'danger on light bg'],
  ['#15803D', '#F8FAFC', 'success text on light bg'],
  ['#FFFFFF', '#134E4A', 'white on sidebar'],
  ['#CCFBF1', '#134E4A', 'nav text on sidebar'],
  ['#0F766E', '#FFFFFF', 'primary-strong on card'],
  ['#2DD4BF', '#0F172A', 'primary on dark bg'],
  ['#F1F5F9', '#0F172A', 'text on dark bg'],
  ['#94A3B8', '#0F172A', 'muted on dark bg'],
  ['#FCD34D', '#0F172A', 'warning text on dark bg'],
  ['#FCA5A5', '#0F172A', 'danger text on dark bg'],
  ['#86EFAC', '#0F172A', 'success text on dark bg'],
  ['#15803D', '#DCFCE7', 'within-date chip'],
  ['#92400E', '#FEF3C7', 'expiring-soon chip'],
  ['#78350F', '#FDE68A', 'expires-today chip'],
  ['#B91C1C', '#FEE2E2', 'past-expiry chip'],
  ['#86EFAC', '#14532D', 'dark within-date chip'],
  ['#FCD34D', '#451A03', 'dark expiring-soon chip'],
  ['#FCA5A5', '#450A0A', 'dark past-expiry chip']
];
let bad = 0;
pairs.forEach(([fg, bg, label]) => {
  const r = ratio(fg, bg);
  const ok = r >= 4.5;
  if (!ok) bad++;
  console.log((ok ? 'PASS ' : 'FAIL ') + r.toFixed(2) + '  ' + label);
});
if (bad) { console.log(bad + ' pairs below 4.5:1'); process.exitCode = 1; }
else console.log('All pairs meet 4.5:1.');
