export interface TemplateWorkedExample {
  scenario: string;
  inputs: string[];
  outcome: string;
  limitations: string;
}

export const TEMPLATE_EXAMPLES: Record<string, TemplateWorkedExample> = {
  'paycheck-budget': {
    scenario: 'Biweekly earner allocating a $2,100 net paycheck before bills come due',
    inputs: ['Net Paycheck: $2,100', 'Rent & Utilities Share: $950', 'Groceries & Transit: $450', 'Emergency Savings: $350', 'Debt Minimums: $350'],
    outcome: 'Remaining Surplus = $0.00 (100% of paycheck assigned intentionally before spending)',
    limitations: 'Each row models one pay cycle independently; variable overtime or irregular annual renewals require a separate sinking fund line.'
  },
  'debt-snowball': {
    scenario: 'Two balances ($1,200 card @ 14% APR, $50 min; $4,000 loan @ 10% APR, $120 min) with $180/mo extra',
    inputs: ['Target #1: $1,200 @ 14% ($50 min + $180 extra = $230/mo)', 'Target #2: $4,000 @ 10% ($120 min)'],
    outcome: 'Card #1 clears in ~6 months, rolling $230/mo into Loan #2 ($350/mo total) to clear all debt in ~16 months',
    limitations: 'Prioritizing smallest balance over highest APR can cost more total interest than Debt Avalanche when a larger balance carries a much higher APR.'
  },
  'debt-avalanche': {
    scenario: 'Two balances ($1,500 @ 4% APR, $80 min; $5,000 @ 24% APR, $150 min) with $150/mo extra',
    inputs: ['Total Monthly Budget: $380', 'Target #1: $5,000 @ 24% APR ($300/mo)', 'Target #2: $1,500 @ 4% APR ($80/mo)'],
    outcome: 'Clears both debts in 21 months with $1,193.88 total interest—saving $203.07 vs. Snowball and $1,470.22 vs. Minimums',
    limitations: 'Assumes fixed APRs and on-time minimum payments; promotional 0% APR expirations require updating the APR column.'
  },
  'debt-to-income-calculator': {
    scenario: 'Household evaluating mortgage readiness on $7,500 gross monthly income',
    inputs: ['Gross Monthly Income: $7,500', 'Proposed Housing (PITI): $1,875', 'Auto + Student Loans + Card Minimums: $675'],
    outcome: 'Front-End DTI = 25.0% ($1,875 ÷ $7,500); Back-End DTI = 34.0% ($2,550 ÷ $7,500) — within standard 28%/36% guidelines',
    limitations: 'Lenders evaluate gross (pre-tax) income and credit-report minimums; utility bills, groceries, and taxes are excluded from standard DTI.'
  },
  'student-loan-planner': {
    scenario: '$28,000 federal loan at 5.5% APR comparing standard $304/mo vs. $450/mo accelerated payment',
    inputs: ['Starting Principal: $28,000', 'Interest Rate: 5.5% APR', 'Accelerated Payment: $450/mo (+$146/mo extra)'],
    outcome: 'Standard 10-year interest is ~$8,465; paying $450/mo cuts payoff to ~6.2 years and saves ~$3,350 in interest',
    limitations: 'Models fixed-rate standard amortization; does not simulate Income-Driven Repayment (IDR) recertification or loan forgiveness tax rules.'
  },
  'auto-loan-calculator': {
    scenario: '$28,000 vehicle with $4,000 down payment financed at 6.2% APR over 60 months',
    inputs: ['Financed Principal: $24,000', 'APR: 6.2%', 'Term: 60 months'],
    outcome: 'Estimated Monthly P&I Payment = $466.23; Total Interest Paid = $3,973.80',
    limitations: 'Calculates principal and interest only; sales tax, registration, gap coverage, and auto insurance premiums must be added separately.'
  },
  'mortgage-planner': {
    scenario: '$360,000 home purchase with 20% down ($72,000) at 6.5% fixed APR for 30 years',
    inputs: ['Loan Principal: $288,000', 'Interest Rate: 6.5% APR', 'Term: 360 months', 'Est. Taxes & Insurance: $450/mo'],
    outcome: 'Monthly P&I = $1,820.36; Total Monthly Housing (PITI) = $2,270.36; adding $200/mo principal cuts ~6.4 years off the loan',
    limitations: 'Assumes a fixed-rate mortgage; adjustable-rate resets (ARMs), HOA dues, and PMI (if down payment < 20%) require manual entry.'
  },
  '401k-retirement-planner': {
    scenario: '30-year-old earning $75,000 contributing 8% ($6,000/yr) with a 4% employer match ($3,000/yr)',
    inputs: ['Starting Balance: $15,000', 'Combined Annual Contribution: $9,000 ($750/mo)', 'Hypothetical Return: 7% annualized', 'Horizon: 35 years'],
    outcome: 'Projected Balance at Age 65 ≈ $1,517,000 (of which ~$1,187,000 is compounded growth)',
    limitations: 'Uses constant hypothetical returns and does not adjust for annual IRS contribution limit changes, plan fees, or future marginal tax brackets.'
  },
  'roth-ira-planner': {
    scenario: 'Investor contributing $7,000/year ($583.33/mo) into a Roth IRA for 25 years',
    inputs: ['Starting Balance: $0', 'Annual Contribution: $7,000', 'Hypothetical Return: 7.5% annualized', 'Years: 25'],
    outcome: 'Total Contributions = $175,000; Projected Tax-Free Balance ≈ $508,900',
    limitations: 'Subject to annual IRS income phase-outs and contribution caps; hypothetical constant return does not reflect year-to-year market volatility.'
  },
  'emergency-fund-planner': {
    scenario: 'Household sizing a 6-month reserve around essential expenses only',
    inputs: ['Monthly Essentials (Rent, Food, Utilities, Minimums): $2,800/mo', 'Target Months: 6', 'Current Savings: $4,500', 'Monthly Contribution: $500'],
    outcome: 'Target Reserve = $16,800; Remaining Gap = $12,300 → Fully funded in 25 months',
    limitations: 'Excludes discretionary wants and assumes emergency cash stays in a liquid, principal-safe account without market drawdowns.'
  },
  'subscription-audit': {
    scenario: 'Quarterly review uncovering unused streaming, fitness, and cloud renewals',
    inputs: ['Active Subscriptions Listed: 11 ($194/mo)', 'Flagged Unused / Duplicate (4 items): $62/mo'],
    outcome: 'Canceling 4 unused plans frees $62/month ($744/year) for debt payoff or emergency savings',
    limitations: 'Relies on manual review of bank/card statements; annual renewals billed once per year must be entered at their annual ÷ 12 cost.'
  },
  'sinking-fund-planner': {
    scenario: 'Preparing for three predictable non-monthly expenses in 12 months',
    inputs: ['Auto Insurance ($1,200/yr): $100/mo', 'Holiday Gifts ($900/yr): $75/mo', 'Home Maintenance ($1,800/yr): $150/mo'],
    outcome: 'Total Monthly Sinking Fund Transfer = $325/mo so all three bills are 100% funded when due',
    limitations: 'Assumes target dates and estimated bill amounts remain stable; unexpected price increases require adjusting monthly transfers.'
  },
  'net-worth-tracker': {
    scenario: 'Quarterly balance-sheet snapshot tracking assets minus liabilities',
    inputs: ['Assets: $14,000 Cash + $52,000 Retirement + $18,000 Vehicle = $84,000', 'Liabilities: $11,000 Auto Loan + $19,000 Student Loan = $30,000'],
    outcome: 'Net Worth = $54,000 ($84,000 Assets − $30,000 Liabilities)',
    limitations: 'Illiquid assets (vehicles, home equity) rely on conservative market estimates; short-term market swings will move investment totals.'
  },
  'financial-dashboard': {
    scenario: 'Monthly executive overview on $5,500 net income',
    inputs: ['Net Income: $5,500', 'Fixed & Variable Expenses: $4,125', 'Savings & Investments: $1,375'],
    outcome: 'Savings Rate = 25.0% ($1,375 ÷ $5,500); Net Cash Surplus = $0 after savings allocation',
    limitations: 'Provides a single-month cash-flow snapshot; multi-month trend comparisons require duplicating the tab per month.'
  },
  'monthly-spending-analyzer': {
    scenario: 'Comparing budgeted vs. actual category spending for a 30-day cycle',
    inputs: ['Groceries: $500 Planned vs. $565 Actual', 'Dining Out: $250 Planned vs. $195 Actual', 'Utilities: $180 Planned vs. $210 Actual'],
    outcome: 'Total Variance = +$40 over plan ($565+$195+$210 = $970 vs. $930 planned)',
    limitations: 'Variance accuracy depends on categorizing every transaction consistently and separating transfers from true expenses.'
  },
  'monthly-bill-tracker': {
    scenario: 'Tracking 8 recurring bills across the 1st and 15th pay cycles',
    inputs: ['1st-Half Bills (Rent, Internet, Phone): $1,580', '2nd-Half Bills (Electric, Water, Insurance, Loans): $840'],
    outcome: 'Total Monthly Fixed Bills = $2,420 with due-date checkboxes preventing late fees',
    limitations: 'Tracks scheduled due dates and paid status manually; does not connect to bank bill-pay systems or send push notifications.'
  },
  '52-week-savings-challenge': {
    scenario: 'Classic progressive weekly plan ($1 in Week 1 increasing by $1 each week)',
    inputs: ['Week 1 Deposit: $1', 'Weekly Increment: +$1', 'Week 52 Deposit: $52'],
    outcome: 'Cumulative 52-Week Savings = $1,378.00',
    limitations: 'Standard order peaks in December ($202 across Weeks 49–52); reverse order is recommended if holiday spending is tight.'
  },
  '5000-savings-challenge': {
    scenario: 'Structured 52-week schedule targeting a $5,000 emergency cushion',
    inputs: ['Average Weekly Deposit: ~$96.15', 'Stepped Tiers: $50/wk (Q1) → $140/wk (Q4)'],
    outcome: 'Total Saved After 52 Weeks = $5,000.00',
    limitations: 'Fixed weekly tiers assume steady cash flow; irregular earners may need to pre-fund higher weeks during surplus months.'
  },
  '10000-savings-challenge': {
    scenario: 'High-velocity 52-week plan for a $10,000 down payment or reserve',
    inputs: ['Average Weekly Deposit: ~$192.31', 'Biweekly Equivalent: ~$384.62 per paycheck'],
    outcome: 'Total Saved After 52 Weeks = $10,000.00',
    limitations: 'Requires ~$833/month in surplus cash flow; verify core living expenses and high-APR debts are covered first.'
  },
  'biweekly-savings-challenge': {
    scenario: 'Aligning savings transfers with 26 biweekly paychecks per year',
    inputs: ['26 Pay Periods × $192.31 per Paycheck (or stepped $100 → $285)'],
    outcome: 'Total Saved Over 26 Paychecks = $5,000.00 (including two 3-paycheck months)',
    limitations: 'Designed specifically for 26-paycheck biweekly schedules; semi-monthly earners (24 paychecks) should divide their target by 24.'
  }
};
