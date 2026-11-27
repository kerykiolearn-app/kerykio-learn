import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { setSessionMode } from '../src/services/modeIsolation.ts';
import { PersonalizationEngine, ProfileThematicResolver } from '../src/services/personalizationEngine.ts';
import { aiService } from '../src/services/aiService.ts';
import type { UserProfile, UserMemoryItem, LearningGoal, UserMistakeItem } from '../src/types/index.ts';

const SAMPLE_PROFILE: Partial<UserProfile> = {
  id: 'usr_stage5_test',
  isPersonalized: true,
  preferredName: 'Zosia',
  addressForm: 'female',
  educationLevel: 'high_school',
  schoolField: 'Informatyka i Robotyka',
  schoolGrade: '3 klasa liceum',
  mainSubject: 'Matematyka',
  subjects: ['Matematyka', 'Fizyka', 'Informatyka'],
  interests: ['astronomia', 'fotografia', 'szachy'],
  customInterests: ['budowa dronów'],
  goals: ['Zdać maturę rozszerzoną']
};

const SAMPLE_UNPERSONALIZED_PROFILE: Partial<UserProfile> = {
  ...SAMPLE_PROFILE,
  isPersonalized: false
};

const SAMPLE_MEMORIES: UserMemoryItem[] = [
  {
    id: 'mem-1',
    userId: 'usr_stage5_test',
    content: 'Lubię analogie z fotografii analogowej',
    category: 'preference',
    importance: 'high',
    createdAt: '2026-01-01T00:00:00.000Z'
  }
];

const SAMPLE_GOALS: LearningGoal[] = [
  {
    id: 'goal-1',
    userId: 'usr_stage5_test',
    title: 'Powtórka całek przed kolokwium',
    subject: 'Matematyka',
    targetDate: '2026-12-01',
    completed: false,
    progress: 20,
    createdAt: '2026-01-01T00:00:00.000Z'
  }
];

const SAMPLE_MISTAKES: UserMistakeItem[] = [
  {
    id: 'mistake-1',
    userId: 'usr_stage5_test',
    subject: 'Matematyka',
    topic: 'Równania kwadratowe',
    description: 'Błąd znaku przy delcie',
    resolved: false,
    createdAt: '2026-01-01T00:00:00.000Z'
  }
];

