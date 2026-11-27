import { motion, AnimatePresence, Variants, useReducedMotion } from 'framer-motion';
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { TrackedFlashcardItem } from '../../types';
import { ecosystemService } from '../../services/ecosystemService';
import { progressService } from '../../services/progressService';
import { activityService } from '../../services/activityService';
import { difficultyService } from '../../services/difficultyService';
import { studyTimerService } from '../../services/studyTimerService';
import { soundEffects } from '../../utils/soundEffects';
import { isNonPersonalizedMode } from '../../services/modeIsolation';
import { useMotionPreferences } from '../../utils/motionPreferences';
import {
  RotateCcw,
  Check,
  AlertCircle,
  HelpCircle,
  Sparkles,
  ChevronRight,
  ArrowLeft,
  X,
  Layers,
  ThumbsUp,
  ThumbsDown,
  Lightbulb
} from 'lucide-react';

interface InteractiveFlashcardPlayerProps {
  deckId?: string;
  ephemeral?: boolean;
  isEmbedded?: boolean;
  initialCards?: TrackedFlashcardItem[];
  title?: string;
  onClose?: () => void;
  onDeckUpdated?: () => void;
  onCurrentCardChange?: (card: TrackedFlashcardItem, index: number) => void;
}

// Jednolity, płynny ruch karty: wychodząca przechyla się i odpływa w lewo/prawo,
// a w połowie jej znikania kolejna karta płynnie powiększa się ze środka (GPU transform + opacity)
function buildCardSlideVariants(reduced: boolean, disabled: boolean): Variants {
  if (disabled) {
    return {
      enter: { opacity: 1, x: 0, y: 0, scale: 1, rotate: 0, zIndex: 10 },
      center: { opacity: 1, x: 0, y: 0, scale: 1, rotate: 0, zIndex: 10, transition: { duration: 0 } },
      exit: { opacity: 0, zIndex: 20, transition: { duration: 0 } }
    };
  }
  if (reduced) {
    return {
      enter: { opacity: 0, scale: 0.98, zIndex: 10 },
      center: { opacity: 1, scale: 1, zIndex: 10, transition: { duration: 0.14, ease: 'easeOut' } },
      exit: { opacity: 0, zIndex: 20, transition: { duration: 0.14, ease: 'easeIn' } }
    };
  }
  return {
    enter: {
      x: 0,
      y: 0,
      opacity: 0,
      scale: 0.92,
      rotate: 0,
      zIndex: 10
    },
    center: {
      x: 0,
      y: 0,
      opacity: 1,
      scale: 1,
      rotate: 0,
      zIndex: 10,
      transition: {
        duration: 0.26,
        ease: [0.16, 1, 0.3, 1]
      }
    },
    exit: (dir: 'right' | 'left' | null) => ({
      x: dir === 'right' ? '72%' : dir === 'left' ? '-72%' : 0,
      y: dir ? 55 : 0,
      rotate: dir === 'right' ? 9 : dir === 'left' ? -9 : 0,
      opacity: [1, 0.85, 0],
      scale: 0.93,
      zIndex: 20,
      transition: {
        duration: 0.28,
        ease: [0.16, 1, 0.3, 1],
        opacity: { duration: 0.28, times: [0, 0.45, 1], ease: 'easeOut' }
      }
    })
  };
}

