import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const TRANSIENT_RENAME_ERROR_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);

function sleepSyncMs(ms: number): void {
  try {
    const sab = new Int32Array(new SharedArrayBuffer(4));
    Atomics.wait(sab, 0, 0, ms);
  } catch {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      // Fallback gdy SharedArrayBuffer / Atomics.wait jest niedostępny
    }
  }
}

/**
 * Bezpieczny atomowy zapis JSON z ponowieniami na Windows/OneDrive (EPERM/EBUSY/EACCES)
 * oraz fallbackiem bezpośredniego zapisu w razie tymczasowej blokady pliku docelowego.
 */
export function atomicWriteJsonSync(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const serialized = JSON.stringify(data, null, 2);
  const tmpPath = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, serialized, 'utf-8');

  const maxAttempts = 6;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      fs.renameSync(tmpPath, filePath);
      return;
    } catch (err: any) {
      const code = String(err?.code || '');
      const isTransient = TRANSIENT_RENAME_ERROR_CODES.has(code);
      if (!isTransient) {
        try {
          if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
        } catch {}
        throw err;
      }

      if (attempt < maxAttempts - 1) {
        sleepSyncMs(15 * (attempt + 1));
        continue;
      }

      // Ostatnia próba przy długotrwałym locku np. OneDrive: nadpisz plik docelowy bezpośrednio i posprzątaj .tmp
      try {
        fs.writeFileSync(filePath, serialized, 'utf-8');
        return;
      } finally {
        try {
          if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
        } catch {}
      }
    }
  }
}
