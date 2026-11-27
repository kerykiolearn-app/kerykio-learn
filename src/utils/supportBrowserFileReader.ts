import type { Attachment } from '../types/index.ts';
import {
  MAX_SUPPORT_IMAGE_BYTES,
  MAX_SUPPORT_TEXT_CHARS,
  formatBytesCompact,
  hasLikelyBinaryContent,
  validateSupportFileMeta
} from './supportInputValidation.ts';

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error(`Nie udało się odczytać pliku tekstowego „${file.name}”.`));
    reader.readAsText(file, 'utf-8');
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error(`Nie udało się odczytać obrazu „${file.name}”.`));
    reader.readAsDataURL(file);
  });
}

async function optimizeSupportImage(file: File): Promise<{ url: string; size: number; mimeType: string }> {
  const rawUrl = await readFileAsDataUrl(file);
  if (!rawUrl || !rawUrl.startsWith('data:image/')) {
    throw new Error(`Plik „${file.name}” nie ma prawidłowego formatu obrazu.`);
  }

  // Małe obrazy (< 450 KB) o obsługiwanym MIME zachowujemy bez strat
  const normalizedMime = file.type === 'image/jpg' ? 'image/jpeg' : file.type;
  if (
    file.size < 450 * 1024 &&
    (normalizedMime === 'image/png' || normalizedMime === 'image/jpeg' || normalizedMime === 'image/webp')
  ) {
    return { url: rawUrl, size: file.size, mimeType: normalizedMime };
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 2048;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          return resolve({ url: rawUrl, size: file.size, mimeType: normalizedMime || 'image/png' });
        }
        ctx.drawImage(img, 0, 0, width, height);
        const exportMime = normalizedMime === 'image/png' && file.size < 1.8 * 1024 * 1024 ? 'image/png' : 'image/jpeg';
        const optimizedUrl = canvas.toDataURL(exportMime, 0.86);
        const approxSize = Math.round((optimizedUrl.length * 3) / 4);
        resolve({ url: optimizedUrl, size: approxSize, mimeType: exportMime });
      } catch {
        resolve({ url: rawUrl, size: file.size, mimeType: normalizedMime || 'image/png' });
      }
    };
    img.onerror = () => resolve({ url: rawUrl, size: file.size, mimeType: normalizedMime || 'image/png' });
    img.src = rawUrl;
  });
}

export async function prepareSupportAttachmentFromFile(
  file: File,
  fallbackName?: string
): Promise<{ attachment?: Attachment; error?: string }> {
  const safeName = (file.name && file.name !== 'image.png' ? file.name : fallbackName || file.name || 'zalacznik').trim();
  const metaCheck = validateSupportFileMeta({
    name: safeName,
    mimeType: file.type,
    sizeBytes: file.size
  });

  if (!metaCheck.valid) {
    return { error: metaCheck.error };
  }

  try {
    if (metaCheck.category === 'text') {
      const text = await readFileAsText(file);
      if (!text || !text.trim()) {
        return { error: `Plik „${safeName}” nie zawiera żadnego tekstu ani wpisów logów.` };
      }
      if (hasLikelyBinaryContent(text)) {
        return { error: `Plik „${safeName}” zawiera dane binarne nieczytelne jako tekst/log i został odrzucony.` };
      }
      const trimmed = text.trim();
      const bounded = trimmed.slice(0, MAX_SUPPORT_TEXT_CHARS);
      return {
        attachment: {
          id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: safeName,
          type: 'file',
          mimeType: file.type || 'text/plain',
          size: file.size,
          content: bounded,
          url: ''
        }
      };
    }

    const optimized = await optimizeSupportImage(file);
    if (optimized.size > MAX_SUPPORT_IMAGE_BYTES) {
      return {
        error: `Obraz „${safeName}” po przetworzeniu ma ${formatBytesCompact(optimized.size)} i przekracza limit 5 MB.`
      };
    }

    return {
      attachment: {
        id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: safeName,
        type: 'image',
        mimeType: optimized.mimeType,
        size: optimized.size,
        url: optimized.url
      }
    };
  } catch (err: any) {
    return {
      error: err?.message || `Nie udało się przetworzyć pliku „${safeName}”.`
    };
  }
}