export const InteractiveFlashcardPlayer: React.FC<InteractiveFlashcardPlayerProps> = ({
  deckId,
  ephemeral = false,
  isEmbedded = false,
  initialCards,
  title = 'Sesja nauki fiszek',
  onClose,
  onDeckUpdated,
  onCurrentCardChange
}) => {
  const isTransient = Boolean(ephemeral || isNonPersonalizedMode());
  // Identyfikator sesji nauki do trwałego wznawiania (Stage 3.4)
  const sessionId = deckId
    ? `deck_${deckId}`
    : `pool_${(title || 'session').replace(/[^a-zA-Z0-9_-]/g, '_')}`;

  // Pobranie zapisanej sesji (jeśli użytkownik wcześniej przerwał naukę krzyżykiem X) — pomijane w trybie tymczasowym
  const savedSession = React.useMemo(() => {
    if (isTransient) return null;
    return ecosystemService.getActiveSession(sessionId);
  }, [sessionId, isTransient]);

  // Pełna pula kart dla danej talii lub zestawu
  const initialPool = React.useMemo<TrackedFlashcardItem[]>(() => {
    if (!isTransient && deckId) {
      const deck = ecosystemService.getDeck(deckId);
      return deck ? deck.cards : [];
    }
    return initialCards ? [...initialCards] : [];
  }, [deckId, initialCards, isTransient]);

  // Aktywna kolejka kart w bieżącej sesji nauki (wznawiana lub świeża)
  const [activeQueue, setActiveQueue] = useState<TrackedFlashcardItem[]>(() => {
    if (savedSession && savedSession.remainingCardIds && savedSession.remainingCardIds.length > 0) {
      const restored = savedSession.remainingCardIds
        .map((id) => initialPool.find((c) => c.id === id))
        .filter((c): c is TrackedFlashcardItem => !!c);
      if (restored.length > 0) return restored;
    }
    return [...initialPool];
  });

  // Liczba kart w bieżącej sesji do statystyk podsumowania i paska postępu
  const [totalSessionCount, setTotalSessionCount] = useState<number>(() => {
    if (savedSession && savedSession.totalCardsCount > 0) {
      return savedSession.totalCardsCount;
    }
    return initialPool.length;
  });

  // Statystyki sesji (wznawiane z zapisu lub czyste)
  const [masteredIds, setMasteredIds] = useState<Set<string>>(() => {
    if (savedSession && Array.isArray(savedSession.masteredIds)) {
      return new Set(savedSession.masteredIds);
    }
    return new Set();
  });
  const [repeatIds, setRepeatIds] = useState<Set<string>>(() => {
    if (savedSession && Array.isArray(savedSession.repeatIds)) {
      return new Set(savedSession.repeatIds);
    }
    return new Set();
  });

  // Precyzyjne śledzenie rzeczywistego czasu sesji i liczby powtórzonych fiszek
  const sessionStartTimeRef = useRef<number>(Date.now());
  const liveTimerSessionIdRef = useRef<string>(`${sessionId}-${sessionStartTimeRef.current}`);
  const reviewedCountRef = useRef<number>(0);
  const sessionFinalizedRef = useRef<boolean>(false);

  // Funkcja końcowego zapisu sesji (wywoływana po ukończeniu lub przy zamknięciu)
  const resolveSubjectName = (categoryId?: string): string => {
    if (!categoryId) return 'Fiszki';
    const cat = ecosystemService.getCategories().find((c) => c.id === categoryId);
    if (cat?.name) return cat.name;
    return !/^cat-\d+/i.test(categoryId) ? categoryId : 'Fiszki';
  };

  const finalizeSession = () => {
    if (isTransient) return;
    if (sessionFinalizedRef.current) return;
    if (reviewedCountRef.current === 0) {
      studyTimerService.stopSession({ skipPersist: true });
      return;
    }
    sessionFinalizedRef.current = true;

    const trackedSeconds = studyTimerService.stopSession({ skipPersist: true });
    const elapsedMs = Math.max(1000, Date.now() - sessionStartTimeRef.current);
    const durationSeconds = Math.max(1, trackedSeconds > 0 ? trackedSeconds : Math.round(elapsedMs / 1000));
    const durationMinutes = Number((durationSeconds / 60).toFixed(2));
    const referenceCard = currentCard || initialPool[0];
    const resolvedDeckId = currentDeck?.id || deckId;
    const resolvedDeckTitle = currentDeck?.title || title;
    const resolvedSubject = resolveSubjectName(referenceCard?.categoryId || currentDeck?.categoryId);

    activityService.recordActivity({
      type: 'FLASHCARD_SESSION_COMPLETED',
      durationMinutes,
      durationSeconds,
      subject: resolvedSubject,
      topic: referenceCard?.topic || resolvedDeckTitle,
      linkedTutorSessionId: currentDeck?.linkedTutorSessionId,
      details: {
        sessionId: liveTimerSessionIdRef.current,
        liveSessionId: liveTimerSessionIdRef.current,
        deckId: resolvedDeckId,
        deckTitle: resolvedDeckTitle,
        totalCards: totalSessionCount,
        cardsReviewed: reviewedCountRef.current,
        masteredCount: masteredIds.size,
        repeatCount: repeatIds.size,
        isFinal: true
      }
    });
  };

  useEffect(() => {
    if (isTransient) return;
    const referenceCard = activeQueue[currentIndex] || initialPool[0];
    const resolvedDeck = deckId ? ecosystemService.getDeck(deckId) : undefined;
    const resolvedDeckId = resolvedDeck?.id || deckId;
    const resolvedDeckTitle = resolvedDeck?.title || title;
    const resolvedSubject = resolveSubjectName(referenceCard?.categoryId || resolvedDeck?.categoryId);

    studyTimerService.startSession({
      sessionId: liveTimerSessionIdRef.current,
      module: 'flashcards',
      deckId: resolvedDeckId,
      deckTitle: resolvedDeckTitle,
      subject: resolvedSubject,
      topic: referenceCard?.topic || resolvedDeckTitle,
      linkedTutorSessionId: resolvedDeck?.linkedTutorSessionId
    });

    return () => {
      finalizeSession();
    };
  }, [isTransient]);

  // Indeks bieżącej karty w aktywnej kolejce (zabezpieczony przed wyjściem poza zakres)
  const [currentIndex, setCurrentIndex] = useState<number>(() => {
    if (savedSession && typeof savedSession.currentIndex === 'number') {
      return Math.max(0, Math.min(savedSession.currentIndex, (savedSession.remainingCardIds?.length || 1) - 1));
    }
    return 0;
  });
  const prefersReducedMotion = useReducedMotion();
  const { deletedMotion, reducedMotion } = useMotionPreferences();
  const disableAllMotion = deletedMotion;
  const shouldReduceMotion = Boolean(prefersReducedMotion) || reducedMotion;
  const cardSlideVariants = useMemo(
    () => buildCardSlideVariants(shouldReduceMotion, disableAllMotion),
    [shouldReduceMotion, disableAllMotion]
  );

  const [isFlipped, setIsFlipped] = useState<boolean>(false);
  const [slideDirection, setSlideDirection] = useState<'left' | 'right' | null>(null);
  const [isAnimating, setIsAnimating] = useState<boolean>(false);
  const [pendingCompletion, setPendingCompletion] = useState<boolean>(false);
  const [isSessionCompleted, setIsSessionCompleted] = useState<boolean>(false);
  const [persistError, setPersistError] = useState<string | null>(null);
  const isTransitioningRef = useRef<boolean>(false);
  const lastCommittedCardIdRef = useRef<string | null>(null);
  const inputUnlockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingCompletionRef = useRef<boolean>(false);
  const transitionSafetyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingPersistTasksRef = useRef<Array<() => void>>([]);
  const failedPersistTasksRef = useRef<Array<() => void>>([]);
  const persistWorkerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef<boolean>(true);

  // Aktualna karta
  const currentCard: TrackedFlashcardItem | undefined = activeQueue[currentIndex];
  const currentDeck = deckId ? ecosystemService.getDeck(deckId) : undefined;

  // Informowanie komponentu nadrzędnego (np. Tutora) o aktywnej karcie
  useEffect(() => {
    if (currentCard && onCurrentCardChange) {
      onCurrentCardChange(currentCard, currentIndex);
    }
  }, [currentCard?.id, currentIndex]);

  const runPersistQueueAsync = useCallback(() => {
    if (persistWorkerTimerRef.current !== null || pendingPersistTasksRef.current.length === 0) return;

    const processNext = () => {
      persistWorkerTimerRef.current = null;
      const task = pendingPersistTasksRef.current.shift();
      if (!task) return;
      try {
        task();
      } catch (err) {
        console.error('Flashcard persistence step failed:', err);
        failedPersistTasksRef.current.push(task);
        if (isMountedRef.current) {
          setPersistError('Nie udało się zapisać części postępu. Kliknij „Ponów zapis”, aby dokończyć synchronizację.');
        }
      }
      if (pendingPersistTasksRef.current.length > 0 && isMountedRef.current) {
        persistWorkerTimerRef.current = setTimeout(processNext, 0);
      }
    };

    // Oddajemy pierwszą klatkę animacji kompozytorowi, zanim zaczniemy kolejne mikro-etapy zapisu
    persistWorkerTimerRef.current = setTimeout(processNext, 16);
  }, []);

  const retryFailedPersist = useCallback(() => {
    if (failedPersistTasksRef.current.length === 0) {
      setPersistError(null);
      return;
    }
    const toRetry = failedPersistTasksRef.current.splice(0);
    pendingPersistTasksRef.current.unshift(...toRetry);
    setPersistError(null);
    runPersistQueueAsync();
  }, [runPersistQueueAsync]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (transitionSafetyTimerRef.current) {
        clearTimeout(transitionSafetyTimerRef.current);
      }
      if (inputUnlockTimerRef.current) {
        clearTimeout(inputUnlockTimerRef.current);
      }
      if (persistWorkerTimerRef.current) {
        clearTimeout(persistWorkerTimerRef.current);
        persistWorkerTimerRef.current = null;
      }
      if (pendingPersistTasksRef.current.length > 0) {
        const tasks = pendingPersistTasksRef.current.splice(0);
        tasks.forEach((fn) => {
          try {
            fn();
          } catch (err) {
            console.error('Flashcard cleanup persist error:', err);
          }
        });
      }
    };
  }, []);

  const completeCardTransition = useCallback(() => {
    if (transitionSafetyTimerRef.current) {
      clearTimeout(transitionSafetyTimerRef.current);
      transitionSafetyTimerRef.current = null;
    }
    isTransitioningRef.current = false;
    setIsAnimating(false);
    runPersistQueueAsync();
    if (pendingCompletionRef.current) {
      pendingCompletionRef.current = false;
      setPendingCompletion(false);
      setIsSessionCompleted(true);
    }
  }, [runPersistQueueAsync]);

  // Wspólny, natychmiastowy i nieblokujący zapis oceny fiszki (zero zacięć wątku głównego, ochrona przed duplikatami)
  const commitCardAction = (mastered: boolean) => {
    if (!currentCard || isTransitioningRef.current || lastCommittedCardIdRef.current === currentCard.id) return;

    isTransitioningRef.current = true;
    lastCommittedCardIdRef.current = currentCard.id;
    studyTimerService.recordInteraction();

    const cardId = currentCard.id;
    const cardSnapshot = { ...currentCard };
    const deckIdSnapshot = currentDeck?.id || deckId;
    const deckTitleSnapshot = currentDeck?.title || title;
    const linkedTutorSessionSnapshot = currentDeck?.linkedTutorSessionId;
    reviewedCountRef.current += 1;

    const updatedQueue = activeQueue.filter((_, idx) => idx !== currentIndex);
    const nextIdx = currentIndex >= updatedQueue.length ? 0 : currentIndex;
    const isFinalCard = updatedQueue.length === 0;

    setIsAnimating(true);
    setSlideDirection(mastered ? 'right' : 'left');

    const nextMastered = new Set(masteredIds);
    const nextRepeat = new Set(repeatIds);
    if (mastered) {
      nextMastered.add(cardId);
      nextRepeat.delete(cardId);
    } else {
      nextRepeat.add(cardId);
      nextMastered.delete(cardId);
    }
    setMasteredIds(nextMastered);
    setRepeatIds(nextRepeat);

    if (isFinalCard) {
      pendingCompletionRef.current = true;
      setPendingCompletion(true);
      soundEffects.play('sessionCompleted');
    } else {
      soundEffects.play(mastered ? 'flashcardMastered' : 'click');
    }

    setActiveQueue(updatedQueue);
    setIsFlipped(false);
    setCurrentIndex(nextIdx);

    if (inputUnlockTimerRef.current) {
      clearTimeout(inputUnlockTimerRef.current);
    }
    if (!isFinalCard && !disableAllMotion) {
      inputUnlockTimerRef.current = setTimeout(() => {
        isTransitioningRef.current = false;
        setIsAnimating(false);
      }, 90);
    }

    const remainingIdsSnapshot = updatedQueue.map((c) => c.id);
    const masteredArrSnapshot = Array.from(nextMastered);
    const repeatArrSnapshot = Array.from(nextRepeat);

    // Rozbicie zapisu na lekkie, asynchroniczne kroki poza krytyczną ścieżką renderowania animacji
    pendingPersistTasksRef.current.push(
      () => {
        if (!isTransient) {
          ecosystemService.updateCardReview(cardId, mastered);
          if (onDeckUpdated) onDeckUpdated();
        }
        if (isFinalCard) {
          finalizeSession();
          if (!isTransient) ecosystemService.clearActiveSession(sessionId);
        } else if (!isTransient) {
          ecosystemService.saveActiveSession({
            sessionId,
            deckId,
            title,
            totalCardsCount: totalSessionCount,
            remainingCardIds: remainingIdsSnapshot,
            masteredIds: masteredArrSnapshot,
            repeatIds: repeatArrSnapshot,
            currentIndex: nextIdx,
            isCompleted: false,
            savedAt: new Date().toISOString()
          });
        }
      },
      () => {
        if (isTransient) return;
        const categoryName = resolveSubjectName(cardSnapshot.categoryId);
        progressService.handleFlashcardReviewed(
          { ...cardSnapshot, categoryId: categoryName },
          mastered,
          linkedTutorSessionSnapshot
        );
        activityService.recordActivity({
          type: 'FLASHCARD_REVIEWED',
          subject: categoryName,
          topic: cardSnapshot.topic || deckTitleSnapshot,
          linkedTutorSessionId: linkedTutorSessionSnapshot,
          details: {
            cardId,
            deckId: deckIdSnapshot,
            deckTitle: deckTitleSnapshot,
            mastered
          }
        });

        if (!mastered) {
          difficultyService.recordFlashcardStruggle(
            categoryName,
            cardSnapshot.topic || deckTitleSnapshot || 'Wiedza ogólna'
          );
        }
      }
    );

    if (disableAllMotion) {
      completeCardTransition();
    } else {
      runPersistQueueAsync();
      if (transitionSafetyTimerRef.current) {
        clearTimeout(transitionSafetyTimerRef.current);
      }
      transitionSafetyTimerRef.current = setTimeout(() => {
        completeCardTransition();
      }, isFinalCard ? 150 : 290);
    }
  };

  // Obsługa kliknięcia "OPANOWANO" — ciągłe wysunięcie karty w prawo
  const handleMastered = () => {
    commitCardAction(true);
  };

  // Obsługa kliknięcia "DO POWTÓRKI" — ciągłe wysunięcie karty w lewo
  const handleRepeat = () => {
    commitCardAction(false);
  };

  // Reset sesji tylko z trudnymi kartami
  const handleRestartDifficult = () => {
    if (!isTransient) ecosystemService.clearActiveSession(sessionId);
    let cardsToReview: TrackedFlashcardItem[] = [];
    if (!isTransient && deckId) {
      const deck = ecosystemService.getDeck(deckId);
      if (deck) {
        cardsToReview = deck.cards.filter((c) => repeatIds.has(c.id));
      }
    } else if (initialCards) {
      cardsToReview = initialCards.filter((c) => repeatIds.has(c.id));
    }

    if (cardsToReview.length > 0) {
      isTransitioningRef.current = false;
      pendingCompletionRef.current = false;
      setIsAnimating(false);
      setPendingCompletion(false);
      setTotalSessionCount(cardsToReview.length);
      setActiveQueue(cardsToReview);
      setCurrentIndex(0);
      setIsFlipped(false);
      setSlideDirection(null);
      setIsSessionCompleted(false);
      setMasteredIds(new Set());
      setRepeatIds(new Set());
    }
  };

  // Powtórz całą talię
  const handleRestartAll = () => {
    if (!isTransient) ecosystemService.clearActiveSession(sessionId);
    let allCards: TrackedFlashcardItem[] = [];
    if (!isTransient && deckId) {
      const deck = ecosystemService.getDeck(deckId);
      if (deck) allCards = [...deck.cards];
    } else if (initialCards) {
      allCards = [...initialCards];
    }

    isTransitioningRef.current = false;
    pendingCompletionRef.current = false;
    setIsAnimating(false);
    setPendingCompletion(false);
    setTotalSessionCount(allCards.length);
    setActiveQueue(allCards);
    setCurrentIndex(0);
    setIsFlipped(false);
    setSlideDirection(null);
    setIsSessionCompleted(false);
    setMasteredIds(new Set());
    setRepeatIds(new Set());
  };

  // ==========================================
  // EKRAN PODSUMOWANIA SESJI (SESJA UKOŃCZONA)
  // ==========================================
  if (isSessionCompleted || (activeQueue.length === 0 && !pendingCompletion)) {
    const masteredCount = masteredIds.size;
    const repeatCount = repeatIds.size;
    const totalDone = totalSessionCount || (masteredCount + repeatCount);

    return (
      <div className="smoked-liquid-glass border border-emerald-500/30 rounded-3xl p-5 sm:p-8 shadow-2xl space-y-5 sm:space-y-6 text-center animate-fadeIn">
        <div className="inline-flex items-center justify-center w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 mx-auto shadow-lg shadow-emerald-950/30">
          <Sparkles className="w-7 h-7 sm:w-8 sm:h-8" />
        </div>

        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-white">Świetna robota!</h2>
          <p className="text-xs text-slate-400 mt-1">Sesja fiszek została pomyślnie ukończona.</p>
        </div>

        {/* Podsumowanie liczbowe */}
        <div className="grid grid-cols-3 gap-2.5 sm:gap-3.5 p-3.5 sm:p-4 smoked-liquid-glass rounded-2xl border border-white/10">
          <div className="p-2 rounded-xl bg-white/[0.03] border border-white/[0.06] transition-colors duration-200">
            <p className="text-[11px] sm:text-xs text-slate-400 font-medium truncate">Fiszek w sesji</p>
            <p className="text-xl sm:text-2xl font-bold text-slate-200 mt-0.5">{totalDone}</p>
          </div>
          <div className="p-2 rounded-xl bg-emerald-500/[0.08] border border-emerald-400/20 transition-colors duration-200">
            <p className="text-[11px] sm:text-xs text-emerald-300/80 font-medium truncate">Opanowane</p>
            <p className="text-xl sm:text-2xl font-bold text-emerald-400 mt-0.5">{masteredCount}</p>
          </div>
          <div className="p-2 rounded-xl bg-amber-500/[0.08] border border-amber-400/20 transition-colors duration-200">
            <p className="text-[11px] sm:text-xs text-amber-300/80 font-medium truncate">Do opanowania</p>
            <p className="text-xl sm:text-2xl font-bold text-amber-400 mt-0.5">{repeatCount}</p>
          </div>
        </div>

        {/* Przyciski akcji */}
        <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
          {repeatCount > 0 && (
            <button
              onClick={handleRestartDifficult}
              className="flex-1 flex items-center justify-center gap-2 px-5 py-2.5 smoked-liquid-glass bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 rounded-full text-xs font-semibold shadow-lg transition-all duration-200 active:scale-95 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4 text-amber-300" />
              <span>Powtórz do opanowania ({repeatCount})</span>
            </button>
          )}

          <button
            onClick={handleRestartAll}
            className="flex-1 flex items-center justify-center gap-2 px-5 py-2.5 smoked-liquid-glass text-slate-200 border border-white/15 rounded-full text-xs font-medium transition-all duration-200 active:scale-95 cursor-pointer"
          >
            <Layers className="w-4 h-4 text-indigo-300" />
            <span>Powtórz całą talię</span>
          </button>

          {onClose && (
            <button
              onClick={onClose}
              className="px-6 py-2.5 liquid-glass-button-primary text-white rounded-full text-xs font-semibold shadow-lg transition-all duration-200 active:scale-95 cursor-pointer"
            >
              Zakończ sesję
            </button>
          )}
        </div>
      </div>
    );
  }

  // ==========================================
  // EKRAN NAUKI FISZKI (ACTIVE CARD)
  // ==========================================
  const completedCount = masteredIds.size + repeatIds.size;
  const masteredPercent = totalSessionCount > 0
    ? Math.round((masteredIds.size / totalSessionCount) * 100)
    : 0;
  const repeatPercent = totalSessionCount > 0
    ? Math.round((repeatIds.size / totalSessionCount) * 100)
    : 0;

  return (
    <div
      data-flashcard-player="active"
      className={isEmbedded ? "relative overflow-visible space-y-4 sm:space-y-5" : "relative overflow-visible smoked-liquid-glass rounded-3xl p-4 sm:p-7 shadow-2xl border border-white/12 space-y-4 sm:space-y-5"}
    >
      {/* Pasek nagłówka */}
      <div className="flex items-center justify-between gap-4 pb-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-[10px] sm:text-xs font-semibold text-indigo-300 uppercase tracking-wider">
            <span className="px-2.5 py-0.5 rounded-full smoked-liquid-glass border border-indigo-400/30 text-indigo-200">
              Fiszka {Math.min(completedCount + 1, totalSessionCount)} / {totalSessionCount}
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300">
              Opanowano: {masteredIds.size}
            </span>
            {repeatIds.size > 0 && (
              <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/30 text-amber-300">
                Do opanowania: {repeatIds.size}
              </span>
            )}
          </div>
          <h3 className="text-sm sm:text-base font-bold text-white mt-1.5 line-clamp-1">{title}</h3>
        </div>

        {onClose && (
          <button
            onClick={onClose}
            className="w-9 h-9 rounded-full smoked-liquid-glass border border-white/15 flex items-center justify-center text-slate-300 hover:text-white transition-all duration-300 hover:scale-105 hover:rotate-90 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Pasek postępu (Opanowano + Do opanowania) */}
      <div className="w-full bg-slate-950/60 h-2.5 rounded-full overflow-hidden border border-white/10 flex">
        <div
          className="bg-gradient-to-r from-emerald-500 to-teal-400 h-full transition-[width] duration-300 ease-out"
          style={{ width: `${masteredPercent}%` }}
          title={`Opanowano: ${masteredIds.size}`}
        />
        <div
          className="bg-gradient-to-r from-amber-500 to-orange-400 h-full transition-[width] duration-300 ease-out"
          style={{ width: `${repeatPercent}%` }}
          title={`Do opanowania: ${repeatIds.size}`}
        />
      </div>

      {persistError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-200"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-300 shrink-0" />
            <span>{persistError}</span>
          </span>
          <button
            type="button"
            onClick={retryFailedPersist}
            className="px-3 py-1 rounded-full bg-rose-500/25 hover:bg-rose-500/40 text-white font-semibold shrink-0 cursor-pointer transition-colors"
          >
            Ponów zapis
          </button>
        </div>
      )}

      {/* Kontener jednoruchowej animacji kart (płynny ruch w lewo/prawo na GPU transform + opacity bez obcinania) */}
      <div className="relative isolate min-h-[260px] sm:min-h-[285px] flex items-center justify-center overflow-visible rounded-3xl py-1 sm:py-2 px-1 sm:px-2" style={{ transform: 'translateZ(0)' }}>
        <AnimatePresence
          initial={false}
          mode="popLayout"
          custom={slideDirection}
          onExitComplete={completeCardTransition}
        >
          {currentCard && (
            <motion.div
              key={currentCard.id}
              layout={false}
              custom={slideDirection}
              variants={cardSlideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              style={{ willChange: 'transform, opacity' }}
              onClick={() => {
                if (isTransitioningRef.current || isAnimating) return;
                soundEffects.play('cardFlip');
                setIsFlipped((prev) => !prev);
              }}
              className="w-full min-h-[230px] sm:min-h-[250px] p-5 sm:p-8 rounded-3xl border bg-slate-900/80 border-white/15 hover:border-white/25 text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.12),0_16px_40px_rgba(0,0,0,0.45)] cursor-pointer select-none flex flex-col justify-between text-center focus:outline-none"
            >
              {/* Etykieta przód / tył */}
              <div className="flex items-center justify-between text-[10px] sm:text-[11px] font-semibold text-slate-300 gap-2">
                <span className="px-3 py-1 rounded-full border shrink-0 bg-white/[0.06] border-white/12 text-slate-200">
                  {isFlipped ? 'ODPOWIEDŹ / DEFINICJA' : 'POJĘCIE / PYTANIE'}
                </span>
                <span className="text-slate-400 truncate flex items-center gap-1">
                  <RotateCcw className={`w-3 h-3 transition-transform duration-500 ${isFlipped ? 'rotate-180 text-slate-300' : ''}`} />
                  Kliknij, aby odwrócić
                </span>
              </div>

              {/* Główna treść */}
              <div className="my-auto py-4 sm:py-5">
                <p
                  className={`leading-relaxed whitespace-pre-wrap break-words max-w-full ${
                    isFlipped
                      ? 'text-sm sm:text-base font-normal text-slate-100'
                      : 'text-base sm:text-xl font-bold text-white'
                  }`}
                >
                  {isFlipped ? currentCard.back : currentCard.front}
                </p>

                {isFlipped && currentCard.explanation && (
                  <div className="mt-4 p-3.5 bg-white/[0.06] border border-white/12 rounded-2xl text-xs font-normal text-slate-200 text-left flex items-start gap-2.5">
                    <Lightbulb className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <span className="font-normal leading-relaxed">{currentCard.explanation}</span>
                  </div>
                )}
              </div>

              {/* Dolny indykator */}
              <div className="text-[11px] text-slate-400">
                {isFlipped ? 'Oceń stopień opanowania poniżej, aby przejść do kolejnej fiszki' : 'Spróbuj przypomnieć sobie odpowiedź przed odwróceniem karty'}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Dolne przyciski akcji: DO POWTÓRKI / OPANOWANO */}
      <div className="grid grid-cols-2 gap-3.5 pt-2">
        <button
          type="button"
          onClick={handleRepeat}
          className="group flex items-center justify-center gap-2 py-3.5 px-5 smoked-liquid-glass bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border border-amber-400/35 rounded-full text-xs sm:text-sm font-semibold shadow-lg transition-all duration-200 active:scale-[0.98] cursor-pointer"
        >
          <RotateCcw className="w-4 h-4 text-amber-400 transition-transform duration-300 group-hover:-rotate-45" />
          <span>Do powtórki</span>
        </button>

        <button
          type="button"
          onClick={handleMastered}
          className="group flex items-center justify-center gap-2 py-3.5 px-5 smoked-liquid-glass bg-emerald-500/25 hover:bg-emerald-500/35 text-emerald-100 rounded-full text-xs sm:text-sm font-semibold border border-emerald-400/45 shadow-lg shadow-emerald-950/40 transition-all duration-200 active:scale-[0.98] cursor-pointer"
        >
          <Check className="w-4 h-4 text-emerald-300 transition-transform duration-300 group-hover:scale-125" />
          <span>Opanowano</span>
        </button>
      </div>
    </div>
  );
};
