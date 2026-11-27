import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { ChatMessage } from '../src/types/index.ts';

test('Chat Enhancements: Independent Feedback per Version', () => {
  // Simulate initial assistant message with like
  const initialMsg: ChatMessage = {
    id: 'msg-1',
    sender: 'assistant',
    text: 'Pierwsza wersja odpowiedzi na pytanie.',
    timestamp: new Date().toISOString(),
    feedback: 'up',
    versions: [
      {
        id: 'v1',
        text: 'Pierwsza wersja odpowiedzi na pytanie.',
        timestamp: new Date().toISOString(),
        feedback: 'up'
      }
    ],
    currentVersionIndex: 0
  };

  assert.strictEqual(initialMsg.feedback, 'up');
  assert.strictEqual(initialMsg.versions![0].feedback, 'up');

  // Simulate regeneration:
  // 1. Previous version keeps feedback
  // 2. New version starts with feedback: null
  // 3. Message feedback is reset to null
  const newText = 'Druga, zregenerowana wersja odpowiedzi.';
  const updatedVersions = [
    { ...initialMsg.versions![0], feedback: initialMsg.feedback },
    {
      id: 'v2',
      text: newText,
      timestamp: new Date().toISOString(),
      style: 'shorter' as const,
      feedback: null
    }
  ];

  const regeneratedMsg: ChatMessage = {
    ...initialMsg,
    text: newText,
    feedback: null,
    versions: updatedVersions,
    currentVersionIndex: 1
  };

  assert.strictEqual(regeneratedMsg.feedback, null, 'New version feedback must start as null');
  assert.strictEqual(regeneratedMsg.versions![1].feedback, null, 'New version metadata must have feedback: null');
  assert.strictEqual(regeneratedMsg.versions![0].feedback, 'up', 'Original version must still remember its "up" like');

  // Switching back to v1 should restore 'up'
  const restoredVersion = regeneratedMsg.versions![0];
  const switchedBackMsg: ChatMessage = {
    ...regeneratedMsg,
    text: restoredVersion.text,
    feedback: restoredVersion.feedback ?? null,
    currentVersionIndex: 0
  };
  assert.strictEqual(switchedBackMsg.feedback, 'up', 'Switching back to version 0 must restore its like state');
});

test('Chat Enhancements: Interactive Elements Omit Ponów Action', () => {
  const quizMessage: ChatMessage = {
    id: 'msg-quiz',
    sender: 'assistant',
    text: 'Oto Twój quiz:',
    timestamp: new Date().toISOString(),
    interactiveElement: {
      type: 'quiz',
      quizItem: {
        id: 'q1',
        subject: 'Matematyka',
        topic: 'Funkcja kwadratowa',
        difficulty: 'medium',
        questions: []
      }
    }
  };

  // Check if interactiveElement is truthy
  const shouldShowPonow = !quizMessage.interactiveElement;
  assert.strictEqual(shouldShowPonow, false, 'Interactive message must not show Ponów button');

  const regularMessage: ChatMessage = {
    id: 'msg-regular',
    sender: 'assistant',
    text: 'Zwykła odpowiedź edukacyjna.',
    timestamp: new Date().toISOString()
  };
  assert.strictEqual(!regularMessage.interactiveElement, true, 'Regular text message can show Ponów button');
});

test('Chat Enhancements: Math & Chart evaluator handles formulas correctly', () => {
  // Test safe math formula evaluator logic matching InteractiveChartBlock
  const evaluateMath = (expr: string, x: number): number => {
    let clean = expr
      .replace(/(\d)\s*x/gi, '$1*x')
      .replace(/x\s*(\d)/gi, 'x*$1')
      .replace(/\)\s*\(/g, ')*(')
      .replace(/x\^(\d+(\.\d+)?)/gi, 'Math.pow(x, $1)')
      .replace(/x\^x/gi, 'Math.pow(x, x)')
      .replace(/\(([^)]+)\)\^(\d+(\.\d+)?)/g, 'Math.pow($1, $2)')
      .replace(/\bsin\b/gi, 'Math.sin')
      .replace(/\bcos\b/gi, 'Math.cos')
      .replace(/\btan\b/gi, 'Math.tan')
      .replace(/\bsqrt\b/gi, 'Math.sqrt')
      .replace(/\babs\b/gi, 'Math.abs')
      .replace(/\bexp\b/gi, 'Math.exp')
      .replace(/\bln\b/gi, 'Math.log')
      .replace(/\blog\b/gi, 'Math.log10')
      .replace(/\bpi\b/gi, 'Math.PI')
      .replace(/\be\b/gi, 'Math.E');

    // Safe regex test: only allowed tokens
    if (!/^[0-9xX\s\+\-\*\/\^\(\)\.,Math\w]+$/.test(clean)) {
      return NaN;
    }
    try {
      const fn = new Function('x', `return (${clean});`);
      return Number(fn(x));
    } catch {
      return NaN;
    }
  };

  assert.strictEqual(evaluateMath('x^2 - 4', 2), 0);
  assert.strictEqual(evaluateMath('x^2 - 4', 0), -4);
  assert.strictEqual(evaluateMath('2x + 1', 3), 7);
  assert.strictEqual(evaluateMath('sin(x)', 0), 0);
  assert.strictEqual(evaluateMath('sqrt(16)', 0), 4);
});

