import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as XLSX from 'xlsx';
import { simulateDebtPayoff, compareDebtStrategies } from '../src/utils/debtPayoff.ts';
import {
  escapeCsvCell,
  buildDebtScheduleCsvContent,
  buildDebtScheduleWorkbook,
  getCurrencyExcelFormat
} from '../src/utils/debtScheduleExport.ts';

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

console.log('=== PART A: P1 CSV & P2 EXCEL EXPORT VERIFICATION ===\n');

// 1. RFC-4180 CSV escaping + empty schedule guard + per-debt rows + all >24 months
check('1. Empty schedule returns empty CSV string', buildDebtScheduleCsvContent(simulateDebtPayoff([])) === '');
check('2. RFC-4180 escaping handles commas, quotes, newlines', escapeCsvCell('Card, "A"\nLine') === '"Card, ""A""\nLine"');

const exportDebts = [
  { id: 'd1', name: 'Card, "One"', balance: 2500, apr: 22, minimumPayment: 75 },
  { id: 'd2', name: 'Loan\nTwo', balance: 6000, apr: 9, minimumPayment: 150 }
];
const cmp = compareDebtStrategies(exportDebts, { extraMonthlyPayment: 50, startDate: '2026-01-01' });
const csv = buildDebtScheduleCsvContent(cmp.avalanche);
const csvLines = csv.split('\n');
const summaryLines = csvLines.filter((l) => l.startsWith('SUMMARY,'));
const debtLines = csvLines.filter((l) => l.startsWith('DEBT,'));
check(
  '3. CSV exports all simulated months (>24) + per-debt rows + escaped names',
  summaryLines.length === cmp.avalanche.totalMonths &&
    summaryLines.length > 24 &&
    debtLines.length >= summaryLines.length &&
    csv.includes('"Card, ""One"""') &&
    csv.includes('"Loan\nTwo"'),
  `summary=${summaryLines.length} totalMonths=${cmp.avalanche.totalMonths}`
);

// Reconcile CSV summary totals against simulator totals
let csvIntSum = 0;
let csvPaySum = 0;
for (const line of summaryLines) {
  const cols = line.split(',');
  csvIntSum += parseFloat(cols[6]);
  csvPaySum += parseFloat(cols[9]);
}
csvIntSum = Math.round(csvIntSum * 100) / 100;
csvPaySum = Math.round(csvPaySum * 100) / 100;
check(
  '4. CSV summary totals reconcile with simulator totals',
  csvIntSum === cmp.avalanche.totalInterestPayable && csvPaySum === cmp.avalanche.totalAmountRepaid,
  `csvInt=${csvIntSum}/${cmp.avalanche.totalInterestPayable} csvPay=${csvPaySum}/${cmp.avalanche.totalAmountRepaid}`
);

// 5. Excel currency formatting & numeric cell preservation
const wbUsd = buildDebtScheduleWorkbook(XLSX, cmp, 'avalanche', 'USD');
const wbInr = buildDebtScheduleWorkbook(XLSX, cmp, 'snowball', 'INR');
const wbJpy = buildDebtScheduleWorkbook(XLSX, cmp, 'foir', 'JPY');

check(
  '5. Excel workbook has 3 sheets & preserves numeric types with currency format',
  wbUsd.SheetNames.join('|') === 'Strategy Comparison|Monthly Schedule|Per-Debt Breakdown' &&
    wbUsd.Sheets['Strategy Comparison']['E5'].t === 'n' &&
    typeof wbUsd.Sheets['Strategy Comparison']['E5'].v === 'number' &&
    wbUsd.Sheets['Strategy Comparison']['E5'].z === getCurrencyExcelFormat('USD') &&
    wbUsd.Sheets['Monthly Schedule']['C2'].t === 'n' &&
    wbUsd.Sheets['Monthly Schedule']['C2'].z === '"$"#,##0.00' &&
    wbUsd.Sheets['Per-Debt Breakdown']['D2'].z === '"$"#,##0.00' &&
    wbInr.Sheets['Monthly Schedule']['C2'].z === '"₹"#,##0.00' &&
    wbJpy.Sheets['Monthly Schedule']['C2'].z === '"¥"#,##0'
);

const xlsxBuf = XLSX.write(wbUsd, { type: 'buffer', bookType: 'xlsx' });
const wbReadBack = XLSX.read(xlsxBuf, { type: 'buffer' });
check(
  '6. Generated .xlsx buffer opens cleanly and retains numeric cell values',
  wbReadBack.SheetNames.length === 3 &&
    wbReadBack.Sheets['Monthly Schedule']['C2'].v === cmp.avalanche.schedule[0].openingTotalBalance
);

console.log('\n=== PART B: P0 BACKUP & RESTORE ROUND-TRIP (BROWSER CDP) ===\n');

const PORT = 4543;
const CDP_PORT = 9246;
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

