import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileQuotaService } from '../src/services/fileQuotaService.ts';
import { fileGenerationService } from '../src/services/fileGenerationService.ts';
import { buildZip } from '../src/utils/zipBuilder.ts';
import { PersonalizationEngine } from '../src/services/personalizationEngine.ts';

test('Stage 4 — Rozdział 11: File Quota Lifecycle & Cumulative 5-File Limit', async () => {
  fileQuotaService.resetForTesting();

  // 1. Initial State: New user / Guest has 5 available, 0 used
  const initial = fileQuotaService.getQuota();
  assert.strictEqual(initial.limit, 5, 'Limit must be 5 files');
  assert.strictEqual(initial.used, 0, 'Used count must initially be 0');
  assert.strictEqual(initial.remaining, 5, 'Remaining count must initially be 5');
  assert.strictEqual(fileQuotaService.canGenerate(), true, 'Should allow generation when remaining > 0');

  // 2. Successful generation 1 (PDF)
  const res1 = await fileQuotaService.recordSuccessfulGeneration({
    fileId: 'file_pdf_1',
    type: 'pdf',
    title: 'Sprawdzian z matematyki'
  });
  assert.strictEqual(res1.success, true);
  assert.strictEqual(res1.quota.used, 1);
  assert.strictEqual(res1.quota.remaining, 4);

  // 3. Duplicate download of the same file must NOT consume an additional quota slot
  const resDuplicate = await fileQuotaService.recordSuccessfulGeneration({
    fileId: 'file_pdf_1',
    type: 'pdf',
    title: 'Sprawdzian z matematyki'
  });
  assert.strictEqual(resDuplicate.success, true);
  assert.strictEqual(resDuplicate.quota.used, 1, 'Duplicate must not increment used count');
  assert.strictEqual(resDuplicate.quota.remaining, 4);

  // 4. Generate 4 more files to reach exact limit 5
  await fileQuotaService.recordSuccessfulGeneration({ fileId: 'file_docx_2', type: 'docx', title: 'Notatka z biologii' });
  await fileQuotaService.recordSuccessfulGeneration({ fileId: 'file_xlsx_3', type: 'xlsx', title: 'Budżet projektu' });
  await fileQuotaService.recordSuccessfulGeneration({ fileId: 'file_pptx_4', type: 'pptx', title: 'Prezentacja z historii' });
  const res5 = await fileQuotaService.recordSuccessfulGeneration({ fileId: 'file_pdf_5', type: 'pdf', title: 'Zadania fizyka' });

  assert.strictEqual(res5.success, true);
  assert.strictEqual(res5.quota.used, 5, 'Used count must be 5');
  assert.strictEqual(res5.quota.remaining, 0, 'Remaining count must be 0');
  assert.strictEqual(fileQuotaService.canGenerate(), false, 'canGenerate must return false at limit');

  // 5. 6th file must be strictly rejected
  const res6 = await fileQuotaService.recordSuccessfulGeneration({
    fileId: 'file_pdf_6',
    type: 'pdf',
    title: 'Dodatkowy plik po limicie'
  });
  assert.strictEqual(res6.success, false, 'Must reject 6th generation attempt');
  assert.strictEqual(res6.quota.used, 5, 'Used count must remain capped at 5');
  assert.strictEqual(res6.quota.remaining, 0);
  assert.ok(res6.error?.includes('limit 5'), 'Must return polite limit error message');

  // Cleanup
  fileQuotaService.resetForTesting();
});

test('Stage 4 — Rozdział 10: ZipBuilder & OpenXML File Packaging', () => {
  // Verify ZipBuilder produces valid ZIP binary structure
  const testFiles = [
    { name: '[Content_Types].xml', content: '<?xml version="1.0"?><Types/>' },
    { name: 'word/document.xml', content: '<w:document><w:body><w:p/></w:body></w:document>' }
  ];

  const zipBuffer = buildZip(testFiles);
  assert.ok(zipBuffer instanceof Uint8Array, 'Output must be Uint8Array');
  assert.ok(zipBuffer.length > 50, 'ZIP buffer must not be empty');

  // Verify Local File Header signature (0x04034b50 -> 0x50, 0x4b, 0x03, 0x04 in Little Endian)
  assert.strictEqual(zipBuffer[0], 0x50);
  assert.strictEqual(zipBuffer[1], 0x4b);
  assert.strictEqual(zipBuffer[2], 0x03);
  assert.strictEqual(zipBuffer[3], 0x04);

  // Verify fileGenerationService provides download methods for all 4 formats
  assert.strictEqual(typeof fileGenerationService.downloadPdf, 'function');
  assert.strictEqual(typeof fileGenerationService.downloadDocx, 'function');
  assert.strictEqual(typeof fileGenerationService.downloadXlsx, 'function');
  assert.strictEqual(typeof fileGenerationService.downloadPptx, 'function');
});