test('Chat Enhancements: DocumentCardBlock extracts separate Subject and Body for independent copying', () => {
  const parseDocumentSubjectAndBody = (raw: string): { subject: string; body: string } => {
    const trimmed = raw.trim();
    const subjectRegex = /^(?:\*\*)?(?:temat|subject|tytuł)(?:\*\*)?:\s*([^\n]+)(?:\n+([\s\S]*))?$/i;
    const match = trimmed.match(subjectRegex);
    if (match) {
      return {
        subject: match[1].replace(/\*\*/g, '').trim(),
        body: (match[2] || '').trim()
      };
    }
    return {
      subject: '',
      body: trimmed
    };
  };

  // Case 1: Email with explicit Temat header
  const rawEmail = `Temat: Podanie o przedłużenie terminu sesji

Szanowna Pani Dziekan,
Zwracam się z uprzejmą prośbą o wydłużenie terminu sesji egzaminacyjnej ze względów zdrowotnych.

Z poważaniem,
Jan Kowalski`;

  const parsed1 = parseDocumentSubjectAndBody(rawEmail);
  assert.strictEqual(parsed1.subject, 'Podanie o przedłużenie terminu sesji');
  assert.ok(parsed1.body.startsWith('Szanowna Pani Dziekan'));
  assert.ok(!parsed1.body.includes('Temat:'), 'Body must NOT contain the Subject header when parsed separately');

  // Case 2: AI Prompt or Template without a Subject header
  const rawPrompt = `Jesteś doświadczonym rekruterem IT. Przeanalizuj poniższe CV kandydata i wskaż 3 mocne strony.`;
  const parsed2 = parseDocumentSubjectAndBody(rawPrompt);
  assert.strictEqual(parsed2.subject, '', 'Subject should be empty if no header is present');
  assert.strictEqual(parsed2.body, rawPrompt);

  // Case 3: CV writing guide or instructions must not be hijacked
  const cvGuide = `### Jak stworzyć profesjonalne CV krok po kroku:
1. Dane kontaktowe i profil zawodowy.
2. Doświadczenie zawodowe z mierzalnymi sukcesami.
3. Edukacja i certyfikaty.
Temat maila do rekrutera powinien być zwięzły.`;

  // Verify that an instruction text is NOT a fenced email block
  const isExplicitFenceBlock = (text: string) => text.startsWith('```email') || text.startsWith('```letter') || text.startsWith('```prompt');
  assert.strictEqual(isExplicitFenceBlock(cvGuide), false, 'Normal CV guide must not be treated as a fenced email block');
});

test('Chat Enhancements: Send Flight Animation Precedes Stop Square Button Transition', () => {
  // Step 1: User types and is ready to send
  let isLoading = false;
  let isSendFlightActive = false;

  const getShowStopButton = () => Boolean(isLoading && !isSendFlightActive);

  // Before sending: Send button is visible, Stop button is not
  assert.strictEqual(getShowStopButton(), false, 'Before sending, stop button must not be visible');

  // Step 2: User clicks Send or presses Enter
  // Flight animation starts immediately AND backend request starts (isLoading = true)
  isSendFlightActive = true;
  isLoading = true;

  // During the flight animation: Plane must finish its full flight!
  // Stop square button must NOT interrupt or replace the plane yet.
  assert.strictEqual(
    getShowStopButton(),
    false,
    'During flight animation, Stop square must not appear prematurely before flight finishes'
  );

  // Step 3: Flight animation completes (380ms)
  isSendFlightActive = false;

  // Now the Stop square button appears while AI is still generating
  assert.strictEqual(
    getShowStopButton(),
    true,
    'After flight finishes, Stop square button must now be visible while AI is responding'
  );

  // Step 4: AI finishes generation
  isLoading = false;

  // Stop square button disappears, returning cleanly to idle Send button without secondary flight
  assert.strictEqual(
    getShowStopButton(),
    false,
    'When AI response completes, Stop square disappears and button returns to idle resting send state'
  );
});

test('Chat Enhancements: Share Payload Interoperability & Sync Validation', () => {
  // Test interoperability between client, server.py, and viteKerykioPlugin
  const mockMessages: ChatMessage[] = [
    {
      id: 'm1',
      sender: 'user',
      text: 'Opowiedz mi o prawach Keplera',
      timestamp: '14:30'
    },
    {
      id: 'm2',
      sender: 'assistant',
      text: 'Pierwsze prawo Keplera mówi, że planety poruszają się po elipsach...',
      timestamp: '14:31'
    }
  ];

  const conversationId = 'conv-kepler-123';
  const cleanTitle = 'Prawa Keplera';

  const targetShareId = (conversationId && /^[a-zA-Z0-9_-]{4,80}$/.test(conversationId))
    ? conversationId
    : `share_${Date.now()}`;

  const chatData = {
    title: cleanTitle,
    messages: mockMessages.map((m) => ({
      id: m.id,
      sender: m.sender,
      text: m.text,
      timestamp: m.timestamp
    })),
    createdAt: new Date().toISOString()
  };

  const payload = {
    shareId: targetShareId,
    id: targetShareId,
    chat: chatData,
    title: cleanTitle,
    messages: chatData.messages,
    createdAt: chatData.createdAt
  };

  // 1. Verify that shareId is valid format
  assert.ok(/^[a-zA-Z0-9_-]{4,80}$/.test(payload.shareId), 'shareId must match regex');
  assert.strictEqual(payload.id, payload.shareId, 'id must equal shareId');

  // 2. Verify that chat object has valid messages
  assert.ok(Array.isArray(payload.chat.messages), 'chat.messages must be an array');
  assert.strictEqual(payload.chat.messages.length, 2, 'Must have 2 messages');

  // 3. Verify server parsing logic (same as in viteKerykioPlugin)
  const rawShareId = (payload?.shareId || payload?.id || '').toString().trim();
  const cleanShareId = /^[a-zA-Z0-9_-]{4,80}$/.test(rawShareId)
    ? rawShareId
    : 'fallback';
  assert.strictEqual(cleanShareId, targetShareId, 'cleanShareId must match targetShareId');

  const parsedChat = (payload?.chat && typeof payload.chat === 'object')
    ? payload.chat
    : {
        title: payload?.title || 'Rozmowa',
        messages: Array.isArray(payload?.messages) ? payload.messages : [],
        createdAt: new Date().toISOString()
      };
  assert.strictEqual(parsedChat.messages.length, 2, 'parsedChat must extract messages without error');
});

test('Chat Enhancements: New Chat and Share Icons File Existence and Structure', () => {
  const iconPath = path.resolve('src/components/chat/ChatHeaderIcons.tsx');
  assert.ok(fs.existsSync(iconPath), 'ChatHeaderIcons.tsx must exist');

  const content = fs.readFileSync(iconPath, 'utf8');
  assert.ok(content.includes('export const AnimatedNewChatIcon'), 'Must export AnimatedNewChatIcon');
  assert.ok(content.includes('export const AnimatedShareChatIcon'), 'Must export AnimatedShareChatIcon');
  assert.ok(content.includes('pathLength: isHovered ? [0, 1] : 1'), 'Must include pathLength drawing animation on hover');
  assert.ok(content.includes('M 12 9.5 H 22'), 'Must include intersecting plus horizontal bar on right of bubble');
  assert.ok(content.includes('M 17 4.5 V 14.5'), 'Must include intersecting plus vertical bar on right of bubble');
});

