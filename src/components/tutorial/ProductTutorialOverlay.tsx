import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  CheckCircle2,
  Compass,
  PauseCircle,
  Play,
  RotateCcw,
  Sparkles,
  X
} from 'lucide-react';
import type { ActiveTab, ProductTutorialState, SettingsSection, UserAccount } from '../../types/index.ts';
import { tutorialService } from '../../services/tutorialService.ts';
import { soundEffects } from '../../utils/soundEffects.ts';
import { screenReader } from '../../services/screenReaderService.ts';
import { useMotionPreferences } from '../../utils/motionPreferences.ts';

export type TutorialPhase = 'hidden' | 'welcome' | 'tour' | 'complete';

export interface TutorialStepDefinition {
  id: string;
  sectionLabel: string;
  title: string;
  description: string;
  targetSelector: string;
  readySelector?: string;
  tab: ActiveTab;
  settingsSection?: SettingsSection;
  profileTab?: 'profile' | 'education' | 'interests_goals' | 'statistics';
  sidebarMode: 'open' | 'close-on-mobile';
  preferredPlacement?: 'right' | 'bottom' | 'top' | 'left';
  highlightRadius?: 'pill' | 'card';
}

interface ProductTutorialOverlayProps {
  account: UserAccount | null;
  authState: string;
  isBlockedByModal: boolean;
  isPersonalizedSession: boolean;
  activeTab: ActiveTab;
  isMobile: boolean;
  isSidebarOpen: boolean;
  onNavigateTab: (tab: ActiveTab) => void;
  onSetSidebarOpen: (open: boolean) => void;
  onRequestSettingsSection: (section: SettingsSection) => void;
  onRequestProfileTab: (tab: 'profile' | 'education' | 'interests_goals' | 'statistics') => void;
  manualStartSignal?: number;
}

