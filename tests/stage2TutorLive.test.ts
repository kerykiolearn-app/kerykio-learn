import test from 'node:test';
import assert from 'node:assert/strict';
import { isLikelyPolish, normalizeSpeechForTts, splitIntoLinguisticPhrases } from '../src/utils/polishSpeechNormalizer.ts';
import { PersonalizationEngine } from '../src/services/personalizationEngine.ts';
import { voiceService } from '../src/services/voiceService.ts';

test('STAGE 2 — Kerykio Learn Live & Multilingual Speech & Latency', async (t) => {
  await t.test('Multilingual Speech Normalization & Language Detection', () => {
    assert.strictEqual(isLikelyPolish('Dzień dobry! Z czym dzisiaj będziemy pracować?'), true);
    assert.strictEqual(isLikelyPolish('Cześć, chętnie Ci w tym pomogę.'), true);
    assert.strictEqual(isLikelyPolish('Wytłumaczę Ci to zagadnienie krok po kroku.'), true);

    assert.strictEqual(isLikelyPolish('Hello! Welcome to our tutoring session.'), false);
    assert.strictEqual(isLikelyPolish('Hola, ¿cómo estás hoy? Vamos a practicar.'), false);
    assert.strictEqual(isLikelyPolish('Bonjour! Comment vas-tu aujourd\'hui?'), false);

    // Normalizacja liczb w języku polskim
    const plNorm = normalizeSpeechForTts('Mam 2 zadania na stronie 15');
    assert.ok(plNorm.includes('dwa'), 'Powinno zawierać słowo dwa');
    assert.ok(plNorm.includes('piętnaście'), 'Powinno zawierać słowo piętnaście');

    // Zachowanie cyfr dla języków obcych (angielski, hiszpański)
    const enNorm = normalizeSpeechForTts('There are 2 questions on page 15.');
    assert.ok(enNorm.includes('2'), 'Angielski powinien zachować cyfrę 2 dla syntezatora neural');
    assert.ok(enNorm.includes('15'), 'Angielski powinien zachować cyfrę 15 dla syntezatora neural');

    const esNorm = normalizeSpeechForTts('Hay 3 problemas en la lección 4.');
    assert.ok(esNorm.includes('3'), 'Hiszpański powinien zachować cyfrę 3');
    assert.ok(esNorm.includes('4'), 'Hiszpański powinien zachować cyfrę 4');

    // Usuwanie formatowania markdown, kodu i math
    const raw = 'Sprawdź **wzór**: `$E = mc^2$` oraz `console.log("test")`. Czy to jasne?';
    const clean = normalizeSpeechForTts(raw);
    assert.ok(!clean.includes('**'), 'Brak tagów markdown');
    assert.ok(!clean.includes('$'), 'Brak tagów matematycznych');
    assert.ok(!clean.includes('`'), 'Brak tagów kodu');
  });

  await t.test('Female Polish Grammar & Multilingual System Prompt', () => {
    const prompt = PersonalizationEngine.buildSystemPrompt({
      profile: { preferredName: 'Piotr' },
      mode: 'tutor',
      tutorSettings: {
        tutorName: 'Maya',
        subject: 'Informatyka',
        subjects: ['Informatyka']
      }
    });

    assert.ok(prompt.includes('FORMA ŻEŃSKA MAYI'), 'Prompt zawiera wytyczną formy żeńskiej Mayi');
    assert.ok(prompt.includes('myślałam'), 'Prompt zawiera żeńską formę myślałam');
    assert.ok(prompt.includes('zauważyłam'), 'Prompt zawiera żeńską formę zauważyłam');
    assert.ok(prompt.includes('chciałabym'), 'Prompt zawiera żeńską formę chciałabym');
    assert.ok(prompt.includes('NIGDY w rodzaju męskim "myślałem" czy "chciałem"'), 'Rygorystyczny zakaz męskich form');

    assert.ok(prompt.includes('KOMUNIKACJA WIELOJĘZYCZNA'), 'Prompt zawiera sekcję komunikacji wielojęzycznej');
    assert.ok(prompt.includes('Nie tłumacz pytania ucznia na inny język przed odpowiedzią'), 'Zakaz niepotrzebnego tłumaczenia pytania');
  });

  await t.test('Low-Latency Pipelined Speech & Early Burst Chunking', () => {
    voiceService.clearQueue();

    // Dłuższy tekst (>120 znaków), który naturalnie dzieli się na klauzule
    const longText = 'Oczywiście! Chętnie wytłumaczę Ci to zagadnienie krok po kroku. Skupimy się na najważniejszych elementach i definicjach, aby wszystko było w pełni przejrzyste i zrozumiałe.';
    const phrases = splitIntoLinguisticPhrases(longText);
    assert.ok(phrases.length >= 2, 'Dłuższy tekst podzielony na naturalne frazy');

    // Wczesny burst pierwszego fragmentu
    let enqueued: string[] = [];
    const origEnqueue = voiceService.enqueueSentence.bind(voiceService);
    (voiceService as any).enqueueSentence = (sentence: string) => {
      enqueued.push(sentence);
      origEnqueue(sentence);
    };

    voiceService.setTurnFullText('Oczywiście! Zaraz Ci to wszystko wyjaśnię.');
    voiceService.feedStreamChunk('Oczywiście! ');

    assert.ok(enqueued.length > 0, 'Pierwsza klauzula została natychmiast wrzucona do kolejki');
    assert.ok(enqueued[0].includes('Oczywiście'), 'Wczesny chunk to Oczywiście!');

    (voiceService as any).enqueueSentence = origEnqueue;
    voiceService.clearQueue();

    // Detekcja ciszy: dokładnie 2000ms
    assert.strictEqual((voiceService as any).SILENCE_TIMEOUT_MS, 2000);
  });

  await t.test('UI Interaction Protection vs Voice Interruption (Barge-in)', () => {
    // UI Interaction Marking
    voiceService.markUiInteraction();
    assert.strictEqual(voiceService.isRecentlyInteractingUi(), true);

    // Mic mute
    voiceService.setMicMuted(true);
    assert.strictEqual(voiceService.getIsMicMuted(), true);

    voiceService.setMicMuted(false);
    assert.strictEqual(voiceService.getIsMicMuted(), false);

    // Volume adjustment
    voiceService.setVolume(0.8);
    assert.strictEqual(voiceService.getSettings().volume, 0.8);

    voiceService.setVolume(0.2);
    assert.strictEqual(voiceService.getSettings().volume, 0.2);
  });
});
