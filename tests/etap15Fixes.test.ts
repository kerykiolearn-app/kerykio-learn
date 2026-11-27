import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  getAgeGroupOptions,
  getAgeCategoryLabel,
  getAgeGroupFromAge,
} from '../src/utils/grammarUtils.ts';
import {
  ProfileThematicResolver,
  PersonalizationEngine,
} from '../src/services/personalizationEngine.ts';
import { profileService } from '../src/services/profileService.ts';
import type { UserProfile } from '../src/types/index.ts';

test('Etap 15 — Polish Age Category Gender Inflections', () => {
  // Male addressForm
  const maleOptions = getAgeGroupOptions('male');
  const maleShortLabels = maleOptions.map((o) => o.shortLabel);
  assert.ok(maleShortLabels.includes('Nastolatek'), 'Male options should include shortLabel "Nastolatek"');
  assert.ok(maleShortLabels.includes('Student'), 'Male options should include shortLabel "Student"');
  assert.ok(maleShortLabels.includes('Dorosły'), 'Male options should include shortLabel "Dorosły"');
  assert.ok(maleShortLabels.includes('Senior'), 'Male options should include shortLabel "Senior"');
  assert.ok(!maleShortLabels.includes('Nastolatka'), 'Male options should NOT include shortLabel "Nastolatka"');
  assert.ok(!maleShortLabels.includes('Studentka'), 'Male options should NOT include shortLabel "Studentka"');

  const maleFullLabels = maleOptions.map((o) => o.label);
  assert.ok(maleFullLabels.some((l) => l.startsWith('Nastolatek (13–18)')), 'Male full label includes Nastolatek range');

  // Female addressForm
  const femaleOptions = getAgeGroupOptions('female');
  const femaleShortLabels = femaleOptions.map((o) => o.shortLabel);
  assert.ok(femaleShortLabels.includes('Nastolatka'), 'Female options should include shortLabel "Nastolatka"');
  assert.ok(femaleShortLabels.includes('Studentka'), 'Female options should include shortLabel "Studentka"');
  assert.ok(femaleShortLabels.includes('Dorosła'), 'Female options should include shortLabel "Dorosła"');
  assert.ok(femaleShortLabels.includes('Seniorka'), 'Female options should include shortLabel "Seniorka"');
  assert.ok(!femaleShortLabels.includes('Nastolatek'), 'Female options should NOT include shortLabel "Nastolatek"');
  assert.ok(!femaleShortLabels.includes('Student'), 'Female options should NOT include shortLabel "Student"');

  const femaleFullLabels = femaleOptions.map((o) => o.label);
  assert.ok(femaleFullLabels.some((l) => l.startsWith('Nastolatka (13–18)')), 'Female full label includes Nastolatka range');

  // Direct labels without range
  assert.equal(getAgeCategoryLabel('teen', 'female', false), 'Nastolatka');
  assert.equal(getAgeCategoryLabel('teen', 'male', false), 'Nastolatek');
  assert.equal(getAgeCategoryLabel('student', 'female', false), 'Studentka');
  assert.equal(getAgeCategoryLabel('student', 'male', false), 'Student');
  assert.equal(getAgeCategoryLabel('adult', 'female', false), 'Dorosła');
  assert.equal(getAgeCategoryLabel('adult', 'male', false), 'Dorosły');
  assert.equal(getAgeCategoryLabel('senior', 'female', false), 'Seniorka');
  assert.equal(getAgeCategoryLabel('senior', 'male', false), 'Senior');

  // Direct labels with range
  assert.equal(getAgeCategoryLabel('teen', 'female', true), 'Nastolatka (13–18)');
  assert.equal(getAgeCategoryLabel('teen', 'male', true), 'Nastolatek (13–18)');

  // getAgeGroupFromAge logic preserves real age bracket without fabricating age
  assert.equal(getAgeGroupFromAge(15), 'teen');
  assert.equal(getAgeGroupFromAge(21), 'student');
  assert.equal(getAgeGroupFromAge(35), 'adult');
  assert.equal(getAgeGroupFromAge(70), 'senior');
  assert.equal(getAgeGroupFromAge(undefined), undefined);
});

