import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { defaults, validatePlan, calculate } from '../model.mjs';
import { entitled } from '../../supabase/functions/_shared/billing-policy.mjs';
test('browser and server use the same model', () => {
  assert.equal(readFileSync(new URL('../model.mjs', import.meta.url), 'utf8'),
    readFileSync(new URL('../../supabase/functions/_shared/model.mjs', import.meta.url), 'utf8'));
});
test('zero interest and zero return calculations', () => {
  const r = calculate({ ...defaults, income:3000, essentials:1000, flexible:200,
    debt:1200, apr:0, debtPayment:100, savings:1000, contribution:100,
    goal:2200, months:12, annualReturn:0 });
  assert.equal(r.cashLeft, 1600);
  assert.equal(r.payoffMonths, 12);
  assert.equal(r.interestToPayoff, 0);
  assert.equal(r.projectedSavings, 2200);
  assert.equal(r.goalGap, 0);
  assert.equal(r.rows.length, 13);
  assert.equal(r.rows.at(-1).debt, 0);
});
test('insufficient payment and zero expenses are handled', () => {
  const r = calculate({ ...defaults, debt:10000, apr:24, debtPayment:50, essentials:0 });
  assert.equal(r.payoffMonths, null);
  assert.equal(r.emergencyMonths, null);
  assert.ok(r.rows.at(-1).debt > 10000);
});
test('invalid inputs are rejected', () => {
  for (const patch of [{ income:-1 }, { months:1.5 }, { months:601 },
    { annualReturn:-100 }, { apr:Infinity }, { debt:'100' }]) {
    assert.throws(() => validatePlan({ ...defaults, ...patch }));
  }
});
test('subscription access expires and never crosses test/live modes', () => {
  const now = Date.parse('2027-01-01T00:00:00Z');
  const row = { status:'active', livemode:false, period_end:'2027-02-01T00:00:00Z' };
  assert.equal(entitled(row, false, now), true);
  assert.equal(entitled(row, true, now), false);
  assert.equal(entitled({ ...row, status:'past_due' }, false, now), false);
  assert.equal(entitled({ ...row, period_end:'2026-12-01T00:00:00Z' }, false, now), false);
  assert.equal(entitled(null, false, now), false);
});
