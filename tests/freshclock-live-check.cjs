// Live-site check for FreshClock on GitHub Pages (Playwright, headless Firefox).
// Verifies a fresh visitor starts empty, then exercises food creation, expiry
// status, persistence and offline use on the live site.
// Run: NODE_PATH=<test-tools node_modules> node tests/freshclock-live-check.cjs
// Exits non-zero if any check fails. Note: this VM's Firefox does not trust the
// GitHub Pages cert chain, so the check runs with ignoreHTTPSErrors; curl 200s
// were verified separately.
const { firefox } = require('playwright-core');

const LIVE = 'https://adilmhr1262.github.io/freshclock/';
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
  const browser = await firefox.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ignoreHTTPSErrors: true });
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const externalRequests = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('request', (r) => { if (!r.url().startsWith(LIVE)) externalRequests.push(r.url()); });
  try {
    await page.goto(LIVE, { waitUntil: 'load' });
    await page.waitForSelector('#dashboard-heading');

    check('live: fresh visitor total 0', (await page.textContent('#stat-total')) === '0');
    check('live: fresh visitor empty state', await page.isVisible('#dashboard-empty'));

    // Create a food item live: expires in 2 days -> Expiring Soon.
    await page.click('#empty-add-btn');
    await page.fill('#f-name', 'Live Milk');
    await page.selectOption('#f-category', 'Dairy');
    await page.selectOption('#f-location', 'Fridge');
    await page.fill('#f-expiry', dateStr(2));
    await page.click('#food-save-btn');
    await page.waitForFunction(() => document.querySelector('#food-dialog').hidden);
    await page.goto(LIVE + '#/food');
    const card = page.locator('#food-grid .food-card', { hasText: 'Live Milk' });
    check('live: food card visible', await card.isVisible());
    const cardText = await card.textContent();
    check('live: card shows Expiring Soon', cardText.includes('Expiring Soon'));
    check('live: card shows 2 days left', cardText.includes('2 days left'));
    await page.goto(LIVE);
    check('live: dashboard total 1', (await page.textContent('#stat-total')) === '1');
    check('live: dashboard soon 1', (await page.textContent('#stat-soon')) === '1');
    check('live: attention lists Live Milk', (await page.textContent('#attention-list')).includes('Live Milk'));

    // Mark consumed live, history kept.
    await page.goto(LIVE + '#/usefirst');
    await page.locator('#usefirst-list .food-card', { hasText: 'Live Milk' }).getByRole('button', { name: 'Mark consumed' }).click();
    await sleep(150);
    check('live: history shows Live Milk consumed', (await page.textContent('#history-list')).includes('Live Milk'));
    await page.goto(LIVE);
    check('live: dashboard total 0 after consume', (await page.textContent('#stat-total')) === '0');

    // Persistence after reload.
    await page.reload({ waitUntil: 'load' });
    await page.goto(LIVE + '#/usefirst');
    check('live: history kept after reload', (await page.textContent('#history-list')).includes('Live Milk'));

    // Service worker controls the live page (after a reload, when it claims);
    // offline reload keeps data.
    await page.reload({ waitUntil: 'load' });
    await sleep(300);
    const swState = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return 'no-sw';
      await navigator.serviceWorker.ready;
      return navigator.serviceWorker.controller ? 'controlled' : 'registered-not-controlling';
    });
    check('live: service worker controls page', swState === 'controlled', swState);
    await context.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
    await sleep(600);
    check('live: offline reload shows app', (await page.textContent('h1').catch(() => '')) === 'Dashboard');
    await page.goto(LIVE + '#/usefirst', { waitUntil: 'domcontentloaded' }).catch(() => {});
    await sleep(300);
    check('live: offline reload keeps history', (await page.textContent('#history-list')).includes('Live Milk'));
    await context.setOffline(false);

    // 375px: no overflow, bottom nav visible.
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto(LIVE, { waitUntil: 'load' });
    const overflow = await page.evaluate(() => ({ inner: window.innerWidth, scroll: document.documentElement.scrollWidth }));
    check('live: no overflow at 375px', overflow.scroll <= overflow.inner, JSON.stringify(overflow));
    check('live: bottom nav visible at 375px', await page.isVisible('.bottom-nav'));

    check('live: zero page errors (' + pageErrors.length + ')', pageErrors.length === 0, pageErrors.join(' | '));
    check('live: zero console errors (' + consoleErrors.length + ')', consoleErrors.length === 0, consoleErrors.join(' | '));
    check('live: zero external requests (' + externalRequests.length + ')', externalRequests.length === 0, externalRequests.join(' | '));
  } finally {
    await browser.close();
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) { console.log('Failures: ' + failures.join(', ')); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
