export * from './techSupportLibrary.ts';
import {
  ERROR_LIBRARY_ENTRIES,
  type ErrorLibraryEntry
} from './techSupportLibrary.ts';

/** @deprecated Użyj typów i kolekcji z `./techSupportLibrary.ts` (`ErrorLibraryEntry`). */
export type TechSupportCategory = 'browsers' | 'system' | 'programming' | 'apps';

/** @deprecated Użyj `ErrorLibraryEntry` z `./techSupportLibrary.ts`. */
export interface TechSupportPreset {
  id: string;
  category: TechSupportCategory;
  categoryLabel: string;
  title: string;
  query: string;
  popularity: number;
  badge: string;
  iconName: 'Globe' | 'Laptop' | 'Code2' | 'Wifi' | 'Wrench';
}

function mapCategoryLegacy(cat: ErrorLibraryEntry['category']): TechSupportCategory {
  if (cat === 'browsers' || cat === 'internet') return 'browsers';
  if (cat === 'programming') return 'programming';
  if (cat === 'windows_os' || cat === 'hardware' || cat === 'storage_perf' || cat === 'error_codes') {
    return 'system';
  }
  return 'apps';
}

function mapIconLegacy(icon: ErrorLibraryEntry['iconName']): TechSupportPreset['iconName'] {
  if (icon === 'Globe' || icon === 'Wifi' || icon === 'Code2') return icon;
  if (icon === 'Terminal') return 'Code2';
  if (icon === 'Monitor' || icon === 'Cpu' || icon === 'HardDrive' || icon === 'Laptop') return 'Laptop';
  return 'Wrench';
}

/**
 * @deprecated Adapter kompatybilności wstecznej pochodny z `ERROR_LIBRARY_ENTRIES`.
 * Interfejs użytkownika Tech Support korzysta bezpośrednio z `techSupportLibrary.ts`
 * bez etykiety „Presety” i bez wyświetlania sztucznych wskaźników popularności.
 */
export const TECH_SUPPORT_PRESETS: TechSupportPreset[] = ERROR_LIBRARY_ENTRIES.map((entry, idx) => ({
  id: entry.id,
  category: mapCategoryLegacy(entry.category),
  categoryLabel: entry.categoryLabel,
  title: entry.title,
  query: entry.suggestedQuery,
  popularity: Math.max(80, 98 - idx),
  badge: entry.errorCode || entry.categoryLabel,
  iconName: mapIconLegacy(entry.iconName)
}));
