import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('Stage 5 — Tutor Maya Interface, Layout and Visual Preferences', () => {
  const modalFile = path.resolve(__dirname, '../src/components/tutor/TutorSettingsModal.tsx');
  const viewFile = path.resolve(__dirname, '../src/components/tutor/TutorView.tsx');

  const modalSource = fs.readFileSync(modalFile, 'utf-8');
  const viewSource = fs.readFileSync(viewFile, 'utf-8');

  it('1. Removes unwanted star/asterisk next to the first selected focus subject', () => {
    // There should be no Star icon rendered inside focusSubjects.map
    assert.equal(modalSource.includes('{idx === 0 && <Star'), false);
    assert.doesNotMatch(modalSource, /focusSubjects\.map\(\(sub,\s*idx\)\s*=>[\s\S]*?<Star/);
  });

  it('2. Provides distinct, liquid-glass accent classes on primary save buttons for all 4 modal types', () => {
    // Engine -> Indigo liquid glass
    assert.ok(modalSource.includes("saveBtnClass: 'smoked-liquid-glass bg-indigo-500/25"));
    // Voice -> Purple liquid glass
    assert.ok(modalSource.includes("saveBtnClass: 'smoked-liquid-glass bg-purple-500/25"));
    // Personalization / Subjects -> Emerald liquid glass
    assert.ok(modalSource.includes("saveBtnClass: 'smoked-liquid-glass bg-emerald-500/25"));
    // Pedagogy / Style & Tempo -> Amber liquid glass
    assert.ok(modalSource.includes("saveBtnClass: 'smoked-liquid-glass bg-amber-500/25"));
    // Save button applies headerMeta.saveBtnClass
    assert.ok(modalSource.includes('${headerMeta.saveBtnClass}'));
  });

  it('3. AI Engine selection cards prevent hover clipping and container overflow', () => {
    // Scroll container has padding to give shadow and elevation breathing room
    assert.ok(modalSource.includes('px-2 py-2 bg-transparent'));
    // Engine cards use smooth directional Fluid Motion without upward hover-lift or horizontal scale clipping
    assert.ok(modalSource.includes("engine === 'kerykio'"));
    assert.ok(modalSource.includes("engine === 'elevenlabs'"));
    assert.equal(modalSource.includes('hover:-translate-y-0.5'), false);
    assert.equal(modalSource.includes("hover:scale-[1.01] active:scale-[0.99] backdrop-blur-2xl smoked-liquid-glass ${\n                      engine === 'kerykio'"), false);
  });

  it('4. Subjects, goals and pills have clear filled accent contrast when selected', () => {
    // Selected focus subjects have emerald filled accent
    assert.ok(modalSource.includes('bg-emerald-500/30 text-emerald-100 border-emerald-400/50'));
    // Active pills have emerald accent
    assert.ok(modalSource.includes('bg-emerald-500/25 border border-emerald-400/40 text-emerald-100'));
    // Selected goals have purple filled accent
    assert.ok(modalSource.includes('bg-purple-500/30 text-purple-100 border-purple-400/50'));
    // Active goal pills have purple accent
    assert.ok(modalSource.includes('bg-purple-500/25 border border-purple-400/40 text-purple-100'));
  });

  it('5. Pedagogy section: selected options highlighted and "Zaawansowany" option prevents overflow', () => {
    // Pedagogy selected styles use amber accent
    assert.ok(modalSource.includes('bg-amber-500/20 border-amber-400/50'));
    // Difficulty level button has truncate and min-w-0 to prevent "Zaawansowany" from clipping
    assert.ok(modalSource.includes('truncate tracking-tight'));
    assert.ok(modalSource.includes('min-w-0'));
  });

  it('6. TutorView header and main layout eliminate full-width strip and clipping of lighting/glow', () => {
    // Header container is pointer-events-none floating without rigid panel
    assert.ok(viewSource.includes('<header className="absolute top-0 left-0 right-0 z-30 pt-2.5 sm:pt-3.5 px-3 sm:px-4 md:px-6 flex items-center justify-between pointer-events-none">'));
    // Live tab and main container have overflow-visible to let Maya aura glow unclipped
    assert.ok(viewSource.includes('className="flex-1 flex flex-col min-h-0 w-full overflow-visible pt-14 sm:pt-16"'));
    assert.ok(viewSource.includes('<main className="flex-1 flex flex-col items-center justify-between p-3 sm:p-6 relative z-10 overflow-visible">'));
    // Quiz & Deck tooltips render as top-level z-[9999] portal overlays and clear immediately on click without sticky focus-within
    assert.ok(viewSource.includes('createPortal('));
    assert.ok(viewSource.includes('role="tooltip"'));
    assert.ok(viewSource.includes('fixed z-[9999] px-2.5 py-1 rounded-full smoked-liquid-glass bg-slate-900/95 border border-white/15 text-[10px] text-white font-medium whitespace-nowrap pointer-events-none'));
    assert.ok(!viewSource.includes('group-focus-within/quizbtn:opacity-100'));
    assert.ok(!viewSource.includes('group-focus-within/deckbtn:opacity-100'));
  });

  it('7. Microphone button transitions smoothly with Framer Motion AnimatePresence', () => {
    // Verify AnimatePresence wraps mic states
    assert.ok(viewSource.includes('key="mic-inactive"'));
    assert.ok(viewSource.includes('key="mic-active"'));
    assert.ok(viewSource.includes('WYCISZONO'));
    assert.ok(viewSource.includes('Nasłuch'));
  });
});
