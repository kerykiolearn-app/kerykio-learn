import type { Attachment, SupportContextFields } from '../types/index.ts';
import { sanitizeSupportContextFields } from './supportInputValidation.ts';

export type DiagnosticCategoryIconKey =
  | 'Laptop'
  | 'Smartphone'
  | 'Cpu'
  | 'HardDrive'
  | 'Wifi'
  | 'Globe'
  | 'Cloud'
  | 'AppWindow'
  | 'Monitor'
  | 'Lock'
  | 'Printer'
  | 'Terminal'
  | 'Shield'
  | 'Wrench'
  | 'Layers'
  | 'FileText';

export interface DiagnosticAnimationTile {
  id: string;
  label: string;
  iconName: DiagnosticCategoryIconKey;
  focusHint: string;
  isDynamicOther?: boolean;
}

export interface DiagnosticStageStep {
  progress: number;
  tileIndex: number;
  message: string;
}

export interface DiagnosticAnimationPlan {
  primaryDomainLabel: string;
  tiles: DiagnosticAnimationTile[];
  stages: DiagnosticStageStep[];
}

interface DomainRule extends DiagnosticAnimationTile {
  shortTag: string;
  pattern: RegExp;
}

const DOMAIN_RULES: DomainRule[] = [
  {
    id: 'network',
    label: 'Sieć / Wi-Fi',
    shortTag: 'Sieć',
    iconName: 'Wifi',
    focusHint: 'Analiza objawów łączności i routingu',
    pattern: /(wi-?fi|internet|siec\w*|router|modem|dns|vpn|bluetooth|rozlacza\w*|laczy\w*|timeout|err_connection|offline|ethernet|lan\b|port\s*\d+)/gi
  },
  {
    id: 'os',
    label: 'System operacyjny',
    shortTag: 'System',
    iconName: 'Monitor',
    focusHint: 'Ocena warstwy systemu i aktualizacji',
    pattern: /(windows|macos|linux|ubuntu|aktualizac\w*|update|sterownik\w*|driver|bsod|0x[0-9a-f]+|czarny\s+ekran|niebieski\s+ekran|boot|uruchamia\w*|system\w*)/gi
  },
  {
    id: 'apps',
    label: 'Aplikacje',
    shortTag: 'Aplikacje',
    iconName: 'AppWindow',
    focusHint: 'Analiza awarii i zachowania programów',
    pattern: /(aplikac\w*|program\w*|apka|appka|gra\b|gry\b|steam|office|word|excel|powerpoint|blender|platnik|eksport\w*|zamyka\w*|wywala\w*|wyskakuj\w*)/gi
  },
  {
    id: 'browser',
    label: 'Przeglądarka / WWW',
    shortTag: 'WWW',
    iconName: 'Globe',
    focusHint: 'Analiza ładowania stron i certyfikatów',
    pattern: /(chrome|edge|firefox|safari|opera|przegladark\w*|strona|witryn\w*|portal|http\s*[45]\d\d|404|502|503|ssl|certyfikat|cors|ciasteczk\w*)/gi
  },
  {
    id: 'computer',
    label: 'Komputer / Laptop',
    shortTag: 'Komputer',
    iconName: 'Laptop',
    focusHint: 'Kontekst platformy i urządzenia',
    pattern: /(komputer\w*|laptop\w*|notebook\w*|macbook\w*|imac\w*|pc\b|stacjonar\w*)/gi
  },
  {
    id: 'smartphone',
    label: 'Smartfon',
    shortTag: 'Smartfon',
    iconName: 'Smartphone',
    focusHint: 'Analiza urządzenia mobilnego i systemu',
    pattern: /(smartfon\w*|telefon\w*|iphone\w*|ipad\w*|android\w*|ios\b|sim\b|dane\s+komorkow\w*)/gi
  },
  {
    id: 'cpu_ram',
    label: 'Procesor / RAM',
    shortTag: 'Wydajność',
    iconName: 'Cpu',
    focusHint: 'Analiza objawów obciążenia i spowolnień',
    pattern: /(cpu\b|procesor\w*|ram\b|pamiec\s+operacyjn\w*|przegrzew\w*|wentylator\w*|wiatrak\w*|muli|wolno|zacina\w*|zawiesza\w*|crash|freez\w*|lag\w*)/gi
  },
  {
    id: 'storage',
    label: 'Pamięć / Dysk',
    shortTag: 'Pamięć',
    iconName: 'HardDrive',
    focusHint: 'Ocena błędów zapisu, plików i nośników',
    pattern: /(dysk\w*|ssd\b|hdd\b|nvme\b|pendrive|partycj\w*|brak\s+miejsca|zapis\w*|odczyt\w*|plik\w*|folder\w*|katalog\w*|uszkodz\w*)/gi
  },
  {
    id: 'cloud',
    label: 'Chmura / Usługi',
    shortTag: 'Chmura',
    iconName: 'Cloud',
    focusHint: 'Weryfikacja usług zdalnych i synchronizacji',
    pattern: /(chmur\w*|cloud|onedrive|drive|dropbox|icloud|synchroniz\w*|teams|zoom|discord|poczt\w*|mail|outlook|gmail|serwer\w*|uslug\w*)/gi
  },
  {
    id: 'auth',
    label: 'Konto / Dostęp',
    shortTag: 'Konto',
    iconName: 'Lock',
    focusHint: 'Analiza logowania, haseł i uprawnień',
    pattern: /(konto\w*|hasl\w*|login|logowan\w*|uprawnien\w*|blokuj\w*|zablokow\w*|401|403|2fa|autoryzac\w*|dwuetapow\w*)/gi
  },
  {
    id: 'peripherals',
    label: 'Peryferia / Sprzęt',
    shortTag: 'Peryferia',
    iconName: 'Printer',
    focusHint: 'Analiza podłączonych urządzeń i zasilania',
    pattern: /(drukark\w*|skaner\w*|klawiatur\w*|mysz\w*|touchpad|gladzik|sluchawk\w*|glosnik\w*|mikrofon\w*|kamer\w*|hdmi|usb\b|monitor\w*|ladowark\w*|bateri\w*|zasilacz\w*)/gi
  },
  {
    id: 'dev',
    label: 'Kod / Konsola',
    shortTag: 'Kod',
    iconName: 'Terminal',
    focusHint: 'Analiza śladów stosu i komend uruchomienia',
    pattern: /(python|node|npm|git\b|docker|terminal|konsol\w*|skrypt\w*|typeerror|exception|traceback|eaddrinuse|enoent|kompilac\w*)/gi
  }
];

