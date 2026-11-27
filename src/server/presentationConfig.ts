import fs from 'fs';
import path from 'path';

const TRUTHY_FLAGS = new Set(['true', '1', 'on', 'yes', 'enabled']);

/**
 * Resolves whether temporary Presentation / Demo Mode is enabled via
 * KERYKIO_PRESENTATION_MODE_ENABLED (process env, `.env`, or `.env.local`).
 * Safe default when unset or empty is strictly `false`.
 */
export function resolvePresentationModeEnabled(
  env: Record<string, string | undefined> = process.env,
  cwd: string = process.cwd()
): boolean {
  let raw = '';

  const readFlagFromFile = (filePath: string) => {
    try {
      if (!fs.existsSync(filePath)) return;
      const lines = fs.readFileSync(filePath, 'utf-8').split('\n');
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        if (trimmed.startsWith('KERYKIO_PRESENTATION_MODE_ENABLED=')) {
          raw = trimmed
            .slice('KERYKIO_PRESENTATION_MODE_ENABLED='.length)
            .trim()
            .replace(/^["']|["']$/g, '');
        }
      }
    } catch {
      // Ignore unreadable env files cleanly and fall back to safe default false
    }
  };

  readFlagFromFile(path.resolve(cwd, '.env'));
  readFlagFromFile(path.resolve(cwd, '.env.local'));

  const envOverride = (env.KERYKIO_PRESENTATION_MODE_ENABLED ?? '').trim();
  if (envOverride) {
    raw = envOverride;
  }

  if (!raw) return false;
  return TRUTHY_FLAGS.has(raw.toLowerCase());
}