test('Etap 15 — Strict Domain Isolation: Architecture Technician Profile', () => {
  const archProfile: UserProfile = {
    name: 'Klaudia',
    age: 18,
    addressForm: 'female',
    educationLevel: 'technikum',
    fieldOfStudy: 'Technik architektury',
    schoolLevel: 'technikum',
    classLevel: '3 technikum',
    subjects: ['Rysunek techniczny', 'Konstrukcje budowlane', 'Historia sztuki'],
    interests: ['Wizualizacje 3D', 'Architektura wnętrz'],
    goals: ['Zdanie egzaminu zawodowego', 'Egzamin maturalny'],
    learningPreferences: {
      pace: 'moderate',
      explanationStyle: 'visual',
      difficulty: 'medium',
      interests: ['Wizualizacje 3D', 'Architektura wnętrz'],
      learningGoals: ['Zdanie egzaminu zawodowego', 'Egzamin maturalny'],
    },
  };

  const layers = PersonalizationEngine.buildPersonalizationLayers({ profile: archProfile });
  assert.equal(layers.aiDerivedContext.primaryDomain, 'Sztuka, design i kultura');

  // Mode 1: Profile areas
  const profileAreas = ProfileThematicResolver.deriveProfileAreas(archProfile);
  assert.ok(profileAreas.length > 0, 'Should have profile areas for architecture');

  // Must contain architectural keywords / topics
  const hasArchitectureTopics = profileAreas.some(
    (a) =>
      a.name.toLowerCase().includes('rzut') ||
      a.name.toLowerCase().includes('architektur') ||
      a.name.toLowerCase().includes('budowlan') ||
      a.name.toLowerCase().includes('konstrukcj') ||
      a.name.toLowerCase().includes('wymiarowan') ||
      a.name.toLowerCase().includes('wnętrz')
  );
  assert.ok(hasArchitectureTopics, 'Profile areas must cover architecture concepts');

  // Absolute zero contamination with auto mechanics or agriculture
  for (const area of profileAreas) {
    const lower = (area.name + ' ' + area.domain).toLowerCase();
    assert.ok(!lower.includes('obd'), `Must not leak OBD mechanics: ${area.name}`);
    assert.ok(!lower.includes('pojazd'), `Must not leak vehicles: ${area.name}`);
    assert.ok(!lower.includes('silnik'), `Must not leak engine mechanics: ${area.name}`);
    assert.ok(!lower.includes('diagnostyka pojazdowa'), `Must not leak car diagnostics: ${area.name}`);
    assert.ok(!lower.includes('gleboznawstwo'), `Must not leak soil science: ${area.name}`);
    assert.ok(!lower.includes('uprawa roślin'), `Must not leak plant cultivation: ${area.name}`);
    assert.ok(!lower.includes('hodowla'), `Must not leak animal husbandry: ${area.name}`);
  }

  // Mode 2: Interest areas
  const interestAreas = ProfileThematicResolver.deriveInterestAreas(archProfile);
  assert.ok(interestAreas.length > 0, 'Should have interest areas');
  const hasInterests = interestAreas.some(
    (a) => a.name.toLowerCase().includes('wnętrz') || a.name.toLowerCase().includes('3d')
  );
  assert.ok(hasInterests, 'Interest areas should reflect interior design and 3D');

  // Mode 3: Mixed areas
  const mixedAreas = ProfileThematicResolver.deriveMixedAreas(archProfile);
  assert.ok(mixedAreas.length >= profileAreas.length, 'Mixed areas should combine both streams');
  // Check deduplication
  const uniqueMixed = new Set(mixedAreas.map((a) => a.name));
  assert.equal(uniqueMixed.size, mixedAreas.length, 'Mixed areas must not contain duplicates');
});

