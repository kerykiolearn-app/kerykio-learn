import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Conversation, UserSettings, UserProfile } from '../../types';
import { voiceService } from '../../services/voiceService';
import { authService } from '../../services/authService';
import {
  Sparkles,
  History,
  Volume2,
  Clock,
  MessageSquare,
  Calendar,
  Square,
  Pencil,
  Check,
  X,
  Trash2,
  AlertTriangle,
  ChevronDown
} from 'lucide-react';
import { MayaPlusIcon } from './MayaPlusIcon';
import { SidebarMenuButton } from '../common/SidebarMenuButton';
import { AnimatedTrashIcon } from '../common/AnimatedNavIcons';
import { TypewriterTitle } from '../layout/Sidebar';
import { useScrollHistoryRestoration } from '../../hooks/useScrollHistoryRestoration';
import { resolveTutorSessionIdentity } from '../../utils/tutorSessionIdentity';

interface TutorHistoryViewProps {
  conversations: Conversation[];
  activeConversationId?: string | null;
  onSelectConversation: (id: string) => void;
  onRenameConversation?: (id: string, newTitle: string) => Promise<boolean> | void;
  onDeleteConversation: (id: string, e: React.MouseEvent) => void;
  onClearAllTutorSessions?: () => void;
  onStartNewTutorSession: () => void;
  onOpenSidebar?: () => void;
  isSidebarOpen?: boolean;
  isMobile?: boolean;
  settings: UserSettings;
  profile?: UserProfile;
  showHeader?: boolean;
}

const TUTOR_HISTORY_INITIAL_COUNT = 10;
const TUTOR_HISTORY_LOAD_MORE_STEP = 10;

