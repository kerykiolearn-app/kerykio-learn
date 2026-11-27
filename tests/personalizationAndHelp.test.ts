import test from 'node:test';
import assert from 'node:assert/strict';
import { PersonalizationEngine, ProfileThematicResolver } from '../src/services/personalizationEngine.ts';
import { aiService } from '../src/services/aiService.ts';
import { profileService } from '../src/services/profileService.ts';
import type { UserProfile, TutorSettings } from '../src/types/index.ts';

test('1. Custom interests and goals in UserProfile & PersonalizationEngine', () => {
  const profile: Partial<UserProfile> = {
    preferredName: 'Zuzanna',
    interests: ['Biologia & Przyroda', 'Etologia ssaków morskich'],
    customInterests: ['Etologia ssaków morskich', 'Ochrona koralowców'],
    goals: ['Zrozumienie trudnych tematów', 'Opanowanie anatomii porównawczej kręgowców'],
    tutorSettings: {
      tutorName: 'Maya',
      subject: 'Biologia',
      subjects: ['Biologia', 'Zoologia', 'Ekologia', 'Weterynaria'],
      leadingSubjects: ['Biologia', 'Zoologia', 'Ekologia', 'Weterynaria'],
      learningGoal: 'Opanowanie anatomii porównawczej kręgowców',
      learningGoals: [
        'Opanowanie anatomii porównawczej kręgowców',
        'Zrozumienie fizjologii ssaków morskich',
        'Przygotowanie do olimpiady biologicznej'
      ],
      knowledgeLevel: 'secondary',
      teachingStyle: 'auto',
      errorCategorization: 'auto',
      learningPace: 'auto',
      difficultyLevel: 'auto',
      questioningMethod: 'guiding_socratic',
      examplesCount: 'moderate',
      errorCorrectionMethod: 'auto',
      interactiveMode: 'explanation_and_exercise',
      autoAdaptation: true
    }
  };

  const layers = PersonalizationEngine.buildPersonalizationLayers({ profile });
  assert.ok(layers.userFacts.interests.includes('Etologia ssaków morskich'));
  assert.ok(layers.userFacts.goals.includes('Opanowanie anatomii porównawczej kręgowców'));

  const tutorPrompt = PersonalizationEngine.buildSystemPrompt({
    profile,
    mode: 'tutor',
    tutorSettings: profile.tutorSettings
  });

  // Maya should receive all active goals, not just one
  assert.ok(tutorPrompt.includes('Opanowanie anatomii porównawczej kręgowców'));
  assert.ok(tutorPrompt.includes('Zrozumienie fizjologii ssaków morskich'));
  assert.ok(tutorPrompt.includes('Przygotowanie do olimpiady biologicznej'));
  assert.ok(tutorPrompt.includes('Aktywne cele nauki z Mają'));
});

test('2. ProfileThematicResolver includes custom interests and custom goals', () => {
  const profile: Partial<UserProfile> = {
    preferredName: 'Karol',
    interests: ['Robotyka autonomiczna'],
    customInterests: ['Robotyka autonomiczna'],
    goals: ['Budowa łazika marsjańskiego'],
    subjects: ['Fizyka', 'Informatyka']
  };

  const areas = ProfileThematicResolver.deriveProfileThematicAreas(profile);
  
  // Custom interest must be in thematic areas
  const interestArea = areas.find((a) => a.name === 'Robotyka autonomiczna');
  assert.ok(interestArea, 'Custom interest should appear in ProfileThematicResolver');

  // Custom goal must be in thematic areas
  const goalArea = areas.find((a) => a.name === 'Budowa łazika marsjańskiego');
  assert.ok(goalArea, 'Custom goal should appear in ProfileThematicResolver');
});

test('3. Help guide distinguishes Educational vs Procedural response types', async () => {
  // Test educational query
  const eduGuide = await aiService.getGuide('Present Continuous budowa i zastosowanie');
  assert.equal(eduGuide.guideType, 'educational');
  assert.ok(eduGuide.educationalContent, 'Educational guide should contain educationalContent');
  assert.ok(eduGuide.educationalContent.whatIsIt.length > 0);
  assert.ok(eduGuide.educationalContent.howItWorks.length > 0);
  assert.ok(eduGuide.educationalContent.whyItWorks.length > 0);
  assert.ok(eduGuide.educationalContent.keyRules.length > 0);
  assert.ok(eduGuide.educationalContent.examples.length > 0);
  assert.ok(eduGuide.educationalContent.solutionSteps.length > 0);
  assert.ok(eduGuide.educationalContent.commonMistakes.length > 0);
  assert.ok(eduGuide.educationalContent.summary.length > 0);
  // Educational steps should NOT have procedural "Gdzie wejść" or "Co kliknąć"
  eduGuide.steps.forEach((s) => {
    assert.equal(s.location, undefined);
    assert.equal(s.action, undefined);
  });

  // Test procedural query
  const procGuide = await aiService.getGuide('Jak połączyć słuchawki bluetooth z telefonem');
  assert.equal(procGuide.guideType, 'procedural');
  assert.ok(procGuide.steps.length > 0);
  // Procedural steps must have location and action
  assert.ok(procGuide.steps[0].location);
  assert.ok(procGuide.steps[0].action);
});

test('4. ProfileService.updateProfile updates partial data and notifies listeners', async () => {
  let notified = false;
  const unsub = profileService.subscribe(() => {
    notified = true;
  });

  const res = await profileService.updateProfile({
    customInterests: ['Astronomia obserwacyjna'],
    leadingSubjects: ['Fizyka', 'Astrofizyka', 'Matematyka', 'Chemia kosmiczna']
  });

  assert.equal(res.success, true);
  assert.ok(profileService.getProfile().customInterests?.includes('Astronomia obserwacyjna'));
  assert.equal(profileService.getProfile().leadingSubjects?.length, 4);
  assert.ok(notified);

  unsub();
});
