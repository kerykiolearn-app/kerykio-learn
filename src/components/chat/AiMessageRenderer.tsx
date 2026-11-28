import React, { useState, useEffect, useRef, useMemo } from 'react';
import { renderSafeKatexMath } from '../../utils/safeKatexRenderer';
export { renderSafeKatexMath };

let katexCssRequested = false;
function ensureKatexCssLoaded(): void {
  if (katexCssRequested || typeof window === 'undefined') return;
  katexCssRequested = true;
  void import('katex/dist/katex.min.css');
}
import {
  CheckCircle2,
  AlertCircle,
  BookOpen,
  Sparkles,
  Lightbulb,
  Copy,
  Check,
  Calculator,
  Mail,
  Edit3,
  RotateCcw,
  BarChart2,
  FileText,
  Layers
} from 'lucide-react';
import { InteractiveChartBlock, ChartDataPayload } from './InteractiveChartBlock';
import { EducationalFileBlock } from './EducationalFileBlock';
import { EducationalImageBlock, EducationalImageData } from './EducationalImageBlock';
import { EducationalDocument, computeStableDocumentFileId } from '../../services/fileGenerationService';
import { soundEffects } from '../../utils/soundEffects';

interface AiMessageRendererProps {
  content: string;
  isStreaming?: boolean;
}

// Bezpieczne mapowanie popularnych symboli LaTeX na znaki Unicode jako fallback
const UNICODE_MATH_MAP: [RegExp, string][] = [
  [/\\sqrt\{([^}]+)\}/g, '√($1)'],
  [/\\sqrt\s*([a-zA-Z0-9])/g, '√$1'],
  [/\\frac\{([^}]+)\}\{([^}]+)\}/g, '($1 / $2)'],
  [/\\cdot/g, '·'],
  [/\\times/g, '×'],
  [/\\pm/g, '±'],
  [/\\mp/g, '∓'],
  [/\\div/g, '÷'],
  [/\\neq/g, '≠'],
  [/\\leq/g, '≤'],
  [/\\le\b/g, '≤'],
  [/\\geq/g, '≥'],
  [/\\ge\b/g, '≥'],
  [/\\approx/g, '≈'],
  [/\\infty/g, '∞'],
  [/\\in\b/g, '∈'],
  [/\\notin\b/g, '∉'],
  [/\\subset\b/g, '⊂'],
  [/\\subseteq\b/g, '⊆'],
  [/\\rightarrow/g, '→'],
  [/\\leftarrow/g, '←'],
  [/\\leftrightarrow/g, '↔'],
  [/\\Rightarrow/g, '⇒'],
  [/\\Leftarrow/g, '⇐'],
  [/\\Leftrightarrow/g, '⇔'],
  [/\\sum\b/g, '∑'],
  [/\\prod\b/g, '∏'],
  [/\\int\b/g, '∫'],
  [/\\Delta\b/g, 'Δ'],
  [/\\pi\b/g, 'π'],
  [/\\alpha\b/g, 'α'],
  [/\\beta\b/g, 'β'],
  [/\\gamma\b/g, 'γ'],
  [/\\theta\b/g, 'θ'],
  [/\\lambda\b/g, 'λ'],
  [/\\mu\b/g, 'μ'],
  [/\\sigma\b/g, 'σ'],
  [/\\omega\b/g, 'ω'],
  [/\\Omega\b/g, 'Ω'],
  [/\\phi\b/g, 'φ'],
  [/\\degree|\\circ/g, '°'],
  [/\^0/g, '⁰'],
  [/\^1/g, '¹'],
  [/\^2/g, '²'],
  [/\^3/g, '³'],
  [/\^4/g, '⁴'],
  [/\^5/g, '⁵'],
  [/\^6/g, '⁶'],
  [/\^7/g, '⁷'],
  [/\^8/g, '⁸'],
  [/\^9/g, '⁹'],
  [/\^n/g, 'ⁿ'],
  [/\^x/g, 'ˣ'],
  [/_0/g, '₀'],
  [/_1/g, '₁'],
  [/_2/g, '₂'],
  [/_3/g, '₃'],
  [/_4/g, '₄'],
  [/_5/g, '₅'],
  [/_n/g, 'ₙ'],
  [/_x/g, 'ₓ'],
  [/\\([a-zA-Z]+)/g, '$1'] // Usuń pozostałe samotne backslashe
];

/**
 * Bezpieczny fallback dla symboli matematycznych przy uszkodzonym LaTeX-ie
 */
function sanitizeMathFallback(raw: string): string {
  let cleaned = raw
    .replace(/\\[()[\]]/g, '') // Usuń surowe nawiasy LaTeX
    .replace(/[$]{1,2}/g, ''); // Usuń dolary

  for (const [pattern, replacement] of UNICODE_MATH_MAP) {
    cleaned = cleaned.replace(pattern, replacement);
  }

  return cleaned.trim();
}

/**
 * Rozdziela skrócony zapis dwóch wzorów w jednym bloku (np. x_{1,2} = ... \pm ...)
 * na dwa osobne, czytelne wzory dla uczącego się.
 */
function splitCombinedFormulas(rawMath: string): string[] {
  const trimmed = rawMath.trim();
  if (!trimmed) return [];

  // 1. Przypadek x_{1,2} = ... \pm ... lub x_{1, 2} = ... \pm ...
  if (/([a-zA-Z])_\{?1\s*[,;]\s*2\}?\s*=/.test(trimmed) && trimmed.includes('\\pm')) {
    const first = trimmed
      .replace(/([a-zA-Z])_\{?1\s*[,;]\s*2\}?\s*=/g, '$1_1 =')
      .replace(/\\pm/g, '-');
    const second = trimmed
      .replace(/([a-zA-Z])_\{?1\s*[,;]\s*2\}?\s*=/g, '$1_2 =')
      .replace(/\\pm/g, '+');
    return [first, second];
  }

  // 2. Dwa osobne równania sklejone przez \quad, \qquad, \text{ lub }, \text{ oraz }
  if (/(?:\\qquad|\\quad\s*,\s*\\quad|\\quad\s+\\text\{\s*(?:lub|oraz|i)\s*\}\s+\\quad)/.test(trimmed)) {
    const parts = trimmed
      .split(/(?:\\qquad|\\quad\s*,\s*\\quad|\\quad\s+\\text\{\s*(?:lub|oraz|i)\s*\}\s+\\quad)/)
      .map((p) => p.trim())
      .filter((p) => p.includes('='));
    if (parts.length >= 2) {
      return parts;
    }
  }

  return [trimmed];
}

/**
 * Renderuje wyrażenie matematyczne za pomocą KaTeX z bezpiecznym fallbackiem
 */
