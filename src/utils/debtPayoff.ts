import type { DebtItem } from './idb';

export type DebtStrategy = 'snowball' | 'avalanche' | 'foir';

export type SimulationStatus =
  | 'paid_off'
  | 'no_active_debts'
  | 'negative_amortization'
  | 'insufficient_budget'
  | 'max_months_reached';

export interface DebtInput {
  id?: string;
  name?: string;
  debtName?: string;
  currentOutstandingPrincipal?: number;
  balance?: number;
  interestRate?: number;
  rate?: number;
  apr?: number;
  monthlyEMI?: number;
  minimum?: number;
  minimumPayment?: number;
  active?: boolean;
  paidOff?: boolean;
}

export interface DebtPayoffOptions {
  strategy?: DebtStrategy;
  extraMonthlyPayment?: number;
  startDate?: Date | string;
  maxMonths?: number;
  includePaidOffRollover?: boolean;
}

export interface DebtPayoffWarning {
  code:
    | 'INVALID_INPUT'
    | 'NEGATIVE_AMORTIZATION'
    | 'INSUFFICIENT_BUDGET'
    | 'MAX_MONTHS_REACHED';
  message: string;
  debtId?: string;
}

export interface MonthlyDebtBreakdown {
  debtId: string;
  name: string;
  openingBalance: number;
  interestAccrued: number;
  minimumPayment: number;
  extraPayment: number;
  totalPayment: number;
  principalReduction: number;
  closingBalance: number;
  paidOffThisMonth: boolean;
}

export interface MonthlyScheduleEntry {
  month: number;
  date: string;
  openingTotalBalance: number;
  totalInterest: number;
  totalMinimumPaid: number;
  totalExtraPaid: number;
  totalPayment: number;
  totalPrincipalReduction: number;
  closingTotalBalance: number;
  freedRolloverPool: number;
  debts: MonthlyDebtBreakdown[];
}

export interface IndividualDebtPayoff {
  debtId: string;
  name: string;
  startingBalance: number;
  apr: number;
  minimumPayment: number;
  payoffMonth: number | null;
  payoffDate: string | null;
  totalInterestPaid: number;
  totalPrincipalPaid: number;
  totalPaid: number;
  paidOff: boolean;
}

export interface DebtPayoffResult {
  status: SimulationStatus;
  strategy: DebtStrategy;
  totalStartingDebt: number;
  totalMonthlyMinimums: number;
  extraMonthlyBudget: number;
  totalInterestPayable: number;
  totalAmountRepaid: number;
  totalMonths: number;
  overallPayoffMonth: number | null;
  overallPayoffDate: string | null;
  individualPayoffs: IndividualDebtPayoff[];
  schedule: MonthlyScheduleEntry[];
  warnings: DebtPayoffWarning[];
}

export interface DebtStrategyComparison {
  snowball: DebtPayoffResult;
  avalanche: DebtPayoffResult;
  foir: DebtPayoffResult;
  minimumsBaseline: DebtPayoffResult;
  interestSavedVsMinimums: Record<DebtStrategy, number>;
}

const DEFAULT_MAX_MONTHS = 600;

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function parseStartYearMonth(startDate?: Date | string): { year: number; month: number } {
  const d =
    startDate instanceof Date
      ? startDate
      : typeof startDate === 'string' && startDate.trim()
        ? new Date(startDate)
        : new Date();
  if (Number.isNaN(d.getTime())) {
    const now = new Date();
    return { year: now.getUTCFullYear(), month: now.getUTCMonth() + 1 };
  }
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
}

function addMonthsFormatted(base: { year: number; month: number }, offsetMonths: number): string {
  const totalMonths = base.year * 12 + (base.month - 1) + offsetMonths;
  const year = Math.floor(totalMonths / 12);
  const month = (totalMonths % 12) + 1;
  return `${year}-${String(month).padStart(2, '0')}`;
}

interface InternalDebtState {
  id: string;
  name: string;
  startingBalance: number;
  balance: number;
  apr: number;
  minimumPayment: number;
  order: number;
  payoffMonth: number | null;
  payoffDate: string | null;
  totalInterestPaid: number;
  totalPrincipalPaid: number;
  totalPaid: number;
  alreadyPaidOff: boolean;
}

