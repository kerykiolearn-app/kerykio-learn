import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';

describe('Tutor Maya History: Liquid Water Glass, Merged Playback Header & Animated Trash Suite', () => {
  const tutorViewPath = path.join(process.cwd(), 'src/components/tutor/TutorView.tsx');
  const tutorHistoryViewPath = path.join(process.cwd(), 'src/components/tutor/TutorHistoryView.tsx');
  const indexCssPath = path.join(process.cwd(), 'src/index.css');

  const tutorViewContent = fs.readFileSync(tutorViewPath, 'utf-8');
  const tutorHistoryViewContent = fs.readFileSync(tutorHistoryViewPath, 'utf-8');
  const indexCssContent = fs.readFileSync(indexCssPath, 'utf-8');

  it('1. TutorView: Main navigation header is genuinely floating (absolute top-0, pointer-events-none, z-30)', () => {
    assert.match(
      tutorViewContent,
      /<header className="absolute top-0 left-0 right-0 z-30 pt-2\.5 sm:pt-3\.5 px-3 sm:px-4 md:px-6 flex items-center justify-between pointer-events-none">/,
      'TutorView header must be absolute top-0 left-0 right-0 z-30 with pointer-events-none'
    );
  });

  it('2. TutorView: Underlying content container spans full height allowing content to glide under header', () => {
    assert.match(
      tutorViewContent,
      /<div className="flex-1 flex flex-col min-h-0 w-full h-full overflow-hidden relative">/,
      'TutorView main content container must have h-full relative'
    );
  });

  it('3. TutorHistoryView: Root container spans 100% viewport width with overflow-y-auto (universal scroll)', () => {
    assert.match(
      tutorHistoryViewContent,
      /<div className="flex-1 h-full w-full text-slate-100 overflow-y-auto overflow-x-hidden relative custom-scrollbar">/,
      'Root element of TutorHistoryView must have overflow-y-auto and full width/height'
    );
  });

  it('4. Liquid Water Glass Effect: Header elements use liquid-water-glass with optical blur, contrast, and saturation', () => {
    assert.match(
      tutorHistoryViewContent,
      /rounded-2xl sm:rounded-full liquid-water-glass/,
      'Main header capsule must use liquid-water-glass token'
    );
    assert.match(
      indexCssContent,
      /\.liquid-water-glass\s*\{[\s\S]*?backdrop-filter:\s*blur\(40px\)\s*saturate\(200%\)\s*contrast\(125%\)/,
      'CSS must define liquid-water-glass with 40px blur, 200% saturation, and 125% contrast for submerged water effect'
    );
  });

  it('5. Independent Floating Capsules: Header info, Zapis dialogu, and Kosz are separate floating objects', () => {
    // 1. Kapsułka z tematem, datą i wypowiedziami
    assert.match(
      tutorHistoryViewContent,
      /rounded-2xl sm:rounded-full liquid-water-glass[\s\S]*?\{dateStr\}[\s\S]*?\{msgCount\} wypowiedzi/,
      'Main session info must be an independent floating capsule with date, title, and msg count'
    );
    // 2. Oddzielna kapsułka Zapis dialogu
    assert.match(
      tutorHistoryViewContent,
      /handlePlayFullSession\(session\)[\s\S]*?group\/playall inline-flex items-center[\s\S]*?rounded-full[\s\S]*?liquid-water-glass/,
      'Zapis dialogu must be an independent floating capsule button that plays the full session'
    );
    // 3. Oddzielny obiekt Kosz
    assert.match(
      tutorHistoryViewContent,
      /group\/trash w-9 h-9 sm:w-10 sm:h-10 rounded-full liquid-water-glass/,
      'Kosz must be an independent floating circular capsule object'
    );
    // Verified separate second bar with dividing line is eliminated
    assert.doesNotMatch(
      tutorHistoryViewContent,
      /sticky top-\[72px\]/,
      'Old secondary sticky bar must be removed; merged into independent floating capsules'
    );
  });

  it('6. Audio Pre-buffering: Expanded session messages are prefetched into cache immediately without delay', () => {
    assert.match(
      tutorHistoryViewContent,
      /voiceService\.fetchAudioBlob\(textToFetch\)/,
      'Expanded session must prefetch audio blobs into memory cache'
    );
  });

  it('7. Message Bubbles: Maya speech playback button is a rounded capsule (rounded-full)', () => {
    assert.match(
      tutorHistoryViewContent,
      /inline-flex items-center gap-1\.5 px-3 py-1 rounded-full text-\[10px\] font-semibold transition-all duration-200 cursor-pointer shadow-sm hover:scale-105/,
      'Play button in assistant messages must be a rounded-full capsule'
    );
  });

  it('8. Usuń wszystko: Circular trash button tilts lid open and expands label with calm, slow, fluid motion', () => {
    assert.match(
      tutorHistoryViewContent,
      /duration-700 ease-\[cubic-bezier\(0\.16,1,0\.3,1\)\]/,
      'Must use slow and calm duration-700 with Apple fluid deceleration curve'
    );
    assert.match(
      tutorHistoryViewContent,
      /group-hover\/clearall:-rotate-\[30deg\]\s*group-hover\/clearall:-translate-y-1/,
      'Trash lid must rotate open smoothly on hover'
    );
    assert.match(
      tutorHistoryViewContent,
      /max-w-0 opacity-0[\s\S]*?group-hover\/clearall:max-w-\[130px\]\s*group-hover\/clearall:opacity-100/,
      'Label Usuń wszystko must smoothly expand out from max-w-0 to max-w-[130px]'
    );
  });

  it('9. Card Messages: Uses underwater-scroll-mask and diffused blur emergence at the bottom', () => {
    assert.match(
      tutorHistoryViewContent,
      /underwater-scroll-mask/,
      'Scroll container must use underwater-scroll-mask'
    );
    assert.match(
      tutorHistoryViewContent,
      /pointer-events-none sticky bottom-0 left-0 right-0 h-12 -mt-12 bg-gradient-to-t from-slate-950\/90 via-slate-950\/40 to-transparent backdrop-blur-\[3px\] rounded-b-3xl z-10/,
      'Bottom of the card must have diffused blur overlay gradient'
    );
  });

  it('10. Universal Click & Smooth Fluid Motion: Card expands on universal click with slow fluid easing and no white capsule borders', () => {
    // 1. Uniwersalny click na całą kartę
    assert.match(
      tutorHistoryViewContent,
      /if \(!isExpanded\)[\s\S]*?setExpandedSessionId\(session\.id\)/,
      'Clicking anywhere on the card container must expand the session'
    );
    // 2. Powolna, płynąca i gładka animacja rozwijania AnimatePresence
    assert.match(
      tutorHistoryViewContent,
      /height: \{ duration: 0\.65, ease: \[0\.16, 1, 0\.3, 1\] \}/,
      'Expansion must use slow, smooth and fluid 650ms height easing curve'
    );
    // 3. Brak ostrych białych obramowań i białych kapsułek
    assert.doesNotMatch(
      tutorHistoryViewContent,
      /ring-1 ring-purple-400\/25/,
      'No harsh ring border outline on card'
    );
    assert.doesNotMatch(
      tutorHistoryViewContent,
      /border-white\/20 hover:border-white\/30/,
      'No harsh white capsule border contours'
    );
  });
});
