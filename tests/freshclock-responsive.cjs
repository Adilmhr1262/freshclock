// Extra responsive verification for FreshClock at 320px and 1920px.
// Reports innerWidth, scrollWidth and any overflowing elements at both widths,
// and exercises nav, cards, the food form and consume/discard controls at 320px.
// Run: NODE_PATH=<test-tools node_modules> node tests/freshclock-responsive.cjs
const { firefox } = require('playwright-core');
const http = require('http');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
let passed = 0, failed = 0;
const failures = [];
function check(name, ok, extra) {
  if (ok) { passed++; console.log('  PASS ' + name); }
  else { failed++; failures.push(name); console.log('  FAIL ' + name + (extra ? ' — ' + extra : '')); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function dateStr(offsetDays) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
(async () => {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent(req.url.split('?')[0]);
    let file = path.join(ROOT, urlPath === '/' ? 'index.html' : urlPath);
    if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await firefox.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  async function measure(width, label) {
    await page.setViewportSize({ width, height: 900 });
    const m = await page.evaluate(() => {
      const overflowing = [];
      const doc = document.documentElement;
      document.querySelectorAll('*').forEach((node) => {
        const r = node.getBoundingClientRect();
        if (r.width > 0 && (r.right > window.innerWidth + 1 || r.left < -1)) {
          overflowing.push(node.tagName + '.' + (node.className && node.className.baseVal === undefined ? String(node.className).split(' ')[0] : 'svg'));
        }
      });
      return { inner: window.innerWidth, scroll: doc.scrollWidth, overflowing: [...new Set(overflowing)].slice(0, 8) };
    });
    console.log('  INFO ' + label + ': innerWidth=' + m.inner + ', scrollWidth=' + m.scroll + ', overflowing=' + JSON.stringify(m.overflowing));
    check(label + ': no horizontal overflow (inner ' + m.inner + ', scroll ' + m.scroll + ')', m.scroll <= m.inner, JSON.stringify(m.overflowing));
  }

  try {
    // Seed one food item so cards exist at 320px.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(base, { waitUntil: 'load' });
    await page.click('#empty-add-btn');
    await page.fill('#f-name', 'Test Milk');
    await page.selectOption('#f-category', 'Dairy');
    await page.selectOption('#f-location', 'Fridge');
    await page.fill('#f-expiry', dateStr(3));
    await page.click('#food-save-btn');
    await page.waitForFunction(() => document.querySelector('#food-dialog').hidden);

    // 320px: every page, nav, form save, consume control.
    await page.setViewportSize({ width: 320, height: 700 });
    for (const hash of ['#/dashboard', '#/food', '#/usefirst', '#/settings']) {
      await page.goto(base + hash, { waitUntil: 'load' });
      await sleep(100);
      await measure(320, '320px ' + hash);
    }
    check('320px: bottom nav visible', await page.isVisible('.bottom-nav'));
    check('320px: sidebar hidden', await page.isHidden('.sidebar'));
    await page.goto(base + '#/food', { waitUntil: 'load' });
    check('320px: card visible', await page.locator('#food-grid .food-card').first().isVisible());
    await page.click('#add-food-btn');
    await page.fill('#f-name', 'Small Yogurt');
    await page.selectOption('#f-category', 'Dairy');
    await page.selectOption('#f-location', 'Fridge');
    await page.fill('#f-expiry', dateStr(1));
    await page.click('#food-save-btn');
    await page.waitForFunction(() => document.querySelector('#food-dialog').hidden);
    check('320px: form saves a food item', (await page.locator('#food-grid .food-card').count()) === 2);
    await page.locator('#food-grid .food-card', { hasText: 'Test Milk' }).getByRole('button', { name: 'Consumed' }).click();
    await sleep(150);
    check('320px: consume marks item (history shows Test Milk)', (await page.goto(base + '#/usefirst'), await page.textContent('#history-list')).includes('Test Milk'));

    // 1920px: every page.
    for (const hash of ['#/dashboard', '#/food', '#/usefirst', '#/settings']) {
      await page.goto(base + hash, { waitUntil: 'load' });
      await sleep(100);
      await measure(1920, '1920px ' + hash);
    }
    check('1920px: sidebar visible', await page.isVisible('.sidebar'));
    check('1920px: bottom nav hidden', await page.isHidden('.bottom-nav'));

    check('zero page errors (' + pageErrors.length + ')', pageErrors.length === 0, pageErrors.join(' | '));
    check('zero console errors (' + consoleErrors.length + ')', consoleErrors.length === 0, consoleErrors.join(' | '));
  } finally {
    await browser.close();
    server.close();
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) { console.log('Failures: ' + failures.join(', ')); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
