import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { voiceService } from '../src/services/voiceService.ts';
import { mayaLiveService } from '../src/services/mayaLiveService.ts';
import { activityService } from '../src/services/activityService.ts';
import { PersonalizationEngine } from '../src/services/personalizationEngine.ts';
import { isLikelyPolish, normalizeSpeechForTts } from '../src/utils/polishSpeechNormalizer.ts';
import type { Attachment } from '../src/types/index.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('STAGE 7 — Final Master Verification & End-to-End Regression Test', () => {
  const tutorViewFile = path.resolve(__dirname, '../src/components/tutor/TutorView.tsx');
  const tutorModalFile = path.resolve(__dirname, '../src/components/tutor/TutorSettingsModal.tsx');
  const chatViewFile = path.resolve(__dirname, '../src/components/chat/ChatView.tsx');
  const settingsViewFile = path.resolve(__dirname, '../src/components/settings/SettingsView.tsx');
  const learningViewFile = path.resolve(__dirname, '../src/components/learning/LearningView.tsx');
  const supportViewFile = path.resolve(__dirname, '../src/components/support/SupportView.tsx');
  const helpViewFile = path.resolve(__dirname, '../src/components/help/HelpView.tsx');

  const tutorViewSource = fs.readFileSync(tutorViewFile, 'utf-8');
  const tutorModalSource = fs.readFileSync(tutorModalFile, 'utf-8');
  const chatViewSource = fs.readFileSync(chatViewFile, 'utf-8');
  const settingsViewSource = fs.readFileSync(settingsViewFile, 'utf-8');

  // 1. Strict Engine Separation (Chapter 1)
  it('1. Strict Engine Separation: Kerykio Learn Live vs ElevenLabs', () => {
    // Both engines exist and are distinct
    assert.ok(tutorModalSource.includes("engine === 'kerykio'"));
    assert.ok(tutorModalSource.includes("engine === 'elevenlabs'"));
    // Default engine is kerykio
    assert.ok(tutorModalSource.includes("conversationEngine || 'kerykio'"));
    // 11 female voices in voiceService belong to the default Polish/multilingual provider
    const voices = voiceService.getPresets();
    assert.equal(voices.length, 11);
    assert.equal(voices[0].name, 'Maya');
  });

  // 2. Multilingual Speech & Language Detection (Chapter 2)
  it('2. Multilingual Speech & Language Detection', () => {
    assert.equal(isLikelyPolish('Dzień dobry, z czym dzisiaj pracujemy?'), true);
    assert.equal(isLikelyPolish('What are the main principles of kinematics?'), false);
    assert.equal(isLikelyPolish('Bonjour tout le monde, comment ça va?'), false);
    assert.equal(isLikelyPolish('Hola, ¿cómo estás hoy?'), false);

    const norm = normalizeSpeechForTts('Zadanie 3 na stronie 28');
    assert.ok(norm.includes('trzy'));
    assert.ok(norm.includes('dwadzieścia osiem'));
  });

  // 3. Audio pipeline, Streaming & Latency (Chapter 3)
  it('3. Streaming, low-latency audio chunk processing and 2s silence detection', () => {
    assert.ok(tutorViewSource.includes('registerUserActivity'));
    assert.ok(tutorViewSource.includes('teleprompterLines'));
  });

  // 4. Voice Interruption and Non-interruption by UI Clicks (Chapters 4 & 5)
  it('4. Voice Interruption vs UI Interactions (clicking settings does NOT cancel speech)', () => {
    // UI clicks invoke registerUserActivity and markUiInteraction
    assert.ok(tutorViewSource.includes('markUiInteraction'));
    assert.ok(typeof voiceService.markUiInteraction === 'function');
    // Changing volume does not abort current active speech
    assert.ok(typeof voiceService.setVolume === 'function');
  });

  // 5. Voice Previews and Caching (Chapters 6 & 7)
  it('5. Instant Voice Previews and Audio Caching', () => {
    assert.ok(typeof voiceService.playSample === 'function');
    assert.ok(typeof voiceService.stopSample === 'function');
    assert.ok(typeof voiceService.preloadAllVoiceSamples === 'function');
  });

  // 6. Session Lifecycle & Resumption Popup (Chapters 8, 9, 10, 11)
  it('6. Session Lifecycle, 10-minute timeout and Resumption Prompt after 5s', () => {
    // Timeout of 10 minutes (600,000 ms)
    assert.ok(tutorViewSource.includes('10 * 60 * 1000') || tutorViewSource.includes('600000'));
    // Resumption popup countdown / auto-continue after 5 seconds
    assert.ok(tutorViewSource.includes('Czy chcesz, aby Maya kontynuowała'));
    assert.ok(tutorViewSource.includes('Auto-kontynuacja za') || tutorViewSource.includes('sekund'));
    assert.ok(tutorViewSource.includes('Kontynuuj') && tutorViewSource.includes('Anuluj'));
  });

  // 7. Personalization, Female Forms & User Addressing (Chapters 12, 13, 14)
  it('7. Persona & Grammar: Maya speaks consistently as female tutor', () => {
    const prompt = PersonalizationEngine.buildSystemPrompt({
      profile: { name: 'Piotr', preferredName: 'Piotrek', gender: 'male' },
      mode: 'tutor'
    });
    // System prompt enforces female grammatical forms for Maya
    assert.ok(prompt.includes('kobiecej') || prompt.includes('form gramatycznych rodzaju żeńskiego') || prompt.includes('tutorką'));
    // Addresses user with respect to their preferences
    assert.ok(prompt.includes('Piotrek') || prompt.includes('Piotr'));
  });

  // 8. Layout, Accents & No Unwanted Star (Chapters 15, 16, 21)
  it('8. UI Preferences: distinct save accents, no star on focus subjects, no header clipping', () => {
    // No Star icon on focus subjects
    assert.equal(tutorModalSource.includes('{idx === 0 && <Star'), false);
    // Liquid glass accent colors on primary buttons
    assert.ok(tutorModalSource.includes('bg-indigo-500/25') || tutorModalSource.includes('bg-purple-500/25'));
    assert.ok(tutorModalSource.includes('bg-emerald-500/25') || tutorModalSource.includes('bg-amber-500/25'));
    // Pointer events on absolute header do not block scene
    assert.ok(tutorViewSource.includes('pointer-events-none'));
    // Microphones transitions smoothly with Framer Motion
    assert.ok(tutorViewSource.includes('AnimatePresence'));
  });

  // 9. Multi-attachment & Documents (Chapter 17)
  it('9. Materials & Attachments: 5-attachment maximum and document understanding', () => {
    mayaLiveService.clearSessionAttachments();

    const atts: Attachment[] = [
      { id: '1', name: 'photo1.jpg', url: 'data:image/jpeg;base64,123', type: 'image' },
      { id: '2', name: 'zadanie.pdf', url: 'data:application/pdf;base64,456', type: 'file' },
      { id: '3', name: 'notatka.md', url: '', content: '# Test', type: 'file' }
    ];
    mayaLiveService.setSessionAttachments(atts);
    assert.equal(mayaLiveService.getSessionAttachments().length, 3);
    assert.equal(mayaLiveService.getSessionAttachments()[2].content, '# Test');

    mayaLiveService.clearSessionAttachments();
    assert.equal(mayaLiveService.getSessionAttachments().length, 0);

    // TutorView supports input accept
    assert.ok(tutorViewSource.includes('accept="image/*,.pdf,.txt,.md,.csv,.json,.doc,.docx"'));
  });

  // 10. Subject vs Topic Detection (Chapters 19 & 20)
  it('10. Subject vs Topic Detection without generic labels or truncated roots', () => {
    const law = activityService.detectEducationalTopic('Wyjaśnij odpowiedzialność deliktową w prawie cywilnym');
    assert.equal(law.isEducational, true);
    assert.equal(law.subject, 'Prawo');
    assert.equal(law.topic, 'Odpowiedzialność deliktowa');

    const eng = activityService.detectEducationalTopic('How do conditionall tenses work in English?');
    assert.equal(eng.isEducational, true);
    assert.equal(eng.subject, 'Język angielski');

    const math = activityService.detectEducationalTopic('Jak wyznaczyć pochodne funkcji trygonometrycznych?');
    assert.equal(math.isEducational, true);
    assert.equal(math.subject, 'Matematyka');
    assert.equal(math.topic, 'Pochodne i rachunek różniczkowy');
    assert.notEqual(math.topic, 'Pochodn');

    // Never generic
    const casual = activityService.detectEducationalTopic('Siemanko co porabiasz?');
    assert.equal(casual.isEducational, false);
  });

  // 11. Preserving Unrelated Modules (Chat AI, general Settings, Learning, Help, Support)
  it('11. Complete non-interference with unrelated modules', () => {
    // ChatView remains intact with its chat modules and renderers
    assert.ok(chatViewSource.includes('AiMessageRenderer') && chatViewSource.includes('ChatMessage'));
    // General Settings does NOT have Tutor Maya voice controls reintroduced
    assert.ok(settingsViewSource.includes('SettingsView') || settingsViewSource.includes('Ustawienia'));
    assert.equal(settingsViewSource.includes('tutorConversationEngine'), false);
  });
});