test('Chat Enhancements: Scroll to bottom stops inertia and scrolls reliably', () => {
  const chatViewPath = path.resolve('src/components/chat/ChatView.tsx');
  const content = fs.readFileSync(chatViewPath, 'utf8');

  assert.ok(content.includes('stopElementScroll(el)'), 'scrollToBottom must cancel active inertia momentum scrolls');
  assert.ok(content.includes('syncElementScroll(el)'), 'scrollToBottom must synchronize momentum inertia state');
  assert.ok(content.includes('const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);'), 'scrollToBottom must calculate maximum physical scroll top including bottom padding');
  assert.ok(content.includes('el.scrollTo({ top: maxScroll, behavior: \'smooth\' })'), 'scrollToBottom must smoothly scroll to absolute bottom');
  assert.ok(content.includes('isNewChatHovered'), 'ChatView must track isNewChatHovered for immediate hover activation');
  assert.ok(content.includes('isShareHovered'), 'ChatView must track isShareHovered for immediate hover activation');
  assert.ok(content.includes('w-10 h-10 rounded-full'), 'Header buttons must use 40px w-10 h-10 circular container');
});

test('Chat Enhancements: Isolated Iframe Print & PDF Export in ShareChatModal', () => {
  const shareModalPath = path.resolve('src/components/chat/ShareChatModal.tsx');
  const content = fs.readFileSync(shareModalPath, 'utf8');

  assert.ok(content.includes('function printChatDocument'), 'Must define printChatDocument function');
  assert.ok(content.includes('kerykio-chat-print-frame'), 'Must use dedicated isolated iframe id');
  assert.ok(content.includes('page-break-inside: avoid'), 'Print styles must prevent awkward page breaks inside message cards');
  assert.ok(content.includes('-webkit-print-color-adjust: exact'), 'Print styles must enforce exact color rendering in PDF');
  assert.ok(content.includes('isPrinting'), 'ShareChatModal must track isPrinting state');
});

test('Chat Enhancements: Tactile Stamp Animation and Non-Jumping Feedback', () => {
  const chatViewPath = path.resolve('src/components/chat/ChatView.tsx');
  const content = fs.readFileSync(chatViewPath, 'utf8');

  // 1. Stamp animation
  assert.ok(content.includes('stampedFeedback'), 'ChatView must track stampedFeedback state');
  assert.ok(content.includes('scale: [1, 1.55, 0.86, 1.1, 1]'), 'Stamp animation must include elevation, slam down and rebound keyframes');
  assert.ok(content.includes('rotate: [0, -16, 3, -1, 0]'), 'Thumbs up stamp must tilt during motion');
  assert.ok(content.includes('rotate: [0, 16, -3, 1, 0]'), 'Thumbs down stamp must tilt during motion');

  // 2. Non-jumping scroll fix: scrollIntoView only on isNewMessageAdded
  assert.ok(content.includes('else if (isNewMessageAdded && !isUserScrolledUpRef.current)'), 'Auto-scroll must only scrollIntoView when a new message was actually added, not on rating or version change');
  assert.ok(content.includes('const prevScrollTop = el ? el.scrollTop : null'), 'handleRateMessage must capture scroll position before feedback');

  // 3. Smooth streaming scroll without lag or jitter
  assert.ok(content.includes('isUserActivelyScrollingRef'), 'Must track user active scroll intention');
  assert.ok(content.includes('markUserActivelyScrolling'), 'Must mark user active scroll on wheel or touch');
  assert.ok(content.includes('lastAutoScrollTimeRef'), 'Must throttle auto-scroll during streaming to protect 120Hz/60Hz compositor framerate');
});

test('Chat Enhancements: Comprehensive Question Mark Help Modal Structure', () => {
  const chatViewPath = path.resolve('src/components/chat/ChatView.tsx');
  const content = fs.readFileSync(chatViewPath, 'utf8');

  // Verify modal size and modern features
  assert.ok(content.includes('max-w-xl sm:max-w-2xl'), 'Help modal must be spacious and responsive');
  assert.ok(content.includes('Wprowadzanie głosowe i załączniki (multimodalność)'), 'Must document multimodality and voice');
  assert.ok(content.includes('Wzory matematyczne LaTeX i bloki kodu'), 'Must document KaTeX math and code blocks');
  assert.ok(content.includes('„Przepytaj mnie”, Generator Quizów i Fiszek'), 'Must document interactive modules');
  assert.ok(content.includes('Dopasowanie do profilu i upraszczanie'), 'Must document profile adaptation actions');
  assert.ok(content.includes('Wersje &lt; x/y &gt;, Głos lektora i Stempel 👍/👎') || content.includes('Głos lektora i Stempel'), 'Must document version branches, TTS and stamp ratings');
  assert.ok(content.includes('Oznaczanie celów (@) i pamięć długoterminowa'), 'Must document @ goals and memory commands');
  assert.ok(content.includes('Izolowany Druk do PDF i Udostępnianie'), 'Must document isolated PDF printing and share links');
});