interface RectBox {
  top: number;
  left: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

interface ArrowGeometry {
  pathD: string;
  headPoints: string;
}

const VIEWPORT_MARGIN = 12;
const TARGET_PADDING = 6;
const ARROW_GAP = 26;

function buildTutorialSteps(isPersonalizedSession: boolean): TutorialStepDefinition[] {
  const settingsModeNote = (feature: string) =>
    isPersonalizedSession
      ? feature
      : `${feature} W trybie bez personalizacji sekcja odblokuje się po włączeniu personalizacji.`;

  const steps: TutorialStepDefinition[] = [
    // STAGE 2: MAIN MENU TOUR (dokładnie w kolejności przycisków w panelu bocznym)
    {
      id: 'menu-chat',
      sectionLabel: 'Menu główne',
      title: 'Czat AI',
      description:
        'Asystent tekstowy do zadawania pytań, wyjaśnień tematów, pracy na plikach i rozwijania zagadnień w rozmowie.',
      targetSelector: '[data-tutorial-target="nav-chat"]',
      tab: 'chat',
      sidebarMode: 'open',
      preferredPlacement: 'right',
      highlightRadius: 'pill'
    },
    {
      id: 'menu-tutor',
      sectionLabel: 'Menu główne',
      title: 'Tutor Maya',
      description:
        'Interaktywna nauka na żywo i prowadzone sesje głosowe lub tekstowe z tutorem AI dostosowanym do Ciebie.',
      targetSelector: '[data-tutorial-target="nav-tutor"]',
      tab: 'tutor',
      sidebarMode: 'open',
      preferredPlacement: 'right',
      highlightRadius: 'pill'
    },
    {
      id: 'menu-learning',
      sectionLabel: 'Menu główne',
      title: 'Nauka',
      description:
        'Twoje centrum planów nauki, fiszek do powtórek, quizów sprawdzających wiedzę oraz śledzenia celów i postępów.',
      targetSelector: '[data-tutorial-target="nav-learning"]',
      tab: 'learning',
      sidebarMode: 'open',
      preferredPlacement: 'right',
      highlightRadius: 'pill'
    },
    {
      id: 'menu-help',
      sectionLabel: 'Menu główne',
      title: 'Pomoc',
      description:
        'Przewodniki krok po kroku i interaktywne wsparcie, które pomaga zrozumieć materiał i funkcje aplikacji.',
      targetSelector: '[data-tutorial-target="nav-help"]',
      tab: 'help',
      sidebarMode: 'open',
      preferredPlacement: 'right',
      highlightRadius: 'pill'
    },
    {
      id: 'menu-support',
      sectionLabel: 'Menu główne',
      title: 'Tech Support',
      description:
        'Szybka diagnostyka techniczna problemów z działaniem systemu, połączeniem, mikrofonem, dźwiękiem i urządzeniem.',
      targetSelector: '[data-tutorial-target="nav-support"]',
      tab: 'support',
      sidebarMode: 'open',
      preferredPlacement: 'right',
      highlightRadius: 'pill'
    },
    {
      id: 'menu-history',
      sectionLabel: 'Menu główne',
      title: 'Historia',
      description:
        'Pełna historia Twoich rozmów z Czatem AI, sesji z Tutorem Mayą oraz wcześniejszych konsultacji w jednym miejscu.',
      targetSelector: '[data-tutorial-target="nav-history"]',
      tab: 'history',
      sidebarMode: 'open',
      preferredPlacement: 'right',
      highlightRadius: 'pill'
    },
    {
      id: 'menu-settings',
      sectionLabel: 'Menu główne',
      title: 'Ustawienia',
      description:
        'Centrum konfiguracji personalizacji AI, pamięci, bezpieczeństwa, powiadomień, wyglądu oraz dostępności aplikacji.',
      targetSelector: '[data-tutorial-target="nav-settings"]',
      tab: 'settings',
      sidebarMode: 'open',
      preferredPlacement: 'right',
      highlightRadius: 'pill'
    },
    {
      id: 'menu-profile',
      sectionLabel: 'Menu główne',
      title: 'Profil',
      description: isPersonalizedSession
        ? 'Twój profil ucznia, unikalny User ID, poziom edukacji, cele, parowanie urządzeń oraz statystyki postępów.'
        : 'Skrót do Twojego profilu ucznia, User ID, konfiguracji edukacji i statystyk — odblokuje się po włączeniu personalizacji.',
      targetSelector: '[data-tutorial-target="nav-profile"]',
      tab: isPersonalizedSession ? 'profile' : 'chat',
      sidebarMode: 'open',
      preferredPlacement: 'right',
      highlightRadius: 'pill'
    },

    // STAGE 4: SETTINGS TOUR (dokładnie w kolejności zakładek w górnym menu Ustawień)
    {
      id: 'settings-personalization',
      sectionLabel: 'Ustawienia',
      title: 'Personalizacja',
      description: settingsModeNote(
        'Konfiguracja stylu wyjaśnień, poziomu trudności, preferowanego sposobu nauki i zachowania AI.'
      ),
      targetSelector: '#capsule-tab-personalization',
      readySelector: '[data-tutorial-target="settings-section-body"][data-tutorial-section="personalization"]',
      tab: 'settings',
      settingsSection: 'personalization',
      sidebarMode: 'close-on-mobile',
      preferredPlacement: 'bottom',
      highlightRadius: 'pill'
    },
    {
      id: 'settings-memory',
      sectionLabel: 'Ustawienia',
      title: 'Pamięć',
      description: settingsModeNote(
        'Podgląd, edycja i zarządzanie faktami zapamiętanymi między sesjami (cele, preferencje, trudności).'
      ),
      targetSelector: '#capsule-tab-memory',
      readySelector: '[data-tutorial-target="settings-section-body"][data-tutorial-section="memory"]',
      tab: 'settings',
      settingsSection: 'memory',
      sidebarMode: 'close-on-mobile',
      preferredPlacement: 'bottom',
      highlightRadius: 'pill'
    },
    {
      id: 'settings-security',
      sectionLabel: 'Ustawienia',
      title: 'Bezpieczeństwo',
      description: settingsModeNote(
        'Klucz odzyskiwania konta, parowanie urządzeń kodem QR oraz lista i odłączanie aktywnych sesji.'
      ),
      targetSelector: '#capsule-tab-security',
      readySelector: '[data-tutorial-target="settings-section-body"][data-tutorial-section="security"]',
      tab: 'settings',
      settingsSection: 'security',
      sidebarMode: 'close-on-mobile',
      preferredPlacement: 'bottom',
      highlightRadius: 'pill'
    },
    {
      id: 'settings-notifications',
      sectionLabel: 'Ustawienia',
      title: 'Powiadomienia',
      description: settingsModeNote(
        'Zarządzanie przypomnieniami o nauce, powtórkach, celach oraz dźwiękami interfejsu.'
      ),
      targetSelector: '#capsule-tab-notifications',
      readySelector: '[data-tutorial-target="settings-section-body"][data-tutorial-section="notifications"]',
      tab: 'settings',
      settingsSection: 'notifications',
      sidebarMode: 'close-on-mobile',
      preferredPlacement: 'bottom',
      highlightRadius: 'pill'
    },
    {
      id: 'settings-appearance',
      sectionLabel: 'Ustawienia',
      title: 'Wygląd',
      description:
        'Wybór motywu kolorystycznego (ciemny, jasny lub automatyczny) oraz podstawowych ustawień wizualnych — dostępne w każdym trybie.',
      targetSelector: '#capsule-tab-appearance',
      readySelector: '[data-tutorial-target="settings-section-body"][data-tutorial-section="appearance"]',
      tab: 'settings',
      settingsSection: 'appearance',
      sidebarMode: 'close-on-mobile',
      preferredPlacement: 'bottom',
      highlightRadius: 'pill'
    },
    {
      id: 'settings-accessibility',
      sectionLabel: 'Ustawienia',
      title: 'Dostępność',
      description:
        'Tryb wysokiego kontrastu, rozmiar tekstu, redukcja lub wyłączenie animacji, nawigacja klawiaturą i czytniki ekranu.',
      targetSelector: '#capsule-tab-accessibility',
      readySelector: '[data-tutorial-target="settings-section-body"][data-tutorial-section="accessibility"]',
      tab: 'settings',
      settingsSection: 'accessibility',
      sidebarMode: 'close-on-mobile',
      preferredPlacement: 'bottom',
      highlightRadius: 'pill'
    }
  ];

  // STAGE 5: PROFILE TOUR (Adapts honestly to Personalized vs Non-Personalized Mode)
  if (isPersonalizedSession) {
    steps.push(
      {
        id: 'profile-user-info',
        sectionLabel: 'Profil',
        title: 'Informacje o użytkowniku',
        description:
          'Twoje imię, zdjęcie profilowe, data utworzenia konta oraz forma zwracania się używana przez asystenta i Tutora Mayę.',
        targetSelector: '[data-tutorial-target="profile-identity-card"]',
        tab: 'profile',
        profileTab: 'profile',
        sidebarMode: 'close-on-mobile',
        preferredPlacement: 'bottom',
        highlightRadius: 'card'
      },
      {
        id: 'profile-user-id',
        sectionLabel: 'Profil',
        title: 'Twój User ID',
        description:
          'Stały identyfikator ucznia łączący profil, preferencje i postępy oraz pozwalający bezpiecznie połączyć kolejne urządzenia.',
        targetSelector: '[data-tutorial-target="profile-user-id-badge"]',
        readySelector: '[data-tutorial-target="profile-identity-card"]',
        tab: 'profile',
        profileTab: 'profile',
        sidebarMode: 'close-on-mobile',
        preferredPlacement: 'bottom',
        highlightRadius: 'pill'
      },
      {
        id: 'profile-education',
        sectionLabel: 'Profil',
        title: 'Poziom edukacji i priorytet',
        description:
          'Konfiguracja etapu nauki, wybranych przedmiotów oraz bieżącego priorytetu edukacyjnego dla lekcji i testów.',
        targetSelector: '#capsule-tab-education',
        readySelector: '[data-tutorial-target="profile-education-section"]',
        tab: 'profile',
        profileTab: 'education',
        sidebarMode: 'close-on-mobile',
        preferredPlacement: 'bottom',
        highlightRadius: 'pill'
      },
      {
        id: 'profile-preferences',
        sectionLabel: 'Profil',
        title: 'Preferencje nauki i cele',
        description:
          'Twoje cele edukacyjne, zainteresowania oraz preferencje odpowiedzi AI: styl, szczegółowość, liczba przykładów i tempo nauki.',
        targetSelector: '#capsule-tab-interests_goals',
        readySelector: '[data-tutorial-target="profile-preferences-section"]',
        tab: 'profile',
        profileTab: 'interests_goals',
        sidebarMode: 'close-on-mobile',
        preferredPlacement: 'bottom',
        highlightRadius: 'pill'
      },
      {
        id: 'profile-statistics',
        sectionLabel: 'Profil',
        title: 'Statystyki, postępy i aktywność',
        description:
          'Miejsce na rzeczywisty czas nauki, ukończone sesje, wyniki quizów, fiszek i wykresy aktywności — po pierwszych ćwiczeniach pojawią się tu Twoje dane.',
        targetSelector: '#capsule-tab-statistics',
        readySelector: '[data-tutorial-target="profile-statistics-section"]',
        tab: 'profile',
        profileTab: 'statistics',
        sidebarMode: 'close-on-mobile',
        preferredPlacement: 'bottom',
        highlightRadius: 'pill'
      }
    );
  } else {
    steps.push({
      id: 'profile-locked-overview',
      sectionLabel: 'Profil',
      title: 'Profil w trybie bez personalizacji',
      description:
        'W trybie podstawowym dane profilu, User ID, poziom edukacji, preferencje nauki oraz statystyki postępów i aktywności są zablokowane i nie zapisują danych. Po włączeniu personalizacji pojawią się w tym miejscu.',
      targetSelector: '[data-tutorial-target="profile-locked-card"]',
      tab: 'profile',
      sidebarMode: 'close-on-mobile',
      preferredPlacement: 'bottom',
      highlightRadius: 'card'
    });
  }

  return steps;
}

function isElementVisiblyRenderable(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  let current: HTMLElement | null = el;
  while (current && current !== document.documentElement) {
    const style = window.getComputedStyle(current);
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      parseFloat(style.opacity || '1') === 0
    ) {
      return false;
    }
    current = current.parentElement;
  }
  const rect = el.getBoundingClientRect();
  return rect.width >= 6 && rect.height >= 6;
}

