import { DurationTypeValue } from '../../Domain/Membership/membership-finance.models';
import { AppLang } from '../i18n/language-service';

export const CAIRO_TIMEZONE = 'Africa/Cairo';
export const CURRENCY_CODE = 'EGP';

/**
 * Generates a cryptographically strong UUIDv4 request identifier once per intentional operation.
 */
export function generateRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }

  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Formats an amount in EGP consistently across the application.
 */
export function formatEgp(amount: number | null | undefined, lang: AppLang = 'en'): string {
  const safe = Number(amount ?? 0);
  const formatted = safe.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return lang === 'ar' ? `${formatted} ج.م` : `${formatted} ${CURRENCY_CODE}`;
}

/**
 * Formats a subscription duration (1 = Days, 2 = Hours, 3 = Calendar Years).
 */
export function formatSubscriptionDuration(
  durationType: DurationTypeValue | number | null | undefined,
  durationValue: number | null | undefined,
  lang: AppLang = 'en',
): string {
  const value = Number(durationValue ?? 0);
  if (!value || !durationType) {
    return lang === 'ar' ? '—' : '—';
  }

  if (durationType === 1) {
    if (lang === 'ar') {
      if (value === 1) return 'يوم واحد';
      if (value === 2) return 'يومان';
      return value <= 10 ? `${value} أيام` : `${value} يوم`;
    }
    return value === 1 ? '1 day' : `${value} days`;
  }

  if (durationType === 2) {
    if (lang === 'ar') {
      if (value === 1) return 'ساعة واحدة';
      if (value === 2) return 'ساعتان';
      return value <= 10 ? `${value} ساعات` : `${value} ساعة`;
    }
    return value === 1 ? '1 hour' : `${value} hours`;
  }

  if (durationType === 3) {
    if (lang === 'ar') {
      if (value === 1) return 'سنة ميلادية';
      if (value === 2) return 'سنتان ميلاديتان';
      return value <= 10 ? `${value} سنوات ميلادية` : `${value} سنة ميلادية`;
    }
    return value === 1 ? '1 calendar year' : `${value} calendar years`;
  }

  return `${value}`;
}

/**
 * Parses a Cairo wall-clock ISO-like string ("YYYY-MM-DDTHH:mm:ss(.fffffff)") into numeric components
 * WITHOUT shifting through the browser's local timezone.
 */
export interface WallClockParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function parseWallClockParts(raw: string | null | undefined): WallClockParts | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  const match = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?/,
  );
  if (!match) return null;

  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: Number(match[4] ?? 0),
    minute: Number(match[5] ?? 0),
    second: Number(match[6] ?? 0),
  };
}

/**
 * Returns the current Cairo wall-clock parts using Intl.DateTimeFormat with Africa/Cairo timezone.
 */
export function getNowCairoParts(now: Date = new Date()): WallClockParts {
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: CAIRO_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    const parts = fmt.formatToParts(now);
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
    return {
      year: get('year'),
      month: get('month'),
      day: get('day'),
      hour: get('hour') % 24,
      minute: get('minute'),
      second: get('second'),
    };
  } catch {
    return {
      year: now.getFullYear(),
      month: now.getMonth() + 1,
      day: now.getDate(),
      hour: now.getHours(),
      minute: now.getMinutes(),
      second: now.getSeconds(),
    };
  }
}

export function compareWallClockParts(a: WallClockParts, b: WallClockParts): number {
  const keys: (keyof WallClockParts)[] = ['year', 'month', 'day', 'hour', 'minute', 'second'];
  for (const key of keys) {
    if (a[key] !== b[key]) {
      return a[key] - b[key];
    }
  }
  return 0;
}

/**
 * Determines whether a membership expiration string (Cairo wall-clock) is expired relative to current Cairo time.
 */
export function isCairoDateExpired(endDate: string | null | undefined, now: Date = new Date()): boolean {
  const parts = parseWallClockParts(endDate);
  if (!parts) return false;
  const nowCairo = getNowCairoParts(now);
  return compareWallClockParts(parts, nowCairo) <= 0;
}

/**
 * Formats a Cairo wall-clock membership date string for display WITHOUT timezone conversion.
 */
