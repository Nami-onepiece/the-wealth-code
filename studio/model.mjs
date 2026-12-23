export const defaults = Object.freeze({
  income: 5000, essentials: 2400, flexible: 700, debt: 6000, apr: 12,
  debtPayment: 300, savings: 3000, contribution: 400, goal: 15000,
  months: 24, annualReturn: 4
});
const limits = {
  income: [0, 1e12], essentials: [0, 1e12], flexible: [0, 1e12],
  debt: [0, 1e12], apr: [0, 100], debtPayment: [0, 1e12],
  savings: [0, 1e12], contribution: [0, 1e12], goal: [0, 1e12],
  months: [1, 600], annualReturn: [-50, 100]
};
export function validatePlan(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Invalid plan');
  const out = {};
  for (const [key, [min, max]] of Object.entries(limits)) {
    const n = input[key];
    if (typeof n !== 'number' || !Number.isFinite(n) || n < min || n > max ||
        (key === 'months' && !Number.isInteger(n))) throw Error('Invalid ' + key);
    out[key] = n;
  }
  return out;
}
export function calculate(input) {
  const p = validatePlan(input);
  const rate = Math.expm1(Math.log1p(p.annualReturn / 100) / 12);
  const debtRate = p.apr / 1200;
  let savings = p.savings, debt = p.debt, interest = 0;
  let payoff = debt === 0 ? 0 : null;
  const rows = [{ month: 0, savings, debt }];
  for (let month = 1; month <= Math.max(p.months, 600); month++) {
    if (debt > 0) {
      const charge = debt * debtRate;
      interest += charge;
      debt = Math.max(0, debt + charge - p.debtPayment);
      if (debt < 0.005) { debt = 0; payoff = month; }
    }
    if (month <= p.months) {
      savings = savings * (1 + rate) + p.contribution;
      rows.push({ month, savings, debt });
    }
  }
  return {
    cashLeft: p.income - p.essentials - p.flexible - p.debtPayment - p.contribution,
    emergencyMonths: p.essentials ? p.savings / p.essentials : null,
    projectedSavings: savings, goalGap: Math.max(0, p.goal - savings),
    payoffMonths: payoff, interestToPayoff: payoff === null ? null : interest, rows
  };
}
