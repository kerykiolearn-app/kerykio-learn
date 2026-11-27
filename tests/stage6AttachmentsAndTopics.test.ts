import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { activityService } from '../src/services/activityService.ts';
import { mayaLiveService } from '../src/services/mayaLiveService.ts';
import type { Attachment } from '../src/types/index.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('STAGE 6: Attachments and Subject/Topic Detection (Chapters 17, 19, 20)', () => {
  const viewFile = path.resolve(__dirname, '../src/components/tutor/TutorView.tsx');
  const serverPyFile = path.resolve(__dirname, '../backend/server.py');
  const vitePluginFile = path.resolve(__dirname, '../viteKerykioPlugin.ts');

  const viewSource = fs.readFileSync(viewFile, 'utf-8');
  const serverPySource = fs.readFileSync(serverPyFile, 'utf-8');
  const vitePluginSource = fs.readFileSync(vitePluginFile, 'utf-8');

  it('1. TutorView supports image and document attachments with up to 5 files and file-type detection', () => {
    // File input accepts images and documents
    assert.ok(viewSource.includes('accept="image/*,.pdf,.txt,.md,.csv,.json,.doc,.docx"'));
    // Limits to 5 attachments with user-friendly alert
    assert.ok(viewSource.includes('Maksymalna liczba') || viewSource.includes('maksymalnie 5'));
    // Informs user on unsupported format
    assert.ok(viewSource.includes('nie jest obsługiwany'));
    // Renders document icon (FileText) for non-image files
    assert.ok(viewSource.includes('<FileText'));
    // Attachment tray shows label for materials
    assert.ok(viewSource.includes('Załączone materiały'));
  });

  it('2. Backend server.py and viteKerykioPlugin.ts forward attachments to AI models', () => {
    // server.py TutorRequest model includes attachments
    assert.ok(serverPySource.includes('attachments: Optional[List[Dict[str, Any]]]'));
    // server.py processes attachments for OpenAI (image_url and documents)
    assert.ok(serverPySource.includes('req.attachments'));
    assert.ok(serverPySource.includes('image_url'));
    // server.py processes attachments for Gemini
    assert.ok(serverPySource.includes('Part.from_bytes'));
    // viteKerykioPlugin passes up to 5 attachments
    assert.ok(vitePluginSource.includes('body.attachments.slice(0, 5)'));
    // viteKerykioPlugin recognizes document content
    assert.ok(vitePluginSource.includes('[Załączony dokument:'));
  });

  it('3. Enforces max 5 attachments and persists them across conversational turns in mayaLiveService', () => {
    mayaLiveService.clearSessionAttachments();

    const atts: Attachment[] = [
      { id: '1', name: 'zadanie1.png', url: 'data:image/png;base64,abc1', type: 'image' },
      { id: '2', name: 'zadanie2.png', url: 'data:image/png;base64,abc2', type: 'image' },
      { id: '3', name: 'notatka.pdf', url: 'data:application/pdf;base64,pdf3', type: 'file' },
      { id: '4', name: 'kod.py', url: '', type: 'file', content: 'def solve(): pass' },
      { id: '5', name: 'dane.csv', url: '', type: 'file', content: 'col1,col2\n1,2' },
      { id: '6', name: 'szosty.png', url: 'data:image/png;base64,extra', type: 'image' }
    ];

    mayaLiveService.setSessionAttachments(atts);
    const sessionAtts = mayaLiveService.getSessionAttachments();
    assert.equal(sessionAtts.length, 5);
    assert.equal(sessionAtts[0].name, 'zadanie1.png');
    assert.equal(sessionAtts[4].name, 'dane.csv');
    assert.equal(sessionAtts.some((a) => a.name === 'szosty.png'), false);

    // Multi-turn persistence check: attachments remain in session until explicitly cleared
    assert.equal(mayaLiveService.getSessionAttachments().length, 5);
    mayaLiveService.clearSessionAttachments();
    assert.equal(mayaLiveService.getSessionAttachments().length, 0);
  });

  it('4. Correctly classifies academic disciplines: Prawo, Weterynaria, Języki obce', () => {
    // Prawo
    const law = activityService.detectEducationalTopic('Jak wygląda odpowiedzialność deliktowa w kodeksie cywilnym?');
    assert.equal(law.isEducational, true);
    assert.equal(law.subject, 'Prawo');
    assert.equal(law.topic, 'Odpowiedzialność deliktowa');

    // Weterynaria i medycyna
    const vet = activityService.detectEducationalTopic('Jakie są objawy i profilaktyka wścieklizny oraz szczepienia u psa?');
    assert.equal(vet.isEducational, true);
    assert.equal(vet.subject, 'Weterynaria i medycyna');
    assert.equal(vet.topic, 'Profilaktyka i choroby zakaźne');

    // Język japoński
    const japanese = activityService.detectEducationalTopic('Wytłumacz mi znaki kanji w języku japońskim');
    assert.equal(japanese.isEducational, true);
    assert.equal(japanese.subject, 'Język japoński');
    assert.equal(japanese.topic, 'Znaki Kanji');

    // Język niemiecki
    const german = activityService.detectEducationalTopic('Kiedy stosujemy der die das oraz akkusativ i dativ?');
    assert.equal(german.isEducational, true);
    assert.equal(german.subject, 'Język niemiecki');
    assert.equal(german.topic, 'Rodzajniki i przypadki (Deklination)');
  });

  it('5. Distinguishes broad subject from specific lesson topic without truncated word roots', () => {
    // English conditionals
    const english = activityService.detectEducationalTopic('Czy możesz wytłumaczyć mi okresy warunkowe conditionals w angielskim?');
    assert.equal(english.isEducational, true);
    assert.equal(english.subject, 'Język angielski');
    assert.equal(english.topic, 'Okresy warunkowe (Conditionals)');
    assert.notEqual(english.topic, english.subject);

    // Math derivatives
    const math = activityService.detectEducationalTopic('Jak obliczyć pochodne funkcji złożonej?');
    assert.equal(math.isEducational, true);
    assert.equal(math.subject, 'Matematyka');
    assert.equal(math.topic, 'Pochodne i rachunek różniczkowy');
    assert.notEqual(math.topic, 'Pochodn'); // No truncated root

    // Physics dynamics
    const physics = activityService.detectEducationalTopic('Wyjaśnij zasady dynamiki Newtona');
    assert.equal(physics.isEducational, true);
    assert.equal(physics.subject, 'Fizyka');
    assert.equal(physics.topic, 'Dynamika i zasady Newtona');
  });

  it('6. Never returns "Rozmowa głosowa z tutorem AI" or casual chitchat as an educational topic', () => {
    const casual1 = activityService.detectEducationalTopic('Cześć co tam u ciebie słychać?');
    assert.equal(casual1.isEducational, false);

    const casual2 = activityService.detectEducationalTopic('Dzięki, super, pa!');
    assert.equal(casual2.isEducational, false);

    const general = activityService.detectEducationalTopic('Wytłumacz mi jak powstał wszechświat');
    assert.equal(general.isEducational, true);
    assert.doesNotMatch(general.topic || '', /rozmowa\s*z\s*tutorem/i);
    assert.doesNotMatch(general.topic || '', /rozmowa\s*głosowa/i);
  });
});