export function formatCairoWallClock(
  raw: string | null | undefined,
  includeTime = true,
): string {
  if (!raw) return '—';
  const trimmed = String(raw).trim();
  // If string explicitly ends with Z or timezone offset, format in Africa/Cairo timezone
  if (/[zZ]$|[+-]\d{2}:\d{2}$/.test(trimmed)) {
    return formatUtcInCairo(trimmed, includeTime);
  }
  const parts = parseWallClockParts(trimmed);
  if (!parts) return trimmed;

  const dateStr = `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`;
  if (!includeTime) return dateStr;
  return `${dateStr} ${pad2(parts.hour)}:${pad2(parts.minute)}`;
}

/**
 * Formats a UTC ISO timestamp in Africa/Cairo timezone.
 */
export function formatUtcInCairo(
  utcIso: string | null | undefined,
  includeTime = true,
): string {
  if (!utcIso) return '—';
  const trimmed = String(utcIso).trim();
  const normalized = /[zZ]$|[+-]\d{2}:\d{2}$/.test(trimmed) ? trimmed : `${trimmed}Z`;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    return formatCairoWallClock(trimmed, includeTime);
  }

  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: CAIRO_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      ...(includeTime
        ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' as const }
        : {}),
    });
    const parts = fmt.formatToParts(parsed);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
    const datePart = `${get('year')}-${get('month')}-${get('day')}`;
    if (!includeTime) return datePart;
    return `${datePart} ${get('hour')}:${get('minute')}`;
  } catch {
    return trimmed;
  }
}

/**
 * Formats a YYYY-MM-DD Cairo business date cleanly without shifting it.
 */
export function formatBusinessDate(businessDate: string | null | undefined): string {
  if (!businessDate) return '—';
  const match = String(businessDate)
    .trim()
    .match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : String(businessDate).trim();
}

/**
 * Computes an indicative (non-authoritative) renewal period preview in Cairo calendar arithmetic.
 * Annual subscriptions use calendar years (NOT 365 fixed days).
 * Backend receipt remains authoritative.
 */
export function computeIndicativeRenewalPreview(
  currentEndDate: string | null | undefined,
  durationType: DurationTypeValue,
  durationValue: number,
  now: Date = new Date(),
): { startDisplay: string; endDisplay: string; isExpired: boolean } | null {
  if (!durationValue || durationValue <= 0) return null;

  const endParts = parseWallClockParts(currentEndDate);
  const nowParts = getNowCairoParts(now);
  const expired = !endParts || compareWallClockParts(endParts, nowParts) <= 0;
  const startParts = expired ? nowParts : endParts!;

  const computedEnd = addCalendarDuration(startParts, durationType, durationValue);
  if (!computedEnd) return null;

  return {
    startDisplay: formatParts(startParts),
    endDisplay: formatParts(computedEnd),
    isExpired: expired,
  };
}

function addCalendarDuration(
  start: WallClockParts,
  durationType: DurationTypeValue,
  durationValue: number,
): WallClockParts | null {
  if (durationType === 3) {
    // Calendar years — clamp Feb 29 to Feb 28 on non-leap years, matching .NET DateTime.AddYears
    const targetYear = start.year + durationValue;
    const maxDay = daysInMonth(targetYear, start.month);
    return {
      ...start,
      year: targetYear,
      day: Math.min(start.day, maxDay),
    };
  }

  // Use UTC calendar math on wall-clock numbers (pure calendar arithmetic without browser DST)
  const utcMs = Date.UTC(
    start.year,
    start.month - 1,
    start.day,
    start.hour,
    start.minute,
    start.second,
  );

  let nextDate: Date;
  if (durationType === 1) {
    nextDate = new Date(utcMs);
    nextDate.setUTCDate(nextDate.getUTCDate() + durationValue);
  } else if (durationType === 2) {
    nextDate = new Date(utcMs);
    nextDate.setUTCHours(nextDate.getUTCHours() + durationValue);
  } else {
    return null;
  }

  return {
    year: nextDate.getUTCFullYear(),
    month: nextDate.getUTCMonth() + 1,
    day: nextDate.getUTCDate(),
    hour: nextDate.getUTCHours(),
    minute: nextDate.getUTCMinutes(),
    second: nextDate.getUTCSeconds(),
  };
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function formatParts(parts: WallClockParts): string {
  return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)} ${pad2(parts.hour)}:${pad2(parts.minute)}`;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}
