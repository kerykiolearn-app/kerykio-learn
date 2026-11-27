import katex from 'katex';

/**
 * Bezpieczne renderowanie wzorów LaTeX przez KaTeX z wyłączoną opcją zaufania makrom HTML/JS (`trust: false`).
 */
export function renderSafeKatexMath(rawMath: string, displayMode: boolean = false): string {
  const cleanMath = String(rawMath || '').trim();
  if (!cleanMath) return '';
  const html = katex.renderToString(cleanMath, {
    displayMode,
    throwOnError: false,
    output: 'htmlAndMathml',
    strict: false,
    trust: false
  });
  return html
    .replace(/javascript\s*:/gi, 'blocked:')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
}
