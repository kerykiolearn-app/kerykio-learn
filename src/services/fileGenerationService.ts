import { buildZip, type ZipEntry } from '../utils/zipBuilder.ts';
import { fileQuotaService } from './fileQuotaService.ts';

export interface DocumentSection {
  heading: string;
  content: string;
  table?: {
    headers: string[];
    rows: (string | number)[][];
  };
}

export interface SheetData {
  name: string;
  headers: string[];
  rows: (string | number)[][];
}

export interface SlideData {
  slideNumber: number;
  title: string;
  bullets: string[];
  speakerNotes?: string;
}

export interface EducationalDocument {
  fileId?: string;
  type: 'pdf' | 'docx' | 'xlsx' | 'pptx';
  title: string;
  subtitle?: string;
  subject?: string;
  author?: string;
  createdAt?: string;
  sections?: DocumentSection[];
  sheets?: SheetData[];
  slides?: SlideData[];
}

/**
 * Wylicza deterministyczny, stabilny identyfikator dokumentu na podstawie jego typu, tytułu i faktycznej zawartości.
 * Dzięki temu:
 * - ponowne pobranie tego samego dokumentu ma zawsze ten sam fileId (nie zużywa kolejnego slotu limitu),
 * - dwa różne dokumenty o takim samym tytule, ale innej treści mają różne fileId (nie są przypadkowo łączone).
 */
export function computeStableDocumentFileId(doc: EducationalDocument): string {
  if (!doc || typeof doc !== 'object') {
    throw new Error('Nieprawidłowe dane dokumentu edukacyjnego.');
  }
  if (typeof doc.fileId === 'string' && doc.fileId.trim().length > 0) {
    return doc.fileId.trim();
  }
  const normalizedType = String(doc.type || 'pdf').trim().toLowerCase();
  const payload = JSON.stringify({
    type: normalizedType,
    title: String(doc.title || '').trim(),
    subtitle: String(doc.subtitle || '').trim(),
    subject: String(doc.subject || '').trim(),
    sections: Array.isArray(doc.sections) ? doc.sections : [],
    sheets: Array.isArray(doc.sheets) ? doc.sheets : [],
    slides: Array.isArray(doc.slides) ? doc.slides : []
  });

  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `doc_${normalizedType}_${hex1}${hex2}`;
}

function assertValidDocumentPayload(doc: EducationalDocument): void {
  if (!doc || typeof doc !== 'object') {
    throw new Error('Brak danych dokumentu do wygenerowania.');
  }
  const hasTitle = typeof doc.title === 'string' && doc.title.trim().length > 0;
  const hasContent =
    (Array.isArray(doc.sections) && doc.sections.length > 0) ||
    (Array.isArray(doc.sheets) && doc.sheets.length > 0) ||
    (Array.isArray(doc.slides) && doc.slides.length > 0) ||
    (typeof doc.subtitle === 'string' && doc.subtitle.trim().length > 0);
  if (!hasTitle && !hasContent) {
    throw new Error('Dokument nie zawiera prawidłowego tytułu ani treści do wygenerowania.');
  }
}

