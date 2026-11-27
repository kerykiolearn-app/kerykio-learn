import test from 'node:test';
import assert from 'node:assert/strict';
import { PersonalizationEngine } from '../src/services/personalizationEngine.ts';
import { voiceService, OFFICIAL_VOICE_PRESETS } from '../src/services/voiceService.ts';
import { subjectService } from '../src/services/subjectService.ts';
import type { UserProfile } from '../src/types/index.ts';

test('E2E User Profile Personalization & Zero-Implicit-Assumptions Test', async (t) => {
  // 1. User A: IT / Technik Programista
  await t.test('User A (IT student): Correct domain derivation and facts preservation', () => {
    const profileUserA: Partial<UserProfile> = {
      preferredName: 'Piotr',
      educationLevel: 'secondary_specific',
      schoolField: 'Technik programista',
      schoolGrade: 'Klasa 3',
      mainSubject: 'Informatyka',
      additionalSubjects: ['Programowanie', 'Matematyka'],
      customSubjects: [],
      interests: ['Technologia & AI', 'Programowanie'],
      goals: ['Zdać egzamin zawodowy INF.04'],
      ageGroup: 'teen'
    };

    const layersA = PersonalizationEngine.buildPersonalizationLayers({ profile: profileUserA });

    // USER_FACTS check
    assert.equal(layersA.userFacts.name, 'Piotr');
    assert.equal(layersA.userFacts.schoolField, 'Technik programista');
    assert.equal(layersA.userFacts.mainSubject, 'Informatyka');
    assert.deepEqual(layersA.userFacts.additionalSubjects, ['Programowanie', 'Matematyka']);
    assert.ok(layersA.userFacts.interests.includes('Programowanie'));

    // AI_DERIVED_CONTEXT check
    assert.equal(layersA.aiDerivedContext.primaryDomain, 'Informatyka i technologie cyfrowe');
    assert.ok(layersA.aiDerivedContext.recommendedAnalogyThemes.some((t) => t.includes('algorytmy')));

    // System prompt check
    const promptA = PersonalizationEngine.buildSystemPrompt({ profile: profileUserA, mode: 'tutor' });
    assert.ok(promptA.includes('Piotr'), 'Prompt must address Piotr');
    assert.ok(promptA.includes('Maya') || promptA.includes('Maja'), 'Tutor permanent name is Maya');
    assert.ok(!promptA.includes('Pedagog AI'), 'No Pedagog AI badge');
    assert.ok(promptA.includes('Technik programista'), 'Must include exact schoolField');
  });

  // 2. User B: Weterynaria / Rolnictwo (ABSOLUTELY NO IT OR MATH CONTAMINATION)
  await t.test('User B (Veterinary/Agro student): Zero IT/Math contamination, natural biological analogies', () => {
    const profileUserB: Partial<UserProfile> = {
      preferredName: 'Katarzyna',
      educationLevel: 'secondary_specific',
      schoolField: 'Technik weterynarii',
      schoolGrade: 'Klasa 2',
      mainSubject: 'Weterynaria',
      additionalSubjects: ['Biologia'],
      customSubjects: ['Agroturystyka'],
      interests: ['Biologia & Przyroda', 'Przyroda i Rolnictwo'],
      goals: ['Opanować anatomię małych zwierząt i fizjologię'],
      ageGroup: 'teen'
    };

    const layersB = PersonalizationEngine.buildPersonalizationLayers({ profile: profileUserB });

    // USER_FACTS check: NO hardcoded Math or Programming
    assert.equal(layersB.userFacts.name, 'Katarzyna');
    assert.equal(layersB.userFacts.mainSubject, 'Weterynaria', 'Main subject must be Weterynaria, NOT Matematyka');
    assert.ok(!layersB.userFacts.allSubjects.includes('Matematyka'), 'User B must NOT have Matematyka as subject');
    assert.ok(!layersB.userFacts.interests.includes('Programowanie'), 'User B must NOT have Programowanie as interest');

    // AI_DERIVED_CONTEXT check: Must be agricultural / veterinary
    assert.equal(layersB.aiDerivedContext.primaryDomain, 'Nauki przyrodnicze, weterynaria i rolnictwo');
    assert.ok(
      layersB.aiDerivedContext.recommendedAnalogyThemes.some((t) => t.includes('zwierząt') || t.includes('ekosystemy')),
      'Analogies must be tailored to animals, ecology, nature'
    );
    assert.ok(
      !layersB.aiDerivedContext.recommendedAnalogyThemes.some((t) => t.includes('algorytm') || t.includes('kod')),
      'Analogy themes must NEVER mention algorithms or code for a vet student'
    );

    // System prompt check
    const promptB = PersonalizationEngine.buildSystemPrompt({ profile: profileUserB, mode: 'tutor' });
    assert.ok(promptB.includes('Katarzyna'));
    assert.ok(promptB.includes('Maya') || promptB.includes('Maja'));
    assert.ok(promptB.includes('Nauki przyrodnicze, weterynaria i rolnictwo'));
    assert.ok(promptB.includes('Weterynaria'));
  });

  // 3. User C: Dorosły samouk / Historia sztuki
  await t.test('User C (Adult self-learner): No class/grade assumed, cultural domain', () => {
    const profileUserC: Partial<UserProfile> = {
      preferredName: 'Marek',
      age: 34,
      educationLevel: 'other', // Dorosły samouk
      schoolField: '', // Nie podano
      schoolGrade: '', // Brak klasy
      mainSubject: 'Historia sztuki',
      additionalSubjects: ['Filozofia'],
      customSubjects: [],
      interests: ['Sztuka & Grafika', 'Muzyka i dźwięk'],
      goals: ['Poznać architekturę gotyku i renesansu']
    };

    const layersC = PersonalizationEngine.buildPersonalizationLayers({ profile: profileUserC });

    assert.equal(layersC.userFacts.name, 'Marek');
    assert.equal(layersC.userFacts.age, '34 lat');
    assert.equal(layersC.userFacts.schoolField, '', 'No schoolField should be assumed');
    assert.equal(layersC.userFacts.grade, '', 'No grade should be assumed');
    assert.equal(layersC.aiDerivedContext.primaryDomain, 'Sztuka, design i kultura');
    assert.ok(layersC.aiDerivedContext.recommendedAnalogyThemes.some((t) => t.includes('kompozycja wizualna')));

    const promptC = PersonalizationEngine.buildSystemPrompt({ profile: profileUserC, mode: 'chat' });
    assert.ok(promptC.includes('34 lat'));
    assert.ok(promptC.includes('Sztuka, design i kultura'));
    assert.ok(!promptC.includes('Ogólny / Ścisły'), 'Legacy fallback Ogólny / Ścisły must be eliminated');
  });

  // 4. Voice Service: 11 female voices & singleton preview player
  await t.test('Voice Service: 11 female voices, Maja default, single-instance sample playback', () => {
    assert.equal(OFFICIAL_VOICE_PRESETS.length, 11);
    OFFICIAL_VOICE_PRESETS.forEach((vp) => {
      assert.equal(vp.gender, 'female', `Voice ${vp.id} must be female`);
    });

    const activeSettings = voiceService.getSettings();
    assert.equal(activeSettings.gender, 'female');
    assert.equal(activeSettings.presetId, 'female-01');

    // Test stopSample cancels and resets state cleanly
    voiceService.stopSample();
    assert.equal(voiceService.getActivePreviewVoiceId(), null, 'No sample playing after stopSample');
  });
});
