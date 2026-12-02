import assert from 'node:assert/strict';
import { simulateDebtPayoff, compareDebtStrategies } from '../src/utils/debtPayoff.ts';

let passed = 0;
let failed = 0;

function runTest(name, fn) {
  try {
    fn();
    console.log(`  ✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ FAIL: ${name}`);
    console.error('    ', err?.message || err);
    failed++;
  }
}

console.log('=== DEBT PAYOFF AMORTIZATION ENGINE UNIT TESTS ===\n');

// 1. Single debt at 0% APR
runTest('1. Single debt at 0% APR (exact 4 months, $0 interest)', () => {
  const res = simulateDebtPayoff(
    [{ id: 'd1', name: 'Zero APR Loan', balance: 1000, apr: 0, minimumPayment: 250 }],
    { strategy: 'snowball', extraMonthlyPayment: 0, startDate: '2026-01-01' }
  );
  assert.equal(res.status, 'paid_off');
  assert.equal(res.totalMonths, 4);
  assert.equal(res.overallPayoffMonth, 4);
  assert.equal(res.overallPayoffDate, '2026-05');
  assert.equal(res.totalInterestPayable, 0);
  assert.equal(res.totalAmountRepaid, 1000);
  assert.equal(res.schedule[0].debts[0].openingBalance, 1000);
  assert.equal(res.schedule[0].debts[0].closingBalance, 750);
  assert.equal(res.schedule[3].debts[0].closingBalance, 0);
});

// 2. Single debt at 12% APR (1% monthly interest)
runTest('2. Single debt at 12% APR (exact monthly interest & 11-month payoff)', () => {
  const res = simulateDebtPayoff(
    [{ id: 'd1', name: '12% Card', balance: 1000, apr: 12, minimumPayment: 100 }],
    { strategy: 'avalanche', extraMonthlyPayment: 0, startDate: '2026-01-01' }
  );
  assert.equal(res.status, 'paid_off');
  // Month 1: 1000 * 0.01 = 10 interest; 1010 - 100 = 910 closing; principal reduction = 90
  assert.equal(res.schedule[0].debts[0].interestAccrued, 10);
  assert.equal(res.schedule[0].debts[0].principalReduction, 90);
  assert.equal(res.schedule[0].debts[0].closingBalance, 910);
  // Month 2: 910 * 0.01 = 9.10 interest; 919.10 - 100 = 819.10 closing
  assert.equal(res.schedule[1].debts[0].interestAccrued, 9.1);
  assert.equal(res.schedule[1].debts[0].closingBalance, 819.1);
  // Manual calculation: 11 months total, total interest = $58.98, total repaid = $1058.98
  assert.equal(res.totalMonths, 11);
  assert.equal(res.totalInterestPayable, 58.98);
  assert.equal(res.totalAmountRepaid, 1058.98);
  assert.equal(res.schedule[10].debts[0].closingBalance, 0);
});

// 3. Two debts with different APRs and balances
runTest('3. Two debts with different APRs and balances', () => {
  const debts = [
    { id: 'small', name: 'Small Low APR', balance: 1000, apr: 10, minimumPayment: 50 },
    { id: 'large', name: 'Large High APR', balance: 3000, apr: 24, minimumPayment: 100 }
  ];
  const res = simulateDebtPayoff(debts, {
    strategy: 'avalanche',
    extraMonthlyPayment: 150,
    startDate: '2026-01-01'
  });
  assert.equal(res.status, 'paid_off');
  assert.equal(res.totalStartingDebt, 4000);
  assert.equal(res.totalMonthlyMinimums, 150);
  // Month 1: Small accrues 8.33, Large accrues 60.00; Avalanche puts all 150 extra on Large
  const m1Small = res.schedule[0].debts.find((d) => d.debtId === 'small');
  const m1Large = res.schedule[0].debts.find((d) => d.debtId === 'large');
  assert.equal(m1Small.interestAccrued, 8.33);
  assert.equal(m1Small.extraPayment, 0);
  assert.equal(m1Large.interestAccrued, 60);
  assert.equal(m1Large.extraPayment, 150);
});