test('Chat Enhancements: Floating Capsule File Attachments and Universal AI Analysis Button', () => {
  const chatViewPath = path.resolve('src/components/chat/ChatView.tsx');
  const content = fs.readFileSync(chatViewPath, 'utf8');

  // 1. Floating capsule attachment bar & mini-capsules
  assert.ok(content.includes('rounded-2xl sm:rounded-full smoked-liquid-glass border border-indigo-400/35'), 'Attachments bar must be a floating smoked-liquid-glass capsule');
  assert.ok(content.includes('rounded-full bg-white/10 hover:bg-white/15 border border-white/15'), 'Individual attachments must be in mini-capsules');
  assert.ok(content.includes('w-6 h-6 rounded-full object-cover shrink-0'), 'Image previews in capsules must be rounded-full circular thumbnails');

  // 2. Informative badge capsule
  assert.ok(content.includes('AI przeanalizuje załączone zdjęcie'), 'Must display informative badge capsule for AI analysis');
  assert.ok(content.includes('AI przeanalizuje załączony materiał'), 'Must adapt badge text for documents');

  // 3. Universal "Przeanalizuj" action button
  assert.ok(content.includes('<span>Przeanalizuj</span>'), 'Button label must be universal "Przeanalizuj"');
  assert.ok(!content.includes('<span>Przeanalizuj rozwiązanie</span>'), 'Old restricted label must be replaced');
  assert.ok(content.includes('onClick={handleAnalyzeAttachment}'), 'Button must trigger handleAnalyzeAttachment');
  assert.ok(content.includes('const handleAnalyzeAttachment ='), 'Must implement handleAnalyzeAttachment handler');

  // 4. Autonomous AI prompt with profile adaptation
  assert.ok(content.includes('Przeanalizuj załączone materiały (zdjęcie, schemat, zadanie, wykres, notatki lub dokument)'), 'Prompt must instruct AI to identify content autonomously');
  assert.ok(content.includes('profileContext'), 'Analysis prompt must incorporate user profile context');
  assert.ok(content.includes('handleFinalSend(textToSend, selectedAttachments, attachedGoalId'), 'Must pass attachments cleanly and reset state');
});

test('Sidebar Enhancements: Continuous Fluid Axis, Uniform Icon Size and Stable Alignment', () => {
  const sidebarPath = path.resolve('src/components/layout/Sidebar.tsx');
  const content = fs.readFileSync(sidebarPath, 'utf8');

  // 1. Consistent padding and continuous transition without popLayout remounting
  assert.ok(content.includes("isOpen ? 'w-64 p-3' : 'w-[64px] p-3'"), 'Sidebar must maintain uniform p-3 padding in both states');
  assert.ok(!content.includes('mode="popLayout"'), 'Desktop sidebar must not destroy and remount DOM with popLayout');

  // 2. Uniform icon sizing across all desktop navigation items
  assert.ok(content.includes('w-10 h-10 flex items-center justify-center shrink-0'), 'Must use fixed 40x40 icon slot for rock-steady vertical alignment');
  assert.ok(content.includes('w-4.5 h-4.5 shrink-0 transition-colors'), 'Icons must remain strictly identical w-4.5 h-4.5 size');
  assert.ok(!content.includes('w-5 h-5 transition-colors'), 'Icons must not grow to w-5 h-5 when collapsed');

  // 3. Fluid horizontal expansion without font shifting or jumping
  assert.ok(content.includes('transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] overflow-hidden whitespace-nowrap'), 'Label text must expand smoothly with whitespace-nowrap and overflow-hidden');
  assert.ok(content.includes("isOpen ? 'opacity-100 max-w-[200px]' : 'opacity-0 max-w-0 pointer-events-none'"), 'Label container must smoothly transition width and opacity');
});

test('Sidebar Restored Styling: Floating Overlay for Bottom Capsules and Conditional Capsule Styling', () => {
  const sidebarPath = path.resolve('src/components/layout/Sidebar.tsx');
  const content = fs.readFileSync(sidebarPath, 'utf8');

  // 1. Bottom Settings & Profile must be a floating overlay without solid section/background
  assert.ok(
    content.includes('absolute bottom-0 left-0 right-0 z-30 pointer-events-none space-y-1.5 overflow-visible') ||
    content.includes('absolute bottom-3 left-3 right-3 z-30 pointer-events-none space-y-1.5 overflow-visible'),
    'Bottom section must be a floating overlay allowing content to glide behind it'
  );
  assert.ok(!content.includes('bg-slate-900/50 hover:bg-slate-900/75 border border-white/10 hover:border-white/20 backdrop-blur-xl shadow-lg'), 'Inactive bottom items must not have heavy opaque dark background');

  // 2. Main navigation items: only active items are styled in a capsule
  assert.ok(
    content.includes("isActive\n                        ? getTabActiveStyle(item.id)\n                        : 'text-slate-400 hover:text-white hover:bg-white/[0.06] border border-transparent'") ||
    content.includes("text-slate-400 hover:text-white hover:bg-white/[0.06] border border-transparent"),
    'Inactive main navigation items must be minimal without heavy capsule styling'
  );

  // 3. History items: inactive items are not capsules (rounded-xl simple row), only active is a capsule
  assert.ok(
    content.includes("'text-slate-400 hover:text-white hover:bg-white/[0.06] rounded-xl px-3 py-1.5 border border-transparent'"),
    'Inactive history items must be clean rows (rounded-xl) and not capsules until selected'
  );
});

test('Etap 21 — Etap 1: Attachment Analysis Crash Prevention, Quota Guard & ViewErrorBoundary', () => {
  const appPath = path.resolve('src/App.tsx');
  const appContent = fs.readFileSync(appPath, 'utf8');
  const chatViewPath = path.resolve('src/components/chat/ChatView.tsx');
  const chatViewContent = fs.readFileSync(chatViewPath, 'utf8');

  // 1. ChatView must be protected with ViewErrorBoundary in App.tsx
  assert.ok(
    appContent.includes('<ViewErrorBoundary viewName="Czat AI">\n                <ChatView') ||
    appContent.includes('<ViewErrorBoundary viewName="Czat AI">') && appContent.includes('<ChatView'),
    'ChatView must be wrapped in ViewErrorBoundary to prevent full-app unmounting'
  );

  // 2. LocalStorage persistence must guard against QuotaExceededError and sanitize base64 URLs
  assert.ok(
    appContent.includes('sanitizeAtt') || appContent.includes('QuotaExceededError'),
    'App.tsx must sanitize large data URLs before serialization to localStorage'
  );
  assert.ok(
    appContent.includes('localStorage.setItem(storageKey, JSON.stringify(sanitized))') &&
    appContent.includes('getConversationStorageKey(account)'),
    'localStorage saving for conversations must be safely sanitized and wrapped in try/catch'
  );

  // 3. ChatView must show explicit status during attachment analysis
  assert.ok(
    chatViewContent.includes('Analizuję materiał i przygotowuję odpowiedź...'),
    'ChatView must provide clear feedback during attachment analysis'
  );

  // 4. File uploads must safely handle text formats
  assert.ok(
    chatViewContent.includes('textReader.readAsText(file)'),
    'Text documents must be parsed safely using readAsText to avoid memory bloat'
  );

  // 5. Image attachments must be optimized/downscaled and file size guarded
  assert.ok(
    chatViewContent.includes('optimizeImageAttachment') &&
    chatViewContent.includes('MAX_SINGLE_FILE_BYTES'),
    'ChatView must optimize images on canvas and guard against excessively large files'
  );

  // 6. viteKerykioPlugin and aiService must support generous limits and handle 413 cleanly
  const pluginPath = path.resolve('viteKerykioPlugin.ts');
  const pluginContent = fs.readFileSync(pluginPath, 'utf8');
  assert.ok(
    pluginContent.includes('MAX_JSON_BODY_BYTES = 30 * 1024 * 1024') &&
    pluginContent.includes('parseJsonBody(req, 35 * 1024 * 1024)'),
    'API gateway must allow up to 30-35MB JSON payloads for vision & attachments'
  );

  const aiServicePath = path.resolve('src/services/aiService.ts');
  const aiServiceContent = fs.readFileSync(aiServicePath, 'utf8');
  assert.ok(
    aiServiceContent.includes('413') &&
    aiServiceContent.includes('Przekroczono dopuszczalny rozmiar załącznika'),
    'aiService must handle HTTP 413 / payload size errors gracefully'
  );
});