const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-debt-p36-'));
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
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message));
    else resolve(msg.result);
  } else if (msg.method) {
    events.push(msg);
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

try {
  await cdp('Page.enable');
  await cdp('Runtime.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

  await navigateAndLoad(`http://localhost:${PORT}/`);
  await evalJs(`(() => {
    localStorage.clear();
    localStorage.setItem('fet_currency_v4', 'USD');
    localStorage.setItem('fet_income_v4', '7000');
    localStorage.setItem('fet_debts_v4', JSON.stringify([{
      id: 'd-hist',
      name: 'Preserved Card',
      originalPrincipal: 3000,
      currentOutstandingPrincipal: 2500,
      balance: 2500,
      interestRate: 18,
      rate: 18,
      monthlyEMI: 120,
      minimum: 120,
      paymentHistory: [{ id: 'p1', date: '2026-11-01', month: '2026-11', totalPayment: 500, principalPaid: 450, interestPaid: 50, extraPrepayment: 0, notes: 'keep' }],
      active: true,
      paidOff: false
    }]));
  })()`);
  await navigateAndLoad(`http://localhost:${PORT}/?tab=debt`);

  // Select Snowball + Extra $350
  await evalJs(`(() => {
    document.getElementById('btn-strat-snowball').click();
    const inp = document.getElementById('input-debt-extra-number');
    inp.value = '350';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await new Promise((r) => setTimeout(r, 350));

  // Capture exported backup JSON by intercepting Blob URL creation
  const exportedJson = await evalJs(`(() => {
    window.alert = () => {};
    let capturedBlob = null;
    const origCreateObjectURL = URL.createObjectURL;
    URL.createObjectURL = (b) => { capturedBlob = b; return origCreateObjectURL.call(URL, b); };
    const origAnchorClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = () => {};
    document.getElementById('btn-modal-backup-json').click();
    return new Promise((resolve) => setTimeout(async () => {
      URL.createObjectURL = origCreateObjectURL;
      HTMLAnchorElement.prototype.click = origAnchorClick;
      resolve(capturedBlob ? await capturedBlob.text() : '');
    }, 250));
  })()`);

  const exportedObj = JSON.parse(exportedJson);
  check(
    '7. Exported JSON backup includes debtSettings (snowball + 350)',
    exportedObj?.data?.profile?.debtSettings?.strategy === 'snowball' &&
      exportedObj?.data?.profile?.debtSettings?.extraMonthlyPayment === 350,
    JSON.stringify(exportedObj?.data?.profile?.debtSettings)
  );

  // Change strategy to FOIR and extra to $50
  await evalJs(`(() => {
    document.getElementById('btn-strat-foir').click();
    const inp = document.getElementById('input-debt-extra-number');
    inp.value = '50';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await new Promise((r) => setTimeout(r, 350));

  // Restore backup via #input-restore-json
  await evalJs(`(() => {
    window.alert = () => {};
    window.confirm = () => true;
    const inp = document.getElementById('input-restore-json');
    const dt = new DataTransfer();
    dt.items.add(new File([${JSON.stringify(exportedJson)}], 'backup.json', { type: 'application/json' }));
    inp.files = dt.files;
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await new Promise((r) => setTimeout(r, 350));

  // Reload page and confirm Snowball + 350 + payment history returned
  await navigateAndLoad(`http://localhost:${PORT}/?tab=debt`);
  const afterRestore = await evalJs(`(() => {
    const debts = JSON.parse(localStorage.getItem('fet_debts_v4') || '[]');
    return {
      strategy: localStorage.getItem('fet_debt_strategy_v4'),
      extra: localStorage.getItem('fet_debt_extra_v4'),
      snowSelected: document.getElementById('btn-strat-snowball')?.getAttribute('aria-selected'),
      extraInput: document.getElementById('input-debt-extra-number')?.value,
      histLen: debts[0]?.paymentHistory?.length
    };
  })()`);
  check(
    '8. Restoring backup & reloading restores Snowball, $350 extra, and preserves payment history',
    afterRestore.strategy === 'snowball' &&
      afterRestore.extra === '350' &&
      afterRestore.snowSelected === 'true' &&
      afterRestore.extraInput === '350' &&
      afterRestore.histLen === 1,
    JSON.stringify(afterRestore)
  );

  // Backward compatibility: restore legacy backup without debtSettings -> keeps snowball + 350
  const legacyObj = JSON.parse(exportedJson);
  delete legacyObj.data.profile.debtSettings;
  await evalJs(`(() => {
    window.alert = () => {};
    window.confirm = () => true;
    const inp = document.getElementById('input-restore-json');
    const dt = new DataTransfer();
    dt.items.add(new File([${JSON.stringify(JSON.stringify(legacyObj))}], 'legacy.json', { type: 'application/json' }));
    inp.files = dt.files;
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await new Promise((r) => setTimeout(r, 350));
  const afterLegacy = await evalJs(`({
    strategy: localStorage.getItem('fet_debt_strategy_v4'),
    extra: localStorage.getItem('fet_debt_extra_v4')
  })`);
  check(
    '9. Legacy backup without debtSettings preserves existing strategy & extra payment',
    afterLegacy.strategy === 'snowball' && afterLegacy.extra === '350',
    JSON.stringify(afterLegacy)
  );

  console.log(`\n========================================`);
  console.log(`PHASE 3.6 QA FIXES: ${passed} passed, ${failed} failed (Total ${passed + failed})`);
  console.log(`========================================`);
  if (failed > 0) process.exitCode = 1;
} finally {
  ws.close();
  edge.kill();
  server.close();
  try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
}