test('Stage 4 — Rozdział 11 & 13: Personalization Engine Prompt Quota & Image Restrictions', () => {
  fileQuotaService.resetForTesting();

  const promptWithQuota = PersonalizationEngine.buildSystemPrompt({
    profile: {
      preferredName: 'Michał',
      educationLevel: 'high_school'
    }
  });

  // Prompt must contain real-time quota
  assert.ok(
    promptWithQuota.includes('DOKUMENTY EDUKACYJNE I ŚCISŁY LIMIT 5 PLIKÓW'),
    'Prompt must contain Educational Documents section'
  );
  assert.ok(
    promptWithQuota.includes('POZOSTAŁO: 5') || promptWithQuota.includes('5 z 5 dostępnych'),
    'Prompt must inform model about remaining capacity'
  );
  assert.ok(
    promptWithQuota.includes('KATEGORYCZNIE ZAKAZANE jest twierdzenie, że limit został osiągnięty'),
    'Prompt must prevent false "limit reached" hallucination'
  );

  // Educational image generation policy (Rozdział 13)
  assert.ok(
    promptWithQuota.includes('GENEROWANIE GRAFIK, ILUSTRACJI I SCHEMATÓW NAUKOWYCH (ROZDZIAŁ 13)'),
    'Prompt must enforce educational image generator section'
  );
  assert.ok(
    promptWithQuota.includes('Kategorycznie odmawiaj grafik rozrywkowych'),
    'Prompt must forbid memes and entertainment portraits'
  );

  fileQuotaService.resetForTesting();
});

test('Stage 4 — Rozdział 10 & 13: Educational Image & In-Chat Office Studio Audit', () => {
  // 1. Audit EducationalImageBlock
  const imageBlockPath = path.resolve('src/components/chat/EducationalImageBlock.tsx');
  assert.ok(fs.existsSync(imageBlockPath), 'EducationalImageBlock.tsx must exist');
  const imageBlockContent = fs.readFileSync(imageBlockPath, 'utf8');
  assert.ok(imageBlockContent.includes('/api/chat/generate-image'), 'Must connect to generate-image endpoint');
  assert.ok(imageBlockContent.includes('Generowanie ilustracji naukowej'), 'Must display honest progress text');
  assert.ok(imageBlockContent.includes('Powiększ'), 'Must offer zoom/full-size action');
  assert.ok(imageBlockContent.includes('Pobierz'), 'Must offer image download action');

  // 2. Audit Slim Liquid Glass Capsule File Block in EducationalFileBlock
  const blockPath = path.resolve('src/components/chat/EducationalFileBlock.tsx');
  const blockContent = fs.readFileSync(blockPath, 'utf8');
  assert.ok(blockContent.includes('Wygenerowano plik, jest gotowy do pobrania'), 'Must show clean ready-to-download notification');
  assert.ok(blockContent.includes('rounded-full'), 'Must use capsule shape');
  assert.ok(blockContent.includes('liquid-water-glass'), 'Must use liquid glass effect');
  assert.ok(blockContent.includes('filename'), 'Must render clean file name with extension');
  assert.ok(blockContent.includes('handleDownload'), 'Must execute physical download upon click');

  // 3. Audit AiMessageRenderer image blocks
  const rendererPath = path.resolve('src/components/chat/AiMessageRenderer.tsx');
  const rendererContent = fs.readFileSync(rendererPath, 'utf8');
  assert.ok(rendererContent.includes('EducationalImageBlock'), 'Must import EducationalImageBlock');
  assert.ok(rendererContent.includes('educational_image'), 'Must support educational_image block type');
});

test('Stage 4 — Source Code Audit: EducationalFileBlock & AiMessageRenderer', () => {
  const rendererPath = path.resolve('src/components/chat/AiMessageRenderer.tsx');
  const rendererContent = fs.readFileSync(rendererPath, 'utf8');

  assert.ok(rendererContent.includes('EducationalFileBlock'), 'Must import EducationalFileBlock');
  assert.ok(rendererContent.includes('educational_file'), 'Must define educational_file block type');

  const blockPath = path.resolve('src/components/chat/EducationalFileBlock.tsx');
  assert.ok(fs.existsSync(blockPath), 'EducationalFileBlock.tsx must exist');
  const blockContent = fs.readFileSync(blockPath, 'utf8');

  assert.ok(blockContent.includes('Dokument PDF'), 'Must render PDF badge');
  assert.ok(blockContent.includes('Dokument Word (.docx)'), 'Must render Word badge');
  assert.ok(blockContent.includes('Arkusz Excel (.xlsx)'), 'Must render Excel badge');
  assert.ok(blockContent.includes('Prezentacja PowerPoint (.pptx)'), 'Must render PowerPoint badge');
  assert.ok(blockContent.includes('Pozostało'), 'Must render remaining files counter');
  assert.ok(blockContent.includes('Pobierz'), 'Must render download action button');
});
