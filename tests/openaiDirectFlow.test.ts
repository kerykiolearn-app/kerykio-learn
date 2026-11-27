import test from 'node:test';
import assert from 'node:assert/strict';
import { PersonalizationEngine } from '../src/services/personalizationEngine.ts';
import fs from 'fs';
import path from 'path';

test('OpenAI Pure Provider Architecture & Direct Flow Suite', async (t) => {
  await t.test('1. Verify complete elimination of AI Router and Gemini text provider', () => {
    // Sprawdź, czy katalog aiRouter został całkowicie usunięty
    const routerDir = path.resolve(process.cwd(), 'src/services/aiRouter');
    assert.equal(fs.existsSync(routerDir), false, 'src/services/aiRouter directory must not exist');

    // Sprawdź zawartość viteKerykioPlugin.ts pod kątem braku importów aiRouter i braku Gemini jako text providera
    const pluginCode = fs.readFileSync(path.resolve(process.cwd(), 'viteKerykioPlugin.ts'), 'utf-8');
    assert.equal(pluginCode.includes("from './src/services/aiRouter"), false, 'viteKerykioPlugin must not import aiRouter');
    assert.equal(pluginCode.includes('streamFromGemini'), false, 'viteKerykioPlugin must not contain streamFromGemini');
    assert.equal(pluginCode.includes('generateJsonGemini'), false, 'viteKerykioPlugin must not contain generateJsonGemini');
    assert.equal(pluginCode.includes('analyzeVisionGemini'), false, 'viteKerykioPlugin must not contain analyzeVisionGemini');
  });

  await t.test('2. Single OpenAI Provider configuration without dynamic routing or fallback', () => {
    const pluginCode = fs.readFileSync(path.resolve(process.cwd(), 'viteKerykioPlugin.ts'), 'utf-8');
    // ApiConfig interface definiuje wyłącznie 'openai' | 'none'
    assert.match(pluginCode, /provider:\s*'openai'\s*\|\s*'none'/);
    // Brak automatycznego przełączania provider: 'auto' lub 'gemini'
    assert.equal(pluginCode.includes("provider: 'auto'"), false);
    assert.equal(pluginCode.includes("provider: 'gemini'"), false);
  });

  await t.test('3. Dedicated system prompts per educational module (Chat vs Tutor vs Help vs Quiz)', () => {
    const chatPrompt = PersonalizationEngine.buildSystemPrompt({
      profile: { preferredName: 'Aleksandra', educationLevel: 'secondary' } as any,
      mode: 'chat'
    });
    assert.ok(chatPrompt.includes('Aleksandra'), 'Chat prompt must include preferred name');
    assert.ok(chatPrompt.length > 50, 'Chat prompt must be comprehensive');

    const tutorPrompt = PersonalizationEngine.buildSystemPrompt({
      profile: { preferredName: 'Piotr', educationLevel: 'higher' } as any,
      mode: 'tutor'
    });
    assert.ok(tutorPrompt.includes('Piotr'), 'Tutor prompt must include preferred name');

    // Wskazówki diagnostyczne do analizy wizualnej
    const visionPrompt = PersonalizationEngine.buildVisionAnalysisPrompt('Sprawdź to zadanie', {
      educationLevel: 'secondary'
    } as any);
    assert.ok(visionPrompt.includes('Szkoła średnia'));
  });

  await t.test('4. OpenAI Streaming request formatting supports up to 5 attachments (images + docs)', () => {
    const pluginCode = fs.readFileSync(path.resolve(process.cwd(), 'viteKerykioPlugin.ts'), 'utf-8');
    // Weryfikacja, że streamFromOpenAI pobiera do 5 załączników
    assert.ok(pluginCode.includes('rawAttachments.slice(0, 5)'), 'Must enforce max 5 attachments slice');
    assert.ok(pluginCode.includes('image_url'), 'Must format images as image_url for OpenAI');
  });

  await t.test('5. Error handling without fallback: OpenAI API errors fail fast and display real message', () => {
    const pluginCode = fs.readFileSync(path.resolve(process.cwd(), 'viteKerykioPlugin.ts'), 'utf-8');
    // Sprawdź brak cichego przełączania do Gemini przy błędzie
    assert.ok(pluginCode.includes('throw new Error(`OpenAI Error (${response.status}): ${errorText}`)'));
    assert.ok(pluginCode.includes('throw new Error(`OpenAI JSON error (${res.status}): ${err}`)'));
  });
});
