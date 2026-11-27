/**
 * Utility functions for safe date parsing, formatting and persistence.
 * Prevents timezone offset shifts and locale parsing bugs (e.g. "12.10.2026" being evaluated as December 10).
 */

export function parseSafeDate(input: string | number | Date | null | undefined): Date | null {
  if (input === null || input === undefined || input === '') {
    return null;
  }

  if (input instanceof Date) {
    return isNaN(input.getTime()) ? null : input;
  }

  if (typeof input === 'number') {
    const d = new Date(input);
    return isNaN(d.getTime()) ? null : d;
  }

  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) return null;

    // 1. Sprawdź format polski: DD.MM.YYYY lub DD/MM/YYYY (opcjonalnie z godziną)
    const plMatch = trimmed.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})(?:[,\s]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/);
    if (plMatch) {
      const day = parseInt(plMatch[1], 10);
      const month = parseInt(plMatch[2], 10) - 1; // 0-indexed
      const year = parseInt(plMatch[3], 10);
      const hour = plMatch[4] ? parseInt(plMatch[4], 10) : 0;
      const min = plMatch[5] ? parseInt(plMatch[5], 10) : 0;
      const sec = plMatch[6] ? parseInt(plMatch[6], 10) : 0;

      const dateObj = new Date(year, month, day, hour, min, sec);
      return isNaN(dateObj.getTime()) ? null : dateObj;
    }

    // 2. Sprawdź format prosty YYYY-MM-DD (bez czasu) - interpretuj w lokalnej strefie, by uniknąć przesunięcia o dzień
    const ymdMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (ymdMatch) {
      const year = parseInt(ymdMatch[1], 10);
      const month = parseInt(ymdMatch[2], 10) - 1;
      const day = parseInt(ymdMatch[3], 10);
      const dateObj = new Date(year, month, day, 12, 0, 0); // bezpieczne południe lokalne
      return isNaN(dateObj.getTime()) ? null : dateObj;
    }

    // 3. Pełny ISO 8601 lub format standardowy JS
    const parsed = new Date(trimmed);
    if (!isNaN(parsed.getTime())) {
      return parsed;
    }
  }

  return null;
}

export function formatDate(
  input: string | number | Date | null | undefined,
  options?: Intl.DateTimeFormatOptions
): string {
  const d = parseSafeDate(input);
  if (!d) return '';

  const defaultOptions: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    ...options
  };

  try {
    return d.toLocaleDateString('pl-PL', defaultOptions);
  } catch {
    return d.toLocaleDateString();
  }
}

export function formatDateTime(
  input: string | number | Date | null | undefined,
  options?: Intl.DateTimeFormatOptions
): string {
  const d = parseSafeDate(input);
  if (!d) return '';

  const defaultOptions: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    ...options
  };

  try {
    return d.toLocaleString('pl-PL', defaultOptions);
  } catch {
    return d.toLocaleString();
  }
}

export function formatDateShort(input: string | number | Date | null | undefined): string {
  const d = parseSafeDate(input);
  if (!d) return '';

  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}.${month}.${year}`;
}

export function getNowIso(): string {
  return new Date().toISOString();
}

export function getTodayLocalDateStr(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
