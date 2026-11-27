import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AccountIdentityStore } from '../src/server/accountIdentityStore.ts';
import { CanonicalAccountStore } from '../src/server/canonicalAccountStore.ts';
import { AccountSyncBroker } from '../src/server/accountSyncBroker.ts';
import { UserPersonalizationBrain } from '../src/server/personalizationBrain.ts';
import { PersonalizationEngine } from '../src/services/personalizationEngine.ts';
import { preferencesService } from '../src/services/preferencesService.ts';
import { stripDeviceLocalSettings } from '../src/utils/accountSyncMerge.ts';
import { kerykioApiPlugin } from '../viteKerykioPlugin.ts';

function createTempStage2Env() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-stage2-prefs-'));
  const authDir = path.join(root, 'auth');
  const usersDir = path.join(root, 'users');
  const identityStore = new AccountIdentityStore({ authDir, usersDir });
  const events: any[] = [];
  const broker = new AccountSyncBroker();
  const accountStore = new CanonicalAccountStore({
    identityStore,
    onAccountCommit: (ev) => {
      events.push(ev);
      broker.publishAccountChange(ev);
    }
  });
  const brain = new UserPersonalizationBrain({ accountStore });
  return { root, identityStore, accountStore, brain, events };
}

describe('STAGE 2 — Complete Profile & Personalization Synchronization + Response Length Adaptation', () => {
  it('2.1 Response length adaptation supports Short, Detailed, and Automatic (task-complexity & needs aware)', () => {
    // 1. Short (concise)
    const shortAdapted = PersonalizationEngine.resolveAutoAdaptation({
      profile: { isPersonalized: true, educationLevel: 'secondary_lo' },
      personalizationPreferences: { responseLength: 'concise' },
      currentTopicOrQuery: 'Udowodnij twierdzenie Pitagorasa krok po kroku'
    });
    assert.equal(shortAdapted.responseLength, 'concise');
    const shortPrompt = PersonalizationEngine.buildSystemPrompt({
      profile: { preferredName: 'Jan', isPersonalized: true },
      personalizationPreferences: { responseLength: 'concise' },
      includeStudentIdInPrompt: false
    });
    assert.ok(shortPrompt.includes('zwięzła i bezpośrednia'));

    // 2. Detailed (comprehensive)
    const detailedAdapted = PersonalizationEngine.resolveAutoAdaptation({
      profile: { isPersonalized: true, educationLevel: 'primary_7_8' },
      personalizationPreferences: { responseLength: 'comprehensive' },
      currentTopicOrQuery: 'Co to jest fotosynteza?'
    });
    assert.equal(detailedAdapted.responseLength, 'comprehensive');
    const detailedPrompt = PersonalizationEngine.buildSystemPrompt({
      profile: { preferredName: 'Jan', isPersonalized: true },
      personalizationPreferences: { responseLength: 'comprehensive' },
      includeStudentIdInPrompt: false
    });
    assert.ok(detailedPrompt.includes('wyczerpująca i rozbudowana'));

    // 3. Automatic: adapts to simple factual vs complex analytical/mathematical question
    const autoSimple = PersonalizationEngine.resolveAutoAdaptation({
      profile: { isPersonalized: true, educationLevel: 'secondary_lo', ageGroup: 'teen' },
      personalizationPreferences: { responseLength: 'auto' },
      currentTopicOrQuery: 'Co to jest mitoza?'
    });
    assert.equal(autoSimple.responseLength, 'concise');

    const autoComplexMath = PersonalizationEngine.resolveAutoAdaptation({
      profile: { isPersonalized: true, educationLevel: 'secondary_lo', ageGroup: 'teen' },
      personalizationPreferences: { responseLength: 'auto' },
      currentTopicOrQuery: 'Oblicz krok po kroku całkę nieoznaczoną z x * e^x i wyjaśnij dlaczego stosujemy całkowanie przez części'
    });
    assert.equal(autoComplexMath.responseLength, 'comprehensive');

    // Automatic + child/urgent goal still adapts to user's demonstrated needs
    const autoChild = PersonalizationEngine.resolveAutoAdaptation({
      profile: { isPersonalized: true, ageGroup: 'child', educationLevel: 'primary_1_3' },
      personalizationPreferences: { responseLength: 'auto' },
      currentTopicOrQuery: 'Oblicz krok po kroku 24 * 12'
    });
    assert.equal(autoChild.responseLength, 'concise');
  });

  it('2.2 Preference updates persist to canonical account, strip device-local keys, emit sync events, and override stale frontend state', () => {
    const { root, identityStore, accountStore, brain, events } = createTempStage2Env();
    try {
      const acc = identityStore.activateOrLinkUserId({
        authenticatedUserId: null,
        preferredName: 'Zuzia',
        deviceId: 'dev_phone_111122223333'
      });
      const uid = acc.user!.id;

      accountStore.saveAccountData(
        uid,
        {
          profile: {
            preferredName: 'Zuzia',
            educationLevel: 'secondary_lo',
            schoolGrade: 'Klasa 2',
            schoolField: 'Biol-Chem',
            mainSubject: 'Biologia',
            interestedSubjects: ['Biologia', 'Chemia'],
            currentLearningPriority: 'Genetyka',
            goals: ['Olimpiada biologiczna'],
            isPersonalized: true,
            onboardingCompleted: true,
            responseLength: 'balanced'
          },
          learningPreferences: {
            responseLength: 'balanced',
            responseLengthMode: 'manual',
            responseLengthValue: 'balanced',
            notifications: {
              enabled: true,
              preferredHoursStart: '18:00',
              preferredHoursEnd: '20:00',
              studyDaysPerWeek: 4
            }
          }
        },
        { deviceId: 'dev_phone_111122223333' }
      );

      // Update from Phone: switch to concise + strip device-local theme/fontSize
      const incomingFromPhone = stripDeviceLocalSettings({
        responseLength: 'concise',
        responseLengthMode: 'manual',
        responseLengthValue: 'concise',
        explanationMethod: 'analogies',
        theme: 'light',
        fontSize: 'large',
        soundEffects: false
      })!;

      assert.equal(incomingFromPhone.theme, undefined);
      assert.equal(incomingFromPhone.fontSize, undefined);

      accountStore.mutateAccountData(
        uid,
        (existing) => ({
          ...existing,
          learningPreferences: { ...(existing.learningPreferences || {}), ...incomingFromPhone },
          profile: {
            ...(existing.profile || {}),
            responseLength: incomingFromPhone.responseLength,
            responseLengthMode: incomingFromPhone.responseLengthMode,
            responseLengthValue: incomingFromPhone.responseLengthValue,
            explanationPreference: incomingFromPhone.explanationMethod
          }
        }),
        { deviceId: 'dev_phone_111122223333', touchedCollections: ['learningPreferences', 'profile'] }
      );

      assert.ok(events.some((e) => e.accountId === uid && e.touchedCollections.includes('learningPreferences')));

      // Subsequent AI request from PC with STALE clientFallback ('comprehensive') MUST use canonical 'concise'
      const ctxOnPc = brain.assembleContextForRequest({
        authenticatedUserId: uid,
        module: 'chat',
        query: 'Wyjaśnij replikację DNA',
        clientFallback: {
          userProfile: { preferredName: 'Zuzia', responseLength: 'comprehensive' },
          personalizationPreferences: { responseLength: 'comprehensive', explanationMethod: 'theoretical' }
        }
      });

      assert.equal(ctxOnPc.record.educationAndLearningPreferences.responseLength, 'concise');
      assert.equal(ctxOnPc.record.educationAndLearningPreferences.explanationMethod, 'analogies');
      assert.equal(ctxOnPc.record.educationAndLearningPreferences.studySchedule?.preferredHoursStart, '18:00');
      assert.equal(ctxOnPc.record.educationAndLearningPreferences.studySchedule?.studyDaysPerWeek, 4);

      const prompt = PersonalizationEngine.buildSystemPrompt(ctxOnPc.engineOptions);
      assert.ok(prompt.includes('zwięzła i bezpośrednia'));
      assert.ok(prompt.includes('przez trafne analogie'));
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('2.3 PreferencesService separates device-local settings and normalizes responseLength modes', async () => {
    const res = await preferencesService.updatePreferences({
      responseLength: 'short',
      detailLevel: 'deep',
      examplesCount: 'few',
      learningPace: 'intensive'
    });
    assert.equal(res.success, true);
    assert.equal(res.data.responseLength, 'concise');
    assert.equal(res.data.responseLengthMode, 'manual');
    assert.equal(res.data.detailLevel, 'deep');
    assert.equal(res.data.examplesCount, 'minimal');
    assert.equal(res.data.learningPace, 'intensive');

    const syncable = preferencesService.getSyncablePreferences();
    assert.equal(syncable.responseLength, 'concise');
    assert.equal((syncable.notifications as any)?.soundEffects, undefined);
  });

  it('2.4 Backend /api/preferences rejects unauthenticated (401) and transient (403) requests cleanly', async () => {
    const plugin = kerykioApiPlugin() as any;
    const invoke = (method: string, url: string, headers: Record<string, string> = {}) =>
      new Promise<{ statusCode: number; body: any }>((resolve) => {
        let raw = '';
        const req: any = { method, url, headers: { host: 'localhost:5173', ...headers }, socket: { remoteAddress: '127.0.0.1' } };
        const res: any = {
          statusCode: 200,
          setHeader() {},
          end(chunk?: any) {
            if (chunk) raw += String(chunk);
            resolve({ statusCode: res.statusCode, body: raw ? JSON.parse(raw) : null });
          }
        };
        plugin.configureServer({
          middlewares: {
            use(fn: any) {
              fn(req, res, () => resolve({ statusCode: 404, body: null }));
            }
          }
        });
      });

    const getUnauth = await invoke('GET', '/api/preferences');
    assert.equal(getUnauth.statusCode, 401);

    const postUnauth = await invoke('POST', '/api/preferences');
    assert.equal(postUnauth.statusCode, 401);

    const postTransient = await invoke('POST', '/api/preferences', { 'x-kerykio-transient': '1' });
    assert.equal(postTransient.statusCode, 403);
  });
});