function sortByStrategy(debts: InternalDebtState[], strategy: DebtStrategy): InternalDebtState[] {
  return [...debts].sort((a, b) => {
    if (strategy === 'snowball') {
      if (a.balance !== b.balance) return a.balance - b.balance;
      if (a.apr !== b.apr) return b.apr - a.apr;
      return a.order - b.order;
    }
    if (strategy === 'avalanche') {
      if (a.apr !== b.apr) return b.apr - a.apr;
      if (a.balance !== b.balance) return a.balance - b.balance;
      return a.order - b.order;
    }
    // FOIR / EMI Relief: highest mandatory monthly EMI first
    if (a.minimumPayment !== b.minimumPayment) return b.minimumPayment - a.minimumPayment;
    if (a.apr !== b.apr) return b.apr - a.apr;
    return a.order - b.order;
  });
}

function sanitizeNumber(
  raw: unknown,
  label: string,
  warnings: DebtPayoffWarning[],
  debtId?: string,
  max?: number
): number {
  if (raw === undefined || raw === null) return 0;
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num) || num < 0) {
    warnings.push({
      code: 'INVALID_INPUT',
      debtId,
      message: `Invalid ${label} (${String(raw)}); defaulted to 0.`
    });
    return 0;
  }
  if (max !== undefined && num > max) {
    warnings.push({
      code: 'INVALID_INPUT',
      debtId,
      message: `${label} (${num}) exceeded maximum (${max}); clamped to ${max}.`
    });
    return max;
  }
  return num;
}

