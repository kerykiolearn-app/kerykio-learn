/**
 * KERYKIO LEARN — MATH SPEECH NORMALIZER (POLISH)
 * 
 * Tłumaczy zapisy matematyczne, formuły LaTeX, potęgi, ułamki,
 * pierwiastki i symbole na naturalnie brzmiący język polski do syntezy TTS.
 */

// Słownik potęg
const SUPERSCRIPTS: Record<string, string> = {
  '⁰': 'do potęgi zerowej',
  '¹': 'do potęgi pierwszej',
  '²': 'do kwadratu',
  '³': 'do sześcianu',
  '⁴': 'do potęgi czwartej',
  '⁵': 'do potęgi piątej',
  '⁶': 'do potęgi szóstej',
  '⁷': 'do potęgi siódmej',
  '⁸': 'do potęgi ósmej',
  '⁹': 'do potęgi dziewiątej',
};

// Słownik greckich liter w formułach matematycznych
const GREEK_LETTERS: Record<string, string> = {
  '\\alpha': 'alfa',
  '\\beta': 'beta',
  '\\gamma': 'gamma',
  '\\delta': 'delta',
  '\\Delta': 'delta',
  '\\epsilon': 'epsilon',
  '\\theta': 'theta',
  '\\lambda': 'lambda',
  '\\mu': 'mikro',
  '\\pi': 'pi',
  '\\rho': 'ro',
  '\\sigma': 'sigma',
  '\\Sigma': 'suma',
  '\\tau': 'tau',
  '\\phi': 'fi',
  '\\omega': 'omega',
  '\\Omega': 'om',
  'π': 'pi',
  'α': 'alfa',
  'β': 'beta',
  'γ': 'gamma',
  'δ': 'delta',
  'Δ': 'delta',
  'θ': 'theta',
  'λ': 'lambda',
  'μ': 'mikro',
  'σ': 'sigma',
  'ω': 'omega',
  'Ω': 'om'
};

/**
 * Konwertuje stopień potęgi (np. 4, 5, n) na polski liczebnik porządkowy w narzędniku
 */
function exponentToPolish(exp: string): string {
  const trimmed = exp.trim();
  if (trimmed === '2') return 'do kwadratu';
  if (trimmed === '3') return 'do sześcianu';
  if (trimmed === '0') return 'do potęgi zerowej';
  if (trimmed === '1') return 'do potęgi pierwszej';
  if (trimmed === '4') return 'do potęgi czwartej';
  if (trimmed === '5') return 'do potęgi piątej';
  if (trimmed === '6') return 'do potęgi szóstej';
  if (trimmed === '7') return 'do potęgi siódmej';
  if (trimmed === '8') return 'do potęgi ósmej';
  if (trimmed === '9') return 'do potęgi dziewiątej';
  if (trimmed === '10') return 'do potęgi dziesiątej';
  return `do potęgi ${trimmed}`;
}

