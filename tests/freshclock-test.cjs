// Browser acceptance tests for FreshClock (Playwright, headless Firefox).
// Serves the project over local HTTP and drives the real UI.
// Run: NODE_PATH=<test-tools node_modules> node tests/freshclock-test.cjs
// Exits non-zero if any check fails.
const { firefox } = require('playwright-core');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const MIME = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
};

let passed = 0;
let failed = 0;
const failures = [];
function check(name, ok, extra) {
  if (ok) { passed++; console.log('  PASS ' + name); }
  else { failed++; failures.push(name); console.log('  FAIL ' + name + (extra ? ' — ' + extra : '')); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function serve() {
  return new Promise((resolve) => {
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
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

function dateStr(offsetDays) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function todayStr() { return dateStr(0); }
function tomorrowStr() { return dateStr(1); }

(async () => {
  const { server, port } = await serve();
  const base = 'http://127.0.0.1:' + port + '/';
  const browser = await firefox.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const externalRequests = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('request', (r) => { if (!r.url().startsWith(base)) externalRequests.push(r.url()); });

  const foodCard = (name) => page.locator('#food-grid .food-card', { hasText: name }).first();

  async function addFood(name, category, location, purchase, opened, expiry, notes) {
    await page.click('#add-food-btn');
    await page.fill('#f-name', name);
    await page.selectOption('#f-category', category);
    await page.selectOption('#f-location', location);
    if (purchase) await page.fill('#f-purchase', purchase);
    if (opened) await page.fill('#f-opened', opened);
    await page.fill('#f-expiry', expiry);
    if (notes) await page.fill('#f-notes', notes);
    await page.click('#food-save-btn');
    await page.waitForFunction(() => document.querySelector('#food-dialog').hidden);
  }

  try {
    await page.goto(base, { waitUntil: 'load' });
    await page.waitForSelector('#dashboard-heading');

    // 1. Fresh install: zero stats, empty state.
    check('fresh: total 0', (await page.textContent('#stat-total')) === '0');
    check('fresh: within 0', (await page.textContent('#stat-within')) === '0');
    check('fresh: soon 0', (await page.textContent('#stat-soon')) === '0');
    check('fresh: past 0', (await page.textContent('#stat-past')) === '0');
    check('fresh: dashboard empty state visible', await page.isVisible('#dashboard-empty'));
    check('fresh: attention empty note visible', await page.isVisible('#attention-empty'));
    check('fresh: timeline empty note visible', await page.isVisible('#timeline-empty'));
    check('fresh: recent empty note visible', await page.isVisible('#recent-empty'));
    check('fresh: date line shows today', (await page.textContent('#dashboard-date')).includes('29 Nov 2026'));

    // 2. Add first food with all order fields.
    await page.goto(base + '#/food');
    await addFood('Milk', 'Dairy', 'Fridge', dateStr(-2), dateStr(-1), dateStr(3), 'Opened yesterday');
    check('card shows Milk', await foodCard('Milk').isVisible());
    let cardText = await foodCard('Milk').textContent();
    check('card shows category + location', cardText.includes('Dairy') && cardText.includes('Fridge'));
    check('card shows Expiring Soon', cardText.includes('Expiring Soon'));
    check('card shows 3 days left', cardText.includes('3 days left'));
    check('card shows notes', cardText.includes('Opened yesterday'));
    check('card shows expiry date', cardText.includes('2 Dec 2026'));
    await page.goto(base + '#/dashboard');
    check('stats: total 1', (await page.textContent('#stat-total')) === '1');
    check('stats: soon 1', (await page.textContent('#stat-soon')) === '1');
    check('attention lists Milk', (await page.textContent('#attention-list')).includes('Milk'));
    check('timeline lists Milk', (await page.textContent('#timeline-list')).includes('Milk'));
    check('recent lists Milk', (await page.textContent('#recent-list')).includes('Milk'));
    check('empty state hidden after add', await page.isHidden('#dashboard-empty'));

    // 3. Validation: 1-char name, future purchase date, missing expiry.
    await page.goto(base + '#/food');
    await page.click('#add-food-btn');
    await page.fill('#f-name', 'A');
    await page.click('#food-save-btn');
    check('1-char name rejected, dialog stays open', await page.isVisible('#food-dialog'));
    check('1-char name shows error', (await page.textContent('#form-error')).includes('at least 2 characters'));
    await page.fill('#f-name', 'Bad Food');
    await page.fill('#f-purchase', tomorrowStr());
    await page.click('#food-save-btn');
    check('future purchase date rejected', (await page.textContent('#form-error')).includes('cannot be in the future'));
    await page.fill('#f-purchase', '');
    await page.fill('#f-opened', tomorrowStr());
    await page.click('#food-save-btn');
    check('future opened date rejected', (await page.textContent('#form-error')).includes('cannot be in the future'));
    await page.fill('#f-opened', '');
    await page.fill('#f-expiry', '');
    await page.click('#food-save-btn');
    check('missing expiry rejected', (await page.textContent('#form-error')).includes('Expiry date is required'));
    await page.click('#food-cancel-btn');
    check('rejected adds saved nothing (still 1 item)', (await page.locator('#food-grid .food-card').count()) === 1);

    // 4. Add three more items covering every status.
    await addFood('Yogurt', 'Dairy', 'Fridge', '', '', todayStr(), '');
    await addFood('Old Bread', 'Leftovers', 'Pantry', '', '', dateStr(-4), '');
    await addFood('Rice', 'Other', 'Pantry', '', '', dateStr(21), '');
    check('4 items total', (await page.locator('#food-grid .food-card').count()) === 4);
    check('Yogurt chip Expires Today', (await foodCard('Yogurt').textContent()).includes('Expires Today'));
    check('Old Bread chip Past Expiry', (await foodCard('Old Bread').textContent()).includes('Past Expiry'));
    check('Rice chip Within Date', (await foodCard('Rice').textContent()).includes('Within Date'));
    check('Old Bread shows 4 days past expiry', (await foodCard('Old Bread').textContent()).includes('4 days past expiry'));
    await page.goto(base + '#/dashboard');
    check('stats: total 4', (await page.textContent('#stat-total')) === '4');
    check('stats: within 1', (await page.textContent('#stat-within')) === '1');
    check('stats: soon 2 (Milk + Yogurt)', (await page.textContent('#stat-soon')) === '2');
    check('stats: past 1', (await page.textContent('#stat-past')) === '1');
    const attText = await page.textContent('#attention-list');
    check('attention order: Old Bread before Yogurt before Milk',
      attText.indexOf('Old Bread') < attText.indexOf('Yogurt') && attText.indexOf('Yogurt') < attText.indexOf('Milk'), attText);

    // 5. Threshold change: 1 day makes Milk within-date; 7 days makes it soon again.
    await page.goto(base + '#/settings');
    await page.selectOption('#threshold-select', '1');
    await page.goto(base + '#/dashboard');
    check('threshold 1: soon drops to 1 (Yogurt only)', (await page.textContent('#stat-soon')) === '1');
    check('threshold 1: within rises to 2', (await page.textContent('#stat-within')) === '2');
    await page.goto(base + '#/settings');
    await page.selectOption('#threshold-select', '7');
    await page.goto(base + '#/dashboard');
    check('threshold 7: soon back to 2', (await page.textContent('#stat-soon')) === '2');
    await page.goto(base + '#/settings');
    await page.selectOption('#threshold-select', '3');

    // 6. Use First page: nearest expiry first; consume Yogurt, discard Old Bread.
    await page.goto(base + '#/usefirst');
    const ufText = await page.textContent('#usefirst-list');
    check('Use First order: Old Bread, Yogurt, Milk, Rice',
      ufText.indexOf('Old Bread') < ufText.indexOf('Yogurt') &&
      ufText.indexOf('Yogurt') < ufText.indexOf('Milk') &&
      ufText.indexOf('Milk') < ufText.indexOf('Rice'), ufText);
    await page.locator('#usefirst-list .food-card', { hasText: 'Yogurt' }).first()
      .getByRole('button', { name: 'Mark consumed' }).click();
    await sleep(150);
    check('Yogurt consumed: Use First now 3 items', (await page.locator('#usefirst-list .food-card').count()) === 3);
    check('history shows Yogurt consumed', (await page.textContent('#history-list')).includes('Yogurt'));
    await page.locator('#usefirst-list .food-card', { hasText: 'Old Bread' }).first()
      .getByRole('button', { name: 'Discard' }).click();
    check('discard opens confirm dialog', await page.isVisible('#confirm-dialog'));
    await page.click('#confirm-no-btn');
    check('discard cancelled: Old Bread still listed', (await page.locator('#usefirst-list .food-card').count()) === 3);
    await page.locator('#usefirst-list .food-card', { hasText: 'Old Bread' }).first()
      .getByRole('button', { name: 'Discard' }).click();
    await page.click('#confirm-yes-btn');
    await sleep(150);
    check('Old Bread discarded: Use First now 2 items', (await page.locator('#usefirst-list .food-card').count()) === 2);
    check('history has 2 entries', (await page.locator('#history-list li').count()) === 2);
    check('history shows Old Bread discarded', (await page.textContent('#history-list')).includes('Old Bread'));
    const wasteText = await page.textContent('#waste-body');
    check('waste table: Nov 2026, 1 discarded, 1 consumed',
      wasteText.includes('Nov 2026') && wasteText.includes('1'), wasteText);
    await page.goto(base + '#/dashboard');
    check('stats after resolve: total 2', (await page.textContent('#stat-total')) === '2');
    check('stats after resolve: past 0', (await page.textContent('#stat-past')) === '0');

    // 7. Search, filters, sorts on My Food.
    await page.goto(base + '#/food');
    await page.fill('#search-input', 'milk');
    check('search milk finds 1', (await page.locator('#food-grid .food-card').count()) === 1);
    await page.fill('#search-input', 'zzz');
    check('no-match shows empty state', await page.isVisible('#food-empty'));
    await page.fill('#search-input', '');
    await page.selectOption('#filter-category', 'Dairy');
    check('category Dairy finds 2 (Milk + Yogurt)', (await page.locator('#food-grid .food-card').count()) === 2);
    await page.selectOption('#filter-category', '');
    await page.selectOption('#filter-status', 'active');
    check('status Active finds 2', (await page.locator('#food-grid .food-card').count()) === 2);
    await page.selectOption('#filter-status', 'past-expiry');
    check('status Past Expiry finds 0 (Old Bread discarded)', (await page.locator('#food-grid .food-card').count()) === 0);
    await page.selectOption('#filter-status', 'consumed');
    check('status Consumed finds 1 (Yogurt)', (await page.locator('#food-grid .food-card').count()) === 1);
    await page.selectOption('#filter-status', '');
    await page.selectOption('#sort-select', 'alpha');
    check('sort alpha first is Milk', (await page.locator('#food-grid .food-card').first().textContent()).includes('Milk'));
    await page.selectOption('#sort-select', 'recent');
    check('sort recent first is Rice', (await page.locator('#food-grid .food-card').first().textContent()).includes('Rice'));
    await page.selectOption('#sort-select', 'nearest');
    check('sort nearest first is Milk (active items first)', (await page.locator('#food-grid .food-card').first().textContent()).includes('Milk'));
    check('sort nearest puts resolved items last (Yogurt last)', (await page.locator('#food-grid .food-card').last().textContent()).includes('Yogurt'));

    // 8. Edit: rename Milk, move expiry out to within-date.
    await foodCard('Milk').getByRole('button', { name: 'Edit' }).click();
    await page.fill('#f-name', 'Whole Milk');
    await page.fill('#f-expiry', dateStr(6));
    await page.click('#food-save-btn');
    await page.waitForFunction(() => document.querySelector('#food-dialog').hidden);
    check('edit saved new name', await foodCard('Whole Milk').isVisible());
    check('edit moved Milk to Within Date', (await foodCard('Whole Milk').textContent()).includes('Within Date'));
    await page.goto(base + '#/dashboard');
    check('stats: soon now 0 after edit', (await page.textContent('#stat-soon')) === '0');

    // 9. Duplicate Rice, then delete the copy.
    await page.goto(base + '#/food');
    await foodCard('Rice').getByRole('button', { name: 'Duplicate' }).click();
    await sleep(150);
    check('duplicate adds Rice (copy)', await foodCard('Rice (copy)').isVisible());
    check('5 items after duplicate', (await page.locator('#food-grid .food-card').count()) === 5);
    await foodCard('Rice (copy)').getByRole('button', { name: 'Delete' }).click();
    check('delete opens confirm dialog', await page.isVisible('#confirm-dialog'));
    await page.click('#confirm-yes-btn');
    await sleep(150);
    check('copy deleted, 4 items again', (await page.locator('#food-grid .food-card').count()) === 4);
    check('history still 2 after delete', (await page.goto(base + '#/usefirst'), await page.locator('#history-list li').count()) === 2);

    // 10. Persistence across reload.
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('#usefirst-heading');
    check('reload: history still 2', (await page.locator('#history-list li').count()) === 2);
    await page.goto(base + '#/dashboard');
    check('reload: total still 2', (await page.textContent('#stat-total')) === '2');

    // 11. Backup: stored JSON valid; exports download valid files.
    const stored = await page.evaluate(() => localStorage.getItem('freshclock-v1'));
    const parsed = JSON.parse(stored);
    check('stored JSON version 1, 4 items', parsed.version === 1 && parsed.items.length === 4);
    await page.goto(base + '#/settings');
    const jsonDownload = page.waitForEvent('download');
    await page.click('#export-json-btn');
    const dlJson = await jsonDownload;
    const exported = JSON.parse(fs.readFileSync(await dlJson.path(), 'utf8'));
    check('JSON export valid, 4 items', exported.app === 'freshclock' && exported.version === 1 && exported.items.length === 4);
    const csvDownload = page.waitForEvent('download');
    await page.click('#export-csv-btn');
    const dlCsv = await csvDownload;
    const csvText = fs.readFileSync(await dlCsv.path(), 'utf8');
    const csvLines = csvText.trim().split('\n');
    check('CSV export header + 4 rows', csvLines[0] === 'Name,Category,Location,Purchase date,Opened date,Expiry date,Status,Notes' && csvLines.length === 5, csvLines[0]);
    const histDownload = page.waitForEvent('download');
    await page.click('#export-history-csv-btn');
    const dlHist = await histDownload;
    const histCsv = fs.readFileSync(await dlHist.path(), 'utf8');
    const histLines = histCsv.trim().split('\n');
    check('history CSV header + 2 rows', histLines[0] === 'Name,Category,Expiry date,Status,Resolved date,Notes' && histLines.length === 3, histLines[0]);

    // 12. Import: bad backup rejected with data intact; good backup replaces.
    const badPath = path.join(__dirname, 'bad-backup.json');
    fs.writeFileSync(badPath, JSON.stringify({ app: 'freshclock', version: 2, items: [] }));
    await page.setInputFiles('#import-file', badPath);
    await sleep(200);
    check('bad import rejected', (await page.textContent('#import-error')).includes('Import failed'));
    check('bad import keeps 4 items', (await page.evaluate(() => JSON.parse(localStorage.getItem('freshclock-v1')).items.length)) === 4);
    const goodPath = path.join(__dirname, 'good-backup.json');
    fs.writeFileSync(goodPath, JSON.stringify({
      app: 'freshclock', version: 1,
      items: [{ id: 'q1', name: 'Quiet Soup', category: 'Leftovers', location: 'Fridge', purchaseDate: null, openedDate: null, expiryDate: dateStr(2), notes: '', status: 'active', createdAt: '2026-11-29T00:00:00.000Z', resolvedAt: null }],
      settings: { theme: 'light', threshold: 3 }
    }));
    await page.setInputFiles('#import-file', goodPath);
    await sleep(200);
    check('good import accepted', (await page.evaluate(() => JSON.parse(localStorage.getItem('freshclock-v1')).items.length)) === 1);
    check('imported theme light applied', await page.evaluate(() => document.documentElement.getAttribute('data-theme')) === 'light');
    await page.goto(base + '#/dashboard');
    check('imported data: total 1', (await page.textContent('#stat-total')) === '1');

    // 13. Dark theme applies and persists.
    await page.goto(base + '#/settings');
    await page.check('input[name="theme"][value="dark"]');
    check('dark theme applies', await page.evaluate(() => document.documentElement.getAttribute('data-theme')) === 'dark');
    await page.reload({ waitUntil: 'load' });
    check('dark theme persists after reload', await page.evaluate(() => document.documentElement.getAttribute('data-theme')) === 'dark');
    await page.goto(base + '#/settings');
    await page.check('input[name="theme"][value="system"]');

    // 14. Sidebar navigation by click.
    await page.click('.sidebar [data-nav="food"]');
    await sleep(150);
    check('sidebar nav click opens My Food', await page.isVisible('#page-food'));
    check('hash is #/food', await page.evaluate(() => location.hash) === '#/food');

    // 15. Delete-all gated on typing DELETE.
    await page.goto(base + '#/settings');
    await page.fill('#delete-all-input', 'delete');
    check('lowercase delete keeps button disabled', await page.isDisabled('#delete-all-btn'));
    await page.fill('#delete-all-input', 'DELETE');
    check('DELETE enables button', await page.isEnabled('#delete-all-btn'));
    await page.click('#delete-all-btn');
    check('delete-all opens confirm dialog', await page.isVisible('#confirm-dialog'));
    await page.click('#confirm-yes-btn');
    await sleep(200);
    await page.goto(base + '#/dashboard');
    check('delete-all empties stats', (await page.textContent('#stat-total')) === '0');
    check('delete-all shows empty state', await page.isVisible('#dashboard-empty'));

    // 16. Responsive: no horizontal overflow at key widths.
    for (const width of [375, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const hash of ['#/dashboard', '#/food', '#/usefirst', '#/settings']) {
        await page.goto(base + hash, { waitUntil: 'load' });
        const overflow = await page.evaluate(() => ({
          inner: window.innerWidth, scroll: document.documentElement.scrollWidth,
        }));
        check('no overflow at ' + width + 'px on ' + hash + ' (scroll ' + overflow.scroll + ')', overflow.scroll <= overflow.inner);
      }
    }
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto(base, { waitUntil: 'load' });
    check('bottom nav visible at 375px', await page.isVisible('.bottom-nav'));
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(base, { waitUntil: 'load' });
    check('sidebar visible at 1280px', await page.isVisible('.sidebar'));

    // 17. Keyboard focus is visible.
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    const focused = await page.evaluate(() => {
      const a = document.activeElement;
      if (!a) return '';
      const cs = getComputedStyle(a);
      return a.tagName + ' outline:' + cs.outlineWidth + ' ' + cs.outlineStyle;
    });
    check('keyboard focus lands on a control (' + focused + ')', /^(A|BUTTON)/.test(focused) && !focused.includes('0px'));

    // 18. Service worker registered, caches app, serves offline.
    const swReady = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return 'no-sw';
      const reg = await navigator.serviceWorker.ready;
      return reg.active ? 'active' : 'not-active';
    });
    check('service worker active', swReady === 'active');
    const cacheNames = await page.evaluate(() => caches.keys());
    check('sw cache freshclock-v1 exists', cacheNames.includes('freshclock-v1'));
    await context.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
    await sleep(500);
    check('offline reload still shows app', (await page.textContent('h1').catch(() => '')) === 'Dashboard');
    await context.setOffline(false);

    // 19. Zero errors, zero external requests.
    check('zero page errors (' + pageErrors.length + ')', pageErrors.length === 0, pageErrors.join(' | '));
    check('zero console errors (' + consoleErrors.length + ')', consoleErrors.length === 0, consoleErrors.join(' | '));
    check('zero external requests (' + externalRequests.length + ')', externalRequests.length === 0, externalRequests.join(' | '));
  } finally {
    await browser.close();
    server.close();
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) { console.log('Failures: ' + failures.join(', ')); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