export function simulateDebtPayoff(
  debts: ReadonlyArray<DebtItem | DebtInput>,
  options: DebtPayoffOptions = {}
): DebtPayoffResult {
  const strategy: DebtStrategy = options.strategy ?? 'avalanche';
  const warnings: DebtPayoffWarning[] = [];
  const extraMonthlyBudget = round2(
    sanitizeNumber(options.extraMonthlyPayment ?? 0, 'extraMonthlyPayment', warnings)
  );
  const maxMonths = Math.max(1, Math.floor(options.maxMonths ?? DEFAULT_MAX_MONTHS));
  const baseDate = parseStartYearMonth(options.startDate);

  const normalized: InternalDebtState[] = [];
  let initialFreedRollover = 0;

  (debts || []).forEach((rawDebt, idx) => {
    const id = rawDebt.id || `debt-${idx + 1}`;
    const name = (rawDebt.name || rawDebt.debtName || `Debt ${idx + 1}`).trim();
    const rawBalance = rawDebt.currentOutstandingPrincipal ?? rawDebt.balance ?? 0;
    const rawApr = rawDebt.interestRate ?? rawDebt.rate ?? (rawDebt as DebtInput).apr ?? 0;
    const rawMin = rawDebt.monthlyEMI ?? rawDebt.minimum ?? (rawDebt as DebtInput).minimumPayment ?? 0;

    const balance = round2(sanitizeNumber(rawBalance, 'balance', warnings, id));
    const apr = sanitizeNumber(rawApr, 'APR', warnings, id, 1000);
    const minimumPayment = round2(sanitizeNumber(rawMin, 'minimumPayment', warnings, id));

    const isPaidOff = rawDebt.paidOff === true || balance <= 0;
    if (isPaidOff) {
      if (options.includePaidOffRollover && minimumPayment > 0) {
        initialFreedRollover = round2(initialFreedRollover + minimumPayment);
      }
      return;
    }

    normalized.push({
      id,
      name,
      startingBalance: balance,
      balance,
      apr,
      minimumPayment,
      order: idx,
      payoffMonth: null,
      payoffDate: null,
      totalInterestPaid: 0,
      totalPrincipalPaid: 0,
      totalPaid: 0,
      alreadyPaidOff: false
    });
  });

  const totalStartingDebt = round2(normalized.reduce((s, d) => s + d.startingBalance, 0));
  const totalMonthlyMinimums = round2(normalized.reduce((s, d) => s + d.minimumPayment, 0));

  if (normalized.length === 0) {
    return {
      status: 'no_active_debts',
      strategy,
      totalStartingDebt: 0,
      totalMonthlyMinimums: 0,
      extraMonthlyBudget,
      totalInterestPayable: 0,
      totalAmountRepaid: 0,
      totalMonths: 0,
      overallPayoffMonth: null,
      overallPayoffDate: null,
      individualPayoffs: [],
      schedule: [],
      warnings
    };
  }

  let freedRolloverPool = initialFreedRollover;
  const schedule: MonthlyScheduleEntry[] = [];
  let totalInterestPayable = 0;
  let totalAmountRepaid = 0;
  let status: SimulationStatus = 'paid_off';

  for (let month = 1; month <= maxMonths; month++) {
    const active = normalized.filter((d) => d.balance > 0);
    if (active.length === 0) break;

    const monthDate = addMonthsFormatted(baseDate, month);
    const openingTotalBalance = round2(active.reduce((s, d) => s + d.balance, 0));

    // Step 1 & 2: Compute monthly interest separately and add to balance
    const interestById = new Map<string, number>();
    const balanceWithInterestById = new Map<string, number>();
    let totalMonthlyInterest = 0;

    for (const d of active) {
      const interest = d.apr > 0 ? round2(d.balance * (d.apr / 100 / 12)) : 0;
      interestById.set(d.id, interest);
      balanceWithInterestById.set(d.id, round2(d.balance + interest));
      totalMonthlyInterest = round2(totalMonthlyInterest + interest);
    }

    const totalMonthlyCapacity = round2(
      active.reduce((s, d) => s + d.minimumPayment, 0) + extraMonthlyBudget + freedRolloverPool
    );

    if (totalMonthlyCapacity <= 0) {
      status = 'insufficient_budget';
      warnings.push({
        code: 'INSUFFICIENT_BUDGET',
        message: 'Total monthly repayment budget is 0; active debts cannot be paid down.'
      });
      break;
    }

    // Detect negative amortization when total monthly payment cannot exceed monthly interest
    if (totalMonthlyInterest > 0 && totalMonthlyCapacity <= totalMonthlyInterest) {
      status = 'negative_amortization';
      warnings.push({
        code: 'NEGATIVE_AMORTIZATION',
        message: `Monthly interest (${totalMonthlyInterest.toFixed(2)}) equals or exceeds total monthly repayment capacity (${totalMonthlyCapacity.toFixed(2)}); balance will not decrease.`
      });
      break;
    }

    // Step 3: Apply mandatory minimum payments and collect any unused surplus
    const minAppliedById = new Map<string, number>();
    const remainingById = new Map<string, number>();
    let surplusFromMinimums = 0;

    for (const d of active) {
      const owed = balanceWithInterestById.get(d.id) || 0;
      const minPay = Math.min(owed, d.minimumPayment);
      minAppliedById.set(d.id, minPay);
      remainingById.set(d.id, round2(owed - minPay));
      if (d.minimumPayment > minPay) {
        surplusFromMinimums = round2(surplusFromMinimums + (d.minimumPayment - minPay));
      }
    }

    // Step 4, 5, 6: Allocate extra budget + freed rollover + same-month surplus to target debts
    let availableExtraPool = round2(extraMonthlyBudget + freedRolloverPool + surplusFromMinimums);
    const extraAppliedById = new Map<string, number>();
    const prioritized = sortByStrategy(active, strategy);

    for (const d of prioritized) {
      if (availableExtraPool <= 0) {
        extraAppliedById.set(d.id, 0);
        continue;
      }
      const rem = remainingById.get(d.id) || 0;
      if (rem <= 0) {
        extraAppliedById.set(d.id, 0);
        continue;
      }
      const extraPay = Math.min(rem, availableExtraPool);
      extraAppliedById.set(d.id, extraPay);
      remainingById.set(d.id, round2(rem - extraPay));
      availableExtraPool = round2(availableExtraPool - extraPay);
    }

    // Step 7: Commit month results and update freed rollover pool for debts cleared this month
    let monthInterest = 0;
    let monthMinPaid = 0;
    let monthExtraPaid = 0;
    let monthPrincipalReduction = 0;
    let closingTotalBalance = 0;
    const debtRows: MonthlyDebtBreakdown[] = [];

    for (const d of active) {
      const opening = d.balance;
      const interest = interestById.get(d.id) || 0;
      const minPay = minAppliedById.get(d.id) || 0;
      const extraPay = extraAppliedById.get(d.id) || 0;
      const totalPay = round2(minPay + extraPay);
      const closing = Math.max(0, remainingById.get(d.id) || 0);
      const principalReduction = round2(opening - closing);
      const paidOffThisMonth = closing === 0 && opening > 0;

      d.balance = closing;
      d.totalInterestPaid = round2(d.totalInterestPaid + interest);
      d.totalPrincipalPaid = round2(d.totalPrincipalPaid + principalReduction);
      d.totalPaid = round2(d.totalPaid + totalPay);

      if (paidOffThisMonth) {
        d.payoffMonth = month;
        d.payoffDate = monthDate;
        freedRolloverPool = round2(freedRolloverPool + d.minimumPayment);
      }

      monthInterest = round2(monthInterest + interest);
      monthMinPaid = round2(monthMinPaid + minPay);
      monthExtraPaid = round2(monthExtraPaid + extraPay);
      monthPrincipalReduction = round2(monthPrincipalReduction + principalReduction);
      closingTotalBalance = round2(closingTotalBalance + closing);

      debtRows.push({
        debtId: d.id,
        name: d.name,
        openingBalance: opening,
        interestAccrued: interest,
        minimumPayment: minPay,
        extraPayment: extraPay,
        totalPayment: totalPay,
        principalReduction,
        closingBalance: closing,
        paidOffThisMonth
      });
    }

    totalInterestPayable = round2(totalInterestPayable + monthInterest);
    totalAmountRepaid = round2(totalAmountRepaid + monthMinPaid + monthExtraPaid);

    schedule.push({
      month,
      date: monthDate,
      openingTotalBalance,
      totalInterest: monthInterest,
      totalMinimumPaid: monthMinPaid,
      totalExtraPaid: monthExtraPaid,
      totalPayment: round2(monthMinPaid + monthExtraPaid),
      totalPrincipalReduction: monthPrincipalReduction,
      closingTotalBalance,
      freedRolloverPool,
      debts: debtRows
    });

    if (closingTotalBalance === 0) {
      status = 'paid_off';
      break;
    }

    if (month === maxMonths) {
      status = 'max_months_reached';
      warnings.push({
        code: 'MAX_MONTHS_REACHED',
        message: `Simulation reached the maximum limit of ${maxMonths} months before all debts were paid off.`
      });
    }
  }

  const allPaid = status === 'paid_off' && normalized.every((d) => d.balance === 0);
  const overallPayoffMonth = allPaid ? schedule.length : null;
  const overallPayoffDate = allPaid && schedule.length > 0 ? schedule[schedule.length - 1].date : null;

  return {
    status,
    strategy,
    totalStartingDebt,
    totalMonthlyMinimums,
    extraMonthlyBudget,
    totalInterestPayable,
    totalAmountRepaid,
    totalMonths: schedule.length,
    overallPayoffMonth,
    overallPayoffDate,
    individualPayoffs: normalized.map((d) => ({
      debtId: d.id,
      name: d.name,
      startingBalance: d.startingBalance,
      apr: d.apr,
      minimumPayment: d.minimumPayment,
      payoffMonth: d.payoffMonth,
      payoffDate: d.payoffDate,
      totalInterestPaid: d.totalInterestPaid,
      totalPrincipalPaid: d.totalPrincipalPaid,
      totalPaid: d.totalPaid,
      paidOff: d.balance === 0
    })),
    schedule,
    warnings
  };
}

export function compareDebtStrategies(
  debts: ReadonlyArray<DebtItem | DebtInput>,
  options: Omit<DebtPayoffOptions, 'strategy'> = {}
): DebtStrategyComparison {
  const snowball = simulateDebtPayoff(debts, { ...options, strategy: 'snowball' });
  const avalanche = simulateDebtPayoff(debts, { ...options, strategy: 'avalanche' });
  const foir = simulateDebtPayoff(debts, { ...options, strategy: 'foir' });
  const minimumsBaseline = simulateDebtPayoff(debts, {
    ...options,
    strategy: 'avalanche',
    extraMonthlyPayment: 0
  });

  const calcSaved = (res: DebtPayoffResult) =>
    minimumsBaseline.status === 'paid_off' && res.status === 'paid_off'
      ? round2(Math.max(0, minimumsBaseline.totalInterestPayable - res.totalInterestPayable))
      : 0;

  return {
    snowball,
    avalanche,
    foir,
    minimumsBaseline,
    interestSavedVsMinimums: {
      snowball: calcSaved(snowball),
      avalanche: calcSaved(avalanche),
      foir: calcSaved(foir)
    }
  };
}