function resolveVisibleElement(selector: string, isMobile: boolean): HTMLElement | null {
  const candidates = Array.from(document.querySelectorAll(selector));
  if (candidates.length === 0) return null;

  // Prefer the matching container for current breakpoint when duplicate nav trees exist (mobile drawer vs desktop aside)
  const visible = candidates.filter((node): node is HTMLElement => isElementVisiblyRenderable(node));
  if (visible.length === 0) return null;

  if (visible.length > 1) {
    const preferred = visible.find((el) => {
      const aside = el.closest('aside');
      if (!aside) return true;
      const cls = aside.className || '';
      return isMobile ? cls.includes('md:hidden') : cls.includes('md:flex');
    });
    if (preferred) return preferred;
  }

  return visible[0];
}

function toRectBox(rect: DOMRect): RectBox {
  return {
    top: rect.top,
    left: rect.left,
    width: rect.width,
    height: rect.height,
    right: rect.right,
    bottom: rect.bottom
  };
}

function computeTooltipPosition(
  targetRect: RectBox,
  bubbleWidth: number,
  bubbleHeight: number,
  preferred: TutorialStepDefinition['preferredPlacement'],
  vw: number,
  vh: number
): { top: number; left: number; placement: 'right' | 'bottom' | 'top' | 'left' } {
  const paddedTop = targetRect.top - TARGET_PADDING;
  const paddedBottom = targetRect.bottom + TARGET_PADDING;
  const paddedLeft = targetRect.left - TARGET_PADDING;
  const paddedRight = targetRect.right + TARGET_PADDING;

  const spaceRight = vw - paddedRight - VIEWPORT_MARGIN;
  const spaceLeft = paddedLeft - VIEWPORT_MARGIN;
  const spaceBottom = vh - paddedBottom - VIEWPORT_MARGIN;
  const spaceTop = paddedTop - VIEWPORT_MARGIN;

  const order: Array<'right' | 'bottom' | 'top' | 'left'> =
    preferred === 'right'
      ? ['right', 'bottom', 'top', 'left']
      : preferred === 'top'
      ? ['top', 'bottom', 'right', 'left']
      : preferred === 'left'
      ? ['left', 'bottom', 'top', 'right']
      : ['bottom', 'top', 'right', 'left'];

  const fitsSide = (side: 'right' | 'bottom' | 'top' | 'left'): boolean => {
    if (side === 'right') return spaceRight >= bubbleWidth + ARROW_GAP;
    if (side === 'left') return spaceLeft >= bubbleWidth + ARROW_GAP;
    if (side === 'bottom') return spaceBottom >= bubbleHeight + ARROW_GAP;
    return spaceTop >= bubbleHeight + ARROW_GAP;
  };

  let chosen = order.find(fitsSide);
  if (!chosen) {
    // Fallback to the vertical side with maximum space so mobile never overlaps the target horizontally
    const bestVertical: 'bottom' | 'top' = spaceBottom >= spaceTop ? 'bottom' : 'top';
    chosen =
      preferred === 'right' && spaceRight >= 240 && vw >= 768
        ? 'right'
        : bestVertical;
  }

  let left = VIEWPORT_MARGIN;
  let top = VIEWPORT_MARGIN;

  if (chosen === 'right') {
    left = paddedRight + ARROW_GAP;
    top = targetRect.top + targetRect.height / 2 - bubbleHeight / 2;
  } else if (chosen === 'left') {
    left = paddedLeft - bubbleWidth - ARROW_GAP;
    top = targetRect.top + targetRect.height / 2 - bubbleHeight / 2;
  } else if (chosen === 'bottom') {
    left = targetRect.left + targetRect.width / 2 - bubbleWidth / 2;
    top = paddedBottom + ARROW_GAP;
  } else {
    left = targetRect.left + targetRect.width / 2 - bubbleWidth / 2;
    top = paddedTop - bubbleHeight - ARROW_GAP;
  }

  const maxLeft = Math.max(VIEWPORT_MARGIN, vw - bubbleWidth - VIEWPORT_MARGIN);
  const maxTop = Math.max(VIEWPORT_MARGIN, vh - bubbleHeight - VIEWPORT_MARGIN);
  left = Math.min(Math.max(VIEWPORT_MARGIN, left), maxLeft);
  top = Math.min(Math.max(VIEWPORT_MARGIN, top), maxTop);

  // If vertical clamping pushed tooltip over a tall card (like non-personalized ProfileLockCard on mobile),
  // keep it neatly anchored at bottom/top edge without overlapping the upper header bar if possible.
  return {
    top: Math.round(top),
    left: Math.round(left),
    placement: chosen
  };
}

