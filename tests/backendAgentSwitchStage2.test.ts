import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadApiConfig, resolveMayaAgentConfig } from '../viteKerykioPlugin.ts';

const root = process.cwd();
const readSource = (relPath: string) => fs.readFileSync(path.join(root, relPath), 'utf8');

function walkFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

describe('STAGE 2 — Backend Agent Configuration (STANDARD_MAYA vs MAYA_LANGUAGE_PRACTICE)', () => {
  it('2.1 loadApiConfig preserves Standard Maya Agent ID and configures Language Practice Agent ID', () => {
    const cfg = loadApiConfig();
    assert.ok(cfg.elevenlabsAgentId, 'Standard Maya Agent ID must remain configured');
    assert.equal(
      cfg.elevenlabsLanguagePracticeAgentId,
      (process.env.ELEVENLABS_LANGUAGE_PRACTICE_AGENT_ID || 'agent_6401m6h42zgze17ammyt3fw0g28j').trim()
    );
  });

  it('2.2 resolveMayaAgentConfig switches cleanly between STANDARD_MAYA and MAYA_LANGUAGE_PRACTICE', () => {
    const cfg = {
      elevenlabsAgentId: 'agent_2301m7qfdp09ez4akgydte8pkgvf',
      elevenlabsLanguagePracticeAgentId: 'agent_6401m6h42zgze17ammyt3fw0g28j'
    };

    const defRes = resolveMayaAgentConfig(undefined, cfg);
    assert.equal(defRes.ok, true);
    if (defRes.ok) {
      assert.equal(defRes.agentMode, 'STANDARD_MAYA');
      assert.equal(defRes.agentId, 'agent_2301m7qfdp09ez4akgydte8pkgvf');
      assert.equal(defRes.displayName, 'Maya');
    }

    const langRes = resolveMayaAgentConfig('MAYA_LANGUAGE_PRACTICE', cfg);
    assert.equal(langRes.ok, true);
    if (langRes.ok) {
      assert.equal(langRes.agentMode, 'MAYA_LANGUAGE_PRACTICE');
      assert.equal(langRes.agentId, 'agent_6401m6h42zgze17ammyt3fw0g28j');
      assert.equal(langRes.displayName, 'Maya Language Practice Tutor');
    }
  });

  it('2.3 resolveMayaAgentConfig rejects invalid or spoofed agent modes', () => {
    const cfg = {
      elevenlabsAgentId: 'agent_std',
      elevenlabsLanguagePracticeAgentId: 'agent_lang'
    };

    const bad = resolveMayaAgentConfig('SPOOFED_MODE', cfg);
    assert.equal(bad.ok, false);
    if (!bad.ok) {
      assert.equal(bad.error, 'INVALID_AGENT_MODE');
    }
  });

  it('2.4 Language Practice Agent ID is never exposed or hardcoded inside frontend src/ files', () => {
    const srcFiles = walkFiles(path.join(root, 'src'));
    for (const file of srcFiles) {
      const content = fs.readFileSync(file, 'utf8');
      assert.equal(
        content.includes('agent_6401m6h42zgze17ammyt3fw0g28j'),
        false,
        `Frontend file ${file} must not expose the Language Practice Agent ID`
      );
    }
  });

  it('2.5 Backend /api/tutor/maya/session enforces resolveMayaAgentConfig and skips standard overrides for Language Practice', () => {
    const pluginSrc = readSource('viteKerykioPlugin.ts');
    assert.match(pluginSrc, /const resolvedAgent = resolveMayaAgentConfig\(body\?\.agentMode, config\);/);
    assert.match(pluginSrc, /const isLanguagePracticeAgent = resolvedAgent\.agentMode === 'MAYA_LANGUAGE_PRACTICE';/);
    assert.match(pluginSrc, /agentMode: resolvedAgent\.agentMode,/);
    assert.match(pluginSrc, /agentDisplayName: resolvedAgent\.displayName,/);
    assert.match(pluginSrc, /const overrides = isLanguagePracticeAgent[\s\S]{0,60}\? undefined/);
    assert.match(pluginSrc, /agentId: isLanguagePracticeAgent \? undefined : elevenlabsAgentId,/);
    assert.match(pluginSrc, /greetingText: isLanguagePracticeAgent \? undefined : greetingText/);
    assert.equal(pluginSrc.includes('config.elevenlabsAgentId || body.agentId'), false);
  });
});
