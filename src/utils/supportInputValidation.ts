import type {
  Attachment,
  EvidenceStrengthLevel,
  ProcessedAttachmentInfo,
  SupportContextFields,
  TechDiagnosisCause
} from '../types/index.ts';

export const MAX_SUPPORT_ATTACHMENTS = 4;
export const MAX_SUPPORT_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB na zrzut ekranu
export const MAX_SUPPORT_TEXT_FILE_BYTES = 1 * 1024 * 1024; // 1 MB na plik tekstowy / logów
export const MAX_SUPPORT_TEXT_CHARS = 24_000;

export const ALLOWED_SUPPORT_IMAGE_MIMES = [
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp'
] as const;

export const ALLOWED_SUPPORT_IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.webp'] as const;

export const ALLOWED_SUPPORT_TEXT_EXTS = [
  '.txt',
  '.log',
  '.json',
  '.csv',
  '.md',
  '.xml',
  '.ini',
  '.conf',
  '.yaml',
  '.yml',
  '.err',
  '.trace'
] as const;

export const SUPPORT_FILE_INPUT_ACCEPT = [
  '.png,.jpg,.jpeg,.webp',
  'image/png,image/jpeg,image/webp',
  ALLOWED_SUPPORT_TEXT_EXTS.join(','),
  'text/plain,application/json'
].join(',');

export type SupportAttachmentCategory = 'image' | 'text' | 'unsupported';

export interface AttachmentValidationResult {
  valid: boolean;
  category: SupportAttachmentCategory;
  error?: string;
}

export interface NormalizedBackendAttachment {
  name: string;
  kind: 'image' | 'text';
  dataUrl?: string;
  content?: string;
  byteSize: number;
  charCount?: number;
  truncated?: boolean;
}

