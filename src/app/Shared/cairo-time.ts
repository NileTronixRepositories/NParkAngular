const formatters = ['en-GB', 'ar-EG'].map(locale => new Intl.DateTimeFormat(locale, {
  timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short',
}));

export function cairoTime(utc: string | Date | null, arabic: boolean): string {
  if (!utc) return '';
  const date = new Date(utc);
  return Number.isFinite(date.getTime()) ? formatters[Number(arabic)].format(date) : '';
}
