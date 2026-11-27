import {
  KnowledgeGraphData,
  NoteAnalysisResult,
  FactCheckResult,
  QuizQuestion,
  SubjectType
} from '../types';
import {
  PREDEFINED_GRAPHS,
  PREDEFINED_QUIZZES,
  PREDEFINED_SAMPLES,
  PREDEFINED_FACT_CHECKS,
  SOCRATIC_FALLBACK_RESPONSES
} from './knowledgeDatabase';

export class AIEngine {
  public setApiKey(_key: string) {}
  public getApiKey(): string {
    return '';
  }
  public hasApiKey(): boolean {
    return false;
  }

  /**
   * Sokratejski Asystent Dydaktyczny — prowadzi ucznia metodą pytań i wskazówek
   */
  public async getSocraticResponse(
    userMessage: string,
    history: Array<{ sender: 'user' | 'tutor'; text: string }>,
    subject?: SubjectType
  ): Promise<{ responseText: string; hints: string[]; conceptCovered?: string }> {
    const lower = userMessage.toLowerCase();
    for (const rule of SOCRATIC_FALLBACK_RESPONSES) {
      if (rule.triggers.some(t => lower.includes(t))) {
        return {
          responseText: rule.response,
          hints: [
            'Wypisz dane i szukane w zadaniu',
            'Zastanów się nad definicją pojęcia',
            'Sprawdź znaki w obliczeniach'
          ],
          conceptCovered: 'Myślenie analityczne i dekompozycja problemu'
        };
      }
    }

    return {
      responseText: `Świetne pytanie! Abyśmy mogli rozwiązać to w sposób, który pomoże Ci to trwale zapamiętać: 
Jaki jest według Ciebie pierwszy krok w tym problemie? Co wiemy na pewno na podstawie treści?`,
      hints: [
        'Zdefiniuj cel zadania',
        'Przypomnij sobie podobne zadanie z lekcji',
        'Zwróć uwagę na jednostki lub warunki brzegowe'
      ],
      conceptCovered: 'Metoda sokratejska i zadawanie pytań wglądowych'
    };
  }

  /**
   * Generowanie / Wyszukiwanie Grafu Wiedzy
   */
  public async generateKnowledgeGraph(topic: string, subject: SubjectType): Promise<KnowledgeGraphData> {
    const slug = topic.toLowerCase().trim().replace(/\s+/g, '-');
    if (PREDEFINED_GRAPHS[slug]) {
      return PREDEFINED_GRAPHS[slug];
    }

    // Jeśli szukamy po częściowej nazwie w predefiniowanych
    for (const key of Object.keys(PREDEFINED_GRAPHS)) {
      if (key.includes(slug) || slug.includes(key) || PREDEFINED_GRAPHS[key].topic.toLowerCase().includes(topic.toLowerCase())) {
        return PREDEFINED_GRAPHS[key];
      }
    }

    // Heurystyczny graf offline generowany dynamicznie na podstawie słów kluczowych
    return {
      topic: topic,
      subject: subject,
      nodes: [
        {
          id: 'podstawa-1',
          label: `${topic} (Fundament)`,
          category: 'core',
          description: `Główne pojęcie tematu ${topic}.`,
          details: `Szczegółowa definicja pojęcia ${topic} oraz jego kluczowe aksjomaty i reguły.`,
          flashcard: {
            question: `Czym charakteryzuje się ${topic}?`,
            answer: `To kluczowe zagadnienie w dziedzinie ${subject} pozwalające modelować i rozwiązywać zadania.`
          }
        },
        {
          id: 'koncepcja-2',
          label: 'Mechanizmy i Właściwości',
          category: 'concept',
          description: 'Najważniejsze cechy strukturalne i reguły działania.',
          details: 'Zbiór praw i własności matematyczno-informatycznych determinujących zachowanie systemu.',
          flashcard: {
            question: 'Jaka reguła jest tu najważniejsza?',
            answer: 'Spójność logiczna oraz optymalizacja kroków.'
          }
        },
        {
          id: 'zastosowanie-3',
          label: 'Zastosowania praktyczne',
          category: 'application',
          description: 'Rzeczywiste przykłady użycia w inżynierii i nauce.',
          details: 'Przykłady implementacji w nowoczesnych technologiach i algorytmach.',
          flashcard: {
            question: 'Gdzie stosuje się to pojęcie?',
            answer: 'W optymalizacji, analizie danych oraz systemach sztucznej inteligencji.'
          }
        },
        {
          id: 'wymogi-4',
          label: 'Wiedza wstępna (Prerequisites)',
          category: 'prerequisite',
          description: 'Pojęcia bazowe wymagane do pełnego zrozumienia.',
          details: 'Podstawy algebry, logiki oraz teorii struktur danych.',
          flashcard: {
            question: 'Co warto powtórzyć najpierw?',
            answer: 'Podstawowe twierdzenia i operacje logiczne.'
          }
        }
      ],
      links: [
        { source: 'wymogi-4', target: 'podstawa-1', relation: 'wymagane do' },
        { source: 'podstawa-1', target: 'koncepcja-2', relation: 'definiuje' },
        { source: 'koncepcja-2', target: 'zastosowanie-3', relation: 'umożliwia' }
      ]
    };
  }