function normalizeAsciiForMatch(value: string): string {
  return value
    .toLowerCase()
    .replace(/ą/g, 'a')
    .replace(/ć/g, 'c')
    .replace(/ę/g, 'e')
    .replace(/ł/g, 'l')
    .replace(/ń/g, 'n')
    .replace(/ó/g, 'o')
    .replace(/ś/g, 's')
    .replace(/[źż]/g, 'z');
}

function buildAdaptiveOtherTile(
  asciiCombined: string,
  rankedMatches: DomainRule[],
  selectedIds: Set<string>,
  hasImages: boolean,
  hasLogs: boolean
): DiagnosticAnimationTile {
  if (hasImages || hasLogs) {
    const label =
      hasImages && hasLogs
        ? 'Inne: Zrzut i logi'
        : hasImages
          ? 'Inne: Zrzut ekranu'
          : 'Inne: Pliki logów';
    return {
      id: 'other_attachments',
      label,
      iconName: 'FileText',
      focusHint: 'Bezpośrednia analiza załączonych materiałów',
      isDynamicOther: true
    };
  }

  const extraMatched = rankedMatches.find((rule) => !selectedIds.has(rule.id));
  if (extraMatched) {
    return {
      id: `other_${extraMatched.id}`,
      label: `Inne: ${extraMatched.shortTag}`,
      iconName: extraMatched.iconName,
      focusHint: extraMatched.focusHint,
      isDynamicOther: true
    };
  }

  if (/(bateri\w*|ladow\w*|zasil\w*|kabel|wtyczk\w*)/.test(asciiCombined)) {
    return {
      id: 'other_power',
      label: 'Inne: Zasilanie',
      iconName: 'Wrench',
      focusHint: 'Ocena czynników zasilania i przewodów',
      isDynamicOther: true
    };
  }

  if (/(wirus|malware|antywirus|zapor|firewall|bezpiecz|podejrzan)/.test(asciiCombined)) {
    return {
      id: 'other_security',
      label: 'Inne: Ochrona',
      iconName: 'Shield',
      focusHint: 'Weryfikacja ograniczeń zapory i ochrony',
      isDynamicOther: true
    };
  }

  return {
    id: 'other_context',
    label: 'Inne',
    iconName: 'Layers',
    focusHint: 'Dodatkowy kontekst, wyjątki i czynniki poboczne',
    isDynamicOther: true
  };
}

