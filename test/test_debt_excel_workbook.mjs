import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { buildDebtSnowballWorkbook } from '../src/utils/debtExcelWorkbook.ts';
import { compareDebtStrategies } from '../src/utils/debtPayoff.ts';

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
    wsIn['F8']?.f?.includes('COUNTIFS') &&
    wsIn['G8']?.f?.includes('COUNTIFS') &&
    wsIn['H8']?.f === 'IF($B$4="Avalanche",G8,F8)'
);

check(
  '6. Repayment Schedule has all 360 months (rows 5..364) with Opening, Interest, Min, Extra, Total, Principal, Closing',
  wsSched['A5']?.v === 1 &&
    wsSched['A364']?.v === 360 &&
    wsSched['B5']?.f === "EDATE('Debt Inputs'!$B$3,A5)" &&
    wsSched['V5']?.f === "'Debt Inputs'!$B$8" &&
    wsSched['V6']?.f === 'Z5' &&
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
    wsSched['Y5']?.f?.includes('SUMIF(\'Debt Inputs\'!$B$8:$B$19,">0",\'Debt Inputs\'!$D$8:$D$19)') &&
    wsComp['X17']?.f?.includes('SUMIF(\'Debt Inputs\'!$B$8:$B$19,">0",\'Debt Inputs\'!$D$8:$D$19)') &&
    wsComp['DA17']?.f?.includes('SUMIF(\'Debt Inputs\'!$B$8:$B$19,">0",\'Debt Inputs\'!$D$8:$D$19)') &&
    wsComp['GD17']?.f?.includes('SUMIF(\'Debt Inputs\'!$B$8:$B$19,">0",\'Debt Inputs\'!$D$8:$D$19)')
);

check(
  '12. FIX 2: Snowball & Avalanche rank formulas implement 3-level tie-breakers (balance/APR/row order)',
  wsIn['F8']?.f?.includes('$B$8:$B$19,B8,$C$8:$C$19,">"&C8') &&
    wsIn['F8']?.f?.includes('$C$8:C8,C8') &&
    wsIn['G8']?.f?.includes('$C$8:$C$19,C8,$B$8:$B$19,"<"&B8') &&
    wsIn['G8']?.f?.includes('$B$8:B8,B8,$C$8:C8,C8')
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

console.log(`\n========================================`);
console.log(`EXCEL WORKBOOK VALIDATION: ${passed} passed, ${failed} failed (Total ${passed + failed})`);
console.log(`========================================`);
if (failed > 0) process.exit(1);
