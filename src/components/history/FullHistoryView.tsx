import React, { useState, useMemo, useRef, useEffect } from 'react';
import { motion, AnimatePresence, LayoutGroup, MotionConfig, useReducedMotion } from 'framer-motion';
import { useMotionPreferences } from '../../utils/motionPreferences';
import {
  Conversation,
  TechDiagnosis,
  UnifiedHistoryItem,
  UnifiedHistoryModule
} from '../../types';
import {
  History,
  MessageSquare,
  Sparkles,
  HelpCircle,
  Wrench,
  Search,
  ArrowLeft,
  ArrowUpRight,
  Clock,
  X,
  AlertTriangle,
  Image as ImageIcon,
  Pencil,
  Check,
  ChevronDown
} from 'lucide-react';
import { SidebarMenuButton } from '../common/SidebarMenuButton';
import { FloatingCapsuleNav, CapsuleNavItem } from '../common/FloatingCapsuleNav';
import { AnimatedTrashIcon, AnimatedTutorMayaIcon } from '../common/AnimatedNavIcons';
import { TypewriterTitle } from '../layout/Sidebar';
import { soundEffects } from '../../utils/soundEffects';
import { navigationHistory } from '../../services/navigationHistory';
import { buildHistorySubRoute, parseHistorySubRoute } from '../../utils/moduleRoutes';
import { useScrollHistoryRestoration } from '../../hooks/useScrollHistoryRestoration';
import {
  backgroundTaskService,
  PersistentHelpHistoryItem,
  PersistentSupportHistoryItem
} from '../../services/backgroundTaskService';
import { aiService } from '../../services/aiService';
import { buildUnifiedHistoryFeed, filterUnifiedHistoryItems } from '../../utils/unifiedHistory';
import { isNonPersonalizedMode } from '../../services/modeIsolation';
import { PersonalizationLockCard } from '../common/PersonalizationLockCard';

export interface FullHistoryViewProps {
  conversations: Conversation[];
  activeConversationId?: string | null;
  currentOwnerId?: string | null;
  isPersonalized?: boolean;
  onOpenPersonalization?: () => void;
  onSelectConversation: (id: string) => void;
  onOpenHelpHistory?: (item: PersistentHelpHistoryItem) => void;
  onOpenSupportHistory?: (item: PersistentSupportHistoryItem) => void;
  onRenameConversation?: (id: string, newTitle: string) => Promise<boolean> | void;
  onDeleteConversation: (id: string, e?: React.MouseEvent) => void;
  onDeleteHelpHistoryItem?: (id: string) => void;
  onDeleteSupportHistoryItem?: (id: string, diagnosticId?: string) => void;
  onClearAllConversations: () => void;
  onNavigateBack: () => void;
  onNewChat?: () => void;
  onOpenSidebar?: () => void;
  isSidebarOpen?: boolean;
}

const FULL_HISTORY_INITIAL_COUNT = 20;
const FULL_HISTORY_LOAD_MORE_STEP = 10;

type HistoryFilterId = 'all' | UnifiedHistoryModule;

const HISTORY_FILTER_LABELS: Record<HistoryFilterId, string> = {
  all: 'Wszystkie',
  chat: 'Czat AI',
  tutor: 'Tutor Maya',
  help: 'Pomoc',
  support: 'Wsparcie techniczne'
};

