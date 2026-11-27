import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const readSrc = (relPath: string) => fs.readFileSync(path.join(rootDir, relPath), 'utf8');

describe('Nauka Module — Global Liquid Glass Dropdown Animation Integration', () => {
  it('LiquidGlassSelect and LiquidGlassCombobox do not block Fluid Motion on options and avoid upward transform conflict', () => {
    const selectTsx = readSrc('src/components/common/LiquidGlassSelect.tsx');
    const engineTs = readSrc('src/utils/fluidMotionEngine.ts');

    assert.doesNotMatch(selectTsx, /role="listbox"[\s\S]{0,120}data-fluid-motion="off"/);
    assert.match(selectTsx, /role="option"[\s\S]{0,180}data-fluid-tier="control"/);
    assert.match(selectTsx, /transformOrigin:\s*pos\.openUpward \? 'bottom center' : 'top center'/);
    assert.doesNotMatch(selectTsx, /translateY\(-100%\)/);
    assert.doesNotMatch(selectTsx, /formula-scroll/);
    assert.match(selectTsx, /no-scrollbar/);
    assert.match(selectTsx, /window\.addEventListener\('keydown',\s*handleGlobalEscape,\s*true\)/);
    assert.match(engineTs, /:not\(\.liquid-glass-select-menu\)/);
  });

  it('LearningView AI topic suggestions dropdown uses AnimatePresence + global Liquid Glass classes', () => {
    const learningTsx = readSrc('src/components/learning/LearningView.tsx');
    const topicBlockStart = learningTsx.indexOf('Pływający dropdown autouzupełniania');
    const topicBlock = learningTsx.slice(topicBlockStart, topicBlockStart + 4200);

    assert.ok(topicBlockStart > 0);
    assert.match(learningTsx, /useMotionPreferences/);
    assert.match(topicBlock, /<AnimatePresence>/);
    assert.match(topicBlock, /<motion\.div/);
    assert.match(topicBlock, /liquid-glass-select-menu/);
    assert.match(topicBlock, /no-scrollbar/);
    assert.match(topicBlock, /role="option"[\s\S]{0,180}data-fluid-tier="control"/);
    assert.doesNotMatch(topicBlock, /custom-scrollbar/);
  });
});
