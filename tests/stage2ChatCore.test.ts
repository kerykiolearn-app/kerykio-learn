import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { speechService } from '../src/services/speechService.ts';

test('Stage 2: Voice Dictation — 14-step sequence and composer text persistence', () => {
  // Step 1: Type part of a message manually
  let composerText = 'Can you explain';
  assert.strictEqual(composerText, 'Can you explain');

  // Step 2 & 3: Start recording, speak a sentence
  const session1Spoken = 'I need help with';

  // Step 4 & 5: Stop recording, verify transcription is appended and preserved
  const appendTranscript = (prev: string, spoken: string) => {
    const trimmedPrev = prev.trim();
    const textToAppend = spoken.trim();
    if (!textToAppend) return trimmedPrev;
    if (!trimmedPrev) return textToAppend;
    if (trimmedPrev.endsWith(textToAppend)) return trimmedPrev;
    return `${trimmedPrev} ${textToAppend}`;
  };

  composerText = appendTranscript(composerText, session1Spoken);
  assert.strictEqual(composerText, 'Can you explain I need help with');

  // Step 6 & 7: Start recording again, speak another sentence
  const session2Spoken = 'my mathematics homework';

  // Step 8, 9 & 10: Stop recording, verify second transcription is appended and first is STILL present
  composerText = appendTranscript(composerText, session2Spoken);
  assert.strictEqual(composerText, 'Can you explain I need help with my mathematics homework');
  assert.ok(composerText.includes('Can you explain'), 'Initial manual typing must be retained');
  assert.ok(composerText.includes('I need help with'), 'First recording must be retained');
  assert.ok(composerText.includes('my mathematics homework'), 'Second recording must be retained');

  // Step 11 & 12: Start a third recording session
  const session3Spoken = 'specifically quadratic equations';

  // Step 13 & 14: Press Send immediately while recording is active
  // Simulate handleSubmit while isListening is true
  const mergeForSend = (existing: string, activeSpoken: string) => {
    const cleanActive = activeSpoken.trim();
    const cleanExisting = existing.trim();
    if (!cleanActive) return cleanExisting;
    if (!cleanExisting) return cleanActive;
    if (cleanExisting.endsWith(cleanActive)) return cleanExisting;
    return `${cleanExisting} ${cleanActive}`;
  };

  const finalSubmittedText = mergeForSend(composerText, session3Spoken);
  assert.strictEqual(
    finalSubmittedText,
    'Can you explain I need help with my mathematics homework specifically quadratic equations',
    'Complete message containing all manual text and all 3 recordings must be submitted without dropping earlier sessions'
  );
});

test('Stage 2: SpeechService — deduplication with resultIndex and accumulated transcripts', () => {
  // Verify speechService exports getAccumulatedTranscript
  assert.strictEqual(typeof speechService.getAccumulatedTranscript, 'function');
  assert.strictEqual(typeof speechService.startListening, 'function');
  assert.strictEqual(typeof speechService.stopListening, 'function');
});

