/**
 * Formats time according to user specification:
 * - No dots in abbreviations: s, min, h, dzień/dni
 * - Sub-minute: e.g. "45 s"
 * - Sub-hour: e.g. "2 min 15 s"
 * - Multi-hour: e.g. "1 h 12 min 30 s"
 * - Multi-day: seconds disappear, e.g. "1 dzień 4 h 15 min" or "2 dni 3 h"
 */
export function formatLearningDuration(totalMinutes: number, totalSeconds?: number): string {
  let sec = totalSeconds !== undefined && totalSeconds > 0 ? Math.round(totalSeconds) : Math.round(totalMinutes * 60);
  if (sec <= 0) return '0 s';
  const days = Math.floor(sec / 86400);
  sec %= 86400;
  const hours = Math.floor(sec / 3600);
  sec %= 3600;
  const minutes = Math.floor(sec / 60);
  const seconds = sec % 60;

  if (days > 0) {
    const dStr = days === 1 ? '1 dzień' : `${days} dni`;
    const parts: string[] = [dStr];
    if (hours > 0) parts.push(`${hours} h`);
    if (minutes > 0) parts.push(`${minutes} min`);
    // seconds disappear when days > 0
    return parts.join(' ');
  }

  if (hours > 0) {
    return `${hours} h ${minutes} min ${seconds} s`;
  }

  if (minutes > 0) {
    return `${minutes} min ${seconds} s`;
  }

  return `${seconds} s`;
}

/**
 * Cleans long conversational queries or syllabus scopes so they fit cleanly in capsules
 * without overflowing or expanding card widths.
 */
export function cleanTopicTitle(raw: string, maxLength: number = 38): string {
  if (!raw) return '';
  let cleaned = raw.replace(/[\r\n]+/g, ' ').replace(/[•*#]/g, '').trim();
  // Strip parenthetical content containing scope/descriptions or long parentheses
  cleaned = cleaned.replace(/\s*\([^)]*(?:zakres|definicje|wzory|zadania|zastosowanie|opis|etap)[^)]*\)/gi, '').trim();
  cleaned = cleaned.replace(/\s*\([^)]*[\s\S]{15,}[^)]*\)/gi, '').trim();
  cleaned = cleaned.replace(/\s*[-–—]\s*$/, '').trim();

  // If there's a dash separator (e.g. "Topic - Introduction to..."), pick the most concise meaningful part
  if (cleaned.includes(' - ')) {
    const parts = cleaned.split(' - ').map((p) => p.trim()).filter(Boolean);
    if (parts.length > 1) {
      if (parts[0].length <= maxLength) {
        cleaned = parts[0];
      } else if (parts[1].length <= maxLength) {
        cleaned = parts[1];
      } else {
        cleaned = parts[0];
      }
    }
  }

  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  if (cleaned.length > maxLength) {
    return cleaned.slice(0, maxLength - 1).trim() + '…';
  }
  return cleaned;
}
