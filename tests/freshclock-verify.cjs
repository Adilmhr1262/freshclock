// Deep verification for FreshClock: (A) persistence across a full browser
// restart with a persistent profile, (B) keyboard-only use, (C) full offline
// flow after the service worker controls the page, (D) deleting a resolved
// item removes only its own history entry and leaves other data intact.
// (History entries are the resolved items themselves, so deleting one removes
// that entry; deleting an active item never touches history.)
// Run: NODE_PATH=<test-tools node_modules> node tests/freshclock-verify.cjs
const { firefox } = require('playwright-core');
const http = require('http');
const fs = require('fs');
const os = require('os');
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
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'freshclock-profile-'));
  const pageErrors = [];
  const consoleErrors = [];

  try {
    // ---- (A) Persistence across a full browser restart ----
    let ctx = await firefox.launchPersistentContext(profileDir, { viewport: { width: 1280, height: 900 } });
    let page = await ctx.newPage();
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
    await page.goto(base, { waitUntil: 'load' });
    await page.click('#empty-add-btn');
    await page.fill('#f-name', 'Restart Cheese');
    await page.selectOption('#f-category', 'Dairy');
    await page.selectOption('#f-location', 'Fridge');
    await page.fill('#f-expiry', dateStr(4));
    await page.click('#food-save-btn');
    await page.waitForFunction(() => document.querySelector('#food-dialog').hidden);
    await page.goto(base + '#/settings');
    await page.check('input[name="theme"][value="dark"]');
    const storedBefore = await page.evaluate(() => localStorage.getItem('freshclock-v1'));
    await ctx.close();
    ctx = await firefox.launchPersistentContext(profileDir, { viewport: { width: 1280, height: 900 } });
    page = await ctx.newPage();
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
    await page.goto(base, { waitUntil: 'load' });
    const storedAfter = await page.evaluate(() => localStorage.getItem('freshclock-v1'));
    check('A: stored JSON byte-identical after browser restart', storedBefore === storedAfter);
    check('A: item kept after restart', (await page.textContent('#recent-list')).includes('Restart Cheese'));
    check('A: dark theme kept after restart', await page.evaluate(() => document.documentElement.getAttribute('data-theme')) === 'dark');
    await page.goto(base + '#/settings');
    await page.check('input[name="theme"][value="system"]');

    // ---- (B) Keyboard-only use ----
    await page.goto(base + '#/food', { waitUntil: 'load' });
    await page.keyboard.press('Tab'); // skip link
    // Tab through to the Add Food button: sidebar nav (4) + main head button.
    // Instead of counting tabs, focus the Add button directly by keyboard order:
    // press Tab until the Add Food button is focused (max 30 tabs).
    let focusedAdd = false;
    for (let i = 0; i < 30; i++) {
      const label = await page.evaluate(() => {
        const a = document.activeElement;
        return a ? (a.textContent || '').trim() : '';
      });
      if (label === 'Add Food') { focusedAdd = true; break; }
      await page.keyboard.press('Tab');
    }
    check('B: Add Food reachable by Tab', focusedAdd);
    await page.keyboard.press('Enter');
    check('B: dialog opens by keyboard', await page.isVisible('#food-dialog'));
    // Focus trap: 25 Tabs stay inside the dialog.
    let escaped = false;
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press('Tab');
      const inside = await page.evaluate(() => {
        const d = document.querySelector('#food-dialog');
        return d.contains(document.activeElement);
      });
      if (!inside) { escaped = true; break; }
    }
    check('B: focus trapped inside dialog over 25 Tabs', !escaped);
    await page.keyboard.press('Escape');
    check('B: Escape closes dialog', await page.isHidden('#food-dialog'));
    // Complete the form by keyboard only: reopen, type name, select category/location by keyboard.
    // Note: Firefox date inputs eat several Tabs moving between their own
    // day/month/year segments, so tab to each field by id, not by count.
    async function tabTo(id) {
      for (let i = 0; i < 12; i++) {
        const cur = await page.evaluate(() => document.activeElement && document.activeElement.id);
        if (cur === id) return true;
        await page.keyboard.press('Tab');
      }
      return (await page.evaluate(() => document.activeElement && document.activeElement.id)) === id;
    }
    await page.keyboard.press('Enter'); // Add Food still focused
    await page.waitForSelector('#food-dialog:not([hidden])');
    await page.keyboard.type('Keyboard Soup');
    check('B: tab reaches category select', await tabTo('f-category'));
    await page.keyboard.press('ArrowDown'); // Dairy (first option after placeholder)
    check('B: tab reaches location select', await tabTo('f-location'));
    await page.keyboard.press('ArrowDown'); // Fridge
    check('B: tab reaches expiry date', await tabTo('f-expiry'));
    // This Firefox build orders date segments MM/DD/YYYY, so type month first.
    const d5 = dateStr(5).split('-');
    await page.keyboard.type(d5[1] + d5[2] + d5[0]);
    check('B: keyboard date entry fills expiry', (await page.evaluate(() => document.getElementById('f-expiry').value)) === dateStr(5));
    check('B: Tab reaches Save food button', await tabTo('food-save-btn'));
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('#food-dialog').hidden);
    check('B: keyboard-only form saved the item', (await page.locator('#food-grid .food-card').count()) === 2);

    // ---- (C) Full offline flow ----
    await page.goto(base, { waitUntil: 'load' });
    const swState = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      return reg.active ? 'active' : 'not-active';
    });
    check('C: service worker controls the page', swState === 'active');
    await ctx.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
    await sleep(500);
    check('C: offline reload shows the app', (await page.textContent('h1').catch(() => '')) === 'Dashboard');
    await page.goto(base + '#/food', { waitUntil: 'domcontentloaded' }).catch(() => {});
    await sleep(300);
    await page.click('#add-food-btn');
    await page.fill('#f-name', 'Offline Eggs');
    await page.selectOption('#f-category', 'Dairy');
    await page.selectOption('#f-location', 'Fridge');
    await page.fill('#f-expiry', dateStr(6));
    await page.click('#food-save-btn');
    await page.waitForFunction(() => document.querySelector('#food-dialog').hidden);
    check('C: item created while offline', (await page.locator('#food-grid .food-card').count()) === 3);
    await page.locator('#food-grid .food-card', { hasText: 'Offline Eggs' }).getByRole('button', { name: 'Consumed' }).click();
    await sleep(150);
    await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
    await sleep(500);
    await page.goto(base + '#/usefirst', { waitUntil: 'domcontentloaded' }).catch(() => {});
    await sleep(300);
    check('C: offline reload keeps data + history', (await page.textContent('#history-list')).includes('Offline Eggs'));
    const jsonDl = page.waitForEvent('download');
    await page.goto(base + '#/settings', { waitUntil: 'domcontentloaded' }).catch(() => {});
    await sleep(300);
    await page.click('#export-json-btn');
    const dl = await jsonDl;
    const exported = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
    check('C: JSON backup exports while offline', exported.items.length === 3);
    await ctx.setOffline(false);

    // ---- (D) Deleting a resolved item removes only its own history entry ----
    // Offline Eggs is consumed (has history). Delete it from My Food.
    await page.goto(base + '#/food', { waitUntil: 'load' });
    await page.locator('#food-grid .food-card', { hasText: 'Offline Eggs' }).getByRole('button', { name: 'Delete' }).click();
    await page.click('#confirm-yes-btn');
    await sleep(150);
    await page.goto(base + '#/usefirst', { waitUntil: 'load' });
    check('D: history entry removed with the item (no orphan)', !(await page.textContent('#history-list')).includes('Offline Eggs'));
    check('D: other items intact after delete (2 left)',
      (await page.evaluate(() => JSON.parse(localStorage.getItem('freshclock-v1')).items.length)) === 2);

    check('zero page errors (' + pageErrors.length + ')', pageErrors.length === 0, pageErrors.join(' | '));
    check('zero console errors (' + consoleErrors.length + ')', consoleErrors.length === 0, consoleErrors.join(' | '));
    await ctx.close();
  } finally {
    try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    server.close();
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) { console.log('Failures: ' + failures.join(', ')); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