function computeArrowGeometry(
  bubbleRect: { top: number; left: number; width: number; height: number },
  targetRect: RectBox
): ArrowGeometry | null {
  const bxCenter = bubbleRect.left + bubbleRect.width / 2;
  const byCenter = bubbleRect.top + bubbleRect.height / 2;
  const txCenter = targetRect.left + targetRect.width / 2;
  const tyCenter = targetRect.top + targetRect.height / 2;

  const dx = txCenter - bxCenter;
  const dy = tyCenter - byCenter;
  const dist = Math.hypot(dx, dy);
  if (dist < 24) return null;

  // Find anchor point on bubble perimeter facing target center
  let startX = bxCenter;
  let startY = byCenter;
  let endX = txCenter;
  let endY = tyCenter;

  if (Math.abs(dx) > Math.abs(dy) * 1.1) {
    // Primarily horizontal separation
    if (dx > 0) {
      startX = bubbleRect.left + bubbleRect.width;
      endX = targetRect.left - TARGET_PADDING - 5;
    } else {
      startX = bubbleRect.left;
      endX = targetRect.right + TARGET_PADDING + 5;
    }
    startY = Math.min(
      Math.max(bubbleRect.top + 22, tyCenter),
      bubbleRect.top + bubbleRect.height - 22
    );
    endY = tyCenter;
  } else {
    // Primarily vertical separation
    if (dy > 0) {
      startY = bubbleRect.top + bubbleRect.height;
      endY = targetRect.top - TARGET_PADDING - 5;
    } else {
      startY = bubbleRect.top;
      endY = targetRect.bottom + TARGET_PADDING + 5;
    }
    startX = Math.min(
      Math.max(bubbleRect.left + 26, txCenter),
      bubbleRect.left + bubbleRect.width - 26
    );
    endX = txCenter;
  }

  // Skip drawing arrow if endpoints crossed (overlapping layout on extreme tiny viewports)
  const segDx = endX - startX;
  const segDy = endY - startY;
  const segLen = Math.hypot(segDx, segDy);
  if (segLen < 10) return null;

  // Smooth curve control point
  const midX = (startX + endX) / 2;
  const midY = (startY + endY) / 2;
  const ctrlOffset = Math.min(18, segLen * 0.2);
  const ctrlX = Math.abs(dx) > Math.abs(dy) * 1.1 ? midX : midX + (startX < endX ? -ctrlOffset : ctrlOffset);
  const ctrlY = Math.abs(dx) > Math.abs(dy) * 1.1 ? midY - ctrlOffset * 0.4 : midY;

  const pathD = `M ${startX.toFixed(1)} ${startY.toFixed(1)} Q ${ctrlX.toFixed(1)} ${ctrlY.toFixed(1)} ${endX.toFixed(1)} ${endY.toFixed(1)}`;

  // Arrowhead tangent from quadratic curve end (control -> end)
  const tanX = endX - ctrlX;
  const tanY = endY - ctrlY;
  const angle = Math.atan2(tanY, tanX);
  const arrowLen = 9;
  const spread = Math.PI / 6;

  const p1x = endX - arrowLen * Math.cos(angle - spread);
  const p1y = endY - arrowLen * Math.sin(angle - spread);
  const p2x = endX - arrowLen * Math.cos(angle + spread);
  const p2y = endY - arrowLen * Math.sin(angle + spread);

  const headPoints = `${endX.toFixed(1)},${endY.toFixed(1)} ${p1x.toFixed(1)},${p1y.toFixed(1)} ${p2x.toFixed(1)},${p2y.toFixed(1)}`;
  return { pathD, headPoints };
}