export const MathRenderer: React.FC<{ math: string; displayMode?: boolean; bare?: boolean }> = ({
  math,
  displayMode = false,
  bare = false
}) => {
  const cleanMath = math.trim();
  if (!cleanMath) return null;

  if (displayMode && !bare) {
    const formulas = splitCombinedFormulas(cleanMath);
    if (formulas.length > 1) {
      return (
        <div className="my-2.5 flex flex-col gap-2 items-start sm:items-center w-full">
          {formulas.map((f, idx) => (
            <MathRenderer key={idx} math={f} displayMode={true} bare={false} />
          ))}
        </div>
      );
    }
  }

  try {
    const html = renderSafeKatexMath(cleanMath, displayMode);

    if (bare) {
      return (
        <span
          className="inline-block max-w-full overflow-x-auto formula-scroll align-middle text-slate-50 font-medium"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    }

    if (displayMode) {
      const isLongMath = cleanMath.length > 50 || cleanMath.includes('\n');
      return (
        <div className="my-2.5 flex justify-start sm:justify-center w-full">
          <div
            className={`inline-flex max-w-full items-center gap-2.5 px-4 py-2.5 sm:px-5 sm:py-3 ${
              isLongMath ? 'rounded-2xl' : 'rounded-full'
            } smoked-liquid-glass overflow-x-auto formula-scroll select-all text-slate-100 font-medium transition-all hover:border-white/20`}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-indigo-400/80 flex-shrink-0 shadow-[0_0_8px_rgba(129,140,248,0.5)]" />
            <div
              className="overflow-x-auto formula-scroll text-[15px] sm:text-[16px] text-slate-50 font-medium"
              dangerouslySetInnerHTML={{ __html: html }}
            />
          </div>
        </div>
      );
    }

    return (
      <span
        className="inline-flex items-center mx-0.5 px-2 py-0.5 align-middle rounded-full bg-slate-900/75 border border-white/[0.12] select-all font-serif font-medium text-indigo-100/95 shadow-sm text-[13px] sm:text-sm max-w-full overflow-x-auto formula-scroll"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  } catch {
    // Bezpieczny fallback: czysty tekst Unicode bez surowych znaczników
    const fallbackText = sanitizeMathFallback(cleanMath);
    if (bare) {
      return <span className="font-mono text-slate-100">{fallbackText}</span>;
    }
    if (displayMode) {
      return (
        <div className="my-2.5 flex justify-start sm:justify-center w-full">
          <div className="inline-flex max-w-full items-center gap-2 px-4 py-2 rounded-full smoked-liquid-glass overflow-x-auto formula-scroll font-mono text-sm sm:text-base text-slate-100">
            <span className="w-1.5 h-1.5 rounded-full bg-indigo-400/80 flex-shrink-0" />
            <span>{fallbackText}</span>
          </div>
        </div>
      );
    }
    return (
      <span className="inline-flex items-center font-mono text-[13px] text-indigo-100 px-2 py-0.5 rounded-full bg-slate-900/75 border border-white/[0.12]">
        {fallbackText}
      </span>
    );
  }
};

/**
 * Komponent bloku kodu z opcją kopiowania i wewnętrznym przewijaniem
 */
const CodeBlock: React.FC<{ code: string; language?: string }> = ({ code, language }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="my-4 rounded-2xl sm:rounded-3xl overflow-hidden border border-white/12 bg-slate-950/60 backdrop-blur-[24px] shadow-[inset_0_1px_1.5px_rgba(255,255,255,0.16),0_12px_28px_-4px_rgba(0,0,0,0.35)] max-w-full">
      <div className="flex items-center justify-between px-4 py-2.5 bg-slate-900/60 border-b border-white/10 text-xs text-slate-300">
        <div className="flex items-center space-x-2">
          <div className="flex space-x-1.5 opacity-60 mr-1">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500/70" />
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500/70" />
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500/70" />
          </div>
          <span className="font-mono text-[11px] font-semibold text-slate-200 uppercase tracking-wider">
            {language || 'kod'}
          </span>
        </div>
        <button
          onClick={handleCopy}
          className="flex items-center space-x-1.5 px-3 py-1 rounded-full liquid-glass-button text-[11px] font-medium transition-all"
          title="Kopiuj do schowka"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-400" />
              <span className="text-emerald-400 font-semibold">Skopiowano</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5 text-slate-300" />
              <span>Kopiuj</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-4 max-h-96 overflow-y-auto overflow-x-auto text-xs sm:text-sm font-mono text-slate-100 leading-relaxed scrollbar-thin">
        <code>{code}</code>
      </pre>
    </div>
  );
};

/**
 * Renderuje potęgi, indeksy dolne, wzory chemiczne i symbole naukowe w zwykłym tekście (poza blokami LaTeX)
 */
const RichScientificSpan: React.FC<{ text: string }> = ({ text }) => {
  if (!text) return null;

  // Zamień samotne symbole LaTeX (gdy AI zapomni dolarów) na czyste znaki Unicode
  const withSymbols = text
    .replace(/\\Delta\b/g, 'Δ')
    .replace(/\\pi\b/g, 'π')
    .replace(/\\alpha\b/g, 'α')
    .replace(/\\beta\b/g, 'β')
    .replace(/\\gamma\b/g, 'γ')
    .replace(/\\theta\b/g, 'θ')
    .replace(/\\lambda\b/g, 'λ')
    .replace(/\\mu\b/g, 'μ')
    .replace(/\\sigma\b/g, 'σ')
    .replace(/\\omega\b/g, 'ω')
    .replace(/\\Omega\b/g, 'Ω')
    .replace(/\\phi\b/g, 'φ')
    .replace(/\\pm\b/g, '±')
    .replace(/\\cdot\b/g, '·')
    .replace(/\\times\b/g, '×')
    .replace(/\\approx\b/g, '≈')
    .replace(/\\neq\b/g, '≠')
    .replace(/\\leq\b|\\le\b/g, '≤')
    .replace(/\\geq\b|\\ge\b/g, '≥')
    .replace(/\\rightarrow\b|\\to\b/g, '→')
    .replace(/\\Rightarrow\b/g, '⇒')
    .replace(/\\leftrightarrow\b/g, '↔')
    .replace(/\\infty\b/g, '∞')
    .replace(/\\degree\b|\\circ\b/g, '°')
    // Usuń wiszące niedomknięte ** na końcu lub początku
    .replace(/(^|\s)\*\*(\s|$)/g, '$1$2');

  // Tokenizacja potęg (^2, ^{-3}), indeksów dolnych (x_1, v_{0}) oraz popularnych wzorów chemicznych (H2O, CO2, H2SO4, C6H12O6, O2, N2, CH4, NH3, CaCO3)
  const sciRegex = /(\b(?:H2O|CO2|SO2|SO3|NO2|NH3|CH4|O2|N2|H2|Cl2|H2SO4|HNO3|H3PO4|H2CO3|Na2CO3|CaCO3|C6H12O6|C2H5OH|Fe2O3|Al2O3)\b|[a-zA-Z0-9)]\^(?:\{[^}]+\}|[-+]?[0-9a-zA-Z]+)|[a-zA-Z]+_(?:\{[^}]+\}|[0-9a-zA-Z]+))/g;

  if (!sciRegex.test(withSymbols)) {
    return <>{withSymbols}</>;
  }

  const parts = withSymbols.split(sciRegex);
  return (
    <>
      {parts.map((part, i) => {
        if (!part) return null;

        // Wzór chemiczny np. H2O, CO2, H2SO4
        if (/^(?:H2O|CO2|SO2|SO3|NO2|NH3|CH4|O2|N2|H2|Cl2|H2SO4|HNO3|H3PO4|H2CO3|Na2CO3|CaCO3|C6H12O6|C2H5OH|Fe2O3|Al2O3)$/.test(part)) {
          const chemSegments = part.split(/(\d+)/);
          return (
            <span key={i} className="font-medium text-indigo-100">
              {chemSegments.map((seg, sIdx) =>
                /^\d+$/.test(seg) ? (
                  <sub key={sIdx} className="text-[0.75em] leading-none align-baseline">
                    {seg}
                  </sub>
                ) : (
                  <React.Fragment key={sIdx}>{seg}</React.Fragment>
                )
              )}
            </span>
          );
        }

        // Potęga np. x^2, 10^{-3}, m^3
        const powMatch = part.match(/^([a-zA-Z0-9)])\^(?:\{([^}]+)\}|([-+]?[0-9a-zA-Z]+))$/);
        if (powMatch) {
          const base = powMatch[1];
          const exp = powMatch[2] || powMatch[3];
          return (
            <span key={i} className="inline-flex items-baseline">
              <span>{base}</span>
              <sup className="text-[0.72em] leading-none ml-[0.5px] text-indigo-200 font-semibold">
                {exp}
              </sup>
            </span>
          );
        }

        // Indeks dolny np. x_1, v_0, E_k
        const subMatch = part.match(/^([a-zA-Z]+)_(?:\{([^}]+)\}|([0-9a-zA-Z]+))$/);
        if (subMatch) {
          const base = subMatch[1];
          const sub = subMatch[2] || subMatch[3];
          return (
            <span key={i} className="inline-flex items-baseline">
              <span>{base}</span>
              <sub className="text-[0.72em] leading-none ml-[0.5px] text-indigo-200 font-semibold">
                {sub}
              </sub>
            </span>
          );
        }

        return <React.Fragment key={i}>{part}</React.Fragment>;
      })}
    </>
  );
};

/**
 * Renderuje fragment tekstu z obsługą inline math, pogrubień, kursywy, potęg, indeksów i kodu
 */