export function normalizeMathForSpeech(input: string): string {
  if (!input) return '';
  let text = input;

  // 1. Zastąp LaTeXowe znaczniki równań: $$ ... $$, $ ... $, \( ... \), \[ ... \]
  text = text.replace(/\$\$([\s\S]*?)\$\$/g, ' $1 ');
  text = text.replace(/\\\[([\s\S]*?)\\\]/g, ' $1 ');
  text = text.replace(/\$([^$]+)\$/g, ' $1 ');
  text = text.replace(/\\\((.*?)\\\)/g, ' $1 ');

  // 2. Greckie litery LaTeX
  for (const [symbol, spoken] of Object.entries(GREEK_LETTERS)) {
    // Escapujemy backslash dla regex
    const escaped = symbol.replace(/\\/g, '\\\\');
    text = text.replace(new RegExp(escaped, 'g'), ` ${spoken} `);
  }

  // 3. Pierwiastki: \sqrt[3]{x}, \sqrt{x+1}, sqrt(x)
  text = text.replace(/\\sqrt\[3\]\{([^}]+)\}/g, ' pierwiastek trzeciego stopnia z $1 ');
  text = text.replace(/\\sqrt\[(\d+)\]\{([^}]+)\}/g, ' pierwiastek stopnia $1 z $2 ');
  text = text.replace(/\\sqrt\{([^}]+)\}/g, ' pierwiastek z $1 ');
  text = text.replace(/\\sqrt\s*([a-zA-Z0-9]+)/g, ' pierwiastek z $1 ');
  text = text.replace(/\bsqrt\(([^)]+)\)/gi, ' pierwiastek z $1 ');

  // 4. Ułamki LaTeX: \frac{a}{b}, \dfrac{a}{b}
  text = text.replace(/\\(?:d?frac)\{1\}\{2\}/g, ' jedna druga ');
  text = text.replace(/\\(?:d?frac)\{1\}\{3\}/g, ' jedna trzecia ');
  text = text.replace(/\\(?:d?frac)\{2\}\{3\}/g, ' dwie trzecie ');
  text = text.replace(/\\(?:d?frac)\{1\}\{4\}/g, ' jedna czwarta ');
  text = text.replace(/\\(?:d?frac)\{3\}\{4\}/g, ' trzy czwarte ');
  text = text.replace(/\\(?:d?frac)\{([^}]+)\}\{([^}]+)\}/g, ' $1 przez $2 ');

  // 5. Potęgowanie ze znakami indeksu górnego Unicode (np. x², y³, a² + b² = c²)
  for (const [unicodeSup, spoken] of Object.entries(SUPERSCRIPTS)) {
    text = text.replace(new RegExp(`([a-zA-Z0-9]+)${unicodeSup}`, 'g'), `$1 ${spoken}`);
    text = text.replace(new RegExp(`\\)${unicodeSup}`, 'g'), `) ${spoken}`);
    text = text.replace(new RegExp(unicodeSup, 'g'), ` ${spoken}`);
  }

  // 6. Potęgowanie ze znakiem karetki ^
  // np. x^2, x^{2}, (a+b)^2, x^n, x^{n+1}, 10^{-3}
  text = text.replace(/([a-zA-Z0-9]+)\^\{-([a-zA-Z0-9]+)\}/g, (_m, base, exp) => {
    return `${base} do potęgi minus ${exp}`;
  });
  text = text.replace(/([a-zA-Z0-9]+)\^\{([^}]+)\}/g, (_m, base, exp) => {
    return `${base} ${exponentToPolish(exp)}`;
  });
  text = text.replace(/\)\^\{([^}]+)\}/g, (_m, exp) => {
    return `) ${exponentToPolish(exp)}`;
  });
  text = text.replace(/([a-zA-Z0-9]+)\^([a-zA-Z0-9]+)/g, (_m, base, exp) => {
    return `${base} ${exponentToPolish(exp)}`;
  });
  text = text.replace(/\)\^([a-zA-Z0-9]+)/g, (_m, exp) => {
    return `) ${exponentToPolish(exp)}`;
  });

  // 6b. Indeksy dolne (np. x_1, x_2, x_{1}, H_2O, CO_2, a_n)
  text = text.replace(/([a-zA-Z]+)_\{([^}]+)\}/g, '$1 z indeksem $2');
  text = text.replace(/([a-zA-Z]+)_([0-9a-zA-Z]+)/g, '$1 $2');
  const SUBSCRIPTS: Record<string, string> = {
    '₀': ' zero', '₁': ' jeden', '₂': ' dwa', '₃': ' trzy', '₄': ' cztery',
    '₅': ' pięć', '₆': ' sześć', '₇': ' siedem', '₈': ' osiem', '₉': ' dziewięć'
  };
  for (const [subChar, subSpoken] of Object.entries(SUBSCRIPTS)) {
    text = text.replace(new RegExp(subChar, 'g'), subSpoken);
  }

  // 7. Standardowe funkcje matematyczne
  text = text.replace(/\\sin\b|(?<=\s)sin\b/g, ' sinus ');
  text = text.replace(/\\cos\b|(?<=\s)cos\b/g, ' cosinus ');
  text = text.replace(/\\tan\b|\\tg\b|(?<=\s)tg\b|(?<=\s)tan\b/g, ' tangens ');
  text = text.replace(/\\ctg\b|(?<=\s)ctg\b/g, ' cotangens ');
  text = text.replace(/\\ln\b|(?<=\s)ln\b/g, ' logarytm naturalny ');
  text = text.replace(/\\log\b|(?<=\s)log\b/g, ' logarytm ');
  text = text.replace(/\\lim\b|(?<=\s)lim\b/g, ' granica ');
  text = text.replace(/\\sum\b/g, ' suma ');
  text = text.replace(/\\int\b/g, ' całka ');
  text = text.replace(/\\infty\b|∞/g, ' nieskończoność ');

  // 8. Operatory i symbole relacyjne
  text = text.replace(/\\cdot|\\times|×|·/g, ' razy ');
  text = text.replace(/\\pm|±/g, ' plus minus ');
  text = text.replace(/\\neq|!=|≠/g, ' nie równa się ');
  text = text.replace(/\\leq|<=|≤/g, ' jest mniejsze lub równe ');
  text = text.replace(/\\geq|>=|≥/g, ' jest większe lub równe ');
  text = text.replace(/\\approx|≈/g, ' w przybliżeniu równa się ');
  text = text.replace(/==/g, ' równa się ');
  text = text.replace(/\\to|\\rightarrow|→/g, ' dąży do ');
  text = text.replace(/%/g, ' procent ');

  // 9. Znaki działań w wyrażeniach (np. a + b = c, a² + b² = c²)
  // Zastępujemy spacjowane operatory
  text = text.replace(/\s*\+\s*/g, ' plus ');
  text = text.replace(/\s*-\s*/g, ' minus ');
  text = text.replace(/\s*=\s*/g, ' równa się ');
  text = text.replace(/\s*<\s*/g, ' jest mniejsze od ');
  text = text.replace(/\s*>\s*/g, ' jest większe od ');

  // 10. Ułamki zwykłe zapisane ukośnikiem: a / b
  text = text.replace(/([a-zA-Z0-9]+)\s*\/\s*([a-zA-Z0-9]+)/g, '$1 przez $2');

  // Czyszczenie nadmiarowych spacji
  return text.replace(/\s+/g, ' ').trim();
}
