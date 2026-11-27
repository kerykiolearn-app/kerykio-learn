import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSafeDate, formatDate, formatDateShort } from '../src/utils/dateUtils.ts';
import {
  detectNameGender,
  checkAddressFormConsistency,
  tGender,
  getFutureGoalQuestion,
  getEducationFieldMeta
} from '../src/utils/grammarUtils.ts';
import { memoryService } from '../src/services/memoryService.ts';
import { profileService } from '../src/services/profileService.ts';

test('Etap 14 — Date & Timezone: DD.MM.YYYY Polish format parsing without V8 US-swap bug', () => {
  // 12.10.2026 must be October 12, 2026 (Day: 12, Month: 10/October, Year: 2026)
  // In the old bug, V8 parsed 12.10.2026 as MM.DD.YYYY (December 10, 2026)
  const d1 = parseSafeDate('12.10.2026');
  assert.ok(d1, 'Date should be successfully parsed');
  assert.equal(d1?.getFullYear(), 2026, 'Year must be 2026');
  assert.equal(d1?.getMonth(), 9, 'Month must be October (0-indexed 9)');
  assert.equal(d1?.getDate(), 12, 'Day must be 12');

  // Verify DD/MM/YYYY
  const d2 = parseSafeDate('05/03/2026');
  assert.equal(d2?.getFullYear(), 2026);
  assert.equal(d2?.getMonth(), 2, 'Month must be March (0-indexed 2)');
  assert.equal(d2?.getDate(), 5);

  // Verify ISO YYYY-MM-DD
  const d3 = parseSafeDate('2026-10-12');
  assert.equal(d3?.getFullYear(), 2026);
  assert.equal(d3?.getMonth(), 9);
  assert.equal(d3?.getDate(), 12);

  // Formatting output
  const formatted = formatDate('12.10.2026');
  assert.ok(formatted.includes('października') || formatted.includes('12.10.2026'), `Formatted should be valid: ${formatted}`);
});

test('Etap 14 — Grammar & Name Gender Heuristics with Polish Exceptions', () => {
  // Standard female names
  assert.equal(detectNameGender('Anna'), 'female');
  assert.equal(detectNameGender('Katarzyna'), 'female');
  assert.equal(detectNameGender('Zofia'), 'female');

  // Standard male names
  assert.equal(detectNameGender('Piotr'), 'male');
  assert.equal(detectNameGender('Tomasz'), 'male');
  assert.equal(detectNameGender('Michał'), 'male');

  // Male exceptions ending in 'a'
  assert.equal(detectNameGender('Kuba'), 'male', 'Kuba should be recognized as male');
  assert.equal(detectNameGender('Barnaba'), 'male', 'Barnaba should be recognized as male');
  assert.equal(detectNameGender('Kosma'), 'male', 'Kosma should be recognized as male');

  // Female exceptions not ending in 'a'
  assert.equal(detectNameGender('Nel'), 'female', 'Nel should be recognized as female');
  assert.equal(detectNameGender('Ines'), 'female', 'Ines should be recognized as female');
  assert.equal(detectNameGender('Carmen'), 'female', 'Carmen should be recognized as female');
});

test('Etap 14 — Address Form Consistency Check & Non-blocking Warning', () => {
  // Matching cases
  const matchMale = checkAddressFormConsistency('Piotr', 'male');
  assert.equal(matchMale.isConsistent, true);
  assert.equal(matchMale.warningMessage, undefined);

  const matchFemale = checkAddressFormConsistency('Anna', 'female');
  assert.equal(matchFemale.isConsistent, true);
  assert.equal(matchFemale.warningMessage, undefined);

  const matchKuba = checkAddressFormConsistency('Kuba', 'male');
  assert.equal(matchKuba.isConsistent, true);

  // Mismatch cases
  const mismatchPiotrFemale = checkAddressFormConsistency('Piotr', 'female');
  assert.equal(mismatchPiotrFemale.isConsistent, false);
  assert.ok(mismatchPiotrFemale.warningMessage?.includes('może nie odpowiadać'));

  const mismatchAnnaMale = checkAddressFormConsistency('Anna', 'male');
  assert.equal(mismatchAnnaMale.isConsistent, false);
  assert.ok(mismatchAnnaMale.warningMessage?.includes('może nie odpowiadać'));

  // Unknown / unisex name
  const alexMale = checkAddressFormConsistency('Alex', 'male');
  assert.equal(alexMale.isConsistent, true, 'Unisex names should not trigger warning');
});

test('Etap 14 — Gender-Inflected Texts across the Application', () => {
  // Question inflection
  assert.equal(
    getFutureGoalQuestion('male'),
    'Co chciałbyś robić w przyszłości?'
  );
  assert.equal(
    getFutureGoalQuestion('female'),
    'Co chciałabyś robić w przyszłości?'
  );

  // Adjective / past tense inflection helper: tGender(maleForm, femaleForm, addressForm)
  assert.equal(tGender('gotowy', 'gotowa', 'male'), 'gotowy');
  assert.equal(tGender('gotowy', 'gotowa', 'female'), 'gotowa');

  assert.equal(tGender('zrobiłeś', 'zrobiłaś', 'male'), 'zrobiłeś');
  assert.equal(tGender('zrobiłeś', 'zrobiłaś', 'female'), 'zrobiłaś');
});

test('Etap 14 — Memory Service Intent Detection & Categorization', async () => {
  // Goals trigger
  const goalItem = await memoryService.detectAndSaveMemoryIntent('Zapamiętaj, że zdaję maturę z chemii');
  assert.ok(goalItem, 'Goal memory should be detected and saved');
  assert.equal(goalItem?.category, 'goals');
  assert.ok(goalItem?.createdAt, 'Should contain createdAt timestamp');
  assert.ok(new Date(goalItem!.createdAt).toISOString(), 'createdAt must be valid ISO 8601');

  // Learning style trigger
  const styleItem = await memoryService.detectAndSaveMemoryIntent('Pamiętaj: jestem wzrokowcem i wolę schematy');
  assert.ok(styleItem, 'Style memory should be detected');
  assert.equal(styleItem?.category, 'learning_style');

  // Education trigger
  const eduItem = await memoryService.detectAndSaveMemoryIntent('Zapisz, że studiuję informatykę na Politechnice');
  assert.ok(eduItem, 'Education memory should be detected');
  assert.equal(eduItem?.category, 'education');

  // Cleanup test memories
  if (goalItem) await memoryService.deleteMemory(goalItem.id);
  if (styleItem) await memoryService.deleteMemory(styleItem.id);
  if (eduItem) await memoryService.deleteMemory(eduItem.id);
});

test('Etap 14 — Single Source of Truth: Profile addressForm & synchronization', async () => {
  const current = profileService.getProfile();
  
  await profileService.updateProfile({
    preferredName: 'Aleksandra',
    addressForm: 'female',
    gender: 'female',
    subjects: ['Fizyka', 'Astronomia', 'Matematyka'],
    interests: ['Kosmologia', 'Programowanie kwantowe']
  });

  const updated = profileService.getProfile();
  assert.equal(updated.preferredName, 'Aleksandra');
  assert.equal(updated.addressForm, 'female');
  assert.equal(updated.gender, 'female');
  assert.deepEqual(updated.subjects, ['Fizyka', 'Astronomia', 'Matematyka']);
  assert.deepEqual(updated.interests, ['Kosmologia', 'Programowanie kwantowe']);

  // Reset back to avoid polluting other tests
  await profileService.saveProfile(current);
});
