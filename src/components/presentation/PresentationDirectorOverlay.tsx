import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Film,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Video,
  VideoOff,
  X,
  Zap
} from 'lucide-react';
import type { ActiveTab, SettingsSection, UserAccount, UserProfile } from '../../types/index.ts';
import { presentationService, type PresentationStatusResponse } from '../../services/presentationService.ts';
import {
  detectSupportedRecordingFormat,
  isTabCaptureSupported,
  PresentationTabRecorder,
  type PresentationRecordingArtifact,
  type PresentationRecordingStatus
} from '../../services/presentationRecorder.ts';
import {
  PresentationAbortError,
  runFullCommercialShowcase,
  runShowcaseScene,
  SHOWCASE_SCENES,
  type ChoreographerVisualState,
  type PlaybackControlContext,
  type PresentationSceneId,
  type PresentationSpeed
} from '../../services/presentationChoreographer.ts';

type PlaybackLifecycleState = 'idle' | 'countdown' | 'running' | 'paused';
type SelectionTarget = 'full' | PresentationSceneId;

interface PresentationDirectorOverlayProps {
  account: UserAccount | null;
  authState: string;
  profile: UserProfile;
  activeTab: ActiveTab;
  onNavigateTab: (tab: ActiveTab) => void;
  onNewChat: () => void;
  onSetSidebarOpen: (open: boolean) => void;
  onRequestSettingsSection: (section: SettingsSection) => void;
  onRequestProfileTab: (tab: 'profile' | 'education' | 'interests_goals' | 'statistics') => void;
  onEnsureTutor3dMode: () => void;
}

const INITIAL_VISUAL_STATE: ChoreographerVisualState = {
  cursor: {
    visible: false,
    x: 640,
    y: 360,
    clicking: false
  },
  stageCard: null,
  activeSceneId: null,
  activeSceneNumber: 0,
  totalScenes: SHOWCASE_SCENES.length,
  stepDescription: '',
  error: null
};

