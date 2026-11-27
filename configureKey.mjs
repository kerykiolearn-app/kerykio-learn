import fs from 'fs';
import path from 'path';
import readline from 'readline';

const envPath = path.resolve(process.cwd(), '.env');

function readEnv() {
  if (!fs.existsSync(envPath)) return {};
  const content = fs.readFileSync(envPath, 'utf-8');
  const env = {};
  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx !== -1) {
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
      env[key] = val;
    }
  }
  return env;
}

function saveEnv(envUpdates) {
  let content = '';
  if (fs.existsSync(envPath)) {
    content = fs.readFileSync(envPath, 'utf-8');
  } else {
    content = `# Kerykio Learn - Centralna Konfiguracja AI\n`;
  }

  const lines = content.split('\n');
  const writtenKeys = new Set();

  const newLines = lines.map((line) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('#') || !trimmed.includes('=')) return line;
    const key = trimmed.slice(0, trimmed.indexOf('=')).trim();
    if (key in envUpdates) {
      writtenKeys.add(key);
      return `${key}=${envUpdates[key]}`;
    }
    return line;
  });

  for (const [k, v] of Object.entries(envUpdates)) {
    if (!writtenKeys.has(k)) {
      newLines.push(`${k}=${v}`);
    }
  }

  fs.writeFileSync(envPath, newLines.join('\n'), 'utf-8');
}

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

const ask = (q) => new Promise((resolve) => rl.question(q, resolve));

async function main() {
  console.clear();
  console.log('================================================================');
  console.log('                Kerykio Learn - Konfigurator Klucza AI            ');
  console.log('================================================================\n');

  const current = readEnv();
  if (current.OPENAI_API_KEY) {
    const masked = current.OPENAI_API_KEY.slice(0, 7) + '...' + current.OPENAI_API_KEY.slice(-4);
    console.log(`[Aktualny stan] Skonfigurowany OpenAI API: ${masked}`);
  } else if (current.GEMINI_API_KEY) {
    const masked = current.GEMINI_API_KEY.slice(0, 6) + '...' + current.GEMINI_API_KEY.slice(-4);
    console.log(`[Aktualny stan] Skonfigurowany Google Gemini API: ${masked}`);
  } else {
    console.log(`[Aktualny stan] Brak klucza API w pliku .env`);
  }

  console.log('\nMożesz użyć:');
  console.log('  1. OpenAI API (ChatGPT) - klucz zaczyna się od "sk-..."');
  console.log('  2. Google Gemini API - klucz zaczyna się od "AIzaSy..."');
  console.log('----------------------------------------------------------------\n');

  const rawKey = (await ask('Wklej swój klucz API i naciśnij Enter: ')).trim();

  if (!rawKey) {
    console.log('\n[!] Nie podano klucza. Anulowano.');
    await ask('\nNaciśnij Enter, aby zamknąć...');
    rl.close();
    return;
  }

  let provider = '';
  let cleanKey = rawKey.replace(/^["']|["']$/g, '').trim();

  if (cleanKey.startsWith('sk-')) {
    provider = 'openai';
  } else if (cleanKey.startsWith('AIza')) {
    provider = 'gemini';
  } else {
    console.log('\nDo jakiej usługi należy ten klucz?');
    console.log(' [1] OpenAI API (ChatGPT / gpt-4o-mini)');
    console.log(' [2] Google Gemini API (gemini-2.5-flash)');
    const choice = (await ask('Twój wybór (1 lub 2): ')).trim();
    if (choice === '2') {
      provider = 'gemini';
    } else {
      provider = 'openai';
    }
  }

  if (provider === 'openai') {
    saveEnv({
      OPENAI_API_KEY: cleanKey,
      OPENAI_MODEL: current.OPENAI_MODEL || 'gpt-4o-mini',
      AI_PROVIDER: 'openai'
    });
    console.log('\n================================================================');
    console.log(' [SUKCES] Zapisano klucz OpenAI API do pliku .env!');
    console.log(' Model: gpt-4o-mini');
    console.log('================================================================');
  } else {
    saveEnv({
      GEMINI_API_KEY: cleanKey,
      GEMINI_MODEL: current.GEMINI_MODEL || 'gemini-2.5-flash',
      AI_PROVIDER: 'gemini'
    });
    console.log('\n================================================================');
    console.log(' [SUKCES] Zapisano klucz Google Gemini API do pliku .env!');
    console.log(' Model: gemini-2.5-flash');
    console.log('================================================================');
  }

  console.log('\nAplikacja Kerykio Learn natychmiast wykryje nowy klucz bez konieczności restartu!');
  await ask('\nNaciśnij Enter, aby zamknąć to okno...');
  rl.close();
}

main().catch((err) => {
  console.error('\nBłąd:', err);
  rl.close();
});