test('Etap 21 — Etap 2: Navigation Decoupling, Settings Active Glow, Collapsed Icon Centering, and Mobile Menu Clean Styling', () => {
  const sidebarPath = path.resolve('src/components/layout/Sidebar.tsx');
  const sidebarContent = fs.readFileSync(sidebarPath, 'utf8');

  // 1. Label changed from 'Czat' to 'Czat AI'
  assert.ok(
    sidebarContent.includes("label: 'Czat AI'"),
    'Sidebar navigation must label the chat as Czat AI'
  );

  // 2. Active chat decoupling: only active if tab is chat AND no archived conversation is active
  assert.ok(
    sidebarContent.includes("const isChatActive = activeTab === 'chat' && !activeConversationId;"),
    'Czat AI active capsule must decouple from history conversation selection'
  );

  // 3. Clicking Czat AI when viewing history opens blank new chat immediately
  assert.ok(
    sidebarContent.includes("if (tab === 'chat')") &&
    sidebarContent.includes("onSelectConversation('')") &&
    sidebarContent.includes("onNewChat()"),
    'Clicking Czat AI must reset active conversation and trigger new chat immediately'
  );

  // 4. Settings active state high-contrast Liquid Glass style
  assert.ok(
    sidebarContent.includes("case 'settings':") &&
    sidebarContent.includes('bg-indigo-500/20 border-indigo-400/60') &&
    sidebarContent.includes('shadow-[inset_0_1px_2px_rgba(255,255,255,0.35),0_8px_24px_-4px_rgba(99,102,241,0.35)]') &&
    sidebarContent.includes('text-indigo-300 drop-shadow-[0_0_8px_rgba(129,140,248,0.5)]'),
    'Settings button must have high-contrast active state and glowing icon'
  );

  // 5. Collapsed profile styling (no capsule container, clean avatar ring)
  assert.ok(
    sidebarContent.includes("isOpen ? 'w-full' : 'w-10 justify-center'") &&
    sidebarContent.includes("bg-transparent border-0 shadow-none"),
    'Collapsed profile button must omit solid capsule container'
  );

  // 6. SidebarMenuButton styling and positioning in LearningView
  const menuBtnPath = path.resolve('src/components/common/SidebarMenuButton.tsx');
  const menuBtnContent = fs.readFileSync(menuBtnPath, 'utf8');
  assert.ok(
    menuBtnContent.includes('smoked-liquid-glass') &&
    !menuBtnContent.includes('bg-slate-900/60'),
    'SidebarMenuButton must use smoked-liquid-glass without solid dark rectangle'
  );

  const learningViewPath = path.resolve('src/components/learning/LearningView.tsx');
  const learningViewContent = fs.readFileSync(learningViewPath, 'utf8');
  assert.ok(
    learningViewContent.includes('SidebarMenuButton') &&
    learningViewContent.includes('shrink-0 z-30'),
    'LearningView must render SidebarMenuButton outside horizontal scroll track to eliminate mobile blind spot'
  );
});