export const TutorHistoryView: React.FC<TutorHistoryViewProps> = ({
  conversations,
  activeConversationId,
  onSelectConversation,
  onRenameConversation,
  onDeleteConversation,
  onClearAllTutorSessions,
  onStartNewTutorSession,
  onOpenSidebar,
  isSidebarOpen: _isSidebarOpen,
  isMobile: _isMobile,
  settings: _settings,
  profile,
  showHeader = true
}) => {
  // Filtrujemy tylko rozmowy z Tutorem (type === 'tutor' lub zaczynające się od tutor-)
  const tutorSessions = useMemo(
    () => conversations.filter((c) => c.type === 'tutor' || c.id.startsWith('tutor-')),
    [conversations]
  );

  const ownerScope = profile?.id || authService.getCurrentAccount()?.id || 'guest';
  const [visibleCount, setVisibleCount] = useState(TUTOR_HISTORY_INITIAL_COUNT);

  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(() => {
    if (activeConversationId && tutorSessions.some((s) => s.id === activeConversationId)) {
      return activeConversationId;
    }
    return tutorSessions[0]?.id || null;
  });

  useEffect(() => {
    setVisibleCount(TUTOR_HISTORY_INITIAL_COUNT);
    setExpandedSessionId((prev) => {
      if (prev && tutorSessions.some((s) => s.id === prev)) return prev;
      if (activeConversationId && tutorSessions.some((s) => s.id === activeConversationId)) {
        return activeConversationId;
      }
      return tutorSessions[0]?.id || null;
    });
  }, [ownerScope]);

  const visibleTutorSessions = useMemo(
    () => tutorSessions.slice(0, visibleCount),
    [tutorSessions, visibleCount]
  );
  const remainingTutorSessions = Math.max(0, tutorSessions.length - visibleTutorSessions.length);
  const [playingMessageId, setPlayingMessageId] = useState<string | null>(null);
  const [playingSessionId, setPlayingSessionId] = useState<string | null>(null);
  const [_playingMessageIndex, setPlayingMessageIndex] = useState<number>(-1);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [editingOriginalTitle, setEditingOriginalTitle] = useState('');
  const [renameAnim, setRenameAnim] = useState<{ id: string; from: string } | null>(null);
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<
    | { mode: 'single'; session: Conversation }
    | { mode: 'all' }
    | null
  >(null);

  // Zatrzymanie lokalnego odtwarzania historii przy odmontowaniu widoku (bez przerywania aktywnej mowy w sesji Live)
  const contentAnchorRef = useRef<HTMLElement | null>(null);
  const mainScrollRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    mainScrollRef.current = (contentAnchorRef.current?.parentElement as HTMLDivElement | null) || null;
  }, []);
  useScrollHistoryRestoration(mainScrollRef, 'tutor_history', {
    routeKey: expandedSessionId || 'none',
    resetOnPush: false
  });
  const isPlayingHistoryRef = useRef(false);
  useEffect(() => {
    isPlayingHistoryRef.current = Boolean(playingSessionId || playingMessageId);
  }, [playingSessionId, playingMessageId]);

  useEffect(() => {
    return () => {
      if (isPlayingHistoryRef.current) {
        voiceService.stopAudioOnly();
      }
    };
  }, []);

  // Pre-buffering do pamięci cache całej historii aktywnej sesji (natychmiastowe odtwarzanie bez czekania)
  useEffect(() => {
    if (!expandedSessionId) return;
    const currentSession = tutorSessions.find((s) => s.id === expandedSessionId);
    if (!currentSession || !currentSession.messages) return;

    currentSession.messages.forEach((msg) => {
      const textToFetch = `${msg.sender === 'user' ? 'Ty: ' : 'Maya: '}${msg.text}`;
      voiceService.fetchAudioBlob(textToFetch).catch(() => {});
      voiceService.fetchAudioBlob(msg.text).catch(() => {});
    });
  }, [expandedSessionId, tutorSessions]);

  // Deep-linking i synchronizacja z menu: spójność aktywnej sesji bez podwójnego podświetlenia
  useEffect(() => {
    if (activeConversationId) {
      const targetIdx = tutorSessions.findIndex((s) => s.id === activeConversationId);
      if (targetIdx >= 0) {
        if (targetIdx >= visibleCount) {
          setVisibleCount(
            Math.max(
              TUTOR_HISTORY_INITIAL_COUNT,
              Math.ceil((targetIdx + 1) / TUTOR_HISTORY_LOAD_MORE_STEP) * TUTOR_HISTORY_LOAD_MORE_STEP
            )
          );
        }
        setExpandedSessionId(activeConversationId);
        setTimeout(() => {
          const el = document.getElementById(`session-${activeConversationId}`);
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }
        }, 50);
        return;
      }
    }
    if (expandedSessionId && !tutorSessions.some((s) => s.id === expandedSessionId)) {
      setExpandedSessionId(tutorSessions[0]?.id || null);
    }
  }, [activeConversationId, tutorSessions, visibleCount]);

  const handleStartRename = (e: React.MouseEvent, session: Conversation) => {
    e.stopPropagation();
    setEditingSessionId(session.id);
    const curr = session.title || 'Sesja głosowa Tutora';
    setEditingTitle(curr);
    setEditingOriginalTitle(curr);
  };

  const handleSaveRename = async (e?: React.MouseEvent | React.FormEvent) => {
    if (e) e.stopPropagation();
    const targetId = editingSessionId;
    const oldTitle = editingOriginalTitle;
    const newTitle = editingTitle.trim();
    if (!targetId || !newTitle) {
      setEditingSessionId(null);
      return;
    }
    if (oldTitle && oldTitle !== newTitle) {
      setRenameAnim({ id: targetId, from: oldTitle });
      window.setTimeout(() => {
        setRenameAnim((prev) => (prev?.id === targetId ? null : prev));
      }, 3000);
    }
    setEditingSessionId(null);
    if (onRenameConversation) {
      await onRenameConversation(targetId, newTitle);
    }
  };

  const handleCancelRename = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setEditingSessionId(null);
  };

  const handlePlayFullSession = (session: Conversation) => {
    if (playingSessionId === session.id) {
      voiceService.stop();
      setPlayingSessionId(null);
      setPlayingMessageId(null);
      setPlayingMessageIndex(-1);
      return;
    }

    voiceService.stop();
    setPlayingSessionId(session.id);
    const messages = session.messages || [];
    if (messages.length === 0) {
      setPlayingSessionId(null);
      return;
    }

    // Prefetch usunięty - wiadomości odtwarzane są sekwencyjnie na żądanie

    const playSequence = (idx: number) => {
      if (idx >= messages.length) {
        setPlayingSessionId(null);
        setPlayingMessageId(null);
        setPlayingMessageIndex(-1);
        return;
      }

      const currentMsg = messages[idx];
      setPlayingMessageIndex(idx);
      setPlayingMessageId(currentMsg.id);

      const spokenPrefix = currentMsg.sender === 'user' ? 'Ty: ' : 'Maya: ';
      const textToSpeak = `${spokenPrefix}${currentMsg.text}`;

      voiceService.speak(textToSpeak, () => {
        setTimeout(() => {
          playSequence(idx + 1);
        }, 350);
      });
    };

    playSequence(0);
  };

  const handlePlayVoice = (msgId: string, text: string) => {
    if (playingMessageId === msgId && !playingSessionId) {
      voiceService.stop();
      setPlayingMessageId(null);
      return;
    }

    if (playingSessionId) {
      voiceService.stop();
      setPlayingSessionId(null);
      setPlayingMessageIndex(-1);
    }

    setPlayingMessageId(msgId);
    voiceService.speak(text, () => {
      setPlayingMessageId(null);
    });
  };

  const renderSessionHeader = (session: Conversation, isSticky: boolean) => {
    const isSelected = (expandedSessionId === session.id) || (expandedSessionId === null && session.id === activeConversationId);
    const msgCount = session.messages ? session.messages.length : 0;
    const isPlayingThisSession = playingSessionId === session.id;
    const isExpanded = expandedSessionId === session.id;
    const { tutorIdentity, isLanguagePractice } = resolveTutorSessionIdentity(session);
    const dateStr = session.createdAt
      ? new Date(session.createdAt).toLocaleDateString('pl-PL', {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit'
        })
      : 'Niedawno';

    return (
      <div
        onClick={() => {
          if (isExpanded) {
            setExpandedSessionId(null);
          } else {
            setExpandedSessionId(session.id);
            onSelectConversation(session.id);
          }
        }}
        className={`w-full p-2.5 sm:p-3 sm:px-4 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 sm:gap-3 select-none transition-all duration-300 cursor-pointer ${
          isSticky
            ? 'sticky top-0 z-30'
            : 'relative z-10'
        }`}
      >
        {/* 1. ODDZIELNA PŁYWAJĄCA KAPSUŁKA: Temat, data, liczba wypowiedzi */}
        <div
          role="button"
          tabIndex={0}
          aria-expanded={isExpanded}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              if (isExpanded) {
                setExpandedSessionId(null);
              } else {
                setExpandedSessionId(session.id);
                onSelectConversation(session.id);
              }
            }
          }}
          onClick={(e) => {
            e.stopPropagation();
            if (isExpanded) {
              setExpandedSessionId(null);
            } else {
              setExpandedSessionId(session.id);
              onSelectConversation(session.id);
            }
          }}
          className={`flex items-center gap-2.5 sm:gap-3 px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-2xl sm:rounded-full liquid-water-glass transition-colors duration-300 cursor-pointer min-w-0 flex-1 outline-none focus-visible:ring-2 focus-visible:ring-purple-400/80 ${
            isSelected
              ? 'bg-purple-950/40 border border-purple-500/25 shadow-[0_8px_24px_rgba(0,0,0,0.35)]'
              : 'bg-slate-900/50 border border-white/[0.06] hover:border-white/[0.12] shadow-[0_8px_20px_rgba(0,0,0,0.25)]'
          }`}
          title={isExpanded ? 'Zwiń zapis sesji' : 'Rozwiń i przeglądaj zapis sesji'}
        >
          <div className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center flex-shrink-0 transition-colors ${
            isSelected
              ? 'bg-purple-500/25 border border-purple-400/40 text-purple-200'
              : 'bg-purple-600/20 border border-purple-500/20 text-purple-300'
          }`}>
            <Sparkles className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              {editingSessionId === session.id ? (
                <div className="flex items-center space-x-1.5" onClick={(e) => e.stopPropagation()}>
                  <input
                    type="text"
                    value={editingTitle}
                    onChange={(e) => setEditingTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSaveRename();
                      if (e.key === 'Escape') handleCancelRename();
                    }}
                    autoFocus
                    className="bg-white/10 text-white text-xs sm:text-sm font-semibold px-2 py-0.5 rounded-lg border border-indigo-400 outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleSaveRename}
                    className="p-1 hover:text-emerald-400 text-slate-300 transition-colors cursor-pointer"
                    title="Zapisz"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelRename}
                    className="p-1 hover:text-rose-400 text-slate-400 transition-colors cursor-pointer"
                    title="Anuluj"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div className="flex items-center space-x-1.5 group/itemtitle max-w-full">
                  <div className="font-bold text-xs sm:text-sm text-white break-words line-clamp-1">
                    <TypewriterTitle
                      title={session.title || 'Sesja głosowa Tutora'}
                      animateFrom={renameAnim?.id === session.id ? renameAnim.from : undefined}
                    />
                  </div>
                  {onRenameConversation && (
                    <button
                      type="button"
                      onClick={(e) => handleStartRename(e, session)}
                      className="opacity-100 sm:opacity-0 sm:group-hover/itemtitle:opacity-100 focus-visible:opacity-100 p-1 text-slate-400 hover:text-indigo-300 transition-opacity cursor-pointer flex-shrink-0"
                      title="Zmień tytuł sesji"
                      aria-label="Zmień tytuł sesji"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                  )}
                </div>
              )}
              {session.detectedSubject && (
                <span className="px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-400/30 text-[10px] font-semibold flex-shrink-0">
                  {session.detectedSubject}
                </span>
              )}
              <span
                data-tutor-identity={tutorIdentity}
                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold flex-shrink-0 border ${
                  isLanguagePractice
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/35'
                    : 'bg-white/[0.06] text-slate-200 border-white/15'
                }`}
              >
                {tutorIdentity}
              </span>
              {session.metadata?.conversationEngine === 'elevenlabs' ? (
                <span className="px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/30 text-[10px] font-semibold flex-shrink-0 flex items-center gap-1">
                  <Sparkles className="w-2.5 h-2.5 text-purple-300" />
                  <span>ElevenLabs</span>
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 text-[10px] font-semibold flex-shrink-0">
                  Kerykio Live
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] sm:text-[11px] text-slate-300 mt-0.5">
              <span className="flex items-center space-x-1">
                <Calendar className="w-3 h-3 text-slate-400" />
                <span>{dateStr}</span>
              </span>
              <span>•</span>
              <span className="flex items-center space-x-1">
                <MessageSquare className="w-3 h-3 text-slate-400" />
                <span>{msgCount} wypowiedzi</span>
              </span>
              {session.metadata?.durationMinutes ? (
                <>
                  <span>•</span>
                  <span className="flex items-center space-x-1">
                    <Clock className="w-3 h-3 text-slate-400" />
                    <span>{session.metadata.durationMinutes} min</span>
                  </span>
                </>
              ) : null}
            </div>
          </div>

          <div className="flex items-center justify-center pl-1 text-slate-400 flex-shrink-0">
            <ChevronDown className={`w-4 h-4 transition-transform duration-500 ${isExpanded ? 'rotate-180 text-purple-300' : 'text-slate-400'}`} />
          </div>
        </div>

        {/* 2 & 3. ODDZIELNE PŁYWAJĄCE OBIEKTY: Zapis dialogu + Kosz */}
        <div className="flex items-center gap-2 flex-shrink-0 self-center" onClick={(e) => e.stopPropagation()}>
          {/* 2. ODDZIELNA PŁYWAJĄCA KAPSUŁKA: Zapis dialogu głosowego z natychmiastowym odtwarzaniem */}
          {msgCount > 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handlePlayFullSession(session);
              }}
              className={`group/playall inline-flex items-center gap-1.5 sm:gap-2 px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-full text-xs font-semibold transition-colors duration-300 cursor-pointer shadow-[0_8px_20px_rgba(0,0,0,0.3)] flex-shrink-0 liquid-water-glass outline-none ${
                isPlayingThisSession
                  ? 'bg-rose-500/25 text-rose-200 border border-rose-400/40 shadow-[0_0_16px_rgba(244,63,94,0.35)] animate-pulse'
                  : 'bg-slate-900/50 hover:bg-slate-800/60 border border-white/[0.08] hover:border-white/[0.16] text-slate-200 hover:text-white'
              }`}
              title={
                isPlayingThisSession
                  ? 'Zatrzymaj odtwarzanie całego dialogu'
                  : isLanguagePractice
                    ? `Odtwórz cały dialog (${tutorIdentity})`
                    : 'Odtwórz cały dialog z Tutorem Maya (wypowiedzi Twoje i Mai)'
              }
              aria-label={isPlayingThisSession ? 'Zatrzymaj odtwarzanie dialogu' : 'Odsłuchaj cały zapis dialogu'}
            >
              {isPlayingThisSession ? (
                <>
                  <Square className="w-3.5 h-3.5 text-rose-300" />
                  <span>Zatrzymaj dialog</span>
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-ping" />
                </>
              ) : (
                <>
                  <Volume2 className="w-3.5 h-3.5 text-indigo-300 transition-transform duration-200 group-hover/playall:scale-110" />
                  <span>Zapis dialogu</span>
                  <span className="w-1 h-1 rounded-full bg-slate-400" />
                  <span className="text-[10px] text-indigo-200 font-normal">Odsłuchaj</span>
                </>
              )}
            </button>
          )}

          {/* 3. ODDZIELNY PŁYWAJĄCY OBIEKT: Kosz w okrągłej kapsułce */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setConfirmDeleteTarget({ mode: 'single', session });
            }}
            className="group/trash w-9 h-9 sm:w-10 sm:h-10 rounded-full liquid-water-glass bg-slate-900/50 hover:bg-rose-500/20 border border-white/[0.08] hover:border-rose-400/40 text-slate-300 hover:text-rose-200 flex items-center justify-center transition-colors duration-300 shadow-[0_8px_20px_rgba(0,0,0,0.3)] cursor-pointer flex-shrink-0 backdrop-blur-2xl outline-none"
            title="Usuń tę historię"
            aria-label="Usuń tę historię"
          >
            <AnimatedTrashIcon className="w-4 h-4 text-slate-400 group-hover/trash:text-rose-300 transition-colors duration-500" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="flex-1 h-full w-full text-slate-100 overflow-y-auto overflow-x-hidden relative custom-scrollbar">
      {/* Pływający nagłówek z trwałym wycentrowaniem kapsułki nawigacji (ZERO PRZESUNIĘĆ) i okrągłym przyciskiem nowej sesji */}
      {showHeader && (
        <header className="absolute top-0 left-0 right-0 z-30 pt-2.5 sm:pt-3.5 px-3 sm:px-4 md:px-6 flex items-center justify-between pointer-events-none">
          {/* Lewa strona: Hamburger menu na telefonie + licznik sesji */}
          <div className="flex items-center gap-1.5 sm:gap-2 z-10 pointer-events-auto">
            {onOpenSidebar ? (
              <SidebarMenuButton onClick={onOpenSidebar} />
            ) : (
              <div className="w-7 h-7 md:hidden" />
            )}

            {/* Dyskretny licznik sesji w stylu Apple Liquid Glass */}
            <div className="px-3 py-1 rounded-full smoked-liquid-glass bg-white/[0.06] backdrop-blur-2xl border border-white/15 text-slate-200 text-[11px] font-medium flex items-center gap-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.28),inset_0_1px_1px_rgba(255,255,255,0.22)] flex-shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-purple-400" />
              <span>{tutorSessions.length} {tutorSessions.length === 1 ? 'sesja' : tutorSessions.length < 5 ? 'sesje' : 'sesji'}</span>
            </div>
          </div>

          {/* Środek: DOKŁADNIE WYCENTROWANA KAPSUŁKA [ Sesja Live | Historia ] — STYL APPLE LIQUID GLASS */}
          <div className="absolute left-1/2 -translate-x-1/2 top-1/2 -translate-y-1/2 z-20 pointer-events-auto">
            <div
              role="tablist"
              aria-label="Nawigacja Tutora"
              className="tutor-tab-capsule flex items-center p-1 rounded-full smoked-liquid-glass bg-white/[0.06] backdrop-blur-2xl border border-white/15 shadow-[0_8px_28px_rgba(0,0,0,0.32),inset_0_1px_1px_rgba(255,255,255,0.22)] shrink-0"
            >
              <button
                type="button"
                role="tab"
                aria-selected="false"
                onClick={onStartNewTutorSession}
                className="p-1.5 sm:px-2.5 rounded-full text-slate-300 hover:text-white hover:bg-white/[0.08] transition-colors duration-300 flex items-center justify-center cursor-pointer"
                title="Wróć do aktywnej sesji z Tutorem (Rozmowa Live)"
                aria-label="Rozmowa Live"
              >
                <Sparkles className="w-3.5 h-3.5 text-indigo-300" />
              </button>
              <div
                role="tab"
                aria-selected="true"
                data-active="true"
                className="px-3.5 py-1 rounded-full bg-purple-500/[0.10] text-white text-[11px] sm:text-xs font-semibold shadow-[inset_0_1px_1px_rgba(255,255,255,0.22),0_4px_16px_rgba(168,85,247,0.18)] flex items-center gap-1.5 border border-purple-400/35"
              >
                <History className="w-3.5 h-3.5 text-purple-300" />
                <motion.span
                  initial={{ opacity: 0, width: 0 }}
                  animate={{ opacity: 1, width: 'auto' }}
                  exit={{ opacity: 0, width: 0 }}
                  transition={{ duration: 0.22 }}
                  className="overflow-hidden whitespace-nowrap"
                >
                  Historia
                </motion.span>
              </div>
            </div>
          </div>

          {/* Prawa strona: Przycisk nowej sesji - SAMA IKONKA W KOLE W STYLU APPLE LIQUID GLASS */}
          <div className="flex items-center gap-1.5 sm:gap-2 z-10 pointer-events-auto">
            <button
              type="button"
              onClick={onStartNewTutorSession}
              className="group/newsession w-8 h-8 sm:w-9 sm:h-9 rounded-full smoked-liquid-glass bg-white/[0.07] hover:bg-white/[0.15] border border-white/15 hover:border-purple-400/40 text-white flex items-center justify-center transition-colors duration-300 shadow-[0_8px_24px_rgba(0,0,0,0.3),inset_0_1px_1px_rgba(255,255,255,0.22)] hover:shadow-[0_10px_28px_rgba(168,85,247,0.35),inset_0_1px_1.5px_rgba(255,255,255,0.3)] backdrop-blur-2xl cursor-pointer flex-shrink-0"
              title="Nowa sesja z Tutorem Maya"
              aria-label="Nowa sesja z Tutorem Maya"
            >
              <MayaPlusIcon className="w-4 h-4" />
            </button>
          </div>
        </header>
      )}

      {/* Główna zawartość z pełną szerokością przewijania (brak martwych stref na marginesach) */}
      <main ref={contentAnchorRef} className="max-w-5xl mx-auto w-full px-3 sm:px-6 pt-16 sm:pt-20 pb-28 sm:pb-32 space-y-4">
        {tutorSessions.length > 0 && onClearAllTutorSessions && (
          <div className="flex items-center justify-between gap-2 px-1">
            <span className="text-xs text-slate-400">
              Zapisane sesje Tutora Maya ({tutorSessions.length})
            </span>
            <button
              type="button"
              onClick={() => setConfirmDeleteTarget({ mode: 'all' })}
              className="group/clearall relative flex items-center h-8 sm:h-9 rounded-full smoked-liquid-glass bg-rose-500/10 hover:bg-rose-500/20 border border-rose-400/30 hover:border-rose-400/60 text-rose-200 hover:text-white transition-all duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] hover:shadow-[0_6px_24px_rgba(244,63,94,0.3),inset_0_1px_1.5px_rgba(255,255,255,0.25)] cursor-pointer overflow-hidden p-2 hover:px-3.5"
              title="Usuń wszystkie sesje Tutora Maya"
              aria-label="Usuń wszystkie sesje Tutora Maya"
            >
              {/* Kosz w kółku ze spokojnym, powolnym, płynnym uchylaniem wieczka przy hover */}
              <div className="w-4.5 h-4.5 sm:w-5 sm:h-5 flex items-center justify-center shrink-0">
                <svg
                  viewBox="0 0 24 24"
                  className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-rose-300 transition-colors duration-500"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  {/* Wieczko kosza — spokojny, powolny, płynny ruch unoszenia i uchylania */}
                  <g className="origin-[4px_6px] transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover/clearall:-rotate-[30deg] group-hover/clearall:-translate-y-1">
                    <path d="M3 6h18" />
                    <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                  </g>
                  {/* Korpus kosza */}
                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                  <line x1="10" y1="11" x2="10" y2="17" />
                  <line x1="14" y1="11" x2="14" y2="17" />
                </svg>
              </div>

              {/* Płynnie i powoli wysuwający się napis "Usuń wszystko" w tej samej kapsułce */}
              <span className="max-w-0 opacity-0 whitespace-nowrap overflow-hidden text-[11px] font-semibold transition-all duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover/clearall:max-w-[130px] group-hover/clearall:opacity-100 group-hover/clearall:ml-2">
                Usuń wszystko
              </span>
            </button>
          </div>
        )}

        {tutorSessions.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 px-4 text-center space-y-4 liquid-glass rounded-3xl border border-subtle">
            <div className="w-16 h-16 rounded-3xl bg-indigo-600/20 border border-indigo-400/30 flex items-center justify-center text-indigo-400">
              <History className="w-8 h-8" />
            </div>
            <div className="space-y-1 max-w-md">
              <h2 className="text-base font-bold text-white">Brak zapisanych sesji Tutora</h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                Gdy porozmawiasz z Tutorem głosem, każda sesja, wykryte tematy oraz dialogi zostaną automatycznie utrwalone w tym miejscu.
              </p>
            </div>
            <button
              type="button"
              onClick={onStartNewTutorSession}
              className="py-2.5 px-6 rounded-full bg-indigo-600/50 hover:bg-indigo-500/60 backdrop-blur-md border border-indigo-400/40 text-white text-xs font-semibold transition-all shadow-lg shadow-indigo-600/20 hover:scale-105 active:scale-95 flex items-center gap-2 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-indigo-200" />
              <span>Rozpocznij pierwszą rozmowę z Tutorem</span>
            </button>
          </div>
        ) : (
          <>
            {visibleTutorSessions.map((session) => {
            const isExpanded = expandedSessionId === session.id;
            const isSelected = isExpanded || (expandedSessionId === null && session.id === activeConversationId);
            const msgCount = session.messages ? session.messages.length : 0;
            const { tutorIdentity } = resolveTutorSessionIdentity(session);

            return (
              <div
                key={session.id}
                id={`session-${session.id}`}
                data-active={isSelected}
                data-fluid-tier={isExpanded ? 'section' : 'card'}
                onClick={() => {
                  if (!isExpanded) {
                    setExpandedSessionId(session.id);
                    onSelectConversation(session.id);
                  }
                }}
                className={`liquid-glass rounded-3xl border transition-all duration-500 relative overflow-hidden flex flex-col ${
                  !isExpanded ? 'cursor-pointer hover:border-white/15' : ''
                } ${
                  isSelected
                    ? 'border-purple-500/30 bg-purple-950/20 shadow-[0_12px_36px_rgba(0,0,0,0.4)]'
                    : 'border-white/[0.06] hover:border-white/[0.12] bg-slate-900/40'
                }`}
              >
                {/* 1. Pływający nagłówek karty z efektem Liquid Water Glass i zintegrowanym przyciskiem odsłuchu */}
                {renderSessionHeader(session, isExpanded)}

                {/* 2. Płynnie rozwijający się zapis wypowiedzi dialogowych (smooth, powolna, płynąca animacja) */}
                <AnimatePresence initial={false}>
                  {isExpanded && (
                    <motion.div
                      key={`transcript-${session.id}`}
                      initial={{ height: 0, opacity: 0 }}
                      animate={{
                        height: 'auto',
                        opacity: 1,
                        transition: {
                          height: { duration: 0.65, ease: [0.16, 1, 0.3, 1] },
                          opacity: { duration: 0.45, delay: 0.08, ease: 'easeOut' }
                        }
                      }}
                      exit={{
                        height: 0,
                        opacity: 0,
                        transition: {
                          height: { duration: 0.45, ease: [0.16, 1, 0.3, 1] },
                          opacity: { duration: 0.25, ease: 'easeIn' }
                        }
                      }}
                      className="overflow-hidden"
                    >
                      <div className="w-full max-h-[540px] sm:max-h-[640px] overflow-y-auto custom-scrollbar relative flex flex-col underwater-scroll-mask">
                        <div className="px-4 sm:px-6 pt-2.5 pb-12 space-y-3">
                          {session.messages.map((msg) => {
                            const isUser = msg.sender === 'user';
                            const isPlaying = playingMessageId === msg.id;

                            return (
                              <div
                                key={msg.id}
                                className={`p-3.5 sm:p-4 rounded-2xl sm:rounded-3xl text-xs leading-relaxed transition-all duration-300 ${
                                  isUser
                                    ? 'chat-bubble-user rounded-tr-sm ml-4 sm:ml-8'
                                    : 'chat-bubble-assistant rounded-tl-sm mr-4 sm:mr-8'
                                } ${
                                  isPlaying
                                    ? 'ring-2 ring-indigo-400/80 shadow-[0_0_20px_rgba(99,102,241,0.35)] scale-[1.01]'
                                    : ''
                                }`}
                              >
                                <div className="flex items-center justify-between mb-1.5 pb-1 border-b border-white/5">
                                  <span
                                    className={`text-[10px] font-bold uppercase tracking-wider ${
                                      isUser ? 'text-indigo-300' : 'text-emerald-400'
                                    }`}
                                  >
                                    {isUser ? 'Ty:' : `${tutorIdentity}:`}
                                  </span>

                                  {!isUser && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handlePlayVoice(msg.id, msg.text);
                                      }}
                                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-semibold transition-all duration-200 cursor-pointer shadow-sm hover:scale-105 active:scale-95 ${
                                        isPlaying
                                          ? 'bg-rose-500/25 text-rose-200 border border-rose-400/50 shadow-[0_0_12px_rgba(244,63,94,0.35)] animate-pulse'
                                          : 'bg-slate-900/60 hover:bg-slate-800/80 border border-white/[0.08] hover:border-white/[0.16] text-slate-200 hover:text-white'
                                      }`}
                                      title={isPlaying ? 'Zatrzymaj odsłuchiwanie' : 'Odsłuchaj głosem Tutora'}
                                    >
                                      {isPlaying ? (
                                        <>
                                          <Square className="w-2.5 h-2.5 text-rose-400" />
                                          <span>Zatrzymaj</span>
                                        </>
                                      ) : (
                                        <>
                                          <Volume2 className="w-2.5 h-2.5 text-indigo-300" />
                                          <span>Odsłuchaj</span>
                                        </>
                                      )}
                                    </button>
                                  )}
                                </div>

                                <p className="whitespace-pre-wrap">{msg.text}</p>
                              </div>
                            );
                          })}
                        </div>

                        {/* 3. Miękkie wyłanianie z bluru u dołu karty — subtelny blur diffuzji bez uciętych krawędzi */}
                        <div className="pointer-events-none sticky bottom-0 left-0 right-0 h-12 -mt-12 bg-gradient-to-t from-slate-950/90 via-slate-950/40 to-transparent backdrop-blur-[3px] rounded-b-3xl z-10" />
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
            {remainingTutorSessions > 0 && (
              <div className="pt-2 flex justify-center">
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => prev + TUTOR_HISTORY_LOAD_MORE_STEP)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/15 hover:border-purple-400/45 bg-white/[0.06] hover:bg-purple-500/20 text-xs font-semibold text-purple-100 hover:text-white transition-colors duration-200 cursor-pointer"
                >
                  <ChevronDown className="w-4 h-4 text-purple-300" />
                  <span>Pokaż więcej</span>
                  <span className="px-2 py-0.5 rounded-full bg-white/[0.08] border border-white/10 text-[10px] font-mono text-purple-200">
                    +{Math.min(TUTOR_HISTORY_LOAD_MORE_STEP, remainingTutorSessions)} z {remainingTutorSessions} ukrytych
                  </span>
                </button>
              </div>
            )}
          </>
        )}
      </main>

      {/* Pływający dialog potwierdzenia usunięcia sesji Tutora */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {confirmDeleteTarget && (
              <div
                className="fixed inset-0 z-[260] flex items-center justify-center p-4"
                onClick={() => setConfirmDeleteTarget(null)}
              >
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="absolute inset-0 bg-slate-950/70 backdrop-blur-md"
                />
                <motion.div
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="tutor-delete-confirm-title"
                  initial={{ opacity: 0, scale: 0.94, y: 10 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.94, y: 10 }}
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                  onClick={(e) => e.stopPropagation()}
                  className="relative z-10 w-full max-w-md rounded-3xl smoked-liquid-glass bg-slate-900/85 border border-rose-400/35 p-6 shadow-2xl space-y-4 text-left"
                >
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-rose-500/20 border border-rose-400/40 flex items-center justify-center text-rose-300 shrink-0">
                      <AlertTriangle className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <h3 id="tutor-delete-confirm-title" className="text-sm sm:text-base font-bold text-white">
                        {confirmDeleteTarget.mode === 'all'
                          ? 'Usunąć wszystkie sesje Tutora?'
                          : 'Usunąć zapis tej sesji?'}
                      </h3>
                      <p className="text-xs text-slate-300 leading-relaxed">
                        {confirmDeleteTarget.mode === 'all'
                          ? `Zostanie trwale usuniętych ${tutorSessions.length} zapisanych sesji głosowych. Tej operacji nie można cofnąć.`
                          : `Sesja „${confirmDeleteTarget.session.title || 'Sesja głosowa Tutora'}” zostanie trwale usunięta z Historii. Tej operacji nie można cofnąć.`}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteTarget(null)}
                      className="px-4 py-2 rounded-full smoked-liquid-glass bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 text-slate-200 hover:text-white text-xs font-semibold transition-all cursor-pointer"
                    >
                      Anuluj
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        if (confirmDeleteTarget.mode === 'all') {
                          setConfirmDeleteTarget(null);
                          setExpandedSessionId(null);
                          onClearAllTutorSessions?.();
                        } else {
                          const targetId = confirmDeleteTarget.session.id;
                          setConfirmDeleteTarget(null);
                          if (expandedSessionId === targetId) {
                            const nextSession = tutorSessions.find((s) => s.id !== targetId);
                            setExpandedSessionId(nextSession?.id || null);
                          }
                          onDeleteConversation(targetId, e);
                        }
                      }}
                      className="px-5 py-2 rounded-full bg-rose-600/80 hover:bg-rose-500 border border-rose-400/60 text-white text-xs font-bold shadow-lg shadow-rose-950/50 transition-all active:scale-95 cursor-pointer"
                    >
                      Usuń
                    </button>
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
};