function sanitizeXml(str: string = ''): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function triggerDownload(blob: Blob, filename: string) {
  if (typeof window === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

class FileGenerationService {
  /**
   * Generuje i pobiera dokument Word (.docx) w standardzie Office OpenXML.
   */
  public async downloadDocx(doc: EducationalDocument): Promise<void> {
    assertValidDocumentPayload(doc);
    const stableFileId = computeStableDocumentFileId(doc);
    const filename = `${(doc.title || '').replace(/[\/\\:*?"<>|]/g, '_').trim() || 'dokument_edukacyjny'}.docx`;

    // 1. Budowanie treści document.xml
    const paragraphsXml: string[] = [];

    // Tytuł
    paragraphsXml.push(`
      <w:p>
        <w:pPr><w:jc w:val="center"/><w:spacing w:after="160"/></w:pPr>
        <w:r><w:rPr><w:b/><w:sz w:val="48"/><w:color w:val="0F172A"/></w:rPr><w:t>${sanitizeXml(doc.title)}</w:t></w:r>
      </w:p>
    `);

    // Podtytuł i przedmiot
    if (doc.subtitle || doc.subject) {
      paragraphsXml.push(`
        <w:p>
          <w:pPr><w:jc w:val="center"/><w:spacing w:after="360"/></w:pPr>
          <w:r><w:rPr><w:i/><w:sz w:val="24"/><w:color w:val="475569"/></w:rPr><w:t>${sanitizeXml([doc.subject, doc.subtitle].filter(Boolean).join(' • '))}</w:t></w:r>
        </w:p>
      `);
    }

    // Sekcje
    const sections = doc.sections && doc.sections.length > 0 ? doc.sections : [
      { heading: 'Treść materiału', content: doc.subtitle || 'Dokument edukacyjny wygenerowany przez Kerykio Learn.' }
    ];

    for (const sec of sections) {
      if (sec.heading) {
        paragraphsXml.push(`
          <w:p>
            <w:pPr><w:spacing w:before="240" w:after="120"/></w:pPr>
            <w:r><w:rPr><w:b/><w:sz w:val="32"/><w:color w:val="1E293B"/></w:rPr><w:t>${sanitizeXml(sec.heading)}</w:t></w:r>
          </w:p>
        `);
      }

      if (sec.content) {
        const lines = sec.content.split('\n');
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          const isBullet = trimmed.startsWith('- ') || trimmed.startsWith('* ');
          const text = isBullet ? trimmed.slice(2) : trimmed;

          paragraphsXml.push(`
            <w:p>
              <w:pPr>
                ${isBullet ? '<w:ind w:left="360"/>' : ''}
                <w:spacing w:after="100"/>
              </w:pPr>
              ${isBullet ? '<w:r><w:rPr><w:b/><w:color w:val="6366F1"/></w:rPr><w:t>• </w:t></w:r>' : ''}
              <w:r><w:rPr><w:sz w:val="22"/><w:color w:val="334155"/></w:rPr><w:t>${sanitizeXml(text)}</w:t></w:r>
            </w:p>
          `);
        }
      }

      // Tabela w sekcji
      if (sec.table && sec.table.headers && sec.table.headers.length > 0) {
        const rowsXml: string[] = [];

        // Nagłówek tabeli
        const headerCells = sec.table.headers
          .map(
            (h) => `
          <w:tc>
            <w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="E2E8F0"/><w:tcMar><w:top w:w="120"/><w:bottom w:w="120"/><w:left w:w="140"/><w:right w:w="140"/></w:tcMar></w:tcPr>
            <w:p><w:r><w:rPr><w:b/><w:sz w:val="20"/><w:color w:val="0F172A"/></w:rPr><w:t>${sanitizeXml(String(h))}</w:t></w:r></w:p>
          </w:tc>
        `
          )
          .join('');
        rowsXml.push(`<w:tr><w:trPr><w:tblHeader/></w:trPr>${headerCells}</w:tr>`);

        // Wiersze tabeli
        if (Array.isArray(sec.table.rows)) {
          for (const row of sec.table.rows) {
            const cells = row
              .map(
                (cell) => `
              <w:tc>
                <w:tcPr><w:tcMar><w:top w:w="100"/><w:bottom w:w="100"/><w:left w:w="140"/><w:right w:w="140"/></w:tcMar></w:tcPr>
                <w:p><w:r><w:rPr><w:sz w:val="20"/><w:color w:val="334155"/></w:rPr><w:t>${sanitizeXml(String(cell))}</w:t></w:r></w:p>
              </w:tc>
            `
              )
              .join('');
            rowsXml.push(`<w:tr>${cells}</w:tr>`);
          }
        }

        paragraphsXml.push(`
          <w:tbl>
            <w:tblPr>
              <w:tblW w:w="0" w:type="auto"/>
              <w:tblBorders>
                <w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>
                <w:left w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>
                <w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>
                <w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>
                <w:insideH w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>
                <w:insideV w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>
              </w:tblBorders>
            </w:tblPr>
            ${rowsXml.join('')}
          </w:tbl>
          <w:p><w:pPr><w:spacing w:after="160"/></w:pPr></w:p>
        `);
      }
    }

    const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${paragraphsXml.join('')}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>
    </w:sectPr>
  </w:body>
</w:document>`;

    const entries: ZipEntry[] = [
      {
        name: '[Content_Types].xml',
        content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`
      },
      {
        name: '_rels/.rels',
        content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
      },
      {
        name: 'word/_rels/document.xml.rels',
        content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>`
      },
      {
        name: 'word/document.xml',
        content: documentXml
      }
    ];

    const zipBytes = buildZip(entries);
    const blob = new Blob([zipBytes as any], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    });
    const quotaResult = await fileQuotaService.recordSuccessfulGeneration({
      fileId: stableFileId,
      type: 'docx',
      title: doc.title || 'Dokument edukacyjny'
    });
    if (!quotaResult.success) {
      throw new Error(quotaResult.error || 'Osiągnięto ścisły limit 5 wygenerowanych plików edukacyjnych.');
    }
    triggerDownload(blob, filename);
  }

  /**
   * Generuje i pobiera arkusz Excel (.xlsx) w standardzie Office OpenXML.
   */
  public async downloadXlsx(doc: EducationalDocument): Promise<void> {
    assertValidDocumentPayload(doc);
    const stableFileId = computeStableDocumentFileId(doc);
    const filename = `${(doc.title || '').replace(/[\/\\:*?"<>|]/g, '_').trim() || 'arkusz_danych'}.xlsx`;

    const sheets = doc.sheets && doc.sheets.length > 0 ? doc.sheets : [
      {
        name: 'Arkusz1',
        headers: doc.sections?.[0]?.table?.headers || ['Lp.', 'Zagadnienie', 'Opis'],
        rows: doc.sections?.[0]?.table?.rows || [
          [1, doc.title, doc.subtitle || 'Dane edukacyjne']
        ]
      }
    ];

    const sheetEntries: ZipEntry[] = [];
    const sheetRels: string[] = [];
    const workbookSheetsXml: string[] = [];

    sheets.forEach((sheet, idx) => {
      const sheetIndex = idx + 1;
      const rId = `rId${sheetIndex}`;
      workbookSheetsXml.push(
        `<sheet name="${sanitizeXml(sheet.name || `Arkusz ${sheetIndex}`)}" sheetId="${sheetIndex}" r:id="${rId}"/>`
      );
      sheetRels.push(
        `<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${sheetIndex}.xml"/>`
      );

      // Budowanie wierszy arkusza
      const rowsXml: string[] = [];
      let rowNum = 1;

      // Wiersz nagłówka
      if (sheet.headers && sheet.headers.length > 0) {
        const headerCells = sheet.headers
          .map((h, colIdx) => {
            const colLetter = String.fromCharCode(65 + colIdx);
            return `<c r="${colLetter}${rowNum}" t="inlineStr"><is><t>${sanitizeXml(String(h))}</t></is></c>`;
          })
          .join('');
        rowsXml.push(`<row r="${rowNum}">${headerCells}</row>`);
        rowNum++;
      }

      // Wiersze z danymi
      if (Array.isArray(sheet.rows)) {
        for (const row of sheet.rows) {
          const cells = row
            .map((val, colIdx) => {
              const colLetter = String.fromCharCode(65 + colIdx);
              const numVal = typeof val === 'number' ? val : !isNaN(Number(val)) && val !== '' ? Number(val) : null;
              if (numVal !== null) {
                return `<c r="${colLetter}${rowNum}"><v>${numVal}</v></c>`;
              }
              return `<c r="${colLetter}${rowNum}" t="inlineStr"><is><t>${sanitizeXml(String(val ?? ''))}</t></is></c>`;
            })
            .join('');
          rowsXml.push(`<row r="${rowNum}">${cells}</row>`);
          rowNum++;
        }
      }

      const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    ${rowsXml.join('')}
  </sheetData>
</worksheet>`;

      sheetEntries.push({
        name: `xl/worksheets/sheet${sheetIndex}.xml`,
        content: sheetXml
      });
    });

    const entries: ZipEntry[] = [
      {
        name: '[Content_Types].xml',
        content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  ${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('\n  ')}
</Types>`
      },
      {
        name: '_rels/.rels',
        content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`
      },
      {
        name: 'xl/_rels/workbook.xml.rels',
        content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheetRels.join('\n  ')}
</Relationships>`
      },
      {
        name: 'xl/workbook.xml',
        content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${workbookSheetsXml.join('')}
  </sheets>
</workbook>`
      },
      ...sheetEntries
    ];

    const zipBytes = buildZip(entries);
    const blob = new Blob([zipBytes as any], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    });
    const quotaResult = await fileQuotaService.recordSuccessfulGeneration({
      fileId: stableFileId,
      type: 'xlsx',
      title: doc.title || 'Arkusz danych'
    });
    if (!quotaResult.success) {
      throw new Error(quotaResult.error || 'Osiągnięto ścisły limit 5 wygenerowanych plików edukacyjnych.');
    }
    triggerDownload(blob, filename);
  }

  /**
   * Generuje i pobiera prezentację PowerPoint (.pptx) lub zestaw slajdów.
   */
  public async downloadPptx(doc: EducationalDocument): Promise<void> {
    assertValidDocumentPayload(doc);
    const stableFileId = computeStableDocumentFileId(doc);
    const filename = `${(doc.title || '').replace(/[\/\\:*?"<>|]/g, '_').trim() || 'prezentacja'}.pptx`;

    const slides = doc.slides && doc.slides.length > 0 ? doc.slides : [
      {
        slideNumber: 1,
        title: doc.title,
        bullets: [doc.subtitle || 'Prezentacja edukacyjna Kerykio Learn', `Przedmiot: ${doc.subject || 'Wiedza ogólna'}`],
        speakerNotes: 'Wprowadzenie do zagadnienia.'
      }
    ];

    // Minimalna struktura OpenXML PPTX
    const slideEntries: ZipEntry[] = [];
    const slideRels: string[] = [];
    const presentationSlideIdList: string[] = [];

    slides.forEach((slide, idx) => {
      const slideNum = idx + 1;
      const rId = `rId${slideNum + 1}`;
      presentationSlideIdList.push(`<p:sldId id="${255 + slideNum}" r:id="${rId}"/>`);
      slideRels.push(
        `<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${slideNum}.xml"/>`
      );

      const bulletsXml = (slide.bullets || [])
        .map(
          (b) => `
        <a:p>
          <a:pPr lvl="0"/>
          <a:r>
            <a:rPr lang="pl-PL" sz="1800"/>
            <a:t>${sanitizeXml(b)}</a:t>
          </a:r>
        </a:p>`
        )
        .join('');

      const slideXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr/>
      <!-- Tytuł slajdu -->
      <p:sp>
        <p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="800000" y="600000"/><a:ext cx="8000000" cy="1200000"/></a:xfrm></p:spPr>
        <p:txBody>
          <a:bodyPr/>
          <a:p>
            <a:r>
              <a:rPr lang="pl-PL" sz="3200" b="1">
                <a:solidFill><a:srgbClr val="1E293B"/></a:solidFill>
              </a:rPr>
              <a:t>${sanitizeXml(slide.title)}</a:t>
            </a:r>
          </a:p>
        </p:txBody>
      </p:sp>
      <!-- Treść punktowa -->
      <p:sp>
        <p:nvSpPr><p:cNvPr id="3" name="Body"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph idx="1"/></p:nvPr></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="800000" y="2000000"/><a:ext cx="8000000" cy="4000000"/></a:xfrm></p:spPr>
        <p:txBody>
          <a:bodyPr/>
          ${bulletsXml}
        </p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sld>`;

      slideEntries.push({
        name: `ppt/slides/slide${slideNum}.xml`,
        content: slideXml
      });
    });

    const entries: ZipEntry[] = [
      {
        name: '[Content_Types].xml',
        content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  ${slides.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join('\n  ')}
</Types>`
      },
      {
        name: '_rels/.rels',
        content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`
      },
      {
        name: 'ppt/_rels/presentation.xml.rels',
        content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${slideRels.join('\n  ')}
</Relationships>`
      },
      {
        name: 'ppt/presentation.xml',
        content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:sldIdLst>
    ${presentationSlideIdList.join('')}
  </p:sldIdLst>
  <p:sldSz cx="9600000" cy="5400000" type="screen16x9"/>
</p:presentation>`
      },
      ...slideEntries
    ];

    const zipBytes = buildZip(entries);
    const blob = new Blob([zipBytes as any], {
      type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    });
    const quotaResult = await fileQuotaService.recordSuccessfulGeneration({
      fileId: stableFileId,
      type: 'pptx',
      title: doc.title || 'Prezentacja edukacyjna'
    });
    if (!quotaResult.success) {
      throw new Error(quotaResult.error || 'Osiągnięto ścisły limit 5 wygenerowanych plików edukacyjnych.');
    }
    triggerDownload(blob, filename);
  }

  /**
   * Generuje i pobiera dokument PDF w minimalistycznym stylu akademickim
   */
  public async downloadPdf(doc: EducationalDocument): Promise<void> {
    assertValidDocumentPayload(doc);
    const stableFileId = computeStableDocumentFileId(doc);
    const filename = `${(doc.title || '').replace(/[\/\\:*?"<>|]/g, '_').trim() || 'dokument_edukacyjny'}.pdf`;

    // Budowanie profesjonalnego, eleganckiego dokumentu HTML do wektorowego druku PDF
    const sectionsHtml = (doc.sections || []).map((sec) => `
      <section style="margin-bottom: 24px;">
        <h2 style="font-size: 16px; font-weight: 700; color: #1e293b; border-bottom: 1.5px solid #e2e8f0; padding-bottom: 6px; margin-bottom: 12px;">
          ${sanitizeXml(sec.heading)}
        </h2>
        <div style="font-size: 13px; line-height: 1.6; color: #334155; margin-bottom: 14px; white-space: pre-line;">
          ${sanitizeXml(sec.content)}
        </div>
        ${sec.table && sec.table.headers && sec.table.headers.length > 0 ? `
          <table style="width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 12px;">
            <thead>
              <tr style="background-color: #f1f5f9; border-bottom: 2px solid #cbd5e1;">
                ${sec.table.headers.map((h) => `<th style="padding: 8px 12px; text-align: left; font-weight: 700; color: #0f172a;">${sanitizeXml(String(h))}</th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${(sec.table.rows || []).map((row) => `
                <tr style="border-bottom: 1px solid #e2e8f0;">
                  ${row.map((cell) => `<td style="padding: 7px 12px; color: #334155;">${sanitizeXml(String(cell))}</td>`).join('')}
                </tr>
              `).join('')}
            </tbody>
          </table>
        ` : ''}
      </section>
    `).join('');

    const htmlContent = `
      <!DOCTYPE html>
      <html lang="pl">
      <head>
        <meta charset="utf-8"/>
        <title>${sanitizeXml(doc.title)}</title>
        <style>
          @page { size: A4; margin: 20mm; }
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #0f172a; margin: 0; padding: 20px; }
          .header { text-align: center; margin-bottom: 30px; border-bottom: 2px solid #6366f1; padding-bottom: 15px; }
          .title { font-size: 24px; font-weight: 800; color: #0f172a; margin: 0 0 6px 0; }
          .meta { font-size: 12px; color: #64748b; }
          .footer { margin-top: 40px; text-align: center; font-size: 10px; color: #94a3b8; border-top: 1px solid #e2e8f0; padding-top: 10px; }
        </style>
      </head>
      <body>
        <div class="header">
          <div class="meta">${sanitizeXml(doc.subject ? doc.subject.toUpperCase() : 'MATERIAŁ EDUKACYJNY')}</div>
          <h1 class="title">${sanitizeXml(doc.title)}</h1>
          ${doc.subtitle ? `<div style="font-size: 14px; color: #475569; margin-top: 4px;">${sanitizeXml(doc.subtitle)}</div>` : ''}
        </div>
        ${sectionsHtml}
        <div class="footer">
          Wygenerowano w Kerykio Learn • Materiał do nauki własnej • Strona 1
        </div>
      </body>
      </html>
    `;

    const quotaResult = await fileQuotaService.recordSuccessfulGeneration({
      fileId: stableFileId,
      type: 'pdf',
      title: doc.title || 'Dokument edukacyjny'
    });
    if (!quotaResult.success) {
      throw new Error(quotaResult.error || 'Osiągnięto ścisły limit 5 wygenerowanych plików edukacyjnych.');
    }

    // Utworzenie ramki do druku i pobrania PDF dopiero po autorytatywnym zatwierdzeniu limitu
    if (typeof document !== 'undefined') {
      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = 'none';
      document.body.appendChild(iframe);

      const frameDoc = iframe.contentWindow?.document || iframe.contentDocument;
      if (frameDoc) {
        frameDoc.open();
        frameDoc.write(htmlContent);
        frameDoc.close();
        setTimeout(() => {
          try {
            iframe.contentWindow?.focus();
            iframe.contentWindow?.print();
          } catch (e) {
            // Fallback blob
            const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });
            triggerDownload(blob, `${filename}.html`);
          } finally {
            setTimeout(() => {
              if (document.body.contains(iframe)) {
                document.body.removeChild(iframe);
              }
            }, 5000);
          }
        }, 300);
      }
    }
  }
}

export const fileGenerationService = new FileGenerationService();
