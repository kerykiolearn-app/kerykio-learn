export interface ClientDeviceIdentity {
  deviceName: string;
  deviceType: 'desktop' | 'tablet' | 'mobile' | 'unknown';
  model?: string;
}

const KNOWN_SAMSUNG_PREFIX = /^SM-[A-Z0-9]+/i;

export function formatFriendlyDeviceModel(rawModel?: string | null): string {
  const cleaned = String(rawModel || '')
    .replace(/^"+|"+$/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim();
  if (!cleaned || cleaned.toUpperCase() === 'K' || cleaned.length < 2) {
    return '';
  }
  if (KNOWN_SAMSUNG_PREFIX.test(cleaned) && !/^samsung/i.test(cleaned)) {
    return `Samsung ${cleaned}`;
  }
  return cleaned.slice(0, 48);
}

export function extractModelFromUserAgentString(ua: string): string {
  if (!ua) return '';
  // Android UA (niezamrożone przeglądarki): Mozilla/5.0 (Linux; Android 13; SM-A546B Build/...)
  const androidBuildMatch = ua.match(/Android[^;)]*;\s*([^;)]+?)\s*(?:Build\/|\))/i);
  if (androidBuildMatch?.[1]) {
    const token = androidBuildMatch[1]
      .replace(/\bwv\b/gi, '')
      .replace(/;.*$/, '')
      .trim();
    const formatted = formatFriendlyDeviceModel(token);
    if (formatted && !/^android/i.test(formatted)) {
      return formatted;
    }
  }
  return '';
}

export interface DeviceLabelOptions {
  platform?: string;
  platformVersion?: string;
}