// 4. Snowball vs Avalanche producing different allocations and interest
runTest('4. Snowball vs Avalanche produce different allocations & Avalanche saves more interest', () => {
  const debts = [
    { id: 'small', name: 'Small 6% Loan', balance: 1000, apr: 6, minimumPayment: 50 },
    { id: 'high', name: 'Card 24% APR', balance: 4000, apr: 24, minimumPayment: 120 }
  ];
  const cmp = compareDebtStrategies(debts, { extraMonthlyPayment: 150, startDate: '2026-01-01' });
  assert.equal(cmp.snowball.status, 'paid_off');
  assert.equal(cmp.avalanche.status, 'paid_off');
  assert.equal(cmp.foir.status, 'paid_off');
  // Month 1 extra target differs
  assert.equal(cmp.snowball.schedule[0].debts.find((d) => d.debtId === 'small').extraPayment, 150);
  assert.equal(cmp.avalanche.schedule[0].debts.find((d) => d.debtId === 'high').extraPayment, 150);
  // Avalanche pays strictly less interest than Snowball
  assert.ok(cmp.avalanche.totalInterestPayable < cmp.snowball.totalInterestPayable);
  // Individual payoff order flips
  assert.ok(
    cmp.snowball.individualPayoffs.find((d) => d.debtId === 'small').payoffMonth <
      cmp.avalanche.individualPayoffs.find((d) => d.debtId === 'small').payoffMonth
  );
  // FOIR prioritizes highest EMI ('high' has 120 > 50)
  assert.equal(cmp.foir.schedule[0].debts.find((d) => d.debtId === 'high').extraPayment, 150);
});

// 5. Automatic payment rollover when a debt is cleared
runTest('5. Automatic payment rollover into next debt after payoff', () => {
  const debts = [
    { id: 'd1', name: 'Quick Debt', balance: 400, apr: 0, minimumPayment: 50 },
    { id: 'd2', name: 'Next Debt', balance: 1000, apr: 0, minimumPayment: 50 }
  ];
  const res = simulateDebtPayoff(debts, {
    strategy: 'snowball',
    extraMonthlyPayment: 150,
    startDate: '2026-01-01'
  });
  // Month 1: d1 gets 50 min + 150 extra = 200 (bal -> 200); d2 gets 50 min (bal -> 950)
  // Month 2: d1 gets 50 min + 150 extra = 200 (bal -> 0, PAID OFF); d2 gets 50 min (bal -> 900)
  // Month 3: d1's $50 min rolls over! d2 gets 50 min + (150 extra + 50 freed = 200) = 250 total!
  assert.equal(res.individualPayoffs.find((d) => d.debtId === 'd1').payoffMonth, 2);
  assert.equal(res.schedule[1].freedRolloverPool, 50);
  const m3d2 = res.schedule[2].debts.find((d) => d.debtId === 'd2');
  assert.equal(m3d2.minimumPayment, 50);
  assert.equal(m3d2.extraPayment, 200);
  assert.equal(m3d2.totalPayment, 250);
});

// 6. Multiple debts paid off in the same month
runTest('6. Multiple debts paid off in the same month with surplus rollover', () => {
  const debts = [
    { id: 'd1', name: 'Debt 1', balance: 100, apr: 0, minimumPayment: 50 },
    { id: 'd2', name: 'Debt 2', balance: 100, apr: 0, minimumPayment: 50 }
  ];
  const res = simulateDebtPayoff(debts, {
    strategy: 'snowball',
    extraMonthlyPayment: 100,
    startDate: '2026-01-01'
  });
  assert.equal(res.status, 'paid_off');
  assert.equal(res.totalMonths, 1);
  assert.equal(res.schedule[0].debts[0].paidOffThisMonth, true);
  assert.equal(res.schedule[0].debts[1].paidOffThisMonth, true);
  assert.equal(res.schedule[0].closingTotalBalance, 0);
});

