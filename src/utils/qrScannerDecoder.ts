/**
 * Lekki dekoder kodów QR ładowany leniwie (on-demand) wyłącznie podczas skanowania aparatem.
 * Wykorzystuje natywne API przeglądarki BarcodeDetector tam, gdzie jest wspierane,
 * oraz dynamicznie doładowywany dekoder jsQR jako fallback (np. iOS Safari / Firefox / Desktop).
 */

export interface BarcodeDetectorLike {
  detect(source: ImageBitmapSource): Promise<Array<{ rawValue?: string }>>;
}

/**
 * Sprawdza i tworzy instancję natywnego BarcodeDetector dla kodów QR, jeśli przeglądarka go wspiera.
 */
export async function createNativeQrDetector(): Promise<BarcodeDetectorLike | null> {
  if (typeof window === 'undefined') return null;
  const DetectorCtor = (window as unknown as { BarcodeDetector?: { getSupportedFormats?: () => Promise<string[]>; new (opts: { formats: string[] }): BarcodeDetectorLike } }).BarcodeDetector;
  if (typeof DetectorCtor !== 'function') return null;

  try {
    if (typeof DetectorCtor.getSupportedFormats === 'function') {
      const supported = await DetectorCtor.getSupportedFormats();
      if (Array.isArray(supported) && !supported.includes('qr_code')) {
        return null;
      }
    }
    return new DetectorCtor({ formats: ['qr_code'] });
  } catch {
    return null;
  }
}

/**
 * Dekoduje kod QR z surowych danych pikseli ImageData za pomocą dynamicznie załadowanego jsQR.
 */
export async function decodeQrWithJsQr(
  data: Uint8ClampedArray,
  width: number,
  height: number
): Promise<string | null> {
  if (!data || width <= 0 || height <= 0) return null;
  const mod = await import('jsqr');
  const jsQR = (mod.default || mod) as unknown as (
    data: Uint8ClampedArray,
    width: number,
    height: number,
    options?: { inversionAttempts?: 'dontInvert' | 'onlyInvert' | 'attemptBoth' | 'invertFirst' }
  ) => { data?: string } | null;

  const result = jsQR(data, width, height, { inversionAttempts: 'attemptBoth' });
  return typeof result?.data === 'string' && result.data.trim().length > 0 ? result.data.trim() : null;
}

/**
 * Dekoduje kod QR z pliku obrazu wybranego przez użytkownika (plan awaryjny aparatu systemowego / pliku).
 */
export async function decodeQrFromImageFile(file: File): Promise<string | null> {
  if (!file || typeof document === 'undefined') return null;
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Nie udało się wczytać obrazu kodu QR.'));
      el.src = objectUrl;
    });

    const maxDim = 1024;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const targetW = Math.max(1, Math.round((img.naturalWidth || 300) * scale));
    const targetH = Math.max(1, Math.round((img.naturalHeight || 300) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const nativeDetector = await createNativeQrDetector();
    if (nativeDetector) {
      try {
        const codes = await nativeDetector.detect(canvas);
        const match = codes.find((c) => typeof c?.rawValue === 'string' && c.rawValue.trim().length > 0);
        if (match?.rawValue) return match.rawValue.trim();
      } catch {
        // Fallback do jsQR poniżej
      }
    }

    const imageData = ctx.getImageData(0, 0, targetW, targetH);
    return await decodeQrWithJsQr(imageData.data, targetW, targetH);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