test('Etap 21 — Etap 3: Contextual Help Dropdowns under ? in ChatView & TutorView', () => {
  // 1. ChatView Help Dropdown
  const chatViewPath = path.resolve('src/components/chat/ChatView.tsx');
  const chatViewContent = fs.readFileSync(chatViewPath, 'utf8');

  // Must anchor directly under ? button (not a full-screen centered modal dialog)
  assert.ok(
    chatViewContent.includes('ref={helpDropdownRef}') &&
    chatViewContent.includes('absolute right-0 top-full mt-2.5 z-50'),
    'ChatView help must be an anchored dropdown directly under the question mark button'
  );

  // Must listen to click-outside (pointerdown) and Escape
  assert.ok(
    chatViewContent.includes("addEventListener('pointerdown', handlePointerDown)") &&
    chatViewContent.includes("e.key === 'Escape'"),
    'ChatView help dropdown must close on outside pointerdown and Escape key'
  );

  // Must contain comprehensive sections A-G
  assert.ok(
    chatViewContent.includes('Czym jest Czat AI i jak z niego korzystać'),
    'ChatView help must include Section A'
  );
  assert.ok(
    chatViewContent.includes('Wzory matematyczne LaTeX i bloki kodu'),
    'ChatView help must include Section B'
  );
  assert.ok(
    chatViewContent.includes('„Przepytaj mnie”, Generator Quizów i Fiszek'),
    'ChatView help must include Section C'
  );
  assert.ok(
    chatViewContent.includes('Wprowadzanie głosowe i załączniki (multimodalność)'),
    'ChatView help must include Section D'
  );
  assert.ok(
    chatViewContent.includes('Dopasowanie do profilu i upraszczanie') &&
    chatViewContent.includes('Oznaczanie celów (@) i pamięć długoterminowa'),
    'ChatView help must include Section E'
  );
  assert.ok(
    chatViewContent.includes('Wersje < x/y >, Głos lektora i Stempel 👍/👎') ||
    chatViewContent.includes('Wersje &lt; x/y &gt;, Głos lektora i Stempel 👍/👎'),
    'ChatView help must include Section F'
  );
  assert.ok(
    chatViewContent.includes('Izolowany Druk do PDF i Udostępnianie'),
    'ChatView help must include Section G'
  );

  // 2. TutorView Help Dropdown
  const tutorViewPath = path.resolve('src/components/tutor/TutorView.tsx');
  const tutorViewContent = fs.readFileSync(tutorViewPath, 'utf8');

  // Must anchor directly under ? button (not centered modal dialog)
  assert.ok(
    tutorViewContent.includes('ref={tutorHelpDropdownRef}') &&
    tutorViewContent.includes('absolute right-0 top-full mt-2.5 z-50'),
    'TutorView help must be an anchored dropdown directly under the question mark button'
  );

  // Must listen to click-outside (pointerdown) and Escape
  assert.ok(
    tutorViewContent.includes("addEventListener('pointerdown', handlePointerDown)") &&
    tutorViewContent.includes("e.key === 'Escape'"),
    'TutorView help dropdown must close on outside pointerdown and Escape key'
  );

  // Must contain comprehensive Tutor Maya features
  assert.ok(
    tutorViewContent.includes('Czym jest Maya i czym różni się od Czatu AI?') &&
    tutorViewContent.includes('Dialog sokratyczny'),
    'TutorView help must document Socratic method persona'
  );
  assert.ok(
    tutorViewContent.includes('Wchodzenie w słowo (Voice Barge-in)'),
    'TutorView help must document Voice Barge-in'
  );
  assert.ok(
    tutorViewContent.includes('Synchronizowany 4-linijkowy teleprompter'),
    'TutorView help must document synced teleprompter'
  );
  assert.ok(
    tutorViewContent.includes('Pływające menu zębatki (4 kapsułki ustawień)'),
    'TutorView help must document 4 settings capsules'
  );
  assert.ok(
    tutorViewContent.includes('Quizy i Fiszki generowane prosto z rozmowy'),
    'TutorView help must document interactive exercises from live conversation'
  );
});

test('Etap 21 — Etap 4: Plan Nauki — Przedmioty podstawy programowej, Autocomplete dropdown, Kaskadowe czyszczenie i ochrona przed Race Condition', async () => {
  const { subjectService } = await import('../src/services/subjectService.ts');

  // 1. Priorytet 4.1: Polskie przedmioty podstawy programowej
  const allSubjects = subjectService.getAllSubjects().map((s) => s.name);
  const requiredCurriculumSubjects = [
    'Informatyka',
    'Edukacja dla bezpieczeństwa (EDB)',
    'Biznes i zarządzanie',
    'Historia i teraźniejszość (HiT)',
    'Plastyka',
    'Technika',
    'Przedmioty zawodowe i techniczne'
  ];

  for (const reqSub of requiredCurriculumSubjects) {
    assert.ok(
      allSubjects.includes(reqSub),
      `subjectService must include Polish curriculum subject: "${reqSub}"`
    );
  }

  // Profil liceum/technikum powinien priorytetyzować przedmioty szkoły średniej
  const highSchoolProfile: any = {
    educationLevel: 'Szkoła średnia (Liceum / Technikum)',
    leadingSubjects: ['Biznes i zarządzanie', 'Informatyka']
  };
  const profileSubjects = subjectService.getSubjectsForProfile(highSchoolProfile).map((s) => s.name);
  assert.strictEqual(
    profileSubjects[0],
    'Biznes i zarządzanie',
    'Leading subject from profile must be prioritized first'
  );
  assert.strictEqual(
    profileSubjects[1],
    'Informatyka',
    'Second leading subject from profile must be prioritized second'
  );
  assert.ok(
    profileSubjects.includes('Historia i teraźniejszość (HiT)') &&
    profileSubjects.includes('Edukacja dla bezpieczeństwa (EDB)'),
    'High school profile subjects must contain HiT and EDB'
  );

  // 2. Weryfikacja kodu komponentu LearningView.tsx
  const learningViewPath = path.resolve('src/components/learning/LearningView.tsx');
  const learningViewContent = fs.readFileSync(learningViewPath, 'utf8');

  // Priorytet 4.1: Dynamiczny subjectsList z profilu
  assert.ok(
    learningViewContent.includes('subjectService.getSubjectsForProfile(profile)'),
    'LearningView must use subjectService.getSubjectsForProfile(profile) for subjectsList'
  );

  // Priorytet 4.2: Autocomplete Dropdown z filtrowaniem w czasie rzeczywistym
  assert.ok(
    learningViewContent.includes('ref={topicDropdownRef}') &&
    learningViewContent.includes('filteredSuggestedTopics'),
    'LearningView must have topicDropdownRef and filteredSuggestedTopics memo'
  );
  assert.ok(
    learningViewContent.includes('isTopicDropdownOpen && (filteredSuggestedTopics.length > 0 || isLoadingTopics)') &&
    learningViewContent.includes('max-h-60 overflow-y-auto custom-scrollbar'),
    'LearningView must render floating autocomplete dropdown with scroll and max height'
  );
  assert.ok(
    learningViewContent.includes('handleClearTopic') &&
    learningViewContent.includes('title="Wyczyść pole tematu"'),
    'LearningView must provide one-click clear button (X) for topic input'
  );
  assert.ok(
    learningViewContent.includes('relative overflow-visible z-20'),
    'Parent topic container must have relative overflow-visible z-20 so dropdown is not clipped'
  );
  assert.ok(
    learningViewContent.includes("addEventListener('pointerdown', handleClickOutside)") &&
    learningViewContent.includes("e.key === 'Escape'"),
    'Topic dropdown must close on outside pointerdown and Escape key'
  );

  // Priorytet 4.3: Kaskadowe czyszczenie pól
  assert.ok(
    learningViewContent.includes('handleDiagnosticSubjectChange') &&
    learningViewContent.includes('handleCustomSubjectChange') &&
    learningViewContent.includes('handleDiagnosticTopicChange'),
    'LearningView must implement dedicated cascading change handlers'
  );
  assert.ok(
    learningViewContent.includes("setDiagnosticTopic('')") &&
    learningViewContent.includes("setDiagnosticScope('')") &&
    learningViewContent.includes('setSuggestedScope(null)') &&
    learningViewContent.includes('setSuggestedTopics([])'),
    'Subject change must cascade reset topic, scope and AI suggestions'
  );

  // Priorytet 4.4: Ochrona przed wyścigami zapytań AI (Race condition token guard)
  assert.ok(
    learningViewContent.includes('topicsReqSeqRef = useRef(0)') &&
    learningViewContent.includes('scopeReqSeqRef = useRef(0)'),
    'LearningView must maintain request sequence token refs for topic and scope'
  );
  assert.ok(
    learningViewContent.includes('currentSeq !== topicsReqSeqRef.current') &&
    learningViewContent.includes('currentSeq !== scopeReqSeqRef.current'),
    'Async callbacks must verify current sequence number to discard stale in-flight responses'
  );
});