export const ProductTutorialOverlay: React.FC<ProductTutorialOverlayProps> = ({
  account,
  authState,
  isBlockedByModal,
  isPersonalizedSession,
  activeTab,
  isMobile,
  isSidebarOpen,
  onNavigateTab,
  onSetSidebarOpen,
  onRequestSettingsSection,
  onRequestProfileTab,
  manualStartSignal
}) => {
  const { reducedMotion, deletedMotion } = useMotionPreferences();
  const disableMotion = reducedMotion || deletedMotion;

  const [tutorialState, setTutorialState] = useState<ProductTutorialState>(() =>
    tutorialService.getState(account)
  );
  const [phase, setPhase] = useState<TutorialPhase>('hidden');
  const [isResumePillHidden, setIsResumePillHidden] = useState<boolean>(false);
  const [stepIndex, setStepIndex] = useState<number>(0);
  const [targetRect, setTargetRect] = useState<RectBox | null>(null);
  const [isTargetReady, setIsTargetReady] = useState<boolean>(false);
  const [bubbleSize, setBubbleSize] = useState<{ width: number; height: number }>({
    width: 340,
    height: 180
  });
  const [viewport, setViewport] = useState<{ width: number; height: number }>(() =>
    typeof window !== 'undefined'
      ? { width: window.innerWidth, height: window.innerHeight }
      : { width: 1280, height: 800 }
  );

  const bubbleRef = useRef<HTMLDivElement | null>(null);
  const primaryButtonRef = useRef<HTMLButtonElement | null>(null);
  const isCompletingRef = useRef(false);
  const lastManualSignalRef = useRef<number | undefined>(manualStartSignal);
  const targetElementRef = useRef<HTMLElement | null>(null);
  const activeStepRef = useRef<TutorialStepDefinition | null>(null);

  const steps = useMemo(() => buildTutorialSteps(isPersonalizedSession), [isPersonalizedSession]);
  const currentStep = phase === 'tour' ? steps[Math.min(stepIndex, steps.length - 1)] || null : null;
  activeStepRef.current = currentStep;

  // Keep account-level state synchronized with auth updates and backend refresh
  useEffect(() => {
    let cancelled = false;
    const local = tutorialService.getState(account);
    setTutorialState(local);

    if (account && !account.isGuest) {
      void tutorialService.refreshFromServer(account).then((synced) => {
        if (cancelled) return;
        setTutorialState(synced);
        if (synced.status === 'completed') {
          setPhase((prev) => (prev !== 'hidden' ? 'hidden' : prev));
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [account?.id, account?.uniqueStudentId, account?.isGuest, authState]);

  // Trigger welcome automatically once per account when workspace is ready and unblocked
  useEffect(() => {
    if (isBlockedByModal) return;
    if (authState === 'AUTHENTICATING') return;
    if (tutorialState.status === 'completed') {
      if (phase !== 'hidden') setPhase('hidden');
      return;
    }
    if (phase !== 'hidden') return;
    if (tutorialService.isSessionDeferred(account)) return;

    // Slight defer so initial layout & theme finish painting cleanly
    const timer = window.setTimeout(() => {
      const latest = tutorialService.getState(account);
      if (latest.status === 'completed' || tutorialService.isSessionDeferred(account)) return;
      setPhase('welcome');
    }, 320);

    return () => window.clearTimeout(timer);
  }, [isBlockedByModal, authState, tutorialState.status, phase, account]);

  // Optional manual launch/re-open support if triggered
  useEffect(() => {
    if (manualStartSignal === undefined || manualStartSignal === lastManualSignalRef.current) return;
    lastManualSignalRef.current = manualStartSignal;
    tutorialService.setSessionDeferred(false, account);
    setPhase('welcome');
  }, [manualStartSignal, account]);

  // Track viewport changes cleanly across desktop/tablet/mobile
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const updateViewport = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    };
    window.addEventListener('resize', updateViewport);
    window.addEventListener('orientationchange', updateViewport);
    return () => {
      window.removeEventListener('resize', updateViewport);
      window.removeEventListener('orientationchange', updateViewport);
    };
  }, []);

  // Measure rendered tooltip bubble size cleanly
  useLayoutEffect(() => {
    if (!bubbleRef.current || phase !== 'tour') return;
    const el = bubbleRef.current;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        setBubbleSize((prev) =>
          Math.abs(prev.width - r.width) > 1 || Math.abs(prev.height - r.height) > 1
            ? { width: r.width, height: r.height }
            : prev
        );
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [phase, currentStep?.id, isTargetReady, viewport.width]);

  // Persist current step gracefully if user refreshes/closes tab mid-tutorial
  useEffect(() => {
    if (phase !== 'tour' || !currentStep) return;
    const handleBeforeUnload = () => {
      tutorialService.pauseTutorial(currentStep.id, true);
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [phase, currentStep?.id]);

  // STAGE 3: Automatic navigation + DOM target readiness synchronization
  useEffect(() => {
    if (phase !== 'tour' || !currentStep) {
      targetElementRef.current = null;
      setTargetRect(null);
      setIsTargetReady(false);
      return;
    }

    let cancelled = false;
    setIsTargetReady(false);
    targetElementRef.current = null;

    // 1. Trigger required view, sidebar state, and nested route state cleanly via App props
    if (activeTab !== currentStep.tab) {
      onNavigateTab(currentStep.tab);
    }
    if (currentStep.sidebarMode === 'open' && !isSidebarOpen) {
      onSetSidebarOpen(true);
    } else if (currentStep.sidebarMode === 'close-on-mobile' && isMobile && isSidebarOpen) {
      onSetSidebarOpen(false);
    }
    if (currentStep.settingsSection) {
      onRequestSettingsSection(currentStep.settingsSection);
    }
    if (currentStep.profileTab) {
      onRequestProfileTab(currentStep.profileTab);
    }

    let rafId = 0;
    let observer: MutationObserver | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let hasScrolledIntoView = false;
    let settledFrames = 0;
    let lastBoxSig = '';
    const startTime = performance.now();
    // Allow sidebar slide / Framer Motion transition (~320ms) before reporting settled coordinates
    const minSettleMs = isMobile && currentStep.sidebarMode === 'open' && !isSidebarOpen ? 420 : 240;

    const updateRectFromEl = (el: HTMLElement) => {
      const box = toRectBox(el.getBoundingClientRect());
      setTargetRect((prev) => {
        if (
          prev &&
          Math.abs(prev.top - box.top) < 0.75 &&
          Math.abs(prev.left - box.left) < 0.75 &&
          Math.abs(prev.width - box.width) < 0.75 &&
          Math.abs(prev.height - box.height) < 0.75
        ) {
          return prev;
        }
        return box;
      });
    };

    const tickCheck = () => {
      if (cancelled) return;
      const elapsed = performance.now() - startTime;

      const readyOk = currentStep.readySelector
        ? Boolean(resolveVisibleElement(currentStep.readySelector, isMobile))
        : true;
      const el = readyOk ? resolveVisibleElement(currentStep.targetSelector, isMobile) : null;

      if (el) {
        if (!hasScrolledIntoView && elapsed >= 120) {
          hasScrolledIntoView = true;
          try {
            el.scrollIntoView({
              behavior: disableMotion ? 'auto' : 'smooth',
              block: 'nearest',
              inline: 'nearest'
            });
          } catch {}
        }

        const r = el.getBoundingClientRect();
        const sig = `${Math.round(r.left)}:${Math.round(r.top)}:${Math.round(r.width)}:${Math.round(r.height)}`;
        if (sig === lastBoxSig) {
          settledFrames += 1;
        } else {
          settledFrames = 0;
          lastBoxSig = sig;
        }

        if (elapsed >= minSettleMs && settledFrames >= 2) {
          targetElementRef.current = el;
          updateRectFromEl(el);
          setIsTargetReady(true);
          if (typeof ResizeObserver !== 'undefined' && !resizeObserver) {
            resizeObserver = new ResizeObserver(() => {
              if (!cancelled && targetElementRef.current) {
                updateRectFromEl(targetElementRef.current);
              }
            });
            resizeObserver.observe(el);
          }
          return;
        }
      }

      if (elapsed > 4500) {
        // Fallback so the user is never stuck even if a target is constrained
        if (el) {
          targetElementRef.current = el;
          updateRectFromEl(el);
        }
        setIsTargetReady(true);
        return;
      }

      rafId = window.requestAnimationFrame(tickCheck);
    };

    rafId = window.requestAnimationFrame(tickCheck);

    if (typeof MutationObserver !== 'undefined' && document.body) {
      observer = new MutationObserver(() => {
        if (!cancelled && targetElementRef.current && isElementVisiblyRenderable(targetElementRef.current)) {
          updateRectFromEl(targetElementRef.current);
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
    }

    const handleViewportUpdate = () => {
      if (targetElementRef.current && isElementVisiblyRenderable(targetElementRef.current)) {
        updateRectFromEl(targetElementRef.current);
      }
    };
    window.addEventListener('scroll', handleViewportUpdate, true);
    window.addEventListener('resize', handleViewportUpdate);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      observer?.disconnect();
      resizeObserver?.disconnect();
      window.removeEventListener('scroll', handleViewportUpdate, true);
      window.removeEventListener('resize', handleViewportUpdate);
    };
  }, [phase, currentStep?.id, isMobile]);

  // Announce active step to screen readers & focus primary CTA cleanly for keyboard navigation
  useEffect(() => {
    if (phase === 'welcome') {
      screenReader.announce('Samouczek powitalny Kerykio Learn. Naciśnij Rozpocznij samouczek.', 'polite');
      window.setTimeout(() => primaryButtonRef.current?.focus(), 60);
    } else if (phase === 'tour' && isTargetReady && currentStep) {
      screenReader.announce(
        `Krok ${stepIndex + 1} z ${steps.length}: ${currentStep.title}. ${currentStep.description}`,
        'polite'
      );
      window.setTimeout(() => primaryButtonRef.current?.focus({ preventScroll: true }), 80);
    } else if (phase === 'complete') {
      screenReader.announce('Samouczek zakończony. Naciśnij Zakończ, aby wrócić do aplikacji.', 'polite');
      window.setTimeout(() => primaryButtonRef.current?.focus(), 60);
    }
  }, [phase, isTargetReady, currentStep?.id, stepIndex, steps.length]);

  const handleStartTour = useCallback(
    (resumeFromSaved = false) => {
      soundEffects.play('nav');
      const firstId = steps[0]?.id || 'menu-learning';
      const resumeIdx =
        resumeFromSaved && tutorialState.currentStepId
          ? Math.max(0, steps.findIndex((s) => s.id === tutorialState.currentStepId))
          : 0;
      const chosenStep = steps[resumeIdx] || steps[0];
      const nextState = tutorialService.startTutorial(chosenStep?.id || firstId);
      setTutorialState(nextState);
      setStepIndex(resumeIdx);
      setPhase('tour');
    },
    [steps, tutorialState.currentStepId]
  );

  const handleNextStep = useCallback(() => {
    if (phase !== 'tour') return;
    soundEffects.play('click');
    if (stepIndex + 1 < steps.length) {
      const nextIdx = stepIndex + 1;
      const nextStep = steps[nextIdx];
      setStepIndex(nextIdx);
      if (nextStep) {
        const updated = tutorialService.updateStepProgress(nextStep.id);
        setTutorialState(updated);
      }
    } else {
      if (isMobile && isSidebarOpen) {
        onSetSidebarOpen(false);
      }
      setPhase('complete');
    }
  }, [phase, stepIndex, steps, isMobile, isSidebarOpen, onSetSidebarOpen]);

  const handlePauseAndExit = useCallback(() => {
    soundEffects.play('pop');
    const paused = tutorialService.pauseTutorial(currentStep?.id);
    setTutorialState(paused);
    setIsResumePillHidden(false);
    setPhase('hidden');
  }, [currentStep?.id]);

  const handleFinishTutorial = useCallback(async () => {
    if (isCompletingRef.current) return;
    isCompletingRef.current = true;
    try {
      soundEffects.play('goalCreated');
      const done = await tutorialService.completeTutorial();
      setTutorialState(done);
      setPhase('hidden');
      if (isMobile) {
        onSetSidebarOpen(false);
      }
      onNavigateTab('chat');
    } finally {
      isCompletingRef.current = false;
    }
  }, [isMobile, onNavigateTab, onSetSidebarOpen]);

  // Escape pauses tutorial gracefully without ever trapping user inside
  useEffect(() => {
    if (phase === 'hidden') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (phase === 'complete') {
          void handleFinishTutorial();
        } else {
          handlePauseAndExit();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, handlePauseAndExit, handleFinishTutorial]);

  if (isBlockedByModal || typeof document === 'undefined') {
    return null;
  }

  const canShowResumePill =
    phase === 'hidden' &&
    !isResumePillHidden &&
    !(isMobile && isSidebarOpen) &&
    tutorialState.status !== 'completed' &&
    tutorialService.isSessionDeferred(account);

  if (phase === 'hidden') {
    if (!canShowResumePill) return null;

    return createPortal(
      <div
        data-testid="tutorial-resume-pill"
        data-fluid-tier="popover"
        className="fixed bottom-20 right-3 sm:bottom-5 sm:right-20 z-[9970] flex items-center gap-1.5 pl-3.5 pr-2 py-2 rounded-full popover-liquid-glass-strong tutorial-bubble-glass border border-indigo-400/35 shadow-2xl pointer-events-auto"
      >
        <button
          type="button"
          onClick={() => {
            soundEffects.play('nav');
            tutorialService.setSessionDeferred(false, account);
            const hasSavedStep =
              tutorialState.status === 'in_progress' && Boolean(tutorialState.currentStepId);
            if (hasSavedStep) {
              handleStartTour(true);
            } else {
              setPhase('welcome');
            }
          }}
          className="flex items-center gap-2 text-xs font-semibold text-white tutorial-title cursor-pointer pr-1"
          title="Wznów interaktywny samouczek"
        >
          <Compass className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
          <span>{tutorialState.status === 'in_progress' ? 'Wznów samouczek' : 'Uruchom samouczek'}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            soundEffects.play('click');
            setIsResumePillHidden(true);
          }}
          className="tutorial-secondary-btn w-6 h-6 rounded-full border border-white/15 bg-white/[0.06] text-slate-300 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
          aria-label="Ukryj przycisk wznowienia samouczka"
          title="Ukryj w tej sesji"
        >
          <X className="w-3 h-3" />
        </button>
      </div>,
      document.body
    );
  }

  const maxBubbleWidth = Math.min(340, Math.max(256, viewport.width - VIEWPORT_MARGIN * 2));
  const bubbleLayout =
    phase === 'tour' && targetRect
      ? computeTooltipPosition(
          targetRect,
          Math.min(maxBubbleWidth, bubbleSize.width || maxBubbleWidth),
          bubbleSize.height || 180,
          currentStep?.preferredPlacement,
          viewport.width,
          viewport.height
        )
      : {
          top: Math.max(VIEWPORT_MARGIN, Math.round(viewport.height / 2 - 110)),
          left: Math.max(VIEWPORT_MARGIN, Math.round(viewport.width / 2 - maxBubbleWidth / 2)),
          placement: 'bottom' as const
        };

  const arrowGeometry =
    phase === 'tour' && isTargetReady && targetRect
      ? computeArrowGeometry(
          {
            top: bubbleLayout.top,
            left: bubbleLayout.left,
            width: Math.min(maxBubbleWidth, bubbleSize.width || maxBubbleWidth),
            height: bubbleSize.height || 180
          },
          targetRect
        )
      : null;

  const isResumeAvailable =
    tutorialState.status === 'in_progress' &&
    Boolean(tutorialState.currentStepId) &&
    steps.some((s) => s.id === tutorialState.currentStepId && s.id !== steps[0]?.id);

  return createPortal(
    <div
      data-testid="product-tutorial-root"
      className="fixed inset-0 z-[9980] pointer-events-none select-none"
    >
      {/* WELCOME OR COMPLETION DIALOG (overlay bez tła i bez blura) */}
      {(phase === 'welcome' || phase === 'complete') && (
        <div
          className="fixed inset-0 flex items-center justify-center p-4 pointer-events-none"
          role="dialog"
          aria-modal="false"
          aria-labelledby={phase === 'welcome' ? 'tutorial-welcome-title' : 'tutorial-complete-title'}
        >
          <div
            data-fluid-tier="popover"
            data-testid={phase === 'welcome' ? 'tutorial-welcome-card' : 'tutorial-complete-card'}
            className="w-full max-w-md rounded-3xl popover-liquid-glass-strong tutorial-bubble-glass border border-white/20 p-6 sm:p-7 shadow-2xl relative pointer-events-auto"
          >
            {phase === 'welcome' && (
              <button
                type="button"
                onClick={handlePauseAndExit}
                className="tutorial-secondary-btn absolute top-4 right-4 w-8 h-8 rounded-full border border-white/15 bg-white/[0.06] text-slate-300 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                aria-label="Zamknij samouczek na później"
                title="Przypomnij później"
              >
                <X className="w-4 h-4" />
              </button>
            )}

            <div className="flex items-center gap-3 mb-4">
              <div
                className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 border shadow-inner ${
                  phase === 'complete'
                    ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                    : 'bg-indigo-500/20 border-indigo-400/40 text-indigo-300'
                }`}
              >
                {phase === 'complete' ? (
                  <CheckCircle2 className="w-6 h-6" />
                ) : (
                  <Compass className="w-6 h-6" />
                )}
              </div>
              <div className="min-w-0 pr-6">
                <span className="tutorial-meta text-[11px] font-bold uppercase tracking-wider text-indigo-300 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{phase === 'complete' ? 'Przewodnik ukończony' : 'Pierwsze kroki'}</span>
                </span>
                <h2
                  id={phase === 'welcome' ? 'tutorial-welcome-title' : 'tutorial-complete-title'}
                  className="tutorial-title text-lg sm:text-xl font-bold text-white tracking-tight mt-0.5"
                >
                  {phase === 'complete'
                    ? 'Wszystko gotowe!'
                    : isResumeAvailable
                    ? 'Wróć do samouczka Kerykio Learn'
                    : 'Witaj w Kerykio Learn'}
                </h2>
              </div>
            </div>

            {phase === 'welcome' ? (
              <p className="tutorial-body text-xs sm:text-sm text-slate-200 leading-relaxed mb-6">
                {isResumeAvailable
                  ? 'Przerwano wcześniej krótki przewodnik po aplikacji. Możesz wznowić od ostatniego kroku lub przejść go od początku, aby poznać główne moduły, Ustawienia i Profil.'
                  : 'W krótkim interaktywnym przewodniku pokażemy Ci główne moduły (Naukę, Pomoc, Tech Support, Historię, Czat AI i Tutora Mayę) oraz sekcje Ustawień i Profilu.'}
              </p>
            ) : (
              <p className="tutorial-body text-xs sm:text-sm text-slate-200 leading-relaxed mb-6">
                Poznałeś już główne moduły nawigacji, wszystkie sekcje Ustawień oraz Profil użytkownika.
                Aplikacja jest gotowa do pracy — powodzenia w nauce!
              </p>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2.5">
              {phase === 'welcome' ? (
                <>
                  {isResumeAvailable && (
                    <button
                      type="button"
                      onClick={() => handleStartTour(false)}
                      className="tutorial-secondary-btn px-4 py-2.5 rounded-full border border-white/15 bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-slate-200 hover:text-white flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Od początku</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handlePauseAndExit}
                    className="tutorial-secondary-btn px-4 py-2.5 rounded-full border border-white/15 bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-slate-300 hover:text-white cursor-pointer transition-colors"
                  >
                    Później
                  </button>
                  <button
                    ref={primaryButtonRef}
                    type="button"
                    data-testid="tutorial-start-btn"
                    onClick={() => handleStartTour(isResumeAvailable)}
                    className="liquid-glass-button-primary px-5 py-2.5 rounded-full text-xs sm:text-sm font-bold text-white border border-indigo-400/55 flex items-center gap-2 cursor-pointer shadow-lg"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>{isResumeAvailable ? 'Wznów samouczek' : 'Rozpocznij samouczek'}</span>
                  </button>
                </>
              ) : (
                <button
                  ref={primaryButtonRef}
                  type="button"
                  data-testid="tutorial-finish-btn"
                  onClick={() => void handleFinishTutorial()}
                  className="liquid-glass-button-primary px-6 py-2.5 rounded-full text-xs sm:text-sm font-bold text-white border border-indigo-400/55 flex items-center gap-2 cursor-pointer shadow-lg"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Zakończ</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* INTERACTIVE TOUR STAGE (SPOTLIGHT + ARROW + TOOLTIP BUBBLE) */}
      {phase === 'tour' && currentStep && (
        <>
          {/* Subtle viewport spotlight mask around highlighted element — never blurs the target itself */}
          {isTargetReady && targetRect && (
            <>
              <svg
                className="fixed inset-0 w-full h-full pointer-events-none"
                aria-hidden="true"
              >
                <defs>
                  <mask id="kerykio-tutorial-spotlight-mask">
                    <rect x="0" y="0" width="100%" height="100%" fill="white" />
                    <rect
                      x={Math.max(0, targetRect.left - TARGET_PADDING)}
                      y={Math.max(0, targetRect.top - TARGET_PADDING)}
                      width={targetRect.width + TARGET_PADDING * 2}
                      height={targetRect.height + TARGET_PADDING * 2}
                      rx={currentStep.highlightRadius === 'card' ? 24 : 999}
                      ry={currentStep.highlightRadius === 'card' ? 24 : 999}
                      fill="black"
                    />
                  </mask>
                </defs>
                <rect
                  x="0"
                  y="0"
                  width="100%"
                  height="100%"
                  fill="rgba(2, 6, 23, 0.42)"
                  mask="url(#kerykio-tutorial-spotlight-mask)"
                />
              </svg>

              {/* Liquid Glass target highlight ring */}
              <div
                aria-hidden="true"
                data-testid="tutorial-spotlight-ring"
                className={`fixed pointer-events-none tutorial-spotlight-ring ${
                  currentStep.highlightRadius === 'card' ? 'rounded-3xl' : 'rounded-full'
                }`}
                style={{
                  top: Math.max(0, targetRect.top - TARGET_PADDING),
                  left: Math.max(0, targetRect.left - TARGET_PADDING),
                  width: targetRect.width + TARGET_PADDING * 2,
                  height: targetRect.height + TARGET_PADDING * 2
                }}
              />

              {/* Dynamic SVG directional arrow pointing cleanly toward the highlighted element */}
              {arrowGeometry && (
                <svg
                  className="fixed inset-0 w-full h-full pointer-events-none"
                  aria-hidden="true"
                  data-testid="tutorial-directional-arrow"
                >
                  <path
                    d={arrowGeometry.pathD}
                    fill="none"
                    stroke="rgba(129, 140, 248, 0.92)"
                    strokeWidth="2.75"
                    strokeLinecap="round"
                  />
                  <polygon
                    points={arrowGeometry.headPoints}
                    fill="rgba(129, 140, 248, 0.96)"
                  />
                </svg>
              )}
            </>
          )}

          {/* Contextual Liquid Glass tooltip bubble */}
          <div
            ref={bubbleRef}
            role="dialog"
            aria-modal="false"
            aria-labelledby="tutorial-step-title"
            data-fluid-tier="popover"
            data-testid="tutorial-tooltip-bubble"
            data-step-id={currentStep.id}
            style={{
              top: bubbleLayout.top,
              left: bubbleLayout.left,
              width: maxBubbleWidth,
              opacity: isTargetReady ? 1 : 0.01
            }}
            className="fixed z-[9990] pointer-events-auto rounded-3xl popover-liquid-glass-strong tutorial-bubble-glass border border-white/20 p-4 sm:p-5 shadow-2xl max-h-[calc(100dvh-24px)] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-2 mb-2">
              <div className="min-w-0">
                <div className="tutorial-meta text-[10px] font-bold uppercase tracking-wider text-indigo-300 flex items-center gap-1.5">
                  <span>{currentStep.sectionLabel}</span>
                  <span aria-hidden="true">•</span>
                  <span data-testid="tutorial-step-counter">
                    Krok {stepIndex + 1} / {steps.length}
                  </span>
                </div>
                <h3
                  id="tutorial-step-title"
                  className="tutorial-title text-sm sm:text-base font-bold text-white tracking-tight mt-0.5"
                >
                  {currentStep.title}
                </h3>
              </div>

              <button
                type="button"
                onClick={handlePauseAndExit}
                data-testid="tutorial-pause-btn"
                className="tutorial-secondary-btn w-7 h-7 rounded-full border border-white/15 bg-white/[0.06] text-slate-300 hover:text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                title="Wstrzymaj samouczek (możesz wznowić później)"
                aria-label="Wstrzymaj samouczek"
              >
                <PauseCircle className="w-3.5 h-3.5" />
              </button>
            </div>

            <p className="tutorial-body text-xs sm:text-[13px] text-slate-200 leading-relaxed mb-4">
              {currentStep.description}
            </p>

            {/* Step progress bar */}
            <div className="w-full h-1 rounded-full bg-white/10 overflow-hidden mb-3.5" aria-hidden="true">
              <div
                className={`h-full rounded-full bg-indigo-400 ${disableMotion ? '' : 'transition-all duration-300'}`}
                style={{ width: `${Math.round(((stepIndex + 1) / steps.length) * 100)}%` }}
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handlePauseAndExit}
                className="tutorial-secondary-btn px-3 py-1.5 rounded-full border border-white/12 bg-white/[0.04] hover:bg-white/[0.1] text-[11px] font-medium text-slate-300 hover:text-white cursor-pointer transition-colors"
              >
                Wstrzymaj
              </button>

              <button
                ref={primaryButtonRef}
                type="button"
                data-testid="tutorial-next-btn"
                onClick={handleNextStep}
                className="liquid-glass-button-primary px-4 py-2 rounded-full text-xs font-bold text-white border border-indigo-400/55 flex items-center gap-1.5 cursor-pointer shadow-md"
              >
                <span>{stepIndex + 1 < steps.length ? 'Dalej' : 'Podsumowanie'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </>
      )}
    </div>,
    document.body
  );
};
