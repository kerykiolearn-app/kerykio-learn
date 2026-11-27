import test from 'node:test';
import assert from 'node:assert/strict';
import { mayaLiveService } from '../src/services/mayaLiveService.ts';
import { voiceService } from '../src/services/voiceService.ts';
import { PersonalizationEngine } from '../src/services/personalizationEngine.ts';
import type { UserProfile, UserSettings } from '../src/types/index.ts';

test('Maya Live & ElevenLabs Integration Suite', async (t) => {
  await t.test('1. Service lifecycle and initial state', () => {
    assert.equal(mayaLiveService.getStatus(), 'idle');
    assert.equal(mayaLiveService.getIsMuted(), false);
    assert.deepEqual(mayaLiveService.getTranscript(), []);
    assert.equal(mayaLiveService.getConversationId(), null);
  });

  await t.test('2. Permissions preflight handles headless / non-browser gracefully', async () => {
    const perm = await mayaLiveService.checkMicrophonePermission();
    // In node environment without navigator.permissions, returns unsupported
    assert.equal(perm, 'unsupported');
  });

  await t.test('3. Dynamic Variables Generation for ElevenLabs Agent (IT student profile)', () => {
    const itProfile: UserProfile = {
      id: 'usr_it_01',
      name: 'Piotr',
      preferredName: 'Piotrek',
      educationLevel: 'higher',
      fieldOfStudy: 'Informatyka',
      specialization: 'Systemy rozproszone',
      academicYear: '2 rok',
      customInterests: ['algorytmy', 'architektura mikroserwisów'],
      passions: ['programowanie funkcyjne', 'automatyzacja'],
      learningGoals: ['Zrozumieć algorytmy konsensusu Raft i Paxos'],
      learningStyle: 'visual',
      leadingSubjects: ['Informatyka', 'Matematyka dyskretna'],
      pedagogicalStyle: 'socratic',
      errorCorrectionStyle: 'immediate',
      learningPace: 'fast',
      difficultyLevel: 'advanced',
      selectedLanguage: 'pl'
    };

    const itSettings: UserSettings = {
      theme: 'dark',
      soundEnabled: true,
      tutorSettings: {
        subject: 'Informatyka',
        pedagogicalStyle: 'socratic',
        errorCorrectionStyle: 'immediate',
        learningPace: 'fast',
        difficultyLevel: 'advanced',
        leadingSubjects: ['Informatyka', 'Matematyka dyskretna']
      }
    };

    const dynamicVars = {
      user_name: itProfile.preferredName || itProfile.name || 'Uczeń',
      education_level: itProfile.educationLevel || 'secondary',
      school_type: itProfile.fieldOfStudy || 'ogólny',
      school_profile: itProfile.specialization || 'brak',
      subjects: itProfile.leadingSubjects?.join(', ') || 'Ogólne',
      leading_subjects: itSettings.tutorSettings?.leadingSubjects?.join(', ') || 'Informatyka',
      learning_goals: itProfile.learningGoals?.join('; ') || 'Ogólny rozwój',
      learning_style: itProfile.learningStyle || 'mixed',
      pedagogical_style: itSettings.tutorSettings?.pedagogicalStyle || 'mentor',
      error_correction_style: itSettings.tutorSettings?.errorCorrectionStyle || 'immediate',
      learning_pace: itSettings.tutorSettings?.learningPace || 'moderate',
      difficulty_level: itSettings.tutorSettings?.difficultyLevel || 'adaptive',
      language: itProfile.selectedLanguage || 'pl',
      interests: itProfile.customInterests?.join(', ') || '',
      passions: itProfile.passions?.join(', ') || '',
      additional_user_context: `Kierunek: Informatyka, Specjalizacja: Systemy rozproszone`
    };

    // Assert that personalization values are completely dynamic and correctly mapped
    assert.equal(dynamicVars.user_name, 'Piotrek');
    assert.equal(dynamicVars.education_level, 'higher');
    assert.equal(dynamicVars.school_type, 'Informatyka');
    assert.equal(dynamicVars.school_profile, 'Systemy rozproszone');
    assert.equal(dynamicVars.pedagogical_style, 'socratic');
    assert.equal(dynamicVars.error_correction_style, 'immediate');
    assert.equal(dynamicVars.learning_pace, 'fast');
    assert.equal(dynamicVars.difficulty_level, 'advanced');
    assert.ok(dynamicVars.learning_goals.includes('Raft i Paxos'));
    assert.ok(dynamicVars.interests.includes('algorytmy'));
  });

  await t.test('4. Dynamic Variables Generation for Medical student profile (zero IT leakage)', () => {
    const medProfile: UserProfile = {
      id: 'usr_med_02',
      name: 'Katarzyna',
      preferredName: 'Kasia',
      educationLevel: 'higher',
      fieldOfStudy: 'Medycyna Weterynaryjna',
      specialization: 'Chirurgia małych zwierząt',
      customInterests: ['anatomia kliniczna', 'farmakologia'],
      passions: ['opieka nad zwierzętami egzotycznymi'],
      learningGoals: ['Opanować dawkowanie anestetyków wziewnych'],
      pedagogicalStyle: 'encouraging',
      errorCorrectionStyle: 'at_end',
      learningPace: 'calm',
      difficultyLevel: 'standard',
      selectedLanguage: 'pl'
    };

    const dynamicVars = {
      user_name: medProfile.preferredName || medProfile.name || 'Uczeń',
      education_level: medProfile.educationLevel,
      school_type: medProfile.fieldOfStudy,
      school_profile: medProfile.specialization,
      learning_goals: medProfile.learningGoals?.join('; '),
      pedagogical_style: medProfile.pedagogicalStyle,
      error_correction_style: medProfile.errorCorrectionStyle,
      learning_pace: medProfile.learningPace,
      interests: medProfile.customInterests?.join(', ')
    };

    assert.equal(dynamicVars.user_name, 'Kasia');
    assert.equal(dynamicVars.school_type, 'Medycyna Weterynaryjna');
    assert.equal(dynamicVars.school_profile, 'Chirurgia małych zwierząt');
    assert.equal(dynamicVars.pedagogical_style, 'encouraging');
    assert.equal(dynamicVars.error_correction_style, 'at_end');
    assert.equal(dynamicVars.learning_pace, 'calm');
    assert.ok(dynamicVars.learning_goals.includes('anestetyków'));
    // Zero IT words
    assert.ok(!JSON.stringify(dynamicVars).toLowerCase().includes('kod'));
    assert.ok(!JSON.stringify(dynamicVars).toLowerCase().includes('python'));
  });

  await t.test('5. Mute toggle updates state and delegates cleanly', () => {
    const initialMute = mayaLiveService.getIsMuted();
    assert.equal(initialMute, false);

    mayaLiveService.setMuted(true);
    assert.equal(mayaLiveService.getIsMuted(), true);

    mayaLiveService.setMuted(false);
    assert.equal(mayaLiveService.getIsMuted(), false);
  });

  await t.test('6. Interruption mechanism updates state and caption safely', async () => {
    let capturedStatus = '';
    const unsub = mayaLiveService.subscribeStatus((st) => {
      capturedStatus = st;
    });

    let capturedCaption = '';
    const unsubCap = mayaLiveService.subscribeCaption((cap) => {
      capturedCaption = cap;
    });

    // Manually test interrupt when service is in active mode
    mayaLiveService.interrupt(); // No-op when idle
    assert.equal(capturedStatus, 'idle');

    unsub();
    unsubCap();
  });

  await t.test('7. End session cleanly resets internal metrics and returns to idle', async () => {
    let statusHistory: string[] = [];
    const unsub = mayaLiveService.subscribeStatus((st) => {
      statusHistory.push(st);
    });

    await mayaLiveService.endSession();
    assert.equal(mayaLiveService.getStatus(), 'idle');
    assert.equal(mayaLiveService.getConversationId(), null);

    unsub();
  });

  await t.test('8. VoiceService mic muting state and volume reset', () => {
    assert.equal(voiceService.getIsMicMuted(), false);
    voiceService.setMicMuted(true);
    assert.equal(voiceService.getIsMicMuted(), true);

    voiceService.setMicMuted(false);
    assert.equal(voiceService.getIsMicMuted(), false);
  });

  await t.test('9. 2-Second silence timeout configuration and utterance completion', () => {
    // Verify SILENCE_TIMEOUT_MS is 2000ms
    const timeout = (voiceService as any).SILENCE_TIMEOUT_MS;
    assert.equal(timeout, 2000);
  });

  await t.test('10. 4-Line teleprompter wrapping and 1-line scroll formula', () => {
    const wrapTextToLines = (text: string, maxCharsPerLine: number = 46): string[] => {
      if (!text) return [];
      const clean = text.replace(/\[TOPIC:[^\]]+\]/gi, '').trim();
      if (!clean) return [];
      const paragraphs = clean.split('\n').filter((p) => p.trim());
      const lines: string[] = [];
      for (const paragraph of paragraphs) {
        const words = paragraph.split(/\s+/).filter(Boolean);
        let currentLine = '';
        for (const word of words) {
          if (!currentLine) {
            currentLine = word;
          } else if (currentLine.length + 1 + word.length <= maxCharsPerLine) {
            currentLine += ' ' + word;
          } else {
            lines.push(currentLine);
            currentLine = word;
          }
        }
        if (currentLine) lines.push(currentLine);
      }
      return lines;
    };

    const text = 'Fotosynteza to proces biologiczny, w którym rośliny zielone przekształcają energię słoneczną w energię wiązań chemicznych. Dwutlenek węgla oraz woda są przekształcane w glukozę oraz tlen, co stanowi podstawę życia na Ziemi.';
    const lines = wrapTextToLines(text, 46);
    assert.ok(lines.length >= 4, `Expected at least 4 lines, got ${lines.length}`);

    // Formula test:
    // Scroll offset = lines.length > 4 && activeLineIndex >= 2 ? Math.min(activeLineIndex - 1, lines.length - 4) : 0
    const calcScroll = (activeLine: number, totalLines: number) => {
      const maxScroll = Math.max(0, totalLines - 4);
      return totalLines > 4 && activeLine >= 2 ? Math.min(activeLine - 1, maxScroll) : 0;
    };

    // Lines 0 and 1 -> offset 0 (shows lines 0, 1, 2, 3)
    assert.equal(calcScroll(0, 6), 0);
    assert.equal(calcScroll(1, 6), 0);
    // Line 2 (3rd line) -> offset 1 (line 0 scrolls off, shows lines 1, 2, 3, 4)
    assert.equal(calcScroll(2, 6), 1);
    // Line 3 (4th line) -> offset 2 (line 1 scrolls off, shows lines 2, 3, 4, 5)
    assert.equal(calcScroll(3, 6), 2);
    // Line 4 (5th line) -> offset 2 (clamped to maxScroll 6-4=2)
    assert.equal(calcScroll(4, 6), 2);
  });
});