const FormattedInlineText: React.FC<{ text: string; bareMath?: boolean }> = ({ text, bareMath = false }) => {
  if (!text) return null;

  const cleanedText = text.replace(/^\*\*+\s*$/, '').replace(/(^|\s)\*\*$/g, '$1');
  if (!cleanedText) return null;

  const regex = /(\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$[^$\n]+\$|`[^`\n]+`|\*\*[^*]+\*\*|\*[^*]+\*|\\sqrt\{[^}]+\}|\\frac\{[^}]+\}\{[^}]+\})/g;
  const parts = cleanedText.split(regex);

  return (
    <>
      {parts.map((part, index) => {
        if (!part) return null;

        // Display math: $$...$$
        if (part.startsWith('$$') && part.endsWith('$$') && part.length > 4) {
          const inner = part.slice(2, -2).trim();
          return <MathRenderer key={index} math={inner} displayMode={!bareMath} bare={bareMath} />;
        }

        // Display math: \[...\]
        if (part.startsWith('\\[') && part.endsWith('\\]') && part.length > 4) {
          const inner = part.slice(2, -2).trim();
          return <MathRenderer key={index} math={inner} displayMode={!bareMath} bare={bareMath} />;
        }

        // Inline math: \(...\)
        if (part.startsWith('\\(') && part.endsWith('\\)')) {
          const inner = part.slice(2, -2);
          return <MathRenderer key={index} math={inner} displayMode={false} bare={bareMath} />;
        }

        // Inline math: $...$
        if (part.startsWith('$') && part.endsWith('$') && part.length > 2) {
          const inner = part.slice(1, -1);
          return <MathRenderer key={index} math={inner} displayMode={false} bare={bareMath} />;
        }

        // Bare LaTeX: \sqrt{...} lub \frac{...}{...}
        if (part.startsWith('\\sqrt') || part.startsWith('\\frac')) {
          return <MathRenderer key={index} math={part} displayMode={false} bare={bareMath} />;
        }

        // Inline code: `...`
        if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
          const code = part.slice(1, -1);
          return (
            <code
              key={index}
              className="px-2 py-0.5 rounded-lg bg-slate-900/80 text-indigo-300 font-mono text-xs border border-white/10 shadow-inner"
            >
              {code}
            </code>
          );
        }

        // Pogrubienie: **...**
        if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
          const boldText = part.slice(2, -2);
          return (
            <strong key={index} className="font-bold text-white tracking-wide">
              <FormattedInlineText text={boldText} bareMath={bareMath} />
            </strong>
          );
        }

        // Kursywa: *...*
        if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
          const italicText = part.slice(1, -1);
          return (
            <em key={index} className="italic text-slate-200">
              <FormattedInlineText text={italicText} bareMath={bareMath} />
            </em>
          );
        }

        // Zwykły tekst ze wsparciem dla potęg, indeksów dolnych i symboli
        return <RichScientificSpan key={index} text={part} />;
      })}
    </>
  );
};

/**
 * Wyodrębnia temat i treść właściwą z surowego tekstu dokumentu/maila/pisma
 */
function parseDocumentSubjectAndBody(raw: string): { subject: string; body: string } {
  const trimmed = raw.trim();
  const subjectRegex = /^(?:\*\*)?(?:temat|subject|tytuł)(?:\*\*)?:\s*([^\n]+)(?:\n+([\s\S]*))?$/i;
  const match = trimmed.match(subjectRegex);
  if (match) {
    return {
      subject: match[1].replace(/\*\*/g, '').trim(),
      body: (match[2] || '').trim()
    };
  }
  return {
    subject: '',
    body: trimmed
  };
}

/**
 * Komponent wyodrębnionego bloku gotowego tekstu (korespondencja, list, pismo, prompt, szablon)
 * z osobnym kopiowaniem i osobną edycją tematu oraz treści, bez zwijania szerokości i z trwałym zatwierdzaniem.
 */
const DocumentCardBlock: React.FC<{
  content: string;
  type?: 'email' | 'letter' | 'prompt' | 'template' | 'document';
  title?: string;
}> = ({ content, type = 'email', title }) => {
  const initialData = useMemo(() => parseDocumentSubjectAndBody(content), [content]);

  const [subject, setSubject] = useState(initialData.subject);
  const [body, setBody] = useState(initialData.body);
  const [isEditing, setIsEditing] = useState(false);
  const [editedSubject, setEditedSubject] = useState(initialData.subject);
  const [editedBody, setEditedBody] = useState(initialData.body);

  const [copiedSubject, setCopiedSubject] = useState(false);
  const [copiedBody, setCopiedBody] = useState(false);
  const [copiedAll, setCopiedAll] = useState(false);

  const cardRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [measuredHeight, setMeasuredHeight] = useState<number>(260);
  const [lockedWidth, setLockedWidth] = useState<number | null>(null);

  const prevContentRef = useRef(content);

  // Synchronizacja przy zmianie z zewnątrz (np. nowa odpowiedź lub inna wersja w historii),
  // ale NIGDY nie resetuje wprowadzonych zmian przy samym wyjściu z trybu edycji!
  useEffect(() => {
    if (content !== prevContentRef.current) {
      prevContentRef.current = content;
      const parsed = parseDocumentSubjectAndBody(content);
      setSubject(parsed.subject);
      setBody(parsed.body);
      setEditedSubject(parsed.subject);
      setEditedBody(parsed.body);
      setIsEditing(false);
    }
  }, [content]);

  // Stałe zapamiętywanie szerokości w trybie podglądu, by po wejściu w edycję karta nie uległa zwężeniu
  useEffect(() => {
    if (!isEditing && cardRef.current) {
      const w = cardRef.current.offsetWidth;
      if (w > 100) {
        setLockedWidth(w);
      }
    }
  }, [isEditing, subject, body]);

  // Auto-rozszerzanie wysokości pola edycji, aby idealnie odpowiadała wysokości tekstu (brak drastycznego kurczenia pola)
  useEffect(() => {
    if (isEditing && textareaRef.current) {
      const el = textareaRef.current;
      el.style.height = 'auto';
      const targetH = Math.max(el.scrollHeight + 12, measuredHeight, 260);
      el.style.height = `${targetH}px`;
    }
  }, [isEditing, editedBody, measuredHeight]);

  const handleCopySubject = (e: React.MouseEvent) => {
    e.stopPropagation();
    soundEffects.play('click');
    navigator.clipboard.writeText(subject);
    setCopiedSubject(true);
    setTimeout(() => setCopiedSubject(false), 2200);
  };

  const handleCopyBody = (e: React.MouseEvent) => {
    e.stopPropagation();
    soundEffects.play('click');
    navigator.clipboard.writeText(body);
    setCopiedBody(true);
    setTimeout(() => setCopiedBody(false), 2200);
  };

  const handleCopyAll = (e: React.MouseEvent) => {
    e.stopPropagation();
    soundEffects.play('click');
    const fullText = subject ? `Temat: ${subject}\n\n${body}` : body;
    navigator.clipboard.writeText(fullText);
    setCopiedAll(true);
    setTimeout(() => setCopiedAll(false), 2200);
  };

  const handleStartEdit = (e: React.MouseEvent) => {
    e.stopPropagation();
    soundEffects.play('click');
    if (cardRef.current) {
      const w = cardRef.current.offsetWidth;
      if (w > 100) {
        setLockedWidth(w);
      }
    }
    if (contentRef.current) {
      const h = contentRef.current.offsetHeight || contentRef.current.scrollHeight;
      if (h > 60) {
        setMeasuredHeight(h);
      }
    }
    setEditedSubject(subject);
    setEditedBody(body);
    setIsEditing(true);
  };

  const handleSaveEdit = (e: React.MouseEvent) => {
    e.stopPropagation();
    soundEffects.play('click');
    setSubject(editedSubject.trim());
    setBody(editedBody.trim());
    setIsEditing(false);
  };

  const handleCancelEdit = (e: React.MouseEvent) => {
    e.stopPropagation();
    soundEffects.play('click');
    setEditedSubject(subject);
    setEditedBody(body);
    setIsEditing(false);
  };

  const handleResetToOriginal = (e: React.MouseEvent) => {
    e.stopPropagation();
    soundEffects.play('click');
    const parsed = parseDocumentSubjectAndBody(content);
    setSubject(parsed.subject);
    setBody(parsed.body);
    setEditedSubject(parsed.subject);
    setEditedBody(parsed.body);
  };

  const isModified = subject !== initialData.subject || body !== initialData.body;

  // Ikona i nagłówek w zależności od typu bloku
  const getHeaderInfo = () => {
    if (type === 'email') {
      return {
        icon: <Mail className="w-3.5 h-3.5 text-sky-300 flex-shrink-0" />,
        defaultTitle: 'Wiadomość e-mail',
        badge: 'E-mail'
      };
    }
    if (type === 'letter') {
      return {
        icon: <FileText className="w-3.5 h-3.5 text-sky-300 flex-shrink-0" />,
        defaultTitle: 'Pismo oficjalne / List',
        badge: 'Pismo'
      };
    }
    if (type === 'prompt') {
      return {
        icon: <Sparkles className="w-3.5 h-3.5 text-sky-300 flex-shrink-0" />,
        defaultTitle: 'Prompt do AI',
        badge: 'Prompt'
      };
    }
    if (type === 'template') {
      return {
        icon: <Layers className="w-3.5 h-3.5 text-sky-300 flex-shrink-0" />,
        defaultTitle: 'Wzór / Szablon',
        badge: 'Szablon'
      };
    }
    return {
      icon: <Copy className="w-3.5 h-3.5 text-sky-300 flex-shrink-0" />,
      defaultTitle: 'Gotowy tekst do skopiowania',
      badge: 'Treść'
    };
  };

  const headerInfo = getHeaderInfo();
  const displayTitle = title || headerInfo.defaultTitle;

  return (
    <div
      ref={cardRef}
      data-fluid-tier={isEditing ? undefined : 'card'}
      data-fluid-motion={isEditing ? 'off' : undefined}
      className="my-4 rounded-3xl smoked-liquid-glass overflow-hidden text-slate-200 border border-sky-400/35 shadow-xl w-full min-w-[280px] sm:min-w-[480px] md:min-w-[560px] max-w-full"
      style={{
        width: isEditing && lockedWidth ? `${lockedWidth}px` : undefined,
        minWidth: isEditing && lockedWidth ? `${lockedWidth}px` : undefined,
        maxWidth: '100%'
      }}
    >
      {/* Pasek nagłówka */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-slate-950/70 border-b border-white/[0.08] text-xs">
        <div className="inline-flex items-center space-x-2 px-3 py-1 rounded-full bg-sky-500/15 border border-sky-400/30 text-sky-200 font-semibold shadow-sm">
          {headerInfo.icon}
          <span>{displayTitle}</span>
          {isEditing && (
            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-sky-500/25 text-sky-200 border border-sky-400/30">
              Tryb edycji
            </span>
          )}
          {!isEditing && isModified && (
            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-amber-500/20 text-amber-200 border border-amber-400/30">
              Zmodyfikowano
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {!isEditing ? (
            <>
              <button
                type="button"
                onClick={handleStartEdit}
                className="flex items-center space-x-1.5 px-3 py-1.5 rounded-full liquid-glass-button text-[11px] text-slate-200 hover:text-white transition-all cursor-pointer"
                title="Edytuj treść lub temat bezpośrednio w czacie"
              >
                <Edit3 className="w-3.5 h-3.5 text-sky-300" />
                <span>Edytuj</span>
              </button>

              {isModified && (
                <button
                  type="button"
                  onClick={handleResetToOriginal}
                  className="flex items-center space-x-1 px-2.5 py-1.5 rounded-full liquid-glass-button text-[11px] text-slate-300 hover:text-white transition-all cursor-pointer"
                  title="Przywróć wersję oryginalną"
                >
                  <RotateCcw className="w-3 h-3 text-amber-300" />
                  <span className="text-[10px] text-amber-200">Reset</span>
                </button>
              )}

              {/* Kopiuj treść (bez tematu) */}
              <button
                type="button"
                onClick={handleCopyBody}
                className="flex items-center space-x-1.5 px-3 py-1.5 rounded-full bg-sky-500/25 border border-sky-400/40 text-sky-100 hover:bg-sky-500/35 text-xs font-semibold transition-all cursor-pointer shadow-sm"
                title="Kopiuj samą treść (bez tematu)"
              >
                {copiedBody ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-300 font-bold">Skopiowano treść!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-sky-300" />
                    <span>Kopiuj treść</span>
                  </>
                )}
              </button>

              {/* Kopiuj całość (z tematem) */}
              {subject && (
                <button
                  type="button"
                  onClick={handleCopyAll}
                  className="flex items-center space-x-1 px-2.5 py-1.5 rounded-full liquid-glass-button text-[11px] text-slate-300 hover:text-white transition-all cursor-pointer"
                  title="Kopiuj całość (temat + treść)"
                >
                  {copiedAll ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400" />
                      <span className="text-emerald-300 text-[10px] font-semibold">Skopiowano całość</span>
                    </>
                  ) : (
                    <span>Całość</span>
                  )}
                </button>
              )}
            </>
          ) : null /* W trybie edycji przyciski Zatwierdź / Anuluj są wyłącznie na dole w stałym pasku */}
        </div>
      </div>

      {/* Pasek tematu - spójny wizualnie i o identycznej wysokości w trybie podglądu i edycji */}
      {((isEditing && (type === 'email' || type === 'letter' || editedSubject)) || (!isEditing && subject)) && (
        <div className="px-4 py-2.5 bg-sky-950/30 border-b border-sky-500/20 flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <span className="px-2 py-0.5 rounded-md bg-sky-500/20 text-sky-300 font-bold text-[10px] uppercase tracking-wider flex-shrink-0">
              Temat:
            </span>
            {isEditing ? (
              <input
                type="text"
                value={editedSubject}
                onChange={(e) => setEditedSubject(e.target.value)}
                placeholder="Wpisz temat wiadomości..."
                className="flex-1 min-w-0 px-3 py-1 rounded-xl bg-slate-900/90 border border-sky-400/40 text-xs sm:text-sm text-white font-semibold focus:outline-none focus:border-sky-400 focus:ring-1 focus:ring-sky-400/30"
              />
            ) : (
              <span className="text-sky-100 font-semibold select-all truncate">{subject}</span>
            )}
          </div>
          {!isEditing && (
            <button
              type="button"
              onClick={handleCopySubject}
              className="flex items-center space-x-1 px-2.5 py-1 rounded-full liquid-glass-button text-[11px] text-sky-200 hover:text-white border-sky-400/30 transition-all cursor-pointer flex-shrink-0"
              title="Kopiuj sam temat"
            >
              {copiedSubject ? (
                <>
                  <Check className="w-3 h-3 text-emerald-400" />
                  <span className="text-emerald-300 text-[10px] font-bold">Skopiowano temat!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-sky-300" />
                  <span>Kopiuj temat</span>
                </>
              )}
            </button>
          )}
        </div>
      )}

      {/* Główna treść w trybie podglądu */}
      {!isEditing && (
        <div
          ref={contentRef}
          onClick={handleStartEdit}
          title="Kliknij, aby edytować treść lub temat bezpośrednio w karcie"
          className="p-4 sm:p-5 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap select-text text-slate-100 font-sans cursor-text hover:bg-white/[0.02] transition-colors w-full"
          style={{ minHeight: measuredHeight ? `${measuredHeight}px` : undefined }}
        >
          <FormattedInlineText text={body} />
        </div>
      )}

      {/* Główna treść w trybie edycji - identyczny padding i styl fontu 1:1, bez skurczenia ani przesunięcia */}
      {isEditing && (
        <div className="p-4 sm:p-5 w-full bg-slate-950/25">
          <textarea
            ref={textareaRef}
            value={editedBody}
            onChange={(e) => {
              setEditedBody(e.target.value);
              e.target.style.height = 'auto';
              const targetH = Math.max(e.target.scrollHeight + 12, measuredHeight, 260);
              e.target.style.height = `${targetH}px`;
            }}
            placeholder="Wprowadź treść..."
            className="w-full p-0 bg-transparent border-none text-xs sm:text-sm text-slate-100 font-sans leading-relaxed focus:outline-none focus:ring-0 resize-none box-border overflow-hidden formula-scroll block"
            style={{ height: measuredHeight ? `${measuredHeight}px` : 'auto' }}
            autoFocus
          />
        </div>
      )}

      {/* Dolny pasek karty dokumentu - stały, nigdy nie nachodzi na tekst ani się nie przesuwa z treścią */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-950/60 border-t border-white/[0.06] text-[11px] text-slate-400">
        {!isEditing ? (
          <>
            <span className="flex items-center gap-1.5 text-slate-400">
              <Edit3 className="w-3 h-3 text-sky-400 flex-shrink-0" />
              <span>Możesz edytować treść i temat bezpośrednio w karcie.</span>
            </span>
            <button
              type="button"
              onClick={handleStartEdit}
              className="flex items-center space-x-1.5 px-3 py-1 rounded-full liquid-glass-button text-[11px] text-sky-200 hover:text-white border-sky-400/30 transition-all cursor-pointer flex-shrink-0"
              title="Kliknij, aby edytować treść lub temat"
            >
              <Edit3 className="w-3 h-3 text-sky-300" />
              <span>Kliknij, aby edytować</span>
            </button>
          </>
        ) : (
          <>
            <span className="text-slate-300">Zmiany zostaną trwale zapamiętane po kliknięciu „Zatwierdź zmiany”.</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCancelEdit}
                className="px-3.5 py-1.5 rounded-full liquid-glass-button text-[11px] text-slate-300 hover:text-white transition-all cursor-pointer"
              >
                Anuluj
              </button>
              <button
                type="button"
                onClick={handleSaveEdit}
                className="flex items-center space-x-1.5 px-4 py-1.5 rounded-full bg-emerald-600/35 hover:bg-emerald-600/50 border border-emerald-400/50 text-emerald-100 text-xs font-bold transition-all cursor-pointer shadow-md"
              >
                <Check className="w-3.5 h-3.5 text-emerald-300" />
                <span>Zatwierdź zmiany</span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

const LetterBlock = DocumentCardBlock;

/**
 * Główny komponent renderujący wiadomości AI z obsługą matematyki i strukturyzowanych bloków edukacyjnych
 */
export const AiMessageRenderer: React.FC<AiMessageRendererProps> = ({ content, isStreaming = false }) => {
  useEffect(() => {
    ensureKatexCssLoaded();
  }, []);

  if (!content) return null;

  const animClass = isStreaming ? '' : 'animate-fadeIn';

  const blocks: Array<{
    type: 'code' | 'display_math' | 'table' | 'section' | 'list' | 'paragraph' | 'letter' | 'chart' | 'educational_file' | 'educational_image';
    content: string;
    language?: string;
    sectionType?: 'task' | 'formula' | 'solution' | 'step' | 'result' | 'tip' | 'example';
    documentType?: 'email' | 'letter' | 'prompt' | 'template' | 'document';
    stepNumber?: number;
    title?: string;
    chartPayload?: ChartDataPayload;
    educationalDocument?: EducationalDocument;
    educationalImage?: EducationalImageData;
  }> = [];

  // Normalizacja podziału linii i usunięcie poziomych kresek ---
  const normalized = content
    .replace(/\r\n/g, '\n')
    .replace(/^[ \t]*[-*_]{3,}[ \t]*$/gm, '');

  // Regex dla bloków kodu i display math
  const bigBlockRegex = /(```[\s\S]*?```|\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\])/g;
  const rawSegments = normalized.split(bigBlockRegex);

  for (let seg of rawSegments) {
    if (!seg.trim()) continue;

    // Blok kodu ```...```, bloki korespondencji/pisma ```email``` lub wykresy ```chart```
    if (seg.startsWith('```') && seg.endsWith('```')) {
      const firstNewline = seg.indexOf('\n');
      const lang = firstNewline !== -1 ? seg.slice(3, firstNewline).trim() : '';
      const code = firstNewline !== -1 ? seg.slice(firstNewline + 1, -3) : seg.slice(3, -3);
      const lowerLang = lang.toLowerCase();

      // Blok interaktywnego wykresu (funkcji lub danych)
      if (['chart', 'plot', 'wykres', 'graph', 'mathplot'].includes(lowerLang)) {
        try {
          const chartPayload = JSON.parse(code.trim());
          blocks.push({
            type: 'chart',
            content: code.trim(),
            chartPayload
          });
          continue;
        } catch {
          const cleanFn = code.trim().replace(/^f\(x\)\s*=\s*/i, '');
          blocks.push({
            type: 'chart',
            content: code.trim(),
            chartPayload: {
              type: 'function',
              fn: cleanFn
            }
          });
          continue;
        }
      }

      // JSON zawierający strukturę wykresu
      if (lowerLang === 'json' || !lowerLang) {
        try {
          const parsed = JSON.parse(code.trim());
          if (
            parsed &&
            typeof parsed === 'object' &&
            (parsed.type === 'function' ||
              parsed.type === 'bar' ||
              parsed.type === 'pie' ||
              parsed.type === 'line' ||
              parsed.fn ||
              (parsed.labels && parsed.data))
          ) {
            blocks.push({
              type: 'chart',
              content: code.trim(),
              chartPayload: parsed
            });
            continue;
          }
        } catch {}
      }

      // Dedykowane bloki gotowego tekstu do skopiowania (e-mail, pismo, prompt, szablon)
      if (['email', 'mail'].includes(lowerLang)) {
        blocks.push({
          type: 'letter',
          content: code.trim(),
          title: 'Wiadomość e-mail',
          documentType: 'email'
        });
      } else if (['letter', 'list', 'pismo'].includes(lowerLang)) {
        blocks.push({
          type: 'letter',
          content: code.trim(),
          title: 'Pismo oficjalne / List',
          documentType: 'letter'
        });
      } else if (['prompt', 'ai-prompt'].includes(lowerLang)) {
        blocks.push({
          type: 'letter',
          content: code.trim(),
          title: 'Prompt do AI',
          documentType: 'prompt'
        });
      } else if (['template', 'szablon', 'wzor', 'wzór'].includes(lowerLang)) {
        blocks.push({
          type: 'letter',
          content: code.trim(),
          title: 'Gotowy wzór / Szablon',
          documentType: 'template'
        });
      } else if (['document', 'dokument', 'edu-file', 'file', 'arkusz', 'prezentacja'].includes(lowerLang)) {
        let eduDoc: EducationalDocument | null = null;
        try {
          const trimmed = code.trim();
          if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
            const parsed = JSON.parse(trimmed);
            if (parsed && typeof parsed === 'object' && (parsed.type || parsed.title || parsed.sections || parsed.sheets || parsed.slides)) {
              const candidate = parsed as EducationalDocument;
              if (!candidate.fileId) {
                candidate.fileId = computeStableDocumentFileId(candidate);
              }
              eduDoc = candidate;
            }
          }
        } catch {}

        if (eduDoc) {
          blocks.push({
            type: 'educational_file',
            content: code.trim(),
            title: eduDoc.title || 'Dokument edukacyjny',
            educationalDocument: eduDoc
          });
        } else {
          blocks.push({
            type: 'letter',
            content: code.trim(),
            title: 'Gotowa treść do skopiowania',
            documentType: 'document'
          });
        }
      } else if (['wiadomosc', 'wiadomość'].includes(lowerLang)) {
        blocks.push({
          type: 'letter',
          content: code.trim(),
          title: 'Gotowa treść do skopiowania',
          documentType: 'document'
        });
      } else if (['image', 'graphic', 'grafika', 'ilustracja', 'rysunek', 'img-gen', 'diagram'].includes(lowerLang)) {
        let imgData: EducationalImageData | null = null;
        try {
          const parsed = JSON.parse(code.trim());
          if (parsed && typeof parsed === 'object') {
            imgData = {
              prompt: parsed.prompt || parsed.description || parsed.title || code.trim(),
              title: parsed.title,
              description: parsed.description,
              subject: parsed.subject,
              imageUrl: parsed.imageUrl || parsed.url
            };
          }
        } catch {
          imgData = {
            prompt: code.trim(),
            title: 'Ilustracja naukowa'
          };
        }
        if (imgData) {
          blocks.push({
            type: 'educational_image',
            content: code.trim(),
            title: imgData.title || 'Ilustracja edukacyjna',
            educationalImage: imgData
          });
        }
      } else if (lowerLang === 'json') {
        const trimmedCode = code.trim();
        let isHandled = false;
        try {
          if (trimmedCode.startsWith('{') && trimmedCode.endsWith('}')) {
            const parsed = JSON.parse(trimmedCode);
            if (parsed && typeof parsed === 'object' && parsed.type && ['pdf', 'docx', 'xlsx', 'pptx'].includes(parsed.type.toLowerCase()) && parsed.title) {
              blocks.push({
                type: 'educational_file',
                content: trimmedCode,
                title: parsed.title,
                educationalDocument: parsed as EducationalDocument
              });
              isHandled = true;
            } else if (parsed && typeof parsed === 'object' && (parsed.type === 'image' || parsed.prompt || (parsed.title && parsed.description && !parsed.sections && !parsed.sheets && !parsed.slides))) {
              blocks.push({
                type: 'educational_image',
                content: trimmedCode,
                title: parsed.title || 'Ilustracja edukacyjna',
                educationalImage: {
                  prompt: parsed.prompt || parsed.description || parsed.title || '',
                  title: parsed.title,
                  description: parsed.description,
                  subject: parsed.subject,
                  imageUrl: parsed.imageUrl || parsed.url
                }
              });
              isHandled = true;
            }
          }
        } catch {}
        if (!isHandled) {
          blocks.push({
            type: 'code',
            content: trimmedCode,
            language: 'json'
          });
        }
      } else {
        const trimmedCode = code.trim();
        const hasEmailOrLetterContent =
          /^(?:\*\*)?(?:temat|subject|do:|szanown[yaie]|dzień dobry)/im.test(trimmedCode) &&
          /(?:z poważaniem|z wyrazami szacunku|pozdrawiam|serdecznie pozdrawiam|łączę wyrazy|podpis)/i.test(trimmedCode);

        if (hasEmailOrLetterContent && (!lowerLang || ['text', 'txt', 'markdown', 'md', 'none', 'plaintext'].includes(lowerLang))) {
          blocks.push({
            type: 'letter',
            content: trimmedCode,
            title: 'Wiadomość e-mail / Pismo',
            documentType: 'email'
          });
        } else {
          blocks.push({
            type: 'code',
            content: trimmedCode,
            language: lang || undefined
          });
        }
      }
      continue;
    }

    // Blok matematyczny display: $$...$$ lub \[...\]
    if (
      (seg.startsWith('$$') && seg.endsWith('$$')) ||
      (seg.startsWith('\\[') && seg.endsWith('\\]'))
    ) {
      const mathContent = seg.slice(2, -2);
      const lastBlock = blocks[blocks.length - 1];
      if (lastBlock && lastBlock.type === 'section' && (!lastBlock.content || lastBlock.content.length < 100)) {
        lastBlock.content = lastBlock.content ? `${lastBlock.content}\n\n$$${mathContent.trim()}$$` : `$$${mathContent.trim()}$$`;
      } else {
        blocks.push({
          type: 'display_math',
          content: mathContent.trim()
        });
      }
      continue;
    }

    // Wykrywanie kompletnego gotowego e-maila lub listu w surowym tekście (np. gdy AI nie użyło ```email)
    const emailHeaderRegex = /(?:^|\n)(?:\*\*)?(?:temat|subject)(?:\*\*)?:\s*([^\n]+)/i;
    const emailHeaderMatch = seg.match(emailHeaderRegex);

    if (emailHeaderMatch && emailHeaderMatch.index !== undefined) {
      const emailStartIndex = emailHeaderMatch.index + (emailHeaderMatch[0].startsWith('\n') ? 1 : 0);
      const emailAndAfter = seg.slice(emailStartIndex);

      // Prawdziwy e-mail musi zawierać zwrot grzecznościowy ORAZ formułę kończącą / podpis,
      // i NIE może być instrukcją krok po kroku (np. poradnikiem jak stworzyć CV)
      const hasSalutation = /(?:^|\n)(?:\*\*)?(?:szanown[yaie]|dzień dobry|drogi|droga|cześć|witaj|dear|hello)\b/i.test(emailAndAfter);
      const signOffRegex = /(?:z poważaniem|z wyrazami szacunku|pozdrawiam|serdecznie pozdrawiam|łączę wyrazy|best regards)[\s\S]*?(?:\n[A-ZŁŚŻŹĆ][a-złśżźć]+ [A-ZŁŚŻŹĆ][a-złśżźć]+|\n\[[^\]]+\]|\n\n(?=[A-ZĄĆĘŁŃÓŚŹŻ])|$)/i;
      const signOffMatch = emailAndAfter.match(signOffRegex);
      const isGuideOrTutorial = /(?:krok\s*\d+|etap\s*\d+|\d+\.\s+\*\*|jak\s+(?:napisać|stworzyć|przygotować)\s+cv)/i.test(emailAndAfter);

      if (hasSalutation && signOffMatch && signOffMatch.index !== undefined && !isGuideOrTutorial) {
        const signOffEnd = signOffMatch.index + signOffMatch[0].length;
        const emailBody = emailAndAfter.slice(0, signOffEnd).trim();
        const beforeEmail = seg.slice(0, emailStartIndex).trim();
        const afterEmail = emailAndAfter.slice(signOffEnd).trim();

        if (beforeEmail) {
          blocks.push({
            type: 'paragraph',
            content: beforeEmail
          });
        }

        blocks.push({
          type: 'letter',
          title: 'Wiadomość e-mail',
          content: emailBody,
          documentType: 'email'
        });

        if (afterEmail) {
          seg = afterEmail;
        } else {
          continue;
        }
      }
    } else {
      // Przypadek 2: List lub pismo bez nagłówka "Temat:", ale ze zwrotem grzecznościowym i podpisem
      const salutationRegex = /(?:^|\n)(?:\*\*)?(?:szanown[yaie]\s+pan[a-z]*|szanowni\s+państwo|dzień\s+dobry)\b/i;
      const salutationMatch = seg.match(salutationRegex);
      if (salutationMatch && salutationMatch.index !== undefined) {
        const letterStartIndex = salutationMatch.index + (salutationMatch[0].startsWith('\n') ? 1 : 0);
        const letterAndAfter = seg.slice(letterStartIndex);
        const signOffRegex = /(?:z poważaniem|z wyrazami szacunku|pozdrawiam|serdecznie pozdrawiam|łączę wyrazy)[\s\S]*?(?:\n[A-ZŁŚŻŹĆ][a-złśżźć]+ [A-ZŁŚŻŹĆ][a-złśżźć]+|\n\[[^\]]+\]|\n\n(?=[A-ZĄĆĘŁŃÓŚŹŻ])|$)/i;
        const signOffMatch = letterAndAfter.match(signOffRegex);
        const isGuideOrTutorial = /(?:krok\s*\d+|etap\s*\d+|\d+\.\s+\*\*|jak\s+(?:napisać|stworzyć|przygotować)\s+cv)/i.test(letterAndAfter);

        if (signOffMatch && signOffMatch.index !== undefined && !isGuideOrTutorial && letterAndAfter.split('\n').length >= 4) {
          const signOffEnd = signOffMatch.index + signOffMatch[0].length;
          const letterBody = letterAndAfter.slice(0, signOffEnd).trim();
          const beforeLetter = seg.slice(0, letterStartIndex).trim();
          const afterLetter = letterAndAfter.slice(signOffEnd).trim();

          if (beforeLetter) {
            blocks.push({
              type: 'paragraph',
              content: beforeLetter
            });
          }

          blocks.push({
            type: 'letter',
            title: 'Wiadomość / List oficjalny',
            content: letterBody,
            documentType: 'letter'
          });

          if (afterLetter) {
            seg = afterLetter;
          } else {
            continue;
          }
        }
      }
    }

    // Analiza segmentu tekstowego linia po linii
    const lines = seg.split('\n');
    let currentParagraph: string[] = [];
    let currentList: string[] = [];
    let isInsideTable = false;
    let tableLines: string[] = [];

    const extractCleanSectionBody = (paragraphLines: string[], triggerPattern: RegExp): string => {
      const first = paragraphLines[0].trim();
      const rest = paragraphLines.slice(1).join('\n').trim();
      const inlineText = first
        .replace(triggerPattern, '')
        .replace(/^\*\*+\s*/, '')
        .replace(/\s*\*\*+$/, '')
        .trim();
      return [inlineText, rest].filter(Boolean).join('\n').trim();
    };

    const flushParagraph = () => {
      if (currentParagraph.length > 0) {
        const text = currentParagraph.join('\n').trim();
        if (text) {
          const firstLine = currentParagraph[0].trim();

          if (
            blocks.length > 0 &&
            blocks[blocks.length - 1].type === 'section' &&
            !blocks[blocks.length - 1].content &&
            !/^#{1,4}\s+/i.test(firstLine) &&
            !/^\*\*[^*]+:\*\*/i.test(firstLine)
          ) {
            blocks[blocks.length - 1].content = text;
            currentParagraph = [];
            return;
          }

          // 1. ZADANIE
          if (
            /^#{1,4}\s*(zadanie|treść zadania|treść)/i.test(firstLine) ||
            /^\*\*(zadanie|treść zadania)[^*:]*:\*\*/i.test(firstLine)
          ) {
            const body = extractCleanSectionBody(
              currentParagraph,
              /^(?:#{1,4}\s*|\*\*)?(?:zadanie|treść zadania|treść)[^*:]*(?::|\*\*)?\s*/i
            );
            blocks.push({
              type: 'section',
              sectionType: 'task',
              title: 'Zadanie',
              content: body
            });
          }
          // 2. ROZWIĄZANIE
          else if (
            /^#{1,4}\s*(rozwiązanie|sposób rozwiązania)/i.test(firstLine) ||
            /^\*\*(rozwiązanie)[^*:]*:\*\*/i.test(firstLine)
          ) {
            const body = extractCleanSectionBody(
              currentParagraph,
              /^(?:#{1,4}\s*|\*\*)?(?:rozwiązanie|sposób rozwiązania)[^*:]*(?::|\*\*)?\s*/i
            );
            blocks.push({
              type: 'section',
              sectionType: 'solution',
              title: 'Rozwiązanie',
              content: body
            });
          }
          // 3. KROK ROZWIĄZANIA
          else if (
            /^#{1,4}\s*(krok\s*\d+|etap\s*\d+)/i.test(firstLine) ||
            /^\*\*(krok\s*\d+|etap\s*\d+)[^*\n]*\*\*/i.test(firstLine) ||
            /^\d+\.\s+\*\*[^*]+\*\*/.test(firstLine)
          ) {
            const stepMatch = firstLine.match(/(\d+)/);
            const stepNum = stepMatch ? parseInt(stepMatch[1], 10) : undefined;
            const cleanTitle = firstLine
              .replace(/^(?:#{1,4}\s*|\*\*|\d+\.\s*)+/, '')
              .replace(/^(?:krok\s*\d+|etap\s*\d+)\s*[:.-]?\s*/i, '')
              .replace(/\*\*/g, '')
              .replace(/[:.-]+$/, '')
              .trim();
            const body = currentParagraph.slice(1).join('\n').trim();
            blocks.push({
              type: 'section',
              sectionType: 'step',
              stepNumber: stepNum,
              title: cleanTitle,
              content: body
            });
          }
          // 4. WZÓR / WZORY
          else if (
            /^#{1,4}\s*(wzór|wzory|formuła)/i.test(firstLine) ||
            /^\*\*(wzór|wzory|formuła)[^*:]*:\*\*/i.test(firstLine)
          ) {
            const body = extractCleanSectionBody(
              currentParagraph,
              /^(?:#{1,4}\s*|\*\*)?(?:wzór|wzory|formuła)[^*:]*(?::|\*\*)?\s*/i
            );
            blocks.push({
              type: 'section',
              sectionType: 'formula',
              title: 'Wzór',
              content: body
            });
          }
          // Dołączenie opisu zmiennych (np. "gdzie: ...") do otwartego wzoru
          else if (
            blocks.length > 0 &&
            blocks[blocks.length - 1].type === 'section' &&
            blocks[blocks.length - 1].sectionType === 'formula' &&
            /^(gdzie|gdzie:|przy czym:|oznaczenia:)/i.test(firstLine)
          ) {
            blocks[blocks.length - 1].content = blocks[blocks.length - 1].content
              ? `${blocks[blocks.length - 1].content}\n\n${text}`
              : text;
          }
          // 5. WYNIK / ODPOWIEDŹ
          else if (
            /^#{1,4}\s*(wynik|odpowiedź|podsumowanie)/i.test(firstLine) ||
            /^\*\*(wynik|odpowiedź|podsumowanie)[^*:]*:?\*\*/i.test(firstLine)
          ) {
            const body = extractCleanSectionBody(
              currentParagraph,
              /^(?:#{1,4}\s*|\*\*)?(?:wynik|odpowiedź|podsumowanie)[^*:]*(?::|\*\*)?\s*/i
            );
            blocks.push({
              type: 'section',
              sectionType: 'result',
              title: 'Wynik',
              content: body
            });
          }
          // 6. WAŻNA INFORMACJA / UWAGA / WSKAZÓWKA
          else if (
            /^#{1,4}\s*(uwaga|ważne|wskazówka|pamiętaj)/i.test(firstLine) ||
            /^\*\*(uwaga|ważne|wskazówka|pamiętaj)[^*:]*:\*\*/i.test(firstLine)
          ) {
            const body = extractCleanSectionBody(
              currentParagraph,
              /^(?:#{1,4}\s*|\*\*)?(?:uwaga|ważne|wskazówka|pamiętaj)[^*:]*(?::|\*\*)?\s*/i
            );
            blocks.push({
              type: 'section',
              sectionType: 'tip',
              title: 'Wskazówka',
              content: body
            });
          }
          // 7. PRZYKŁAD
          else if (
            /^#{1,4}\s*(przykład|case study)/i.test(firstLine) ||
            /^\*\*(przykład|case study)[^*:]*:\*\*/i.test(firstLine)
          ) {
            const body = extractCleanSectionBody(
              currentParagraph,
              /^(?:#{1,4}\s*|\*\*)?(?:przykład|case study)[^*:]*(?::|\*\*)?\s*/i
            );
            blocks.push({
              type: 'section',
              sectionType: 'example',
              title: 'Przykład',
              content: body
            });
          }
          // Standardowy akapit
          else {
            blocks.push({
              type: 'paragraph',
              content: text
            });
          }
        }
        currentParagraph = [];
      }
    };

    const flushList = () => {
      if (currentList.length > 0) {
        blocks.push({
          type: 'list',
          content: currentList.join('\n')
        });
        currentList = [];
      }
    };

    const flushTable = () => {
      if (tableLines.length > 0) {
        blocks.push({
          type: 'table',
          content: tableLines.join('\n')
        });
        tableLines = [];
        isInsideTable = false;
      }
    };

    for (const line of lines) {
      const trimmedLine = line.trim();

      // Całkowicie ignoruj kreski rozdzielające --- / *** / ___
      if (/^[-*_]{3,}\s*$/.test(trimmedLine)) {
        flushTable();
        flushList();
        flushParagraph();
        continue;
      }

      // Pusta linia rozdziela akapity
      if (!trimmedLine) {
        flushTable();
        flushList();
        flushParagraph();
        continue;
      }

      // Rozpoznawanie tabeli markdown (| ... |)
      if (trimmedLine.startsWith('|') && trimmedLine.endsWith('|')) {
        flushParagraph();
        flushList();
        isInsideTable = true;
        tableLines.push(trimmedLine);
        continue;
      } else if (isInsideTable) {
        flushTable();
      }

      // Rozpoznawanie elementów listy (- , * , 1. , 2. )
      if (/^([-*•]|\d+\.)\s+/.test(trimmedLine) && !/^\d+\.\s+\*\*[^*]+\*\*/.test(trimmedLine)) {
        flushParagraph();
        currentList.push(trimmedLine);
        continue;
      } else if (currentList.length > 0) {
        flushList();
      }

      currentParagraph.push(line);
    }

    flushTable();
    flushList();
    flushParagraph();
  }

  return (
    <div className="space-y-3 leading-relaxed text-slate-100 text-sm break-words selection:bg-indigo-500/30">
      {blocks.map((block, idx) => {
        // BLOK KODU
        if (block.type === 'code') {
          return <CodeBlock key={idx} code={block.content} language={block.language} />;
        }

        // BLOK PISMA / E-MAILA / PROMPTU / SZABLONU
        if (block.type === 'letter') {
          return (
            <DocumentCardBlock
              key={idx}
              content={block.content}
              title={block.title}
              type={block.documentType || 'email'}
            />
          );
        }

        // BLOK INTERAKTYWNEGO WYKRESU
        if (block.type === 'chart' && block.chartPayload) {
          return <InteractiveChartBlock key={idx} payload={block.chartPayload} />;
        }

        // BLOK GENEROWANEGO PLIKU EDUKACYJNEGO (PDF, DOCX, XLSX, PPTX) Z PODGLĄDEM I POBIERANIEM
        if (block.type === 'educational_file' && block.educationalDocument) {
          return (
            <EducationalFileBlock
              key={idx}
              documentData={block.educationalDocument}
            />
          );
        }

        // BLOK EDUKACYJNEJ GRAFIKI / ILUSTRACJI NAUKOWEJ
        if (block.type === 'educational_image' && block.educationalImage) {
          return (
            <EducationalImageBlock
              key={`edu-img-${idx}`}
              data={block.educationalImage}
            />
          );
        }

        // BLOK MATEMATYCZNY DISPLAY
        if (block.type === 'display_math') {
          return <MathRenderer key={idx} math={block.content} displayMode={true} />;
        }

        // TABELA MARKDOWN
        if (block.type === 'table') {
          const rows = block.content.split('\n').filter((r) => !r.includes('---'));
          if (rows.length === 0) return null;

          const headerRow = rows[0]
            .split('|')
            .map((c) => c.trim())
            .filter(Boolean);
          const bodyRows = rows.slice(1).map((r) =>
            r
              .split('|')
              .map((c) => c.trim())
              .filter(Boolean)
          );

          return (
            <div key={idx} className="my-3.5 overflow-x-auto formula-scroll rounded-2xl sm:rounded-3xl smoked-liquid-glass">
              <table className="w-full text-left text-xs sm:text-sm border-collapse">
                <thead>
                  <tr className="border-b border-white/10 bg-slate-950/60 text-slate-200">
                    {headerRow.map((h, i) => (
                      <th key={i} className="p-3.5 font-semibold">
                        <FormattedInlineText text={h} />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {bodyRows.map((row, rIdx) => (
                    <tr key={rIdx} className="hover:bg-white/[0.03] transition-colors">
                      {row.map((cell, cIdx) => (
                        <td key={cIdx} className="p-3.5 text-slate-100">
                          <FormattedInlineText text={cell} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }

        // DEDYKOWANA SEKCJA EDUKACYJNA (przydymiony Liquid Glass)
        if (block.type === 'section') {
          // ZADANIE
          if (block.sectionType === 'task') {
            return (
              <div key={idx} className={`my-2 space-y-1.5 ${animClass}`}>
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full smoked-liquid-glass text-cyan-200/90 font-semibold text-xs uppercase tracking-wider">
                  <BookOpen className="w-3.5 h-3.5 text-cyan-300/90 flex-shrink-0" />
                  <span>{block.title || 'Zadanie'}</span>
                </div>
                {block.content && (
                  <div className="text-slate-100 text-xs sm:text-sm leading-relaxed pl-1 pt-0.5">
                    <FormattedInlineText text={block.content} />
                  </div>
                )}
              </div>
            );
          }

          // WZÓR
          if (block.sectionType === 'formula') {
            const isMultiLineFormula = block.content.includes('\n') || block.content.length > 55;
            return (
              <div key={idx} className={`my-2 space-y-1.5 ${animClass}`}>
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full smoked-liquid-glass text-indigo-200/90 font-semibold text-xs uppercase tracking-wider">
                  <Sparkles className="w-3.5 h-3.5 text-indigo-300/90 flex-shrink-0" />
                  <span>{block.title || 'Wzór'}</span>
                </div>
                {block.content && (
                  <div className="pt-0.5">
                    {block.content.includes('$$') || block.content.includes('\\[') ? (
                      <FormattedInlineText text={block.content} />
                    ) : (
                      <div
                        className={`inline-flex max-w-full items-center px-4 py-2.5 ${
                          isMultiLineFormula ? 'rounded-2xl' : 'rounded-full'
                        } smoked-liquid-glass overflow-x-auto formula-scroll text-indigo-100 text-xs sm:text-sm leading-relaxed`}
                      >
                        <FormattedInlineText text={block.content} />
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          }

          // KROK ROZWIĄZANIA
          if (block.sectionType === 'step') {
            const stepNum = block.stepNumber;
            const cleanStepTitle = (block.title || '')
              .replace(/^(krok\s*\d+|etap\s*\d+)[:.-]?\s*/i, '')
              .replace(/^\*+|\*+$/g, '')
              .trim();

            return (
              <div
                key={idx}
                className={`my-2 p-3.5 sm:p-4 rounded-2xl smoked-liquid-glass space-y-1.5 ${animClass} transition-all hover:border-white/20`}
              >
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="w-5 h-5 rounded-full bg-slate-800/90 border border-white/15 text-indigo-200 text-[11px] font-bold flex items-center justify-center flex-shrink-0">
                    {stepNum || '•'}
                  </span>
                  <span className="text-xs sm:text-sm font-semibold text-slate-100 tracking-wide">
                    {stepNum ? `Krok ${stepNum}` : 'Krok'}
                    {cleanStepTitle ? ': ' : ''}
                    {cleanStepTitle && <FormattedInlineText text={cleanStepTitle} />}
                  </span>
                </div>
                {block.content && (
                  <div className="text-slate-200 text-xs sm:text-sm pl-7 leading-relaxed">
                    <FormattedInlineText text={block.content} />
                  </div>
                )}
              </div>
            );
          }

          // WYNIK: Większe kafelki mają proste boki i zaokrąglone rogi (rounded-2xl), a krótkie 1-liniowe mogą być kapsułką
          if (block.sectionType === 'result') {
            const cleanResultText = (block.content || '')
              .replace(/^(?:wynik|odpowiedź|podsumowanie)\s*[:=-]?\s*/i, '')
              .trim();
            const isLargeResult = cleanResultText.length > 48 || cleanResultText.includes('\n');

            return (
              <div key={idx} className={`my-2.5 ${animClass}`}>
                <div
                  className={`inline-flex ${
                    isLargeResult
                      ? 'flex-col sm:flex-row items-start sm:items-center rounded-2xl px-4 py-3.5 gap-3'
                      : 'flex-wrap items-center rounded-full px-4 py-2.5 gap-2.5'
                  } max-w-full smoked-liquid-glass border-emerald-400/25 overflow-x-auto formula-scroll`}
                >
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/25 text-emerald-200 font-semibold text-[11px] uppercase tracking-wider flex-shrink-0">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300 flex-shrink-0" />
                    <span>{block.title || 'Wynik'}</span>
                  </span>
                  {cleanResultText && (
                    <div className="text-emerald-50 font-semibold text-xs sm:text-sm leading-relaxed break-words min-w-0">
                      <FormattedInlineText text={cleanResultText} bareMath={true} />
                    </div>
                  )}
                </div>
              </div>
            );
          }

          // WSKAZÓWKA / UWAGA
          if (block.sectionType === 'tip') {
            return (
              <div key={idx} className={`my-2 space-y-1.5 ${animClass}`}>
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full smoked-liquid-glass text-amber-200/90 font-semibold text-xs uppercase tracking-wider">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-300/90 flex-shrink-0" />
                  <span>{block.title || 'Wskazówka'}</span>
                </div>
                {block.content && (
                  <div className="text-slate-200 text-xs sm:text-sm leading-relaxed pl-1 pt-0.5">
                    <FormattedInlineText text={block.content} />
                  </div>
                )}
              </div>
            );
          }

          // PRZYKŁAD
          if (block.sectionType === 'example') {
            return (
              <div key={idx} className={`my-2 space-y-1.5 ${animClass}`}>
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full smoked-liquid-glass text-indigo-200/90 font-semibold text-xs uppercase tracking-wider">
                  <Lightbulb className="w-3.5 h-3.5 text-indigo-300/90 flex-shrink-0" />
                  <span>{block.title || 'Przykład'}</span>
                </div>
                {block.content && (
                  <div className="text-slate-200 text-xs sm:text-sm leading-relaxed pl-1 pt-0.5">
                    <FormattedInlineText text={block.content} />
                  </div>
                )}
              </div>
            );
          }

          // ROZWIĄZANIE
          return (
            <div key={idx} className={`my-2 space-y-1.5 ${animClass}`}>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full smoked-liquid-glass text-indigo-200/90 font-semibold text-xs uppercase tracking-wider">
                <Calculator className="w-3.5 h-3.5 text-indigo-300/90 flex-shrink-0" />
                <span>{block.title || 'Rozwiązanie'}</span>
              </div>
              {block.content && (
                <div className="text-slate-100 text-xs sm:text-sm leading-relaxed pl-1 pt-0.5">
                  <FormattedInlineText text={block.content} />
                </div>
              )}
            </div>
          );
        }

        // LISTA
        if (block.type === 'list') {
          const items = block.content.split('\n');
          return (
            <ul key={idx} className="my-2 space-y-1.5 pl-2">
              {items.map((item, itemIdx) => {
                const isOrdered = /^\d+\.\s+/.test(item);
                const cleanItem = item.replace(/^([-*•]|\d+\.)\s+/, '');
                const numMatch = item.match(/^(\d+)\./);

                return (
                  <li key={itemIdx} className="flex items-start space-x-2.5 text-xs sm:text-sm">
                    {isOrdered && numMatch ? (
                      <span className="w-5 h-5 rounded-full bg-slate-800/90 border border-white/15 text-indigo-200 font-bold flex items-center justify-center text-[10px] flex-shrink-0 mt-0.5 shadow-sm">
                        {numMatch[1]}
                      </span>
                    ) : (
                      <span className="w-1.5 h-1.5 rounded-full bg-indigo-400/80 flex-shrink-0 mt-2 shadow-[0_0_6px_rgba(129,140,248,0.5)]" />
                    )}
                    <div className="text-slate-100 flex-1 leading-relaxed">
                      <FormattedInlineText text={cleanItem} />
                    </div>
                  </li>
                );
              })}
            </ul>
          );
        }

        // AKAPIT
        if (block.content.startsWith('#')) {
          const level = (block.content.match(/^#+/) || ['#'])[0].length;
          const headingText = block.content.replace(/^#+\s*/, '').replace(/^\*+|\*+$/g, '');
          if (level <= 2) {
            return (
              <h2 key={idx} className="text-base sm:text-lg font-bold text-white pt-2.5 pb-1.5 border-b border-white/10 tracking-wide">
                <FormattedInlineText text={headingText} />
              </h2>
            );
          }
          return (
            <h3 key={idx} className="text-sm sm:text-base font-semibold text-indigo-200 pt-1.5 tracking-wide">
              <FormattedInlineText text={headingText} />
            </h3>
          );
        }

        return (
          <p key={idx} className="leading-relaxed">
            <FormattedInlineText text={block.content} />
          </p>
        );
      })}
    </div>
  );
};
