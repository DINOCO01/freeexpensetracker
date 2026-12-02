import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';

const PORT = 4536;
const CDP_PORT = 9239;
const DIST_DIR = path.resolve('dist');
const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json'
};

const server = http.createServer((req, res) => {
  let reqPath = req.url.split('?')[0];
  if (reqPath.endsWith('/')) reqPath += 'index.html';
  const cleanPath = reqPath.replace(/^\/+/, '');
  const filePath = path.join(DIST_DIR, cleanPath);
  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME_MAP[ext] || 'application/octet-stream' });
    res.end(fs.readFileSync(filePath));
  } else {
    res.writeHead(404);
    res.end('Not Found');
  }
});

await new Promise((resolve) => server.listen(PORT, resolve));

const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-debt-p3-'));
const edge = spawn(
  EDGE_PATH,
  [
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${userDataDir}`,
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    'about:blank'
  ],
  { stdio: 'ignore' }
);

let ws;
for (let i = 0; i < 40; i++) {
  try {
    const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
    const targets = await res.json();
    const page = targets.find((t) => t.type === 'page');
    if (page?.webSocketDebuggerUrl) {
      ws = new WebSocket(page.webSocketDebuggerUrl);
      await new Promise((r) => ws.addEventListener('open', r, { once: true }));
      break;
    }
  } catch {}
  await new Promise((r) => setTimeout(r, 250));
}

let msgId = 1;
const pending = new Map();
const events = [];
const requestedUrls = [];
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message));
    else resolve(msg.result);
  } else if (msg.method) {
    events.push(msg);
    if (msg.method === 'Network.requestWillBeSent') {
      requestedUrls.push(msg.params.request.url);
    }
  }
});

function cdp(method, params = {}) {
  const id = msgId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evalJs(expression) {
  const res = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (res.exceptionDetails) {
    throw new Error(res.exceptionDetails.text + ': ' + JSON.stringify(res.exceptionDetails.exception));
  }
  return res.result?.value;
}

async function navigateAndLoad(url) {
  events.length = 0;
  await cdp('Page.navigate', { url });
  await new Promise((resolve) => {
    const check = () => {
      if (events.some((e) => e.method === 'Page.loadEventFired')) resolve();
      else setTimeout(check, 50);
    };
    check();
  });
  await new Promise((r) => setTimeout(r, 300));
}

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) {
    console.log(`  ✅ PASS: ${name}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL: ${name} ${detail}`);
    failed++;
  }
}

try {
  await cdp('Page.enable');
  await cdp('Network.enable');
  await cdp('Runtime.enable');
  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false
  });

  console.log('=== PHASE 3 DEBT SCHEDULE & COMPARISON TESTS ===\n');

  await navigateAndLoad(`http://localhost:${PORT}/`);
  await evalJs(`(() => {
    localStorage.clear();
    localStorage.setItem('fet_currency_v4', 'USD');
    localStorage.setItem('fet_income_v4', '8000');
    localStorage.setItem('fet_debt_extra_v4', '100');
    localStorage.setItem('fet_debts_v4', JSON.stringify([
      {
        id: 'd1',
        name: 'Card A',
        originalPrincipal: 2000,
        currentOutstandingPrincipal: 2000,
        balance: 2000,
        interestRate: 24,
        rate: 24,
        monthlyEMI: 100,
        minimum: 100,
        paymentHistory: [],
        active: true,
        paidOff: false
      },
      {
        id: 'd2',
        name: 'Loan B',
        originalPrincipal: 8000,
        currentOutstandingPrincipal: 8000,
        balance: 8000,
        interestRate: 10,
        rate: 10,
        monthlyEMI: 200,
        minimum: 200,
        paymentHistory: [],
        active: true,
        paidOff: false
      }
    ]));
  })()`);
  await navigateAndLoad(`http://localhost:${PORT}/?tab=debt`);

  // 1. Collapsed by default
  const initialPanelHidden = await evalJs(`document.getElementById('debt-schedule-panel')?.classList.contains('hidden')`);
  const pillText = await evalJs(`document.getElementById('debt-schedule-pill')?.textContent?.trim()`);
  check('1. Schedule panel is collapsed by default & shows month count pill', initialPanelHidden === true && /\d+ months/.test(pillText), pillText);

  // 2. Expand schedule panel -> renders strategy comparison + 24 paginated months
  await evalJs(`document.getElementById('btn-toggle-debt-schedule').click()`);
  const expandedInfo = await evalJs(`({
    panelHidden: document.getElementById('debt-schedule-panel')?.classList.contains('hidden'),
    compCards: document.querySelectorAll('#debt-strategy-comparison > div').length,
    compText: document.getElementById('debt-strategy-comparison')?.textContent || '',
    monthRows: document.querySelectorAll('#debt-schedule-list [data-schedule-month]').length,
    loadMoreHidden: document.getElementById('debt-schedule-load-more-wrap')?.classList.contains('hidden')
  })`);
  check('2. Expanding renders 3 strategy comparison cards (Avalanche, Snowball, FOIR)', expandedInfo.panelHidden === false && expandedInfo.compCards === 3 && expandedInfo.compText.includes('Avalanche') && expandedInfo.compText.includes('Snowball') && expandedInfo.compText.includes('FOIR'), JSON.stringify(expandedInfo));
  check('3. Schedule paginates to 24 initial months with Load More visible', expandedInfo.monthRows === 24 && expandedInfo.loadMoreHidden === false, JSON.stringify(expandedInfo));

  // 4. Click Load More Months -> loads remaining months
  await evalJs(`document.getElementById('btn-load-more-schedule').click()`);
  const afterLoadMore = await evalJs(`document.querySelectorAll('#debt-schedule-list [data-schedule-month]').length`);
  check('4. Load More Months expands remaining schedule rows (>24)', afterLoadMore > 24, `rows=${afterLoadMore}`);

  // 5. Expand Month 1 -> shows per-debt breakdown (APR, Interest, Alloc, Rem, Est. Payoff)
  await evalJs(`document.querySelector('#debt-schedule-list [data-schedule-month="1"]').click()`);
  const m1Breakdown = await evalJs(`(() => {
    const btn = document.querySelector('#debt-schedule-list [data-schedule-month="1"]');
    const detail = btn?.nextElementSibling;
    return {
      hidden: detail?.classList.contains('hidden'),
      text: detail?.textContent || ''
    };
  })()`);
  check('5. Tapping Month 1 reveals per-debt breakdown', m1Breakdown.hidden === false && m1Breakdown.text.includes('Card A') && m1Breakdown.text.includes('24% APR') && m1Breakdown.text.includes('Est. Payoff:'), m1Breakdown.text);

  // 6. Strategy persistence across reload
  await evalJs(`document.getElementById('btn-strat-snowball').click()`);
  await navigateAndLoad(`http://localhost:${PORT}/?tab=debt`);
  const persistedStrat = await evalJs(`({
    stored: localStorage.getItem('fet_debt_strategy_v4'),
    snowSelected: document.getElementById('btn-strat-snowball')?.getAttribute('aria-selected')
  })`);
  check('6. Strategy selection (snowball) persists across reload', persistedStrat.stored === 'snowball' && persistedStrat.snowSelected === 'true', JSON.stringify(persistedStrat));

  // 7. CSV and Excel export triggers (check lazy xlsx load & zero errors)
  const beforeExportCount = requestedUrls.length;
  const csvResult = await evalJs(`(() => {
    let clickedDownload = '';
    const origClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function() { clickedDownload = this.download || ''; };
    document.getElementById('btn-export-debt-csv').click();
    return new Promise(r => setTimeout(() => {
      HTMLAnchorElement.prototype.click = origClick;
      r(clickedDownload);
    }, 250));
  })()`);
  check('7. CSV export triggers simulator schedule download', csvResult.includes('debt-amortization-schedule-snowball'), csvResult);

  await evalJs(`document.getElementById('btn-export-debt-excel').click()`);
  await new Promise((r) => setTimeout(r, 800));
  const exportLoadedUrls = requestedUrls.slice(beforeExportCount).filter((u) => u.includes('.js'));
  check('8. Excel export lazy-loads debtScheduleExport & xlsx chunks', exportLoadedUrls.some((u) => u.includes('debtScheduleExport')) && exportLoadedUrls.some((u) => u.includes('xlsx')), exportLoadedUrls.join(', '));

  // 9. Mobile viewport (395x844) schedule usability & zero horizontal overflow
  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 395,
    height: 844,
    deviceScaleFactor: 2,
    mobile: true
  });
  await navigateAndLoad(`http://localhost:${PORT}/?tab=debt`);
  await evalJs(`document.getElementById('btn-toggle-debt-schedule').click()`);
  const mobileOverflow = await evalJs(`document.documentElement.scrollWidth <= window.innerWidth`);
  check('9. Mobile 395px expanded schedule has zero horizontal overflow', mobileOverflow === true);

  console.log(`\n========================================`);
  console.log(`PHASE 3 SCHEDULE TESTS: ${passed} passed, ${failed} failed (Total ${passed + failed})`);
  console.log(`========================================`);
  if (failed > 0) process.exitCode = 1;
} finally {
  ws.close();
  edge.kill();
  server.close();
  try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
}
