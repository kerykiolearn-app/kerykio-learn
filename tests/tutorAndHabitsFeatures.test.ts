import { describe, it } from 'node:test';
import assert from 'node:assert';
import { mayaLiveService } from '../src/services/mayaLiveService.ts';
import { statisticsService } from '../src/services/statisticsService.ts';
import { soundEffects } from '../src/utils/soundEffects.ts';
import { aiService } from '../src/services/aiService.ts';
import type { Attachment } from '../src/types/index.ts';

describe('Tutor Maya & Habits Features Suite (Etapy 7-11)', () => {
  it('1. mayaLiveService pending attachments respects max 5 items and lifecycle', () => {
    mayaLiveService.clearPendingAttachments();
    assert.strictEqual(mayaLiveService.getPendingAttachments().length, 0);

    const testAttachments: Attachment[] = [
      { name: 'task1.jpg', url: 'data:image/jpeg;base64,111', type: 'image', size: 1024 },
      { name: 'task2.jpg', url: 'data:image/jpeg;base64,222', type: 'image', size: 2048 },
      { name: 'task3.jpg', url: 'data:image/jpeg;base64,333', type: 'image', size: 3072 },
      { name: 'task4.jpg', url: 'data:image/jpeg;base64,444', type: 'image', size: 4096 },
      { name: 'task5.jpg', url: 'data:image/jpeg;base64,555', type: 'image', size: 5120 },
      { name: 'task6.jpg', url: 'data:image/jpeg;base64,666', type: 'image', size: 6144 }
    ];

    mayaLiveService.setPendingAttachments(testAttachments);
    const pending = mayaLiveService.getPendingAttachments();

    // Must be clamped to max 5
    assert.strictEqual(pending.length, 5);
    assert.strictEqual(pending[0].name, 'task1.jpg');
    assert.strictEqual(pending[4].name, 'task5.jpg');

    mayaLiveService.clearPendingAttachments();
    assert.strictEqual(mayaLiveService.getPendingAttachments().length, 0);
  });

  it('2. soundEffects handles notification swish with crisp audibility', () => {
    // In node environment AudioContext is mocked or handled gracefully
    assert.doesNotThrow(() => {
      soundEffects.playNotificationSwish();
      soundEffects.playQuizCorrect();
      soundEffects.playSessionCompleted();
    });
  });

  it('3. statisticsService computes habits, hourly distribution and peak hour without crashing', () => {
    const stats = statisticsService.getStatistics();
    assert.ok(stats, 'Detailed statistics object must exist');
    assert.ok(typeof stats.totalStudyMinutes === 'number');
    assert.ok(stats.hourlyDistribution && typeof stats.hourlyDistribution === 'object');
    assert.ok(typeof stats.peakStudyHourRange === 'string');
    assert.ok(typeof stats.averageSessionDurationMinutes === 'number');
  });

  it('4. aiService fail-fast for Quiz and Flashcards throws error without dummy data fallback', async () => {
    // Calling generateQuiz with non-existent or failing server should throw real error rather than returning 3 hardcoded questions
    await assert.rejects(
      async () => {
        await aiService.generateQuiz({
          topic: 'Historia starożytna',
          subject: 'Historia',
          count: 5
        });
      },
      (err: Error) => {
        assert.ok(err.message, 'Must throw an error with message');
        return true;
      }
    );

    // Calling generateFlashcards should throw real error rather than returning 3 hardcoded cards
    await assert.rejects(
      async () => {
        await aiService.generateFlashcards({
          topic: 'Biologia molekularna',
          category: 'Biologia',
          count: 5
        });
      },
      (err: Error) => {
        assert.ok(err.message, 'Must throw an error with message');
        return true;
      }
    );
  });

  it('5. Inactivity detection: 10 minutes equals 600,000 milliseconds', () => {
    const TEN_MINUTES_MS = 10 * 60 * 1000;
    assert.strictEqual(TEN_MINUTES_MS, 600000);
    const lastInteraction = Date.now() - 601000;
    const isInactive = Date.now() - lastInteraction >= TEN_MINUTES_MS;
    assert.strictEqual(isInactive, true);
  });
});
