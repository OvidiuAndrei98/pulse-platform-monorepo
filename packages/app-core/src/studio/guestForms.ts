export function validInvitationCount(value: string) {
  return /^[1-9]\d{0,2}$/.test(value) && Number(value) <= 100;
}

export function stepInvitationCount(value: string, delta: 1 | -1) {
  return String(Math.min(100, Math.max(1, (Number(value) || 0) + delta)));
}

export function promoIssues(code: string, discount: string, limit: string, duplicate: boolean,
  period?: { start: string; end: string }) {
  return {
    code: duplicate ? "mDuplicate" : !/^[A-Z0-9_-]{3,40}$/.test(code.trim()) ? "mCodeHint" : undefined,
    discount: !/^[1-9]\d?$/.test(discount) || +discount > 90 ? "mDiscountRange" : undefined,
    limit: limit && (!/^[1-9]\d*$/.test(limit) || +limit > 2147483647) ? "mLimitRange" : undefined,
    period: period && !(Date.parse(period.start) < Date.parse(period.end)) ? "mTimeRange" : undefined,
  };
}
