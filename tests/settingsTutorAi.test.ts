import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('Settings Tutor AI & Unified Parameters (Stage 3)', () => {
  const settingsViewPath = path.resolve(process.cwd(), 'src/components/settings/SettingsView.tsx');

  it('1. Preferred explanation method uses capsule-shaped Liquid Glass selection with all 5 options', () => {
    const code = fs.readFileSync(settingsViewPath, 'utf-8');

    assert.ok(
      code.includes('role="radiogroup" aria-label="Preferowana metoda wyjaśnień"'),
      'Preferred explanation method must use accessible radiogroup'
    );
    assert.ok(
      code.includes('settings-capsule-pill'),
      'Explanation method options must use settings-capsule-pill styling'
    );
    ['auto', 'simple', 'step_by_step', 'detailed', 'socratic'].forEach((id) => {
      assert.ok(code.includes(`id: '${id}'`), `Explanation method must preserve option '${id}'`);
    });
  });

  it('2. Unified response parameters use capsule pills without translating parent rows', () => {
    const code = fs.readFileSync(settingsViewPath, 'utf-8');

    assert.ok(
      code.includes('Zunifikowane parametry stylu odpowiedzi i tempa'),
      'Unified response parameters section must be preserved'
    );
    // Count settings-capsule-pill usages across explanation method, 4 unified parameters, and check questions
    const pillMatches = code.match(/settings-capsule-pill/g) || [];
    assert.ok(
      pillMatches.length >= 6,
      `Expected at least 6 settings-capsule-pill usages across Tutor AI controls, found ${pillMatches.length}`
    );
  });

  it('3. Dynamic difficulty adaptation and comprehension questions are two independent floating capsules', () => {
    const code = fs.readFileSync(settingsViewPath, 'utf-8');

    assert.ok(
      !code.includes('{/* Przełączniki adaptacji */}\n                <div className="settings-section-card p-6 space-y-4 shadow-lg">'),
      'Dynamic adaptation and comprehension questions must NOT be enclosed inside one large card'
    );
    assert.ok(
      code.includes('aria-label="Dynamiczna adaptacja do trudności"'),
      'Dynamic adaptation must be an independent toggle capsule'
    );
    assert.ok(
      code.includes('settings-switch-peer') && code.includes('settings-switch-track'),
      'Dynamic adaptation toggle must use Liquid Glass switch classes'
    );
    assert.ok(
      code.includes('aria-label="Częstotliwość pytań sprawdzających zrozumienie"'),
      'Comprehension questions must be an independent floating capsule with radiogroup pills'
    );
    ['never', 'occasional', 'frequent', 'every_turn'].forEach((freq) => {
      assert.ok(code.includes(`id: '${freq}'`), `Comprehension questions must preserve frequency '${freq}'`);
    });
  });
});
