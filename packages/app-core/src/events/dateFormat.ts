type DateValue = Date | string | null | undefined;

// Inter Bold advances in em. Fit the month to a typical two-digit day,
// even for narrow dates like 11, without adding space between letters.
const monthWidth: Record<string, number> = {
  IAN: 1.79, JAN: 2.07, FEB: 1.86, MAR: 2.33, APR: 2.05, MAI: 1.96, MAY: 2.33,
  IUN: 1.77, JUN: 2.08, IUL: 1.58, JUL: 1.88, AUG: 2.21, SEP: 1.91, SEPT: 2.58,
  OCT: 2.18, NOV: 2.24, NOI: 1.81, DEC: 2.07,
};

export function eventMonthScale(month: string) {
  return 1.2 / (monthWidth[month.toUpperCase()] ?? 2.07);
}

/** Locale is an input, never an application's global i18n singleton. */
export function formatEventTime(value: DateValue, language = 'en') {
  const date = value instanceof Date ? value : new Date(value ?? '');
  return Number.isNaN(date.getTime()) ? '--:--' : new Intl.DateTimeFormat(
    language === 'ro' ? 'ro-RO' : 'en-GB',
    { hour: '2-digit', minute: '2-digit', hour12: false },
  ).format(date);
}
