import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const indexCss = fs.readFileSync(path.join(rootDir, 'src/index.css'), 'utf8');
const appSrc = fs.readFileSync(path.join(rootDir, 'src/App.tsx'), 'utf8');
const animatedNavIconsSrc = fs.readFileSync(path.join(rootDir, 'src/components/common/AnimatedNavIcons.tsx'), 'utf8');
const chatHeaderIconsSrc = fs.readFileSync(path.join(rootDir, 'src/components/chat/ChatHeaderIcons.tsx'), 'utf8');
const floatingNavSrc = fs.readFileSync(path.join(rootDir, 'src/components/common/FloatingCapsuleNav.tsx'), 'utf8');
const chatViewSrc = fs.readFileSync(path.join(rootDir, 'src/components/chat/ChatView.tsx'), 'utf8');
const sidebarSrc = fs.readFileSync(path.join(rootDir, 'src/components/layout/Sidebar.tsx'), 'utf8');

test('Stage 7: CSS separates html.reduced-motion (120ms feedback, no spatial jumps) from html.deleted-motion (0s none)', () => {
  assert.ok(indexCss.includes('@keyframes fmReducedFadeIn'), 'Should define opacity-only fade keyframe for reduced motion');
  assert.ok(
    indexCss.includes('html.reduced-motion *,\nhtml.reduced-motion *::before,\nhtml.reduced-motion *::after') ||
      indexCss.includes('html.reduced-motion *,\r\nhtml.reduced-motion *::before,\r\nhtml.reduced-motion *::after'),
    'Should scope reduced-motion rules cleanly'
  );
  assert.ok(
    indexCss.includes('transition-duration: 120ms !important;'),
    'Reduced motion should preserve smooth 120ms color/opacity/switch transitions'
  );
  assert.ok(
    indexCss.includes('html.reduced-motion .settings-switch-track::after'),
    'Reduced motion should animate switch thumb smoothly in 120ms without spring bounce'
  );
  assert.ok(
    indexCss.includes('html.reduced-motion button:not(:disabled):not([aria-disabled="true"]):active'),
    'Reduced motion should keep subtle active button feedback'
  );

  // Deleted motion must stay completely 0s / none
  const deletedStart = indexCss.indexOf('html.deleted-motion *,');
  assert.ok(deletedStart !== -1, 'html.deleted-motion * block must exist');
  const deletedBlock = indexCss.slice(deletedStart, deletedStart + 420);
  assert.ok(
    deletedBlock.includes('animation: none !important;') &&
      deletedBlock.includes('transition: none !important;') &&
      deletedBlock.includes('transition-duration: 0s !important;'),
    'Deleted motion must enforce 0s / none transitions and animations'
  );
});

test('Stage 7: App MotionConfig distinguishes deletedMotion (0s) from reducedMotion (0.12s)', () => {
  assert.ok(
    appSrc.includes('settings.deletedMotion') &&
      appSrc.includes('{ duration: 0 }') &&
      appSrc.includes('{ duration: 0.12, ease: \'easeOut\' }'),
    'App.tsx MotionConfig must use 0s for deletedMotion and 0.12s easeOut for reducedMotion'
  );
});

test('Stage 7: Interactive icons and navigation components wire useMotionPreferences consistently', () => {
  assert.ok(animatedNavIconsSrc.includes('function useIconMotion()'), 'AnimatedNavIcons should centralize motion mode');
  assert.ok(!animatedNavIconsSrc.includes('React.FC<FallingCardsIconProps>') || animatedNavIconsSrc.includes('if (isActive || instant || reduced)'), 'FallingCardsIcon must honor reduced/deleted motion');
  assert.ok(chatHeaderIconsSrc.includes('useMotionPreferences'), 'ChatHeaderIcons must connect useMotionPreferences');
  assert.ok(floatingNavSrc.includes('softReducedMotion') && floatingNavSrc.includes('duration: 0.12'), 'FloatingCapsuleNav should soften pill transition to 0.12s under reduced motion');
  assert.ok(chatViewSrc.includes('useMotionPreferences') && chatViewSrc.includes('deletedMotion || reducedMotion'), 'ChatView plus button must honor motion preferences');
  assert.ok(sidebarSrc.includes('useMotionPreferences'), 'Sidebar collapse icon must honor motion preferences');
});
