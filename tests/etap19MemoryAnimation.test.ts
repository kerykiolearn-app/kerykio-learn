import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { memoryService } from '../src/services/memoryService.ts';
import { goalService } from '../src/services/goalService.ts';
import type { ChatMessage } from '../src/types/index.ts';

describe('Etap 19 — Chat Memory Animation & Intent Parsing Suite', () => {
  test('1. parseMemoryIntent correctly extracts facts with Polish diacritics', () => {
    const input = 'Zapamiętaj, że zdaję maturę z biologii';
    const parsed = memoryService.parseMemoryIntent(input);

    assert.ok(parsed !== null, 'Powinno wykryć intencję zapamiętania');
    assert.strictEqual(parsed.cleanedFact, 'zdaję maturę z biologii');
    assert.strictEqual(parsed.category, 'goals');
    assert.strictEqual(parsed.hasQuestion, false);
  });

  test('2. parseMemoryIntent handles ASCII without Polish diacritics (zapamietaj ze)', () => {
    const input = 'zapamietaj ze nie rozumiem trygonometrii';
    const parsed = memoryService.parseMemoryIntent(input);

    assert.ok(parsed !== null);
    assert.strictEqual(parsed.cleanedFact, 'nie rozumiem trygonometrii');
    assert.strictEqual(parsed.category, 'difficulty');
    assert.strictEqual(parsed.hasQuestion, false);
  });

  test('3. parseMemoryIntent extracts both fact and follow-up question', () => {
    const input = 'Zapamiętaj, że zdaję chemię rozszerzoną. Jakie tematy pojawiają się najczęściej na maturze?';
    const parsed = memoryService.parseMemoryIntent(input);

    assert.ok(parsed !== null);
    assert.strictEqual(parsed.cleanedFact, 'zdaję chemię rozszerzoną');
    assert.strictEqual(parsed.hasQuestion, true);
    assert.strictEqual(parsed.questionText, 'Jakie tematy pojawiają się najczęściej na maturze?');
    assert.strictEqual(parsed.category, 'goals');
  });

  test('4. parseMemoryIntent supports alternative triggers (zapisz w pamięci, zapisz sobie)', () => {
    const res1 = memoryService.parseMemoryIntent('Zapisz w pamięci: studiuję informatykę na UwB');
    assert.ok(res1 !== null);
    assert.strictEqual(res1.cleanedFact, 'studiuję informatykę na UwB');
    assert.strictEqual(res1.category, 'education');

    const res2 = memoryService.parseMemoryIntent('Zapisz sobie, że jestem wzrokowcem i lubię schematy');
    assert.ok(res2 !== null);
    assert.strictEqual(res2.cleanedFact, 'jestem wzrokowcem i lubię schematy');
    assert.strictEqual(res2.category, 'learning_style');
  });

  test('5. parseMemoryIntent ignores standard educational questions without memory commands', () => {
    assert.strictEqual(memoryService.parseMemoryIntent('Co to jest fotosynteza?'), null);
    assert.strictEqual(memoryService.parseMemoryIntent('Rozwiąż równanie kwadratowe x^2 - 4 = 0'), null);
    assert.strictEqual(memoryService.parseMemoryIntent('Cześć, jak się masz?'), null);
  });

  test('6. detectAndSaveMemoryIntent saves directly into memoryService', async () => {
    const initialCount = memoryService.getMemories().length;
    const saved = await memoryService.detectAndSaveMemoryIntent('Zapamiętaj, że moją pasją jest astrofizyka');

    assert.ok(saved !== null);
    assert.strictEqual(saved.category, 'interests');
    assert.strictEqual(saved.content, 'moją pasją jest astrofizyka');
    assert.strictEqual(saved.source, 'user_specified');

    const allMemories = memoryService.getMemories();
    assert.strictEqual(allMemories.length, initialCount + 1);
    assert.ok(allMemories.some((m) => m.content === 'moją pasją jest astrofizyka'));
  });

  test('7. ChatMessage type supports memoryStatus, memoryFact, and memorySaved payload', () => {
    const assistantMsg: ChatMessage = {
      id: 'test-msg-1',
      sender: 'assistant',
      text: 'Zapisałem w Twojej pamięci, że zdajesz biologię.',
      timestamp: '21:30',
      memoryStatus: 'saved',
      memoryFact: 'zdaję biologię na maturze',
      memorySaved: {
        fact: 'zdaję biologię na maturze',
        category: 'goals',
        savedAt: new Date().toISOString()
      }
    };

    assert.strictEqual(assistantMsg.memoryStatus, 'saved');
    assert.strictEqual(assistantMsg.memoryFact, 'zdaję biologię na maturze');
    assert.strictEqual(assistantMsg.memorySaved?.category, 'goals');
  });

  test('8. parseMemoryDeleteIntent correctly parses deletion commands and targets', () => {
    const res1 = memoryService.parseMemoryDeleteIntent('Usuń z pamięci, że zdaję maturę z biologii');
    assert.ok(res1 !== null, 'Powinno rozpoznać intencję usunięcia z pamięci');
    assert.strictEqual(res1.cleanedTarget, 'zdaję maturę z biologii');
    assert.strictEqual(res1.isClearAll, false);

    const res2 = memoryService.parseMemoryDeleteIntent('zapomnij ze nie rozumiem trygonometrii');
    assert.ok(res2 !== null);
    assert.strictEqual(res2.cleanedTarget, 'nie rozumiem trygonometrii');

    const res3 = memoryService.parseMemoryDeleteIntent('Skasuj z pamięci: moją pasją jest astrofizyka');
    assert.ok(res3 !== null);
    assert.strictEqual(res3.cleanedTarget, 'moją pasją jest astrofizyka');

    const res4 = memoryService.parseMemoryDeleteIntent('Wyczyść całą pamięć');
    assert.ok(res4 !== null);
    assert.strictEqual(res4.isClearAll, true);

    const res5 = memoryService.parseMemoryDeleteIntent('Zapomnij wszystko');
    assert.ok(res5 !== null);
    assert.strictEqual(res5.isClearAll, true);
  });

  test('9. deleteMatchingMemories genuinely removes the matching record from memoryService when created by chat', async () => {
    // Dodajemy dwa fakty testowe z pochodzeniem czatowym
    await memoryService.addMemory('interests', 'lubię programować w Pythonie i React', 'user_specified', 'medium', 'chat');
    await memoryService.addMemory('goals', 'chcę zdać egzamin z chemii organicznej', 'user_specified', 'high', 'chat');

    const beforeDelete = memoryService.getMemories();
    assert.ok(beforeDelete.some((m) => m.content.includes('Pythonie')));
    assert.ok(beforeDelete.some((m) => m.content.includes('chemii')));

    // Usuwamy fakt o Pythonie
    const deleteResult = await memoryService.deleteMatchingMemories('programować w Pythonie');
    assert.strictEqual(deleteResult.isClearAll, false);
    assert.ok(deleteResult.deletedItems.length >= 1);
    assert.ok(deleteResult.deletedItems.some((m) => m.content.includes('Pythonie')));

    // Sprawdzamy czy usunięto z pamięci
    const afterDelete = memoryService.getMemories();
    assert.ok(!afterDelete.some((m) => m.content.includes('programować w Pythonie')));
    // Drugi fakt powinien nadal istnieć
    assert.ok(afterDelete.some((m) => m.content.includes('chemii')));
  });

  test('10. detectAndDeleteMemoryIntent automates end-to-end deletion from user prompt for chat origin memories', async () => {
    // Dodaj fakt z pochodzeniem czatowym
    await memoryService.addMemory('difficulty', 'mam trudności z całkami oznaczonymi', 'user_specified', 'high', 'chat');
    assert.ok(memoryService.getMemories().some((m) => m.content.includes('całkami')));

    // Wywołaj wykrycie i usunięcie
    const result = await memoryService.detectAndDeleteMemoryIntent('Usuń z pamięci, że mam trudności z całkami oznaczonymi');
    assert.ok(result !== null);
    assert.strictEqual(result.deletedFact, 'mam trudności z całkami oznaczonymi');
    assert.ok(result.deletedCount >= 1);

    // Weryfikacja braku faktu
    assert.ok(!memoryService.getMemories().some((m) => m.content.includes('całkami')));
  });

  test('11. ChatMessage type supports memoryStatus deleting/deleted and memoryDeleted badge', () => {
    const deletingMsg: ChatMessage = {
      id: 'test-del-1',
      sender: 'assistant',
      text: 'Usuwam fakt z pamięci...',
      timestamp: '22:15',
      memoryStatus: 'deleting',
      memoryFact: 'zdaję biologię na maturze'
    };
    assert.strictEqual(deletingMsg.memoryStatus, 'deleting');

    const deletedMsg: ChatMessage = {
      id: 'test-del-2',
      sender: 'assistant',
      text: 'Usunąłem z pamięci informację.',
      timestamp: '22:16',
      memoryStatus: 'deleted',
      memoryFact: 'zdaję biologię na maturze',
      memoryDeleted: {
        fact: 'zdaję biologię na maturze',
        deletedAt: new Date().toISOString(),
        deletedCount: 1,
        blockedNonChatCount: 0
      }
    };
    assert.strictEqual(deletedMsg.memoryStatus, 'deleted');
    assert.strictEqual(deletedMsg.memoryDeleted?.deletedCount, 1);
  });

  test('12. Memory protection: Chat CANNOT delete memories added manually in profile/settings', async () => {
    // Dodaj pamięć z origin 'manual'
    const manualMem = await memoryService.addMemory('interests', 'unikalny fakt dodany w profilu ucznia', 'user_specified', 'medium', 'manual');
    assert.strictEqual(manualMem.origin, 'manual');

    // Próba usunięcia z czatu
    const deleteAttempt = await memoryService.deleteMatchingMemories('unikalny fakt dodany w profilu ucznia', { onlyChatOrigin: true });
    assert.strictEqual(deleteAttempt.deletedItems.length, 0, 'Czat nie może usunąć manualnego wpisu');
    assert.strictEqual(deleteAttempt.blockedNonChatItems.length, 1, 'Manualny wpis musi trafić do listy zablokowanych');
    assert.strictEqual(deleteAttempt.blockedNonChatItems[0].content, 'unikalny fakt dodany w profilu ucznia');

    // Wpis nadal istnieje w pamięci
    const memories = memoryService.getMemories();
    assert.ok(memories.some((m) => m.content === 'unikalny fakt dodany w profilu ucznia'));
  });

  test('13. Goal protection: Chat CAN delete chat-created goals but NEVER manual goals', () => {
    // Stwórz cel manualny
    const manualGoal = goalService.createGoal({
      title: 'Manualny cel przygotowania do olimpiady',
      subject: 'Fizyka',
      source: 'manual',
      category: 'Konkurs'
    });
    assert.strictEqual(goalService.isChatGoal(manualGoal), false);

    // Stwórz cel z czatu
    const chatGoal = goalService.createGoal({
      title: 'Sprawdzian z dynamiki za 3 dni',
      subject: 'Fizyka',
      source: 'chat',
      category: 'Egzamin / Sprawdzian',
      description: 'Automatycznie wykryto w czacie z zapytania użytkownika'
    });
    assert.strictEqual(goalService.isChatGoal(chatGoal), true);

    // Próba usunięcia celu manualnego z poziomu czatu
    const blockedResult = goalService.deleteMatchingChatGoals('Manualny cel przygotowania do olimpiady');
    assert.strictEqual(blockedResult.deletedGoals.length, 0, 'Cel manualny nie może zostać usunięty przez czat');
    assert.strictEqual(blockedResult.blockedNonChatGoals.length, 1, 'Cel manualny musi być oznaczony jako zablokowany');
    assert.strictEqual(blockedResult.blockedNonChatGoals[0].id, manualGoal.id);

    // Cel manualny nadal istnieje w bazie
    assert.ok(goalService.getGoals().some((g: any) => g.id === manualGoal.id));

    // Usunięcie celu utworzonego przez czat
    const successResult = goalService.deleteMatchingChatGoals('Sprawdzian z dynamiki za 3 dni');
    assert.strictEqual(successResult.deletedGoals.length, 1, 'Cel z czatu powinien zostać usunięty');
    assert.strictEqual(successResult.deletedGoals[0].id, chatGoal.id);
    assert.strictEqual(successResult.blockedNonChatGoals.length, 0);

    // Cel z czatu został trwale usunięty
    assert.ok(!goalService.getGoals().some((g: any) => g.id === chatGoal.id));
    // Cel manualny wciąż pozostał nienaruszony
    assert.ok(goalService.getGoals().some((g: any) => g.id === manualGoal.id));
  });

  test('14. Sync merge never reverts saved memoryStatus/memorySaved back to transient saving', async () => {
    const { mergeConversations } = await import('../src/utils/accountSyncMerge.ts');
    const localConv = [
      {
        id: 'conv-mem-1',
        title: 'Zapamiętaj',
        updatedAt: '2026-11-26T19:00:05.000Z',
        messages: [
          {
            id: 'msg-a1',
            sender: 'assistant',
            text: 'Zapamiętałem, że lubisz fizykę.',
            timestamp: '19:00',
            memoryStatus: 'saved',
            memoryFact: 'lubię fizykę',
            memorySaved: { fact: 'lubię fizykę', category: 'interests', savedAt: '2026-11-26T19:00:05.000Z' }
          }
        ]
      }
    ];
    const staleRemoteConv = [
      {
        id: 'conv-mem-1',
        title: 'Zapamiętaj',
        updatedAt: '2026-11-26T19:00:06.000Z',
        messages: [
          {
            id: 'msg-a1',
            sender: 'assistant',
            text: '',
            timestamp: '19:00',
            memoryStatus: 'saving',
            memoryFact: 'lubię fizykę'
          }
        ]
      }
    ];

    const merged = mergeConversations(staleRemoteConv, localConv, { preferIncoming: true });
    assert.strictEqual(merged.length, 1);
    const mergedMsg = merged[0].messages[0];
    assert.strictEqual(mergedMsg.memoryStatus, 'saved');
    assert.strictEqual(mergedMsg.memorySaved?.fact, 'lubię fizykę');
    assert.strictEqual(mergedMsg.text, 'Zapamiętałem, że lubisz fizykę.');
  });
});

