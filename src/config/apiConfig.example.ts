/**
 * Przykładowa lokalna konfiguracja API (bezpieczna, niecommitowana do repozytorium).
 * Aby użyć lokalnego pliku konfiguracyjnego zamiast .env, skopiuj ten plik jako:
 *   src/config/apiConfig.local.json  LUB  src/config/apiConfig.local.ts
 * Ten plik jest automatycznie ignorowany przez .gitignore.
 */

export interface LocalApiConfig {
  geminiApiKey?: string;
  openaiApiKey?: string;
  elevenlabsApiKey?: string;
  elevenlabsModel?: string; // Domyślnie: 'eleven_turbo_v2_5'
  aiProvider?: 'gemini' | 'openai';
  geminiModel?: string;
  openaiModel?: string;
}

export const localApiConfig: LocalApiConfig = {
  // Wklej tutaj swój klucz ElevenLabs dla Mayi:
  // elevenlabsApiKey: 'twój_klucz_elevenlabs',
  elevenlabsModel: 'eleven_turbo_v2_5'
};
