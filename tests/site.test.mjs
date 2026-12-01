import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DOCS_DIR = path.join(__dirname, '..', 'docs');
const SUBPATH = '/piniriyong-app';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function startSubpathServer() {
  const badRequests = [];
  const server = http.createServer((req, res) => {
    const urlObj = new URL(req.url, 'http://127.0.0.1');
    const pathname = decodeURIComponent(urlObj.pathname);

    if (pathname === '/favicon.ico') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (pathname === SUBPATH) {
      res.writeHead(301, { Location: `${SUBPATH}/` });
      res.end();
      return;
    }

    if (!pathname.startsWith(`${SUBPATH}/`)) {
      badRequests.push({ url: pathname, status: 404, reason: 'outside-subpath' });
      res.writeHead(404);
      res.end('Outside subpath');
      return;
    }

    const rel = pathname.slice(`${SUBPATH}/`.length) || 'index.html';
    const filePath = path.resolve(DOCS_DIR, rel);
    if (!filePath.startsWith(DOCS_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      badRequests.push({ url: pathname, status: 404, reason: 'missing-file' });
      res.writeHead(404);
      res.end('Not found');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    fs.createReadStream(filePath).pipe(res);
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${port}${SUBPATH}/`,
        badRequests,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

async function launchBrowser() {
  try {
    return await chromium.launch({ channel: 'msedge', headless: true });
  } catch {
    return await chromium.launch({ headless: true });
  }
}

test('PWA end-to-end under /piniriyong-app/: tracking, deduplication, difficulty, reports, backup, mobile & offline SW', async (t) => {
  const srv = await startSubpathServer();
  const browser = await launchBrowser();

  t.after(async () => {
    await browser.close();
    await srv.close();
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 860 },
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  const externalRequests = [];
  let offlineModeActive = false;
  const failedRequests = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('request', (req) => {
    const u = new URL(req.url());
    if (u.protocol.startsWith('http') && u.hostname !== '127.0.0.1') {
      externalRequests.push(req.url());
    }
  });
  page.on('requestfailed', (req) => {
    if (!offlineModeActive) failedRequests.push(`${req.url()} (${req.failure()?.errorText})`);
  });

  await page.goto(srv.baseUrl, { waitUntil: 'networkidle' });

  // Verify initial catalog scopes & 7 scene groups rendered
  await page.waitForSelector('#card-pini_01');
  const scopeCounts = await page.locator('#practice-scope-tabs .scope-pill-count').allTextContents();
  assert.deepEqual(scopeCounts, ['160', '50', '141', '0']);
  assert.equal(await page.locator('[data-scene-section]').count(), 7);

  // Track pini_12 (净面): +1, mantra +7, -1 -> 7, then custom modal -> 21
  const card12 = page.locator('#card-pini_12');
  await card12.locator('[data-action="delta"][data-delta="1"]').click();
  await card12.locator('[data-action="delta"][data-delta="7"]').click();
  await card12.locator('[data-action="delta"][data-delta="-1"]').click();
  assert.match(await card12.locator('.count-pill-btn').textContent(), /^7\s*遍$/);

  await card12.locator('[data-action="open-custom"]').first().click();
  await page.waitForSelector('#custom-count-modal:not([hidden])');
  await page.locator('#custom-preset-chips [data-preset="21"]').click();
  assert.match(await card12.locator('.count-pill-btn').textContent(), /^21\s*遍$/);

  // Also log pini_01 (+3) and pini_27 (+2) for rich visual state
  await page.locator('#card-pini_01 [data-action="delta"][data-delta="1"]').click();
  await page.locator('#card-pini_03 [data-action="delta"][data-delta="3"]').click();

  // Verify cross-scope zero double counting in 华严净行品 (141): jx_046 === 21 遍
  await page.locator('[data-scope-select="JINGXING_141"]').click();
  await page.waitForSelector('#card-jx_046');
  assert.match(await page.locator('#card-jx_046 .count-pill-btn').textContent(), /^21\s*遍$/);
  assert.equal(await page.locator('#daily-unique-text').textContent(), '2 / 141 项');

  // Switch back to 全部去重 (160), override pini_12 difficulty to HARD, favorite it
  await page.locator('[data-scope-select="UNIFIED_160"]').click();
  await page.waitForSelector('#card-pini_12');
  await page.locator('#card-pini_12 [data-action="toggle-fav"]').click();
  await page.locator('#card-pini_12 [data-action="toggle-detail"]').click();
  await page.locator('#card-pini_12 [data-action="set-difficulty"][data-difficulty="HARD"]').click();
  assert.match(await page.locator('#card-pini_12 .diff-badge').textContent(), /困难 · 自定/);

  // Verify live difficulty & status filter chip counts before filtering
  assert.deepEqual(
    await page.locator('#difficulty-filter-row .filter-chip-count').allTextContents(),
    ['160', '56', '75', '29']
  );
  assert.deepEqual(
    await page.locator('#completion-filter-row .filter-chip-count').allTextContents(),
    ['160', '3', '157']
  );

  // Regression check: selecting 简单 / 中等 / 困难 refreshes scope pills, scene bar, section header, status chips & top banner
  await page.locator('[data-diff-filter="SIMPLE"]').click();
  assert.deepEqual(
    await page.locator('#practice-scope-tabs .scope-pill-count').allTextContents(),
    ['56', '21', '59', '0']
  );
  assert.match(await page.locator('#daily-scope-caption').textContent(), /（简单）/);
  assert.equal(await page.locator('#daily-unique-text').textContent(), '2 / 56 项');
  assert.equal(await page.locator('#daily-reps-text').textContent(), '共 4 遍');
  assert.equal(await page.locator('[data-scene-filter="ALL"] .scene-chip-tally').textContent(), '2/56');
  assert.equal(await page.locator('[data-scene-filter="morning_dress"] .scene-chip-tally').textContent(), '2/4');
  assert.equal(await page.locator('[data-scene-filter="wash_toilet"] .scene-chip-tally').textContent(), '0/5');
  assert.equal(
    await page.locator('#scene-morning_dress .scene-progress-pill').textContent(),
    '已修 2 / 4 项 · 共 4 遍'
  );
  assert.equal(await page.locator('#scene-morning_dress .practice-card').count(), 4);
  assert.deepEqual(
    await page.locator('#completion-filter-row .filter-chip-count').allTextContents(),
    ['56', '2', '54']
  );

  const screenshotDir = process.env.SCREENSHOT_DIR;
  if (screenshotDir && fs.existsSync(screenshotDir)) {
    await page.evaluate(() => {
      document.getElementById('toast-banner').hidden = true;
      window.scrollTo(0, 0);
    });
    await page.screenshot({
      path: path.join(screenshotDir, 'piniriyong-filter-simple.png'),
      fullPage: false,
    });
  }

  await page.locator('[data-diff-filter="MEDIUM"]').click();
  assert.deepEqual(
    await page.locator('#practice-scope-tabs .scope-pill-count').allTextContents(),
    ['75', '15', '65', '0']
  );
  assert.equal(await page.locator('#daily-unique-text').textContent(), '0 / 75 项');
  assert.equal(await page.locator('[data-scene-filter="morning_dress"] .scene-chip-tally').textContent(), '0/2');
  assert.equal(
    await page.locator('#scene-morning_dress .scene-progress-pill').textContent(),
    '已修 0 / 2 项 · 共 0 遍'
  );

  await page.locator('[data-diff-filter="HARD"]').click();
  assert.deepEqual(
    await page.locator('#practice-scope-tabs .scope-pill-count').allTextContents(),
    ['29', '14', '17', '1']
  );
  assert.equal(await page.locator('#daily-unique-text').textContent(), '1 / 29 项');
  assert.equal(await page.locator('#daily-reps-text').textContent(), '共 21 遍');
  assert.equal(
    await page.locator('#scene-wash_toilet .scene-progress-pill').textContent(),
    '已修 1 / 1 项 · 共 21 遍'
  );

  // Combine scene filter (晨起著衣) + 困难
  await page.locator('[data-scene-filter="morning_dress"]').click();
  assert.match(await page.locator('#daily-scope-caption').textContent(), /（困难 · 晨起著衣）/);
  assert.equal(await page.locator('#daily-unique-text').textContent(), '0 / 4 项');
  assert.deepEqual(
    await page.locator('#difficulty-filter-row .filter-chip-count').allTextContents(),
    ['10', '4', '2', '4']
  );

  // Reset filters back to ALL
  await page.locator('#reset-filters-btn').click();
  assert.deepEqual(
    await page.locator('#practice-scope-tabs .scope-pill-count').allTextContents(),
    ['160', '50', '141', '1']
  );
  assert.equal(await page.locator('#daily-unique-text').textContent(), '3 / 160 项');

  if (screenshotDir && fs.existsSync(screenshotDir)) {
    await page.locator('#card-pini_01 [data-action="toggle-detail"]').click();
    await page.evaluate(() => {
      document.getElementById('toast-banner').hidden = true;
      window.scrollTo(0, 0);
    });
    await page.screenshot({
      path: path.join(screenshotDir, 'piniriyong-daily-practice.png'),
      fullPage: false,
    });
  }

  // Switch to Reporting & Analytics tab (近7天 / 近30天 / 近一年)
  await page.locator('#tab-btn-report').click();
  await page.waitForSelector('#report-kpi-grid .kpi-card');
  assert.equal(await page.locator('#trend-chart-root .bar-col').count(), 7);
  assert.equal(await page.locator('#heatmap-grid .hm-cell').count(), 30);

  // Verify custom HARD difficulty propagated to Difficulty breakdown (21 遍)
  const hardBreakdownText = await page.locator('[data-jump-difficulty="HARD"]').textContent();
  assert.match(hardBreakdownText, /已修 1\//);
  assert.match(hardBreakdownText, /共 21 遍/);

  await page.locator('[data-window="DAYS_30"]').click();
  assert.equal(await page.locator('#trend-chart-root .bar-col').count(), 30);

  await page.locator('[data-window="YEAR_365"]').click();
  assert.equal(await page.locator('#trend-chart-root .bar-col').count(), 12);

  await page.locator('[data-window="DAYS_7"]').click();
  if (screenshotDir && fs.existsSync(screenshotDir)) {
    await page.evaluate(() => {
      document.getElementById('toast-banner').hidden = true;
      window.scrollTo(0, 0);
    });
    await page.screenshot({
      path: path.join(screenshotDir, 'piniriyong-analytics-report.png'),
      fullPage: false,
    });
  }

  // Switch to Backup tab: test JSON copy/export & replace/merge import round-trip
  await page.locator('#tab-btn-backup').click();
  await page.waitForSelector('#backup-summary-box');
  const exportedJson = await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('piniriyong.state.v1'));
    return JSON.stringify({
      schema: 'pini_riyong_backup_v1',
      exportedAtDate: raw.selectedDate,
      dailyLogs: [{ date: raw.selectedDate, trackingId: 'pini_01', count: 9 }],
      preferences: [{ trackingId: 'pini_01', customDifficulty: 'MEDIUM', isFavorite: true }],
    });
  });

  await page.locator('input[name="import-mode"][value="replace"]').check();
  await page.locator('.paste-backup-details summary').click();
  await page.locator('#import-json-textarea').fill(exportedJson);
  await page.locator('#btn-import-text').click();
  assert.match(await page.locator('#backup-feedback').textContent(), /导入成功/);

  await page.locator('#tab-btn-practice').click();
  assert.equal(await page.locator('#daily-unique-text').textContent(), '1 / 160 项');
  assert.equal(await page.locator('#daily-reps-text').textContent(), '共 9 遍');

  // Responsive portrait (390x844) & short-height landscape (844x390) + Focused Sutra Folio
  await page.setViewportSize({ width: 390, height: 844 });
  const overflowPortrait = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth
  );
  assert.equal(overflowPortrait, false, 'No horizontal overflow on 390x844 portrait');

  await page.locator('#card-pini_01 [data-action="open-focus"]').click();
  await page.waitForSelector('#focus-folio-modal:not([hidden])');
  await page.setViewportSize({ width: 844, height: 390 });
  const focusFitsLandscape = await page.evaluate(() => {
    const bottom = document.querySelector('.focus-bottombar').getBoundingClientRect();
    return bottom.bottom <= window.innerHeight + 1;
  });
  assert.equal(focusFitsLandscape, true, 'Focus folio fits short-height 844x390 landscape');
  await page.locator('#focus-close-btn').click();

  // Wait for Service Worker cache readiness, then reload completely offline
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.waitForFunction(
    async () => {
      const reg = await navigator.serviceWorker?.getRegistration();
      if (!reg?.active) return false;
      return new Promise((resolve) => {
        const ch = new MessageChannel();
        ch.port1.onmessage = (e) => resolve(Boolean(e.data?.ready));
        reg.active.postMessage({ type: 'status' }, [ch.port2]);
      });
    },
    { timeout: 10000 }
  );

  offlineModeActive = true;
  await context.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#card-pini_01');
  assert.equal(await page.locator('#daily-reps-text').textContent(), '共 9 遍');
  await context.setOffline(false);
  offlineModeActive = false;

  assert.deepEqual(srv.badRequests, [], 'Zero 404 or leaked root path requests');
  assert.deepEqual(externalRequests, [], 'Zero external third-party network calls');
  assert.deepEqual(failedRequests, [], 'Zero failed network requests');
  assert.deepEqual(consoleErrors, [], 'Zero console.error messages');
  assert.deepEqual(pageErrors, [], 'Zero uncaught page errors');
});