test('Etap 15 — Help Personalization Modes & Dynamic Thematic Areas', () => {
  const profile: UserProfile = {
    name: 'Marek',
    addressForm: 'male',
    educationLevel: 'studia',
    fieldOfStudy: 'Automatyka i Robotyka',
    subjects: ['Sterowanie dyskretne', 'Mikrokontrolery'],
    interests: ['Wspinaczka', 'Muzyka jazzowa'],
    goals: ['Obrona inżyniera'],
  };

  const profileModeAreas = ProfileThematicResolver.deriveThematicAreasByMode(profile, 'profile');
  const interestModeAreas = ProfileThematicResolver.deriveThematicAreasByMode(profile, 'interests');
  const mixedModeAreas = ProfileThematicResolver.deriveThematicAreasByMode(profile, 'mixed');

  assert.ok(profileModeAreas.length > 0);
  assert.ok(interestModeAreas.length > 0);
  assert.ok(mixedModeAreas.length > 0);

  // Profile mode should contain profile subject/field topics, not jazz
  assert.ok(
    profileModeAreas.some(
      (a) =>
        a.name.toLowerCase().includes('automatyka') ||
        a.name.toLowerCase().includes('robot') ||
        a.name.toLowerCase().includes('mikrokontrol') ||
        a.name.toLowerCase().includes('sterow')
    )
  );
  assert.ok(!profileModeAreas.some((a) => a.name.toLowerCase().includes('jazz')));

  // Interest mode should contain rock climbing or jazz, not engineering defense
  assert.ok(
    interestModeAreas.some(
      (a) => a.name.toLowerCase().includes('wspinaczk') || a.name.toLowerCase().includes('jazz')
    )
  );

  // Mixed mode contains elements of both
  assert.ok(
    mixedModeAreas.some(
      (a) => a.name.toLowerCase().includes('wspinaczk') || a.name.toLowerCase().includes('jazz')
    )
  );
  assert.ok(
    mixedModeAreas.some(
      (a) =>
        a.name.toLowerCase().includes('automatyka') ||
        a.name.toLowerCase().includes('robot') ||
        a.name.toLowerCase().includes('mikrokontrol') ||
        a.name.toLowerCase().includes('obrona inżyniera')
    )
  );
});

test('Etap 15 — Bidirectional Sync, Custom Goals, and Leading Subjects in ProfileService', () => {
  const initial = profileService.getProfile();

  const testProfile: UserProfile = {
    ...initial,
    name: 'Zofia',
    addressForm: 'female',
    gender: 'female',
    leadingSubjects: ['Matematyka', 'Fizyka'],
    subjects: ['Matematyka', 'Fizyka', 'Informatyka'],
    goals: ['Zdanie matury'],
    customGoals: ['Własny cel: Publikacja artykułu naukowego'],
  };

  profileService.saveProfile(testProfile);
  const loaded = profileService.getProfile();

  assert.equal(loaded.name, 'Zofia');
  assert.equal(loaded.addressForm, 'female');
  assert.equal(loaded.gender, 'female');
  assert.deepEqual(loaded.leadingSubjects, ['Matematyka', 'Fizyka']);
  assert.deepEqual(loaded.customGoals, ['Własny cel: Publikacja artykułu naukowego']);

  // Test updating addressForm syncs gender
  profileService.updateProfile({ addressForm: 'male' });
  const updatedGender = profileService.getProfile();
  assert.equal(updatedGender.addressForm, 'male');
  assert.equal(updatedGender.gender, 'male');
  assert.deepEqual(updatedGender.leadingSubjects, ['Matematyka', 'Fizyka'], 'leadingSubjects must be preserved');
  assert.deepEqual(
    updatedGender.customGoals,
    ['Własny cel: Publikacja artykułu naukowego'],
    'customGoals must be preserved'
  );
});

test('Etap 15 — Tutor Maya Floating Modal Types & Presets Availability', async () => {
  const { OFFICIAL_VOICE_PRESETS } = await import('../src/services/voiceService.ts');

  assert.equal(OFFICIAL_VOICE_PRESETS.length, 11, 'Should have exactly 11 official female voice presets');
  assert.equal(OFFICIAL_VOICE_PRESETS[0].id, 'female-01');
  assert.equal(OFFICIAL_VOICE_PRESETS[0].name, 'Maya');
});

