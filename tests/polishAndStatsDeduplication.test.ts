import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statisticsService } from '../src/services/statisticsService.ts';
import { activityService } from '../src/services/activityService.ts';
import { soundEffects } from '../src/utils/soundEffects.ts';

test('Polish & Statistics Sanitization Test Suite', async (t) => {
  await t.test('1. statisticsService deduplicates identical tutor sessions and clamps inflated durations', () => {
    // Przygotuj zestaw zduplikowanych i nadmuchanych eventów (jak w starym bugu)
    const corruptedEvents = [
      {
        id: 'ev-1',
        type: 'tutor' as const,
        timestamp: new Date().toISOString(),
        durationMinutes: 450, // Nadmuchany czas (np. kilka dni otwartej karty)
        sessionId: 'session-abc-123',
        details: { sessionId: 'session-abc-123' }
      },
      {
        id: 'ev-2',
        type: 'tutor' as const,
        timestamp: new Date().toISOString(),
        durationMinutes: 455, // Zduplikowany rekord z tej samej sesji
        sessionId: 'session-abc-123',
        details: { sessionId: 'session-abc-123' }
      },
      {
        id: 'ev-3',
        type: 'quiz' as const,
        timestamp: new Date().toISOString(),
        durationMinutes: 999, // Nadmuchany czas quizu
        sessionId: 'quiz-xyz'
      }
    ];

    const sanitized = statisticsService.sanitizeEvents(corruptedEvents);

    // 1. Zduplikowana sesja tutor powinna zostać zdeduplikowana do dokładnie jednego rekordu
    const tutorRecords = sanitized.filter(e => e.sessionId === 'session-abc-123');
    assert.equal(tutorRecords.length, 1, 'Identyczny tutor sessionId powinien mieć dokładnie jeden rekord');

    // 2. Maksymalny czas sesji tutor powinien być ograniczony do 90 minut
    assert.ok(tutorRecords[0].durationMinutes <= 90, 'Czas sesji Tutora musi być ograniczony do sensownego limitu 90 minut');

    // 3. Maksymalny czas quizu powinien być ograniczony do 30 minut
    const quizRecord = sanitized.find(e => e.sessionId === 'quiz-xyz');
    assert.ok(quizRecord, 'Quiz powinien istnieć');
    assert.ok(quizRecord!.durationMinutes <= 30, 'Czas quizu musi być ograniczony do sensownego limitu 30 minut');
  });

  await t.test('2. activityService dispatches deduplicated TUTOR_SESSION_COMPLETED events with durationSeconds', () => {
    const testSessionId = `test-sess-${Date.now()}`;
    
    // Zarejestruj pierwszą aktywność sesji
    const ev1 = activityService.recordActivity({
      type: 'TUTOR_SESSION_COMPLETED',
      durationMinutes: 2,
      durationSeconds: 120,
      subject: 'Informatyka',
      topic: 'Algorytmy zachłanne',
      source: 'tutor',
      linkedTutorSessionId: testSessionId,
      details: { sessionId: testSessionId }
    });

    assert.ok(ev1, 'Event powinien zostać utworzony');
    assert.equal(ev1.linkedTutorSessionId, testSessionId);
    assert.equal(ev1.durationSeconds, 120);

    // Zarejestruj kolejną aktywność dla TEJ SAMEJ sesji (np. kolejne wywołanie zaktualizowanej sesji)
    const ev2 = activityService.recordActivity({
      type: 'TUTOR_SESSION_COMPLETED',
      durationMinutes: 3,
      durationSeconds: 180,
      subject: 'Informatyka',
      topic: 'Algorytmy zachłanne',
      source: 'tutor',
      linkedTutorSessionId: testSessionId,
      details: { sessionId: testSessionId }
    });

    // Powinno zaktualizować istniejący wpis bez powielania rekordu
    const allEvents = activityService.getEvents();
    const matching = allEvents.filter(
      e => e.type === 'TUTOR_SESSION_COMPLETED' && (e.linkedTutorSessionId === testSessionId || e.details?.sessionId === testSessionId)
    );

    assert.equal(matching.length, 1, 'activityService powinien deduplikować wpisy dla tej samej sesji tutora');
    assert.equal(matching[0].durationSeconds, 180, 'Czas trwania powinien zostać zaktualizowany do najnowszej wartości');
  });

  await t.test('3. soundEffects handles all newly registered effect types gracefully in node environment', () => {
    // W środowisku Node (bez AudioContext) soundEffects powinien bezpiecznie obsłużyć wywołania bez rzucania błędów
    assert.doesNotThrow(() => {
      soundEffects.play('notificationSwish');
      soundEffects.play('quizCorrect');
      soundEffects.play('quizIncorrect');
      soundEffects.play('flashcardMastered');
      soundEffects.play('tutorListening');
    }, 'Nowe efekty dźwiękowe powinny działać bezpiecznie nawet w headless environment');
  });
});