export function getFileExtension(filename: string): string {
  const base = (filename || '').trim().toLowerCase();
  const dotIdx = base.lastIndexOf('.');
  return dotIdx >= 0 ? base.slice(dotIdx) : '';
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function classifySupportFile(name: string, mimeType = ''): SupportAttachmentCategory {
  const mime = (mimeType || '').toLowerCase().split(';')[0].trim();
  const ext = getFileExtension(name);

  if (
    (ALLOWED_SUPPORT_IMAGE_MIMES as readonly string[]).includes(mime) ||
    (!mime && (ALLOWED_SUPPORT_IMAGE_EXTS as readonly string[]).includes(ext)) ||
    (mime.startsWith('image/') && (ALLOWED_SUPPORT_IMAGE_EXTS as readonly string[]).includes(ext))
  ) {
    return 'image';
  }

  if (
    (ALLOWED_SUPPORT_TEXT_EXTS as readonly string[]).includes(ext) ||
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    mime === 'application/xml'
  ) {
    return 'text';
  }

  return 'unsupported';
}

export function validateSupportFileMeta(input: {
  name: string;
  mimeType?: string;
  sizeBytes?: number;
}): AttachmentValidationResult {
  const safeName = (input.name || 'plik').trim() || 'plik';
  const ext = getFileExtension(safeName);
  const category = classifySupportFile(safeName, input.mimeType || '');

  if (typeof input.sizeBytes === 'number' && input.sizeBytes <= 0) {
    return {
      valid: false,
      category,
      error: `Plik „${safeName}” jest pusty (0 B). Wybierz zrzut ekranu lub niepusty plik z treścią błędu.`
    };
  }

  if (category === 'unsupported') {
    if (ext === '.pdf' || (input.mimeType || '').toLowerCase() === 'application/pdf') {
      return {
        valid: false,
        category: 'unsupported',
        error: `Plik „${safeName}” (PDF) nie jest obsługiwany bezpośrednio w diagnostyce — wklej treść błędu tekstowo, prześlij log (.txt, .log) albo zrzut ekranu (PNG, JPG, WEBP).`
      };
    }
    return {
      valid: false,
      category: 'unsupported',
      error: `Nieobsługiwany typ pliku „${safeName}”. Obsługiwane są zrzuty ekranu (PNG, JPG, WEBP do 5 MB) oraz pliki tekstowe/logi (.txt, .log, .json, .csv, .md, .xml, .yaml, .ini do 1 MB).`
    };
  }

  if (category === 'image' && typeof input.sizeBytes === 'number' && input.sizeBytes > MAX_SUPPORT_IMAGE_BYTES) {
    return {
      valid: false,
      category: 'image',
      error: `Zrzut ekranu „${safeName}” ma rozmiar ${formatBytesCompact(input.sizeBytes)} i przekracza limit 5 MB.`
    };
  }

  if (category === 'text' && typeof input.sizeBytes === 'number' && input.sizeBytes > MAX_SUPPORT_TEXT_FILE_BYTES) {
    return {
      valid: false,
      category: 'text',
      error: `Plik tekstowy „${safeName}” ma rozmiar ${formatBytesCompact(input.sizeBytes)} i przekracza limit 1 MB.`
    };
  }

  return { valid: true, category };
}

export function hasLikelyBinaryContent(text: string): boolean {
  if (!text) return false;
  if (text.includes('\u0000')) return true;
  const sample = text.slice(0, 2000);
  let suspicious = 0;
  for (let i = 0; i < sample.length; i++) {
    const code = sample.charCodeAt(i);
    if (code < 32 && code !== 9 && code !== 10 && code !== 13) {
      suspicious++;
    }
  }
  return sample.length > 0 && suspicious / sample.length > 0.1;
}

function estimateBase64Bytes(base64Payload: string): number {
  const cleaned = base64Payload.replace(/\s+/g, '');
  if (!cleaned) return 0;
  let padding = 0;
  if (cleaned.endsWith('==')) padding = 2;
  else if (cleaned.endsWith('=')) padding = 1;
  return Math.max(0, Math.floor((cleaned.length * 3) / 4) - padding);
}

function decodeBase64Utf8(base64Payload: string): string {
  const binary = atob(base64Payload);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

/**
 * Serwerowa weryfikacja załączników wysyłanych do /api/support/diagnosis.
 * Odrzuca puste obiekty (same nazwy plików bez treści), nieobsługiwane MIME oraz pliki binarne udające tekst.
 */
export function validateBackendAttachmentPayload(
  rawAtt: Partial<Attachment> & { mimeType?: string }
): { ok: true; attachment: NormalizedBackendAttachment; meta: ProcessedAttachmentInfo } | { ok: false; error: string } {
  if (!rawAtt || typeof rawAtt !== 'object') {
    return { ok: false, error: 'Przesłano nieprawidłową strukturę załącznika.' };
  }

  const name = (typeof rawAtt.name === 'string' && rawAtt.name.trim()) ? rawAtt.name.trim().slice(0, 160) : 'zalacznik';
  const url = typeof rawAtt.url === 'string' ? rawAtt.url.trim() : '';

  const isImagePayload = rawAtt.type === 'image' || url.startsWith('data:image/');
  if (isImagePayload) {
    const match = url.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!match) {
      return {
        ok: false,
        error: `Obraz „${name}” nie zawiera prawidłowych zakodowanych danych PNG/JPG/WEBP i nie może zostać przeanalizowany.`
      };
    }

    const bytes = estimateBase64Bytes(match[2]);
    if (bytes <= 0) {
      return { ok: false, error: `Obraz „${name}” jest pusty lub uszkodzony.` };
    }
    if (bytes > MAX_SUPPORT_IMAGE_BYTES) {
      return {
        ok: false,
        error: `Obraz „${name}” przekracza dozwolony limit 5 MB po zakodowaniu (${formatBytesCompact(bytes)}).`
      };
    }

    return {
      ok: true,
      attachment: {
        name,
        kind: 'image',
        dataUrl: url,
        byteSize: bytes
      },
      meta: {
        name,
        kind: 'image',
        status: 'analyzed',
        byteSize: bytes
      }
    };
  }

  const metaCheck = validateSupportFileMeta({
    name,
    mimeType: rawAtt.mimeType || (url.match(/^data:([^;]+);/)?.[1] || ''),
    sizeBytes: rawAtt.size
  });
  if (!metaCheck.valid || metaCheck.category === 'unsupported') {
    return {
      ok: false,
      error: metaCheck.error || `Plik „${name}” nie jest obsługiwanym formatem tekstowym ani obrazem.`
    };
  }

  let textContent = typeof rawAtt.content === 'string' ? rawAtt.content : (typeof rawAtt.text === 'string' ? rawAtt.text : '');
  if (!textContent && url.startsWith('data:text/')) {
    const b64Match = url.match(/^data:text\/[^;]+(?:;charset=[^;]+)?;base64,(.+)$/i);
    if (b64Match) {
      try {
        textContent = decodeBase64Utf8(b64Match[1]);
      } catch {
        textContent = '';
      }
    }
  }

  if (!textContent || !textContent.trim()) {
    return {
      ok: false,
      error: `Plik „${name}” nie zawiera odczytywalnej treści tekstowej (przesłano pusty plik lub samą nazwę bez zawartości).`
    };
  }

  if (hasLikelyBinaryContent(textContent)) {
    return {
      ok: false,
      error: `Plik „${name}” zawiera dane binarne nieczytelne jako tekst/log i nie został przetworzony.`
    };
  }

  const trimmed = textContent.trim();
  const truncated = trimmed.length > MAX_SUPPORT_TEXT_CHARS;
  const boundedText = trimmed.slice(0, MAX_SUPPORT_TEXT_CHARS);
  const byteSize = rawAtt.size && rawAtt.size > 0 ? rawAtt.size : new TextEncoder().encode(trimmed).length;

  return {
    ok: true,
    attachment: {
      name,
      kind: 'text',
      content: boundedText,
      byteSize,
      charCount: boundedText.length,
      truncated
    },
    meta: {
      name,
      kind: 'text',
      status: 'analyzed',
      byteSize,
      charCount: boundedText.length
    }
  };
}

export function sanitizeSupportContextFields(fields?: SupportContextFields | null): SupportContextFields | undefined {
  if (!fields || typeof fields !== 'object') return undefined;
  const clean: SupportContextFields = {};
  const assign = (key: keyof SupportContextFields, limit: number) => {
    const val = typeof fields[key] === 'string' ? fields[key]?.trim() : '';
    if (val) {
      clean[key] = val.slice(0, limit);
    }
  };
  assign('expectedBehavior', 800);
  assign('startedWhen', 300);
  assign('deviceOrOs', 300);
  assign('errorCodeOrMessage', 600);
  assign('attemptedActions', 800);
  return Object.keys(clean).length > 0 ? clean : undefined;
}

export function hasAnyDiagnosticInput(
  issueDescription?: string,
  contextFields?: SupportContextFields,
  attachmentsCount = 0
): boolean {
  if ((issueDescription || '').trim().length > 0) return true;
  if (attachmentsCount > 0) return true;
  if (sanitizeSupportContextFields(contextFields)) return true;
  return false;
}

export type DiagnosticInputIssueKind =
  | 'empty'
  | 'punctuation'
  | 'gibberish'
  | 'too_vague'
  | 'off_topic'
  | 'ok';

export interface DiagnosticInputQualityResult {
  isValid: boolean;
  kind: DiagnosticInputIssueKind;
  reason: string | null;
  /** Sugerowane opóźnienie (ms) przed pokazaniem komunikatu ciągłej analizy w UI */
  liveDebounceMs: number;
}

const KNOWN_SHORT_TECH_AND_LANG_TOKENS = new Set([
  'pc', 'os', 'ai', 'ip', 'id', 'tv', 'bt', 'cd', 'rw', 'vr', 'ar', '3d', '2d',
  'cpu', 'gpu', 'ram', 'rom', 'ssd', 'hdd', 'usb', 'dns', 'ssl', 'tls', 'ssh',
  'vpn', 'cmd', 'cli', 'gui', 'api', 'url', 'uri', 'tcp', 'udp', 'lan', 'wan',
  'wlan', 'mac', 'sim', 'pin', 'puk', 'sms', 'mms', 'lte', 'gsm', 'gps', 'nfc',
  'psu', 'atx', 'pci', 'ddr', 'rtx', 'gtx', 'amd', 'ibm', 'hp', 'lg', 'msi',
  'rgb', 'led', 'lcd', 'oled', 'ips', 'dpi', 'ppi', 'fps', 'hz', 'khz', 'mhz',
  'ghz', 'kb', 'mb', 'gb', 'tb', 'ms', 'ios', 'bsod', 'uefi', 'bios', 'mbr',
  'gpt', 'ntfs', 'ext4', 'fat32', 'apfs', 'wsl', 'rdp', 'smb', 'nfs', 'kvm',
  'adb', 'sdk', 'jdk', 'jre', 'ndk', 'gcc', 'llvm', 'git', 'npm', 'npx', 'nvm',
  'sql', 'php', 'css', 'jsx', 'tsx', 'xml', 'yml', 'yaml', 'csv', 'txt', 'log',
  'pdf', 'exe', 'dll', 'zip', 'rar', 'iso', 'img', 'dmg', 'pkg', 'deb', 'rpm',
  'apk', 'ipa', 'bat', 'ps1', 'sys', 'tmp', 'var', 'usr', 'etc', 'bin', 'opt',
  'dev', 'env', 'pwd', 'sfc', 'dism', 'pwr', 'ctrl', 'alt', 'del', 'esc', 'tab',
  'fn', 'caps', 'num', 'vga', 'dvi', 'hdmi', 'xlr', 'http', 'https', 'ftp', 'sftp',
  'smtp', 'imap', 'pop', 'dhcp', 'arp', 'wps', 'wep', 'wpa', 'cdn', 'jwt', 'cors',
  'xss', 'eof', 'oom', 'pid', 'tty', 'utf', 'png', 'jpg', 'jpeg', 'webp', 'svg',
  'mp3', 'mp4', 'nvme', 'sata', 'raid', 'nas', 'san', 'aws', 'gcp', 'iam', 'vpc',
  'wi', 'fi', 'app', 'net', 'err', 'ok', 'pl', 'en', 'us', 'eu'
]);

const KEYBOARD_WALK_SEQUENCES = [
  'qwer', 'wert', 'erty', 'rtyu', 'tyui', 'yuio', 'uiop',
  'asdf', 'sdfg', 'dfgh', 'fghj', 'ghjk', 'hjkl',
  'zxcv', 'xcvb', 'cvbn', 'vbnm',
  'poiu', 'oiuy', 'lkjh', 'kjhg', 'mnbv', 'nbvc',
  'qazw', 'wsxe', 'edcr', 'rfvt', 'tgby', 'yhnu', 'ujmi'
];

const ERROR_CODE_OR_STACK_PATTERN =
  /(0x[0-9a-f]{3,}|\bERR_[A-Z0-9_]+\b|\b[A-Z]{2,}_[A-Z0-9_]{2,}\b|\bHTTP\s*[45]\d\d\b|\b(?:400|401|403|404|408|429|500|502|503|504)\b|\b(?:BSOD|ECONNREFUSED|EADDRINUSE|ENOENT|ETIMEDOUT|SEGFAULT|TypeError|ReferenceError|SyntaxError|Exception|Traceback|CRITICAL_PROCESS_DIED|MEMORY_MANAGEMENT)\b|\.[a-z]{2,4}:\d+|\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b|https?:\/\/\S+|\S+\.(?:exe|dll|sys|log|json|yaml|yml|ini|conf|tsx|jsx|py|js|ts|msi|apk)\b)/i;

const TECH_CONTEXT_ASCII_PATTERN =
  /(^|[^a-z])(komputer\w*|laptop\w*|pc\b|macbook\w*|imac\w*|mac\b|iphone\w*|ipad\w*|telefon\w*|smartfon\w*|tablet\w*|smartwatch\w*|windows\w*|linux\w*|ubuntu\w*|macos\b|android\w*|ios\b|ekran\w*|monitor\w*|wyswietlacz\w*|matryc\w*|obraz\w*|klawiatur\w*|klawisz\w*|spacj\w*|mysz\w*|touchpad\w*|gladzik\w*|dysk\w*|pamiec\w*|ram\b|cpu\b|gpu\b|procesor\w*|kart\w*|grafik\w*|plyt\w*|zasilacz\w*|bateri\w*|akumulator\w*|ladowark\w*|kabel\w*|kabelek\w*|przewod\w*|wtyczk\w*|port\w*|gniazd\w*|wejsci\w*|wyjsci\w*|adapter\w*|wentylator\w*|wiatrak\w*|chlodzeni\w*|audio\b|dzwiek\w*|glosnik\w*|sluchawk\w*|mikrofon\w*|kamer\w*|drukark\w*|skaner\w*|router\w*|modem\w*|siec\w*|internet\w*|wi-?fi\b|bluetooth\w*|aplikacj\w*|apka?\b|program\w*|gra\b|gry\b|grze\b|przegladark\w*|chrome\w*|edge\w*|firefox\w*|safari\w*|opera\w*|poczt\w*|mail\w*|outlook\w*|gmail\w*|teams\w*|zoom\w*|discord\w*|office\w*|word\w*|excel\w*|powerpoint\w*|onedrive\w*|dropbox\w*|icloud\w*|youtube\w*|steam\w*|system\w*|aktualizacj\w*|update\w*|sterownik\w*|driver\w*|plik\w*|folder\w*|katalog\w*|pulpit\w*|okn\w*|pasek\w*|menu\b|hasl\w*|login\w*|logowani\w*|kont\w*|serwer\w*|stron\w*|witryn\w*|portal\w*|baz\w*|kod\w*|komunikat\w*|konsol\w*|terminal\w*|skrypt\w*|python\w*|node\w*|npm\w*|git\w*|docker\w*|bios\w*|uefi\w*|certyfikat\w*|vpn\b|proxy\w*|zapor\w*|firewall\w*|antywirus\w*|uslug\w*|eksport\w*|import\w*|instalacj\w*|render\w*|usb\b|hdmi\b|ssd\b|hdd\b|bluetooth\b|kamera\w*|projektor\w*|pad\w*|kontroler\w*|device\w*|hardware\w*|software\w*|network\w*|browser\w*|screen\w*|keyboard\w*|mouse\w*|battery\w*|printer\w*|account\w*|password\w*|file\w*|update\w*|driver\w*)(?=$|[^a-z])/i;

const SYMPTOM_FAULT_ASCII_PATTERN =
  /(^|[^a-z])(blad\w*|bled\w*|awari\w*|usterk\w*|problem\w*|offline\b|nie\s+ma\b|nie\s+dziala\w*|nie\s+wlacza\w*|nie\s+uruchamia\w*|nie\s+odpala\w*|nie\s+laduje\w*|nie\s+laczy\w*|nie\s+widzi\w*|nie\s+wykrywa\w*|nie\s+czyta\w*|nie\s+drukuje\w*|nie\s+pobiera\w*|nie\s+zapisuje\w*|nie\s+otwiera\w*|nie\s+slychac\w*|nie\s+widac\w*|nie\s+wyswietla\w*|nie\s+reaguje\w*|nie\s+odpowiada\w*|nie\s+chodzi\w*|nie\s+mozna\w*|nie\s+moge\w*|brak\w*|przestal\w*|zepsul\w*|uszkodz\w*|zawiesza\w*|wiesza\w*|zamraz\w*|zacio?l\w*|zacina\w*|zacink\w*|zatrzym\w*|wylacza\w*|zamyka\w*|wywala\w*|wyrzuca\w*|wyskakuje\w*|resetuje\w*|restartuje\w*|miga\w*|migoc\w*|gasnie\w*|ciemni\w*|czarny\w*|bialy\w*|niebieski\w*|szumi\w*|wyje\w*|buczy\w*|piszczy\w*|trzeszczy\w*|cichn\w*|wycisza\w*|zanik\w*|ucieka\w*|grzeje\w*|przegrzew\w*|rozladow\w*|rozlacza\w*|odlacza\w*|zrywa\w*|gubi\w*|spada\w*|slabo\w*|szwankuj\w*|przeryw\w*|wariuj\w*|tnie\b|dwuklik\w*|muli\w*|wolno\w*|powol\w*|opoznieni\w*|lagi?\w*|laguje\w*|blokuje\w*|zablokow\w*|odmawia\w*|odmow\w*|znika\w*|zniknal\w*|znikla\w*|krzacz\w*|rozmaz\w*|smuz\w*|utkn\w*|jak\s+(?:naprawic|wlaczyc|odzyskac|polaczyc|usunac|zresetowac|przywrocic)|ostrzezeni\w*|crash\w*|freez\w*|stuck\w*|broken\w*|fail\w*|error\w*|timeout\w*|denied\w*|invalid\w*|missing\w*|corrupt\w*|blocked\w*|unresponsive\w*|overheat\w*|slow\w*|not\s+working\w*|won'?t\s+(?:start|boot|open|load|connect|charge|turn)|cannot\s+(?:open|connect|start|login|install|save))(?=$|[^a-z])/i;

const GENERIC_VAGUE_FILLER_TOKENS = new Set([
  'nie', 'dziala', 'dzialaja', 'cos', 'sie', 'zepsulo', 'mam', 'jakis', 'jaks',
  'problem', 'problemu', 'problemik', 'blad', 'awaria', 'usterka', 'pomoc',
  'pomocy', 'ratunku', 'halo', 'czesc', 'hej', 'witam', 'dzien', 'dobry',
  'test', 'testing', 'sprawdzam', 'proba', 'nic', 'brak', 'w', 'ogole',
  'wszystko', 'dlaczego', 'czemu', 'jak', 'naprawic', 'help', 'error', 'issue',
  'broken', 'works', 'working', 'not', 'byle', 'co', 'tego', 'takie'
]);

function normalizePolishAscii(input: string): string {
  return input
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

function isGibberishAlphaToken(rawToken: string): boolean {
  const w = rawToken.toLowerCase();
  const ascii = normalizePolishAscii(w);
  if (w.length < 3 || KNOWN_SHORT_TECH_AND_LANG_TOKENS.has(ascii)) {
    return false;
  }

  // G1: Słowo bez żadnych samogłosek (np. fdwd, rgrgrg, zxcvbn) poza uznanymi skrótami
  if (!/[aąeęiouóy]/i.test(w)) {
    return true;
  }

  // G2: Ta sama litera powtórzona >= 3 razy z rzędu (np. aaaa, ggggg, rrrg)
  if (/(.)\1\1/i.test(ascii)) {
    return true;
  }

  // G3: Powtarzające się krótkie sekwencje sylabowe/znakowe (np. rgrgrg, fdfd, blabla, hahaha)
  if (/^(.{2,3})\1{1,}$/.test(ascii) && !/^(mama|tata|baba)$/.test(ascii)) {
    return true;
  }
  if (/(.{2})\1\1/.test(ascii)) {
    return true;
  }

  // G4: Niewymawialna zbitka >= 5 kolejnych spółgłosek po zwinięciu dwuznaków (np. asdfgh, lkjhgf)
  const collapsed = ascii.replace(/(rz|sz|cz|dz|ch|sh|th|ph|wh|ck|ng|qu)/g, 'C');
  if (/[bcdfghjklmnpqrstvwxzC]{5,}/.test(collapsed)) {
    return true;
  }

  // G5: Przebieg po rzędzie klawiatury QWERTY (np. qwerty, asdfg, zxcvb)
  if (KEYBOARD_WALK_SEQUENCES.some((seq) => ascii.includes(seq))) {
    return true;
  }

  return false;
}

/**
 * Wielowarstwowy analizator jakości zgłoszenia diagnostycznego (ciągła analiza podczas pisania + bramka przed AI).
 * Odróżnia puste spacje, znaki interpunkcyjne, losowe ciągi liter/słów (np. „fdwd fdwd fdwd rgrgrg”),
 * zbyt ogólne hasła („nie działa”) oraz treść niezwiązaną z usterką od prawdziwych opisów problemów i kodów błędów.
 */
export function analyzeDiagnosticInputQuality(
  issueDescription?: string,
  contextFields?: SupportContextFields,
  attachmentsCount = 0
): DiagnosticInputQualityResult {
  const cleanContext = sanitizeSupportContextFields(contextFields);
  const desc = (issueDescription || '').trim();
  const combinedParts = [
    desc,
    cleanContext?.errorCodeOrMessage || '',
    cleanContext?.deviceOrOs || '',
    cleanContext?.expectedBehavior || '',
    cleanContext?.startedWhen || '',
    cleanContext?.attemptedActions || ''
  ].filter((p) => p.trim().length > 0);
  const fullText = combinedParts.join(' ').trim();

  if (attachmentsCount > 0 && !desc && !cleanContext) {
    return { isValid: true, kind: 'ok', reason: null, liveDebounceMs: 500 };
  }

  if (!fullText) {
    return {
      isValid: false,
      kind: 'empty',
      reason: null,
      liveDebounceMs: 0
    };
  }

  const alnumOnly = fullText.replace(/[^\p{L}\p{N}]/gu, '');
  const onlyAlphaLetters = fullText.replace(/[^\p{L}]/gu, '');
  if (alnumOnly.length < 3) {
    if (attachmentsCount > 0) {
      return { isValid: true, kind: 'ok', reason: null, liveDebounceMs: 500 };
    }
    const looksLikeEarlyTyping = /^[a-zA-ZąćęłńóśźżĄĆĘŁŃÓŚŹŻ]{1,2}$/.test(fullText);
    return {
      isValid: false,
      kind: 'punctuation',
      reason:
        'Nie wykryto opisu usterki, kodu błędu ani problemu technicznego (wpisano jedynie pojedyncze znaki). Opisz dokładniej, co nie działa.',
      liveDebounceMs: looksLikeEarlyTyping ? 1600 : 450
    };
  }

  const rawTokens = fullText
    .split(/\s+/)
    .map((t) => t.replace(/^[.,;:!?()[\]{}"'„”<>]+|[.,;:!?()[\]{}"'„”<>]+$/g, ''))
    .filter(Boolean);

  // Rozbij ewentualne myślniki (np. Wi-Fi -> Wi, Fi), pomijając kody z cyframi/podkreśleniami/kropkami (np. ERR_TIMEOUT, 0x8007)
  const alphaTokens: string[] = [];
  for (const tok of rawTokens) {
    if (/[0-9_/.:\\]/.test(tok)) continue;
    const subParts = tok.split('-').filter((p) => /^[\p{L}]{2,}$/u.test(p));
    alphaTokens.push(...subParts);
  }

  const gibberishTokens = alphaTokens.filter((w) => isGibberishAlphaToken(w));
  const gibberishRatio = alphaTokens.length > 0 ? gibberishTokens.length / alphaTokens.length : 0;

  const hasErrorCode = ERROR_CODE_OR_STACK_PATTERN.test(fullText);
  const asciiText = normalizePolishAscii(fullText);
  const hasTechSubject = TECH_CONTEXT_ASCII_PATTERN.test(asciiText);
  const hasSymptomOrFault = SYMPTOM_FAULT_ASCII_PATTERN.test(asciiText);

  if (
    gibberishTokens.length >= 2 && gibberishRatio >= 0.35 ||
    (gibberishTokens.length >= 1 && alphaTokens.length <= 3 && !hasErrorCode && !(hasTechSubject && hasSymptomOrFault))
  ) {
    const sample = Array.from(new Set(gibberishTokens))
      .slice(0, 2)
      .map((t) => `„${t}”`)
      .join(', ');
    return {
      isValid: false,
      kind: 'gibberish',
      reason: `Wpis zawiera losowe znaki lub nieistniejące słowa (${sample}) zamiast zrozumiałego opisu usterki. Opisz swoimi słowami, co dokładnie nie działa.`,
      liveDebounceMs: 450
    };
  }

  // Same cyfry bez żadnego znanego kodu błędu / tekstu
  if (onlyAlphaLetters.length < 2 && !hasErrorCode) {
    return {
      isValid: false,
      kind: 'punctuation',
      reason: 'Wpisano jedynie cyfry lub znaki specjalne bez opisu objawu ani komunikatu błędu.',
      liveDebounceMs: 550
    };
  }

  // Jeśli użytkownik dołączył załącznik i główny tekst nie okazał się bełkotem, zezwól na analizę załącznika
  if (attachmentsCount > 0) {
    return { isValid: true, kind: 'ok', reason: null, liveDebounceMs: 500 };
  }

  // Sprawdź czy użytkownik wpisał wielokrotnie to samo słowo bez treści technicznej (np. "test test test", "aaa bbb aaa")
  const normalizedAlpha = alphaTokens.map((w) => normalizePolishAscii(w));
  const uniqueAlpha = new Set(normalizedAlpha);
  if (normalizedAlpha.length >= 3 && uniqueAlpha.size / normalizedAlpha.length <= 0.5 && !hasErrorCode && !hasTechSubject) {
    return {
      isValid: false,
      kind: 'gibberish',
      reason: 'Wykryto powtarzające się słowa bez treści technicznej. Opisz konkretny objaw, urządzenie, aplikację lub kod błędu.',
      liveDebounceMs: 500
    };
  }

  if (hasErrorCode) {
    return { isValid: true, kind: 'ok', reason: null, liveDebounceMs: 500 };
  }

  // Weryfikacja zawartości poza ogólnikowymi zwrotami typu „nie działa”, „mam problem”, „coś się zepsuło”
  const substantiveNonFillerWords = normalizedAlpha.filter(
    (w) => w.length >= 3 && !GENERIC_VAGUE_FILLER_TOKENS.has(w)
  );

  if (!hasTechSubject && hasSymptomOrFault && substantiveNonFillerWords.length < 2) {
    return {
      isValid: false,
      kind: 'too_vague',
      reason:
        'AI potrzebuje konkretnego opisu usterki — podaj proszę urządzenie, program, stronę lub dokładny objaw albo kod błędu.',
      liveDebounceMs: 1100
    };
  }

  if (!hasTechSubject && !hasSymptomOrFault) {
    return {
      isValid: false,
      kind: alphaTokens.length <= 2 ? 'too_vague' : 'off_topic',
      reason:
        'AI nie wykryło w treści opisu usterki technicznej, nazwy sprzętu/aplikacji ani błędu. Napisz, co dokładnie nie działa lub wklej treść komunikatu.',
      liveDebounceMs: 1000
    };
  }

  if (hasTechSubject && !hasSymptomOrFault) {
    return {
      isValid: false,
      kind: 'too_vague',
      reason:
        'Rozpoznano nazwę urządzenia lub systemu, ale nie opisano objawu ani błędu — napisz krótko, co dokładnie się dzieje.',
      liveDebounceMs: 1100
    };
  }

  return { isValid: true, kind: 'ok', reason: null, liveDebounceMs: 550 };
}

/**
 * Zwraca czytelny powód odrzucenia, jeśli zgłoszenie nie zawiera realnego opisu usterki,
 * lub `null`, gdy zgłoszenie nadaje się do diagnozy.
 */
export function detectNonActionableInputReason(
  issueDescription?: string,
  contextFields?: SupportContextFields,
  attachmentsCount = 0
): string | null {
  return analyzeDiagnosticInputQuality(issueDescription, contextFields, attachmentsCount).reason;
}

export function buildDiagnosticDisplayTitle(
  issueDescription?: string,
  contextFields?: SupportContextFields,
  attachmentNames: string[] = []
): string {
  const desc = (issueDescription || '').trim();
  if (desc) return desc;
  const cleanCtx = sanitizeSupportContextFields(contextFields);
  if (cleanCtx?.errorCodeOrMessage) {
    return `Diagnoza błędu: ${cleanCtx.errorCodeOrMessage}`;
  }
  if (cleanCtx?.deviceOrOs) {
    return `Diagnoza usterki (${cleanCtx.deviceOrOs})`;
  }
  if (attachmentNames.length > 0) {
    return attachmentNames.length === 1
      ? `Analiza załącznika: ${attachmentNames[0]}`
      : `Analiza załączników (${attachmentNames.length})`;
  }
  return 'Zgłoszenie techniczne';
}

export function composeDiagnosticPromptContext(
  issueDescription?: string,
  contextFields?: SupportContextFields
): string {
  const lines: string[] = [];
  const desc = (issueDescription || '').trim();
  if (desc) {
    lines.push(`- Co się stało / główny opis użytkownika: ${desc}`);
  }
  const clean = sanitizeSupportContextFields(contextFields);
  if (clean?.expectedBehavior) lines.push(`- Oczekiwane działanie: ${clean.expectedBehavior}`);
  if (clean?.startedWhen) lines.push(`- Od kiedy występuje / po jakiej zmianie: ${clean.startedWhen}`);
  if (clean?.deviceOrOs) lines.push(`- Urządzenie i system operacyjny: ${clean.deviceOrOs}`);
  if (clean?.errorCodeOrMessage) lines.push(`- Kod błędu lub dokładny komunikat: ${clean.errorCodeOrMessage}`);
  if (clean?.attemptedActions) lines.push(`- Podjęte już działania: ${clean.attemptedActions}`);
  return lines.join('\n');
}

export const EVIDENCE_STRENGTH_LABELS: Record<EvidenceStrengthLevel, string> = {
  mocne_dowody: 'Mocne dowody z danych',
  poszlaki: 'Poszlaki z objawów',
  hipoteza_robocza: 'Hipoteza robocza'
};

export function normalizeEvidenceStrength(cause: Partial<TechDiagnosisCause>): EvidenceStrengthLevel {
  if (
    cause.evidenceStrength === 'mocne_dowody' ||
    cause.evidenceStrength === 'poszlaki' ||
    cause.evidenceStrength === 'hipoteza_robocza'
  ) {
    return cause.evidenceStrength;
  }
  if (cause.isFact) return 'mocne_dowody';
  if (cause.likelihood === 'wysokie') return 'poszlaki';
  return 'hipoteza_robocza';
}