test('Stage 5: Help Content Audit — Dynamic Field, Profile, Goal & Hobby Neutralization', async (t) => {
  const root = process.cwd();
  const helpSrc = fs.readFileSync(path.join(root, 'src', 'components', 'help', 'HelpView.tsx'), 'utf8');
  const supportSrc = fs.readFileSync(path.join(root, 'src', 'components', 'support', 'SupportView.tsx'), 'utf8');
  const aiSrc = fs.readFileSync(path.join(root, 'src', 'services', 'aiService.ts'), 'utf8');
  const pluginSrc = fs.readFileSync(path.join(root, 'viteKerykioPlugin.ts'), 'utf8');

  await t.test('1. ProfileThematicResolver returns empty areas in Non-Personalized Mode or when isPersonalized === false, while keeping Personalized Mode working', () => {
    try {
      setSessionMode('non_personalized');
      assert.deepEqual(ProfileThematicResolver.deriveProfileAreas(SAMPLE_PROFILE), []);
      assert.deepEqual(ProfileThematicResolver.deriveInterestAreas(SAMPLE_PROFILE), []);
      assert.deepEqual(ProfileThematicResolver.deriveMixedAreas(SAMPLE_PROFILE), []);
      assert.deepEqual(ProfileThematicResolver.deriveProfileThematicAreas(SAMPLE_PROFILE), []);

      setSessionMode('personalized');
      assert.deepEqual(ProfileThematicResolver.deriveProfileAreas(SAMPLE_UNPERSONALIZED_PROFILE), []);
      assert.deepEqual(ProfileThematicResolver.deriveInterestAreas(SAMPLE_UNPERSONALIZED_PROFILE), []);
      assert.deepEqual(ProfileThematicResolver.deriveMixedAreas(SAMPLE_UNPERSONALIZED_PROFILE), []);
      assert.deepEqual(ProfileThematicResolver.deriveProfileThematicAreas(SAMPLE_UNPERSONALIZED_PROFILE), []);

      const profAreas = ProfileThematicResolver.deriveProfileAreas(SAMPLE_PROFILE);
      const intrAreas = ProfileThematicResolver.deriveInterestAreas(SAMPLE_PROFILE);
      const mixedAreas = ProfileThematicResolver.deriveMixedAreas(SAMPLE_PROFILE);
      assert.ok(profAreas.length > 0, 'Personalized profile areas must still be derived');
      assert.ok(intrAreas.length > 0, 'Personalized interest areas must still be derived');
      assert.ok(mixedAreas.length > 0, 'Personalized mixed areas must still be derived');
    } finally {
      setSessionMode('personalized');
    }
  });

  await t.test('2. PersonalizationEngine strips profile, memories, stats, goals and vision educationLevel when unpersonalized', () => {
    try {
      setSessionMode('non_personalized');
      const layers = PersonalizationEngine.buildPersonalizationLayers({
        userId: 'usr_stage5_test',
        profile: SAMPLE_PROFILE,
        memories: SAMPLE_MEMORIES,
        goals: SAMPLE_GOALS,
        mistakes: SAMPLE_MISTAKES,
        mode: 'help'
      });

      assert.equal(layers.userFacts.name, '');
      assert.equal(layers.userFacts.schoolField, '');
      assert.equal(layers.userFacts.grade, '');
      assert.deepEqual(layers.userFacts.allSubjects, []);
      assert.deepEqual(layers.userFacts.interests, []);
      assert.deepEqual(layers.userFacts.goals, []);
      assert.deepEqual(layers.learningPatterns.activeGoals, []);
      assert.deepEqual(layers.learningPatterns.unresolvedMistakes, []);
      assert.equal(layers.learningPatterns.totalStudyMinutes, 0);
      assert.equal(layers.learningPatterns.completedQuizzesCount, 0);

      const sysPrompt = PersonalizationEngine.buildSystemPrompt({
        userId: 'usr_stage5_test',
        profile: SAMPLE_PROFILE,
        memories: SAMPLE_MEMORIES,
        goals: SAMPLE_GOALS,
        mistakes: SAMPLE_MISTAKES,
        mode: 'help'
      });
      assert.ok(!sysPrompt.includes('Zosia'), 'System prompt must not leak user preferredName');
      assert.ok(!sysPrompt.includes('Informatyka i Robotyka'), 'System prompt must not leak schoolField');
      assert.ok(!sysPrompt.includes('fotografii analogowej'), 'System prompt must not leak user memories');
      assert.ok(!sysPrompt.includes('budowa dronów'), 'System prompt must not leak custom interests');

      const priority = PersonalizationEngine.resolveDynamicLearningPriority(
        SAMPLE_PROFILE,
        undefined,
        SAMPLE_GOALS,
        SAMPLE_MISTAKES
      );
      assert.equal(priority, 'Wszechstronny rozwój edukacyjny i rozwiązywanie bieżących wyzwań');

      const visionPrompt = PersonalizationEngine.buildVisionAnalysisPrompt('Sprawdź zadanie', SAMPLE_PROFILE);
      assert.ok(visionPrompt.includes('Poziom uniwersalny'), 'Vision prompt must use universal level in Non-Personalized Mode');

      setSessionMode('personalized');
      const personalizedPrompt = PersonalizationEngine.buildSystemPrompt({
        userId: 'usr_stage5_test',
        profile: SAMPLE_PROFILE,
        memories: SAMPLE_MEMORIES,
        goals: SAMPLE_GOALS,
        mistakes: SAMPLE_MISTAKES,
        mode: 'help'
      });
      assert.ok(personalizedPrompt.includes('Zosia'), 'Personalized prompt must preserve user preferredName');
      assert.ok(personalizedPrompt.includes('Informatyka i Robotyka'), 'Personalized prompt must preserve schoolField');
      assert.ok(personalizedPrompt.includes('fotografii analogowej'), 'Personalized prompt must preserve user memories');

      const personalizedVision = PersonalizationEngine.buildVisionAnalysisPrompt('Sprawdź zadanie', SAMPLE_PROFILE);
      assert.ok(!personalizedVision.includes('Poziom uniwersalny'), 'Personalized vision prompt should preserve educationLevel');
    } finally {
      setSessionMode('personalized');
    }
  });

  await t.test('3. aiService Help flows neutralize userProfile and mark API requests transient in Non-Personalized Mode', async () => {
    try {
      setSessionMode('non_personalized');
      const guide = await aiService.getGuide('Jak obliczyć deltę w równaniu kwadratowym', SAMPLE_PROFILE, 'nauka');
      assert.ok(
        (guide.description || '').includes('poziom ogólny'),
        'Offline/fallback educational guide description must use poziom ogólny in Non-Personalized Mode'
      );
      assert.ok(
        !(guide.description || '').includes('high_school'),
        'Guide description must not leak profile educationLevel in Non-Personalized Mode'
      );
    } finally {
      setSessionMode('personalized');
    }

    assert.ok(
      aiSrc.includes('if (nonPersonalized) {\n      userProfile = undefined;\n    }') &&
        aiSrc.includes('transient: nonPersonalized') &&
        aiSrc.includes('userProfile: effectiveUserProfile'),
      'aiService must clear userProfile and mark Help requests transient in Non-Personalized Mode'
    );
  });

  await t.test('4. HelpView, SupportView and backend /api/help/* endpoints strip profile context in Non-Personalized Mode', () => {
    assert.ok(
      helpSrc.includes("aiService.deepenGuideStep(\n        step,\n        activeGuide.title,\n        isLockedByMode ? undefined : profile,") &&
        helpSrc.includes("aiService.deepenAssistanceCard(\n        cardPayload,\n        activeGuide.title,\n        isLockedByMode ? undefined : profile,") &&
        helpSrc.includes("tGender('mógł', 'mogła', isLockedByMode ? undefined : profile?.addressForm, 'można było')") &&
        helpSrc.includes("tGender('ukończyłeś lub przeglądałeś', 'ukończyłaś lub przeglądałaś', isLockedByMode ? undefined : profile?.addressForm, 'ukończono lub przeglądano')"),
      'HelpView must neutralize profile references and gendered copy when isLockedByMode is true'
    );

    assert.ok(
      supportSrc.includes("const currentUserId = isLockedByMode ? 'non_personalized_ephemeral' : (profile?.id || 'guest');") &&
        supportSrc.includes("tGender('mógł', 'mogła', isLockedByMode ? undefined : profile?.addressForm, 'można było')") &&
        supportSrc.includes("isLockedByMode ? 'diagnozowano' : tGender('diagnozowałeś', 'diagnozowałaś', profile?.addressForm, 'diagnozowano')"),
      'SupportView must use non_personalized_ephemeral user scope and neutral copy when isLockedByMode is true'
    );

    assert.ok(
      pluginSrc.includes('const isTransientHelp = isTransientHeader || body?.transient === true;') &&
        pluginSrc.includes('const effectiveProfile = isTransientHelp ? undefined : userProfile;') &&
        pluginSrc.includes('const userProfileCtx = isTransientHelp ? \'\' : formatUserProfileForContext(userProfile);') &&
        pluginSrc.includes('Udostępnianie instrukcji wymaga personalizacji profilu.'),
      'viteKerykioPlugin.ts must ignore userProfile across /api/help/* and block /api/help/share when transient'
    );
  });
});
