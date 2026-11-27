import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { screenReader } from '../src/services/screenReaderService.ts';

const rootDir = process.cwd();

test('Fix 1 & 2: SettingsView opens on personalization and ProfileView opens on profile by default without sticky tutorial override', () => {
  const settingsSrc = fs.readFileSync(path.join(rootDir, 'src/components/settings/SettingsView.tsx'), 'utf8');
  const profileSrc = fs.readFileSync(path.join(rootDir, 'src/components/profile/ProfileView.tsx'), 'utf8');
  const appSrc = fs.readFileSync(path.join(rootDir, 'src/App.tsx'), 'utf8');

  assert.ok(settingsSrc.includes("const fallback: SettingsSection = isLockedByMode ? 'appearance' : 'personalization';"));
  assert.ok(settingsSrc.includes('onConsumeRequestedSection?.();'));
  assert.ok(profileSrc.includes("return parseProfileSubRoute(initialProfileSnap.subRoute, 'profile');"));
  assert.ok(profileSrc.includes('onConsumeInitialTab?.();'));
  assert.ok(profileSrc.includes('onConsumeRequestedTab?.();'));
  assert.ok(appSrc.includes("if (tab === 'settings') {\n            setTutorialSettingsSection(undefined);\n          }"));
  assert.ok(appSrc.includes("if (tab === 'profile') {\n            setTutorialProfileTab(undefined);\n            setProfileInitialTab(undefined);\n          }"));
});

test('Fix 3: Light theme sets proper bright gradient without dark boot override or white center dot, preserving Dark theme', () => {
  const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const themeUtilsSrc = fs.readFileSync(path.join(rootDir, 'src/utils/themeUtils.ts'), 'utf8');
  const indexCss = fs.readFileSync(path.join(rootDir, 'src/index.css'), 'utf8');

  assert.ok(indexHtml.includes('"theme":"light"'));
  assert.ok(indexHtml.includes('html.theme-light,\n      html.theme-light body'));
  assert.ok(themeUtilsSrc.includes("root.setAttribute('data-boot-theme', 'light')"));
  assert.ok(themeUtilsSrc.includes("root.removeAttribute('data-boot-theme')"));

  // White center dot removed from light theme gradient
  assert.ok(!indexCss.includes('radial-gradient(circle at 52% 52%, rgba(255, 255, 255, 0.72)'));
  // Unlayered light theme override exists after @layer base
  assert.ok(indexCss.includes('/* Gwarancja pierwszeństwa jasnego tła'));
  assert.ok(indexCss.includes('linear-gradient(150deg, #f6f9fe 0%, #edf2fb 48%, #e6eef9 100%)'));
  // Dark theme base background intact
  assert.ok(indexCss.includes('--bg-main: #070b14;'));
});

test('Fix 4 (Credit-safe): Aria screenReaderService uses local free Web Speech API without consuming ElevenLabs credits or changing Maya voice', () => {
  const srSrc = fs.readFileSync(path.join(rootDir, 'src/services/screenReaderService.ts'), 'utf8');
  const pluginSrc = fs.readFileSync(path.join(rootDir, 'viteKerykioPlugin.ts'), 'utf8');

  assert.ok(!srSrc.includes('/api/voice/tts'));
  assert.ok(!srSrc.includes('o2xdfKUpc1Bwq7RchZuW'));
  assert.ok(pluginSrc.includes("const MAYA_ELEVENLABS_VOICE_ID = 'iCzRDxXsrROcDYzWimM9';"));
  assert.ok(!pluginSrc.includes('o2xdfKUpc1Bwq7RchZuW'));

  const originalWindow = (globalThis as any).window;
  const originalSpeechUtterance = (globalThis as any).SpeechSynthesisUtterance;
  const spoken: string[] = [];
  let cancelCount = 0;

  (globalThis as any).window = {
    speechSynthesis: {
      cancel: () => {
        cancelCount += 1;
      },
      getVoices: () => [{ lang: 'pl-PL', name: 'Paulina' }],
      speak: (utt: any) => {
        spoken.push(utt.text);
      }
    }
  };
  (globalThis as any).SpeechSynthesisUtterance = class {
    text: string;
    lang = '';
    rate = 1;
    pitch = 1;
    voice: any = null;
    constructor(text: string) {
      this.text = text;
    }
  };

  try {
    screenReader.speak('Test darmowego czytnika Aria', true);
    assert.equal(cancelCount, 1);
    assert.deepEqual(spoken, ['Test darmowego czytnika Aria']);
  } finally {
    (globalThis as any).window = originalWindow;
    (globalThis as any).SpeechSynthesisUtterance = originalSpeechUtterance;
  }
});