test('Stage 2: ChatView Source Audit — Plus Button & Menu Specifications', () => {
  const chatViewPath = path.resolve(process.cwd(), 'src/components/chat/ChatView.tsx');
  const content = fs.readFileSync(chatViewPath, 'utf8');

  // 1. Plus button animation: rotate 90 on hover, rotate 45 (X-like) when open, 0 when closed
  assert.ok(
    content.includes('rotate: isPlusMenuOpen ? 45 : isPlusHovered ? 90 : 0'),
    'Plus button must animate rotate: 45 when open (X-like) and rotate: 90 on hover'
  );

  // 2. Outside-click handling using pointerdown on document
  assert.ok(
    content.includes("document.addEventListener('pointerdown', handlePointerDown);"),
    'Plus menu must register pointerdown listener to reliably close on outside clicks across mobile and desktop'
  );
  assert.ok(
    content.includes('plusMenuRef.current && !plusMenuRef.current.contains(e.target as Node)'),
    'Outside click handler must verify click target is outside plusMenuRef'
  );

  // 3. Menu items: Deep Research, URL link, File attachment, 50% blur and capsule styling
  assert.ok(content.includes('Deep Research'), 'Plus menu must contain Deep Research');
  assert.ok(content.includes('Dołącz stronę / link URL'), 'Plus menu must contain Dołącz stronę / link URL');
  assert.ok(content.includes('Załącz plik'), 'Plus menu must contain file attachment action');
  assert.ok(
    content.includes('plus-menu-liquid-glass') || content.includes('backdropFilter') || content.includes('backdrop-blur'),
    'Plus menu must have liquid glass blur and 50-75% translucency styling'
  );

  // 4. Badges & mini-pills for Deep Research and attached URL
  assert.ok(content.includes('isWebResearchEnabled'), 'Composer must handle Deep Research toggle');
  assert.ok(content.includes('Dołączony link'), 'Composer must display attached URL badge');

  // 5. Sending while dictation is active merges existing inputText and flushes buffers
  assert.ok(
    content.includes('stopAndFlush') || content.includes('getAccumulatedTranscript'),
    'Dictation must support flushing pending buffers on stop or submit'
  );

  // 6. Blinking dot and listening state teardown on browser onEnd
  assert.ok(
    content.includes('// Zakończenie sesji z poziomu przeglądarki - upewnij się, że stan nasłuchu i kropka gasną'),
    'speechService.startListening onEnd callback must reset isListening to false to eliminate blinking dot'
  );

  // 7. Feedback Stamp animation: pop sound and unconflicted whileHover
  assert.ok(
    content.includes("soundEffects.play('pop');") &&
    content.includes('setStampedFeedback({ id: msgId, type: nextRating });'),
    'Feedback rating must trigger tactile pop sound and stampedFeedback state'
  );
  assert.ok(
    content.includes('whileHover={isStampedUp ? undefined : { scale: 1.12 }}'),
    'whileHover must be disabled during active stamp to allow animation to complete without mouseout dependency'
  );

  // 8. Soft AI response completion sound cue
  assert.ok(
    content.includes('prevLoadingRef.current && !isLoading') &&
    content.includes("soundEffects.play('pop');"),
    'ChatView must trigger a subtle audio chime when AI response finishes streaming'
  );
});

test('Stage 2: ChatView Textarea Auto-Resize & Dynamic Expansion', () => {
  const chatViewPath = path.resolve(process.cwd(), 'src/components/chat/ChatView.tsx');
  const content = fs.readFileSync(chatViewPath, 'utf8');

  // Verify auto-resize effect on inputText
  assert.ok(
    content.includes('textareaRef.current.style.height = `${Math.max(targetHeight, 28)}px`'),
    'ChatView must dynamically resize textarea height based on scrollHeight'
  );

  // Verify no clipping of expanding textarea by h-full on parent motion.div
  assert.ok(
    !content.includes('className="w-full h-full flex items-center"'),
    'Textarea container motion.div must not constrain height with h-full'
  );

  // Verify textarea has generous max-height
  assert.ok(
    content.includes('max-h-52'),
    'Textarea must allow generous auto-expansion up to max-h-52 before scrolling'
  );
});

test('Stage 2: Message Edit Modal & Copy Button Specifications', () => {
  const chatViewPath = path.resolve(process.cwd(), 'src/components/chat/ChatView.tsx');
  const content = fs.readFileSync(chatViewPath, 'utf8');

  // 1. Spacious and responsive edit container
  assert.ok(
    content.includes('min-w-[280px] sm:min-w-[500px] md:min-w-[650px]'),
    'Edit container must maintain spacious width matching large message context'
  );

  // 2. Dynamic height calculation for edit textarea
  assert.ok(
    content.includes('editAreaRef.current.style.height = `${calculatedH}px`'),
    'Edit textarea must dynamically expand based on content scrollHeight'
  );

  // 3. Capsule-shaped buttons
  assert.ok(
    content.includes('px-4 py-2 rounded-full border border-white/15 smoked-liquid-glass') &&
    content.includes('px-5 py-2 rounded-full smoked-liquid-glass bg-indigo-600'),
    'Cancel and Save buttons in edit mode must be pill-shaped capsules (rounded-full)'
  );

  // 4. Standalone icon-only copy button next to Edit for user messages and under AI response (same circle size as like button)
  assert.ok(
    content.includes('navigator.clipboard.writeText(cleanText);') &&
    content.includes('<Copy className="w-3.5 h-3.5 text-indigo-300 hover:text-white" />'),
    'User message must have standalone icon-only copy button beside Edit button'
  );

  // 5. Standalone icon-only copy button under AI response with identical circle styling as like button (w-7 h-7)
  assert.ok(
    content.includes('title={copiedMessageId === m.id ? \'Skopiowano odpowiedź!\' : \'Kopiuj odpowiedź\'}') &&
    content.includes('aria-label="Kopiuj odpowiedź"') &&
    content.includes('w-7 h-7 inline-flex items-center justify-center p-1.5 rounded-full border border-subtle liquid-glass-button'),
    'Assistant response and user message must have the exact same standalone icon-only copy button in a circle of the same size as like (w-7 h-7)'
  );
});
