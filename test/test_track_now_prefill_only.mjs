import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { WebSocket } from 'ws';

const DIST_DIR = path.resolve('dist');
const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 4931;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.json': 'application/json'
};

const server = http.createServer((req, res) => {
  let reqPath = (req.url || '/').split('?')[0];
  if (reqPath.endsWith('/')) reqPath += 'index.html';
  const fullPath = path.join(DIST_DIR, reqPath);
  if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    res.writeHead(404);
    return res.end('Not found');
  }
  const ext = path.extname(fullPath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(fullPath).pipe(res);
});

await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-tracknow-prefill-'));
const edge = spawn(EDGE_PATH, [
  '--headless',
  '--disable-gpu',
  '--remote-debugging-port=9249',
  `--user-data-dir=${userDataDir}`,
  'about:blank'
], { stdio: 'ignore' });

async function cdpClient() {
  for (let i = 0; i < 30; i++) {
    try {
      const list = await (await fetch('http://127.0.0.1:9249/json')).json();
      const target = list.find((t) => t.type === 'page');
      if (target) {
        const ws = new WebSocket(target.webSocketDebuggerUrl);
        await new Promise((r) => ws.once('open', r));
        let id = 0;
        const listeners = [];
        ws.on('message', (raw) => {
          const msg = JSON.parse(raw.toString());
          for (const fn of listeners) fn(msg);
        });
        const send = (method, params = {}) => new Promise((resolve, reject) => {
          const mid = ++id;
          const handler = (msg) => {
            if (msg.id === mid) {
              const idx = listeners.indexOf(handler);
              if (idx !== -1) listeners.splice(idx, 1);
              if (msg.error) reject(new Error(msg.error.message));
              else resolve(msg.result);
            }
          };
          listeners.push(handler);
          ws.send(JSON.stringify({ id: mid, method, params }));
        });
        return { ws, send };
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Could not connect to Edge CDP');
}

let passed = 0, failed = 0;
function check(label, cond, info = '') {
  if (cond) { passed++; console.log(`  PASS: ${label}`); }
  else { failed++; console.error(`  FAIL: ${label} ${info}`); }
}

try {
  const { ws, send } = await cdpClient();
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/` });
  await new Promise((r) => setTimeout(r, 900));

  const snapshotGoalsLS = () => send('Runtime.evaluate', {
    returnByValue: true,
    expression: `JSON.stringify({ ls: localStorage.getItem('fet_goals_v4'), goalCount: JSON.parse(localStorage.getItem('fet_goals_v4') || '[]').length })`
  }).then((r) => JSON.parse(r.result.value));

  const initial = await snapshotGoalsLS();

  // 1. Test multiple templates via Track Now button click
  const cases = [
    { id: 'roth-ira', expectedName: 'Roth IRA Annual Target', expectedTarget: '7000' },
    { id: 'emergency-fund', expectedName: 'Emergency Reserve Fund', expectedTarget: '15000' },
    { id: '5000-savings-challenge', expectedName: '$5,000 Savings Challenge', expectedTarget: '5000' },
    { id: '10000-savings-challenge', expectedName: '$10,000 Savings Challenge', expectedTarget: '10000' },
    { id: 'sinking-fund', expectedName: 'Sinking Fund (Annual Reserve)', expectedTarget: '3000' }
  ];

  for (const c of cases) {
    const res = (await send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const btn = document.querySelector('.btn-track-template[data-template-id="${c.id}"]');
        if (!btn) return { found: false };
        btn.click();
        return {
          found: true,
          targetsVisible: !document.getElementById('tab-view-targets')?.classList.contains('hidden'),
          name: document.getElementById('input-goal-name')?.value,
          target: document.getElementById('input-goal-target')?.value,
          current: document.getElementById('input-goal-current')?.value,
          monthly: document.getElementById('input-goal-monthly')?.value,
          ls: localStorage.getItem('fet_goals_v4'),
          goalCount: JSON.parse(localStorage.getItem('fet_goals_v4') || '[]').length
        };
      })()`
    })).result.value;

    check(
      `Track Now (${c.id}): prefills form without creating goal or writing localStorage`,
      res.found &&
        res.targetsVisible &&
        res.name === c.expectedName &&
        res.target === c.expectedTarget &&
        res.ls === initial.ls &&
        res.goalCount === initial.goalCount,
      JSON.stringify(res)
    );
  }

  // 2. Edit prefilled values & submit Add Savings Goal -> exactly 1 goal created with edited values
  await send('Runtime.evaluate', {
    expression: `(() => {
      document.getElementById('input-goal-name').value = 'Custom Edited Sinking Fund';
      document.getElementById('input-goal-target').value = '4200';
      document.getElementById('input-goal-current').value = '600';
      document.getElementById('input-goal-monthly').value = '300';
      document.getElementById('form-add-goal').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    })()`
  });
  await new Promise((r) => setTimeout(r, 250));

  const afterSubmit = (await send('Runtime.evaluate', {
    returnByValue: true,
    expression: `({
      goalCount: JSON.parse(localStorage.getItem('fet_goals_v4') || '[]').length,
      goals: JSON.parse(localStorage.getItem('fet_goals_v4') || '[]'),
      text: document.getElementById('goals-container')?.textContent || '',
      formNameAfter: document.getElementById('input-goal-name')?.value,
      ls: localStorage.getItem('fet_goals_v4')
    })`
  })).result.value;

  const createdGoal = afterSubmit.goals[afterSubmit.goals.length - 1];
  check(
    'Submitting edited prefilled form creates 1 goal with edited values & clears form',
    afterSubmit.goalCount === initial.goalCount + 1 &&
      createdGoal?.name === 'Custom Edited Sinking Fund' &&
      createdGoal?.target === 4200 &&
      createdGoal?.current === 600 &&
      createdGoal?.monthly === 300 &&
      afterSubmit.text.includes('Custom Edited Sinking Fund') &&
      afterSubmit.formNameAfter === '' &&
      afterSubmit.ls !== initial.ls,
    JSON.stringify({ goalCount: afterSubmit.goalCount, initialCount: initial.goalCount, createdGoal, formNameAfter: afterSubmit.formNameAfter })
  );

  // 2b. Contribution add, edit, delete & goal delete
  await send('Runtime.evaluate', {
    expression: `(() => {
      document.querySelector('.btn-open-contrib-modal')?.click();
      document.getElementById('input-contrib-actual').value = '150';
      document.getElementById('form-goal-contribution').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    })()`
  });
  await new Promise((r) => setTimeout(r, 200));
  const afterContribAdd = (await send('Runtime.evaluate', {
    returnByValue: true,
    expression: `JSON.parse(localStorage.getItem('fet_goals_v4') || '[]')[0]?.current`
  })).result.value;
  check('Adding contribution updates goal current savings (600 -> 750)', afterContribAdd === 750, `got ${afterContribAdd}`);

  await send('Runtime.evaluate', {
    expression: `(() => {
      document.querySelector('.btn-edit-contrib')?.click();
      document.getElementById('input-contrib-actual').value = '250';
      document.getElementById('form-goal-contribution').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    })()`
  });
  await new Promise((r) => setTimeout(r, 200));
  const afterContribEdit = (await send('Runtime.evaluate', {
    returnByValue: true,
    expression: `JSON.parse(localStorage.getItem('fet_goals_v4') || '[]')[0]?.current`
  })).result.value;
  check('Editing contribution updates goal current savings (750 -> 850)', afterContribEdit === 850, `got ${afterContribEdit}`);

  await send('Runtime.evaluate', {
    expression: `(() => { document.querySelector('.btn-delete-contrib')?.click(); })()`
  });
  await new Promise((r) => setTimeout(r, 200));
  const afterContribDelete = (await send('Runtime.evaluate', {
    returnByValue: true,
    expression: `JSON.parse(localStorage.getItem('fet_goals_v4') || '[]')[0]?.current`
  })).result.value;
  check('Deleting contribution restores goal current savings (850 -> 600)', afterContribDelete === 600, `got ${afterContribDelete}`);

  await send('Runtime.evaluate', {
    expression: `(() => { document.querySelector('.btn-delete-goal')?.click(); })()`
  });
  await new Promise((r) => setTimeout(r, 200));
  const afterGoalDelete = (await send('Runtime.evaluate', {
    returnByValue: true,
    expression: `JSON.parse(localStorage.getItem('fet_goals_v4') || '[]').length`
  })).result.value;
  check('Deleting goal removes it from fet_goals_v4', afterGoalDelete === initial.goalCount, `got ${afterGoalDelete}`);

  // 2c. Normal manual Add Savings Goal submission
  await send('Runtime.evaluate', {
    expression: `(() => {
      document.getElementById('input-goal-name').value = 'Manual Goal Test';
      document.getElementById('input-goal-target').value = '1500';
      document.getElementById('input-goal-current').value = '100';
      document.getElementById('input-goal-monthly').value = '100';
      document.getElementById('form-add-goal').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    })()`
  });
  await new Promise((r) => setTimeout(r, 200));
  const afterManual = (await send('Runtime.evaluate', {
    returnByValue: true,
    expression: `JSON.parse(localStorage.getItem('fet_goals_v4') || '[]')`
  })).result.value;
  check(
    'Normal manual Add Savings Goal workflow creates goal cleanly',
    afterManual.length === initial.goalCount + 1 && afterManual[0]?.name === 'Manual Goal Test',
    JSON.stringify(afterManual)
  );

  // 3. Test URL preset flow (/?tab=goals&preset=retirement) prefills only & does not auto-create
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?tab=goals&preset=retirement` });
  await new Promise((r) => setTimeout(r, 900));
  const presetState = (await send('Runtime.evaluate', {
    returnByValue: true,
    expression: `({
      goalCount: JSON.parse(localStorage.getItem('fet_goals_v4') || '[]').length,
      name: document.getElementById('input-goal-name')?.value,
      target: document.getElementById('input-goal-target')?.value
    })`
  })).result.value;
  check(
    'URL preset (?tab=goals&preset=retirement) prefills form without auto-creating goal',
    presetState.goalCount === initial.goalCount + 1 && presetState.name === '401(k) Retirement Portfolio' && presetState.target === '50000',
    JSON.stringify(presetState)
  );

  // 4. Mobile 395px check
  await send('Emulation.setDeviceMetricsOverride', { width: 395, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/` });
  await new Promise((r) => setTimeout(r, 900));
  const mobRes = (await send('Runtime.evaluate', {
    returnByValue: true,
    expression: `(() => {
      const btn = document.querySelector('.btn-track-template[data-template-id="roth-ira"]');
      btn?.click();
      return {
        overflow: document.documentElement.scrollWidth > window.innerWidth,
        name: document.getElementById('input-goal-name')?.value,
        goalCount: JSON.parse(localStorage.getItem('fet_goals_v4') || '[]').length
      };
    })()`
  })).result.value;
  check(
    'Mobile 395px: Track Now prefills form with zero horizontal overflow & no auto-creation',
    !mobRes.overflow && mobRes.name === 'Roth IRA Annual Target' && mobRes.goalCount === initial.goalCount + 1,
    JSON.stringify(mobRes)
  );

  ws.close();
} finally {
  edge.kill();
  server.close();
  try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
}

console.log(`=== TRACK NOW PREFILL-ONLY QA: ${passed} passed, ${failed} failed ===`);
if (failed > 0) process.exit(1);