export const PresentationDirectorOverlay: React.FC<PresentationDirectorOverlayProps> = ({
  account,
  authState,
  profile,
  onNavigateTab,
  onNewChat,
  onSetSidebarOpen,
  onRequestSettingsSection,
  onRequestProfileTab,
  onEnsureTutor3dMode
}) => {
  const [serverStatus, setServerStatus] = useState<PresentationStatusResponse>({
    success: false,
    enabled: false,
    authenticated: false,
    permitted: false,
    accountId: null
  });
  const [isPanelOpen, setIsPanelOpen] = useState(false);
  const [selection, setSelection] = useState<SelectionTarget>('full');
  const [lastStartedScene, setLastStartedScene] = useState<PresentationSceneId>('chat');
  const [speed, setSpeed] = useState<PresentationSpeed>('normal');
  const [playbackState, setPlaybackState] = useState<PlaybackLifecycleState>('idle');
  const [countdownNumber, setCountdownNumber] = useState<number | null>(null);
  const [visualState, setVisualState] = useState<ChoreographerVisualState>(INITIAL_VISUAL_STATE);
  const [completionBanner, setCompletionBanner] = useState<string | null>(null);

  const [recordingEnabled, setRecordingEnabled] = useState<boolean>(false);
  const [recordingStatus, setRecordingStatus] = useState<PresentationRecordingStatus>('idle');
  const [recordingMessage, setRecordingMessage] = useState<string | null>(null);
  const [lastArtifact, setLastArtifact] = useState<PresentationRecordingArtifact | null>(null);

  const supportedFormat = useMemo(() => detectSupportedRecordingFormat(), []);
  const tabCaptureAvailable = useMemo(() => isTabCaptureSupported(), []);

  const profileRef = useRef(profile);
  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  const speedRef = useRef<PresentationSpeed>(speed);
  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);

  const playbackStateRef = useRef<PlaybackLifecycleState>(playbackState);
  useEffect(() => {
    playbackStateRef.current = playbackState;
  }, [playbackState]);

  const visualRef = useRef<ChoreographerVisualState>(visualState);
  useEffect(() => {
    visualRef.current = visualState;
  }, [visualState]);

  const recorderRef = useRef<PresentationTabRecorder | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const pausedRef = useRef<boolean>(false);
  const resumeResolversRef = useRef<Array<() => void>>([]);
  const lastLaunchTargetRef = useRef<SelectionTarget>('full');
  const isLaunchingOrRunningRef = useRef<boolean>(false);
  const runTokenRef = useRef<number>(0);

  const getRecorder = useCallback(() => {
    if (!recorderRef.current) {
      recorderRef.current = new PresentationTabRecorder();
    }
    return recorderRef.current;
  }, []);

  const refreshStatus = useCallback(async (): Promise<PresentationStatusResponse> => {
    const next = await presentationService.getStatus();
    setServerStatus(next);
    if (!next.permitted) {
      setIsPanelOpen(false);
    }
    return next;
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [account?.id, authState, refreshStatus]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      recorderRef.current?.disposeAll();
    };
  }, []);

  const finalizeRecordingIfActive = useCallback(async () => {
    const rec = recorderRef.current;
    if (!rec) return;
    if (rec.isPrepared() && !rec.isActive()) {
      rec.disposeStreamOnly();
      setRecordingStatus('idle');
      setRecordingMessage(null);
      return;
    }
    if (!rec.isActive()) return;
    setRecordingStatus('finalizing');
    setRecordingMessage('Finalizowanie i eksport pliku wideo...');
    try {
      const artifact = await rec.stopAndDownload();
      setLastArtifact(artifact);
      setRecordingStatus('completed');
      const mb = (artifact.sizeBytes / (1024 * 1024)).toFixed(1);
      setRecordingMessage(`Pobrano: ${artifact.filename} (${mb} MB, ${artifact.mimeType})`);
    } catch (err: any) {
      setRecordingStatus('error');
      setRecordingMessage(err?.message || 'Błąd finalizacji nagrania.');
    }
  }, []);

  const stopPresentation = useCallback(
    async (options?: { reason?: string; error?: string; keepPanelClosed?: boolean }) => {
      runTokenRef.current += 1;
      isLaunchingOrRunningRef.current = false;
      pausedRef.current = false;
      const resolvers = resumeResolversRef.current.splice(0);
      resolvers.forEach((r) => r());

      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }

      setCountdownNumber(null);
      setPlaybackState('idle');
      setVisualState({
        ...INITIAL_VISUAL_STATE,
        error: options?.error || null,
        stepDescription: options?.reason || ''
      });
      if (options?.reason && !options?.error) {
        setCompletionBanner(options.reason);
      }

      await finalizeRecordingIfActive();

      if (!options?.keepPanelClosed) {
        setIsPanelOpen(true);
      }
    },
    [finalizeRecordingIfActive]
  );

  const togglePauseResume = useCallback(() => {
    const state = playbackStateRef.current;
    if (state !== 'running' && state !== 'paused') return;

    if (!pausedRef.current) {
      pausedRef.current = true;
      setPlaybackState('paused');
      recorderRef.current?.pause();
    } else {
      pausedRef.current = false;
      setPlaybackState('running');
      recorderRef.current?.resume();
      const resolvers = resumeResolversRef.current.splice(0);
      resolvers.forEach((r) => r());
    }
  }, []);

  const launchTarget = useCallback(
    async (target: SelectionTarget) => {
      if (isLaunchingOrRunningRef.current || playbackStateRef.current !== 'idle') return;
      isLaunchingOrRunningRef.current = true;
      const myToken = ++runTokenRef.current;

      const releaseLockIfCurrent = () => {
        if (runTokenRef.current === myToken) {
          isLaunchingOrRunningRef.current = false;
        }
      };

      const status = await refreshStatus();
      if (!status.permitted || runTokenRef.current !== myToken) {
        releaseLockIfCurrent();
        return;
      }

      const authRes = await presentationService.authorizeExecution(
        recordingEnabled ? 'recording' : 'playback'
      );
      if (!authRes.permitted || runTokenRef.current !== myToken) {
        if (runTokenRef.current === myToken) {
          setVisualState((prev) => ({
            ...prev,
            error: authRes.error || 'Tryb prezentacji został odrzucony przez serwer.'
          }));
        }
        releaseLockIfCurrent();
        return;
      }

      setCompletionBanner(null);
      setVisualState({
        ...INITIAL_VISUAL_STATE,
        error: null
      });
      lastLaunchTargetRef.current = target;
      if (target !== 'full') {
        setLastStartedScene(target);
      }

      // Prepare current-tab capture BEFORE countdown so share picker finishes before capture frames start
      let preparedFormatLabel: string | null = null;
      if (recordingEnabled) {
        setRecordingStatus('requesting');
        setRecordingMessage('Wybierz bieżącą kartę Kerykio Learn w oknie przeglądarki...');
        try {
          const rec = getRecorder();
          const fmt = await rec.prepareTabCapture(() => {
            void stopPresentation({
              error: 'Przechwytywanie karty zostało zatrzymane w przeglądarce.'
            });
          });
          preparedFormatLabel = fmt.label;
          setRecordingMessage(`Gotowe do nagrania (${fmt.label}) — odliczanie startowe...`);
        } catch (err: any) {
          setRecordingStatus('error');
          setRecordingMessage(err?.message || 'Nie udało się uruchomić nagrywania karty.');
          releaseLockIfCurrent();
          return;
        }
      }

      if (runTokenRef.current !== myToken) {
        releaseLockIfCurrent();
        return;
      }

      const controller = new AbortController();
      abortControllerRef.current = controller;
      pausedRef.current = false;
      resumeResolversRef.current = [];

      // Auto-hide Director Panel before countdown so recorded video starts completely clean
      setIsPanelOpen(false);
      setPlaybackState('countdown');

      for (const n of [3, 2, 1]) {
        if (controller.signal.aborted || runTokenRef.current !== myToken) {
          releaseLockIfCurrent();
          return;
        }
        setCountdownNumber(n);
        await new Promise((resolve) => window.setTimeout(resolve, 680));
      }
      if (controller.signal.aborted || runTokenRef.current !== myToken) {
        releaseLockIfCurrent();
        return;
      }

      setCountdownNumber(null);
      setPlaybackState('running');

      // Wait two animation frames so countdown overlay is completely gone before MediaRecorder starts
      await new Promise<void>((resolve) =>
        window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()))
      );
      if (controller.signal.aborted || runTokenRef.current !== myToken) {
        releaseLockIfCurrent();
        return;
      }

      if (recordingEnabled && preparedFormatLabel) {
        try {
          recorderRef.current?.beginRecording();
          setRecordingStatus('recording');
          setRecordingMessage(`Nagrywanie aktywne (${preparedFormatLabel}) — bez audio`);
        } catch (err: any) {
          setRecordingStatus('error');
          setRecordingMessage(err?.message || 'Nie udało się rozpocząć zapisu wideo.');
          await stopPresentation({
            error: err?.message || 'Nie udało się rozpocząć zapisu wideo.'
          });
          return;
        }
      }

      const ctx: PlaybackControlContext = {
        signal: controller.signal,
        isPaused: () => pausedRef.current,
        waitWhilePaused: () =>
          new Promise<void>((resolve) => {
            if (!pausedRef.current || controller.signal.aborted) {
              resolve();
              return;
            }
            resumeResolversRef.current.push(resolve);
          }),
        getSpeed: () => speedRef.current,
        updateVisual: (patch) => {
          if (runTokenRef.current !== myToken || controller.signal.aborted) return;
          setVisualState((prev) => {
            if (patch.activeSceneId) {
              setLastStartedScene(patch.activeSceneId);
            }
            return { ...prev, ...patch };
          });
        },
        callbacks: {
          navigateTab: onNavigateTab,
          startNewChat: onNewChat,
          setSidebarOpen: onSetSidebarOpen,
          requestSettingsSection: onRequestSettingsSection,
          requestProfileTab: onRequestProfileTab,
          ensureTutor3dMode: onEnsureTutor3dMode,
          getProfile: () => profileRef.current
        }
      };

      try {
        if (target === 'full') {
          await runFullCommercialShowcase(ctx);
        } else {
          await runShowcaseScene(target, ctx, { showChapterBanner: true });
        }
        if (!controller.signal.aborted && runTokenRef.current === myToken) {
          await stopPresentation({
            reason:
              target === 'full'
                ? 'Pełna prezentacja konkursowa została zakończona pomyślnie.'
                : `Scena „${SHOWCASE_SCENES.find((s) => s.id === target)?.shortLabel || target}” zakończona pomyślnie.`
          });
        }
      } catch (err: any) {
        if (err instanceof PresentationAbortError || controller.signal.aborted || runTokenRef.current !== myToken) {
          releaseLockIfCurrent();
          return;
        }
        await stopPresentation({
          error: err?.message || 'Przerwano prezentację z powodu błędu operacji rzeczywistej.'
        });
      }
    },
    [
      getRecorder,
      onEnsureTutor3dMode,
      onNavigateTab,
      onNewChat,
      onRequestProfileTab,
      onRequestSettingsSection,
      onSetSidebarOpen,
      recordingEnabled,
      refreshStatus,
      stopPresentation
    ]
  );

  const handleRestartCurrentScene = useCallback(async () => {
    const activeOrLast: PresentationSceneId =
      visualRef.current.activeSceneId ||
      (selection !== 'full' ? selection : lastStartedScene);
    if (playbackStateRef.current !== 'idle') {
      await stopPresentation({ keepPanelClosed: true });
    }
    setSelection(activeOrLast);
    await new Promise((resolve) => window.setTimeout(resolve, 120));
    await launchTarget(activeOrLast);
  }, [lastStartedScene, launchTarget, selection, stopPresentation]);

  // Global keyboard shortcuts:
  // - Ctrl+Shift+P: toggle Director Panel (suppressed inside editable inputs, no-op when disabled)
  // - Space: Pause / Resume during active presentation (even while Director Panel is hidden)
  // - Esc: Stop presentation and safely finalize active recording
  useEffect(() => {
    const isEditableElement = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      if (target.isContentEditable) return true;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      const keyLower = (event.key || '').toLowerCase();
      const activePlay = playbackStateRef.current;

      if (activePlay === 'countdown' || activePlay === 'running' || activePlay === 'paused') {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          void stopPresentation({ reason: 'Prezentacja zatrzymana klawiszem Esc.' });
          return;
        }
        if ((event.key === ' ' || event.code === 'Space') && activePlay !== 'countdown') {
          event.preventDefault();
          event.stopPropagation();
          togglePauseResume();
          return;
        }
      }

      if (event.ctrlKey && event.shiftKey && !event.altKey && !event.metaKey && keyLower === 'p') {
        if (isEditableElement(event.target) || isEditableElement(document.activeElement)) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        void refreshStatus().then((status) => {
          if (!status.permitted) return;
          setIsPanelOpen((prev) => !prev);
        });
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [refreshStatus, stopPresentation, togglePauseResume]);

  // Strict server-flag & authentication gate: expose nothing when disabled or unauthenticated
  if (!serverStatus.permitted) {
    return null;
  }

  const isRunningOrPaused = playbackState === 'running' || playbackState === 'paused';

  return createPortal(
    <>
      {/* 1. Virtual Liquid Glass Cursor Overlay */}
      {visualState.cursor.visible && isRunningOrPaused && (
        <div
          aria-hidden="true"
          data-presentation-cursor="active"
          className="fixed top-0 left-0 z-[10025] pointer-events-none select-none transition-transform duration-200 ease-out"
          style={{
            transform: `translate3d(${visualState.cursor.x}px, ${visualState.cursor.y}px, 0)`,
            willChange: 'transform'
          }}
        >
          <div className="relative -translate-x-1/2 -translate-y-1/2">
            {visualState.cursor.clicking && (
              <span
                key={visualState.cursor.clickPulseId ?? 'pulse'}
                className="absolute -inset-3 rounded-full border border-indigo-300/85 bg-indigo-400/25 animate-ping"
              />
            )}
            <div
              className={`w-6 h-6 rounded-full smoked-liquid-glass border border-white/65 shadow-[0_6px_22px_rgba(79,70,229,0.5)] flex items-center justify-center transition-transform duration-150 ${
                visualState.cursor.clicking ? 'scale-75 bg-indigo-500/55' : 'scale-100 bg-white/20'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-white shadow-sm" />
            </div>
            {visualState.cursor.label && (
              <span className="absolute left-5 top-4 px-2.5 py-0.5 rounded-full smoked-liquid-glass bg-slate-950/85 border border-white/20 text-[10px] font-semibold text-white whitespace-nowrap shadow-lg">
                {visualState.cursor.label}
              </span>
            )}
          </div>
        </div>
      )}

      {/* 2. Countdown Overlay (3 - 2 - 1, completes cleanly BEFORE capture starts) */}
      <AnimatePresence>
        {playbackState === 'countdown' && countdownNumber !== null && (
          <motion.div
            key="presentation-countdown"
            data-presentation-countdown="active"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-[10020] pointer-events-none flex items-center justify-center bg-slate-950/40 backdrop-blur-sm"
          >
            <motion.div
              key={countdownNumber}
              initial={{ opacity: 0.4, scale: 0.88 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
              className="w-36 h-36 rounded-full smoked-liquid-glass border border-white/25 bg-slate-950/80 shadow-2xl flex flex-col items-center justify-center gap-1"
            >
              <span className="text-[10px] font-bold uppercase tracking-[0.22em] text-indigo-300">
                Start za
              </span>
              <span className="text-6xl font-bold text-white tabular-nums">{countdownNumber}</span>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 3. Cinematic Opening / Chapter / Closing Liquid Glass Card (Smooth AnimatePresence) */}
      <AnimatePresence mode="wait">
        {visualState.stageCard && isRunningOrPaused && (
          <motion.div
            key={visualState.stageCard.id}
            data-presentation-stage-card={visualState.stageCard.kind}
            data-presentation-stage-card-id={visualState.stageCard.id}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{
              duration: visualState.stageCard.kind === 'chapter' ? 0.24 : 0.42,
              ease: [0.22, 1, 0.36, 1]
            }}
            style={{ willChange: 'opacity' }}
            className={
              visualState.stageCard.kind === 'chapter'
                ? 'fixed top-5 left-0 right-0 z-[10018] pointer-events-none flex justify-center px-4'
                : 'fixed inset-0 z-[10018] pointer-events-none flex items-center justify-center p-6 bg-slate-950/88 backdrop-blur-2xl'
            }
          >
            {visualState.stageCard.kind !== 'chapter' ? (
              <motion.div
                initial={{ opacity: 0, y: 18, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -12, scale: 0.985 }}
                transition={{ duration: 0.46, ease: [0.22, 1, 0.36, 1] }}
                style={{ willChange: 'transform, opacity' }}
                className="relative max-w-2xl w-full rounded-[2.25rem] smoked-liquid-glass border border-white/20 bg-slate-950/78 p-8 sm:p-11 text-center shadow-[0_32px_96px_rgba(0,0,0,0.68)] overflow-hidden space-y-5"
              >
                {/* Ambient radial Liquid Glass light aura */}
                <motion.div
                  aria-hidden="true"
                  initial={{ opacity: 0.35, scale: 0.9 }}
                  animate={{ opacity: 0.72, scale: 1.06 }}
                  transition={{ duration: 2.2, ease: 'easeOut' }}
                  className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[26rem] h-[16rem] rounded-full bg-indigo-500/20 blur-3xl"
                />

                {/* Authentic Kerykio Learn Brand Identity */}
                <motion.div
                  initial={{ opacity: 0, scale: 0.82 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.45, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
                  className="relative mx-auto w-16 h-16 sm:w-20 sm:h-20 rounded-2xl smoked-liquid-glass border border-white/30 bg-white/10 p-1.5 shadow-[0_12px_36px_rgba(79,70,229,0.45)] flex items-center justify-center"
                >
                  <img
                    src="/kerykio-logo.png"
                    alt="Kerykio Learn"
                    className="w-full h-full rounded-xl object-cover"
                  />
                </motion.div>

                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.38, delay: 0.14 }}
                  className="space-y-3 relative"
                >
                  <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-indigo-500/18 border border-indigo-400/35 text-[11px] font-semibold uppercase tracking-widest text-indigo-200">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-300" />
                    <span>{visualState.stageCard.eyebrow}</span>
                  </div>
                  <h2 className="text-3xl sm:text-5xl font-bold tracking-tight text-white leading-tight">
                    {visualState.stageCard.title}
                  </h2>
                  <p className="text-sm sm:text-base text-slate-200/95 leading-relaxed max-w-xl mx-auto">
                    {visualState.stageCard.subtitle}
                  </p>
                </motion.div>

                <div className="w-36 h-[2px] mx-auto rounded-full bg-white/10 overflow-hidden">
                  <motion.div
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{ duration: 1.9, delay: 0.18, ease: [0.22, 1, 0.36, 1] }}
                    className="h-full origin-left bg-gradient-to-r from-indigo-400 via-cyan-300 to-purple-400"
                  />
                </div>

                {visualState.stageCard.badge && (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.35, delay: 0.24 }}
                  >
                    <span className="inline-block px-4 py-1 rounded-full smoked-liquid-glass border border-white/15 text-xs font-medium text-slate-300">
                      {visualState.stageCard.badge}
                    </span>
                  </motion.div>
                )}
              </motion.div>
            ) : (
              <motion.div
                initial={{ opacity: 0, y: -14, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -10, scale: 0.98 }}
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                style={{ willChange: 'transform, opacity' }}
                className="max-w-xl w-full rounded-3xl smoked-liquid-glass border border-white/25 bg-slate-950/82 backdrop-blur-2xl px-6 py-4 text-center shadow-[0_20px_54px_rgba(0,0,0,0.55)] space-y-1.5"
              >
                <div className="flex items-center justify-center gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-indigo-500/20 border border-indigo-400/35 text-[10px] font-bold uppercase tracking-widest text-indigo-200">
                    <img
                      src="/kerykio-logo.png"
                      alt=""
                      className="w-3 h-3 rounded-sm object-cover"
                    />
                    <span>{visualState.stageCard.eyebrow}</span>
                  </span>
                  {visualState.stageCard.badge && (
                    <span className="inline-block px-2.5 py-0.5 rounded-full smoked-liquid-glass border border-white/15 text-[10px] font-medium text-indigo-200">
                      {visualState.stageCard.badge}
                    </span>
                  )}
                </div>
                <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white leading-snug">
                  {visualState.stageCard.title}
                </h2>
                <p className="text-xs text-slate-200/90 leading-snug max-w-lg mx-auto">
                  {visualState.stageCard.subtitle}
                </p>
              </motion.div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* 4. Floating Liquid Glass Director Panel (Auto-hidden during clean capture) */}
      {isPanelOpen && (
        <div
          role="dialog"
          aria-modal="false"
          aria-label="Panel Reżysera Prezentacji Kerykio Learn"
          data-presentation-director="open"
          className="fixed bottom-4 right-4 z-[10030] w-[calc(100vw-2rem)] max-w-lg rounded-3xl smoked-liquid-glass bg-slate-950/90 backdrop-blur-[28px] border border-white/20 shadow-[0_24px_70px_rgba(0,0,0,0.65)] p-5 space-y-4 text-slate-100 max-h-[88vh] overflow-y-auto"
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-0.5">
              <div className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-indigo-300">
                <Film className="w-3.5 h-3.5" />
                <span>Tryb Prezentacji i Nagrania • Ctrl+Shift+P</span>
              </div>
              <h3 className="text-base font-bold text-white">Kerykio Learn — Director Panel</h3>
            </div>
            <button
              type="button"
              onClick={() => setIsPanelOpen(false)}
              className="w-8 h-8 rounded-full smoked-liquid-glass border border-white/15 flex items-center justify-center text-slate-300 hover:text-white cursor-pointer"
              title="Zamknij panel reżysera"
              aria-label="Zamknij panel reżysera"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Alerts: honest errors or completion */}
          {visualState.error && (
            <div
              role="alert"
              className="p-3 rounded-2xl bg-rose-500/15 border border-rose-400/40 text-xs text-rose-100 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
              <span>{visualState.error}</span>
            </div>
          )}
          {completionBanner && !visualState.error && (
            <div className="p-3 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 text-xs text-emerald-100 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
              <span>{completionBanner}</span>
            </div>
          )}

          {/* Presentation Selection: Full Showcase & 6 Individual Scenes */}
          <div className="space-y-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
              Wybór prezentacji
            </span>
            <button
              type="button"
              disabled={playbackState !== 'idle'}
              onClick={() => setSelection('full')}
              data-presentation-select="full"
              className={`w-full text-left p-3.5 rounded-2xl border transition-all cursor-pointer disabled:opacity-50 ${
                selection === 'full'
                  ? 'bg-indigo-500/20 border-indigo-400/60 text-white shadow-md'
                  : 'smoked-liquid-glass border-white/12 text-slate-200 hover:border-white/25'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-indigo-300" />
                  <span>Full Commercial Showcase (Pełna prezentacja 4–5 min)</span>
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/10 text-indigo-200 font-semibold">
                  ~4:20 min
                </span>
              </div>
              <p className="text-[11px] text-slate-300 mt-1">
                Otwarcie marki + Sceny 1–6 (4 momenty WOW) + finał Kerykio Learn.
              </p>
            </button>

            <div className="grid grid-cols-2 gap-2">
              {SHOWCASE_SCENES.map((scene) => {
                const isSelected = selection === scene.id;
                return (
                  <button
                    key={scene.id}
                    type="button"
                    disabled={playbackState !== 'idle'}
                    onClick={() => setSelection(scene.id)}
                    data-presentation-select={scene.id}
                    className={`text-left p-2.5 rounded-2xl border transition-all cursor-pointer disabled:opacity-50 ${
                      isSelected
                        ? 'bg-indigo-500/20 border-indigo-400/60 text-white'
                        : 'smoked-liquid-glass border-white/10 text-slate-300 hover:text-white hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-[11px] font-bold">
                      <span>
                        {scene.number}. {scene.shortLabel}
                      </span>
                      <span className="text-[10px] font-normal text-slate-400">
                        {scene.targetDurationLabel}
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-400 line-clamp-1 mt-0.5">{scene.subtitle}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Speed & Playback Controls */}
          <div className="space-y-2.5 pt-1 border-t border-white/10">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Prędkość odtwarzania
              </span>
              <div className="inline-flex items-center gap-1 p-1 rounded-full smoked-liquid-glass border border-white/15">
                <button
                  type="button"
                  onClick={() => setSpeed('normal')}
                  data-presentation-speed="normal"
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold transition-all cursor-pointer ${
                    speed === 'normal'
                      ? 'bg-indigo-500/40 text-white border border-indigo-300/40'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Normal Speed
                </button>
                <button
                  type="button"
                  onClick={() => setSpeed('fast')}
                  data-presentation-speed="fast"
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1 transition-all cursor-pointer ${
                    speed === 'fast'
                      ? 'bg-amber-500/35 text-white border border-amber-300/40'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Zap className="w-3 h-3" />
                  <span>Fast Commercial</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={playbackState !== 'idle'}
                onClick={() => void launchTarget(selection)}
                data-presentation-action="start"
                className="flex-1 min-w-[120px] px-4 py-2.5 rounded-full bg-indigo-600/85 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-bold flex items-center justify-center gap-1.5 border border-indigo-400/50 shadow-lg cursor-pointer transition-all"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Start</span>
              </button>

              <button
                type="button"
                disabled={playbackState !== 'running'}
                onClick={togglePauseResume}
                data-presentation-action="pause"
                className="px-3.5 py-2.5 rounded-full smoked-liquid-glass border border-white/15 disabled:opacity-40 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                title="Pauza (Spacja)"
              >
                <Pause className="w-3.5 h-3.5" />
                <span>Pauza</span>
              </button>

              <button
                type="button"
                disabled={playbackState !== 'paused'}
                onClick={togglePauseResume}
                data-presentation-action="resume"
                className="px-3.5 py-2.5 rounded-full smoked-liquid-glass border border-white/15 disabled:opacity-40 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                title="Wznów (Spacja)"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Wznów</span>
              </button>

              <button
                type="button"
                disabled={playbackState === 'idle'}
                onClick={() => void stopPresentation({ reason: 'Prezentacja zatrzymana.' })}
                data-presentation-action="stop"
                className="px-3.5 py-2.5 rounded-full bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/40 disabled:opacity-40 text-rose-100 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                title="Stop (Esc)"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Stop</span>
              </button>

              <button
                type="button"
                onClick={() => void handleRestartCurrentScene()}
                data-presentation-action="restart-scene"
                className="w-full px-3.5 py-2 rounded-full smoked-liquid-glass border border-white/15 hover:border-indigo-400/45 text-xs font-semibold text-slate-200 hover:text-white flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>
                  Restartuj bieżącą scenę (
                  {SHOWCASE_SCENES.find(
                    (s) =>
                      s.id ===
                      (visualState.activeSceneId || (selection !== 'full' ? selection : lastStartedScene))
                  )?.shortLabel || 'Czat AI'}
                  )
                </span>
              </button>
            </div>

            <p className="text-[10px] text-slate-400 text-center">
              Panel automatycznie chowa się podczas odtwarzania •{' '}
              <strong className="text-slate-200">Spacja</strong>: Pauza / Wznów •{' '}
              <strong className="text-slate-200">Esc</strong>: Stop i eksport nagrania
            </p>
          </div>

          {/* Optional Built-In Tab Recording Section */}
          <div className="space-y-2.5 pt-2 border-t border-white/10">
            <div className="flex items-center justify-between gap-2">
              <div className="space-y-0.5">
                <span className="text-xs font-bold text-white flex items-center gap-1.5">
                  {recordingEnabled ? (
                    <Video className="w-3.5 h-3.5 text-emerald-300" />
                  ) : (
                    <VideoOff className="w-3.5 h-3.5 text-slate-400" />
                  )}
                  <span>Wbudowane nagrywanie karty (MediaRecorder)</span>
                </span>
                <p className="text-[10px] text-slate-400">
                  {tabCaptureAvailable
                    ? supportedFormat
                      ? `Wykryty format: ${supportedFormat.label} (bez audio — zgodne z OBS po wyłączeniu)`
                      : 'Brak obsługiwanego kodeka MediaRecorder w tej przeglądarce.'
                    : 'MediaRecorder / getDisplayMedia niedostępne — użyj OBS.'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={recordingEnabled}
                aria-label="Włącz lub wyłącz wbudowane nagrywanie karty"
                disabled={playbackState !== 'idle' || !tabCaptureAvailable || !supportedFormat}
                onClick={() => setRecordingEnabled((v) => !v)}
                data-presentation-recording-toggle="true"
                className={`px-3 py-1.5 rounded-full text-[11px] font-bold border transition-all cursor-pointer disabled:opacity-40 ${
                  recordingEnabled
                    ? 'bg-emerald-500/25 border-emerald-400/50 text-emerald-200'
                    : 'smoked-liquid-glass border-white/15 text-slate-300'
                }`}
              >
                {recordingEnabled ? 'Włączone' : 'Wyłączone (OBS)'}
              </button>
            </div>

            {recordingMessage && (
              <div
                data-presentation-recording-status={recordingStatus}
                className="px-3 py-2 rounded-2xl smoked-liquid-glass border border-white/12 text-[11px] text-slate-200 flex items-center justify-between gap-2"
              >
                <span className="truncate">{recordingMessage}</span>
                {lastArtifact && recordingStatus === 'completed' && (
                  <button
                    type="button"
                    onClick={() => recorderRef.current?.redownloadLast()}
                    className="px-2.5 py-1 rounded-full bg-indigo-500/30 hover:bg-indigo-500/50 text-white text-[10px] font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>Pobierz ponownie</span>
                  </button>
                )}
              </div>
            )}

            {recordingEnabled && (
              <button
                type="button"
                disabled={recordingStatus !== 'recording' && recordingStatus !== 'paused'}
                onClick={() => void finalizeRecordingIfActive()}
                data-presentation-action="finish-recording"
                className="w-full px-3.5 py-2 rounded-full smoked-liquid-glass border border-emerald-400/35 disabled:opacity-40 text-xs font-semibold text-emerald-200 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Zakończ i pobierz nagranie</span>
              </button>
            )}
          </div>
        </div>
      )}
    </>,
    document.body
  );
};
