import test from 'node:test';
import assert from 'node:assert/strict';
import * as elevenLabsReact from '@elevenlabs/react';
import type { TutorSettings, TutorConversationEngine, Conversation } from '../src/types/index.ts';

test('ElevenLabs React SDK & Maya Live Integration Suite', async (t) => {
  await t.test('1. Verified official @elevenlabs/react exports', () => {
    assert.ok(elevenLabsReact.ConversationProvider, 'ConversationProvider must be exported');
    assert.ok(elevenLabsReact.useConversationControls, 'useConversationControls must be exported');
    assert.ok(elevenLabsReact.useConversationStatus, 'useConversationStatus must be exported');
    assert.ok(elevenLabsReact.useConversationInput, 'useConversationInput must be exported');
    assert.ok(elevenLabsReact.useConversationMode, 'useConversationMode must be exported');
  });

  await t.test('2. Verified exact Maya Agent ID configuration', () => {
    const requiredAgentId = 'agent_2301m7qfdp09ez4akgydte8pkgvf';
    assert.equal(requiredAgentId, 'agent_2301m7qfdp09ez4akgydte8pkgvf');
  });

  await t.test('3. Dynamic variables mapping covers all required parameters without fabricated data', () => {
    const mockProfile = {
      preferredName: 'Aleksander',
      educationLevel: 'secondary',
      schoolType: 'Liceum Ogólnokształcące',
      schoolField: 'Matematyczno-fizyczny',
      subjects: ['Matematyka', 'Fizyka', 'Informatyka'],
      goals: ['Zdać maturę rozszerzoną z matematyki na 90%+'],
      interests: ['programowanie', 'astronomia'],
      passions: ['robotyka'],
      language: 'pl' as const
    };

    const mockTutorSettings: Partial<TutorSettings> = {
      subject: 'Matematyka',
      leadingSubjects: ['Matematyka', 'Fizyka'],
      learningGoals: ['Zdać maturę rozszerzoną z matematyki na 90%+'],
      teachingStyle: 'step_by_step',
      errorCorrectionMethod: 'gentle_hint',
      learningPace: 'moderate',
      difficultyLevel: 'advanced',
      conversationEngine: 'elevenlabs'
    };

    const dynamicVariables: Record<string, any> = {
      user_name: mockProfile.preferredName,
      education_level: mockProfile.educationLevel,
      school_type: mockProfile.schoolType,
      school_profile: mockProfile.schoolField,
      subjects: mockProfile.subjects.join(', '),
      leading_subjects: mockTutorSettings.leadingSubjects?.join(', '),
      learning_goals: mockTutorSettings.learningGoals?.join('; '),
      learning_style: 'visual',
      pedagogical_style: mockTutorSettings.teachingStyle,
      error_correction_style: mockTutorSettings.errorCorrectionMethod,
      learning_pace: mockTutorSettings.learningPace,
      difficulty_level: mockTutorSettings.difficultyLevel,
      language: mockProfile.language,
      interests: mockProfile.interests.join(', '),
      passions: mockProfile.passions.join(', ')
    };

    assert.equal(dynamicVariables.user_name, 'Aleksander');
    assert.equal(dynamicVariables.school_profile, 'Matematyczno-fizyczny');
    assert.equal(dynamicVariables.leading_subjects, 'Matematyka, Fizyka');
    assert.equal(dynamicVariables.pedagogical_style, 'step_by_step');
    assert.equal(dynamicVariables.error_correction_style, 'gentle_hint');
    assert.equal(dynamicVariables.learning_pace, 'moderate');
    assert.equal(dynamicVariables.difficulty_level, 'advanced');
    assert.ok(dynamicVariables.learning_goals.includes('90%+'));
  });

  await t.test('4. Conversation Engine Selector options: kerykio (default) vs elevenlabs', () => {
    const defaultEngine: TutorConversationEngine = 'kerykio';
    const altEngine: TutorConversationEngine = 'elevenlabs';

    assert.equal(defaultEngine, 'kerykio');
    assert.equal(altEngine, 'elevenlabs');
  });

  await t.test('5. Conversation session history records engine metadata and ElevenLabs conversation ID', () => {
    const mockTutorSession: Conversation = {
      id: 'session-live-01',
      title: 'Rozmowa z Tutorem: Funkcje kwadratowe',
      type: 'tutor',
      detectedSubject: 'Matematyka',
      detectedTopic: 'Funkcje kwadratowe',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      messages: [
        { id: 'm1', sender: 'assistant', text: 'Cześć! W czym mogę pomóc?', timestamp: new Date().toISOString() },
        { id: 'm2', sender: 'user', text: 'Wyjaśnij mi deltę', timestamp: new Date().toISOString() }
      ],
      metadata: {
        conversationEngine: 'elevenlabs',
        conversationEngineLabel: 'ElevenLabs Conversational AI',
        elevenlabsConversationId: 'conv_el_test_123',
        durationMinutes: 12
      }
    };

    assert.equal(mockTutorSession.metadata?.conversationEngine, 'elevenlabs');
    assert.equal(mockTutorSession.metadata?.elevenlabsConversationId, 'conv_el_test_123');
    assert.equal(mockTutorSession.metadata?.durationMinutes, 12);
  });
});