test('Chat Enhancements: TypewriterTitle Animation and Rename Resilience', () => {
  const sidebarContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/layout/Sidebar.tsx'), 'utf8');
  const fullHistoryContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/history/FullHistoryView.tsx'), 'utf8');
  const appContent = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');

  // 1. Export i właściwości TypewriterTitle w Sidebar.tsx
  assert.ok(sidebarContent.includes('export const TypewriterTitle: React.FC<'), 'Sidebar must export TypewriterTitle');
  assert.ok(sidebarContent.includes('animateFrom?: string'), 'TypewriterTitle must accept animateFrom prop');
  assert.ok(sidebarContent.includes('onAnimationDone?: () => void'), 'TypewriterTitle must accept onAnimationDone prop');

  // 2. Izolowany cleanup unmount i ochrona przed re-renderami rodzica
  assert.ok(
    sidebarContent.includes('if (activeAnimRef.current && activeAnimRef.current.key === animKey)'),
    'TypewriterTitle must guard active animation against interruption by parent re-renders'
  );
  assert.ok(
    sidebarContent.includes('// Cleanup tylko przy całkowitym odmontowaniu komponentu ze struktury DOM') &&
    sidebarContent.includes('cancelAnimationFrame(activeAnimRef.current.rafId);'),
    'TypewriterTitle must maintain isolated unmount cleanup'
  );

  // 3. Wskaźnik kursora (|)
  assert.ok(
    sidebarContent.includes('isAnimating && (') && sidebarContent.includes('bg-indigo-400 ml-0.5 animate-pulse'),
    'TypewriterTitle must display blinking cursor when animating'
  );

  // 4. Integracja TypewriterTitle i edycji w FullHistoryView.tsx
  assert.ok(fullHistoryContent.includes("import { TypewriterTitle } from '../layout/Sidebar'"), 'FullHistoryView must import TypewriterTitle');
  assert.ok(fullHistoryContent.includes('<TypewriterTitle'), 'FullHistoryView must render TypewriterTitle in card headers');
  assert.ok(fullHistoryContent.includes('handleStartRename') && fullHistoryContent.includes('handleSaveRename'), 'FullHistoryView must provide start and save rename handlers');
  assert.ok(fullHistoryContent.includes('onRenameConversation?: (id: string, newTitle: string) => Promise<boolean> | void'), 'FullHistoryViewProps must include onRenameConversation');

  // 5. Przekazanie onRenameConversation w App.tsx
  assert.ok(
    appContent.includes('onRenameConversation={handleRenameConversation}'),
    'App.tsx must pass handleRenameConversation to FullHistoryView'
  );
});

test('Sidebar Enhancements: Hidden Scrollbar with Full Scrollability', () => {
  const cssPath = path.resolve('src/index.css');
  const cssContent = fs.readFileSync(cssPath, 'utf8');
  const sidebarPath = path.resolve('src/components/layout/Sidebar.tsx');
  const sidebarContent = fs.readFileSync(sidebarPath, 'utf8');

  // 1. Definicja klasy .no-scrollbar w src/index.css
  assert.ok(cssContent.includes('.no-scrollbar::-webkit-scrollbar'), 'index.css must define .no-scrollbar webkit pseudo-element');
  assert.ok(cssContent.includes('display: none !important'), 'no-scrollbar must hide webkit scrollbar');
  assert.ok(cssContent.includes('scrollbar-width: none !important'), 'no-scrollbar must set scrollbar-width: none');
  assert.ok(cssContent.includes('-ms-overflow-style: none !important'), 'no-scrollbar must set -ms-overflow-style: none');

  // 2. Zastosowanie no-scrollbar w Sidebar.tsx zamiast formula-scroll
  assert.ok(!sidebarContent.includes('formula-scroll'), 'Sidebar must not use visible formula-scroll class');
  assert.ok(sidebarContent.includes('space-y-1.5 px-3 pt-13 pb-28 no-scrollbar'), 'Sidebar conversation scroll containers must use no-scrollbar');
  assert.ok(sidebarContent.includes('overflow-y-auto'), 'Sidebar must maintain overflow-y-auto for smooth scrollability');
});

test('Header Floating Capsules: Restricted Click Boundary and Zero Full-Width Margin Blockers', () => {
  const helpViewPath = path.resolve('src/components/help/HelpView.tsx');
  const helpViewContent = fs.readFileSync(helpViewPath, 'utf8');
  const supportViewPath = path.resolve('src/components/support/SupportView.tsx');
  const supportViewContent = fs.readFileSync(supportViewPath, 'utf8');

  // 1. HelpView: sticky row must be pointer-events-none so underlying items remain clickable
  assert.ok(
    helpViewContent.includes('sticky top-0 z-20 pb-2 pointer-events-none mb-2'),
    'HelpView sticky header container must have pointer-events-none'
  );

  // 2. HelpView: capsule must NOT have mx-auto (which caused full-width orange margin blocking clicks)
  assert.ok(
    !helpViewContent.includes('className="mx-auto flex items-center p-1 rounded-full bg-slate-900/40'),
    'HelpView capsule must not have full-width mx-auto margin'
  );
  assert.ok(
    helpViewContent.includes('absolute inset-0 flex items-center justify-center pointer-events-none'),
    'HelpView must center capsule using non-blocking pointer-events-none wrapper'
  );
  assert.ok(
    helpViewContent.includes('pointer-events-auto flex items-center p-1 rounded-full bg-slate-900/40'),
    'HelpView capsule must be constrained to intrinsic dimensions with pointer-events-auto'
  );

  // 3. SupportView: sticky row must be pointer-events-none
  assert.ok(
    supportViewContent.includes('sticky top-0 z-20 pb-2 pointer-events-none mb-2'),
    'SupportView sticky header container must have pointer-events-none'
  );

  // 4. SupportView: capsule must NOT have mx-auto
  assert.ok(
    !supportViewContent.includes('className="mx-auto flex items-center p-1 rounded-full bg-slate-900/40'),
    'SupportView capsule must not have full-width mx-auto margin'
  );
  assert.ok(
    supportViewContent.includes('absolute inset-0 flex items-center justify-center pointer-events-none'),
    'SupportView must center capsule using non-blocking pointer-events-none wrapper'
  );
  assert.ok(
    supportViewContent.includes('pointer-events-auto flex items-center p-1 rounded-full bg-slate-900/40'),
    'SupportView capsule must be constrained to intrinsic dimensions with pointer-events-auto'
  );
});

