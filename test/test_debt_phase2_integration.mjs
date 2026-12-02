import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

const PORT = 4535;
const CDP_PORT = 9238;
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

const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-debt-p2-'));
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
  await cdp('Runtime.enable');
  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false
  });

  console.log('=== PHASE 2 DEBT INTEGRATION TESTS ===\n');

  // 1. Seed 2 debts where Avalanche vs Snowball vs FOIR produce distinct interest & payoff dates
  await navigateAndLoad(`http://localhost:${PORT}/`);
  await evalJs(`(() => {
    localStorage.clear();
    localStorage.setItem('fet_currency_v4', 'USD');
    localStorage.setItem('fet_income_v4', '8000');
    localStorage.setItem('fet_debts_v4', JSON.stringify([
      {
        id: 'd-small',
        name: 'Small 3% Loan',
        debtName: 'Small 3% Loan',
        originalPrincipal: 1500,
        currentOutstandingPrincipal: 1500,
        balance: 1500,
        interestRate: 3,
        rate: 3,
        monthlyEMI: 100,
        minimum: 100,
        paymentHistory: [],
        active: true,
        paidOff: false
      },
      {
        id: 'd-high',
        name: 'High 28% Card',
        debtName: 'High 28% Card',
        originalPrincipal: 8000,
        currentOutstandingPrincipal: 8000,
        balance: 8000,
        interestRate: 28,
        rate: 28,
        monthlyEMI: 220,
        minimum: 220,
        paymentHistory: [],
        active: true,
        paidOff: false
      }
    ]));
  })()`);
  await navigateAndLoad(`http://localhost:${PORT}/?tab=debt`);

  // Set Extra Monthly Payment = $200
  await evalJs(`(() => {
    const inp = document.getElementById('input-debt-extra-number');
    inp.value = '200';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await new Promise((r) => setTimeout(r, 350)); // allow 250ms debounced save

  const avaStats = await evalJs(`({
    date: document.getElementById('stat-debt-free-date')?.textContent?.trim(),
    months: document.getElementById('stat-debt-months-left')?.textContent?.trim(),
    saved: document.getElementById('stat-interest-saved')?.textContent?.trim(),
    summary: document.getElementById('stat-interest-payable-line')?.textContent?.trim(),
    row1: document.querySelector('#debts-tbody tr:first-child')?.textContent?.trim()
  })`);

  // Switch to Snowball
  await evalJs(`document.getElementById('btn-strat-snowball').click()`);
  const snowStats = await evalJs(`({
    date: document.getElementById('stat-debt-free-date')?.textContent?.trim(),
    months: document.getElementById('stat-debt-months-left')?.textContent?.trim(),
    saved: document.getElementById('stat-interest-saved')?.textContent?.trim(),
    summary: document.getElementById('stat-interest-payable-line')?.textContent?.trim(),
    row1: document.querySelector('#debts-tbody tr:first-child')?.textContent?.trim()
  })`);

  check('1. Strategy change updates projected interest', avaStats.summary !== snowStats.summary && avaStats.saved !== snowStats.saved, `ava=${JSON.stringify(avaStats)} snow=${JSON.stringify(snowStats)}`);
  check('2. Strategy change updates payoff order & individual payoff dates', avaStats.row1.includes('High 28% Card') && snowStats.row1.includes('Small 3% Loan') && avaStats.row1.includes('Est. payoff:') && snowStats.row1.includes('Est. payoff:') && avaStats.row1 !== snowStats.row1, `ava=${avaStats.row1} snow=${snowStats.row1}`);

  // 3. Extra payment change affects projections
  await evalJs(`(() => {
    const inp = document.getElementById('input-debt-extra-number');
    inp.value = '500';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await new Promise((r) => setTimeout(r, 350));
  const extra500Stats = await evalJs(`({
    months: document.getElementById('stat-debt-months-left')?.textContent?.trim(),
    summary: document.getElementById('stat-interest-payable-line')?.textContent?.trim()
  })`);
  check('3. Extra payment change ($200 -> $500) reduces months & interest', extra500Stats.months !== snowStats.months && extra500Stats.summary !== snowStats.summary, `500=${JSON.stringify(extra500Stats)}`);

  // 6. Reloading preserves extra payment settings
  await navigateAndLoad(`http://localhost:${PORT}/?tab=debt`);
  const reloadedExtra = await evalJs(`({
    inputVal: document.getElementById('input-debt-extra-number')?.value,
    stored: localStorage.getItem('fet_debt_extra_v4')
  })`);
  check('6. Reloading preserves extra payment ($500)', reloadedExtra.inputVal === '500' && reloadedExtra.stored === '500', JSON.stringify(reloadedExtra));

  // 4. Freed minimum payments roll over when a debt is marked paidOff
  await evalJs(`(() => {
    const debts = JSON.parse(localStorage.getItem('fet_debts_v4'));
    // Compare single active debt WITHOUT paidOff debt vs WITH paidOff debt ($100/mo freed)
    localStorage.setItem('fet_debts_v4', JSON.stringify([debts[1]]));
  })()`);
  await navigateAndLoad(`http://localhost:${PORT}/?tab=debt`);
  const withoutFreedMonths = await evalJs(`document.getElementById('stat-debt-months-left')?.textContent?.trim()`);

  await evalJs(`(() => {
    const active = JSON.parse(localStorage.getItem('fet_debts_v4'))[0];
    localStorage.setItem('fet_debts_v4', JSON.stringify([
      {
        id: 'd-small',
        name: 'Small 3% Loan',
        originalPrincipal: 1500,
        currentOutstandingPrincipal: 0,
        balance: 0,
        interestRate: 3,
        rate: 3,
        monthlyEMI: 100,
        minimum: 100,
        paymentHistory: [],
        active: false,
        paidOff: true
      },
      active
    ]));
  })()`);
  await navigateAndLoad(`http://localhost:${PORT}/?tab=debt`);
  const withFreedMonths = await evalJs(`document.getElementById('stat-debt-months-left')?.textContent?.trim()`);
  check('4. Freed minimum payment ($100) rolls over & accelerates remaining debt', parseInt(withFreedMonths) < parseInt(withoutFreedMonths), `without=${withoutFreedMonths} with=${withFreedMonths}`);

  // 5. Actual payment recording remains unaffected
  await evalJs(`(() => {
    document.querySelector('.btn-record-debt-payment')?.click();
    document.getElementById('input-debt-payment-total').value = '500';
    document.getElementById('input-debt-payment-principal').value = '400';
    document.getElementById('input-debt-payment-interest').value = '100';
    document.getElementById('form-debt-payment').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  })()`);
  await new Promise((r) => setTimeout(r, 150));
  const afterPay = await evalJs(`(() => {
    const debts = JSON.parse(localStorage.getItem('fet_debts_v4'));
    return { bal: debts[1].currentOutstandingPrincipal, histLen: debts[1].paymentHistory.length };
  })()`);
  check('5. Actual debt payment recording updates balance ($7600) & history', afterPay.bal === 7600 && afterPay.histLen === 1, JSON.stringify(afterPay));

  // 7. Negative amortization displays warning & never fabricates payoff date
  await evalJs(`(() => {
    localStorage.setItem('fet_debt_extra_v4', '0');
    localStorage.setItem('fet_debts_v4', JSON.stringify([
      {
        id: 'd-neg',
        name: 'High Trap Card',
        originalPrincipal: 10000,
        currentOutstandingPrincipal: 10000,
        balance: 10000,
        interestRate: 24,
        rate: 24,
        monthlyEMI: 150,
        minimum: 150,
        paymentHistory: [],
        active: true,
        paidOff: false
      }
    ]));
  })()`);
  await navigateAndLoad(`http://localhost:${PORT}/?tab=debt`);
  const negStats = await evalJs(`({
    date: document.getElementById('stat-debt-free-date')?.textContent?.trim(),
    months: document.getElementById('stat-debt-months-left')?.textContent?.trim(),
    warnHidden: document.getElementById('debt-simulation-warning')?.classList.contains('hidden'),
    warnText: document.getElementById('debt-simulation-warning')?.textContent?.trim()
  })`);
  check('7. Negative amortization shows warning & no fabricated payoff date', negStats.date === '—' && negStats.warnHidden === false && negStats.warnText.includes('Monthly interest'), JSON.stringify(negStats));

  // 8. No active debt displays proper empty state
  await evalJs(`localStorage.setItem('fet_debts_v4', '[]');`);
  await navigateAndLoad(`http://localhost:${PORT}/?tab=debt`);
  const emptyStats = await evalJs(`({
    date: document.getElementById('stat-debt-free-date')?.textContent?.trim(),
    months: document.getElementById('stat-debt-months-left')?.textContent?.trim(),
    warnHidden: document.getElementById('debt-simulation-warning')?.classList.contains('hidden'),
    tbodyText: document.getElementById('debts-tbody')?.textContent || ''
  })`);
  check('8. No active debt displays empty state cleanly', emptyStats.date === '—' && emptyStats.months === '—' && emptyStats.warnHidden === true && emptyStats.tbodyText.includes('No Active Loans'), JSON.stringify(emptyStats));

  console.log(`\n========================================`);
  console.log(`PHASE 2 INTEGRATION: ${passed} passed, ${failed} failed (Total ${passed + failed})`);
  console.log(`========================================`);
  if (failed > 0) process.exitCode = 1;
} finally {
  ws.close();
  edge.kill();
  server.close();
  try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
}