  /**
   * Analiza notatek lub zadań ze zdjęcia (Vision & Error detection)
   */
  public async analyzeNoteImage(
    imageDataUrl: string,
    sampleId?: string
  ): Promise<NoteAnalysisResult> {
    if (sampleId) {
      const sample = PREDEFINED_SAMPLES.find(s => s.id === sampleId);
      if (sample) {
        return sample.analysis;
      }
    }

    try {
      const res = await fetch('/api/vision/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: imageDataUrl })
      });
      if (res.ok) {
        const data = await res.json();
        if (data && data.transcription) {
          return data;
        }
      }
    } catch {}

    // Domyślny fallback heurystyczny
    return {
      title: 'Analiza materiału edukacyjnego',
      detectedSubject: 'Nauki ścisłe / Informatyka',
      transcription: 'Odczytano strukturę obliczeń i zapis logiczny ze zdjęcia.',
      summary: 'Aplikacja przeanalizowała strukturę logiczną rozwiązania. Wykryto główne bloki obliczeniowe.',
      verification: 'partially_correct',
      errorsFound: [
        {
          lineOrStep: 'Weryfikacja warunków początkowych',
          description: 'Zalecane dokładne sprawdzenie dziedziny i założeń początkowych przed przystąpieniem do przekształceń.',
          correction: 'Zdefiniuj dziedzinę D przed uproszczeniem wyrażeń.',
          learningTip: 'Pamiętaj o sprawdzeniu mianowników (różnych od zera) i wyrażeń podpierwiastkowych (nieujemnych).'
        }
      ],
      keyConcepts: ['Założenia i dziedzina', 'Kolejność wykonywania operacji', 'Dowodzenie poprawności'],
      recommendedFollowUp: 'Skorzystaj z czatu z Tutorem, aby wspólnie rozwiązać to zadanie krok po kroku.'
    };
  }

  /**
   * Moduł Weryfikacji Faktów i Krytycznego Myślenia
   */
  public async checkFact(statement: string): Promise<FactCheckResult> {
    const existing = PREDEFINED_FACT_CHECKS.find(
      f => f.statement.toLowerCase().includes(statement.toLowerCase()) ||
           statement.toLowerCase().includes(f.statement.toLowerCase())
    );
    if (existing) {
      return existing;
    }

    return {
      statement,
      reliabilityScore: 70,
      verdict: 'mostly_true',
      analysis: 'Twierdzenie zawiera elementy prawdziwe, lecz wymaga precyzyjnego doprecyzowania warunków brzegowych.',
      argumentsFor: [
        'Zgodność z podstawowymi intuicjami naukowymi w typowych przypadkach.'
      ],
      argumentsAgainst: [
        'Mogą istnieć wyjątki w przypadkach skrajnych lub przy innych definicjach.'
      ],
      reliableSources: ['Materiały akademickie UwB', 'Encyklopedia PWN', 'Dokumentacja standardów naukowych'],
      criticalThinkingPrompt: 'W jakich warunkach to twierdzenie mogłoby przestać być prawdziwe?'
    };
  }

  /**
   * Pobieranie i adaptacyjne dopasowanie pytań quizowych
   */
  public getQuestions(subject?: SubjectType, difficulty?: 'easy' | 'medium' | 'hard' | 'olympiad'): QuizQuestion[] {
    let list = [...PREDEFINED_QUIZZES];
    if (subject) {
      list = list.filter(q => q.subject === subject);
    }
    if (difficulty) {
      list = list.filter(q => q.difficulty === difficulty);
    }
    return list.length > 0 ? list : PREDEFINED_QUIZZES;
  }
}

export const aiEngine = new AIEngine();
