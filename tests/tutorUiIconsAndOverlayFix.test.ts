import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('Tutor Maya UI Refinements — Female Head Icons, Hover Animations & Left Overlay Tooltips', () => {
  const sidebarSrc = fs.readFileSync(path.resolve(__dirname, '../src/components/layout/Sidebar.tsx'), 'utf-8');
  const animatedIconsSrc = fs.readFileSync(
    path.resolve(__dirname, '../src/components/common/AnimatedNavIcons.tsx'),
    'utf-8'
  );
  const mayaPlusSrc = fs.readFileSync(path.resolve(__dirname, '../src/components/tutor/MayaPlusIcon.tsx'), 'utf-8');
  const tutorViewSrc = fs.readFileSync(path.resolve(__dirname, '../src/components/tutor/TutorView.tsx'), 'utf-8');
  const tutorHistorySrc = fs.readFileSync(
    path.resolve(__dirname, '../src/components/tutor/TutorHistoryView.tsx'),
    'utf-8'
  );

  it('1. Main menu (Sidebar & AnimatedTutorMayaIcon) uses MayaHeadIcon female head silhouette instead of Sparkles', () => {
    assert.ok(mayaPlusSrc.includes('export const MayaHeadIcon'), 'MayaHeadIcon must be exported');
    assert.ok(mayaPlusSrc.includes('<svg') && mayaPlusSrc.includes('viewBox="0 0 24 24"'), 'MayaHeadIcon renders vector SVG head');
    assert.ok(sidebarSrc.includes("{ id: 'tutor' as ActiveTab, label: 'Tutor Maya', icon: MayaHeadIcon }"));
    assert.ok(!sidebarSrc.includes('Sparkles'), 'Sidebar should no longer import or use Sparkles for Tutor Maya');
    assert.ok(animatedIconsSrc.includes('<MayaHeadIcon className={className} />'));
    assert.ok(!animatedIconsSrc.includes('Sparkles'));
  });

  it('2. Nowa sesja (MayaPlusIcon) combines female head (MayaHeadIcon) with animated plus badge', () => {
    assert.ok(mayaPlusSrc.includes('<MayaHeadIcon'));
    assert.ok(mayaPlusSrc.includes('<Plus className={plusClassName} />'));
    assert.ok(mayaPlusSrc.includes('group-hover/newsession:rotate-90'));
    assert.ok(mayaPlusSrc.includes('group-hover/newsession:-rotate-6'));
    assert.ok(!mayaPlusSrc.includes('Sparkles'));
  });

  it('3. Nowa sesja, Gear (Ustawienia), and Zakończ sesję have smooth hover animations', () => {
    assert.ok(tutorViewSrc.includes('group/newsession'));
    assert.ok(tutorHistorySrc.includes('group/newsession'));
    assert.ok(tutorViewSrc.includes('group/gear'));
    assert.ok(tutorViewSrc.includes('group-hover/gear:rotate-90'));
    assert.ok(tutorViewSrc.includes('group/endsession'));
    assert.ok(tutorViewSrc.includes('group-hover/endsession:translate-x-0.5'));
  });

  it('4. Left Quiz/Fiszki capsule & tooltip render as unclipped top-level overlay and dismiss immediately on click', () => {
    assert.ok(tutorViewSrc.includes('createPortal('));
    assert.ok(tutorViewSrc.includes('fixed z-[9999]'));
    assert.ok(tutorViewSrc.includes('onPointerDown={() => dismissHeaderTooltip(btn.id, true)}'));
    assert.ok(tutorViewSrc.includes('dismissHeaderTooltip(btn.id, true);\n                        e.currentTarget.blur();'));
    assert.ok(!tutorViewSrc.includes('group-focus-within/quizbtn:opacity-100'));
    assert.ok(!tutorViewSrc.includes('group-focus-within/deckbtn:opacity-100'));
  });
});
