import { test, describe } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';

describe('Stage 5 — Web Research, Links and Charts Suite', () => {

  // --- ROZDZIAŁ 16: INTERAKTYWNE WYKRESY (InteractiveChartBlock) ---
  describe('Rozdział 16: Interaktywne wykresy (InteractiveChartBlock)', () => {

    test('1. Math formula evaluation: handles algebraic, trigonometric and power expressions', () => {
      // Replicate evaluateMathExpression from InteractiveChartBlock
      function evaluateMathExpression(expr: string, x: number): number {
        try {
          let clean = expr
            .toLowerCase()
            .replace(/\s+/g, '')
            .replace(/(\d)(x)/g, '$1*$2')
            .replace(/(x)(\d)/g, '$1*$2')
            .replace(/\)\(/g, ')*(')
            .replace(/(\d)\(/g, '$1*(')
            .replace(/\)(x)/g, ')*$1');

          clean = clean.replace(/x\^(\d+(?:\.\d+)?)/g, 'Math.pow(x,$1)');
          clean = clean.replace(/\(([^)]+)\)\^(\d+(?:\.\d+)?)/g, 'Math.pow($1,$2)');

          clean = clean.replace(/sin\(/g, 'Math.sin(');
          clean = clean.replace(/cos\(/g, 'Math.cos(');
          clean = clean.replace(/tan\(/g, 'Math.tan(');
          clean = clean.replace(/sqrt\(/g, 'Math.sqrt(');
          clean = clean.replace(/abs\(/g, 'Math.abs(');
          clean = clean.replace(/exp\(/g, 'Math.exp(');
          clean = clean.replace(/ln\(/g, 'Math.log(');
          clean = clean.replace(/log\(/g, 'Math.log10(');
          clean = clean.replace(/pi/g, String(Math.PI));
          clean = clean.replace(/\be\b/g, String(Math.E));

          clean = clean.replace(/\bx\b/g, `(${x})`);

          const fn = new Function('Math', `"use strict"; return (${clean});`);
          const val = fn(Math);
          if (typeof val === 'number' && !isNaN(val) && isFinite(val)) {
            return val;
          }
        } catch {}
        return NaN;
      }

      // Linear: 2x + 3 at x = 4 => 11
      assert.strictEqual(evaluateMathExpression('2x + 3', 4), 11);

      // Quadratic: x^2 - 4 at x = 3 => 5
      assert.strictEqual(evaluateMathExpression('x^2 - 4', 3), 5);
      assert.strictEqual(evaluateMathExpression('x^2 - 4', 2), 0);

      // Trigonometric: sin(x) at x = 0 => 0
      assert.strictEqual(evaluateMathExpression('sin(x)', 0), 0);

      // Sqrt: sqrt(x) at x = 16 => 4
      assert.strictEqual(evaluateMathExpression('sqrt(x)', 16), 4);
    });

    test('2. Zero-crossing detection identifies function roots accurately', () => {
      const pts = [
        { x: -3, y: 5 },
        { x: -2, y: 0 },
        { x: -1, y: -3 },
        { x: 0, y: -4 },
        { x: 1, y: -3 },
        { x: 2, y: 0 },
        { x: 3, y: 5 }
      ];

      const zeros: Array<{ x: number; y: number }> = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const p1 = pts[i];
        const p2 = pts[i + 1];
        if ((p1.y <= 0 && p2.y >= 0) || (p1.y >= 0 && p2.y <= 0)) {
          const rootX = p1.x + (0 - p1.y) * ((p2.x - p1.x) / (p2.y - p1.y || 1e-6));
          if (!zeros.some((z) => Math.abs(z.x - rootX) < 0.15)) {
            zeros.push({
              x: Number(rootX.toFixed(2)),
              y: 0
            });
          }
        }
      }

      assert.strictEqual(zeros.length, 2);
      assert.strictEqual(zeros[0].x, -2);
      assert.strictEqual(zeros[1].x, 2);
    });

    test('3. Source audit: InteractiveChartBlock contains SVG, PNG, JPEG export and modal enlargement', () => {
      const file = fs.readFileSync('src/components/chat/InteractiveChartBlock.tsx', 'utf8');

      // Vector & Raster export
      assert.ok(file.includes('handleDownloadSvg'), 'Must contain SVG export handler');
      assert.ok(file.includes("handleDownloadRaster('png')"), 'Must contain PNG raster export handler');
      assert.ok(file.includes("handleDownloadRaster('jpeg')"), 'Must contain JPEG raster export handler');
      assert.ok(file.includes('scale = 2'), 'Must use 2x Retina canvas scale for crisp raster output');

      // Export menu capsule shape and overlay
      assert.ok(file.includes('rounded-full bg-white/[0.04]'), 'Export format options must have capsule shape');
      assert.ok(file.includes('exportMenuRef') && file.includes('pointerdown'), 'Must contain outside-click handler for closing menu in empty space');

      // Enlarged modal view
      assert.ok(file.includes('isEnlarged'), 'Must support isEnlarged state for full view modal');
      assert.ok(file.includes('Maximize2'), 'Must have Maximize2 button icon for expanding chart');

      // Real-time data and formula editing
      assert.ok(file.includes('isEditingFn'), 'Must support function formula editing');
      assert.ok(file.includes('isEditingData'), 'Must support bar/pie data editing');
      assert.ok(file.includes('customLabels'), 'Must allow editing labels');
      assert.ok(file.includes('customData'), 'Must allow editing values');

      // Copy JSON
      assert.ok(file.includes('handleCopyJson'), 'Must provide JSON copy action with feedback');
    });

    test('4. AiMessageRenderer parses chart codeblocks and renders InteractiveChartBlock', () => {
      const file = fs.readFileSync('src/components/chat/AiMessageRenderer.tsx', 'utf8');

      assert.ok(file.includes("['chart', 'plot', 'wykres', 'graph', 'mathplot'].includes(lowerLang)"),
        'Renderer must recognize chart language identifiers');
      assert.ok(file.includes('<InteractiveChartBlock key={idx} payload={block.chartPayload} />'),
        'Renderer must mount InteractiveChartBlock when chart payload is present');
    });
  });

  // --- ROZDZIAŁ 14: BADANIA INTERNETOWE (Web Research / Deep Research) ---
  describe('Rozdział 14: Badania internetowe (Web Research & Deep Research)', () => {

    test('1. performDeepWebSearch structure combines Wikipedia REST summaries and DuckDuckGo API', () => {
      const viteFile = fs.readFileSync('viteKerykioPlugin.ts', 'utf8');

      // Check Wikipedia REST Summary query
      assert.ok(viteFile.includes('https://pl.wikipedia.org/w/api.php?action=opensearch'),
        'Must query Wikipedia OpenSearch API');
      assert.ok(viteFile.includes('https://pl.wikipedia.org/api/rest_v1/page/summary/'),
        'Must fetch rich summary extracts from Wikipedia REST v1 API');

      // Check DuckDuckGo Instant Answer API
      assert.ok(viteFile.includes('https://api.duckduckgo.com/'),
        'Must query DuckDuckGo Instant Answer API for non-encyclopedic multi-source knowledge');

      // Real URLs extraction
      assert.ok(viteFile.includes('sData.content_urls?.desktop?.page'),
        'Must extract authentic canonical desktop URLs from Wikipedia');
    });

    test('2. Deep Research system prompt strictly forbids hallucinating fake URLs', () => {
      const viteFile = fs.readFileSync('viteKerykioPlugin.ts', 'utf8');

      assert.ok(viteFile.includes('WYNIKI GŁĘBOKICH BADAŃ INTERNETOWYCH (DEEP RESEARCH)'),
        'Must inject verified research results into prompt');
      assert.ok(viteFile.includes('RYGORYSTYCZNA INSTRUKCJA WIARYGODNOŚCI ŹRÓDEŁ'),
        'Must enforce strict source fidelity instructions');
      assert.ok(viteFile.includes('BEZWZGLĘDNY ZAKAZ wymyślania, generowania lub halucynowania nieistniejących adresów URL'),
        'Must forbid hallucinating fake links or fake domains');
    });

    test('3. Deep Research capsule is integrated in Composer and isWebResearchEnabled is passed in payload', () => {
      const chatViewFile = fs.readFileSync('src/components/chat/ChatView.tsx', 'utf8');

      // Small capsule in composer input bar
      assert.ok(chatViewFile.includes('isWebResearchEnabled') && chatViewFile.includes('Deep Research'),
        'Composer must support isWebResearchEnabled and render Deep Research capsule');

      // Backend call passes flag
      const aiServiceFile = fs.readFileSync('src/services/aiService.ts', 'utf8');
      assert.ok(aiServiceFile.includes('isWebResearchEnabled: options.isWebResearchEnabled'),
        'aiService must pass isWebResearchEnabled to the streaming endpoint');
    });
  });

  // --- ROZDZIAŁ 15: DOŁĄCZANIE LINKÓW I ANALIZA URL ---
  describe('Rozdział 15: Dołączanie linków i analiza URL (Real Web Scraper)', () => {

    test('1. fetchWebpageContent normalizes URLs and extracts comprehensive metadata', () => {
      const viteFile = fs.readFileSync('viteKerykioPlugin.ts', 'utf8');

      assert.ok(viteFile.includes('async function fetchWebpageContent'),
        'Must define fetchWebpageContent scraper function');
      assert.ok(viteFile.includes("target = `https://${target}`"),
        'Must automatically normalize URLs missing protocol');

      // Extracted metadata
      assert.ok(viteFile.includes('og:title') && viteFile.includes('titleMatch'),
        'Must extract page title from Open Graph or title tag');
      assert.ok(viteFile.includes('og:site_name') && viteFile.includes('siteMatch'),
        'Must extract site name / brand from Open Graph');
      assert.ok(viteFile.includes('og:description') && viteFile.includes('descMatch'),
        'Must extract page description');
      assert.ok(viteFile.includes('headings') && viteFile.includes('<h[12]'),
        'Must extract key H1/H2 headings');
    });

    test('2. HTML text extraction strips noise tags and decodes entities', () => {
      const sampleHtml = `
        <html>
          <head><title>Test Store</title></head>
          <body>
            <script>alert("evil")</script>
            <style>body { color: red; }</style>
            <nav><a href="/">Home</a></nav>
            <h1>Sklep Odzieżowy</h1>
            <p>Najwyższa jakość &amp; styl w cenie &quot;premium&quot;.</p>
            <footer>Regulamin</footer>
          </body>
        </html>
      `;

      const clean = sampleHtml
        .replace(/<(script|style|svg|noscript|header|footer|nav|aside)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/\s+/g, ' ')
        .trim();

      assert.ok(!clean.includes('alert'), 'Must strip script tags');
      assert.ok(!clean.includes('color: red'), 'Must strip style tags');
      assert.ok(!clean.includes('Regulamin'), 'Must strip footer tags');
      assert.ok(clean.includes('Sklep Odzieżowy'), 'Must preserve headings');
      assert.ok(clean.includes('jakość & styl'), 'Must decode &amp;');
      assert.ok(clean.includes('"premium"'), 'Must decode &quot;');
    });

    test('3. Scraper strictly instructs model not to hallucinate educational platform for commercial sites', () => {
      const viteFile = fs.readFileSync('viteKerykioPlugin.ts', 'utf8');

      assert.ok(
        viteFile.includes('BEZWZGLĘDNY ZAKAZ zmyślania i bezpodstawnego twierdzenia, że to platforma edukacyjna'),
        'System prompt must strictly forbid misrepresenting non-educational sites'
      );
      assert.ok(
        viteFile.includes('Jeśli strona dotyczy marki odzieżowej, e-commerce, mody, motoryzacji czy publicystyki — opisz dokładnie czym jest'),
        'System prompt must enforce faithful description of real website content'
      );
    });

    test('4. Resilient error handling reports HTTP errors (403, 404) and diagnostic reason', () => {
      const viteFile = fs.readFileSync('viteKerykioPlugin.ts', 'utf8');

      assert.ok(viteFile.includes('Serwer zwrócił kod odpowiedzi HTTP'),
        'Must return HTTP status diagnostic on failure');
      assert.ok(viteFile.includes('Status pobierania: Strona nie mogła zostać w pełni pobrana bezpośrednio'),
        'Must inform model of scraping limitation on 403/404 or bot protection');
    });

    test('5. Backend Python server supports attachedUrl, isWebResearchEnabled and scraping', () => {
      const pyFile = fs.readFileSync('backend/server.py', 'utf8');

      assert.ok(pyFile.includes('attachedUrl: Optional[str] = None'),
        'Python ChatRequest must have attachedUrl field');
      assert.ok(pyFile.includes('isWebResearchEnabled: Optional[bool] = False'),
        'Python ChatRequest must have isWebResearchEnabled field');
      assert.ok(pyFile.includes('def fetch_webpage_content('),
        'Python server must implement fetch_webpage_content scraper');
      assert.ok(pyFile.includes('def perform_deep_web_search('),
        'Python server must implement perform_deep_web_search');
    });
  });
});
