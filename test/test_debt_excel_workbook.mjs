import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { buildDebtSnowballWorkbook, enhanceDebtSnowballXlsxBytes } from '../src/utils/debtExcelWorkbook.ts';
import { compareDebtStrategies, simulateDebtPayoff } from '../src/utils/debtPayoff.ts';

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

console.log('=== DEBT SNOWBALL & AVALANCHE EXCEL WORKBOOK VALIDATION ===\n');

const wb = buildDebtSnowballWorkbook(XLSX);
const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
const readWb = XLSX.read(buf, { type: 'buffer', cellFormula: true, cellNF: true, cellDates: true });

// 1. Exact 5 worksheets
check(
  '1. Workbook contains exact 5 worksheets',
  readWb.SheetNames.join('|') === 'Dashboard|Debt Inputs|Repayment Schedule|Strategy Comparison|Instructions',
  readWb.SheetNames.join(', ')
);

// 2. Inspect all cells across all sheets: formula cells have .f, zero literal '=...' strings, no Excel 365-only functions
let formulaCount = 0;
let literalEqStrings = 0;
let modern365Funcs = 0;
const forbidden365 = /\b(XLOOKUP|FILTER|SORT|UNIQUE|SEQUENCE|LET|LAMBDA|TEXTSPLIT)\s*\(/i;

for (const name of readWb.SheetNames) {
  const ws = readWb.Sheets[name];
  for (const addr of Object.keys(ws)) {
    if (addr.startsWith('!')) continue;
    const cell = ws[addr];
    if (cell.f) {
      formulaCount++;
      if (forbidden365.test(cell.f)) modern365Funcs++;
    }
    if (cell.t === 's' && typeof cell.v === 'string' && cell.v.trim().startsWith('=')) {
      literalEqStrings++;
    }
  }
}

check('2. Formula cells have .f properties (>20,000 formulas) and zero literal "=" strings', formulaCount > 20000 && literalEqStrings === 0, `formulas=${formulaCount} literalEq=${literalEqStrings}`);
check('3. Zero Excel 365-only functions used (classic Excel & Sheets compatible)', modern365Funcs === 0, `modern365=${modern365Funcs}`);
check('4. Workbook is macro-free (no vbaProject)', !readWb.vbaraw);

// 3. Verify 12 debt slots on Debt Inputs and 360 monthly rows on Repayment Schedule & Strategy Comparison
const wsIn = readWb.Sheets['Debt Inputs'];
const wsSched = readWb.Sheets['Repayment Schedule'];
const wsComp = readWb.Sheets['Strategy Comparison'];
const wsDash = readWb.Sheets['Dashboard'];

check(
  '5. Debt Inputs has 12 debt slots (rows 8..19) and totals row 20',
  wsIn['A8']?.v === 'Credit Card A (Store Card)' &&
    wsIn['A19']?.v === 'Debt Account 12' &&
    wsIn['B20']?.f === 'SUM(B8:B19)' &&
    wsIn['F8']?.f?.includes('SUMPRODUCT') &&
    wsIn['G8']?.f?.includes('SUMPRODUCT') &&
    wsIn['H8']?.f === 'IF($B$4="Avalanche",G8,F8)'
);

check(
  '6. Repayment Schedule has all 360 months (rows 5..364) with Opening, Interest, Min, Extra, Total, Principal, Closing',
  wsSched['A5']?.v === 1 &&
    wsSched['A364']?.v === 360 &&
    wsSched['B5']?.f === "EDATE('Debt Inputs'!$B$3,A5)" &&
    wsSched['V5']?.f === "N('Debt Inputs'!$B$8)" &&
    wsSched['V6']?.f?.includes('Z5') &&
    wsSched['W5']?.f?.includes('ROUND') &&
    wsSched['Y5']?.f?.includes('SUMIF')
);

check(
  '7. Strategy Comparison has independent Snowball, Avalanche, and Minimums-Only 360-month engines',
  wsComp['B5']?.f?.includes('Negative Amortization') &&
    wsComp['B6']?.f?.includes('MATCH(0,') &&
    wsComp['C6']?.f?.includes('MATCH(0,') &&
    wsComp['D6']?.f?.includes('MATCH(0,') &&
    wsComp['A17']?.v === 1 &&
    wsComp['A376']?.v === 360
);

// 4. Verify Dashboard KPIs, 12-debt timeline, and progress chart trajectory
check(
  '8. Dashboard includes KPIs, 12-debt payoff table, and progress chart series',
  wsDash['B5']?.f === "'Debt Inputs'!B20" &&
    wsDash['D5']?.f === "'Debt Inputs'!D20" &&
    wsDash['B6']?.f === "'Debt Inputs'!B5" &&
    wsDash['B7']?.f?.includes('Strategy Comparison') &&
    wsDash['F13']?.f?.includes('MATCH(0,') &&
    wsDash['D28']?.f?.includes('REPT(')
);

// 5. Verify currency, percentage, and date formatting
check(
  '9. Currency, percentage, and date number formats are applied',
  wsIn['B8']?.z === '"$"#,##0.00' &&
    wsIn['C8']?.z === '0.00%' &&
    wsIn['B3']?.z === 'yyyy-mm-dd' &&
    wsSched['B5']?.z === 'mmm yyyy' &&
    wsSched['C5']?.z === '"$"#,##0.00' &&
    wsDash['D7']?.z === 'mmm yyyy'
);

// 6. Cross-check sample 4-debt portfolio math against verified debtPayoff.ts engine
const sampleDebts = [
  { id: '1', name: 'Card A', balance: 1200, apr: 24.99, minimumPayment: 45 },
  { id: '2', name: 'Card B', balance: 3400, apr: 19.99, minimumPayment: 95 },
  { id: '3', name: 'Auto', balance: 8500, apr: 6.5, minimumPayment: 220 },
  { id: '4', name: 'Student', balance: 14200, apr: 4.8, minimumPayment: 160 }
];
const cmp = compareDebtStrategies(sampleDebts, { extraMonthlyPayment: 300, startDate: '2026-12-01' });
check(
  '10. Sample 4-debt portfolio amortizes cleanly within 360 months across Snowball, Avalanche & Minimums',
  cmp.snowball.status === 'paid_off' &&
    cmp.avalanche.status === 'paid_off' &&
    cmp.minimumsBaseline.status === 'paid_off' &&
    cmp.snowball.totalMonths <= 360 &&
    cmp.avalanche.totalInterestPayable <= cmp.snowball.totalInterestPayable,
  `snow=${cmp.snowball.totalMonths}mo/$${cmp.snowball.totalInterestPayable} ava=${cmp.avalanche.totalMonths}mo/$${cmp.avalanche.totalInterestPayable}`
);

// 7. Regression tests for audit defect corrections (Fixes 1–4)
check(
  '11. FIX 1: Zero-balance debts excluded from baseline minimum budget via SUMIF(>0)',
  wsIn['D20']?.f === 'SUMIF(B8:B19,">0",D8:D19)' &&
    wsSched['Y5']?.f?.includes("'Debt Inputs'!$D$20") &&
    wsComp['X17']?.f?.includes("'Debt Inputs'!$D$20") &&
    wsComp['DY17']?.f?.includes("'Debt Inputs'!$D$20") &&
    wsComp['HZ17']?.f?.includes("'Debt Inputs'!$D$20")
);

check(
  '12. FIX 2: Snowball & Avalanche rank formulas implement 3-level tie-breakers (balance/APR/row order) & blank APR normalization',
  wsIn['F8']?.f?.includes('N(B8)') &&
    wsIn['F8']?.f?.includes('N(C8)') &&
    wsIn['G8']?.f?.includes('N(C8)') &&
    wsIn['G8']?.f?.includes('N(B8)')
);

check(
  '13. FIX 3: Strategy Comparison displays N/A for interest, repayment, and savings during Negative Amortization',
  wsComp['B9']?.f?.includes('"Negative Amortization","N/A"') &&
    wsComp['B10']?.f?.includes('"Negative Amortization","N/A"') &&
    wsComp['B11']?.f?.includes('"Negative Amortization","N/A"') &&
    wsComp['B12']?.f?.includes('"Negative Amortization","N/A"') &&
    wsComp['C9']?.f?.includes('"Negative Amortization","N/A"') &&
    wsComp['D9']?.f?.includes('"Negative Amortization","N/A"')
);

check(
  '14. FIX 4: Dashboard, Strategy Comparison, and Repayment Schedule match debtPayoff.ts EDATE(start, months) convention',
  wsSched['B5']?.f === "EDATE('Debt Inputs'!$B$3,A5)" &&
    wsComp['B7']?.f === 'IF(ISNUMBER(B6),IF(B6=0,"—",EDATE(\'Debt Inputs\'!$B$3,B6)),"—")' &&
    wsComp['C7']?.f === 'IF(ISNUMBER(C6),IF(C6=0,"—",EDATE(\'Debt Inputs\'!$B$3,C6)),"—")' &&
    wsDash['G13']?.f === 'IF(ISNUMBER(F13),EDATE(\'Debt Inputs\'!$B$3,F13),"—")'
);

// 8. Production fixes H-0, H-1, H-2, M-1, M-2, L-1, L-2
import fs from 'node:fs';
const staticWbBuf = fs.readFileSync('public/templates/02_US_Debt_Snowball.xlsx');
const staticWb = XLSX.read(staticWbBuf, { type: 'buffer', cellFormula: true, cellStyles: true });
check(
  '15. H-0 & Size: Static public/templates/02_US_Debt_Snowball.xlsx has all 5 sheets and is < 2.0 MB compressed',
  staticWb.SheetNames.join('|') === 'Dashboard|Debt Inputs|Repayment Schedule|Strategy Comparison|Instructions' &&
    staticWbBuf.length < 2 * 1024 * 1024,
  `bytes=${staticWbBuf.length}`
);

check(
  '16. H-1 & H-2 & M-2: Blank minimum normalized via N(), delayed neg-amort halt, Dashboard individual N/A guard',
  wsSched['X5']?.f?.includes("N('Debt Inputs'!$D$8)") &&
    wsSched['V6']?.f === 'Z5' &&
    wsSched['W6']?.f?.includes('<=') &&
    wsDash['F13']?.f?.includes('$B$7="N/A"') &&
    wsDash['H13']?.f?.includes('$B$7="N/A"')
);

check(
  '17. L-2: Helper columns on Repayment Schedule and Strategy Comparison are marked hidden',
  staticWb.Sheets['Repayment Schedule']?.['!cols']?.[9]?.hidden === true &&
    staticWb.Sheets['Strategy Comparison']?.['!cols']?.[4]?.hidden === true
);

// 9. Formula-level evaluation of public/templates/02_US_Debt_Snowball.xlsx against simulateDebtPayoff & compareDebtStrategies
function createFormulaEvaluator(workbook) {
  const cache = new Map();
  const colToIdx = (col) => { let n = 0; for (const ch of col.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
  const idxToCol = (idx) => { let n = idx + 1, s = ''; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };
  const splitArgs = (str) => {
    const args = []; let depth = 0, inStr = false, cur = '';
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === '"') inStr = !inStr;
      if (!inStr) { if (ch === '(') depth++; else if (ch === ')') depth--; else if (ch === ',' && depth === 0) { args.push(cur.trim()); cur = ''; continue; } }
      cur += ch;
    }
    if (cur.trim() !== '') args.push(cur.trim());
    return args;
  };
  const parseRef = (ref, curSheet) => {
    const bang = ref.indexOf('!');
    let sheet = curSheet, cell = ref;
    if (bang !== -1) { sheet = ref.slice(0, bang).replace(/^'|'$/g, ''); cell = ref.slice(bang + 1); }
    return { sheet, addr: cell.replace(/\$/g, '') };
  };
  const expandRange = (rangeStr, curSheet) => {
    const bang = rangeStr.indexOf('!');
    let sheet = curSheet, rng = rangeStr;
    if (bang !== -1) { sheet = rangeStr.slice(0, bang).replace(/^'|'$/g, ''); rng = rangeStr.slice(bang + 1); }
    const [a, b] = rng.split(':').map((x) => x.replace(/\$/g, ''));
    const m1 = a.match(/^([A-Z]+)(\d+)$/i), m2 = b.match(/^([A-Z]+)(\d+)$/i);
    const c1 = colToIdx(m1[1]), r1 = +m1[2], c2 = colToIdx(m2[1]), r2 = +m2[2];
    const out = [];
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) out.push({ sheet, addr: `${idxToCol(c)}${r}` });
    return out;
  };
  const getVal = (sheet, addr) => {
    const key = `${sheet}!${addr}`;
    if (cache.has(key)) return cache.get(key);
    const cell = workbook.Sheets[sheet]?.[addr];
    if (!cell) { cache.set(key, ''); return ''; }
    if (cell.f) { const val = evalExpr(cell.f, sheet); cache.set(key, val); return val; }
    const v = cell.v ?? ''; cache.set(key, v); return v;
  };
  const evalArrayExpr = (expr, sheet) => {
    let s = expr.trim();
    while (s.startsWith('(') && s.endsWith(')')) {
      let d = 0, inQ = false, wraps = true;
      for (let i = 0; i < s.length; i++) {
        if (s[i] === '"') inQ = !inQ;
        if (!inQ) { if (s[i] === '(') d++; else if (s[i] === ')') { d--; if (d === 0 && i < s.length - 1) { wraps = false; break; } } }
      }
      if (!wraps) break;
      s = s.slice(1, -1).trim();
    }
    let depth = 0, inStr = false;
    for (let i = s.length - 1; i >= 0; i--) {
      if (s[i] === '"') inStr = !inStr;
      if (!inStr) {
        if (s[i] === ')') depth++; else if (s[i] === '(') depth--;
        else if (depth === 0 && s[i] === '+') {
          const L = evalArrayExpr(s.slice(0, i), sheet), R = evalArrayExpr(s.slice(i + 1), sheet);
          return L.map((v, idx) => Number(v) + Number(R[idx]));
        }
      }
    }
    depth = 0; inStr = false;
    for (let i = s.length - 1; i >= 0; i--) {
      if (s[i] === '"') inStr = !inStr;
      if (!inStr) {
        if (s[i] === ')') depth++; else if (s[i] === '(') depth--;
        else if (depth === 0 && s[i] === '*') {
          const L = evalArrayExpr(s.slice(0, i), sheet), R = evalArrayExpr(s.slice(i + 1), sheet);
          return L.map((v, idx) => Number(v) * Number(R[idx]));
        }
      }
    }
    const m = s.match(/^(.+?)(<=|>=|<>|=|<|>)(.+)$/);
    if (m) {
      const rng = expandRange(m[1].trim(), sheet), rhs = Number(evalExpr(m[3].trim(), sheet) || 0);
      return rng.map((c) => {
        const raw = getVal(c.sheet, c.addr); const lv = raw === '' ? 0 : Number(raw);
        if (m[2] === '=') return lv === rhs ? 1 : 0; if (m[2] === '<>') return lv !== rhs ? 1 : 0;
        if (m[2] === '<=') return lv <= rhs ? 1 : 0; if (m[2] === '>=') return lv >= rhs ? 1 : 0;
        if (m[2] === '<') return lv < rhs ? 1 : 0; return lv > rhs ? 1 : 0;
      });
    }
    return expandRange(s, sheet).map((c) => Number(getVal(c.sheet, c.addr) || 0));
  };
  const evalExpr = (expr, sheet) => {
    const s = expr.trim();
    if (!s) return 0;
    const fn = s.match(/^([A-Z0-9_]+)\(([\s\S]*)\)$/i);
    if (fn) {
      let depth = 0, inStr = false, matched = true;
      for (let i = fn[1].length; i < s.length; i++) {
        if (s[i] === '"') inStr = !inStr;
        if (!inStr) { if (s[i] === '(') depth++; else if (s[i] === ')') { depth--; if (depth === 0 && i < s.length - 1) { matched = false; break; } } }
      }
      if (matched) {
        const name = fn[1].toUpperCase(), args = splitArgs(fn[2]);
        if (name === 'N') { const v = evalExpr(args[0], sheet); return typeof v === 'number' ? v : (v === '' ? 0 : (Number(v) || 0)); }
        if (name === 'IF') return evalExpr(args[0], sheet) ? evalExpr(args[1], sheet) : (args[2] !== undefined ? evalExpr(args[2], sheet) : false);
        if (name === 'AND') return args.every((a) => Boolean(evalExpr(a, sheet)));
        if (name === 'OR') return args.some((a) => Boolean(evalExpr(a, sheet)));
        if (name === 'ISNUMBER') return typeof evalExpr(args[0], sheet) === 'number';
        if (name === 'ROUND') { const n = Number(evalExpr(args[0], sheet)), d = Number(evalExpr(args[1], sheet)), f = 10 ** d; return Math.round((n + Number.EPSILON) * f) / f; }
        if (name === 'MIN') return Math.min(...args.map((a) => Number(evalExpr(a, sheet))));
        if (name === 'MAX') return Math.max(...args.map((a) => Number(evalExpr(a, sheet))));
        if (name === 'SUM') return args.reduce((acc, a) => a.includes(':') ? acc + expandRange(a, sheet).reduce((x, c) => x + Number(getVal(c.sheet, c.addr) || 0), 0) : acc + Number(evalExpr(a, sheet) || 0), 0);
        if (name === 'SUMPRODUCT') return evalArrayExpr(args[0], sheet).reduce((a, b) => a + b, 0);
        if (name === 'SUMIF') {
          const critR = expandRange(args[0], sheet), crit = String(evalExpr(args[1], sheet)), sumR = args[2] ? expandRange(args[2], sheet) : critR;
          let sum = 0;
          for (let i = 0; i < critR.length; i++) {
            const v = Number(getVal(critR[i].sheet, critR[i].addr) || 0);
            const pass = crit.startsWith('<') ? v < Number(crit.slice(1)) : crit.startsWith('>') ? v > Number(crit.slice(1)) : v === Number(crit);
            if (pass) sum += Number(getVal(sumR[i].sheet, sumR[i].addr) || 0);
          }
          return sum;
        }
        if (name === 'COUNTIF') { const rng = expandRange(args[0], sheet), crit = String(evalExpr(args[1], sheet)); return rng.filter((c) => Number(getVal(c.sheet, c.addr) || 0) > Number(crit.slice(1))).length; }
        if (name === 'MATCH') { const l = evalExpr(args[0], sheet), rng = expandRange(args[1], sheet); for (let i = 0; i < rng.length; i++) if (getVal(rng[i].sheet, rng[i].addr) === l) return i + 1; return '#N/A'; }
        if (name === 'EDATE') { const st = evalExpr(args[0], sheet), m = Number(evalExpr(args[1], sheet)), d = st instanceof Date ? st : new Date(st), tm = d.getUTCFullYear() * 12 + d.getUTCMonth() + m; return `${Math.floor(tm / 12)}-${String((tm % 12) + 1).padStart(2, '0')}`; }
        if (name === 'TEXT' || name === 'REPT') return '';
      }
    }
    if (s.startsWith('"') && s.endsWith('"')) return s.slice(1, -1);
    if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
    if (/^('?[^'!]+'?!)??\$?[A-Z]{1,3}\$?\d+$/i.test(s)) { const { sheet: sh, addr } = parseRef(s, sheet); return getVal(sh, addr); }
    const findOp = (ops) => {
      let depth = 0, inStr = false;
      for (let i = s.length - 1; i >= 0; i--) {
        if (s[i] === '"') inStr = !inStr;
        if (!inStr) { if (s[i] === ')') depth++; else if (s[i] === '(') depth--; else if (depth === 0) for (const op of ops) if (s.slice(i - op.length + 1, i + 1) === op && i - op.length + 1 > 0) return { op, idx: i - op.length + 1 }; }
      }
      return null;
    };
    const cmp = findOp(['<=', '>=', '<>', '=', '<', '>']);
    if (cmp) {
      const l = evalExpr(s.slice(0, cmp.idx), sheet), r = evalExpr(s.slice(cmp.idx + cmp.op.length), sheet);
      if (cmp.op === '=') return l === r; if (cmp.op === '<>') return l !== r;
      if (cmp.op === '<=') return Number(l) <= Number(r); if (cmp.op === '>=') return Number(l) >= Number(r);
      if (cmp.op === '<') return Number(l) < Number(r); if (cmp.op === '>') return Number(l) > Number(r);
    }
    const amp = findOp(['&']); if (amp) return String(evalExpr(s.slice(0, amp.idx), sheet)) + String(evalExpr(s.slice(amp.idx + 1), sheet));
    const add = findOp(['+', '-']); if (add) { const l = Number(evalExpr(s.slice(0, add.idx), sheet) || 0), r = Number(evalExpr(s.slice(add.idx + 1), sheet) || 0); return add.op === '+' ? l + r : l - r; }
    const mul = findOp(['*', '/']); if (mul) { const l = Number(evalExpr(s.slice(0, mul.idx), sheet) || 0), r = Number(evalExpr(s.slice(mul.idx + 1), sheet) || 0); return mul.op === '*' ? l * r : l / r; }
    if (s.startsWith('(') && s.endsWith(')')) return evalExpr(s.slice(1, -1), sheet);
    return 0;
  };
  return { getVal };
}

function evalWorkbookScenario(strategy, extra, debts) {
  const wbCase = XLSX.read(staticWbBuf, { type: 'buffer', cellFormula: true, cellDates: true });
  const wsIn = wbCase.Sheets['Debt Inputs'];
  wsIn['B3'] = { t: 'd', v: new Date(Date.UTC(2026, 0, 1)) };
  wsIn['B4'] = { t: 's', v: strategy };
  wsIn['B5'] = { t: 'n', v: extra };
  for (let i = 0; i < 12; i++) {
    const r = 8 + i;
    wsIn[`A${r}`] = { t: 's', v: '' }; wsIn[`B${r}`] = { t: 'n', v: 0 }; wsIn[`C${r}`] = { t: 'n', v: 0 }; wsIn[`D${r}`] = { t: 'n', v: 0 };
  }
  debts.forEach((d, idx) => {
    const r = 8 + idx;
    wsIn[`A${r}`] = { t: 's', v: d.name };
    wsIn[`B${r}`] = { t: 'n', v: d.balance };
    wsIn[`C${r}`] = { t: 'n', v: d.apr / 100 };
    wsIn[`D${r}`] = { t: 'n', v: d.minimumPayment };
  });
  const ev = createFormulaEvaluator(wbCase);
  const monthly = [];
  for (let m = 0; m < 360; m++) {
    const r = 5 + m;
    const open = Number(ev.getVal('Repayment Schedule', `C${r}`) || 0);
    const interest = Number(ev.getVal('Repayment Schedule', `D${r}`) || 0);
    const minPay = Number(ev.getVal('Repayment Schedule', `E${r}`) || 0);
    const extraPay = Number(ev.getVal('Repayment Schedule', `F${r}`) || 0);
    const totalPay = Number(ev.getVal('Repayment Schedule', `G${r}`) || 0);
    const prinRed = Number(ev.getVal('Repayment Schedule', `H${r}`) || 0);
    const close = Number(ev.getVal('Repayment Schedule', `I${r}`) || 0);
    if (open > 0 || totalPay > 0 || close > 0) {
      monthly.push({ month: m + 1, open, interest, minPay, extraPay, totalPay, prinRed, close });
    }
    ev.getVal('Strategy Comparison', `H${17 + m}`);
    ev.getVal('Strategy Comparison', `DI${17 + m}`);
    ev.getVal('Strategy Comparison', `HJ${17 + m}`);
  }
  const individual = Array.from({ length: 12 }, (_, idx) => ({
    payoffMonth: ev.getVal('Dashboard', `F${13 + idx}`),
    payoffDate: ev.getVal('Dashboard', `G${13 + idx}`),
    totalInterest: ev.getVal('Dashboard', `H${13 + idx}`)
  }));
  return {
    months: ev.getVal('Dashboard', 'B7'),
    interest: ev.getVal('Dashboard', 'B8'),
    repaid: ev.getVal('Dashboard', 'D8'),
    snowInterest: ev.getVal('Strategy Comparison', 'B9'),
    avaInterest: ev.getVal('Strategy Comparison', 'C9'),
    minStatus: ev.getVal('Strategy Comparison', 'D5'),
    monthly,
    individual
  };
}

// Exact reproduction scenario: Debt 1 ($1,000 @ 0%, min $200) + Debt 2 ($17,000 @ 24%, min $150), extra $100
const reproDebts = [
  { id: '1', name: 'Debt 1', balance: 1000, apr: 0, minimumPayment: 200 },
  { id: '2', name: 'Debt 2', balance: 17000, apr: 24, minimumPayment: 150 }
];
const reproWb = evalWorkbookScenario('Avalanche', 100, reproDebts);
const reproRef = compareDebtStrategies(reproDebts, { strategy: 'avalanche', extraMonthlyPayment: 100, startDate: '2026-01-01', maxMonths: 360 });
const reproSimMin = simulateDebtPayoff(reproDebts, { strategy: 'avalanche', extraMonthlyPayment: 0, startDate: '2026-01-01', maxMonths: 360 });
check(
  '18. Delayed multi-debt neg-amort reproduction: Ava=81mo/$18286.65, Snow=$18360.70, Min=Negative Amortization',
  reproWb.months === 81 &&
    Math.abs(reproWb.interest - reproRef.avalanche.totalInterestPayable) < 0.01 &&
    Math.abs(reproWb.snowInterest - reproRef.snowball.totalInterestPayable) < 0.01 &&
    reproWb.minStatus === 'Negative Amortization' &&
    reproSimMin.status === 'negative_amortization',
  JSON.stringify(reproWb)
);

// Month-1 negative amortization ($10,000 @ 24%, min $150, extra $0)
const m1NegWb = evalWorkbookScenario('Snowball', 0, [{ id: '1', name: 'Neg', balance: 10000, apr: 24, minimumPayment: 150 }]);
check(
  '19. Month-1 negative amortization halts without runaway interest & reports N/A',
  m1NegWb.months === 'N/A' && m1NegWb.interest === 'N/A' && m1NegWb.minStatus === 'Negative Amortization',
  JSON.stringify(m1NegWb)
);

// Fully paid portfolio (0 balances -> No Active Debts)
const paidWb = evalWorkbookScenario('Snowball', 0, []);
check(
  '20. Fully paid portfolio (0 balances) reports No Active Debts with 0 months & $0 interest',
  paidWb.months === 0 && paidWb.interest === 0 && paidWb.minStatus === 'No Active Debts',
  JSON.stringify(paidWb)
);

// Zero-interest debts ($400 @ 0% + $1000 @ 0%, extra $150)
const zeroWb = evalWorkbookScenario('Snowball', 150, [
  { id: '1', name: 'Z1', balance: 400, apr: 0, minimumPayment: 50 },
  { id: '2', name: 'Z2', balance: 1000, apr: 0, minimumPayment: 50 }
]);
check(
  '21. Zero-interest debts pay off in 6 months with $0 interest and Paid Off Minimums-Only status',
  zeroWb.months === 6 && zeroWb.interest === 0 && zeroWb.repaid === 1400 && zeroWb.minStatus === 'Paid Off',
  JSON.stringify(zeroWb)
);

console.log(`\n--- Phase 1–7 Consistency, OOXML & Usability Regression Tests ---`);

function assertMatchesEngine(label, strategy, extra, debts) {
  const wbRes = evalWorkbookScenario(strategy, extra, debts);
  const sim = simulateDebtPayoff(debts, {
    strategy: strategy.toLowerCase(),
    extraMonthlyPayment: extra,
    startDate: '2026-01-01',
    maxMonths: 360
  });
  let maxDiff = 0;
  const lenOk = wbRes.monthly.length === sim.schedule.length;
  for (let i = 0; i < Math.min(wbRes.monthly.length, sim.schedule.length); i++) {
    const w = wbRes.monthly[i];
    const s = sim.schedule[i];
    const diffs = [
      Math.abs(w.open - s.openingTotalBalance),
      Math.abs(w.interest - s.totalInterest),
      Math.abs(w.minPay - s.totalMinimumPaid),
      Math.abs(w.extraPay - s.totalExtraPaid),
      Math.abs(w.totalPay - s.totalPayment),
      Math.abs(w.prinRed - s.totalPrincipalReduction),
      Math.abs(w.close - s.closingTotalBalance)
    ];
    maxDiff = Math.max(maxDiff, ...diffs);
  }
  const ok =
    lenOk &&
    maxDiff <= 0.01 &&
    wbRes.months === sim.totalMonths &&
    Math.abs(wbRes.interest - sim.totalInterestPayable) <= 0.01;
  check(
    label,
    ok,
    `wbMonths=${wbRes.months} simMonths=${sim.totalMonths} wbInt=${wbRes.interest} simInt=${sim.totalInterestPayable} maxMonthDiff=${maxDiff.toFixed(4)}`
  );
}

// 22. 3 debts with balance crossing
assertMatchesEngine('22. H-A: 3 debts Snowball with balance crossing matches simulateDebtPayoff()', 'Snowball', 250, [
  { id: '1', name: 'LowAPR Small', balance: 1500, apr: 4, minimumPayment: 100 },
  { id: '2', name: 'HighAPR Mid', balance: 1650, apr: 24, minimumPayment: 40 },
  { id: '3', name: 'Auto', balance: 4200, apr: 8.5, minimumPayment: 120 }
]);

// 23. 8 debts Snowball
assertMatchesEngine('23. H-A: 8 debts Snowball matches simulateDebtPayoff()', 'Snowball', 350, [
  { id: '1', name: 'D1', balance: 950, apr: 18, minimumPayment: 35 },
  { id: '2', name: 'D2', balance: 1100, apr: 0, minimumPayment: 150 },
  { id: '3', name: 'D3', balance: 2400, apr: 22.9, minimumPayment: 65 },
  { id: '4', name: 'D4', balance: 2400, apr: 12.5, minimumPayment: 65 },
  { id: '5', name: 'D5', balance: 3900, apr: 7.2, minimumPayment: 90 },
  { id: '6', name: 'D6', balance: 5200, apr: 15.0, minimumPayment: 110 },
  { id: '7', name: 'D7', balance: 6800, apr: 5.5, minimumPayment: 140 },
  { id: '8', name: 'D8', balance: 9100, apr: 9.9, minimumPayment: 185 }
]);

// 24. 10 debts Snowball
assertMatchesEngine('24. H-A: 10 debts Snowball matches simulateDebtPayoff()', 'Snowball', 400, [
  { id: '1', name: 'D1', balance: 600, apr: 24, minimumPayment: 30 },
  { id: '2', name: 'D2', balance: 1200, apr: 19, minimumPayment: 40 },
  { id: '3', name: 'D3', balance: 1250, apr: 28, minimumPayment: 35 },
  { id: '4', name: 'D4', balance: 2100, apr: 0, minimumPayment: 100 },
  { id: '5', name: 'D5', balance: 2800, apr: 14, minimumPayment: 70 },
  { id: '6', name: 'D6', balance: 3400, apr: 21, minimumPayment: 80 },
  { id: '7', name: 'D7', balance: 4500, apr: 6, minimumPayment: 110 },
  { id: '8', name: 'D8', balance: 5900, apr: 11, minimumPayment: 130 },
  { id: '9', name: 'D9', balance: 7300, apr: 4.5, minimumPayment: 150 },
  { id: '10', name: 'D10', balance: 8800, apr: 8.2, minimumPayment: 175 }
]);

// 25. 12 debts Snowball with balance crossings, equal balances & 0% APRs
assertMatchesEngine('25. H-A: 12 debts Snowball (crossings, equal balances, 0% APRs) matches simulateDebtPayoff()', 'Snowball', 500, [
  { id: '1', name: 'D1', balance: 500, apr: 0, minimumPayment: 50 },
  { id: '2', name: 'D2', balance: 500, apr: 0, minimumPayment: 50 },
  { id: '3', name: 'D3', balance: 1200, apr: 3.5, minimumPayment: 180 },
  { id: '4', name: 'D4', balance: 1250, apr: 29.99, minimumPayment: 35 },
  { id: '5', name: 'D5', balance: 2000, apr: 18.5, minimumPayment: 60 },
  { id: '6', name: 'D6', balance: 2000, apr: 22.0, minimumPayment: 60 },
  { id: '7', name: 'D7', balance: 3300, apr: 12.0, minimumPayment: 85 },
  { id: '8', name: 'D8', balance: 4400, apr: 0, minimumPayment: 120 },
  { id: '9', name: 'D9', balance: 5100, apr: 9.5, minimumPayment: 110 },
  { id: '10', name: 'D10', balance: 6700, apr: 16.2, minimumPayment: 145 },
  { id: '11', name: 'D11', balance: 8200, apr: 5.8, minimumPayment: 160 },
  { id: '12', name: 'D12', balance: 10500, apr: 7.4, minimumPayment: 200 }
]);

// 26. Phase 2 (M-4): Dashboard preserves payoff month for debt paid off before delayed negative amortization
const m4Debts = [
  { id: '1', name: 'D1', balance: 600, apr: 0, minimumPayment: 200 },
  { id: '2', name: 'D2', balance: 17000, apr: 24, minimumPayment: 150 }
];
const m4Wb = evalWorkbookScenario('Snowball', 0, m4Debts);
check(
  '26. M-4: Dashboard preserves payoff month (3) & interest ($0) for paid debt during delayed negative amortization',
  m4Wb.months === 'N/A' &&
    m4Wb.individual[0].payoffMonth === 3 &&
    m4Wb.individual[0].totalInterest === 0 &&
    m4Wb.individual[1].payoffMonth === 'N/A' &&
    m4Wb.individual[1].totalInterest === 'N/A',
  JSON.stringify({ months: m4Wb.months, d1: m4Wb.individual[0], d2: m4Wb.individual[1] })
);

// 27. Phase 3 (M-2) & Phase 4 (M-3): Inspect actual OOXML workbook.xml calcPr & styles.xml blue inputs
import zlib from 'node:zlib';
function readZipEntry(zipBuf, targetName) {
  const eocd = zipBuf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const cdOff = zipBuf.readUInt32LE(eocd + 16);
  const count = zipBuf.readUInt16LE(eocd + 10);
  let pos = cdOff;
  for (let i = 0; i < count; i++) {
    const method = zipBuf.readUInt16LE(pos + 10);
    const compSize = zipBuf.readUInt32LE(pos + 20);
    const nameLen = zipBuf.readUInt16LE(pos + 28);
    const extraLen = zipBuf.readUInt16LE(pos + 30);
    const commentLen = zipBuf.readUInt16LE(pos + 32);
    const localOff = zipBuf.readUInt32LE(pos + 42);
    const name = zipBuf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    pos += 46 + nameLen + extraLen + commentLen;
    if (name === targetName) {
      const lnl = zipBuf.readUInt16LE(localOff + 26);
      const lel = zipBuf.readUInt16LE(localOff + 28);
      const raw = zipBuf.subarray(localOff + 30 + lnl + lel, localOff + 30 + lnl + lel + compSize);
      return (method === 8 ? zlib.inflateRawSync(raw) : raw).toString('utf8');
    }
  }
  return '';
}

const wbXml = readZipEntry(staticWbBuf, 'xl/workbook.xml');
check(
  '27. M-2: xl/workbook.xml has calcMode="auto", fullCalcOnLoad="1", and forceFullCalc="1"',
  wbXml.includes('calcMode="auto"') && wbXml.includes('fullCalcOnLoad="1"') && wbXml.includes('forceFullCalc="1"'),
  wbXml.slice(wbXml.indexOf('<calcPr'))
);

const stylesXml = readZipEntry(staticWbBuf, 'xl/styles.xml');
const sheet2Xml = readZipEntry(staticWbBuf, 'xl/worksheets/sheet2.xml');
const b8StyleMatch = sheet2Xml.match(/<c r="B8"[^>]*\bs="(\d+)"/);
const b8StyleIdx = b8StyleMatch ? Number(b8StyleMatch[1]) : -1;
const cellXfsList = [...stylesXml.matchAll(/<xf\b([^>]*)\/>/g)]
  .filter((m) => stylesXml.indexOf(m[0]) > stylesXml.indexOf('<cellXfs'))
  .map((m) => m[1]);
const b8Xf = cellXfsList[b8StyleIdx] || '';
check(
  '28. M-3: Blue input styling (FFDBEAFE fill & FF1D4ED8 font) is present in styles.xml & applied to Debt Inputs!B8',
  stylesXml.includes('FFDBEAFE') && stylesXml.includes('FF1D4ED8') && b8StyleIdx > 5 && b8Xf.includes('applyFill="1"'),
  `b8StyleIdx=${b8StyleIdx} b8Xf=${b8Xf}`
);

// 29. Phase 5 (L-3): All 60 V:CC columns + helper columns on Repayment Schedule are hidden
const schedCols = staticWb.Sheets['Repayment Schedule']?.['!cols'] || [];
const allHelpersHidden =
  schedCols.slice(0, 9).every((c) => !c?.hidden) &&
  schedCols.slice(9, 105).every((c) => c?.hidden === true);
check(
  '29. L-3: Repayment Schedule keeps A:I visible and hides all helper columns J:DA (including V:CC)',
  schedCols.length === 105 && allHelpersHidden,
  `totalCols=${schedCols.length}`
);

// 30. Phase 6: Instructions wording ("Select"), multi-period neg-amort copy, and date-only Start Date (no 05:30)
const staticIn = staticWb.Sheets['Debt Inputs'];
const staticInst = staticWb.Sheets['Instructions'];
check(
  '30. Phase 6: Date-only Start Date serial (no time fraction) and updated Select / multi-period negative amortization copy',
  Number.isInteger(staticIn['B3']?.v) &&
    staticIn['B3']?.z === 'yyyy-mm-dd' &&
    String(staticIn['C4']?.v).includes('Select') &&
    String(staticInst['A6']?.v).includes('select') &&
    String(staticInst['A13']?.v).includes('360-month schedule'),
  `B3=${staticIn['B3']?.v} (${staticIn['B3']?.z})`
);

// 31. Objective 2 & 3: Client-side enhanced fallback produces identical OOXML XML across all ZIP entries
const rawClientArr = XLSX.write(wb, { type: 'array', bookType: 'xlsx', compression: true, cellStyles: true });
const clientEnhanced = Buffer.from(await enhanceDebtSnowballXlsxBytes(new Uint8Array(rawClientArr)));
const ooxmlEntriesToCompare = [
  'xl/workbook.xml',
  'xl/styles.xml',
  'xl/worksheets/sheet1.xml',
  'xl/worksheets/sheet2.xml',
  'xl/worksheets/sheet3.xml',
  'xl/worksheets/sheet4.xml',
  'xl/worksheets/sheet5.xml'
];
const clientMismatches = ooxmlEntriesToCompare.filter(
  (name) => readZipEntry(staticWbBuf, name) !== readZipEntry(clientEnhanced, name)
);
check(
  '31. Client-side enhanced fallback matches static workbook across workbook.xml, styles.xml, and sheet1..5.xml',
  clientMismatches.length === 0,
  `mismatches=${clientMismatches.join(',') || 'none'} clientBytes=${clientEnhanced.length}`
);

console.log(`\n========================================`);
console.log(`EXCEL WORKBOOK VALIDATION: ${passed} passed, ${failed} failed (Total ${passed + failed})`);
console.log(`========================================`);
if (failed > 0) process.exit(1);
