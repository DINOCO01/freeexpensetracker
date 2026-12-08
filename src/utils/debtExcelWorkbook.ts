/**
 * Standalone, macro-free 5-worksheet Debt Snowball & Avalanche Excel Workbook generator.
 * Uses classic Excel & Google Sheets compatible formulas (no Excel 365-only functions).
 */

const MAX_DEBTS = 12;
const MAX_MONTHS = 360;

const CURRENCY_FMT = '"$"#,##0.00';
const PERCENT_FMT = '0.00%';
const DATE_FMT = 'mmm yyyy';
const FULL_DATE_FMT = 'yyyy-mm-dd';
const INT_FMT = '#,##0';

function colLetter(colIndexZeroBased: number): string {
  let n = colIndexZeroBased + 1;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function setCell(ws: any, r: number, c: number, cell: any, XLSX: any): void {
  const addr = XLSX.utils.encode_cell({ r, c });
  ws[addr] = cell;
}

function setText(ws: any, r: number, c: number, v: string, XLSX: any): void {
  setCell(ws, r, c, { t: 's', v }, XLSX);
}

function setNum(ws: any, r: number, c: number, v: number, XLSX: any, z?: string): void {
  const cell: any = { t: 'n', v };
  if (z) cell.z = z;
  setCell(ws, r, c, cell, XLSX);
}

function setFormula(
  ws: any,
  r: number,
  c: number,
  f: string,
  XLSX: any,
  z?: string,
  isStringResult = false
): void {
  const cell: any = { t: isStringResult ? 's' : 'n', v: isStringResult ? '' : 0, f };
  if (z) cell.z = z;
  setCell(ws, r, c, cell, XLSX);
}

function finalizeSheet(
  ws: any,
  maxRow: number,
  maxCol: number,
  colConfigs: Array<number | { wch: number; hidden?: boolean }>,
  XLSX: any
): void {
  ws['!ref'] = XLSX.utils.encode_range({
    s: { r: 0, c: 0 },
    e: { r: maxRow, c: maxCol }
  });
  ws['!cols'] = colConfigs.map((cfg) => (typeof cfg === 'number' ? { wch: cfg } : cfg));
}

function buildDebtInputsSheet(XLSX: any): any {
  const ws: any = {};

  setText(ws, 0, 0, 'DEBT INPUTS & STRATEGY CONFIGURATION', XLSX);
  setText(ws, 1, 0, 'Enter up to 12 debt accounts below. Edit blue/input values only; formula columns update automatically.', XLSX);

  // Global configuration (rows 2..4 -> Excel rows 3..5)
  setText(ws, 2, 0, 'Start Date:', XLSX);
  setCell(ws, 2, 1, { t: 'd', v: new Date(Date.UTC(2026, 11, 1)), z: FULL_DATE_FMT }, XLSX);
  setText(ws, 2, 2, 'Format: YYYY-MM-DD', XLSX);

  setText(ws, 3, 0, 'Active Strategy:', XLSX);
  setText(ws, 3, 1, 'Snowball', XLSX);
  setText(ws, 3, 2, 'Type "Snowball" or "Avalanche" (drives Dashboard & Schedule)', XLSX);

  setText(ws, 4, 0, 'Extra Monthly Payment ($):', XLSX);
  setNum(ws, 4, 1, 300, XLSX, CURRENCY_FMT);
  setText(ws, 4, 2, 'Shared additional monthly budget above minimums', XLSX);

  // Table headers (row 6 -> Excel row 7)
  const headers = [
    'Debt Name / Creditor',
    'Starting Balance ($)',
    'APR (%)',
    'Minimum Monthly Payment ($)',
    'Month 1 Interest ($)',
    'Snowball Rank',
    'Avalanche Rank',
    'Active Rank'
  ];
  headers.forEach((h, c) => setText(ws, 6, c, h, XLSX));

  const sampleDebts: Array<[string, number, number, number]> = [
    ['Credit Card A (Store Card)', 1200, 0.2499, 45],
    ['Credit Card B (Rewards)', 3400, 0.1999, 95],
    ['Auto Loan (Used Car)', 8500, 0.065, 220],
    ['Student Loan', 14200, 0.048, 160]
  ];

  // 12 debt slots: zero-based rows 7..18 -> Excel rows 8..19
  for (let i = 0; i < MAX_DEBTS; i++) {
    const r = 7 + i;
    const exRow = r + 1;
    const sample = sampleDebts[i];

    setText(ws, r, 0, sample ? sample[0] : `Debt Account ${i + 1}`, XLSX);
    setNum(ws, r, 1, sample ? sample[1] : 0, XLSX, CURRENCY_FMT);
    setNum(ws, r, 2, sample ? sample[2] : 0, XLSX, PERCENT_FMT);
    setNum(ws, r, 3, sample ? sample[3] : 0, XLSX, CURRENCY_FMT);

    // Month 1 Interest (H-1/M-1 safe: normalize blank balance/APR via N())
    setFormula(ws, r, 4, `IF(N(B${exRow})>0,ROUND(N(B${exRow})*N(C${exRow})/12,2),0)`, XLSX, CURRENCY_FMT);

    // Snowball Rank (lowest positive balance = 1; tie-breaker: highest APR, then row order; blank APR = 0% -> Rank 1)
    setFormula(
      ws,
      r,
      5,
      `IF(N(B${exRow})<=0,99,1+SUMPRODUCT(($B$8:$B$19>0)*($B$8:$B$19<N(B${exRow})))+SUMPRODUCT(($B$8:$B$19=N(B${exRow}))*($C$8:$C$19>N(C${exRow})))+SUMPRODUCT(($B$8:B${exRow}=N(B${exRow}))*($C$8:C${exRow}=N(C${exRow})))-1)`,
      XLSX,
      INT_FMT
    );

    // Avalanche Rank (highest APR = 1; tie-breaker: lowest balance, then row order; blank APR = 0% -> Rank 1)
    setFormula(
      ws,
      r,
      6,
      `IF(N(B${exRow})<=0,99,1+SUMPRODUCT(($B$8:$B$19>0)*($C$8:$C$19>N(C${exRow})))+SUMPRODUCT(($B$8:$B$19>0)*($C$8:$C$19=N(C${exRow}))*($B$8:$B$19<N(B${exRow})))+SUMPRODUCT(($B$8:B${exRow}=N(B${exRow}))*($C$8:C${exRow}=N(C${exRow})))-1)`,
      XLSX,
      INT_FMT
    );

    // Active Rank based on B4
    setFormula(ws, r, 7, `IF($B$4="Avalanche",G${exRow},F${exRow})`, XLSX, INT_FMT);
  }

  // Totals Row (row 19 -> Excel row 20)
  setText(ws, 19, 0, 'TOTALS / PORTFOLIO SUMMARY', XLSX);
  setFormula(ws, 19, 1, 'SUM(B8:B19)', XLSX, CURRENCY_FMT);
  setFormula(ws, 19, 2, 'IF(B20>0,SUMPRODUCT(B8:B19,C8:C19)/B20,0)', XLSX, PERCENT_FMT);
  setFormula(ws, 19, 3, 'SUMIF(B8:B19,">0",D8:D19)', XLSX, CURRENCY_FMT);
  setFormula(ws, 19, 4, 'SUM(E8:E19)', XLSX, CURRENCY_FMT);
  setFormula(ws, 19, 5, 'COUNTIF(B8:B19,">0")', XLSX, INT_FMT);

  finalizeSheet(ws, 20, 7, [30, 20, 12, 24, 20, 15, 15, 14], XLSX);
  return ws;
}

/**
 * Helper to write a 360-month amortization block (used for Repayment Schedule AND
 * independent Snowball / Avalanche / Minimums-Only engines on Strategy Comparison).
 */
function writeAmortizationBlock(
  ws: any,
  XLSX: any,
  opts: {
    headerRow: number; // 0-based row for column headers (rank helper goes at headerRow - 1)
    firstMonthRow: number; // 0-based row for Month 1
    startCol: number; // 0-based starting column for summary (9 cols: Month..Closing)
    rankFormulaForSlot: (debtExcelRow: number) => string;
    extraBudgetRef: string;
    includeDateCol: boolean;
  }
): {
  summaryCols: {
    month: string;
    open: string;
    interest: string;
    minPay: string;
    extraPay: string;
    totalPay: string;
    prinRed: string;
    close: string;
  };
  perDebtCloseCols: string[];
  perDebtIntCols: string[];
  firstExcelRow: number;
  lastExcelRow: number;
} {
  const { headerRow, firstMonthRow, startCol, rankFormulaForSlot, extraBudgetRef, includeDateCol } = opts;
  const rankRow = headerRow - 1;
  const rankExRow = rankRow + 1;
  const firstExRow = firstMonthRow + 1;
  const lastExRow = firstExRow + MAX_MONTHS - 1;

  const summaryHeaders = includeDateCol
    ? [
        'Month #',
        'Date',
        'Opening Balance ($)',
        'Monthly Interest ($)',
        'Minimum Payments ($)',
        'Extra / Rollover ($)',
        'Total Payment ($)',
        'Principal Reduction ($)',
        'Closing Balance ($)'
      ]
    : [
        'Month #',
        'Opening Balance ($)',
        'Monthly Interest ($)',
        'Minimum Payments ($)',
        'Extra / Rollover ($)',
        'Total Payment ($)',
        'Principal Reduction ($)',
        'Closing Balance ($)'
      ];

  summaryHeaders.forEach((h, idx) => setText(ws, headerRow, startCol + idx, h, XLSX));

  const offset = includeDateCol ? 1 : 0;
  const cMonth = colLetter(startCol);
  const cDate = includeDateCol ? colLetter(startCol + 1) : '';
  const cOpen = colLetter(startCol + 1 + offset);
  const cInt = colLetter(startCol + 2 + offset);
  const cMin = colLetter(startCol + 3 + offset);
  const cExtra = colLetter(startCol + 4 + offset);
  const cTotal = colLetter(startCol + 5 + offset);
  const cPrin = colLetter(startCol + 6 + offset);
  const cClose = colLetter(startCol + 7 + offset);

  // Contiguous helper block for RemAfterMin_1..12 (for SUMIF priority allocation)
  const remStartCol = startCol + 8 + offset;
  const remEndCol = remStartCol + MAX_DEBTS - 1;
  const cRemStart = colLetter(remStartCol);
  const cRemEnd = colLetter(remEndCol);

  // Per-debt detail blocks start right after the 12-column RemAfterMin helper
  const detailStartCol = remEndCol + 1;
  const colsPerDebt = 5; // Open, Int, Min, Extra, Close

  const perDebtOpenCols: string[] = [];
  const perDebtIntCols: string[] = [];
  const perDebtMinCols: string[] = [];
  const perDebtExtraCols: string[] = [];
  const perDebtCloseCols: string[] = [];
  const remCols: string[] = [];

  for (let k = 0; k < MAX_DEBTS; k++) {
    const debtExRow = 8 + k;
    const rc = remStartCol + k;
    remCols.push(colLetter(rc));
    setFormula(ws, rankRow, rc, rankFormulaForSlot(debtExRow), XLSX, INT_FMT);
    setText(ws, headerRow, rc, `RemMin_${k + 1}`, XLSX);

    const dc = detailStartCol + k * colsPerDebt;
    const cDOpen = colLetter(dc);
    const cDInt = colLetter(dc + 1);
    const cDMin = colLetter(dc + 2);
    const cDExtra = colLetter(dc + 3);
    const cDClose = colLetter(dc + 4);

    perDebtOpenCols.push(cDOpen);
    perDebtIntCols.push(cDInt);
    perDebtMinCols.push(cDMin);
    perDebtExtraCols.push(cDExtra);
    perDebtCloseCols.push(cDClose);

    setFormula(ws, rankRow, dc, `'Debt Inputs'!A${debtExRow}`, XLSX);
    setText(ws, headerRow, dc, `D${k + 1} Open`, XLSX);
    setText(ws, headerRow, dc + 1, `D${k + 1} Int`, XLSX);
    setText(ws, headerRow, dc + 2, `D${k + 1} Min`, XLSX);
    setText(ws, headerRow, dc + 3, `D${k + 1} Extra`, XLSX);
    setText(ws, headerRow, dc + 4, `D${k + 1} Close`, XLSX);
  }

  for (let m = 0; m < MAX_MONTHS; m++) {
    const r = firstMonthRow + m;
    const exRow = r + 1;
    const prevExRow = exRow - 1;

    setNum(ws, r, startCol, m + 1, XLSX, INT_FMT);
    if (includeDateCol) {
      setFormula(ws, r, startCol + 1, `EDATE('Debt Inputs'!$B$3,${cMonth}${exRow})`, XLSX, DATE_FMT);
    }

    // Per-debt monthly formulas
    for (let k = 0; k < MAX_DEBTS; k++) {
      const debtExRow = 8 + k;
      const rc = remStartCol + k;
      const dc = detailStartCol + k * colsPerDebt;

      const cDOpen = perDebtOpenCols[k];
      const cDInt = perDebtIntCols[k];
      const cDMin = perDebtMinCols[k];
      const cDExtra = perDebtExtraCols[k];
      const cDClose = perDebtCloseCols[k];
      const cRem = remCols[k];

      const haltedExpr =
        m > 0
          ? `OR(AND(${cInt}${prevExRow}>0,${cTotal}${prevExRow}<=${cInt}${prevExRow}),AND(${cOpen}${prevExRow}>0,${cInt}${prevExRow}=0,${cTotal}${prevExRow}=0))`
          : '';

      // Opening balance (always preserves prior closing balance so halted debts never falsely read 0)
      if (m === 0) {
        setFormula(ws, r, dc, `N('Debt Inputs'!$B$${debtExRow})`, XLSX, CURRENCY_FMT);
      } else {
        setFormula(ws, r, dc, `${cDClose}${prevExRow}`, XLSX, CURRENCY_FMT);
      }

      // Monthly interest (halted to 0 after negative amortization triggers; blank APR normalized via N())
      const rawIntFormula = `IF(${cDOpen}${exRow}>0,ROUND(${cDOpen}${exRow}*N('Debt Inputs'!$C$${debtExRow})/12,2),0)`;
      setFormula(
        ws,
        r,
        dc + 1,
        m > 0 ? `IF(${haltedExpr},0,${rawIntFormula})` : rawIntFormula,
        XLSX,
        CURRENCY_FMT
      );

      // Mandatory minimum applied (H-1 fix: N() ensures blank minimum cell = 0; 0 if halted)
      const rawMinFormula = `IF(${cDOpen}${exRow}>0,MIN(${cDOpen}${exRow}+${cDInt}${exRow},N('Debt Inputs'!$D$${debtExRow})),0)`;
      setFormula(
        ws,
        r,
        dc + 2,
        m > 0 ? `IF(${haltedExpr},0,${rawMinFormula})` : rawMinFormula,
        XLSX,
        CURRENCY_FMT
      );

      // Remaining after minimum (contiguous helper for SUMIF priority allocation)
      setFormula(
        ws,
        r,
        rc,
        `MAX(0,ROUND(${cDOpen}${exRow}+${cDInt}${exRow}-${cDMin}${exRow},2))`,
        XLSX,
        CURRENCY_FMT
      );

      // Extra + rollover allocated sequentially by rank via SUMIF (0 if halted)
      const extraExpr = extraBudgetRef === '0' ? '0' : `N(${extraBudgetRef})`;
      const rawExtraFormula = `IF(${cRem}${exRow}<=0,0,MIN(${cRem}${exRow},MAX(0,(SUMIF('Debt Inputs'!$B$8:$B$19,">0",'Debt Inputs'!$D$8:$D$19)+${extraExpr}-${cMin}${exRow})-SUMIF($${cRemStart}$${rankExRow}:$${cRemEnd}$${rankExRow},"<"&${cRem}$${rankExRow},$${cRemStart}${exRow}:$${cRemEnd}${exRow}))))`;
      setFormula(
        ws,
        r,
        dc + 3,
        m > 0 ? `IF(${haltedExpr},0,${rawExtraFormula})` : rawExtraFormula,
        XLSX,
        CURRENCY_FMT
      );

      // Closing balance (never negative)
      setFormula(
        ws,
        r,
        dc + 4,
        `MAX(0,ROUND(${cDOpen}${exRow}+${cDInt}${exRow}-${cDMin}${exRow}-${cDExtra}${exRow},2))`,
        XLSX,
        CURRENCY_FMT
      );
    }

    // Portfolio monthly summary formulas
    const openSum = perDebtOpenCols.map((c) => `${c}${exRow}`).join('+');
    const intSum = perDebtIntCols.map((c) => `${c}${exRow}`).join('+');
    const minSum = perDebtMinCols.map((c) => `${c}${exRow}`).join('+');
    const extraSum = perDebtExtraCols.map((c) => `${c}${exRow}`).join('+');
    const closeSum = perDebtCloseCols.map((c) => `${c}${exRow}`).join('+');

    setFormula(ws, r, startCol + 1 + offset, openSum, XLSX, CURRENCY_FMT);
    setFormula(ws, r, startCol + 2 + offset, intSum, XLSX, CURRENCY_FMT);
    setFormula(ws, r, startCol + 3 + offset, minSum, XLSX, CURRENCY_FMT);
    setFormula(ws, r, startCol + 4 + offset, extraSum, XLSX, CURRENCY_FMT);
    setFormula(ws, r, startCol + 5 + offset, `${cMin}${exRow}+${cExtra}${exRow}`, XLSX, CURRENCY_FMT);
    setFormula(ws, r, startCol + 6 + offset, `${cOpen}${exRow}-${cClose}${exRow}`, XLSX, CURRENCY_FMT);
    setFormula(ws, r, startCol + 7 + offset, closeSum, XLSX, CURRENCY_FMT);
  }

  return {
    summaryCols: {
      month: cMonth,
      open: cOpen,
      interest: cInt,
      minPay: cMin,
      extraPay: cExtra,
      totalPay: cTotal,
      prinRed: cPrin,
      close: cClose
    },
    perDebtCloseCols,
    perDebtIntCols,
    firstExcelRow: firstExRow,
    lastExcelRow: lastExRow
  };
}

function buildRepaymentScheduleSheet(XLSX: any): { ws: any; meta: ReturnType<typeof writeAmortizationBlock> } {
  const ws: any = {};
  setText(ws, 0, 0, '360-MONTH AMORTIZATION SCHEDULE (DRIVEN BY ACTIVE STRATEGY IN DEBT INPUTS)', XLSX);
  setFormula(ws, 1, 0, `"Active Strategy: "&'Debt Inputs'!B4&" | Extra Budget: $"&TEXT('Debt Inputs'!B5,"#,##0.00")`, XLSX);

  const meta = writeAmortizationBlock(ws, XLSX, {
    headerRow: 3,
    firstMonthRow: 4,
    startCol: 0,
    rankFormulaForSlot: (debtExRow) => `'Debt Inputs'!H${debtExRow}`,
    extraBudgetRef: `'Debt Inputs'!$B$5`,
    includeDateCol: true
  });

  const colWidths = [
    10, 12, 18, 18, 18, 18, 18, 18, 18,
    ...Array(MAX_DEBTS).fill({ wch: 12, hidden: true }),
    ...Array(MAX_DEBTS * 5).fill(14)
  ];
  finalizeSheet(ws, 4 + MAX_MONTHS - 1, 9 + MAX_DEBTS + MAX_DEBTS * 5 - 1, colWidths, XLSX);
  return { ws, meta };
}

function buildStrategyComparisonSheet(XLSX: any): {
  ws: any;
  snowMeta: ReturnType<typeof writeAmortizationBlock>;
  avaMeta: ReturnType<typeof writeAmortizationBlock>;
  minMeta: ReturnType<typeof writeAmortizationBlock>;
} {
  const ws: any = {};

  setText(ws, 0, 0, 'STRATEGY COMPARISON: SNOWBALL VS. AVALANCHE VS. MINIMUMS ONLY', XLSX);
  setText(ws, 1, 0, 'All three strategies are calculated independently across 360 monthly periods.', XLSX);

  const compHeaders = ['Metric', 'Snowball (Smallest Balance)', 'Avalanche (Highest APR)', 'Minimums Only (Baseline)'];
  compHeaders.forEach((h, c) => setText(ws, 3, c, h, XLSX));

  // Hidden/below-fold independent 360-month engines starting at row 16 (header row 15, rank row 14)
  const snowMeta = writeAmortizationBlock(ws, XLSX, {
    headerRow: 15,
    firstMonthRow: 16,
    startCol: 0,
    rankFormulaForSlot: (r) => `'Debt Inputs'!F${r}`,
    extraBudgetRef: `'Debt Inputs'!$B$5`,
    includeDateCol: false
  });

  const avaBlockStart = 8 + MAX_DEBTS + MAX_DEBTS * 5 + 1;
  const avaMeta = writeAmortizationBlock(ws, XLSX, {
    headerRow: 15,
    firstMonthRow: 16,
    startCol: avaBlockStart,
    rankFormulaForSlot: (r) => `'Debt Inputs'!G${r}`,
    extraBudgetRef: `'Debt Inputs'!$B$5`,
    includeDateCol: false
  });

  const minBlockStart = avaBlockStart * 2;
  const minMeta = writeAmortizationBlock(ws, XLSX, {
    headerRow: 15,
    firstMonthRow: 16,
    startCol: minBlockStart,
    rankFormulaForSlot: (r) => `'Debt Inputs'!G${r}`,
    extraBudgetRef: '0',
    includeDateCol: false
  });

  const blocks = [
    { col: 1, m: snowMeta, hasExtra: true },
    { col: 2, m: avaMeta, hasExtra: true },
    { col: 3, m: minMeta, hasExtra: false }
  ];

  const metricLabels = [
    'Status',
    'Months to Debt-Free',
    'Estimated Debt-Free Date',
    'Total Starting Debt ($)',
    'Total Interest Payable ($)',
    'Total Repayment ($)',
    'Interest Saved vs. Minimums ($)',
    'Months Saved vs. Minimums'
  ];
  metricLabels.forEach((lbl, idx) => setText(ws, 4 + idx, 0, lbl, XLSX));

  const minCloseRange = `${minMeta.summaryCols.close}${minMeta.firstExcelRow}:${minMeta.summaryCols.close}${minMeta.lastExcelRow}`;
  const minIntRange = `${minMeta.summaryCols.interest}${minMeta.firstExcelRow}:${minMeta.summaryCols.interest}${minMeta.lastExcelRow}`;

  for (const b of blocks) {
    const c = b.col;
    const s = b.m.summaryCols;
    const fRow = b.m.firstExcelRow;
    const lRow = b.m.lastExcelRow;
    const closeRange = `${s.close}${fRow}:${s.close}${lRow}`;
    const intRange = `${s.interest}${fRow}:${s.interest}${lRow}`;
    const payRange = `${s.totalPay}${fRow}:${s.totalPay}${lRow}`;
    const budgetExpr = b.hasExtra ? `('Debt Inputs'!$D$20+N('Debt Inputs'!$B$5))` : `'Debt Inputs'!$D$20`;

    // Row 5: Status (detects both Month 1 and delayed multi-debt negative amortization)
    setFormula(
      ws,
      4,
      c,
      `IF('Debt Inputs'!$B$20<=0,"No Active Debts",IF(OR(AND('Debt Inputs'!$E$20>0,${budgetExpr}<='Debt Inputs'!$E$20),AND(${s.close}${lRow}>0,${s.interest}${lRow}>=${s.totalPay}${lRow})),"Negative Amortization",IF(${s.close}${lRow}>0,"Exceeds 360 Months","Paid Off")))`,
      XLSX
    );

    // Row 6: Months to Debt-Free
    setFormula(
      ws,
      5,
      c,
      `IF('Debt Inputs'!$B$20<=0,0,IF(${colLetter(c)}5="Negative Amortization","N/A",IF(${s.close}${lRow}>0,"360+",MATCH(0,${closeRange},0))))`,
      XLSX,
      INT_FMT
    );

    // Row 7: Debt-Free Date
    setFormula(
      ws,
      6,
      c,
      `IF(ISNUMBER(${colLetter(c)}6),IF(${colLetter(c)}6=0,"—",EDATE('Debt Inputs'!$B$3,${colLetter(c)}6)),"—")`,
      XLSX,
      DATE_FMT
    );

    // Row 8: Starting Debt
    setFormula(ws, 7, c, `'Debt Inputs'!$B$20`, XLSX, CURRENCY_FMT);

    // Row 9: Total Interest Payable
    setFormula(
      ws,
      8,
      c,
      `IF('Debt Inputs'!$B$20<=0,0,IF(${colLetter(c)}5="Negative Amortization","N/A",SUM(${intRange})))`,
      XLSX,
      CURRENCY_FMT
    );

    // Row 10: Total Repayment
    setFormula(
      ws,
      9,
      c,
      `IF('Debt Inputs'!$B$20<=0,0,IF(${colLetter(c)}5="Negative Amortization","N/A",SUM(${payRange})))`,
      XLSX,
      CURRENCY_FMT
    );

    // Row 11: Interest Saved vs Minimums
    setFormula(
      ws,
      10,
      c,
      `IF(${colLetter(c)}5="Negative Amortization","N/A",IF(AND(ISNUMBER(${colLetter(c)}6),ISNUMBER($D$6)),MAX(0,$D$9-${colLetter(c)}9),0))`,
      XLSX,
      CURRENCY_FMT
    );

    // Row 12: Months Saved vs Minimums
    setFormula(
      ws,
      11,
      c,
      `IF(${colLetter(c)}5="Negative Amortization","N/A",IF(AND(ISNUMBER(${colLetter(c)}6),ISNUMBER($D$6)),MAX(0,$D$6-${colLetter(c)}6),0))`,
      XLSX,
      INT_FMT
    );
  }

  setText(ws, 13, 0, 'INDEPENDENT 360-MONTH CALCULATION ENGINES (DO NOT EDIT BELOW THIS ROW)', XLSX);

  const totalCols = minBlockStart + avaBlockStart;
  finalizeSheet(
    ws,
    16 + MAX_MONTHS - 1,
    totalCols - 1,
    [32, 26, 26, 26, ...Array(totalCols - 4).fill({ wch: 14, hidden: true })],
    XLSX
  );
  return { ws, snowMeta, avaMeta, minMeta };
}

function buildDashboardSheet(
  XLSX: any,
  schedMeta: ReturnType<typeof writeAmortizationBlock>
): any {
  const ws: any = {};

  setText(ws, 0, 0, 'DEBT PAYOFF DASHBOARD & PRINTABLE SUMMARY', XLSX);
  setFormula(
    ws,
    1,
    0,
    `"Selected Strategy: "&'Debt Inputs'!B4&" | Start Date: "&TEXT('Debt Inputs'!B3,"mmm yyyy")`,
    XLSX
  );

  // Warning banner row
  setFormula(
    ws,
    2,
    0,
    `IF('Debt Inputs'!$B$20<=0,"STATUS: No active debt balances entered.",IF($B$7="N/A","WARNING: Monthly budget does not exceed monthly interest (Negative Amortization). Increase Minimums or Extra Payment.",IF('Repayment Schedule'!${schedMeta.summaryCols.close}${schedMeta.lastExcelRow}>0,"NOTICE: Payoff exceeds 360-month schedule capacity.","STATUS: On track for complete debt freedom.")))`,
    XLSX
  );

  // KPI Grid (Rows 4..7 -> Excel rows 5..8)
  setText(ws, 4, 0, 'Total Starting Debt', XLSX);
  setFormula(ws, 4, 1, `'Debt Inputs'!B20`, XLSX, CURRENCY_FMT);
  setText(ws, 4, 2, 'Total Monthly Minimums', XLSX);
  setFormula(ws, 4, 3, `'Debt Inputs'!D20`, XLSX, CURRENCY_FMT);

  setText(ws, 5, 0, 'Extra Monthly Budget', XLSX);
  setFormula(ws, 5, 1, `'Debt Inputs'!B5`, XLSX, CURRENCY_FMT);
  setText(ws, 5, 2, 'Total Monthly Repayment Budget', XLSX);
  setFormula(ws, 5, 3, `'Debt Inputs'!D20+'Debt Inputs'!B5`, XLSX, CURRENCY_FMT);

  setText(ws, 6, 0, 'Months to Payoff', XLSX);
  setFormula(
    ws,
    6,
    1,
    `IF('Debt Inputs'!B4="Avalanche",'Strategy Comparison'!C6,'Strategy Comparison'!B6)`,
    XLSX,
    INT_FMT
  );
  setText(ws, 6, 2, 'Estimated Debt-Free Date', XLSX);
  setFormula(
    ws,
    6,
    3,
    `IF('Debt Inputs'!B4="Avalanche",'Strategy Comparison'!C7,'Strategy Comparison'!B7)`,
    XLSX,
    DATE_FMT
  );

  setText(ws, 7, 0, 'Total Projected Interest', XLSX);
  setFormula(
    ws,
    7,
    1,
    `IF('Debt Inputs'!B4="Avalanche",'Strategy Comparison'!C9,'Strategy Comparison'!B9)`,
    XLSX,
    CURRENCY_FMT
  );
  setText(ws, 7, 2, 'Total Projected Repayment', XLSX);
  setFormula(
    ws,
    7,
    3,
    `IF('Debt Inputs'!B4="Avalanche",'Strategy Comparison'!C10,'Strategy Comparison'!B10)`,
    XLSX,
    CURRENCY_FMT
  );

  setText(ws, 8, 0, 'Interest Saved vs. Minimums', XLSX);
  setFormula(
    ws,
    8,
    1,
    `IF('Debt Inputs'!B4="Avalanche",'Strategy Comparison'!C11,'Strategy Comparison'!B11)`,
    XLSX,
    CURRENCY_FMT
  );
  setText(ws, 8, 2, 'Months Saved vs. Minimums', XLSX);
  setFormula(
    ws,
    8,
    3,
    `IF('Debt Inputs'!B4="Avalanche",'Strategy Comparison'!C12,'Strategy Comparison'!B12)`,
    XLSX,
    INT_FMT
  );

  // Per-Debt Payoff Breakdown Table (rows 10..22 -> Excel rows 11..23)
  setText(ws, 10, 0, 'INDIVIDUAL DEBT PAYOFF TIMELINE', XLSX);
  const debtCols = [
    'Priority',
    'Debt Account',
    'Starting Balance ($)',
    'APR (%)',
    'Min Payment ($)',
    'Payoff Month',
    'Payoff Date',
    'Total Interest ($)'
  ];
  debtCols.forEach((h, c) => setText(ws, 11, c, h, XLSX));

  for (let k = 0; k < MAX_DEBTS; k++) {
    const r = 12 + k;
    const inRow = 8 + k;
    const cClose = schedMeta.perDebtCloseCols[k];
    const cInt = schedMeta.perDebtIntCols[k];
    const closeRange = `'Repayment Schedule'!${cClose}${schedMeta.firstExcelRow}:${cClose}${schedMeta.lastExcelRow}`;
    const intRange = `'Repayment Schedule'!${cInt}${schedMeta.firstExcelRow}:${cInt}${schedMeta.lastExcelRow}`;

    setFormula(ws, r, 0, `IF('Debt Inputs'!B${inRow}>0,'Debt Inputs'!H${inRow},"—")`, XLSX, INT_FMT);
    setFormula(ws, r, 1, `IF('Debt Inputs'!B${inRow}>0,'Debt Inputs'!A${inRow},"")`, XLSX);
    setFormula(ws, r, 2, `'Debt Inputs'!B${inRow}`, XLSX, CURRENCY_FMT);
    setFormula(ws, r, 3, `'Debt Inputs'!C${inRow}`, XLSX, PERCENT_FMT);
    setFormula(ws, r, 4, `'Debt Inputs'!D${inRow}`, XLSX, CURRENCY_FMT);
    setFormula(
      ws,
      r,
      5,
      `IF(N('Debt Inputs'!B${inRow})<=0,"—",IF($B$7="N/A","N/A",IF('Repayment Schedule'!${cClose}${schedMeta.lastExcelRow}>0,"360+",MATCH(0,${closeRange},0))))`,
      XLSX,
      INT_FMT
    );
    setFormula(
      ws,
      r,
      6,
      `IF(ISNUMBER(F${r + 1}),EDATE('Debt Inputs'!$B$3,F${r + 1}),"—")`,
      XLSX,
      DATE_FMT
    );
    setFormula(ws, r, 7, `IF(N('Debt Inputs'!B${inRow})<=0,0,IF($B$7="N/A","N/A",SUM(${intRange})))`, XLSX, CURRENCY_FMT);
  }

  // Visual Progress Trajectory Table (Annual / Milestone Progress Chart Data)
  setText(ws, 25, 0, 'PAYOFF PROGRESS CHART (ANNUAL TRAJECTORY)', XLSX);
  setText(ws, 26, 0, 'Timeline Point', XLSX);
  setText(ws, 26, 1, 'Remaining Balance ($)', XLSX);
  setText(ws, 26, 2, '% Paid Off', XLSX);
  setText(ws, 26, 3, 'Visual Progress Bar', XLSX);

  const milestones = [
    ['Start (Month 1)', 0],
    ['Year 1 (Month 12)', 11],
    ['Year 2 (Month 24)', 23],
    ['Year 3 (Month 36)', 35],
    ['Year 5 (Month 60)', 59],
    ['Year 10 (Month 120)', 119],
    ['Year 15 (Month 180)', 179],
    ['Year 20 (Month 240)', 239],
    ['Year 30 (Month 360)', 359]
  ] as const;

  milestones.forEach(([label, idx], i) => {
    const r = 27 + i;
    const exRow = r + 1;
    const schedExRow = schedMeta.firstExcelRow + idx;
    setText(ws, r, 0, label, XLSX);
    setFormula(ws, r, 1, `'Repayment Schedule'!${schedMeta.summaryCols.close}${schedExRow}`, XLSX, CURRENCY_FMT);
    setFormula(ws, r, 2, `IF($B$5>0,MAX(0,1-(B${exRow}/$B$5)),0)`, XLSX, PERCENT_FMT);
    setFormula(ws, r, 3, `REPT("█",ROUND(C${exRow}*20,0))&REPT("░",20-ROUND(C${exRow}*20,0))`, XLSX);
  });

  ws['!margins'] = { left: 0.5, right: 0.5, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 };
  finalizeSheet(ws, 36, 7, [28, 28, 22, 14, 16, 14, 14, 18], XLSX);
  return ws;
}

function buildInstructionsSheet(XLSX: any): any {
  const ws: any = {};
  const rows = [
    ['HOW TO USE THIS DEBT SNOWBALL & AVALANCHE WORKBOOK (EXCEL & GOOGLE SHEETS)'],
    ['100% Offline · Zero Macros · Compatible with Microsoft Excel, LibreOffice Calc & Google Sheets'],
    [],
    ['1. ENTER YOUR DEBTS (Debt Inputs tab)'],
    ['- Set your Start Date in cell B3 (YYYY-MM-DD).'],
    ['- Choose your Active Strategy in cell B4: type "Snowball" (smallest balance first) or "Avalanche" (highest APR first).'],
    ['- Enter your Extra Monthly Payment in cell B5 (any amount above your combined minimums).'],
    ['- Enter up to 12 debts in rows 8–19 (Name, Starting Balance, APR as a percentage like 19.99%, Minimum Payment).'],
    ['- Leave unused debt rows at $0 balance.'],
    [],
    ['2. REVIEW YOUR DASHBOARD (Dashboard tab)'],
    ['- View your Debt-Free Date, Months to Payoff, Total Interest, Interest Saved, and Individual Debt Payoff Dates.'],
    ['- If your total monthly budget does not exceed Month 1 interest, a Negative Amortization warning appears instead of a payoff date.'],
    ['- The Dashboard is formatted for clean 1-page PDF/print output.'],
    [],
    ['3. INSPECT MONTH-BY-MONTH AMORTIZATION (Repayment Schedule tab)'],
    ['- Shows all 360 months with Opening Balance, Monthly Interest (Balance * APR / 12), Minimums, Extra/Rollover, Principal Reduction, and Closing Balance.'],
    ['- As each debt hits $0, its minimum payment automatically rolls forward into the next priority debt (including same-month surplus).'],
    [],
    ['4. COMPARE STRATEGIES SIDE-BY-SIDE (Strategy Comparison tab)'],
    ['- Independently computes Snowball, Avalanche, and Minimums-Only across 360 months so you can compare exact interest & time saved.']
  ];

  rows.forEach((r, idx) => {
    if (r[0]) setText(ws, idx, 0, r[0], XLSX);
  });
  finalizeSheet(ws, rows.length - 1, 0, [110], XLSX);
  return ws;
}

export function buildDebtSnowballWorkbook(XLSX: any): any {
  const wb = XLSX.utils.book_new();
  wb.Workbook = { CalcPr: { fullCalcOnLoad: true } };
  const wsInputs = buildDebtInputsSheet(XLSX);
  const { ws: wsSchedule, meta: schedMeta } = buildRepaymentScheduleSheet(XLSX);
  const { ws: wsCompare } = buildStrategyComparisonSheet(XLSX);
  const wsDashboard = buildDashboardSheet(XLSX, schedMeta);
  const wsInstructions = buildInstructionsSheet(XLSX);

  XLSX.utils.book_append_sheet(wb, wsDashboard, 'Dashboard');
  XLSX.utils.book_append_sheet(wb, wsInputs, 'Debt Inputs');
  XLSX.utils.book_append_sheet(wb, wsSchedule, 'Repayment Schedule');
  XLSX.utils.book_append_sheet(wb, wsCompare, 'Strategy Comparison');
  XLSX.utils.book_append_sheet(wb, wsInstructions, 'Instructions');

  return wb;
}
