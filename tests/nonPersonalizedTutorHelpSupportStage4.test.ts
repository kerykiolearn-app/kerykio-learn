import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { setSessionMode, isNonPersonalizedMode } from '../src/services/modeIsolation.ts';
import { saveGuideToNotebook, isGuideInNotebook } from '../src/utils/helpExportUtils.ts';
import { saveDiagnosisToNotebook, isDiagnosisInNotebook } from '../src/utils/supportExportUtils.ts';
import { aiService } from '../src/services/aiService.ts';

function createMockLocalStorage() {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
    removeItem(key: string) {
      store.delete(key);
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    _dump() {
      return Object.fromEntries(store.entries());
    }
  };
}

test('Stage 4: Tutor AI, Help & Tech Support Restrictions and Transient Isolation', async (t) => {
  const root = process.cwd();
  const appSrc = fs.readFileSync(path.join(root, 'src', 'App.tsx'), 'utf8');
  const tutorSrc = fs.readFileSync(path.join(root, 'src', 'components', 'tutor', 'TutorView.tsx'), 'utf8');
  const helpSrc = fs.readFileSync(path.join(root, 'src', 'components', 'help', 'HelpView.tsx'), 'utf8');
  const supportSrc = fs.readFileSync(path.join(root, 'src', 'components', 'support', 'SupportView.tsx'), 'utf8');
  const pluginSrc = fs.readFileSync(path.join(root, 'viteKerykioPlugin.ts'), 'utf8');

  await t.test('1. App.tsx passes isPersonalized={isPersonalizedSession} to TutorView, HelpView and SupportView', () => {
    for (const tag of ['<TutorView', '<HelpView', '<SupportView']) {
      const idx = appSrc.indexOf(tag);
      assert.ok(idx !== -1, `App.tsx must render ${tag}`);
      const snippet = appSrc.slice(idx, idx + 420);
      assert.ok(snippet.includes('isPersonalized={isPersonalizedSession}'), `${tag} must receive isPersonalizedSession`);
    }
    assert.ok(
      appSrc.includes('if (!isPersonalizedSession) return;'),
      'App.tsx must guard persistent handlers such as handleSaveTutorSession'
    );
  });

  await t.test('2. TutorView: locks Maya Live & Tutor History before mounting ConversationProvider or TutorHistoryView', () => {
    const wrapperIdx = tutorSrc.indexOf('export const TutorView: React.FC<TutorViewProps> = (props) => {');
    assert.ok(wrapperIdx !== -1, 'TutorView export wrapper must exist');
    const wrapperBody = tutorSrc.slice(wrapperIdx);
    const lockIdx = wrapperBody.indexOf('if (isLockedByMode)');
    const providerIdx = wrapperBody.indexOf('<ConversationProvider>');
    assert.ok(lockIdx !== -1 && providerIdx !== -1 && lockIdx < providerIdx, 'Lock check must execute before ConversationProvider mounts');
    assert.ok(
      wrapperBody.includes('flex items-center justify-center') &&
        wrapperBody.includes('<PersonalizationLockCard') &&
        wrapperBody.includes('props.isHistoryActive') &&
        wrapperBody.includes("'Historia sesji z Tutorem Maya jest zablokowana'") &&
        wrapperBody.includes("'Tutor Maya wymaga personalizacji'"),
      'TutorView lock must center PersonalizationLockCard and cover both live Tutor Maya and Tutor history'
    );
    assert.ok(
      tutorSrc.includes('useEffect(() => {\n    if (!isVoiceActive || isLockedByMode) return;'),
      'Study timer effect inside TutorViewContent must also be guarded by isLockedByMode'
    );
  });

  await t.test('3. HelpView: removes personalized hints, locks Historia, and runs guide transiently without persistence or XP', () => {
    assert.ok(
      helpSrc.includes('const isLockedByMode = isPersonalized === false || !isProfilePersonalized(profile) || isNonPersonalizedMode();'),
      'HelpView must compute isLockedByMode centrally'
    );
    assert.ok(
      helpSrc.includes('const profileAreas = useMemo(() => {\n    if (isLockedByMode) return [];') &&
        helpSrc.includes('const interestAreas = useMemo(() => {\n    if (isLockedByMode) return [];') &&
        helpSrc.includes('const mixedAreas = useMemo(() => {\n    if (isLockedByMode) return [];'),
      'HelpView must disable ProfileThematicResolver personalized hints when locked'
    );
    assert.ok(
      helpSrc.includes('Personalizacja propozycji pomocy:') &&
        helpSrc.includes('Dostępne dopiero po spersonalizowaniu') &&
        helpSrc.includes('Inteligentne propozycje obszarów na podstawie Twojego profilu i zainteresowań'),
      'HelpView must keep the personalized suggestion box visible in Non-Personalized Mode with a personalization-required notice inside'
    );
    assert.ok(
      helpSrc.includes('title="Historia Asystenta Pomocy jest zablokowana"') &&
        helpSrc.includes('{!isLockedByMode && helpHistory.length > 0 && (') &&
        helpSrc.includes('aiService.getGuide(textToSubmit, isLockedByMode ? undefined : profile, contextAreaName, attachments)') &&
        helpSrc.includes('if (!isLockedByMode) {\n          onAddXP?.(20);\n        }'),
      'HelpView must lock history with PersonalizationLockCard, hide history counts, strip profile from AI calls and skip XP/backgroundTaskService persistence'
    );
  });

  await t.test('4. SupportView: keeps diagnosis transient in RAM while locking history & blocking server/notebook/signal writes', () => {
    assert.ok(
      supportSrc.includes('const isLockedByMode = isPersonalized === false || !isProfilePersonalized(profile) || isNonPersonalizedMode();'),
      'SupportView must compute isLockedByMode centrally'
    );
    assert.ok(
      !supportSrc.includes('zablokowana kłódką'),
      'SupportView must preserve existing test contract without zablokowana kłódką string'
    );
    assert.ok(
      supportSrc.includes('title="Historia diagnoz technicznych wymaga personalizacji"') &&
        supportSrc.includes('{!isLockedByMode && supportHistory.length > 0 && (') &&
        supportSrc.includes('aiService.getDiagnosis(issueQuery.trim(), isLockedByMode ? undefined : profile,'),
      'SupportView must lock history tab, hide count badge, and strip profile from transient diagnosis calls'
    );
    assert.ok(
      supportSrc.includes('if (trimmed.length >= 3 && !isLockedByMode)') &&
        supportSrc.includes('if (!isLockedByMode) {\n      aiService.recordSupportSignal(') &&
        supportSrc.includes('const handleSaveSupportReport = async () => {\n    if (!diagnosisResult || isLockedByMode) return;') &&
        supportSrc.includes('const handleShareSupportReport = async () => {\n    if (!diagnosisResult || isSharingReport || isLockedByMode) return;') &&
        supportSrc.includes('const handleClearHistory = () => {\n    if (isLockedByMode) return;') &&
        supportSrc.includes('if (e) e.stopPropagation();\n    if (isLockedByMode) return;'),
      'SupportView must block signal telemetry, server saves, sharing, and history mutations when locked'
    );
  });

  await t.test('5. Runtime export utils & aiService block persistence in Non-Personalized Mode and preserve Personalized Mode', async () => {
    const prevStorage = (globalThis as any).localStorage;
    const mockStorage = createMockLocalStorage();
    (globalThis as any).localStorage = mockStorage;

    try {
      setSessionMode('non_personalized');
      assert.equal(isNonPersonalizedMode(), true);

      const sampleGuide = {
        id: 'guide-asst_np_1',
        assistanceId: 'asst_np_1',
        title: 'Test tymczasowy poradnik',
        category: 'nauka',
        steps: [{ stepNumber: 1, title: 'Krok 1', instructions: 'Test' }]
      } as any;

      const helpSaveRes = saveGuideToNotebook(sampleGuide, 'student_1');
      assert.equal(helpSaveRes.success, false, 'saveGuideToNotebook must block persistence in Non-Personalized Mode');
      assert.equal(isGuideInNotebook('asst_np_1', 'student_1'), false);

      const sampleDiag = {
        id: 'diag_np_1',
        diagnosticId: 'diag_np_1',
        query: 'Problem testowy',
        category: 'sieć',
        summaryOfProblem: 'Opis',
        possibleCauses: [],
        safeSteps: []
      } as any;

      const supSaveRes = saveDiagnosisToNotebook(sampleDiag, 'student_1');
      assert.equal(supSaveRes.success, false, 'saveDiagnosisToNotebook must block persistence in Non-Personalized Mode');
      assert.equal(isDiagnosisInNotebook('diag_np_1', 'student_1'), false);
      assert.deepEqual(mockStorage._dump(), {}, 'Zero localStorage keys should be written in Non-Personalized Mode');

      const stepSync = await aiService.updateSupportStepProgress({ diagnosticId: 'diag_np_1' });
      assert.deepEqual(stepSync, { ok: true, synced: false });
      assert.deepEqual(await aiService.renameTechDiagnosis('diag_np_1', 'Nowy'), { ok: false });
      assert.deepEqual(await aiService.updateTechDiagnosisStatus('diag_np_1', 'resolved'), { ok: false });
      assert.deepEqual(await aiService.saveSupportDiagnosis('diag_np_1'), { ok: false });
      assert.deepEqual(await aiService.shareHelpGuide(sampleGuide), { ok: false, shareId: '', shareUrl: '' });
      assert.equal(await aiService.clearAllSupportRecords(), false);
      assert.deepEqual(await aiService.fetchSavedSupportRecords(), []);

      // Personalized Mode preserves normal notebook save behavior
      setSessionMode('personalized');
      const persHelpRes = saveGuideToNotebook(sampleGuide, 'student_1');
      assert.equal(persHelpRes.success, true, 'Personalized Mode must preserve saveGuideToNotebook');
      assert.equal(isGuideInNotebook('asst_np_1', 'student_1'), true);

      const persSupRes = saveDiagnosisToNotebook(sampleDiag, 'student_1');
      assert.equal(persSupRes.success, true, 'Personalized Mode must preserve saveDiagnosisToNotebook');
      assert.equal(isDiagnosisInNotebook('diag_np_1', 'student_1'), true);
    } finally {
      setSessionMode(null);
      if (prevStorage === undefined) {
        delete (globalThis as any).localStorage;
      } else {
        (globalThis as any).localStorage = prevStorage;
      }
    }
  });

  await t.test('6. Server endpoints in viteKerykioPlugin.ts honour transient mode without persistent writes', () => {
    assert.ok(
      pluginSrc.includes("if ((cleanPath === '/api/support/signals' || cleanPath.endsWith('/support/signals')) && req.method === 'POST') {\n          try {\n            const body = await parseJsonBody(req);\n            if (isTransientHeader || body?.transient === true) {"),
      '/api/support/signals must ignore transient requests without recording signals'
    );
    assert.ok(
      pluginSrc.includes('if (isTransientSupport) {\n              const transientHyTitle = hypothesisTitle'),
      '/api/support/deepen-hypothesis must support transient execution without supportRecordStore writes'
    );
    assert.ok(
      pluginSrc.includes('if (isTransientSupport) {\n              if (config.provider === \'none\') {') &&
        pluginSrc.includes('Przeprowadzasz ponowną weryfikację przyczyn (tryb tymczasowy — bez zapisu na serwerze).'),
      '/api/support/reevaluate-causes must run transiently without supportRecordStore writes'
    );
  });
});