/**
 * Buduje deterministyczny, kontekstowy plan animacji diagnostycznej oparty na opisie,
 * opcjonalnych polach szczegółów oraz załącznikach — bez fikcyjnej telemetrii sprzętowej.
 */
export function buildDiagnosticAnimationPlan(
  issueDescription?: string,
  contextFields?: SupportContextFields,
  attachments: Pick<Attachment, 'type' | 'name'>[] = []
): DiagnosticAnimationPlan {
  const cleanCtx = sanitizeSupportContextFields(contextFields);
  const rawCombined = [
    issueDescription || '',
    cleanCtx?.deviceOrOs || '',
    cleanCtx?.errorCodeOrMessage || '',
    cleanCtx?.expectedBehavior || '',
    cleanCtx?.startedWhen || '',
    cleanCtx?.attemptedActions || ''
  ]
    .filter(Boolean)
    .join(' ');
  const asciiCombined = normalizeAsciiForMatch(rawCombined);

  const hasImages = attachments.some((att) => att.type === 'image');
  const hasLogs = attachments.some((att) => att.type !== 'image');

  const scored = DOMAIN_RULES.map((rule) => {
    const matches = asciiCombined.match(rule.pattern);
    let score = matches ? matches.length * 10 : 0;
    if (cleanCtx?.deviceOrOs && (normalizeAsciiForMatch(cleanCtx.deviceOrOs).match(rule.pattern)?.length || 0) > 0) {
      score += 12;
    }
    if (cleanCtx?.errorCodeOrMessage && (normalizeAsciiForMatch(cleanCtx.errorCodeOrMessage).match(rule.pattern)?.length || 0) > 0) {
      score += 8;
    }
    return { rule, score };
  })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  const matchedRules = scored.map((s) => s.rule);
  const chosen: DiagnosticAnimationTile[] = matchedRules.slice(0, 4).map((r) => ({
    id: r.id,
    label: r.label,
    iconName: r.iconName,
    focusHint: r.focusHint
  }));

  const defaultOrderIds = ['os', 'apps', 'network', 'computer'];
  for (const fallbackId of defaultOrderIds) {
    if (chosen.length >= 4) break;
    if (chosen.some((t) => t.id === fallbackId)) continue;
    const rule = DOMAIN_RULES.find((r) => r.id === fallbackId);
    if (rule) {
      chosen.push({
        id: rule.id,
        label: rule.label,
        iconName: rule.iconName,
        focusHint: rule.focusHint
      });
    }
  }

  const selectedIds = new Set(chosen.map((t) => t.id));
  const fifthDynamicTile = buildAdaptiveOtherTile(
    asciiCombined,
    matchedRules,
    selectedIds,
    hasImages,
    hasLogs
  );

  const tiles = [...chosen.slice(0, 4), fifthDynamicTile];
  const primaryDomainLabel = matchedRules[0]?.label || tiles[0].label;

  const hasStructuredContext = Boolean(cleanCtx && Object.keys(cleanCtx).length > 0);
  const stage1Message = hasStructuredContext
    ? 'Przegląd opisu usterki oraz podanych szczegółów technicznych...'
    : 'Przegląd opisu objawów i identyfikacja głównego obszaru problemu...';

  const stage2Message =
    hasImages && hasLogs
      ? 'Analiza załączonych zrzutów ekranu (Vision AI) oraz treści plików logów...'
      : hasImages
        ? 'Analiza komunikatów i elementów widocznych na załączonym zrzucie ekranu...'
        : hasLogs
          ? 'Analiza treści i sygnatur błędów w załączonych plikach tekstowych...'
          : `Porównywanie objawów w kategorii ${tiles[1].label} oraz ${tiles[0].label}...`;

  const stages: DiagnosticStageStep[] = [
    { progress: 16, tileIndex: 0, message: stage1Message },
    { progress: 36, tileIndex: 1, message: stage2Message },
    {
      progress: 58,
      tileIndex: 2,
      message: `Dobór najbardziej prawdopodobnych hipotez dla obszaru: ${tiles[2].label}...`
    },
    {
      progress: 78,
      tileIndex: 3,
      message: `Przygotowanie bezpiecznych procedur i weryfikacji (${tiles[3].label})...`
    },
    {
      progress: 90,
      tileIndex: 4,
      message: `Uwzględnienie kontekstu (${fifthDynamicTile.label}) i porządkowanie raportu...`
    }
  ];

  return {
    primaryDomainLabel,
    tiles,
    stages
  };
}