export const FullHistoryView: React.FC<FullHistoryViewProps> = ({
  conversations,
  activeConversationId,
  currentOwnerId,
  isPersonalized,
  onOpenPersonalization,
  onSelectConversation,
  onOpenHelpHistory,
  onOpenSupportHistory,
  onRenameConversation,
  onDeleteConversation,
  onDeleteHelpHistoryItem,
  onDeleteSupportHistoryItem,
  onClearAllConversations,
  onNavigateBack,
  onOpenSidebar
}) => {
  const isLockedByMode = isPersonalized === false || isNonPersonalizedMode();
  const safeConversations = isLockedByMode ? [] : conversations;
  const prefersReducedMotion = useReducedMotion();
  const initialHistorySnap = navigationHistory.peekCurrentOrLocationSnapshot('history');
  const initialHistoryNav =
    initialHistorySnap.tab === 'history' && initialHistorySnap.subRoute
      ? parseHistorySubRoute(initialHistorySnap.subRoute)
      : { filterType: 'all' as const, expandedItemId: null };

  const [searchQuery, setSearchQuery] = useState(() =>
    initialHistorySnap.tab === 'history' && typeof initialHistorySnap.nestedState?.searchQuery === 'string'
      ? initialHistorySnap.nestedState.searchQuery
      : ''
  );
  const [isSearchExpanded, setIsSearchExpanded] = useState(() =>
    initialHistorySnap.tab === 'history' &&
    typeof initialHistorySnap.nestedState?.searchQuery === 'string' &&
    initialHistorySnap.nestedState.searchQuery.length > 0
  );
  const [isSearchHovered, setIsSearchHovered] = useState(false);
  const [isDeleteAllHovered, setIsDeleteAllHovered] = useState(false);

  const [filterType, setFilterType] = useState<'all' | UnifiedHistoryModule>(
    initialHistoryNav.filterType
  );
  const [expandedTranscriptId, setExpandedTranscriptId] = useState<string | null>(
    initialHistoryNav.expandedItemId
  );
  const lastAppliedFullHistorySigRef = useRef<string | null>(null);
  const hasSyncedFullHistoryInitialRef = useRef(false);
  const prevFullHistorySubRouteRef = useRef<string | null | undefined>(undefined);
  const mainScrollRef = useRef<HTMLElement | null>(null);

  useScrollHistoryRestoration(mainScrollRef, 'history', {
    routeKey: `${filterType}|${expandedTranscriptId || ''}`,
    resetOnPush: (snap, prev) =>
      snap.subRoute !== prev?.subRoute && !snap.subRoute?.startsWith('item/')
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (navigationHistory.isApplyingExternalNavigation()) return;
    const subRoute = buildHistorySubRoute(filterType, expandedTranscriptId);
    const currentSig = `${subRoute ?? ''}|${searchQuery}`;
    if (lastAppliedFullHistorySigRef.current !== null) {
      const expected = lastAppliedFullHistorySigRef.current;
      lastAppliedFullHistorySigRef.current = null;
      if (currentSig === expected) {
        prevFullHistorySubRouteRef.current = subRoute;
        return;
      }
    }
    const subRouteChanged = prevFullHistorySubRouteRef.current !== subRoute;
    prevFullHistorySubRouteRef.current = subRoute;
    const mode = !hasSyncedFullHistoryInitialRef.current || !subRouteChanged ? 'replace' : 'push';
    hasSyncedFullHistoryInitialRef.current = true;
    navigationHistory.syncModuleRoute(
      'history',
      {
        subRoute,
        nestedState: {
          filterType,
          expandedTranscriptId,
          ...(searchQuery.trim() ? { searchQuery } : {})
        }
      },
      mode
    );
  }, [filterType, expandedTranscriptId, searchQuery]);

  useEffect(() => {
    return navigationHistory.subscribe((snap, meta) => {
      if (snap.tab !== 'history') return;
      if (meta.source !== 'popstate' && meta.source !== 'hashchange' && meta.source !== 'init') return;
      const parsed = parseHistorySubRoute(snap.subRoute);
      const restoredSearch =
        typeof snap.nestedState?.searchQuery === 'string' ? snap.nestedState.searchQuery : '';
      const targetSub = buildHistorySubRoute(parsed.filterType, parsed.expandedItemId);
      prevFullHistorySubRouteRef.current = targetSub;
      lastAppliedFullHistorySigRef.current = `${targetSub ?? ''}|${restoredSearch}`;
      setFilterType(parsed.filterType);
      setExpandedTranscriptId(parsed.expandedItemId);
      setSearchQuery(restoredSearch);
      setIsSearchExpanded(restoredSearch.length > 0);
    });
  }, []);
  const [editingItemUid, setEditingItemUid] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [editingOriginalTitle, setEditingOriginalTitle] = useState('');
  const [renameAnim, setRenameAnim] = useState<{ id: string; from: string } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<
    | { mode: 'single'; item: UnifiedHistoryItem }
    | { mode: 'all' }
    | null
  >(null);

  const [helpHistory, setHelpHistory] = useState<PersistentHelpHistoryItem[]>(() =>
    isLockedByMode ? [] : backgroundTaskService.getHelpHistory()
  );
  const [supportHistory, setSupportHistory] = useState<PersistentSupportHistoryItem[]>(() =>
    isLockedByMode ? [] : backgroundTaskService.getSupportHistory()
  );
  const [savedServerDiagnoses, setSavedServerDiagnoses] = useState<TechDiagnosis[]>([]);

  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchButtonRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchPointerDownRef = useRef(false);
  const deleteAllPointerDownRef = useRef(false);

  useEffect(() => {
    if (isLockedByMode) {
      setHelpHistory([]);
      setSupportHistory([]);
      return;
    }
    const syncLocalHistories = () => {
      setHelpHistory(backgroundTaskService.getHelpHistory());
      setSupportHistory(backgroundTaskService.getSupportHistory());
    };
    syncLocalHistories();
    return backgroundTaskService.subscribe(syncLocalHistories);
  }, [currentOwnerId, isLockedByMode]);

  useEffect(() => {
    if (isLockedByMode) {
      setSavedServerDiagnoses([]);
      return;
    }
    let active = true;
    setSavedServerDiagnoses([]);
    void aiService.fetchSavedSupportRecords().then((records) => {
      if (active && Array.isArray(records)) {
        setSavedServerDiagnoses(records);
      }
    });
    return () => {
      active = false;
    };
  }, [currentOwnerId, isLockedByMode]);

  useEffect(() => {
    if (!isSearchExpanded) return;
    const frameId = window.requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [isSearchExpanded]);

  useEffect(() => {
    if (!pendingDelete) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPendingDelete(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pendingDelete]);

  const handleToggleSearch = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    soundEffects.play('click');
    setIsSearchExpanded((prev) => !prev);
  };

  const handleClearSearch = () => {
    soundEffects.play('click');
    setSearchQuery('');
    if (isSearchExpanded) {
      window.requestAnimationFrame(() => {
        searchInputRef.current?.focus();
      });
    }
  };

  const handleCloseSearch = () => {
    soundEffects.play('click');
    setSearchQuery('');
    setIsSearchExpanded(false);
  };

  // Mapy szybkiego dostępu do bazowych rekordów bez duplikowania ich stanu
  const conversationById = useMemo(() => {
    const map: Record<string, Conversation> = {};
    for (const c of safeConversations) {
      map[c.id] = c;
    }
    return map;
  }, [safeConversations]);

  const helpById = useMemo(() => {
    const map: Record<string, PersistentHelpHistoryItem> = {};
    for (const h of helpHistory) {
      map[h.id] = h;
    }
    return map;
  }, [helpHistory]);

  // Wspólna warstwa odczytu wszystkich 4 modułów: Czat AI, Tutor AI, Pomoc, Wsparcie techniczne
  const unifiedFeed = useMemo(
    () =>
      isLockedByMode
        ? buildUnifiedHistoryFeed({
            conversations: [],
            helpHistory: [],
            supportHistory: [],
            savedServerDiagnoses: [],
            currentOwnerId
          })
        : buildUnifiedHistoryFeed({
            conversations: safeConversations,
            helpHistory,
            supportHistory,
            savedServerDiagnoses,
            currentOwnerId
          }),
    [isLockedByMode, safeConversations, helpHistory, supportHistory, savedServerDiagnoses, currentOwnerId]
  );

  const filteredItems = useMemo(
    () => filterUnifiedHistoryItems(unifiedFeed.items, filterType, searchQuery),
    [unifiedFeed.items, filterType, searchQuery]
  );

  const [visibleCount, setVisibleCount] = useState(FULL_HISTORY_INITIAL_COUNT);

  useEffect(() => {
    setVisibleCount(FULL_HISTORY_INITIAL_COUNT);
  }, [currentOwnerId, isLockedByMode, filterType, searchQuery]);

  useEffect(() => {
    if (!expandedTranscriptId) return;
    const idx = filteredItems.findIndex((it) => it.uid === expandedTranscriptId);
    if (idx >= visibleCount) {
      setVisibleCount(
        Math.max(
          FULL_HISTORY_INITIAL_COUNT,
          Math.ceil((idx + 1) / FULL_HISTORY_LOAD_MORE_STEP) * FULL_HISTORY_LOAD_MORE_STEP
        )
      );
    }
  }, [expandedTranscriptId, filteredItems, visibleCount]);

  const visibleItems = useMemo(
    () => filteredItems.slice(0, visibleCount),
    [filteredItems, visibleCount]
  );
  const remainingCount = Math.max(0, filteredItems.length - visibleItems.length);

  // Kapsułki filtrów modułów w identycznym stylu i animacjach co menu nauki (FloatingCapsuleNav)
  const filterCapsuleItems: CapsuleNavItem<HistoryFilterId>[] = useMemo(() => {
    const animateHoverIcon = (
      node: React.ReactNode,
      isActive: boolean,
      isHovered: boolean,
      rotate = -6
    ) => (
      <motion.div
        animate={
          isHovered && !isActive && !prefersReducedMotion
            ? { scale: 1.15, rotate }
            : { scale: 1, rotate: 0 }
        }
        transition={
          prefersReducedMotion
            ? { duration: 0 }
            : { duration: 0.22, ease: [0.22, 1, 0.36, 1] }
        }
      >
        {node}
      </motion.div>
    );

    return [
      {
        id: 'all',
        label: HISTORY_FILTER_LABELS.all,
        color: 'indigo',
        badge: unifiedFeed.counts.all,
        icon: (isActive, isHovered) =>
          animateHoverIcon(<History className="w-3.5 h-3.5 text-indigo-300" />, isActive, isHovered, -14)
      },
      {
        id: 'chat',
        label: HISTORY_FILTER_LABELS.chat,
        color: 'cyan',
        badge: unifiedFeed.counts.chat,
        icon: (isActive, isHovered) =>
          animateHoverIcon(<MessageSquare className="w-3.5 h-3.5 text-cyan-400" />, isActive, isHovered, -6)
      },
      {
        id: 'tutor',
        label: HISTORY_FILTER_LABELS.tutor,
        color: 'purple',
        badge: unifiedFeed.counts.tutor,
        icon: (isActive, isHovered) => (
          <AnimatedTutorMayaIcon
            isActive={isActive}
            isHovered={isHovered && !prefersReducedMotion}
            className="w-3.5 h-3.5 text-purple-400"
          />
        )
      },
      {
        id: 'help',
        label: HISTORY_FILTER_LABELS.help,
        color: 'emerald',
        badge: unifiedFeed.counts.help,
        icon: (isActive, isHovered) =>
          animateHoverIcon(<HelpCircle className="w-3.5 h-3.5 text-emerald-400" />, isActive, isHovered, 8)
      },
      {
        id: 'support',
        label: HISTORY_FILTER_LABELS.support,
        color: 'sky',
        badge: unifiedFeed.counts.support,
        icon: (isActive, isHovered) =>
          animateHoverIcon(<Wrench className="w-3.5 h-3.5 text-sky-400" />, isActive, isHovered, -10)
      }
    ];
  }, [unifiedFeed.counts, prefersReducedMotion]);

  const handleStartRename = (e: React.MouseEvent, item: UnifiedHistoryItem) => {
    e.stopPropagation();
    setEditingItemUid(item.uid);
    const curr = item.title;
    setEditingTitle(curr);
    setEditingOriginalTitle(curr);
  };

  const handleSaveRename = async (e?: React.MouseEvent | React.FormEvent) => {
    if (e) e.stopPropagation();
    const targetUid = editingItemUid;
    const oldTitle = editingOriginalTitle;
    const newTitle = editingTitle.trim();
    if (!targetUid || !newTitle) {
      setEditingItemUid(null);
      return;
    }
    const targetItem = unifiedFeed.items.find((it) => it.uid === targetUid);
    if (oldTitle && oldTitle !== newTitle) {
      setRenameAnim({ id: targetUid, from: oldTitle });
      window.setTimeout(() => {
        setRenameAnim((prev) => (prev?.id === targetUid ? null : prev));
      }, 3000);
    }
    setEditingItemUid(null);
    if (!targetItem) return;

    if ((targetItem.module === 'chat' || targetItem.module === 'tutor') && onRenameConversation) {
      await onRenameConversation(targetItem.recordId, newTitle);
    } else if (targetItem.module === 'support') {
      backgroundTaskService.renameSupportHistoryItem(targetItem.recordId, newTitle);
      if (targetItem.canonicalId && targetItem.canonicalId !== targetItem.recordId) {
        backgroundTaskService.renameSupportHistoryItem(targetItem.canonicalId, newTitle);
      }
      setSupportHistory(backgroundTaskService.getSupportHistory());
      setSavedServerDiagnoses((prev) =>
        prev.map((d) =>
          d.id === targetItem.canonicalId || d.diagnosticId === targetItem.canonicalId || d.id === targetItem.recordId
            ? { ...d, shortTitle: newTitle, updatedAt: new Date().toISOString() }
            : d
        )
      );
      if (targetItem.canonicalId) {
        await aiService.renameTechDiagnosis(targetItem.canonicalId, newTitle);
      }
    }
  };

  const handleCancelRename = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setEditingItemUid(null);
  };

  const handleOpenHistoryItem = (item: UnifiedHistoryItem) => {
    soundEffects.play('click');
    if (item.module === 'chat' || item.module === 'tutor') {
      onSelectConversation(item.recordId);
      return;
    }
    if (item.module === 'help') {
      const helpItem = helpById[item.recordId];
      if (helpItem) {
        if (onOpenHelpHistory) {
          onOpenHelpHistory(helpItem);
        } else {
          backgroundTaskService.openHelpHistoryGuide(helpItem);
        }
      }
      return;
    }
    if (item.module === 'support') {
      const supportItem = unifiedFeed.mergedSupportItemsById[item.recordId];
      if (supportItem) {
        if (onOpenSupportHistory) {
          onOpenSupportHistory(supportItem);
        } else {
          backgroundTaskService.openSupportHistoryDiagnosis(supportItem);
        }
      }
    }
  };

  const handleConfirmDelete = () => {
    if (!pendingDelete) return;
    soundEffects.play('pop');
    if (pendingDelete.mode === 'all') {
      setSavedServerDiagnoses([]);
      onClearAllConversations();
    } else if (pendingDelete.mode === 'single' && pendingDelete.item) {
      const target = pendingDelete.item;
      if (target.module === 'chat' || target.module === 'tutor') {
        onDeleteConversation(target.recordId);
      } else if (target.module === 'help') {
        const idToRemove = target.canonicalId || target.recordId;
        if (onDeleteHelpHistoryItem) {
          onDeleteHelpHistoryItem(idToRemove);
        } else {
          backgroundTaskService.deleteHelpHistoryItem(idToRemove);
        }
        setHelpHistory(backgroundTaskService.getHelpHistory());
      } else if (target.module === 'support') {
        const diagId = target.canonicalId;
        if (onDeleteSupportHistoryItem) {
          onDeleteSupportHistoryItem(target.recordId, diagId);
        } else {
          backgroundTaskService.deleteSupportHistoryItem(target.recordId);
          if (diagId) void aiService.deleteSupportRecord(diagId);
        }
        setSupportHistory(backgroundTaskService.getSupportHistory());
        if (diagId) {
          setSavedServerDiagnoses((prev) =>
            prev.filter((d) => d.id !== diagId && d.diagnosticId !== diagId && d.id !== target.recordId)
          );
        }
      }
    }
    setPendingDelete(null);
  };

  const { deletedMotion, reducedMotion } = useMotionPreferences();

  return (
    <MotionConfig reducedMotion="user">
    <MotionConfig
      reducedMotion={deletedMotion || reducedMotion ? 'always' : 'user'}
      transition={deletedMotion ? { duration: 0 } : undefined}
    >
    <div className="relative w-full h-full overflow-hidden bg-transparent">
      {/* Pływające kontrolki nagłówka i filtrów (bez blokującej sekcji — kafelki przewijają się bezpośrednio pod spodem) */}
      <header className="absolute top-0 left-0 right-0 z-30 pt-3 sm:pt-4 px-3 sm:px-6 pointer-events-none">
        <div className="relative max-w-6xl mx-auto flex flex-wrap lg:flex-nowrap items-center justify-between gap-2.5 min-h-[40px] pointer-events-none">
          {/* Lewa strona: Hamburger na telefonie, Przycisk powrotu i czysty tytuł strony */}
          <div
            className={`pointer-events-auto flex items-center gap-2.5 sm:gap-3 min-w-0 shrink-0 transition-opacity duration-200 ${
              isSearchExpanded ? 'max-sm:opacity-0 max-sm:pointer-events-none' : ''
            }`}
          >
            {onOpenSidebar && <SidebarMenuButton onClick={onOpenSidebar} />}

            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                soundEffects.play('click');
                onNavigateBack();
              }}
              className="px-3.5 h-10 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/15 hover:border-indigo-400/40 bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 hover:text-white flex items-center space-x-2 text-xs font-medium cursor-pointer transition-colors duration-200 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/75"
              title="Wróć do poprzedniego widoku"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-indigo-400" />
              <span>Wróć</span>
            </button>

            <h1 className="text-sm sm:text-base font-semibold text-white/95 tracking-tight truncate drop-shadow-[0_1px_6px_rgba(0,0,0,0.65)]">
              Historia
            </h1>
          </div>

          {/* Środek / drugi wiersz na węższych ekranach: pływająca kapsułka filtrów jak w menu nauki */}
          {!isLockedByMode && (
          <div className="order-3 lg:order-2 w-full lg:w-auto flex justify-center min-w-0 pointer-events-none">
            <div className="max-w-full overflow-x-auto no-scrollbar py-0.5 px-1 pointer-events-auto">
              <LayoutGroup id="history-filter-nav">
                <FloatingCapsuleNav<HistoryFilterId>
                  layoutId="history-module-capsule-nav-pill"
                  ariaLabel="Filtruj historię według modułu"
                  controlsId="unified-history-tabpanel"
                  items={filterCapsuleItems}
                  activeId={filterType}
                  onChange={(nextFilter) => setFilterType(nextFilter)}
                />
              </LayoutGroup>
            </div>
          </div>
          )}

          {/* Prawa strona: Płynnie rozwijana lupa z animacją na hover i okrągła kontrolka Usuń wszystko */}
          {!isLockedByMode && (
          <div className="order-2 lg:order-3 pointer-events-auto flex items-center justify-end gap-2.5 shrink-0">
            {/* Zakotwiczony po prawej slot lupy — rozwijanie w lewo nigdy nie przesuwa pozostałych kontrolek */}
            <div className="relative h-10 w-10 shrink-0">
              <div
                ref={searchContainerRef}
                onBlur={(e) => {
                  const nextFocused = e.relatedTarget as Node | null;
                  if (nextFocused && searchContainerRef.current?.contains(nextFocused)) {
                    return;
                  }
                  if (!searchQuery.trim()) {
                    setIsSearchExpanded(false);
                  }
                }}
                className={`absolute right-0 top-0 z-40 flex items-center h-10 rounded-full smoked-liquid-glass liquid-glass-grounded border overflow-hidden ${
                  prefersReducedMotion
                    ? 'transition-none'
                    : 'transition-[width,background-color,border-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]'
                } ${
                  isSearchExpanded
                    ? `${
                        unifiedFeed.counts.all > 0
                          ? 'w-[min(216px,calc(100vw-88px))] sm:w-[216px]'
                          : 'w-[min(216px,calc(100vw-36px))] sm:w-[216px]'
                      } bg-slate-900/70 border-indigo-300/40 pr-1.5`
                    : searchQuery.trim()
                      ? 'w-10 bg-indigo-500/[0.16] border-indigo-400/50 hover:bg-indigo-500/[0.22] hover:border-indigo-300/60'
                      : 'w-10 bg-white/[0.06] border-white/15 hover:bg-white/[0.13] hover:border-white/25'
                }`}
              >
                <button
                  ref={searchButtonRef}
                  type="button"
                  onPointerDown={() => {
                    searchPointerDownRef.current = true;
                  }}
                  onMouseEnter={() => setIsSearchHovered(true)}
                  onMouseLeave={() => {
                    searchPointerDownRef.current = false;
                    setIsSearchHovered(false);
                  }}
                  onFocus={(e) => {
                    const isKeyboardFocus =
                      !searchPointerDownRef.current &&
                      (typeof e.currentTarget.matches !== 'function' || e.currentTarget.matches(':focus-visible'));
                    searchPointerDownRef.current = false;
                    if (isKeyboardFocus) {
                      setIsSearchHovered(true);
                    }
                  }}
                  onBlur={() => {
                    searchPointerDownRef.current = false;
                    setIsSearchHovered(false);
                  }}
                  onClick={(e) => {
                    searchPointerDownRef.current = false;
                    setIsSearchHovered(false);
                    handleToggleSearch(e);
                  }}
                  aria-expanded={isSearchExpanded}
                  aria-controls="full-history-search-input"
                  aria-label={
                    isSearchExpanded
                      ? 'Zwiń pole wyszukiwania'
                      : searchQuery.trim()
                        ? `Otwórz wyszukiwanie w historii (aktywny filtr: ${searchQuery})`
                        : 'Szukaj w historii'
                  }
                  title={
                    isSearchExpanded
                      ? 'Zwiń wyszukiwanie'
                      : searchQuery.trim()
                        ? `Aktywny filtr: „${searchQuery}”`
                        : 'Szukaj w historii'
                  }
                  className="relative w-[38px] h-[38px] rounded-full flex items-center justify-center shrink-0 text-slate-200 hover:text-white cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/75"
                >
                  <motion.div
                    animate={
                      !isSearchExpanded && isSearchHovered && !prefersReducedMotion
                        ? { scale: 1.18, rotate: -14 }
                        : { scale: 1, rotate: 0 }
                    }
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : { duration: 0.24, ease: [0.16, 1, 0.3, 1] }
                    }
                    className="flex items-center justify-center"
                  >
                    <Search className={`w-4 h-4 shrink-0 transition-colors ${searchQuery.trim() ? 'text-indigo-200' : 'text-slate-300'}`} />
                  </motion.div>
                  {!isSearchExpanded && searchQuery.trim().length > 0 && (
                    <span
                      aria-hidden="true"
                      className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-indigo-400 shadow-[0_0_6px_rgba(129,140,248,0.85)]"
                    />
                  )}
                </button>

                <input
                  id="full-history-search-input"
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      setIsSearchExpanded(false);
                      window.requestAnimationFrame(() => {
                        searchButtonRef.current?.focus();
                      });
                    }
                  }}
                  tabIndex={isSearchExpanded ? 0 : -1}
                  aria-hidden={!isSearchExpanded}
                  placeholder="Szukaj w historii..."
                  aria-label="Szukaj w historii"
                  className={`min-w-0 flex-1 bg-transparent text-xs text-white placeholder-slate-400 focus:outline-none transition-opacity duration-200 ${
                    isSearchExpanded
                      ? 'opacity-100 pr-1.5 pointer-events-auto'
                      : 'opacity-0 w-0 pointer-events-none select-none'
                  }`}
                />

                {isSearchExpanded && (
                  <button
                    type="button"
                    onClick={handleCloseSearch}
                    aria-label="Zamknij wyszukiwanie"
                    title="Zamknij wyszukiwanie"
                    className="w-7 h-7 rounded-full flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/10 transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/75"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Usuń wszystko — wyłącznie okrągła kontrolka Liquid Glass z animowanym koszem */}
            {unifiedFeed.counts.all > 0 && (
              <button
                type="button"
                onPointerDown={() => {
                  deleteAllPointerDownRef.current = true;
                }}
                onClick={(e) => {
                  deleteAllPointerDownRef.current = false;
                  setIsDeleteAllHovered(false);
                  e.currentTarget.blur();
                  soundEffects.play('click');
                  setPendingDelete({ mode: 'all' });
                }}
                onMouseEnter={() => setIsDeleteAllHovered(true)}
                onMouseLeave={() => {
                  deleteAllPointerDownRef.current = false;
                  setIsDeleteAllHovered(false);
                }}
                onFocus={(e) => {
                  const isKeyboardFocus =
                    !deleteAllPointerDownRef.current &&
                    (typeof e.currentTarget.matches !== 'function' || e.currentTarget.matches(':focus-visible'));
                  deleteAllPointerDownRef.current = false;
                  if (isKeyboardFocus) {
                    setIsDeleteAllHovered(true);
                  }
                }}
                onBlur={() => {
                  deleteAllPointerDownRef.current = false;
                  setIsDeleteAllHovered(false);
                }}
                className="group/trash w-10 h-10 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/15 hover:border-rose-400/45 bg-white/[0.06] hover:bg-rose-500/[0.14] text-slate-300 hover:text-rose-200 flex items-center justify-center shrink-0 transition-colors duration-300 ease-out cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/75"
                aria-label="Usuń całą historię"
                title="Usuń całą historię"
              >
                <AnimatedTrashIcon isHovered={isDeleteAllHovered} className="w-[18px] h-[18px] shrink-0" />
              </button>
            )}
          </div>
          )}
        </div>
      </header>

      {/* Główny przewijany kontener na pełną wysokość (karty płynnie przechodzą pod pływającym nagłówkiem) */}
      <main
        ref={mainScrollRef}
        id="unified-history-tabpanel"
        role="tabpanel"
        aria-labelledby={`capsule-tab-${filterType}`}
        className="h-full w-full overflow-y-auto overflow-x-hidden px-3 sm:px-6 pt-[108px] lg:pt-[76px] pb-24 formula-scroll"
      >
        <div className="max-w-6xl mx-auto space-y-3.5">
          {isLockedByMode ? (
            <div className="min-h-[calc(100vh-12rem)] flex items-center justify-center py-6">
              <PersonalizationLockCard
                title="Historia wymaga personalizacji"
                description="W trybie bez personalizacji rozmowy w Czacie AI mają charakter wyłącznie tymczasowy (tylko w pamięci karty) i nie są zapisywane. Spersonalizuj profil, aby odblokować historię Czatu AI, Tutora Maya, Pomocy i Wsparcia technicznego."
                onOpenPersonalization={onOpenPersonalization}
                onBack={onNavigateBack}
                backLabel="Wróć do Czatu AI"
              />
            </div>
          ) : (
            <>
          {!isSearchExpanded && searchQuery.trim().length > 0 && (
            <div className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-full smoked-liquid-glass liquid-glass-grounded border border-indigo-400/25 text-xs text-slate-200">
              <button
                type="button"
                onClick={() => setIsSearchExpanded(true)}
                className="flex items-center gap-2 min-w-0 text-left hover:text-white transition-colors cursor-pointer rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/75"
              >
                <Search className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
                <span className="truncate">
                  Aktywne wyszukiwanie: <strong className="font-semibold text-white">„{searchQuery}”</strong>
                </span>
              </button>
              <button
                type="button"
                onClick={handleClearSearch}
                className="px-2.5 py-0.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 text-[11px] text-slate-200 hover:text-white transition-colors shrink-0 cursor-pointer flex items-center gap-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/75"
              >
                <X className="w-3 h-3" />
                <span>Wyczyść</span>
              </button>
            </div>
          )}

          {filteredItems.length === 0 ? (
            <div className="p-8 sm:p-12 rounded-3xl smoked-liquid-glass liquid-glass-grounded border border-white/10 text-center max-w-lg mx-auto my-12 backdrop-blur-2xl">
              <div className="w-14 h-14 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/15 flex items-center justify-center mx-auto mb-4 text-indigo-300">
                {searchQuery.trim() ? <Search className="w-6 h-6" /> : <History className="w-6 h-6" />}
              </div>
              <h3 className="text-sm sm:text-base font-bold text-white mb-1.5">
                {searchQuery.trim()
                  ? 'Brak wyników wyszukiwania'
                  : filterType !== 'all' && unifiedFeed.counts.all > 0
                    ? `Brak wpisów w filtrze „${HISTORY_FILTER_LABELS[filterType]}”`
                    : 'Brak zapisanej historii'}
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                {searchQuery.trim()
                  ? `Nie znaleziono żadnych pozycji pasujących do frazy „${searchQuery}”.`
                  : filterType !== 'all' && unifiedFeed.counts.all > 0
                    ? `Masz ${unifiedFeed.counts.all} zapisanych pozycji w innych modułach historii.`
                    : 'Gdy zapiszesz rozmowę w Czacie AI, sesję z Tutorem Maya, przewodnik Pomocy lub diagnozę Wsparcia technicznego, pojawi się tutaj.'}
              </p>
              <div className="mt-5 flex items-center justify-center flex-wrap gap-2">
                {searchQuery.trim() && (
                  <button
                    type="button"
                    onClick={handleClearSearch}
                    className="px-4 py-2 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/15 hover:border-indigo-400/40 bg-white/[0.08] hover:bg-white/[0.14] text-slate-100 text-xs font-medium inline-flex items-center space-x-2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/75"
                  >
                    <X className="w-3.5 h-3.5 text-indigo-300" />
                    <span>Wyczyść wyszukiwanie</span>
                  </button>
                )}
                {filterType !== 'all' && unifiedFeed.counts.all > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      soundEffects.play('click');
                      setFilterType('all');
                    }}
                    className="px-4 py-2 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/15 hover:border-white/30 bg-white/[0.08] hover:bg-white/[0.14] text-slate-100 text-xs font-medium inline-flex items-center gap-2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/75"
                  >
                    <span>Pokaż wszystkie ({unifiedFeed.counts.all})</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 items-stretch">
                {visibleItems.map((item) => {
                const isTutor = item.module === 'tutor';
                const isChatOrTutor = item.module === 'chat' || isTutor;
                const conv = isChatOrTutor ? conversationById[item.recordId] : undefined;
                const helpItem = item.module === 'help' ? helpById[item.recordId] : undefined;
                const supportItem =
                  item.module === 'support' ? unifiedFeed.mergedSupportItemsById[item.recordId] : undefined;

                const isSelected = isChatOrTutor && activeConversationId === item.recordId;
                const isExpanded = expandedTranscriptId === item.uid;
                const msgCount = item.metadata.messageCount || 0;

                const toggleCardExpanded = () => {
                  if (editingItemUid === item.uid) return;
                  soundEffects.play('click');
                  setExpandedTranscriptId((prev) => (prev === item.uid ? null : item.uid));
                };

                const isLanguagePracticeTutor =
                  item.module === 'tutor' &&
                  (item.metadata.agentMode === 'MAYA_LANGUAGE_PRACTICE' ||
                    item.metadata.tutorIdentity === 'Maya Language Practice Tutor');

                const badgeConfig =
                  item.module === 'tutor'
                    ? {
                        label: isLanguagePracticeTutor
                          ? 'Maya Language Practice Tutor'
                          : 'Tutor Maya',
                        Icon: Sparkles,
                        pill: 'bg-purple-500/20 border-purple-400/35 text-purple-200',
                        iconColor: 'text-purple-300',
                        openBtn: 'bg-transparent border-0 text-purple-300 hover:text-white',
                        activeBorder:
                          'border-purple-400/60 shadow-[0_8px_30px_rgba(168,85,247,0.22)] ring-1 ring-purple-400/30'
                      }
                    : item.module === 'help'
                      ? {
                          label: 'Pomoc',
                          Icon: HelpCircle,
                          pill: 'bg-emerald-500/20 border-emerald-400/35 text-emerald-200',
                          iconColor: 'text-emerald-300',
                          openBtn: 'bg-transparent border-0 text-emerald-300 hover:text-white',
                          activeBorder:
                            'border-emerald-400/60 shadow-[0_8px_30px_rgba(16,185,129,0.22)] ring-1 ring-emerald-400/30'
                        }
                      : item.module === 'support'
                        ? {
                            label: 'Wsparcie techniczne',
                            Icon: Wrench,
                            pill: 'bg-sky-500/20 border-sky-400/35 text-sky-200',
                            iconColor: 'text-sky-300',
                            openBtn: 'bg-transparent border-0 text-cyan-300 hover:text-white',
                            activeBorder:
                              'border-sky-400/60 shadow-[0_8px_30px_rgba(14,165,233,0.22)] ring-1 ring-sky-400/30'
                          }
                        : {
                            label: 'Czat AI',
                            Icon: MessageSquare,
                            pill: 'bg-cyan-500/20 border-cyan-400/35 text-cyan-200',
                            iconColor: 'text-cyan-300',
                            openBtn: 'bg-transparent border-0 text-indigo-300 hover:text-white',
                            activeBorder:
                              'border-indigo-400/60 shadow-[0_8px_30px_rgba(99,102,241,0.22)] ring-1 ring-indigo-400/30'
                          };

                const BadgeIcon = badgeConfig.Icon;
                const canRenameItem =
                  item.module === 'support' || (isChatOrTutor && Boolean(onRenameConversation));

                return (
                  <div
                    key={item.uid}
                    role="button"
                    data-fluid-tier={isExpanded ? 'section' : 'card'}
                    tabIndex={editingItemUid === item.uid ? -1 : 0}
                    aria-expanded={isExpanded}
                    aria-label={`${isExpanded ? 'Zwiń' : 'Rozwiń'} szczegóły: ${item.title}`}
                    onClick={toggleCardExpanded}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        toggleCardExpanded();
                      }
                    }}
                    className={`${
                      !isExpanded ? 'history-card-surface' : ''
                    } h-full rounded-3xl transition-colors duration-200 relative group overflow-hidden flex flex-col smoked-liquid-glass liquid-glass-grounded border cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/75 ${
                      isSelected
                        ? badgeConfig.activeBorder
                        : isExpanded
                          ? 'border-white/20'
                          : 'border-white/10 hover:border-white/22'
                    }`}
                  >
                    {/* Nieruchomy, smukły nagłówek bliżej krawędzi karty (bez tła blura ani ostrej linii oddzielającej) */}
                    <div className="shrink-0 px-3 sm:px-3.5 pt-2.5 sm:pt-3 pb-1 relative z-20">
                      {/* Wstążka górna: Etykieta modułu, data i akcje bliżej góry i brzegów */}
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`px-2 py-0.5 rounded-full border text-[11px] font-semibold flex items-center space-x-1 shadow-sm shrink-0 ${badgeConfig.pill}`}
                          >
                            <BadgeIcon className={`w-3 h-3 ${badgeConfig.iconColor}`} />
                            <span>{badgeConfig.label}</span>
                          </span>

                          {item.dateLabel && (
                            <span className="text-[11px] text-slate-400 flex items-center space-x-1 font-mono truncate">
                              <Clock className="w-3 h-3 text-slate-500 shrink-0" />
                              <span className="truncate">{item.dateLabel.split(',')[0]}</span>
                            </span>
                          )}
                        </div>

                        {/* Akcje karty */}
                        <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                          {canRenameItem && (
                            <button
                              type="button"
                              onClick={(e) => handleStartRename(e, item)}
                              className="p-1 rounded-full text-slate-400 hover:text-indigo-300 hover:bg-white/10 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/75"
                              title="Zmień nazwę"
                              aria-label={`Zmień nazwę: ${item.title}`}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              soundEffects.play('click');
                              setPendingDelete({ mode: 'single', item });
                            }}
                            className="p-1 rounded-full text-slate-400 hover:text-rose-300 hover:bg-rose-500/15 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/75"
                            title="Usuń tę pozycję"
                            aria-label={`Usuń pozycję ${item.title}`}
                          >
                            <AnimatedTrashIcon className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Tytuł wpisu: edycja inline lub animowany TypewriterTitle */}
                      {editingItemUid === item.uid ? (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="flex items-center space-x-2 px-3 py-1 rounded-2xl smoked-liquid-glass liquid-glass-grounded border border-indigo-400/50 text-xs shadow-md mb-1"
                        >
                          <input
                            type="text"
                            value={editingTitle}
                            onChange={(e) => setEditingTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void handleSaveRename();
                              if (e.key === 'Escape') handleCancelRename();
                            }}
                            autoFocus
                            className="flex-1 min-w-0 bg-transparent text-white font-medium outline-none text-xs sm:text-sm"
                          />
                          <button
                            type="button"
                            onClick={handleSaveRename}
                            className="p-1 rounded-full hover:text-emerald-400 text-slate-300 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/75"
                            title="Zapisz"
                            aria-label="Zapisz nową nazwę"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={handleCancelRename}
                            className="p-1 rounded-full hover:text-rose-400 text-slate-400 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/75"
                            title="Anuluj"
                            aria-label="Anuluj zmianę nazwy"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <h3 className="text-[13px] sm:text-sm font-bold text-white group-hover:text-indigo-200 transition-colors line-clamp-2 leading-snug mb-0.5 flex items-center gap-1.5">
                          <TypewriterTitle
                            title={item.title}
                            animateFrom={renameAnim?.id === item.uid ? renameAnim.from : undefined}
                          />
                        </h3>
                      )}

                      {/* Skrót treści w smukłym nagłówku */}
                      <p
                        className={`text-[11px] sm:text-xs text-slate-400 leading-snug ${
                          isExpanded ? 'line-clamp-1' : 'line-clamp-2'
                        }`}
                      >
                        {isChatOrTutor
                          ? item.metadata.lastMessagePreview || item.queryOrPreview
                          : item.queryOrPreview}
                      </p>
                    </div>

                    {/* Przewijane kafelki z łagodnym bezszwowym przejściem u góry i zanikaniem u końca karty */}
                    <AnimatePresence initial={false}>
                      {isExpanded && (
                        <motion.div
                          initial={prefersReducedMotion ? { opacity: 1, height: 'auto' } : { opacity: 0, height: 64 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={prefersReducedMotion ? { opacity: 0, height: 0 } : { opacity: 0, height: 64 }}
                          transition={
                            prefersReducedMotion
                              ? { duration: 0 }
                              : {
                                  height: { duration: 0.34, ease: [0.22, 1, 0.36, 1] },
                                  opacity: { duration: 0.22, ease: 'easeOut' }
                                }
                          }
                          className="relative z-10 -mt-7 overflow-hidden"
                        >
                          <div className="max-h-[270px] sm:max-h-[300px] overflow-y-auto formula-scroll history-card-scroll-mask px-3 sm:px-3.5 pt-8 pb-11 space-y-2 text-xs">
                            {isChatOrTutor && (
                              conv?.messages && conv.messages.length > 0 ? (
                                conv.messages.map((m, mIdx) => (
                                  <div
                                    key={m.id || mIdx}
                                    className={`p-2.5 rounded-2xl ${
                                      m.sender === 'user'
                                        ? 'bg-white/[0.08] text-slate-100 ml-3 sm:ml-5 border border-white/10'
                                        : 'bg-indigo-500/[0.09] text-slate-100 mr-3 sm:mr-5 border border-indigo-400/20'
                                    }`}
                                  >
                                    <div className="text-[10px] text-slate-400 mb-1 font-semibold flex justify-between gap-2">
                                      <span>
                                        {m.sender === 'user'
                                          ? 'Ty'
                                          : isTutor
                                            ? (item.metadata.tutorIdentity || 'Maya')
                                            : 'Czat AI'}
                                      </span>
                                      <span className="shrink-0">{m.timestamp}</span>
                                    </div>
                                    <div className="leading-relaxed whitespace-pre-wrap break-words">{m.text}</div>
                                  </div>
                                ))
                              ) : (
                                <p className="text-slate-500 italic py-2 text-center">Brak wiadomości w tym wątku.</p>
                              )
                            )}

                            {item.module === 'help' && helpItem?.guide && (
                              <div className="space-y-2 text-slate-200">
                                {helpItem.guide.simplifiedExplanation && (
                                  <p className="text-slate-200 leading-relaxed bg-white/[0.05] p-2.5 rounded-2xl border border-white/10">
                                    {helpItem.guide.simplifiedExplanation}
                                  </p>
                                )}
                                {Array.isArray(helpItem.guide.steps) && helpItem.guide.steps.length > 0 && (
                                  <div className="space-y-1.5">
                                    {helpItem.guide.steps.map((st, sIdx) => {
                                      const stepDone = helpItem.guide.completedSteps?.includes(sIdx);
                                      return (
                                        <div
                                          key={sIdx}
                                          className={`p-2.5 rounded-2xl border ${
                                            stepDone
                                              ? 'bg-emerald-500/[0.10] border-emerald-400/25'
                                              : 'bg-white/[0.04] border-white/10'
                                          }`}
                                        >
                                          <div className="flex items-center justify-between gap-2 font-semibold text-emerald-200 text-[11px]">
                                            <span>
                                              Krok {st.stepNumber || sIdx + 1}: {st.title}
                                            </span>
                                            {stepDone && (
                                              <span className="text-[10px] text-emerald-300 shrink-0">Ukończony</span>
                                            )}
                                          </div>
                                          <div className="text-slate-300 mt-1 leading-relaxed">{st.instructions}</div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            )}

                            {item.module === 'support' && supportItem?.diagnosis && (
                              <div className="space-y-2 text-slate-200">
                                {(supportItem.diagnosis.summaryOfProblem || supportItem.diagnosis.detailedExplanation) && (
                                  <p className="text-slate-200 leading-relaxed bg-white/[0.05] p-2.5 rounded-2xl border border-white/10">
                                    {supportItem.diagnosis.summaryOfProblem || supportItem.diagnosis.detailedExplanation}
                                  </p>
                                )}
                                {Array.isArray(supportItem.diagnosis.possibleCauses) &&
                                  supportItem.diagnosis.possibleCauses.length > 0 && (
                                    <div className="space-y-1.5">
                                      {supportItem.diagnosis.possibleCauses.map((cause, cIdx) => (
                                        <div
                                          key={cause.hypothesisId || cIdx}
                                          className="p-2.5 rounded-2xl bg-sky-500/[0.07] border border-sky-400/20"
                                        >
                                          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-sky-200">
                                            <span className="truncate">{cause.cause}</span>
                                            <span className="shrink-0 opacity-85">{cause.likelihood}</span>
                                          </div>
                                          {cause.description && (
                                            <div className="text-slate-300 mt-1 leading-relaxed">{cause.description}</div>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  )}
                              </div>
                            )}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    {/* Dyskretna dolna warstwa bez tła i bez bordera — ikona Otwórz bez stałego napisu + pływający licznik/metadane */}
                    <div
                      className={`z-30 flex items-center justify-between gap-2 ${
                        isExpanded
                          ? 'absolute bottom-0 left-0 right-0 px-3 sm:px-3.5 pb-2.5 sm:pb-3 pt-2 pointer-events-none'
                          : 'relative mt-auto px-3 sm:px-3.5 pb-2.5 sm:pb-3 pt-1'
                      }`}
                    >
                      <div
                        className={`flex items-center gap-1.5 text-[11px] font-mono min-w-0 overflow-hidden whitespace-nowrap transition-colors duration-200 ${
                          isExpanded ? 'text-slate-300/85' : 'text-slate-400'
                        }`}
                      >
                        {isChatOrTutor && (
                          <>
                            <span className="shrink-0">
                              {msgCount} {msgCount === 1 ? 'wiadomość' : 'wiadomości'}
                            </span>
                            {isTutor && item.metadata.durationMinutes && (
                              <span className="text-slate-400 shrink-0">• {item.metadata.durationMinutes} min</span>
                            )}
                            {item.metadata.subject && (
                              <span className="text-purple-300 truncate min-w-0">• {item.metadata.subject}</span>
                            )}
                            {item.metadata.hasAttachments && (
                              <span className="flex items-center space-x-1 text-cyan-300 shrink-0">
                                <span>•</span>
                                <ImageIcon className="w-3 h-3" />
                                <span>załącznik</span>
                              </span>
                            )}
                          </>
                        )}

                        {item.module === 'help' && (
                          <>
                            {item.metadata.helpCategory && (
                              <span className="text-emerald-300 truncate min-w-0">{item.metadata.helpCategory}</span>
                            )}
                            {item.metadata.helpStatusLabel && (
                              <span className="text-slate-300 shrink-0">• {item.metadata.helpStatusLabel}</span>
                            )}
                          </>
                        )}

                        {item.module === 'support' && (
                          <>
                            <span className="text-sky-300 truncate min-w-0">
                              {item.metadata.supportDeviceOrOs || item.metadata.supportCategory}
                            </span>
                            {item.metadata.supportStatusLabel && (
                              <span className="text-slate-300 shrink-0">• {item.metadata.supportStatusLabel}</span>
                            )}
                            {item.metadata.supportHypothesesSummary && (
                              <span className="text-slate-400 truncate min-w-0">
                                • {item.metadata.supportHypothesesSummary}
                              </span>
                            )}
                          </>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenHistoryItem(item);
                        }}
                        aria-label={`Otwórz: ${item.title}`}
                        title={`Otwórz w module ${badgeConfig.label}`}
                        className={`group/open w-7 h-7 rounded-full bg-transparent border-0 shadow-none flex items-center justify-center transition-colors duration-200 cursor-pointer shrink-0 pointer-events-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/75 ${badgeConfig.openBtn}`}
                      >
                        <ArrowUpRight
                          className={`w-4 h-4 motion-reduce:transition-none motion-reduce:transform-none ${
                            prefersReducedMotion
                              ? ''
                              : 'transition-transform duration-200 group-hover/open:translate-x-0.5 group-hover/open:-translate-y-0.5'
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                );
              })}
              </div>
              {remainingCount > 0 && (
                <div className="pt-2 flex justify-center">
                  <button
                    type="button"
                    onClick={() => {
                      soundEffects.play('click');
                      setVisibleCount((prev) => prev + FULL_HISTORY_LOAD_MORE_STEP);
                    }}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/15 hover:border-indigo-400/45 bg-white/[0.06] hover:bg-indigo-500/20 text-xs font-semibold text-indigo-100 hover:text-white transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/75"
                  >
                    <ChevronDown className="w-4 h-4 text-indigo-300" />
                    <span>Pokaż więcej</span>
                    <span className="px-2 py-0.5 rounded-full bg-white/[0.08] border border-white/10 text-[10px] font-mono text-indigo-200">
                      +{Math.min(FULL_HISTORY_LOAD_MORE_STEP, remainingCount)} z {remainingCount} ukrytych
                    </span>
                  </button>
                </div>
              )}
            </>
          )}
            </>
          )}
        </div>
      </main>

      {/* Modal potwierdzenia usunięcia w stylu Liquid Glass */}
      <AnimatePresence>
        {pendingDelete && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.18 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-md"
            onClick={() => setPendingDelete(null)}
          >
            <motion.div
              initial={prefersReducedMotion ? { opacity: 0, scale: 1 } : { scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={prefersReducedMotion ? { opacity: 0, scale: 1 } : { scale: 0.95, opacity: 0 }}
              transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-labelledby="full-history-delete-title"
              aria-describedby="full-history-delete-desc"
              className="p-6 rounded-3xl smoked-liquid-glass liquid-glass-grounded border border-rose-500/30 max-w-md w-full shadow-[0_20px_50px_rgba(0,0,0,0.6)] backdrop-blur-2xl"
            >
              <div className="w-12 h-12 rounded-full bg-rose-500/20 border border-rose-400/40 flex items-center justify-center text-rose-300 mb-4 mx-auto">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <h3 id="full-history-delete-title" className="text-base font-bold text-white text-center mb-2">
                {pendingDelete.mode === 'all'
                  ? 'Usunąć całą historię ze wszystkich modułów?'
                  : 'Usunąć wybraną pozycję z historii?'}
              </h3>
              <p id="full-history-delete-desc" className="text-xs text-slate-300 text-center leading-relaxed mb-6">
                {pendingDelete.mode === 'all'
                  ? `Ta operacja bezpowrotnie usunie Twoją historię ze wszystkich modułów: Czat AI (${unifiedFeed.counts.chat}), Tutor Maya (${unifiedFeed.counts.tutor}), Pomoc (${unifiedFeed.counts.help}) oraz Wsparcie techniczne (${unifiedFeed.counts.support}) — łącznie ${unifiedFeed.counts.all} pozycji.`
                  : `Czy na pewno chcesz trwale usunąć wpis „${pendingDelete.item.title}”? Ta czynność jest nieodwracalna.`}
              </p>
              <div className="flex items-center justify-end space-x-3">
                <button
                  type="button"
                  autoFocus
                  onClick={() => setPendingDelete(null)}
                  className="px-4 py-2 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/15 bg-white/[0.06] hover:bg-white/[0.12] text-xs text-slate-300 hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/75"
                >
                  Anuluj
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  className="px-4 py-2 rounded-full bg-rose-500/80 hover:bg-rose-500 text-white text-xs font-semibold shadow-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
                >
                  {pendingDelete.mode === 'all' ? 'Usuń wszystko' : 'Usuń wpis'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
    </MotionConfig>
    </MotionConfig>
  );
};
