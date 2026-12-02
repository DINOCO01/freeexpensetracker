import type { DebtPayoffResult, DebtStrategyComparison } from './debtPayoff';

const CURRENCY_FORMATS: Record<string, string> = {
  USD: '"$"#,##0.00',
  EUR: '"€"#,##0.00',
  GBP: '"£"#,##0.00',
  INR: '"₹"#,##0.00',
  CAD: '"CA$"#,##0.00',
  AUD: '"A$"#,##0.00',
  JPY: '"¥"#,##0',
  KRW: '"₩"#,##0'
};

export function getCurrencyExcelFormat(currencyCode: string): string {
  const code = (currencyCode || 'USD').toUpperCase();
  return CURRENCY_FORMATS[code] || `"${code} "#,##0.00`;
}

export function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildDebtScheduleCsvContent(result: DebtPayoffResult): string {
  if (!result || !Array.isArray(result.schedule) || result.schedule.length === 0) {
    return '';
  }

  const headers = [
    'Row Type',
    'Month #',
    'Month (YYYY-MM)',
    'Strategy',
    'Debt Name',
    'Opening Balance',
    'Monthly Interest',
    'Minimum Payment',
    'Additional Payment',
    'Total Payment',
    'Principal Reduction',
    'Closing Balance',
    'Paid Off'
  ];

  const lines: string[] = [headers.map(escapeCsvCell).join(',')];

  for (const entry of result.schedule) {
    lines.push(
      [
        'SUMMARY',
        entry.month,
        entry.date,
        result.strategy,
        'All Active Debts',
        entry.openingTotalBalance.toFixed(2),
        entry.totalInterest.toFixed(2),
        entry.totalMinimumPaid.toFixed(2),
        entry.totalExtraPaid.toFixed(2),
        entry.totalPayment.toFixed(2),
        entry.totalPrincipalReduction.toFixed(2),
        entry.closingTotalBalance.toFixed(2),
        entry.closingTotalBalance === 0 ? 'Yes' : ''
      ]
        .map(escapeCsvCell)
        .join(',')
    );

    for (const d of entry.debts) {
      lines.push(
        [
          'DEBT',
          entry.month,
          entry.date,
          result.strategy,
          d.name,
          d.openingBalance.toFixed(2),
          d.interestAccrued.toFixed(2),
          d.minimumPayment.toFixed(2),
          d.extraPayment.toFixed(2),
          d.totalPayment.toFixed(2),
          d.principalReduction.toFixed(2),
          d.closingBalance.toFixed(2),
          d.paidOffThisMonth ? 'Yes' : ''
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }
  }

  return lines.join('\n');
}

export function exportDebtScheduleToCSV(result: DebtPayoffResult): void {
  const csvContent = buildDebtScheduleCsvContent(result);
  if (!csvContent) return;

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `debt-amortization-schedule-${result.strategy}-${new Date().toISOString().split('T')[0]}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function applyCurrencyFormat(
  XLSX: any,
  ws: any,
  startRowZeroBased: number,
  financialColIndices: number[],
  numFmt: string
): void {
  if (!ws || !ws['!ref']) return;
  const range = XLSX.utils.decode_range(ws['!ref']);
  for (let r = startRowZeroBased; r <= range.e.r; r++) {
    for (const c of financialColIndices) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = ws[addr];
      if (cell && cell.t === 'n' && typeof cell.v === 'number') {
        cell.z = numFmt;
      }
    }
  }
}

export function buildDebtScheduleWorkbook(
  XLSX: any,
  comparison: DebtStrategyComparison,
  activeStrategy: 'avalanche' | 'snowball' | 'foir',
  currencyCode: string
): any {
  const result = comparison[activeStrategy];
  const numFmt = getCurrencyExcelFormat(currencyCode);
  const wb = XLSX.utils.book_new();

  // Sheet 1: Strategy Comparison & Summary
  const minMonths = comparison.minimumsBaseline.overallPayoffMonth;
  const strategyRows = [
    ['DEBT AMORTIZATION & STRATEGY COMPARISON', '', '', '', '', '', '', ''],
    ['Currency:', currencyCode, 'Generated:', new Date().toISOString().split('T')[0], '', '', '', ''],
    [],
    [
      'Strategy',
      'Status',
      'Est. Debt-Free Date',
      'Total Months',
      'Total Interest Payable',
      'Total Repayment',
      'Interest Saved vs Minimums',
      'Months Saved vs Minimums'
    ],
    ...(['avalanche', 'snowball', 'foir'] as const).map((s) => {
      const r = comparison[s];
      const mSaved =
        minMonths !== null && r.overallPayoffMonth !== null ? minMonths - r.overallPayoffMonth : 0;
      return [
        s.toUpperCase(),
        r.status,
        r.overallPayoffDate || 'Not reachable',
        r.overallPayoffMonth ?? r.totalMonths,
        r.totalInterestPayable,
        r.totalAmountRepaid,
        comparison.interestSavedVsMinimums[s],
        mSaved
      ];
    })
  ];
  const wsSummary = XLSX.utils.aoa_to_sheet(strategyRows);
  wsSummary['!cols'] = [
    { wch: 16 },
    { wch: 22 },
    { wch: 18 },
    { wch: 14 },
    { wch: 20 },
    { wch: 18 },
    { wch: 22 },
    { wch: 22 }
  ];
  applyCurrencyFormat(XLSX, wsSummary, 4, [4, 5, 6], numFmt);
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Strategy Comparison');

  // Sheet 2: Monthly Schedule
  const schedHeaders = [
    'Month #',
    'Date',
    'Opening Balance',
    'Monthly Interest',
    'Minimum Payments',
    'Additional Payments',
    'Total Payment',
    'Principal Reduction',
    'Closing Balance'
  ];
  const schedRows = result.schedule.map((e) => [
    e.month,
    e.date,
    e.openingTotalBalance,
    e.totalInterest,
    e.totalMinimumPaid,
    e.totalExtraPaid,
    e.totalPayment,
    e.totalPrincipalReduction,
    e.closingTotalBalance
  ]);
  const wsSched = XLSX.utils.aoa_to_sheet([schedHeaders, ...schedRows]);
  wsSched['!cols'] = Array(9).fill({ wch: 18 });
  applyCurrencyFormat(XLSX, wsSched, 1, [2, 3, 4, 5, 6, 7, 8], numFmt);
  XLSX.utils.book_append_sheet(wb, wsSched, 'Monthly Schedule');

  // Sheet 3: Per-Debt Monthly Breakdown
  const detailHeaders = [
    'Month #',
    'Date',
    'Debt Name',
    'Opening Balance',
    'Interest Accrued',
    'Minimum Payment',
    'Extra Payment',
    'Total Payment',
    'Principal Reduction',
    'Closing Balance',
    'Paid Off'
  ];
  const detailRows: (string | number)[][] = [];
  for (const entry of result.schedule) {
    for (const d of entry.debts) {
      detailRows.push([
        entry.month,
        entry.date,
        d.name,
        d.openingBalance,
        d.interestAccrued,
        d.minimumPayment,
        d.extraPayment,
        d.totalPayment,
        d.principalReduction,
        d.closingBalance,
        d.paidOffThisMonth ? 'Yes' : ''
      ]);
    }
  }
  const wsDetail = XLSX.utils.aoa_to_sheet([detailHeaders, ...detailRows]);
  wsDetail['!cols'] = Array(11).fill({ wch: 16 });
  applyCurrencyFormat(XLSX, wsDetail, 1, [3, 4, 5, 6, 7, 8, 9], numFmt);
  XLSX.utils.book_append_sheet(wb, wsDetail, 'Per-Debt Breakdown');

  return wb;
}

export async function exportDebtScheduleToExcel(
  comparison: DebtStrategyComparison,
  activeStrategy: 'avalanche' | 'snowball' | 'foir',
  currencyCode: string
): Promise<void> {
  const result = comparison[activeStrategy];
  if (!result || !Array.isArray(result.schedule) || result.schedule.length === 0) return;

  try {
    const { getXLSX } = await import('./dynamicParsers');
    const XLSX = await getXLSX();
    const wb = buildDebtScheduleWorkbook(XLSX, comparison, activeStrategy, currencyCode);
    XLSX.writeFile(wb, `debt-amortization-schedule-${activeStrategy}-${new Date().toISOString().split('T')[0]}.xlsx`);
  } catch (err) {
    console.error('Excel export failed, falling back to CSV:', err);
    exportDebtScheduleToCSV(result);
  }
}
