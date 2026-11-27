import type { StepByStepGuide } from '../types/index.ts';
import { canPersistUserData, isNonPersonalizedMode } from '../services/modeIsolation.ts';

export interface SavedNotebookHelpNote {
  id: string;
  assistanceId: string;
  title: string;
  category: string;
  content: string;
  createdAt: string;
  source: 'help_assistant';
}

/**
 * Czysty generator dokumentu Markdown bez wewnętrznych ID systemowych ani technicznych tagów (Stage 8)
 */
export function generateGuideMarkdown(guide: StepByStepGuide): string {
  if (!guide) return '';
  const parts: string[] = [];

  // Tytuł i metadane
  parts.push(`# ${guide.title}`);
  parts.push('');
  const meta: string[] = [];
  if (guide.category) meta.push(`**Obszar:** ${guide.category}`);
  if (guide.estimatedMinutes) meta.push(`**Szacowany czas:** ${guide.estimatedMinutes} min`);
  if (guide.difficultyLevel) meta.push(`**Poziom:** ${guide.difficultyLevel}`);
  meta.push(`**Data utworzenia:** ${new Date(guide.createdAt || Date.now()).toLocaleDateString('pl-PL')}`);
  parts.push(`> ${meta.join(' | ')}`);
  parts.push('');

  // Cel lub opis
  if (guide.goal) {
    parts.push('## Cel przewodnika');
    parts.push(guide.goal);
    parts.push('');
  } else if (guide.description) {
    parts.push('## Opis zadania');
    parts.push(guide.description);
    parts.push('');
  }

  // Kafelki wiedzy i przygotowanie
  if (guide.cards && guide.cards.length > 0) {
    parts.push('---');
    parts.push('## Kluczowe aspekty i przygotowanie');
    parts.push('');
    for (const card of guide.cards) {
      parts.push(`### ${card.title}`);
      parts.push(card.content);
      if (card.details) {
        parts.push('');
        parts.push(`**Wskazówki i szczegóły:**`);
        parts.push(card.details);
      }
      if (card.deepening) {
        parts.push('');
        parts.push(`> **Analiza ekspercka AI:** ${card.deepening.detailedAnalysis}`);
        if (card.deepening.proTips && card.deepening.proTips.length > 0) {
          parts.push(`> **Wskazówki (Pro-tips):** ${card.deepening.proTips.join(' • ')}`);
        }
      }
      parts.push('');
    }
  }

  // Procedura krok po kroku
  if (guide.steps && guide.steps.length > 0) {
    parts.push('---');
    parts.push('## Procedura krok po kroku');
    parts.push('');
    guide.steps.forEach((step, idx) => {
      const num = step.stepNumber ?? idx + 1;
      parts.push(`### Krok ${num}: ${step.title}`);
      const instr = step.instruction || (step as any).instructions || '';
      if (instr) parts.push(`**Instrukcja:** ${instr}`);
      if (step.contextLocation) parts.push(`- **Gdzie wykonać:** ${step.contextLocation}`);
      if (step.whyImportant) parts.push(`- **Dlaczego to istotne:** ${step.whyImportant}`);
      if (step.expectedOutcome) parts.push(`- **Oczekiwany rezultat:** ${step.expectedOutcome}`);
      if (step.verification) parts.push(`- **Weryfikacja wykonania:** ${step.verification}`);
      if (step.troubleshootingTip) parts.push(`- **Częsty błąd / uwaga:** ${step.troubleshootingTip}`);
      if (step.deepening) {
        parts.push('');
        parts.push(`> **Pogłębienie z AI:** ${step.deepening.detailedAnalysis}`);
        if (step.deepening.proTips && step.deepening.proTips.length > 0) {
          parts.push(`> **Wskazówki eksperta:** ${step.deepening.proTips.join(' • ')}`);
        }
      }
      parts.push('');
    });
  }

  parts.push('---');
  parts.push('*Wygenerowano w Kerykio Learn — Asystent Pomocy AI*');

  return parts.join('\n');
}

/**
 * Zapisuje sformatowaną notatkę przewodnika do localStorage z izolacją per użytkownik bez duplikatów
 */
export function saveGuideToNotebook(
  guide: StepByStepGuide,
  userScope: string
): { success: boolean; isUpdate: boolean; noteId: string } {
  if (!canPersistUserData() || isNonPersonalizedMode()) {
    return { success: false, isUpdate: false, noteId: '' };
  }
  if (typeof window === 'undefined' && typeof (globalThis as any).localStorage === 'undefined') {
    return { success: false, isUpdate: false, noteId: '' };
  }
  const scope = userScope && userScope !== 'guest' ? `user_${userScope}` : 'guest';
  const storageKey = `kerykio_${scope}_notebook_notes`;
  const aid = guide.assistanceId || (guide.id ? guide.id.replace(/^guide-/, '') : Date.now().toString(36));
  const noteId = `note_${aid}`;

  try {
    const existingRaw = (globalThis as any).localStorage.getItem(storageKey);
    const existingNotes: SavedNotebookHelpNote[] = existingRaw ? JSON.parse(existingRaw) : [];
    const existingIdx = existingNotes.findIndex(
      (n) => n.id === noteId || (n.assistanceId && n.assistanceId === aid)
    );

    const noteItem: SavedNotebookHelpNote = {
      id: noteId,
      assistanceId: aid,
      title: guide.title,
      category: guide.category || 'ogólne',
      content: generateGuideMarkdown(guide),
      createdAt: new Date().toISOString(),
      source: 'help_assistant'
    };

    let isUpdate = false;
    if (existingIdx >= 0) {
      existingNotes[existingIdx] = noteItem;
      isUpdate = true;
    } else {
      existingNotes.unshift(noteItem);
    }

    (globalThis as any).localStorage.setItem(storageKey, JSON.stringify(existingNotes));
    return { success: true, isUpdate, noteId };
  } catch (err) {
    console.warn('Nie udało się zapisać notatki w notatniku:', err);
    return { success: false, isUpdate: false, noteId };
  }
}

/**
 * Sprawdza czy dany przewodnik został już zapisany w notatniku użytkownika
 */
export function isGuideInNotebook(guideIdOrAssistanceId: string, userScope: string): boolean {
  if (!canPersistUserData() || isNonPersonalizedMode()) return false;
  if (typeof window === 'undefined' && typeof (globalThis as any).localStorage === 'undefined') return false;
  const scope = userScope && userScope !== 'guest' ? `user_${userScope}` : 'guest';
  const storageKey = `kerykio_${scope}_notebook_notes`;
  try {
    const raw = (globalThis as any).localStorage.getItem(storageKey);
    if (!raw) return false;
    const notes: SavedNotebookHelpNote[] = JSON.parse(raw);
    const cleanId = guideIdOrAssistanceId.replace(/^guide-/, '').replace(/^note_/, '');
    return notes.some(
      (n) =>
        n.id === `note_${cleanId}` ||
        n.assistanceId === cleanId ||
        n.assistanceId === guideIdOrAssistanceId
    );
  } catch {
    return false;
  }
}

/**
 * Eksportuje czysty dokument Markdown bezpośrednio do pobrania w przeglądarce
 */
export function downloadGuideAsMarkdown(guide: StepByStepGuide): void {
  if (typeof window === 'undefined' || !guide) return;
  const markdown = generateGuideMarkdown(guide);
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const slug = (guide.title || 'przewodnik')
    .toLowerCase()
    .replace(/[^a-z0-9ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
  a.download = `przewodnik-${slug || 'kerykio'}.md`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