// 7. Payment exceeding remaining balance
runTest('7. Payment exceeding remaining balance caps at owed amount (never negative)', () => {
  const res = simulateDebtPayoff(
    [{ id: 'd1', name: 'Tiny', balance: 100, apr: 0, minimumPayment: 50 }],
    { strategy: 'snowball', extraMonthlyPayment: 500, startDate: '2026-01-01' }
  );
  assert.equal(res.status, 'paid_off');
  assert.equal(res.totalMonths, 1);
  assert.equal(res.totalAmountRepaid, 100);
  assert.equal(res.schedule[0].debts[0].totalPayment, 100);
  assert.equal(res.schedule[0].debts[0].closingBalance, 0);
});

// 8. Minimum payment below monthly interest (negative amortization)
runTest('8. Minimum payment below monthly interest triggers warning & null payoff date', () => {
  // $10,000 @ 24% APR = $200/mo interest, minimum $150 < $200
  const res = simulateDebtPayoff(
    [{ id: 'd1', name: 'Trap Debt', balance: 10000, apr: 24, minimumPayment: 150 }],
    { strategy: 'avalanche', extraMonthlyPayment: 0 }
  );
  assert.equal(res.status, 'negative_amortization');
  assert.equal(res.overallPayoffMonth, null);
  assert.equal(res.overallPayoffDate, null);
  assert.ok(res.warnings.some((w) => w.code === 'NEGATIVE_AMORTIZATION'));
});

// 9. Zero balance debt
runTest('9. Zero balance debt results in no_active_debts', () => {
  const res = simulateDebtPayoff(
    [{ id: 'd1', name: 'Cleared', balance: 0, apr: 18, minimumPayment: 100 }],
    { strategy: 'avalanche', extraMonthlyPayment: 200 }
  );
  assert.equal(res.status, 'no_active_debts');
  assert.equal(res.totalStartingDebt, 0);
  assert.equal(res.totalMonths, 0);
  assert.equal(res.overallPayoffDate, null);
});

// 10. No debt records
runTest('10. Empty debt list returns no_active_debts cleanly', () => {
  const res = simulateDebtPayoff([], { strategy: 'snowball', extraMonthlyPayment: 100 });
  assert.equal(res.status, 'no_active_debts');
  assert.equal(res.totalMonths, 0);
  assert.equal(res.totalInterestPayable, 0);
  assert.equal(res.overallPayoffDate, null);
  assert.deepEqual(res.schedule, []);
});

// 11. Invalid numeric input
runTest('11. Invalid numeric inputs are sanitized with INVALID_INPUT warnings (no NaN)', () => {
  const res = simulateDebtPayoff(
    [
      { id: 'bad', name: 'Bad Debt', balance: NaN, apr: -10, minimumPayment: Infinity },
      { id: 'good', name: 'Good Debt', balance: 500, apr: 0, minimumPayment: 250 }
    ],
    { strategy: 'snowball', extraMonthlyPayment: -50 }
  );
  assert.ok(res.warnings.some((w) => w.code === 'INVALID_INPUT'));
  assert.equal(res.status, 'paid_off');
  assert.equal(res.totalMonths, 2);
  assert.equal(Number.isNaN(res.totalInterestPayable), false);
});

// 12. Simulation reaching 600-month limit
runTest('12. Simulation reaching 600-month limit stops with MAX_MONTHS_REACHED', () => {
  // $100,000 @ 1.2% APR = $100/mo interest, minimum $200/mo -> ~$100/mo principal -> >600 months
  const res = simulateDebtPayoff(
    [{ id: 'long', name: 'Ultra Long', balance: 100000, apr: 1.2, minimumPayment: 200 }],
    { strategy: 'avalanche', extraMonthlyPayment: 0, maxMonths: 600 }
  );
  assert.equal(res.status, 'max_months_reached');
  assert.equal(res.totalMonths, 600);
  assert.equal(res.overallPayoffMonth, null);
  assert.equal(res.overallPayoffDate, null);
  assert.ok(res.warnings.some((w) => w.code === 'MAX_MONTHS_REACHED'));
});

console.log(`\n========================================`);
console.log(`UNIT TEST RESULT: ${passed} passed, ${failed} failed (Total ${passed + failed})`);
console.log(`========================================`);

if (failed > 0) process.exit(1);