function cleanClientHintToken(raw?: string | null): string {
  return String(raw || '')
    .replace(/^"+|"+$/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim();
}

export function resolveOsLabelWithVersion(ua: string, options?: DeviceLabelOptions): string {
  const hintPlatform = cleanClientHintToken(options?.platform).toLowerCase();
  const hintVersion = cleanClientHintToken(options?.platformVersion);
  const majorNum = parseInt(hintVersion.split('.')[0] || '', 10);

  if (/windows/i.test(ua) || hintPlatform === 'windows') {
    if (Number.isFinite(majorNum)) {
      if (majorNum >= 13) return 'Windows 11';
      if (majorNum >= 1) return 'Windows 10';
      if (/^0\.3/.test(hintVersion)) return 'Windows 8.1';
      if (/^0\.2/.test(hintVersion)) return 'Windows 8';
      if (/^0\.1/.test(hintVersion)) return 'Windows 7';
    }
    if (/windows nt 6\.3/i.test(ua)) return 'Windows 8.1';
    if (/windows nt 6\.2/i.test(ua)) return 'Windows 8';
    if (/windows nt 6\.1/i.test(ua)) return 'Windows 7';
    if (/windows nt 6\.0/i.test(ua)) return 'Windows Vista';
    if (/windows nt 5\.[12]/i.test(ua)) return 'Windows XP';
    return 'Windows';
  }

  if (/iphone/i.test(ua)) {
    if (Number.isFinite(majorNum) && majorNum > 0) return `iPhone (iOS ${majorNum})`;
    return 'iPhone';
  }

  if (/ipad/i.test(ua)) {
    if (Number.isFinite(majorNum) && majorNum > 0) return `iPad (iPadOS ${majorNum})`;
    return 'iPad';
  }

  if (/macintosh|mac os x/i.test(ua) || hintPlatform === 'macos') {
    if (Number.isFinite(majorNum)) {
      if (majorNum >= 11) return `macOS ${majorNum}`;
      const minorNum = parseInt(hintVersion.split('.')[1] || '', 10);
      if (majorNum === 10 && Number.isFinite(minorNum)) return `macOS 10.${minorNum}`;
    }
    return 'macOS';
  }

  if (/android/i.test(ua) || hintPlatform === 'android') {
    if (Number.isFinite(majorNum) && majorNum > 0) {
      return `Android ${majorNum}`;
    }
    return 'Android';
  }

  if (/\bcros\b/i.test(ua) || hintPlatform === 'chrome os' || hintPlatform === 'chromeos') {
    if (Number.isFinite(majorNum) && majorNum > 0) return `ChromeOS ${majorNum}`;
    return 'ChromeOS';
  }

  if (/linux/i.test(ua) || hintPlatform === 'linux') {
    if (/ubuntu/i.test(ua)) return 'Ubuntu Linux';
    return 'Linux';
  }

  return 'Urządzenie';
}

export function detectBrowserAndOsLabel(
  ua: string,
  model?: string,
  options?: DeviceLabelOptions
): {
  deviceName: string;
  deviceType: 'desktop' | 'tablet' | 'mobile' | 'unknown';
} {
  let deviceType: 'desktop' | 'tablet' | 'mobile' | 'unknown' = 'desktop';
  if (/ipad|tablet|playbook|silk/i.test(ua)) {
    deviceType = 'tablet';
  } else if (/mobi|iphone|ipod|android.*mobile|windows phone/i.test(ua)) {
    deviceType = 'mobile';
  }

  let browser = 'Przeglądarka';
  if (/edg\//i.test(ua) || /edga\//i.test(ua)) browser = 'Edge';
  else if (/samsungbrowser/i.test(ua)) browser = 'Samsung Internet';
  else if (/opr\//i.test(ua) || /opera/i.test(ua)) browser = 'Opera';
  else if (/chrome|crios/i.test(ua)) browser = 'Chrome';
  else if (/firefox|fxios/i.test(ua)) browser = 'Firefox';
  else if (/safari/i.test(ua)) browser = 'Safari';

  const os = resolveOsLabelWithVersion(ua, options);

  const cleanModel = formatFriendlyDeviceModel(model) || extractModelFromUserAgentString(ua);
  const baseLabel = cleanModel ? `${browser} • ${os} (${cleanModel})` : `${browser} • ${os}`;
  return {
    deviceName: baseLabel.slice(0, 80),
    deviceType
  };
}

let cachedIdentityPromise: Promise<ClientDeviceIdentity> | null = null;

export async function resolveClientDeviceIdentity(): Promise<ClientDeviceIdentity> {
  if (typeof navigator === 'undefined') {
    return { deviceName: 'Przeglądarka internetowa', deviceType: 'unknown' };
  }

  if (cachedIdentityPromise) {
    return cachedIdentityPromise;
  }

  cachedIdentityPromise = (async () => {
    const ua = String(navigator.userAgent || '');
    let model = extractModelFromUserAgentString(ua);
    let platform = '';
    let platformVersion = '';

    const uaData = (navigator as any).userAgentData;
    if (uaData && typeof uaData.platform === 'string') {
      platform = uaData.platform;
    }
    if (uaData && typeof uaData.getHighEntropyValues === 'function') {
      try {
        const high = await uaData.getHighEntropyValues(['model', 'platform', 'platformVersion']);
        const hintModel = formatFriendlyDeviceModel(high?.model);
        if (hintModel) {
          model = hintModel;
        }
        if (typeof high?.platform === 'string' && high.platform.trim()) {
          platform = high.platform;
        }
        if (typeof high?.platformVersion === 'string' && high.platformVersion.trim()) {
          platformVersion = high.platformVersion;
        }
      } catch {}
    }

    const detected = detectBrowserAndOsLabel(ua, model, { platform, platformVersion });
    return {
      deviceName: detected.deviceName,
      deviceType: detected.deviceType,
      ...(model ? { model } : {})
    };
  })();

  // Po 60s pozwól na ewentualne odświeżenie gdyby environment/permissions uległy zmianie
  cachedIdentityPromise.finally(() => {
    setTimeout(() => {
      cachedIdentityPromise = null;
    }, 60_000);
  });

  return cachedIdentityPromise;
}
