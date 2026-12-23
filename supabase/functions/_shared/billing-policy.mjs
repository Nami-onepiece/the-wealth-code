export function entitled(row, live, now = Date.now()) {
  return !!row && row.livemode === live && ['active', 'trialing'].includes(row.status) &&
    !!row.period_end && Date.parse(row.period_end) > now;
}
