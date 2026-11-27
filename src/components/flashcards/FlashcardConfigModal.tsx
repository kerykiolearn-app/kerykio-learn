import React, { useState, useEffect, useRef } from 'react';
import { FlashcardDeck, FlashcardCategory } from '../../types';
import { aiService } from '../../services/aiService';
import { ecosystemService } from '../../services/ecosystemService';
import { profileService } from '../../services/profileService';
import { isNonPersonalizedMode } from '../../services/modeIsolation';
import { soundEffects } from '../../utils/soundEffects';
import { FlashcardGeneratingModal } from './FlashcardGeneratingModal';
import {
  X,
  Sparkles,
  Layers,
  FolderPlus,
  Plus,
  Check,
  BookOpen
} from 'lucide-react';

interface FlashcardConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTopic?: string;
  initialCategory?: string;
  contextSummary?: string;
  availableSessionTopics?: string[];
  linkedTutorSessionId?: string;
  initialCardCount?: number;
  initialGoalId?: string;
  ephemeral?: boolean;
  onDeckCreated: (deck: FlashcardDeck) => void;
}

export const FlashcardConfigModal: React.FC<FlashcardConfigModalProps> = ({
  isOpen,
  onClose,
  initialTopic = 'Wiedza ogólna',
  initialCategory = '',
  contextSummary = '',
  availableSessionTopics,
  linkedTutorSessionId,
  initialCardCount,
  initialGoalId,
  ephemeral = false,
  onDeckCreated
}) => {
  const isEphemeralMode = Boolean(ephemeral || isNonPersonalizedMode());
  const [topic, setTopic] = useState(() => {
    if (availableSessionTopics && availableSessionTopics.length === 1) {
      return availableSessionTopics[0];
    }
    return initialTopic;
  });
  const [cardCount, setCardCount] = useState<number>(() => initialCardCount || 5);
  const [isCustomCount, setIsCustomCount] = useState<boolean>(() => !!initialCardCount && ![5, 10, 15, 20].includes(initialCardCount));
  const [customCountInput, setCustomCountInput] = useState<string>(() => (initialCardCount && ![5, 10, 15, 20].includes(initialCardCount)) ? String(initialCardCount) : '');
  const [difficulty, setDifficulty] = useState<string>('standardowy');

  // Kategorie i tematy z ecosystemService (w trybie bez personalizacji brak trwałej bazy)
  const [categories, setCategories] = useState<FlashcardCategory[]>(() =>
    isEphemeralMode ? [] : ecosystemService.getCategories()
  );
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('');
  const [newCategoryName, setNewCategoryName] = useState<string>('');
  const [isCreatingCategory, setIsCreatingCategory] = useState<boolean>(false);

  const [selectedTopicName, setSelectedTopicName] = useState<string>('');
  const [newTopicName, setNewTopicName] = useState<string>('');
  const [isCreatingTopic, setIsCreatingTopic] = useState<boolean>(false);

  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [isCompleted, setIsCompleted] = useState<boolean>(false);
  const [pendingDeck, setPendingDeck] = useState<FlashcardDeck | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const hasEmittedRef = useRef(false);

  useEffect(() => {
    if (isOpen) {
      hasEmittedRef.current = false;
    }
  }, [isOpen]);

  useEffect(() => {
    if (isEphemeralMode) {
      setCategories([]);
      setSelectedCategoryId('new');
      setNewCategoryName(initialCategory || 'Sesja tymczasowa');
      setIsCreatingCategory(true);
    } else {
      const cats = ecosystemService.getCategories();
      setCategories(cats);

      // Domyślny wybór kategorii
      if (initialCategory) {
        const match = cats.find((c) => c.name.toLowerCase() === initialCategory.toLowerCase());
        if (match) {
          setSelectedCategoryId(match.id);
        } else {
          setSelectedCategoryId('new');
          setNewCategoryName(initialCategory);
          setIsCreatingCategory(true);
        }
      } else if (cats.length > 0) {
        setSelectedCategoryId(cats[0].id);
      } else {
        setSelectedCategoryId('new');
        setNewCategoryName('Główna');
        setIsCreatingCategory(true);
      }
    }

    // Prefill tematu z sesji Tutora Maya
    const preferredTopic = (availableSessionTopics && availableSessionTopics.length > 0)
      ? (initialTopic && availableSessionTopics.includes(initialTopic) ? initialTopic : availableSessionTopics[0])
      : (initialTopic && initialTopic !== 'Wiedza ogólna' ? initialTopic : '');
    if (preferredTopic) {
      setTopic(preferredTopic);
    }
  }, [isOpen, initialCategory, initialTopic, availableSessionTopics, isEphemeralMode]);

  if (!isOpen) return null;

  const currentCategory = categories.find((c) => c.id === selectedCategoryId);
  const availableTopics = currentCategory ? currentCategory.topics : [];

  const parsedCustom = parseInt(customCountInput, 10);
  const isCustomValid = !isNaN(parsedCustom) && parsedCustom >= 1 && parsedCustom <= 50;
  const effectiveCount = isCustomCount ? (isCustomValid ? parsedCustom : 5) : cardCount;
  const canSubmit = topic.trim().length > 0 && (!isCustomCount || isCustomValid);

  const handleAnimationFinished = () => {
    setIsGenerating(false);
    setIsCompleted(false);
    if (pendingDeck && !hasEmittedRef.current) {
      hasEmittedRef.current = true;
      onDeckCreated(pendingDeck);
      onClose();
    }
  };

  if (isGenerating) {
    return (
      <FlashcardGeneratingModal
        isOpen={true}
        topic={topic.trim() || 'Wiedza ogólna'}
        count={effectiveCount}
        isCompleted={isCompleted}
        onFinishedAnimation={handleAnimationFinished}
      />
    );
  }

  const handleCreate = async () => {
    if (!topic.trim() || !canSubmit) return;
    setIsGenerating(true);
    setIsCompleted(false);
    setErrorMessage(null);

    try {
      if (isEphemeralMode) {
        const subjectLabel = newCategoryName.trim() || initialCategory || 'Ogólne';
        const cards = await aiService.generateCustomFlashcards({
          topic: topic.trim(),
          category: subjectLabel,
          contextSummary,
          count: effectiveCount,
          difficulty,
          userProfile: undefined
        });

        if (!cards || cards.length === 0) {
          throw new Error('Nie udało się wygenerować fiszek. Spróbuj ponownie.');
        }

        const deckId = `ephemeral-deck-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const trackedCards = cards.map((c, idx) => ({
          id: `ephemeral-fc-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          deckId,
          categoryId: subjectLabel,
          topic: topic.trim(),
          front: c.front.trim(),
          back: c.back.trim(),
          explanation: c.explanation?.trim() || undefined,
          source: linkedTutorSessionId ? 'tutor' : 'ephemeral',
          status: 'new' as const,
          reviewCount: 0,
          wrongCount: 0
        }));

        const transientDeck: FlashcardDeck = {
          id: deckId,
          title: `Fiszki: ${topic.trim()}`,
          categoryId: subjectLabel,
          source: linkedTutorSessionId ? 'tutor' : 'ephemeral',
          linkedTutorSessionId,
          cards: trackedCards,
          verification: (cards as any)?.verification,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };

        setPendingDeck(transientDeck);
        setIsCompleted(true);
        return;
      }

      // 1. Ustal kategorię
      let targetCatName = '';
      if (isCreatingCategory || selectedCategoryId === 'new') {
        const cleanName = newCategoryName.trim() || 'Ogólne';
        const created = ecosystemService.createCategory(cleanName);
        targetCatName = created.name;
      } else if (currentCategory) {
        targetCatName = currentCategory.name;
      } else {
        targetCatName = 'Ogólne';
      }

      // 2. Ustal temat
      let targetTopicName: string | undefined = undefined;
      if (isCreatingTopic || selectedTopicName === 'new') {
        targetTopicName = newTopicName.trim() || topic.trim();
      } else if (selectedTopicName) {
        targetTopicName = selectedTopicName;
      } else {
        targetTopicName = topic.trim();
      }

      // 3. Wygeneruj fiszki z AI
      const cards = await aiService.generateCustomFlashcards({
        topic: topic.trim(),
        category: targetCatName,
        contextSummary,
        count: effectiveCount,
        difficulty,
        userProfile: profileService.getProfile()
      });

      if (!cards || cards.length === 0) {
        throw new Error('Nie udało się wygenerować fiszek. Spróbuj ponownie.');
      }

      // 4. Utwórz trwałą talię w ekosystemie
      const newDeck = ecosystemService.createDeck({
        title: `Fiszki: ${topic.trim()}`,
        categoryName: targetCatName,
        topicName: targetTopicName,
        source: linkedTutorSessionId ? 'tutor' : 'czat_i_nauka',
        linkedTutorSessionId,
        goalId: initialGoalId,
        cards
      });

      setPendingDeck(newDeck);
      // Prawdziwy postęp: powiadom modal o sukcesie backendu, co animuje pasek do 100%
      setIsCompleted(true);
    } catch (err: any) {
      console.error('Flashcard creation error:', err);
      setIsGenerating(false);
      setIsCompleted(false);
      setErrorMessage(err.message || 'Wystąpił błąd podczas generowania fiszek.');
    }
  };

  const capsuleClass = (active: boolean) =>
    active
      ? 'option-glass-selected text-white border-indigo-400/55 shadow-[inset_0_1px_1px_rgba(255,255,255,0.25),0_4px_14px_rgba(79,70,229,0.22)]'
      : 'smoked-liquid-glass bg-white/[0.05] hover:bg-white/[0.11] text-slate-300 hover:text-white border-white/12 hover:border-indigo-400/35';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-950/50 backdrop-blur-[24px] animate-fadeIn">
      <div className="relative w-full max-w-lg liquid-glass border border-subtle/80 rounded-2xl sm:rounded-3xl p-4 sm:p-6 md:p-7 shadow-2xl space-y-5 max-h-[96dvh] sm:max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-subtle/40">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-indigo-600/20 text-indigo-400 border border-indigo-500/30">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">
                {isEphemeralMode ? 'Tymczasowy zestaw fiszek AI' : 'Tworzenie talii fiszek'}
              </h2>
              <p className="text-xs text-slate-400">
                {isEphemeralMode
                  ? 'Wygeneruj tymczasowy zestaw fiszek AI tylko na bieżącą sesję (bez zapisu)'
                  : 'Wygeneruj fiszki i zapisz je w strukturze nauki'}
              </p>
            </div>
          </div>

          <button
            onClick={() => {
              soundEffects.play('popupClose');
              onClose();
            }}
            disabled={isGenerating}
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {errorMessage && (
          <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-xs text-rose-300">
            {errorMessage}
          </div>
        )}

        <div className="space-y-4">
          {/* Wykryte tematy z sesji Live */}
          {availableSessionTopics && availableSessionTopics.length > 0 && (
            <div className="p-3 rounded-2xl bg-indigo-950/50 border border-indigo-500/30 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-indigo-300 flex items-center space-x-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Wykryte tematy w tej sesji:</span>
                </span>
                {availableSessionTopics.length === 1 && (
                  <span className="text-[10px] text-emerald-400 font-semibold bg-emerald-950/60 px-2 py-0.5 rounded-full border border-emerald-500/40">
                    Automatycznie wybrany
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {availableSessionTopics.map((t) => (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={topic === t}
                    onClick={() => setTopic(t)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-all duration-200 active:scale-95 cursor-pointer ${
                      topic === t
                        ? 'option-glass-selected text-white border-indigo-400/55 shadow-[inset_0_1px_1px_rgba(255,255,255,0.25),0_4px_14px_rgba(79,70,229,0.22)]'
                        : 'smoked-liquid-glass bg-white/[0.05] hover:bg-white/[0.11] text-slate-300 hover:text-white border-white/12 hover:border-indigo-400/35'
                    }`}
                  >
                    {t}
                  </button>
                ))}
                {availableSessionTopics.length > 1 && (
                  <button
                    type="button"
                    aria-pressed={topic === availableSessionTopics.join(', ')}
                    onClick={() => setTopic(availableSessionTopics.join(', '))}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-all duration-200 active:scale-95 cursor-pointer ${
                      topic === availableSessionTopics.join(', ')
                        ? 'option-glass-selected text-white border-purple-400/55 shadow-[inset_0_1px_1px_rgba(255,255,255,0.25),0_4px_14px_rgba(147,51,234,0.22)]'
                        : 'smoked-liquid-glass bg-white/[0.05] hover:bg-white/[0.11] text-purple-300 hover:text-white border-purple-500/30'
                    }`}
                  >
                    Wszystkie tematy aktualnej sesji
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Temat fiszek */}
          <div>
            <label className="text-xs font-semibold text-slate-300 block mb-1">
              Temat / Zagadnienie
            </label>
            <input
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="np. Słówka angielskie B2 lub Prawa Keplera"
              className="w-full px-3.5 py-2.5 liquid-glass-input rounded-xl text-xs text-white placeholder-slate-400 focus:outline-none focus:border-indigo-500"
            />
          </div>

          {/* Kategoria docelowa (ukryta w trybie bez personalizacji — zastąpiona lekkim opcjonalnym polem dziedziny) */}
          {isEphemeralMode ? (
            <div>
              <label className="text-xs font-semibold text-slate-300 block mb-1">
                Dziedzina / przedmiot (opcjonalnie)
              </label>
              <input
                type="text"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder="np. Biologia, Matematyka, Język angielski..."
                className="w-full px-3.5 py-2.5 liquid-glass-input rounded-xl text-xs text-white placeholder-slate-400 focus:outline-none focus:border-indigo-500"
              />
            </div>
          ) : (
            <>
          {/* Kategoria docelowa */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-slate-300">Kategoria</label>
              <button
                type="button"
                onClick={() => {
                  const nextCreating = !isCreatingCategory;
                  setIsCreatingCategory(nextCreating);
                  if (nextCreating) {
                    setSelectedCategoryId('new');
                  } else if (categories.length > 0 && (!selectedCategoryId || selectedCategoryId === 'new')) {
                    setSelectedCategoryId(categories[0].id);
                    setSelectedTopicName('');
                  }
                }}
                className="px-2.5 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.12] border border-white/12 text-[11px] text-indigo-300 hover:text-white font-medium flex items-center gap-1 transition-all duration-200 active:scale-95 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>{isCreatingCategory ? 'Wybierz z listy' : 'Nowa kategoria'}</span>
              </button>
            </div>

            {isCreatingCategory || categories.length === 0 ? (
              <input
                type="text"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder="Wpisz nazwę nowej kategorii (np. Biologia, Język Angielski)..."
                className="w-full px-4 py-2.5 liquid-glass-input rounded-2xl text-xs text-white placeholder-slate-400 focus:outline-none focus:border-indigo-500"
              />
            ) : (
              <div
                role="group"
                aria-label="Wybór kategorii talii fiszek"
                className="flex flex-wrap items-center gap-2"
              >
                {categories.map((c) => {
                  const isSelected = selectedCategoryId === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-pressed={isSelected}
                      data-selected={isSelected}
                      onClick={() => {
                        setSelectedCategoryId(c.id);
                        if (!c.topics.includes(selectedTopicName)) {
                          setSelectedTopicName('');
                        }
                      }}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 sm:px-4 sm:py-2 rounded-full text-xs font-medium tracking-tight backdrop-blur-[20px] border transition-all duration-200 active:scale-95 cursor-pointer select-none ${capsuleClass(isSelected)}`}
                    >
                      <span>{c.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Temat w kategorii */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-slate-300">Temat w kategorii</label>
              <button
                type="button"
                onClick={() => {
                  const nextCreatingTopic = !isCreatingTopic;
                  setIsCreatingTopic(nextCreatingTopic);
                  if (nextCreatingTopic) {
                    setSelectedTopicName('new');
                  } else if (selectedTopicName === 'new') {
                    setSelectedTopicName('');
                  }
                }}
                className="px-2.5 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.12] border border-white/12 text-[11px] text-indigo-300 hover:text-white font-medium flex items-center gap-1 transition-all duration-200 active:scale-95 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>{isCreatingTopic ? 'Wybierz z listy' : 'Nowy temat'}</span>
              </button>
            </div>

            {isCreatingTopic || availableTopics.length === 0 ? (
              <input
                type="text"
                value={newTopicName}
                onChange={(e) => setNewTopicName(e.target.value)}
                placeholder="Nazwa tematu (np. Czasowniki nieregularne, Układ krążenia)..."
                className="w-full px-4 py-2.5 liquid-glass-input rounded-2xl text-xs text-white placeholder-slate-400 focus:outline-none focus:border-indigo-500"
              />
            ) : (
              <div
                role="group"
                aria-label="Wybór tematu fiszek"
                className="flex flex-wrap items-center gap-2"
              >
                <button
                  type="button"
                  aria-pressed={selectedTopicName === ''}
                  data-selected={selectedTopicName === ''}
                  onClick={() => setSelectedTopicName('')}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-all duration-200 active:scale-95 cursor-pointer select-none ${capsuleClass(selectedTopicName === '')}`}
                >
                  Ogólny
                </button>
                {availableTopics.map((t, idx) => {
                  const isTopicSelected = selectedTopicName === t;
                  return (
                    <button
                      key={`${t}-${idx}`}
                      type="button"
                      aria-pressed={isTopicSelected}
                      data-selected={isTopicSelected}
                      onClick={() => setSelectedTopicName(t)}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-all duration-200 active:scale-95 cursor-pointer select-none ${capsuleClass(isTopicSelected)}`}
                    >
                      {t}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
            </>
          )}

          {/* Liczba fiszek */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-300">Liczba fiszek</label>
              <span className="text-[10px] text-slate-400">od 1 do 50</span>
            </div>

            <div className="grid grid-cols-5 gap-1.5">
              {[5, 10, 15, 20].map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => {
                    setCardCount(cnt);
                    setIsCustomCount(false);
                    setCustomCountInput('');
                  }}
                  className={`py-2 rounded-full text-xs font-medium border transition-all active:scale-95 cursor-pointer ${
                    !isCustomCount && cardCount === cnt
                      ? 'option-glass-selected text-white border-indigo-400/55 shadow-md font-semibold'
                      : 'liquid-glass-button text-slate-300 border-subtle'
                  }`}
                >
                  {cnt}
                </button>
              ))}

              <button
                type="button"
                onClick={() => {
                  setIsCustomCount(true);
                  if (!customCountInput) setCustomCountInput('25');
                }}
                className={`py-2 rounded-full text-xs font-medium border transition-all active:scale-95 cursor-pointer ${
                  isCustomCount
                    ? 'option-glass-selected text-white border-indigo-400/55 shadow-md font-semibold'
                    : 'liquid-glass-button text-slate-300 border-subtle'
                }`}
              >
                Własna
              </button>
            </div>

            {isCustomCount && (
              <div className="space-y-1 animate-fadeIn pt-1">
                <div className="flex items-center space-x-2">
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={customCountInput}
                    onChange={(e) => {
                      setCustomCountInput(e.target.value);
                    }}
                    placeholder="Wpisz liczbę (1-50)..."
                    className="flex-1 px-3.5 py-2 liquid-glass-input rounded-xl text-xs text-white placeholder-slate-400 focus:outline-none focus:border-indigo-500"
                  />
                  <span className="text-xs text-slate-400 font-medium">kart</span>
                </div>
                {!isCustomValid && (
                  <p className="text-[11px] text-rose-400 font-medium">
                    Wprowadź poprawną liczbę fiszek od 1 do 50.
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Przyciski akcji */}
        <div className="pt-2 flex justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={isGenerating}
            className="px-4 py-2.5 liquid-glass-button text-slate-300 border-subtle rounded-full text-xs font-medium transition-all active:scale-95 cursor-pointer"
          >
            Anuluj
          </button>

          <button
            type="button"
            onClick={handleCreate}
            disabled={isGenerating || !canSubmit}
            className="flex items-center gap-2 px-6 py-2.5 liquid-glass-button-primary disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-full text-xs font-semibold shadow-lg shadow-indigo-950/40 transition-all active:scale-95 cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            <span>Utwórz fiszki</span>
          </button>
        </div>
      </div>
    </div>
  );
};