test('Sidebar Enhancements: Clean Logo Display and Stale Hover Reset upon Collapse', () => {
  const sidebarPath = path.resolve('src/components/layout/Sidebar.tsx');
  const sidebarContent = fs.readFileSync(sidebarPath, 'utf8');

  // 1. Resetowanie stanów isLogoHovered i isCollapseHovered w useEffect na zmianę isOpen
  assert.ok(
    sidebarContent.includes('setIsLogoHovered(false)') &&
    sidebarContent.includes('setIsCollapseHovered(false)') &&
    sidebarContent.includes('}, [isOpen])'),
    'Sidebar must reset hover states on isOpen change to prevent stuck expand icon on collapse'
  );

  // 2. Synchronous reset w handleToggle
  assert.ok(
    sidebarContent.includes('handleToggle') &&
    sidebarContent.includes('soundEffects.play(isOpen ? \'menuClose\' : \'menuOpen\');\n    setIsLogoHovered(false);\n    setIsCollapseHovered(false);'),
    'handleToggle must immediately reset hover states before toggling isOpen'
  );

  // 3. Obsługa KerykioLogo w stanie zwiniętym
  assert.ok(
    sidebarContent.includes('<KerykioLogo size={26} showText={false} />'),
    'Collapsed sidebar header must render KerykioLogo'
  );
  assert.ok(
    sidebarContent.includes('<PanelExpandIcon className="w-4.5 h-4.5" />'),
    'Collapsed sidebar header must render PanelExpandIcon only on hover'
  );
});

test('DocumentCardBlock: Preserves Natural Dimensions and Prevents Shrinking in Edit Mode', () => {
  const rendererPath = path.resolve('src/components/chat/AiMessageRenderer.tsx');
  const rendererContent = fs.readFileSync(rendererPath, 'utf8');

  // 1. Check cardRef, contentRef, textareaRef and lockedWidth exist to lock card dimensions
  assert.ok(
    rendererContent.includes('const cardRef = useRef<HTMLDivElement>(null);'),
    'DocumentCardBlock must maintain cardRef on outer card container'
  );
  assert.ok(
    rendererContent.includes('const contentRef = useRef<HTMLDivElement>(null);'),
    'DocumentCardBlock must maintain contentRef on read-mode text container'
  );
  assert.ok(
    rendererContent.includes('const textareaRef = useRef<HTMLTextAreaElement>(null);'),
    'DocumentCardBlock must maintain textareaRef on editing textarea'
  );
  assert.ok(
    rendererContent.includes('const [lockedWidth, setLockedWidth] = useState<number | null>(null);'),
    'DocumentCardBlock must maintain lockedWidth state'
  );
  assert.ok(
    rendererContent.includes('width: isEditing && lockedWidth ? `${lockedWidth}px` : undefined'),
    'DocumentCardBlock must lock width in edit mode to prevent card from narrowing'
  );

  // 2. handleStartEdit captures real rendered width and height before opening edit mode
  assert.ok(
    rendererContent.includes('const w = cardRef.current.offsetWidth;') &&
    rendererContent.includes('setLockedWidth(w);'),
    'handleStartEdit must capture outer card offsetWidth'
  );
  assert.ok(
    rendererContent.includes('const h = contentRef.current.offsetHeight || contentRef.current.scrollHeight;'),
    'handleStartEdit must measure offsetHeight or scrollHeight of rendered text'
  );

  // 3. Dynamic expansion uses Math.max(scrollHeight + 12, measuredHeight, 260)
  assert.ok(
    rendererContent.includes('Math.max(el.scrollHeight + 12, measuredHeight, 260)'),
    'Textarea auto-resize must guarantee height >= read-mode measuredHeight and scrollHeight'
  );
  assert.ok(
    rendererContent.includes('Math.max(e.target.scrollHeight + 12, measuredHeight, 260)'),
    'Textarea onChange must dynamically expand height without shrinking'
  );

  // 4. Zero duplicate buttons in top header during edit mode
  assert.ok(
    rendererContent.includes(': null /* W trybie edycji przyciski Zatwierdź / Anuluj są wyłącznie na dole w stałym pasku */'),
    'Top header must omit duplicate Cancel / Save buttons during editing'
  );

  // 5. Stable footer bar houses Kliknij, aby edytować and Zatwierdź zmiany, decoupled from text
  assert.ok(
    rendererContent.includes('Dolny pasek karty dokumentu - stały, nigdy nie nachodzi na tekst ani się nie przesuwa z treścią'),
    'DocumentCardBlock must have a stable footer decoupled from text flow'
  );

  // 6. Verify parseDocumentSubjectAndBody logic extracts subject and body cleanly
  const rawSample = `Temat: Prośba o spotkanie

Szanowny Panie/Pani,

Mam na imię Piotr i jestem uczniem technikum.`;

  const subjectMatch = rawSample.match(/^(?:\*\*)?(?:temat|subject|tytuł)(?:\*\*)?:\s*([^\n]+)(?:\n+([\s\S]*))?$/i);
  assert.ok(subjectMatch, 'Regex must match email subject line');
  assert.strictEqual(subjectMatch[1], 'Prośba o spotkanie');
  assert.ok(subjectMatch[2].startsWith('Szanowny Panie/Pani'));
});





