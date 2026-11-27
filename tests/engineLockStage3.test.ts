import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ENGINE_LOCK_ERROR_MESSAGE,
  TutorAgentModeStateStore,
  normalizeTutorEngine,
  resolveTutorCallerKey
} from '../viteKerykioPlugin.ts';

const root = process.cwd();
const readSource = (relPath: string) => fs.readFileSync(path.join(root, relPath), 'utf8');

describe('STAGE 3 — Lock AI Engine Settings During Language Practice', () => {
  it('3.1 Backend TutorAgentModeStateStore blocks engine switches while Language Practice is active', () => {
    const store = new TutorAgentModeStateStore();
    const callerKey = resolveTutorCallerKey({ socket: { remoteAddress: '127.0.0.1' } }, 'user-123');

    assert.equal(normalizeTutorEngine('kerykio'), 'kerykio');
    assert.equal(normalizeTutorEngine('elevenlabs'), 'elevenlabs');
    assert.equal(normalizeTutorEngine('bogus'), null);

    // Before activating Language Practice, engine changes are permitted
    assert.deepEqual(
      store.checkEngineChangeAllowed(callerKey, 'elevenlabs', { explicitEngineChange: true }),
      { ok: true }
    );

    // Activating Language Practice snapshots the user's standard engine ('kerykio')
    const locked = store.activateLanguagePractice(callerKey, 'kerykio');
    assert.equal(locked.agentMode, 'MAYA_LANGUAGE_PRACTICE');
    assert.equal(locked.lockedStandardEngine, 'kerykio');
    assert.equal(store.isLanguagePracticeActive(callerKey), true);

    // Explicit engine change (to standard elevenlabs OR kerykio) MUST be rejected with 409
    const toStandardElevenLabs = store.checkEngineChangeAllowed(callerKey, 'elevenlabs', {
      explicitEngineChange: true
    });
    assert.equal(toStandardElevenLabs.ok, false);
    if (!toStandardElevenLabs.ok) {
      assert.equal(toStandardElevenLabs.statusCode, 409);
      assert.equal(toStandardElevenLabs.error, 'ENGINE_LOCKED_IN_LANGUAGE_PRACTICE');
      assert.equal(toStandardElevenLabs.message, ENGINE_LOCK_ERROR_MESSAGE);
    }

    // Mutating saved engine via /api/profile or /api/user/sync MUST be rejected with 409
    const profileMutateAttempt = store.checkEngineChangeAllowed(callerKey, 'elevenlabs', {
      baselineEngine: 'kerykio'
    });
    assert.equal(profileMutateAttempt.ok, false);
    if (!profileMutateAttempt.ok) {
      assert.equal(profileMutateAttempt.statusCode, 409);
      assert.equal(profileMutateAttempt.error, 'ENGINE_LOCKED_IN_LANGUAGE_PRACTICE');
    }

    // Unchanged background sync keeping the user's saved standard engine ('kerykio') succeeds without overwriting
    assert.deepEqual(
      store.checkEngineChangeAllowed(callerKey, 'kerykio', { baselineEngine: 'kerykio' }),
      { ok: true }
    );

    // Deactivating Language Practice restores ability to switch engines
    store.deactivateLanguagePractice(callerKey);
    assert.equal(store.isLanguagePracticeActive(callerKey), false);
    assert.deepEqual(
      store.checkEngineChangeAllowed(callerKey, 'elevenlabs', { explicitEngineChange: true }),
      { ok: true }
    );
  });

  it('3.2 Backend endpoints enforce Language Practice engine lock across session, mode, engine, stream, profile and sync routes', () => {
    const pluginSrc = readSource('viteKerykioPlugin.ts');

    assert.match(pluginSrc, /cleanPath === '\/api\/tutor\/maya\/mode'/);
    assert.match(pluginSrc, /cleanPath === '\/api\/tutor\/engine'/);
    assert.match(pluginSrc, /tutorAgentModeStateStore\.activateLanguagePractice\(/);
    assert.match(pluginSrc, /tutorAgentModeStateStore\.deactivateLanguagePractice\(/);
    assert.match(pluginSrc, /tutorAgentModeStateStore\.checkEngineChangeAllowed\(/);
    assert.match(pluginSrc, /ENGINE_LOCKED_IN_LANGUAGE_PRACTICE/);
    assert.match(pluginSrc, /sendEngineLockedResponse\(/);
  });

  it('3.3 TutorSettingsModal visibly disables engine choices and save button when Language Practice is active', () => {
    const modalSrc = readSource('src/components/tutor/TutorSettingsModal.tsx');

    assert.match(modalSrc, /isLanguagePracticeActive\?: boolean/);
    assert.match(modalSrc, /const isEngineLocked = Boolean\(isLanguagePracticeActive\)/);
    assert.match(modalSrc, /LANGUAGE_PRACTICE_ENGINE_LOCK_MESSAGE/);
    assert.match(
      modalSrc,
      /Language Practice Tutor korzysta z własnego dedykowanego agenta ElevenLabs\. Wyłącz tryb Language Practice \(ikona flagi\), aby zmienić silnik AI\./
    );
    assert.match(modalSrc, /data-testid="language-practice-engine-lock-notice"/);
    assert.match(modalSrc, /data-testid="engine-option-kerykio"[\s\S]{0,120}disabled=\{isEngineLocked\}/);
    assert.match(modalSrc, /data-testid="engine-option-elevenlabs"[\s\S]{0,120}disabled=\{isEngineLocked\}/);
    assert.match(
      modalSrc,
      /disabled=\{isSaving \|\| \(activeType === 'engine' && isEngineLocked\)\}/
    );
    assert.match(modalSrc, /if \(isEngineLocked && activeType === 'engine'\) \{\s*return;\s*\}/);
    // Preserves previously selected standard engine even when saving other settings tabs
    assert.match(modalSrc, /const effectiveEngine: TutorConversationEngine = isEngineLocked[\s\S]{0,80}currentTutor\.conversationEngine \|\| 'kerykio'/);
  });

  it('3.4 TutorView passes lock state to TutorSettingsModal and restores STANDARD_MAYA lock release without overwriting engine preference', () => {
    const tutorViewSrc = readSource('src/components/tutor/TutorView.tsx');

    assert.match(tutorViewSrc, /<TutorSettingsModal[\s\S]{0,400}isLanguagePracticeActive=\{isLanguagePracticeActive\}/);
    assert.match(tutorViewSrc, /fetch\('\/api\/tutor\/maya\/mode'/);
    assert.match(tutorViewSrc, /await syncServerAgentMode\('STANDARD_MAYA'\)/);
    assert.match(tutorViewSrc, /Silnik AI \(zablokowany w Language Practice\)/);
  });
});