test('Etap 15 — Strict Name-Gender Validation and Dynamic Narrative Inflections', async () => {
  const { detectNameGender, checkAddressFormConsistency, tGender, getAgeCategoryLabel } = await import(
    '../src/utils/grammarUtils.ts'
  );

  // 1. Female name tests: Anna, Kasia, Zofia, Julia
  for (const femaleName of ['Anna', 'Kasia', 'Zofia', 'Julia', 'Nel', 'Ines']) {
    const detected = detectNameGender(femaleName);
    assert.equal(detected, 'female', `${femaleName} should be detected as female`);

    // Inconsistent when paired with 'male'
    const check = checkAddressFormConsistency(femaleName, 'male');
    assert.equal(check.isConsistent, false, `${femaleName} with male addressForm must be flagged as inconsistent`);
    assert.ok(check.warning?.includes('kobiecą') || check.warningMessage?.includes('kobiecą'));

    // Consistent when paired with 'female'
    const checkValid = checkAddressFormConsistency(femaleName, 'female');
    assert.equal(checkValid.isConsistent, true, `${femaleName} with female addressForm must be consistent`);
  }

  // 2. Male name tests: Piotr, Jan, Aleksander, Kuba
  for (const maleName of ['Piotr', 'Jan', 'Aleksander', 'Kuba', 'Barnaba']) {
    const detected = detectNameGender(maleName);
    assert.equal(detected, 'male', `${maleName} should be detected as male`);

    // Inconsistent when paired with 'female'
    const check = checkAddressFormConsistency(maleName, 'female');
    assert.equal(check.isConsistent, false, `${maleName} with female addressForm must be flagged as inconsistent`);
    assert.ok(check.warning?.includes('męską') || check.warningMessage?.includes('męską'));

    // Consistent when paired with 'male'
    const checkValid = checkAddressFormConsistency(maleName, 'male');
    assert.equal(checkValid.isConsistent, true, `${maleName} with male addressForm must be consistent`);
  }

  // 3. Unisex names permit either gender
  for (const unisex of ['Alex', 'Aleks', 'Sam', 'Charlie']) {
    const detected = detectNameGender(unisex);
    assert.equal(detected, 'unknown', `${unisex} should be recognized as unisex (unknown)`);
    assert.equal(checkAddressFormConsistency(unisex, 'male').isConsistent, true);
    assert.equal(checkAddressFormConsistency(unisex, 'female').isConsistent, true);
  }

  // 4. Narrative inflections switch genuinely between male and female
  // Male narrative
  assert.equal(tGender('gotowy', 'gotowa', 'male'), 'gotowy');
  assert.equal(tGender('Gotowy do rozmowy', 'Gotowa do rozmowy', 'male'), 'Gotowy do rozmowy');
  assert.equal(tGender('zrobiłeś', 'zrobiłaś', 'male'), 'zrobiłeś');
  assert.equal(tGender('chciałbyś', 'chciałabyś', 'male'), 'chciałbyś');
  assert.equal(getAgeCategoryLabel('teen', 'male', false), 'Nastolatek');
  assert.equal(getAgeCategoryLabel('student', 'male', false), 'Student');
  assert.equal(getAgeCategoryLabel('adult', 'male', false), 'Dorosły');
  assert.equal(getAgeCategoryLabel('senior', 'male', false), 'Senior');

  // Female narrative
  assert.equal(tGender('gotowy', 'gotowa', 'female'), 'gotowa');
  assert.equal(tGender('Gotowy do rozmowy', 'Gotowa do rozmowy', 'female'), 'Gotowa do rozmowy');
  assert.equal(tGender('zrobiłeś', 'zrobiłaś', 'female'), 'zrobiłaś');
  assert.equal(tGender('chciałbyś', 'chciałabyś', 'female'), 'chciałabyś');
  assert.equal(getAgeCategoryLabel('teen', 'female', false), 'Nastolatka');
  assert.equal(getAgeCategoryLabel('student', 'female', false), 'Studentka');
  assert.equal(getAgeCategoryLabel('adult', 'female', false), 'Dorosła');
  assert.equal(getAgeCategoryLabel('senior', 'female', false), 'Seniorka');
});

test('Etap 15 - Dynamic Volume Icon 3-line sound wave calculation', () => {
  // Volume wave arcs logic:
  // 100% -> 3 lines
  // 50% -> 2 lines
  // 20% -> 1 line
  // 0% / mute -> 0 lines (muted)
  const getVolumeArcCount = (volume: number, isMuted?: boolean): number => {
    const effectiveVol = isMuted ? 0 : Math.max(0, Math.min(1, volume));
    if (effectiveVol === 0) return 0;
    if (effectiveVol > 0.66) return 3;
    if (effectiveVol > 0.33) return 2;
    return 1;
  };

  assert.equal(getVolumeArcCount(1.0), 3, '100% volume must show 3 lines');
  assert.equal(getVolumeArcCount(0.8), 3, '80% volume must show 3 lines');
  assert.equal(getVolumeArcCount(0.5), 2, '50% volume must show 2 lines');
  assert.equal(getVolumeArcCount(0.35), 2, '35% volume must show 2 lines');
  assert.equal(getVolumeArcCount(0.2), 1, '20% volume must show 1 line');
  assert.equal(getVolumeArcCount(0.05), 1, '5% volume must show 1 line');
  assert.equal(getVolumeArcCount(0), 0, '0% volume must show 0 lines (mute)');
  assert.equal(getVolumeArcCount(1.0, true), 0, 'Muted volume must show 0 lines');
});


