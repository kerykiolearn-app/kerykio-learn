import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import {
  UserProfile,
  UserSettings,
  TechDiagnosis,
  TechDiagnosisCause,
  TechHypothesisDeepening,
  TechStepDeepening,
  Attachment,
  CommonProblemItem,
  CommonProblemsResponse,
  SupportContextFields
} from '../../types';
import { aiService } from '../../services/aiService';
import { networkService } from '../../services/networkService';
import { triggerSuccessConfetti } from '../../utils/confetti';
import { SidebarMenuButton } from '../common/SidebarMenuButton';
import { tGender } from '../../utils/grammarUtils';
import { navigationHistory } from '../../services/navigationHistory';
import { buildSupportSubRoute, parseSupportSubRoute } from '../../utils/moduleRoutes';
import { useScrollHistoryRestoration } from '../../hooks/useScrollHistoryRestoration';
import {
  Wrench,
  Sparkles,
  Paperclip,
  X,
  AlertTriangle,
  ShieldCheck,
  CheckCircle2,
  RotateCcw,
  Info,
  ShieldAlert,
  WifiOff,
  Loader2,
  Laptop,
  Smartphone,
  Cpu,
  Wifi,
  Cloud,
  Terminal,
  MapPin,
  ChevronDown,
  ChevronUp,
  Activity,
  ArrowLeft,
  ArrowRight,
  SkipForward,
  Menu,
  History,
  Trash2,
  HelpCircle,
  Globe,
  Code2,
  Check,
  Compass,
  Layers,
  Copy,
  MessageSquare,
  AlertCircle,
  HardDrive,
  Shield,
  Lock,
  Printer,
  AppWindow,
  Monitor,
  Search,
  BookOpen,
  SlidersHorizontal,
  FileText,
  ExternalLink,
  Pencil,
  Calendar,
  Clock,
  Bookmark,
  BookmarkCheck,
  Share2,
  FileDown,
  Link2
} from 'lucide-react';
import { motion, AnimatePresence, MotionConfig, useReducedMotion } from 'framer-motion';
import { useMotionPreferences } from '../../utils/motionPreferences';
import { CleanQuestionMarkBtn, AnimatedTrashIcon } from '../common/AnimatedNavIcons';
import { GlassHelpOverlay, GlassHelpTileItem } from '../common/GlassHelpOverlay';
import { TypewriterTitle } from '../layout/Sidebar';
import { backgroundTaskService, PersistentSupportHistoryItem } from '../../services/backgroundTaskService';
import { PersonalizationLockCard } from '../common/PersonalizationLockCard';
import { isNonPersonalizedMode, isProfilePersonalized } from '../../services/modeIsolation';
import { soundEffects } from '../../utils/soundEffects';
import {
  ERROR_LIBRARY_CATEGORIES,
  ERROR_LIBRARY_ENTRIES,
  ErrorLibraryEntry,
  TechIconName,
  TechLibraryCategoryId,
  buildCuratedCommonProblemsResponse
} from '../../constants/techSupportLibrary';
import {
  EVIDENCE_STRENGTH_LABELS,
  MAX_SUPPORT_ATTACHMENTS,
  SUPPORT_FILE_INPUT_ACCEPT,
  analyzeDiagnosticInputQuality,
  buildDiagnosticDisplayTitle,
  detectNonActionableInputReason,
  formatBytesCompact,
  hasAnyDiagnosticInput,
  normalizeEvidenceStrength,
  sanitizeSupportContextFields
} from '../../utils/supportInputValidation';
import { prepareSupportAttachmentFromFile } from '../../utils/supportBrowserFileReader';
import {
  buildDiagnosticAnimationPlan,
  type DiagnosticCategoryIconKey
} from '../../utils/supportDiagnosticStages';
import {
  REPAIR_STEP_STATUS_META,
  applyProcedureTransitionToDiagnosis,
  computeProcedureProgressStats,
  getCauseProcedureKey,
  resolveStepExplicitStatus,
  resolveStepsForHypothesis,
  type ProcedureStepAction
} from '../../utils/supportProcedureState';
import {
  getHypothesisDeepenKey,
  getStepDeepenKeyForStep
} from '../../utils/supportDeepeningHelpers';
import {
  collectVerifiedReportSources,
  formatSupportHistoryDateAndTime,
  getSupportCategoryLabel,
  getSupportHypothesisSummary,
  resolveSupportDisplayTitle,
  summarizeReportStepFeedback
} from '../../utils/supportReportHelpers';
import {
  buildSupportChatHandoffPayload,
  downloadSupportReportAsMarkdown,
  isDiagnosisInNotebook,
  saveDiagnosisToNotebook
} from '../../utils/supportExportUtils';

export interface SupportChatHandoffPayload {
  diagnosticId?: string;
  shortTitle: string;
  visibleQuestion: string;
  conversationTitleHint: string;
  hiddenFallbackInstruction?: string;
  diagnosis: TechDiagnosis;
}

interface SupportViewProps {
  settings: UserSettings;
  profile?: UserProfile;
  isPersonalized?: boolean;
  onOpenSidebar: () => void;
  isSidebarOpen: boolean;
  isMobile: boolean;
  onAddXP?: (amount: number) => void;
  onOpenPersonalization?: () => void;
  onContinueInChat?: (payload: string | SupportChatHandoffPayload) => void;
}

const SUPPORT_ICON_MAP: Record<TechIconName, React.ElementType> = {
  Laptop,
  Smartphone,
  Cpu,
  HardDrive,
  Wifi,
  Globe,
  Cloud,
  Shield,
  Lock,
  Printer,
  Terminal,
  Code2,
  Layers,
  Wrench,
  AlertTriangle,
  AppWindow,
  Monitor
};

const DIAGNOSTIC_STAGE_ICON_MAP: Record<DiagnosticCategoryIconKey, React.ElementType> = {
  ...SUPPORT_ICON_MAP,
  FileText
};

const DEFAULT_STAGE_MESSAGE = 'Przegląd opisu objawów i identyfikacja głównego obszaru problemu...';
const SUPPORT_HISTORY_INITIAL_COUNT = 10;
const SUPPORT_HISTORY_LOAD_MORE_STEP = 10;

/** Ikony akcji kroku naprawczego z płynną animacją wektorową przy najechaniu (hover) */
const StepDeepenAiHoverIcon: React.FC<{ isHovered: boolean; reducedMotion: boolean | null }> = ({
  isHovered,
  reducedMotion
}) => (
  <motion.svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="w-4 h-4 block"
    style={{ overflow: 'visible' }}
    animate={
      reducedMotion
        ? undefined
        : isHovered
          ? { rotate: [0, -14, 10, 0], scale: [1, 1.14, 1.04] }
          : { rotate: 0, scale: 1 }
    }
    transition={{ duration: 0.48, ease: [0.16, 1, 0.3, 1] }}
  >
    <motion.path
      d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"
      animate={
        reducedMotion
          ? undefined
          : { pathLength: isHovered ? [0.2, 1] : 1 }
      }
      transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
    />
    <motion.path
      d="M20 3v4M22 5h-4M4 17v2M5 18H3"
      animate={
        reducedMotion
          ? undefined
          : isHovered
            ? { opacity: [0.35, 1, 0.8, 1], scale: [0.85, 1.25, 1] }
            : { opacity: 0.9, scale: 1 }
      }
      transition={{ duration: 0.45, ease: 'easeOut' }}
    />
  </motion.svg>
);

const StepHelpedHoverIcon: React.FC<{ isHovered: boolean; isActive?: boolean; reducedMotion: boolean | null }> = ({
  isHovered,
  isActive = false,
  reducedMotion
}) => (
  <motion.svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.1"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="w-4 h-4 block"
    style={{ overflow: 'visible' }}
    animate={
      reducedMotion
        ? undefined
        : isHovered || isActive
          ? { scale: isHovered ? [1, 1.12, 1.03] : 1.04 }
          : { scale: 1 }
    }
    transition={{ duration: 0.38, ease: [0.16, 1, 0.3, 1] }}
  >
    <motion.circle
      cx="12"
      cy="12"
      r="9.5"
      animate={
        reducedMotion
          ? undefined
          : { pathLength: isHovered ? [0.55, 1] : 1 }
      }
      transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
    />
    <motion.path
      key={isActive ? 'checked-active' : 'checked-idle'}
      d="m8.5 12.5 2.4 2.4 4.8-5.1"
      initial={reducedMotion ? { pathLength: 1 } : { pathLength: isActive ? 0 : 1 }}
      animate={
        reducedMotion
          ? undefined
          : { pathLength: isHovered ? [0, 1] : 1, opacity: isHovered ? [0.4, 1] : 1 }
      }
      transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
    />
  </motion.svg>
);

const StepProblemHoverIcon: React.FC<{ isHovered: boolean; isActive?: boolean; reducedMotion: boolean | null }> = ({
  isHovered,
  isActive = false,
  reducedMotion
}) => (
  <motion.svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.1"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="w-4 h-4 block"
    style={{ overflow: 'visible' }}
    animate={
      reducedMotion
        ? undefined
        : isHovered
          ? { rotate: [0, -12, 12, -8, 6, 0], scale: [1, 1.1, 1] }
          : isActive
            ? { rotate: 0, scale: 1.04 }
            : { rotate: 0, scale: 1 }
    }
    transition={{ duration: 0.46, ease: 'easeInOut' }}
  >
    <circle cx="12" cy="12" r="9.5" />
    <motion.path
      key={isActive ? 'problem-active' : 'problem-idle'}
      d="M12 7.5v5"
      initial={reducedMotion ? { pathLength: 1 } : { pathLength: isActive ? 0 : 1 }}
      animate={
        reducedMotion
          ? undefined
          : { pathLength: isHovered ? [0, 1] : 1 }
      }
      transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
    />
    <motion.circle
      cx="12"
      cy="16.2"
      r="0.95"
      fill="currentColor"
      stroke="none"
      animate={
        reducedMotion
          ? undefined
          : isHovered
            ? { scale: [0.7, 1.35, 1] }
            : { scale: 1 }
      }
      transition={{ duration: 0.35, ease: 'easeOut' }}
    />
  </motion.svg>
);

/** Okrągły ptaszek rysujący się wektorowo przy oznaczeniu diagnozy jako rozwiązanej (Stage 8) */
const AnimatedHistoryCheckmark: React.FC<{
  checked: boolean;
  isHovered: boolean;
  reducedMotion: boolean | null;
}> = ({ checked, isHovered, reducedMotion }) => (
  <motion.svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.1"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="w-4 h-4 block shrink-0"
    style={{ overflow: 'visible' }}
  >
    <motion.circle
      cx="12"
      cy="12"
      r="9.5"
      animate={
        reducedMotion
          ? undefined
          : { pathLength: isHovered ? [0.45, 1] : 1 }
      }
      transition={{ duration: 0.38, ease: [0.16, 1, 0.3, 1] }}
    />
    <motion.path
      key={checked ? 'history-checked' : 'history-open'}
      d="m8.2 12.4 2.5 2.5 5.1-5.4"
      initial={reducedMotion ? { pathLength: 1 } : { pathLength: checked ? 0 : 1 }}
      animate={
        reducedMotion
          ? undefined
          : { pathLength: isHovered || checked ? [0, 1] : 0.85, opacity: checked || isHovered ? 1 : 0.7 }
      }
      transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
    />
  </motion.svg>
);

/** Animowana strzałka wektorowa dla przycisku Czytaj raport (Stage 8) */
const AnimatedReadReportArrow: React.FC<{
  isHovered: boolean;
  reducedMotion: boolean | null;
}> = ({ isHovered, reducedMotion }) => (
  <motion.svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.1"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="w-3.5 h-3.5 block shrink-0"
    style={{ overflow: 'visible' }}
    animate={
      reducedMotion
        ? undefined
        : isHovered
          ? { x: [0, 3, 1.5] }
          : { x: 0 }
    }
    transition={{ duration: 0.34, ease: [0.16, 1, 0.3, 1] }}
  >
    <motion.path
      d="M5 12h14"
      animate={reducedMotion ? undefined : { pathLength: isHovered ? [0.35, 1] : 1 }}
      transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
    />
    <motion.path
      d="m13 6 6 6-6 6"
      animate={reducedMotion ? undefined : { pathLength: isHovered ? [0.2, 1] : 1 }}
      transition={{ duration: 0.36, ease: [0.16, 1, 0.3, 1] }}
    />
  </motion.svg>
);

/** Subtelna animacja rysowania konturu SVG dla zakładki Diagnoza (hover + focus, bez skalowania i przesuwania) (Stage 10) */
const AnimatedDiagnosticDrawIcon: React.FC<{
  isHighlighted: boolean;
  reducedMotion: boolean | null;
}> = ({ isHighlighted, reducedMotion }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="w-3.5 h-3.5 block"
    aria-hidden="true"
  >
    <motion.path
      d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"
      initial={false}
      animate={
        reducedMotion
          ? { pathLength: 1, opacity: 1 }
          : {
              pathLength: isHighlighted ? [0.08, 1] : 1,
              opacity: isHighlighted ? [0.45, 1] : 1
            }
      }
      transition={{ duration: 0.52, ease: [0.16, 1, 0.3, 1] }}
    />
  </svg>
);

/** Subtelna animacja rysowania konturu SVG dla zakładki Historia (hover + focus, bez skalowania i przesuwania) (Stage 10) */
const AnimatedHistoryDrawIcon: React.FC<{
  isHighlighted: boolean;
  reducedMotion: boolean | null;
}> = ({ isHighlighted, reducedMotion }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="w-3.5 h-3.5 block"
    aria-hidden="true"
  >
    <motion.path
      d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"
      initial={false}
      animate={
        reducedMotion
          ? { pathLength: 1, opacity: 1 }
          : {
              pathLength: isHighlighted ? [0.15, 1] : 1,
              opacity: isHighlighted ? [0.5, 1] : 1
            }
      }
      transition={{ duration: 0.48, ease: [0.16, 1, 0.3, 1] }}
    />
    <motion.path
      d="M3 3v5h5"
      initial={false}
      animate={
        reducedMotion
          ? { pathLength: 1, opacity: 1 }
          : {
              pathLength: isHighlighted ? [0, 1] : 1,
              opacity: isHighlighted ? [0.4, 1] : 1
            }
      }
      transition={{ duration: 0.4, delay: isHighlighted ? 0.05 : 0, ease: [0.16, 1, 0.3, 1] }}
    />
    <motion.path
      d="M12 7v5l4 2"
      initial={false}
      animate={
        reducedMotion
          ? { pathLength: 1, opacity: 1 }
          : {
              pathLength: isHighlighted ? [0, 1] : 1,
              opacity: isHighlighted ? [0.45, 1] : 1
            }
      }
      transition={{ duration: 0.38, delay: isHighlighted ? 0.09 : 0, ease: [0.16, 1, 0.3, 1] }}
    />
  </svg>
);

/** Unikalna ikona otwierania czystej Nowej diagnozy (arkusz zgłoszenia z narożnym znakiem „+”, odrębna od Sparkles) (Stage 10) */
const NewDiagnosisHoverIcon: React.FC<{
  isHighlighted: boolean;
  reducedMotion: boolean | null;
}> = ({ isHighlighted, reducedMotion }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.95"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="w-4 h-4 block"
    aria-hidden="true"
  >
    <motion.path
      d="M13 4H7.4A2.4 2.4 0 0 0 5 6.4v11.2A2.4 2.4 0 0 0 7.4 20h9.2a2.4 2.4 0 0 0 2.4-2.4V10.5"
      initial={false}
      animate={
        reducedMotion
          ? { pathLength: 1, opacity: 1 }
          : {
              pathLength: isHighlighted ? [0.22, 1] : 1,
              opacity: isHighlighted ? [0.5, 1] : 1
            }
      }
      transition={{ duration: 0.46, ease: [0.16, 1, 0.3, 1] }}
    />
    <motion.path
      d="M8.5 11.5h4.8"
      initial={false}
      animate={
        reducedMotion
          ? { pathLength: 1, opacity: 1 }
          : { pathLength: isHighlighted ? [0, 1] : 1 }
      }
      transition={{ duration: 0.36, delay: isHighlighted ? 0.06 : 0, ease: [0.16, 1, 0.3, 1] }}
    />
    <motion.path
      d="M8.5 15.2h6.8"
      initial={false}
      animate={
        reducedMotion
          ? { pathLength: 1, opacity: 1 }
          : { pathLength: isHighlighted ? [0, 1] : 1 }
      }
      transition={{ duration: 0.38, delay: isHighlighted ? 0.1 : 0, ease: [0.16, 1, 0.3, 1] }}
    />
    <motion.path
      d="M17.5 2.75v5"
      initial={false}
      animate={
        reducedMotion
          ? { pathLength: 1, opacity: 1 }
          : { pathLength: isHighlighted ? [0, 1] : 1 }
      }
      transition={{ duration: 0.34, delay: isHighlighted ? 0.08 : 0, ease: [0.16, 1, 0.3, 1] }}
    />
    <motion.path
      d="M15 5.25h5"
      initial={false}
      animate={
        reducedMotion
          ? { pathLength: 1, opacity: 1 }
          : { pathLength: isHighlighted ? [0, 1] : 1 }
      }
      transition={{ duration: 0.34, delay: isHighlighted ? 0.12 : 0, ease: [0.16, 1, 0.3, 1] }}
    />
  </svg>
);

/** Zwarty okrągły przycisk Nowej diagnozy bez stałej etykiety tekstowej, z dymkiem na hover/focus (Stage 10) */
const NewDiagnosisCircleButton: React.FC<{
  onClick: () => void;
  size?: 'sm' | 'md';
  tooltipPlacement?: 'bottom' | 'top';
  className?: string;
}> = ({ onClick, size = 'sm', tooltipPlacement = 'bottom', className = '' }) => {
  const prefersReducedMotion = useReducedMotion();
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const isPointerDownRef = useRef(false);
  const isHighlighted = isHovered || isFocused;
  const tooltipId = React.useId();
  const sizeClass = size === 'md' ? 'w-9 h-9' : 'w-8 h-8 sm:w-9 sm:h-9';

  return (
    <div className={`relative inline-flex items-center justify-center shrink-0 ${className}`}>
      <button
        type="button"
        onPointerDown={() => {
          isPointerDownRef.current = true;
        }}
        onClick={(e) => {
          isPointerDownRef.current = false;
          setIsHovered(false);
          setIsFocused(false);
          e.currentTarget.blur();
          onClick();
        }}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => {
          isPointerDownRef.current = false;
          setIsHovered(false);
        }}
        onFocus={(e) => {
          const isKeyboardFocus =
            !isPointerDownRef.current &&
            (typeof e.currentTarget.matches !== 'function' || e.currentTarget.matches(':focus-visible'));
          isPointerDownRef.current = false;
          if (isKeyboardFocus) {
            setIsFocused(true);
          }
        }}
        onBlur={() => {
          isPointerDownRef.current = false;
          setIsFocused(false);
        }}
        aria-label="Nowa diagnoza"
        aria-describedby={isHighlighted ? tooltipId : undefined}
        className={`${sizeClass} rounded-full smoked-liquid-glass liquid-glass-grounded backdrop-blur-2xl border flex items-center justify-center cursor-pointer select-none transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/75 ${
          isHighlighted
            ? 'bg-cyan-500/20 text-white border-cyan-300/60 shadow-[0_8px_22px_rgba(6,182,212,0.22),inset_0_1px_1.5px_rgba(255,255,255,0.26)]'
            : 'bg-white/[0.07] text-cyan-200 hover:text-white border-white/15 hover:border-cyan-400/45 shadow-[0_8px_20px_rgba(0,0,0,0.28),inset_0_1px_1px_rgba(255,255,255,0.2)]'
        }`}
      >
        <NewDiagnosisHoverIcon isHighlighted={isHighlighted} reducedMotion={prefersReducedMotion} />
      </button>
      {isHighlighted && (
        <div
          id={tooltipId}
          role="tooltip"
          className={`pointer-events-none absolute z-50 px-2.5 py-1 rounded-full smoked-liquid-glass liquid-glass-grounded bg-slate-900/95 border border-cyan-400/35 text-[10.5px] font-medium text-cyan-100 whitespace-nowrap shadow-xl ${
            tooltipPlacement === 'top'
              ? 'bottom-full mb-2 right-0 sm:right-auto sm:left-1/2 sm:-translate-x-1/2'
              : 'top-full mt-2 right-0'
          }`}
        >
          Nowa diagnoza
        </div>
      )}
    </div>
  );
};

export const SupportView: React.FC<SupportViewProps> = ({
  settings: _settings,
  profile,
  isPersonalized,
  onOpenSidebar,
  isSidebarOpen: _isSidebarOpen,
  isMobile: _isMobile,
  onAddXP,
  onOpenPersonalization,
  onContinueInChat
}) => {
  const isLockedByMode = isPersonalized === false || !isProfilePersonalized(profile) || isNonPersonalizedMode();
  const { deletedMotion, reducedMotion } = useMotionPreferences();
  const prefersReducedMotion = Boolean(useReducedMotion()) || deletedMotion || reducedMotion;
  const fadeInClass = prefersReducedMotion ? '' : 'animate-fadeIn';
  const spinClass = prefersReducedMotion ? '' : 'animate-spin';
  const initialTask = isLockedByMode
    ? {
        status: 'idle' as const,
        progress: 0,
        telemetryMessage: DEFAULT_STAGE_MESSAGE,
        deviceIndex: 0,
        query: '',
        diagnosis: null
      }
    : backgroundTaskService.getSupportTask();
  const [issueQuery, setIssueQuery] = useState(initialTask.query || '');
  const [selectedAttachments, setSelectedAttachments] = useState<Attachment[]>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [isProcessingAttachment, setIsProcessingAttachment] = useState(false);
  const [isDraggingAttachment, setIsDraggingAttachment] = useState(false);
  const [formValidationError, setFormValidationError] = useState<string | null>(null);
  const [showOptionalDetails, setShowOptionalDetails] = useState(false);
  const [contextFields, setContextFields] = useState<SupportContextFields>({
    expectedBehavior: '',
    startedWhen: '',
    deviceOrOs: '',
    errorCodeOrMessage: '',
    attemptedActions: ''
  });
  const [isDiagnosing, setIsDiagnosing] = useState(initialTask.status === 'running');
  const [progressPercent, setProgressPercent] = useState(initialTask.progress);
  const [telemetryMessage, setTelemetryMessage] = useState(initialTask.telemetryMessage || DEFAULT_STAGE_MESSAGE);
  const initialSupportNavSnap = navigationHistory.peekCurrentOrLocationSnapshot('support');
  const initialSupportNav =
    initialSupportNavSnap.tab === 'support' && initialSupportNavSnap.subRoute
      ? parseSupportSubRoute(initialSupportNavSnap.subRoute)
      : null;

  const initialRestoredDiagnosis: TechDiagnosis | null = (() => {
    if (initialSupportNav?.diagnosisId) {
      const diagId = initialSupportNav.diagnosisId;
      if (initialTask.diagnosis && (initialTask.diagnosis.diagnosticId === diagId || initialTask.diagnosis.id === diagId)) {
        return initialTask.diagnosis;
      }
      if (!isLockedByMode) {
        const fromHist = backgroundTaskService.getSupportHistory().find(
          (item) => item.id === diagId || item.diagnosis?.diagnosticId === diagId || item.diagnosis?.id === diagId
        );
        if (fromHist?.diagnosis) return fromHist.diagnosis;
      }
      return null;
    }
    return initialSupportNav ? null : initialTask.diagnosis;
  })();

  const [activeDeviceIndex, setActiveDeviceIndex] = useState(initialTask.deviceIndex || 0);
  const [diagnosisResult, setDiagnosisResult] = useState<TechDiagnosis | null>(initialRestoredDiagnosis);
  const [isOnline, setIsOnline] = useState(networkService.isOnline());

  const [supportTab, setSupportTab] = useState<'diagnose' | 'history'>(
    initialSupportNav?.supportTab || 'diagnose'
  );
  const [hoveredSupportTab, setHoveredSupportTab] = useState<'diagnose' | 'history' | null>(null);
  const [focusedSupportTab, setFocusedSupportTab] = useState<'diagnose' | 'history' | null>(null);
  const [supportHistory, setSupportHistory] = useState<PersistentSupportHistoryItem[]>(() =>
    isLockedByMode ? [] : backgroundTaskService.getSupportHistory()
  );
  const [visibleSupportHistoryCount, setVisibleSupportHistoryCount] = useState(SUPPORT_HISTORY_INITIAL_COUNT);
  const visibleSupportHistory = useMemo(
    () => supportHistory.slice(0, visibleSupportHistoryCount),
    [supportHistory, visibleSupportHistoryCount]
  );
  const remainingSupportHistory = Math.max(0, supportHistory.length - visibleSupportHistory.length);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const helpDropdownRef = useRef<HTMLDivElement>(null);

  // Panel Problemów z sieci i Biblioteki błędów (zwinięte kapsułki z przezroczystym overlayem)
  const [commonProblemsData, setCommonProblemsData] = useState<CommonProblemsResponse>(() =>
    buildCuratedCommonProblemsResponse(false)
  );
  const [expandedDiscoverySection, setExpandedDiscoverySection] = useState<'web' | 'library' | null>(
    initialSupportNav?.expandedDiscoverySection || null
  );
  const [commonVisibleCount, setCommonVisibleCount] = useState(4);

  // Biblioteka błędów (filtry popularnych kategorii + progresywne odkrywanie co 4 kafelki)
  const [libraryCategoryFilter, setLibraryCategoryFilter] = useState<TechLibraryCategoryId>(() =>
    initialSupportNavSnap.tab === 'support' &&
    typeof initialSupportNavSnap.nestedState?.libraryCategoryFilter === 'string'
      ? (initialSupportNavSnap.nestedState.libraryCategoryFilter as TechLibraryCategoryId)
      : 'all'
  );
  const [librarySearchQuery, setLibrarySearchQuery] = useState(() =>
    initialSupportNavSnap.tab === 'support' &&
    typeof initialSupportNavSnap.nestedState?.librarySearchQuery === 'string'
      ? initialSupportNavSnap.nestedState.librarySearchQuery
      : ''
  );
  const [libraryVisibleCount, setLibraryVisibleCount] = useState(4);
  const [selectedLibraryTopic, setSelectedLibraryTopic] = useState<{ id: string; title: string; errorCode?: string } | null>(() => {
    if (!initialSupportNav?.selectedLibraryTopicId) return null;
    const matched = ERROR_LIBRARY_ENTRIES.find((e) => e.id === initialSupportNav.selectedLibraryTopicId);
    return matched ? { id: matched.id, title: matched.title, errorCode: matched.errorCode } : null;
  });

  // Przechowywanie pogłębionych analiz hipotez (Poziom 1) i kroków (Poziom 2) z niezależnymi stanami błędów i ładowania
  const [deepenedHypotheses, setDeepenedHypotheses] = useState<Record<string, TechHypothesisDeepening>>({});
  const [deepeningHypothesisLoading, setDeepeningHypothesisLoading] = useState<Record<string, boolean>>({});
  const [expandedDeepHypotheses, setExpandedDeepHypotheses] = useState<Record<string, boolean>>({});
  const [deepenHypothesisErrors, setDeepenHypothesisErrors] = useState<Record<string, { message: string; retryable: boolean }>>({});

  const [deepenedSteps, setDeepenedSteps] = useState<Record<string, string>>({});
  const [deepenedStepDetails, setDeepenedStepDetails] = useState<Record<string, TechStepDeepening>>({});
  const [deepeningStepLoading, setDeepeningStepLoading] = useState<Record<string, boolean>>({});
  const [expandedDeepSteps, setExpandedDeepSteps] = useState<Record<string, boolean>>({});
  const [deepenStepErrors, setDeepenStepErrors] = useState<Record<string, { message: string; retryable: boolean }>>({});
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<{ mode: 'all' } | { mode: 'single'; item: PersistentSupportHistoryItem } | null>(null);
  const [diagnosisError, setDiagnosisError] = useState<string | null>(null);
  const [diagnosisErrorRetryable, setDiagnosisErrorRetryable] = useState(true);
  // Stan kopiowania komendy terminala
  const [copiedCommandStep, setCopiedCommandStep] = useState<number | null>(null);

  // Ponowna weryfikacja przyczyn z AI (Priorytet 11.3 & Etap 5)
  const [isReevaluatingCauses, setIsReevaluatingCauses] = useState(false);
  const [showReevaluateInput, setShowReevaluateInput] = useState(false);
  const [reevaluateUserNotes, setReevaluateUserNotes] = useState('');
  const [showReevaluationsHistory, setShowReevaluationsHistory] = useState(false);
  const [reevaluationError, setReevaluationError] = useState<string | null>(null);
  const [reevaluationErrorRetryable, setReevaluationErrorRetryable] = useState(true);

  // Feedback do procedur naprawczych i alternatywne kroki (Priorytet 11.7 & Stage 7)
  const [stepFeedbackNotes, setStepFeedbackNotes] = useState<Record<number, string>>({});
  const [activeFeedbackStepForm, setActiveFeedbackStepForm] = useState<number | null>(null);
  const [alternativeLoadingStep, setAlternativeLoadingStep] = useState<Record<number, boolean>>({});
  const [alternativeFixErrors, setAlternativeFixErrors] = useState<Record<number, string>>({});
  const [stepFeedbackSyncErrors, setStepFeedbackSyncErrors] = useState<Record<string, { message: string; retryable: boolean }>>({});
  const [hoveredStepAction, setHoveredStepAction] = useState<'deepen' | 'helped' | 'failed' | null>(null);

  // Stage 8 — Edytowalne tytuły diagnoz, hover animacje kart Historii i płynna edycja w raporcie
  const [editingHistoryId, setEditingHistoryId] = useState<string | null>(null);
  const [editingHistoryTitle, setEditingHistoryTitle] = useState('');
  const [editingReportTitle, setEditingReportTitle] = useState(false);
  const [reportTitleDraft, setReportTitleDraft] = useState('');
  const [renameHistoryAnim, setRenameHistoryAnim] = useState<{ id: string; from: string } | null>(null);
  const [hoveredReadReportId, setHoveredReadReportId] = useState<string | null>(null);
  const [hoveredResolveId, setHoveredResolveId] = useState<string | null>(null);

  // Stage 9 — Pływający dolny pasek akcji: Zapis z deduplikacją, bezpieczne udostępnianie z reokacją, czysty eksport .md
  const [savedReportIds, setSavedReportIds] = useState<Set<string>>(() => new Set());
  const [sharePanelOpen, setSharePanelOpen] = useState(false);
  const [shareConsentContext, setShareConsentContext] = useState(false);
  const [shareConsentAttachments, setShareConsentAttachments] = useState(false);
  const [activeShareInfo, setActiveShareInfo] = useState<{
    shareId: string;
    shareUrl: string;
    includeContext: boolean;
    includeAttachments: boolean;
  } | null>(null);
  const [isSharingReport, setIsSharingReport] = useState(false);
  const [isRevokingShare, setIsRevokingShare] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const [dockToast, setDockToast] = useState<{ message: string; tone: 'success' | 'info' } | null>(null);
  const dockToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const mainContainerRef = useRef<HTMLElement | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);
  const lastWebRefreshRef = useRef<number>(0);
  const searchSignalTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const liveAssessmentRef = useRef<{ signature: string; actionable: boolean; reason: string | null } | null>(null);
  const isValidatingSubmitRef = useRef(false);
  const inFlightDeepenHypothesesRef = useRef<Set<string>>(new Set());
  const inFlightDeepenStepsRef = useRef<Set<string>>(new Set());
  const diagnosisErrorRetryableRef = useRef(diagnosisErrorRetryable);
  diagnosisErrorRetryableRef.current = diagnosisErrorRetryable;

  const currentInputSignature = useMemo(() => {
    const cleanCtx = sanitizeSupportContextFields(contextFields);
    return JSON.stringify({
      q: issueQuery.trim(),
      c: cleanCtx || null,
      a: selectedAttachments.length
    });
  }, [issueQuery, contextFields, selectedAttachments.length]);

  // Pobieranie bieżących wątków z sieci i automatyczne odświeżanie w tle (bez przycisku ręcznego)
  const loadCommonProblems = useCallback(async (forceRefresh = false) => {
    try {
      const res = await aiService.getCommonSupportProblems(forceRefresh);
      setCommonProblemsData(res);
      lastWebRefreshRef.current = Date.now();
    } catch {}
  }, []);

  useEffect(() => {
    loadCommonProblems(false);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadCommonProblems(true);
      }
    }, 120_000);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastWebRefreshRef.current >= 90_000) {
        loadCommonProblems(true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [loadCommonProblems]);

  // Ciągła analiza w tle podczas pisania — bez wyświetlania powiadomień o błędzie przed kliknięciem „Utwórz diagnozę problemu”
  useEffect(() => {
    if (diagnosisResult || isDiagnosing || isProcessingAttachment) return;

    const cleanCtx = sanitizeSupportContextFields(contextFields);
    if (!hasAnyDiagnosticInput(issueQuery, cleanCtx, selectedAttachments.length)) {
      liveAssessmentRef.current = null;
      setDiagnosisError((prev) => (prev && !diagnosisErrorRetryableRef.current ? null : prev));
      return;
    }

    // Podczas wpisywania usuń ewentualne poprzednie powiadomienie walidacyjne, nie wyskakuj z nowym przy pauzach
    setDiagnosisError((prev) => (prev && !diagnosisErrorRetryableRef.current ? null : prev));

    const localQuality = analyzeDiagnosticInputQuality(issueQuery, cleanCtx, selectedAttachments.length);
    if (!localQuality.isValid && localQuality.reason) {
      liveAssessmentRef.current = {
        signature: currentInputSignature,
        actionable: false,
        reason: localQuality.reason
      };
      return;
    }

    liveAssessmentRef.current = null;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await aiService.validateDiagnosticInput(issueQuery, {
          contextFields: cleanCtx,
          attachmentsCount: selectedAttachments.length,
          signal: controller.signal
        });
        if (controller.signal.aborted) return;
        liveAssessmentRef.current = {
          signature: currentInputSignature,
          actionable: res.actionable,
          reason: res.reason
        };
      } catch {
        // Ignoruj przerwane zapytania podczas dalszego pisania
      }
    }, localQuality.liveDebounceMs);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    issueQuery,
    contextFields,
    selectedAttachments.length,
    currentInputSignature,
    diagnosisResult,
    isDiagnosing,
    isProcessingAttachment
  ]);

  // Obsługa zamykania rozwiniętej listy oraz modala usuwania klawiszem Escape (panel '?' zarządza GlassHelpOverlay)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExpandedDiscoverySection(null);
        setConfirmDeleteTarget(null);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Wspólny klucz pogłębienia kroku z ochroną przed kolizją między różnymi hipotezami
  const getStepDeepenKey = useCallback(
    (diagId: string, step: { stepId?: string; stepNumber: number }) =>
      getStepDeepenKeyForStep(diagId, step),
    []
  );

  // Inicjalizacja pogłębionych hipotez i kroków ze stanu wczytanej diagnozy (Poziom 1 & Poziom 2)
  useEffect(() => {
    if (!diagnosisResult) return;
    const diagId = diagnosisResult.diagnosticId || diagnosisResult.id;
    const nextDeepened: Record<string, string> = {};
    const nextStepDetails: Record<string, TechStepDeepening> = {};
    const nextHypotheses: Record<string, TechHypothesisDeepening> = {};

    (diagnosisResult.safeSteps || []).forEach((s) => {
      const k = getStepDeepenKey(diagnosisResult.id, s);
      if (s.deepenedExplanation) nextDeepened[k] = s.deepenedExplanation;
      if (s.deepenedDetails) nextStepDetails[k] = s.deepenedDetails;
    });
    (diagnosisResult.possibleCauses || []).forEach((c, idx) => {
      if (c.deepenedAnalysis) {
        nextHypotheses[getHypothesisDeepenKey(diagId, c, idx)] = c.deepenedAnalysis;
      }
      (c.steps || []).forEach((s) => {
        const k = getStepDeepenKey(diagnosisResult.id, s);
        if (s.deepenedExplanation) nextDeepened[k] = s.deepenedExplanation;
        if (s.deepenedDetails) nextStepDetails[k] = s.deepenedDetails;
      });
    });

    if (Object.keys(nextDeepened).length > 0) {
      setDeepenedSteps((prev) => ({ ...prev, ...nextDeepened }));
    }
    if (Object.keys(nextStepDetails).length > 0) {
      setDeepenedStepDetails((prev) => ({ ...prev, ...nextStepDetails }));
    }
    if (Object.keys(nextHypotheses).length > 0) {
      setDeepenedHypotheses((prev) => ({ ...prev, ...nextHypotheses }));
    }
  }, [diagnosisResult, getStepDeepenKey]);

  useEffect(() => {
    const syncWithBg = () => {
      if (isLockedByMode) {
        setSupportHistory([]);
        return;
      }
      const task = backgroundTaskService.getSupportTask();
      if (task.status === 'running') {
        setIsDiagnosing(true);
        setProgressPercent(task.progress);
        if (task.telemetryMessage) setTelemetryMessage(task.telemetryMessage);
        setActiveDeviceIndex(task.deviceIndex || 0);
        if (task.query && !issueQuery) setIssueQuery(task.query);
      } else if (task.status === 'completed' && task.diagnosis) {
        setIsDiagnosing(false);
        setProgressPercent(100);
        setDiagnosisResult(task.diagnosis);
        if (task.query && !issueQuery) setIssueQuery(task.query);
      }
      setSupportHistory(backgroundTaskService.getSupportHistory());
    };

    syncWithBg();
    const unsubBg = backgroundTaskService.subscribe(syncWithBg);
    const unsubNet = networkService.subscribe((online) => setIsOnline(online));
    return () => {
      unsubBg();
      unsubNet();
    };
  }, [isLockedByMode]);

  const sessionDiagnosesCacheRef = useRef<Map<string, TechDiagnosis>>(new Map());
  if (diagnosisResult) {
    const key = diagnosisResult.diagnosticId || diagnosisResult.id || 'active';
    sessionDiagnosesCacheRef.current.set(key, diagnosisResult);
  }
  const lastAppliedSupportSigRef = useRef<string | null>(null);
  const hasSyncedSupportInitialRef = useRef(false);
  const prevSupportSubRouteRef = useRef<string | null | undefined>(undefined);

  useScrollHistoryRestoration(mainContainerRef, 'support', {
    routeKey: `${supportTab}|${diagnosisResult?.diagnosticId || diagnosisResult?.id || ''}|${selectedLibraryTopic?.id || ''}|${expandedDiscoverySection || ''}`,
    resetOnPush: (snap, prev) =>
      !snap.subRoute?.startsWith('discover/') && snap.subRoute !== prev?.subRoute
  });

  // Zapis zagnieżdżonych widoków Wsparcia Technicznego do historii przeglądarki (Stage 2, 4 & 7)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (navigationHistory.isApplyingExternalNavigation()) return;
    const diagId = diagnosisResult ? diagnosisResult.diagnosticId || diagnosisResult.id || 'active' : null;
    const subRoute = buildSupportSubRoute({
      supportTab,
      diagnosisId: diagId,
      selectedLibraryTopicId: selectedLibraryTopic?.id || null,
      expandedDiscoverySection
    });
    const currentSig = `${subRoute ?? ''}|${libraryCategoryFilter}|${librarySearchQuery}`;
    if (lastAppliedSupportSigRef.current !== null) {
      const expected = lastAppliedSupportSigRef.current;
      lastAppliedSupportSigRef.current = null;
      if (currentSig === expected) {
        prevSupportSubRouteRef.current = subRoute;
        return;
      }
    }
    const subRouteChanged = prevSupportSubRouteRef.current !== subRoute;
    prevSupportSubRouteRef.current = subRoute;
    // Zmiany filtrów/wyszukiwania biblioteki aktualizują bieżący wpis ('replace') bez tworzenia nadmiarowych kroków historii
    const mode = !hasSyncedSupportInitialRef.current || !subRouteChanged ? 'replace' : 'push';
    hasSyncedSupportInitialRef.current = true;
    navigationHistory.syncModuleRoute(
      'support',
      {
        subRoute,
        nestedState: {
          supportTab,
          diagnosisId: diagId,
          libraryTopicId: selectedLibraryTopic?.id || null,
          expandedDiscoverySection,
          ...(libraryCategoryFilter !== 'all' ? { libraryCategoryFilter } : {}),
          ...(librarySearchQuery.trim() ? { librarySearchQuery } : {})
        }
      },
      mode
    );
  }, [
    supportTab,
    diagnosisResult,
    selectedLibraryTopic,
    expandedDiscoverySection,
    libraryCategoryFilter,
    librarySearchQuery
  ]);

  // Odtwarzanie nawigacji SupportView przy Browser Back / Forward / hashchange
  useEffect(() => {
    return navigationHistory.subscribe((snap, meta) => {
      if (snap.tab !== 'support') return;
      if (meta.source !== 'popstate' && meta.source !== 'hashchange' && meta.source !== 'init') return;

      const parsed = parseSupportSubRoute(snap.subRoute);
      let nextDiag: TechDiagnosis | null = null;
      let repairedMissing = false;

      if (parsed.diagnosisId) {
        const currentHist = isLockedByMode ? [] : backgroundTaskService.getSupportHistory();
        const fromHist = currentHist.find(
          (item) =>
            item.id === parsed.diagnosisId ||
            item.diagnosis?.diagnosticId === parsed.diagnosisId ||
            item.diagnosis?.id === parsed.diagnosisId
        );
        if (fromHist?.diagnosis) {
          nextDiag = fromHist.diagnosis;
        } else {
          const fromCache = sessionDiagnosesCacheRef.current.get(parsed.diagnosisId);
          if (fromCache && (isLockedByMode || currentHist.length === 0 || currentHist.some((h) => h.diagnosis?.diagnosticId === parsed.diagnosisId || h.diagnosis?.id === parsed.diagnosisId))) {
            nextDiag = fromCache;
          } else {
            repairedMissing = true;
          }
        }
      }

      const targetSupportTab = repairedMissing && !isLockedByMode ? 'history' : parsed.supportTab;
      const matchedTopic = parsed.selectedLibraryTopicId
        ? ERROR_LIBRARY_ENTRIES.find((e) => e.id === parsed.selectedLibraryTopicId)
        : undefined;
      if (parsed.selectedLibraryTopicId && !matchedTopic) {
        repairedMissing = true;
      }
      const targetTopic = matchedTopic
        ? { id: matchedTopic.id, title: matchedTopic.title, errorCode: matchedTopic.errorCode }
        : null;
      const targetExpanded =
        parsed.selectedLibraryTopicId && !matchedTopic ? 'library' : parsed.expandedDiscoverySection;
      const nextFilter =
        typeof snap.nestedState?.libraryCategoryFilter === 'string'
          ? (snap.nestedState.libraryCategoryFilter as TechLibraryCategoryId)
          : 'all';
      const nextQuery =
        typeof snap.nestedState?.librarySearchQuery === 'string' ? snap.nestedState.librarySearchQuery : '';
      const targetDiagId = nextDiag ? nextDiag.diagnosticId || nextDiag.id || 'active' : null;
      const targetSubRoute = buildSupportSubRoute({
        supportTab: targetSupportTab,
        diagnosisId: targetDiagId,
        selectedLibraryTopicId: targetTopic?.id || null,
        expandedDiscoverySection: targetExpanded
      });

      prevSupportSubRouteRef.current = targetSubRoute;
      lastAppliedSupportSigRef.current = `${targetSubRoute ?? ''}|${nextFilter}|${nextQuery}`;
      setSupportTab(targetSupportTab);
      setDiagnosisResult(nextDiag);
      setExpandedDiscoverySection(targetExpanded);
      setLibraryCategoryFilter(nextFilter);
      setLibrarySearchQuery(nextQuery);
      setSelectedLibraryTopic(targetTopic);

      if (repairedMissing) {
        const repairedSubRoute = parsed.selectedLibraryTopicId
          ? 'discover/library'
          : isLockedByMode
          ? null
          : 'history';
        navigationHistory.replaceView({
          tab: 'support',
          subRoute: repairedSubRoute
        });
      }
    });
  }, [isLockedByMode]);

  const processIncomingFiles = useCallback(async (files: File[], fallbackName?: string) => {
    if (!files || files.length === 0) return;
    setAttachmentError(null);
    setFormValidationError(null);
    setIsProcessingAttachment(true);

    try {
      const processedValid: Attachment[] = [];
      const errors: string[] = [];

      for (const file of files) {
        const res = await prepareSupportAttachmentFromFile(file, fallbackName);
        if (res.error) {
          errors.push(res.error);
        } else if (res.attachment) {
          processedValid.push(res.attachment);
        }
      }

      if (processedValid.length > 0) {
        let skippedForLimit = false;
        setSelectedAttachments((prev) => {
          const remaining = Math.max(0, MAX_SUPPORT_ATTACHMENTS - prev.length);
          if (processedValid.length > remaining) {
            skippedForLimit = true;
          }
          if (remaining === 0) return prev;
          return [...prev, ...processedValid.slice(0, remaining)];
        });
        soundEffects.play('pop');
        if (skippedForLimit) {
          errors.push(`Maksymalna liczba załączników to ${MAX_SUPPORT_ATTACHMENTS} w jednej diagnozie.`);
        }
      }

      if (errors.length > 0) {
        setAttachmentError(errors[0]);
      }
    } finally {
      setIsProcessingAttachment(false);
    }
  }, []);

  // Obsługa wklejania treści ze schowka (Ctrl+V) — obrazy i pliki logów ze schowka
  const handleSupportPaste = (e: React.ClipboardEvent | ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.kind === 'file') {
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      void processIncomingFiles(files, `Wklejony_zrzut_${new Date().toLocaleTimeString('pl-PL').replace(/:/g, '-')}.png`);
    }
  };

  // Globalny nasłuchiwacz Ctrl+V dla zrzutów ekranu i plików w obrębie SupportView
  useEffect(() => {
    const handleGlobalPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const pastedFiles: File[] = [];
      for (let i = 0; i < items.length; i++) {
        if (items[i].kind === 'file') {
          const file = items[i].getAsFile();
          if (file) pastedFiles.push(file);
        }
      }
      if (pastedFiles.length > 0) {
        e.preventDefault();
        void processIncomingFiles(pastedFiles, `Wklejony_zrzut_${new Date().toLocaleTimeString('pl-PL').replace(/:/g, '-')}.png`);
      }
    };
    window.addEventListener('paste', handleGlobalPaste);
    return () => window.removeEventListener('paste', handleGlobalPaste);
  }, [processIncomingFiles]);

  // Rejestracja zanonimizowanego sygnału wyszukiwania w Bibliotece błędów (debounced, bez PII)
  useEffect(() => {
    const trimmed = librarySearchQuery.trim();
    if (searchSignalTimerRef.current) {
      clearTimeout(searchSignalTimerRef.current);
    }
    if (trimmed.length >= 3 && !isLockedByMode) {
      searchSignalTimerRef.current = setTimeout(() => {
        aiService.recordSupportSignal({
          queryText: trimmed,
          categoryId: libraryCategoryFilter !== 'all' ? libraryCategoryFilter : undefined,
          kind: 'search'
        });
      }, 900);
    }
    return () => {
      if (searchSignalTimerRef.current) clearTimeout(searchSignalTimerRef.current);
    };
  }, [librarySearchQuery, libraryCategoryFilter, isLockedByMode]);

  // Filtrowanie Biblioteki błędów według kategorii oraz wyszukiwania tekstowego
  const filteredLibraryEntries = useMemo(() => {
    const search = librarySearchQuery.trim().toLowerCase();
    return ERROR_LIBRARY_ENTRIES.filter((entry) => {
      if (libraryCategoryFilter !== 'all' && entry.category !== libraryCategoryFilter) {
        return false;
      }
      if (!search) return true;
      const haystack = [
        entry.title,
        entry.categoryLabel,
        entry.whereItOccurs,
        entry.shortExplanation,
        entry.errorCode || '',
        ...entry.symptoms,
        ...entry.keywords
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(search);
    });
  }, [libraryCategoryFilter, librarySearchQuery]);

  // Przekazanie wybranego problemu z kapsułek do pola opisu poniżej oraz zamknięcie listy bez auto-uruchamiania
  const handleSelectProblemForDiagnosis = (entry: Pick<ErrorLibraryEntry | CommonProblemItem, 'id' | 'category' | 'title' | 'suggestedQuery' | 'errorCode'>) => {
    soundEffects.play('click');
    setSelectedLibraryTopic({
      id: entry.id,
      title: entry.title,
      errorCode: entry.errorCode
    });
    setIssueQuery(entry.suggestedQuery);
    if (entry.errorCode) {
      setContextFields((prev) => ({
        ...prev,
        errorCodeOrMessage: prev.errorCodeOrMessage || entry.errorCode
      }));
    }
    setFormValidationError(null);
    setExpandedDiscoverySection(null);
    if (!isLockedByMode) {
      aiService.recordSupportSignal({
        topicId: entry.id,
        categoryId: entry.category,
        kind: 'select'
      });
    }
    setTimeout(() => {
      if (mainContainerRef.current && formRef.current) {
        const container = mainContainerRef.current;
        const target = formRef.current;
        const containerRect = container.getBoundingClientRect();
        const targetRect = target.getBoundingClientRect();
        const relativeTop = targetRect.top - containerRect.top + container.scrollTop;
        container.scrollTo({ top: Math.max(0, relativeTop - 70), behavior: 'smooth' });
      }
      const textarea = document.getElementById('issueInput') as HTMLTextAreaElement | null;
      textarea?.focus({ preventScroll: true });
    }, 60);
  };

  const filledContextCount = useMemo(
    () => Object.values(contextFields).filter((val) => typeof val === 'string' && val.trim().length > 0).length,
    [contextFields]
  );

  const handleDiagnose = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isDiagnosing || isProcessingAttachment || isValidatingSubmitRef.current) return;

    const cleanContext = sanitizeSupportContextFields(contextFields);
    if (!hasAnyDiagnosticInput(issueQuery, cleanContext, selectedAttachments.length)) {
      return;
    }

    isValidatingSubmitRef.current = true;
    let nonActionableReason: string | null = null;
    try {
      nonActionableReason = detectNonActionableInputReason(issueQuery, cleanContext, selectedAttachments.length);
      if (!nonActionableReason) {
        const cached = liveAssessmentRef.current;
        if (cached && cached.signature === currentInputSignature) {
          if (!cached.actionable && cached.reason) {
            nonActionableReason = cached.reason;
          }
        } else {
          const aiCheck = await aiService.validateDiagnosticInput(issueQuery, {
            contextFields: cleanContext,
            attachmentsCount: selectedAttachments.length
          });
          liveAssessmentRef.current = {
            signature: currentInputSignature,
            actionable: aiCheck.actionable,
            reason: aiCheck.reason
          };
          if (!aiCheck.actionable && aiCheck.reason) {
            nonActionableReason = aiCheck.reason;
          }
        }
      }
    } finally {
      isValidatingSubmitRef.current = false;
    }

    if (nonActionableReason) {
      setDiagnosisErrorRetryable(false);
      setDiagnosisError(nonActionableReason);
      mainContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    setFormValidationError(null);
    setDiagnosisErrorRetryable(true);
    const displayTitle = buildDiagnosticDisplayTitle(
      issueQuery,
      cleanContext,
      selectedAttachments.map((att) => att.name)
    );

    const animationPlan = buildDiagnosticAnimationPlan(issueQuery, cleanContext, selectedAttachments);
    const stages = animationPlan.stages;
    let stageCursor = 0;

    soundEffects.playProcessStart();
    setIsDiagnosing(true);
    setProgressPercent(stages[0].progress);
    setTelemetryMessage(stages[0].message);
    setActiveDeviceIndex(stages[0].tileIndex);
    setDiagnosisError(null);
    if (!isLockedByMode) {
      backgroundTaskService.startSupportTask(displayTitle);
      backgroundTaskService.updateSupportProgress(stages[0].progress, stages[0].message, stages[0].tileIndex);
    }

    const progressInterval = window.setInterval(() => {
      stageCursor = Math.min(stageCursor + 1, stages.length - 1);
      const nextStage = stages[stageCursor];
      setTelemetryMessage(nextStage.message);
      setActiveDeviceIndex(nextStage.tileIndex);
      setProgressPercent(nextStage.progress);
      if (!isLockedByMode) {
        backgroundTaskService.updateSupportProgress(nextStage.progress, nextStage.message, nextStage.tileIndex);
      }
    }, 650);

    try {
      const res = await aiService.getDiagnosis(issueQuery.trim(), isLockedByMode ? undefined : profile, {
        contextFields: cleanContext,
        attachments: selectedAttachments
      });
      window.clearInterval(progressInterval);

      setProgressPercent(96);
      setTelemetryMessage('Porządkowanie hipotez i bezpiecznych kroków w raporcie...');
      if (!isLockedByMode) {
        backgroundTaskService.updateSupportProgress(96, 'Porządkowanie hipotez i bezpiecznych kroków w raporcie...', 4);
      }
      await new Promise((r) => setTimeout(r, 180));

      setProgressPercent(100);
      setTelemetryMessage('100% — Analiza zakończona, otwieram raport diagnostyczny!');
      if (!isLockedByMode) {
        backgroundTaskService.updateSupportProgress(100, '100% — Analiza zakończona, otwieram raport diagnostyczny!', 4);
      }
      await new Promise((r) => setTimeout(r, 260));

      setDiagnosisResult(res);
      if (!isLockedByMode) {
        backgroundTaskService.completeSupportTask(res);
        onAddXP?.(20);
      }
      soundEffects.playStageComplete();
      triggerSuccessConfetti();
    } catch (err: any) {
      window.clearInterval(progressInterval);
      console.error('Błąd diagnozy technicznej:', err);
      const errMsg = err?.message || 'Nie udało się uzyskać diagnozy technicznej. Sprawdź połączenie i spróbuj ponownie.';
      const isNonRetryable = Boolean(err?.nonRetryable);
      setDiagnosisErrorRetryable(!isNonRetryable);
      setDiagnosisError(errMsg);
      mainContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      if (!isLockedByMode) {
        if (isNonRetryable) {
          backgroundTaskService.resetSupportTask();
        } else {
          backgroundTaskService.failSupportTask(errMsg);
        }
      }
    } finally {
      setIsDiagnosing(false);
    }
  };

  const handleCopyCommand = async (command: string, stepNumber: number) => {
    try {
      await navigator.clipboard.writeText(command);
      setCopiedCommandStep(stepNumber);
      soundEffects.play('click');
      setTimeout(() => setCopiedCommandStep(null), 2500);
    } catch {
      console.warn('Nie udało się skopiować komendy do schowka');
    }
  };

  const showDockToast = useCallback((message: string, tone: 'success' | 'info' = 'success') => {
    setDockToast({ message, tone });
    if (dockToastTimerRef.current) {
      clearTimeout(dockToastTimerRef.current);
    }
    dockToastTimerRef.current = setTimeout(() => {
      setDockToast(null);
    }, 3400);
  }, []);

  // Hydratacja stanu aktywnego linku udostępniania przy otwarciu raportu (Stage 9)
  useEffect(() => {
    const canonicalId = diagnosisResult?.diagnosticId || diagnosisResult?.id;
    setSharePanelOpen(false);
    setShareError(null);
    setShareConsentContext(false);
    setShareConsentAttachments(false);
    if (isLockedByMode || !canonicalId || !canonicalId.startsWith('diag_')) {
      setActiveShareInfo(null);
      return;
    }
    let cancelled = false;
    void aiService.getActiveSupportShare(canonicalId).then((res) => {
      if (cancelled) return;
      if (res) {
        setActiveShareInfo(res);
        setShareConsentContext(res.includeContext);
        setShareConsentAttachments(res.includeAttachments);
      } else {
        setActiveShareInfo(null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [diagnosisResult?.diagnosticId, diagnosisResult?.id]);

  const effectiveUserScope = isLockedByMode ? 'non_personalized_ephemeral' : (profile?.id || 'guest');

  useEffect(() => {
    setVisibleSupportHistoryCount(SUPPORT_HISTORY_INITIAL_COUNT);
    setSupportHistory(isLockedByMode ? [] : backgroundTaskService.getSupportHistory());
  }, [effectiveUserScope, isLockedByMode]);

  const isCurrentDiagnosisSaved = useMemo(() => {
    if (!diagnosisResult || isLockedByMode) return false;
    const cId = diagnosisResult.diagnosticId || diagnosisResult.id;
    if (savedReportIds.has(cId) || savedReportIds.has(diagnosisResult.id) || Boolean(diagnosisResult.savedAt)) {
      return true;
    }
    return isDiagnosisInNotebook(cId, effectiveUserScope);
  }, [diagnosisResult, savedReportIds, effectiveUserScope, isLockedByMode]);

  const handleContinueInChat = (diagToUse?: TechDiagnosis | null) => {
    const diag = diagToUse || diagnosisResult;
    if (!diag || !onContinueInChat) return;
    soundEffects.play('pop');
    const handoff = buildSupportChatHandoffPayload(diag, activeStepIndex);
    onContinueInChat({
      ...handoff,
      diagnosis: diag
    });
  };

  const handleSaveSupportReport = async () => {
    if (!diagnosisResult || isLockedByMode) return;
    soundEffects.play('click');
    const canonicalId = diagnosisResult.diagnosticId || diagnosisResult.id;
    const noteRes = saveDiagnosisToNotebook(diagnosisResult, effectiveUserScope);

    let serverSavedAt: string | undefined;
    let alreadySavedOnServer = false;
    if (canonicalId && canonicalId.startsWith('diag_')) {
      const serverRes = await aiService.saveSupportDiagnosis(canonicalId);
      if (serverRes.ok) {
        serverSavedAt = serverRes.savedAt;
        alreadySavedOnServer = Boolean(serverRes.alreadySaved);
      }
    }

    if (noteRes.success || serverSavedAt) {
      setSavedReportIds((prev) => {
        const next = new Set(prev);
        next.add(diagnosisResult.id);
        if (canonicalId) next.add(canonicalId);
        return next;
      });
      setDiagnosisResult((prev) =>
        prev ? { ...prev, savedAt: serverSavedAt || prev.savedAt || new Date().toISOString() } : prev
      );
      showDockToast(
        noteRes.isUpdate || alreadySavedOnServer
          ? 'Zaktualizowano zapisany raport w notatniku (bez duplikatu).'
          : 'Raport diagnostyczny został bezpiecznie zapisany.'
      );
    } else {
      showDockToast('Nie udało się zapisać raportu.', 'info');
    }
  };

  const handleShareSupportReport = async () => {
    if (!diagnosisResult || isSharingReport || isLockedByMode) return;
    setIsSharingReport(true);
    setShareError(null);
    soundEffects.play('pop');
    try {
      const res = await aiService.shareSupportDiagnosis(diagnosisResult, {
        includeContext: shareConsentContext,
        includeAttachments: shareConsentAttachments
      });
      setActiveShareInfo(res);
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(res.shareUrl);
          showDockToast('Bezpieczny link udostępnienia został skopiowany do schowka.');
        } catch {
          showDockToast('Utworzono bezpieczny link udostępnienia.');
        }
      } else {
        showDockToast('Utworzono bezpieczny link udostępnienia.');
      }
    } catch (err: any) {
      setShareError(err?.message || 'Nie udało się utworzyć bezpiecznego linku udostępnienia.');
    } finally {
      setIsSharingReport(false);
    }
  };

  const handleRevokeSupportShare = async () => {
    if (!activeShareInfo?.shareId || isRevokingShare) return;
    setIsRevokingShare(true);
    setShareError(null);
    soundEffects.play('click');
    try {
      const res = await aiService.revokeSupportShare(activeShareInfo.shareId);
      if (!res.ok) {
        setShareError(res.error || 'Nie udało się cofnąć dostępu do udostępnionego raportu.');
        return;
      }
      setActiveShareInfo(null);
      showDockToast('Cofnięto publiczny dostęp do udostępnionego linku.');
    } catch (err: any) {
      setShareError(err?.message || 'Nie udało się cofnąć dostępu do linku.');
    } finally {
      setIsRevokingShare(false);
    }
  };

  const handleDownloadSupportMarkdown = () => {
    if (!diagnosisResult) return;
    soundEffects.play('click');
    try {
      downloadSupportReportAsMarkdown(diagnosisResult);
      showDockToast('Pobrano czysty raport diagnostyczny (.md).');
    } catch {
      showDockToast('Nie udało się wyeksportować pliku Markdown.', 'info');
    }
  };

  const handleReevaluateCauses = async () => {
    if (!diagnosisResult || isReevaluatingCauses) return;
    setIsReevaluatingCauses(true);
    setReevaluationError(null);
    setReevaluationErrorRetryable(true);
    soundEffects.play('pop');
    try {
      const result = await aiService.reevaluateTechCauses(diagnosisResult, reevaluateUserNotes);
      const newReevalItem = result.reevaluation || {
        version: result.version || (diagnosisResult.version || 1) + 1,
        timestamp: new Date().toISOString(),
        notes: result.notes,
        updatedCauses: result.updatedCauses
      };
      const updatedDiag: TechDiagnosis = result.diagnosis
        ? {
            ...diagnosisResult,
            ...result.diagnosis,
            safeSteps: result.diagnosis.safeSteps?.length ? result.diagnosis.safeSteps : diagnosisResult.safeSteps
          }
        : {
            ...diagnosisResult,
            version: newReevalItem.version,
            summaryOfProblem: result.summaryOfProblem || diagnosisResult.summaryOfProblem,
            evidenceOverview: result.evidenceOverview || diagnosisResult.evidenceOverview,
            uncertaintySummary: result.uncertaintySummary || diagnosisResult.uncertaintySummary,
            possibleCauses: result.updatedCauses.length > 0 ? result.updatedCauses : diagnosisResult.possibleCauses,
            causeReevaluations: [
              ...(diagnosisResult.causeReevaluations || []),
              newReevalItem
            ]
          };
      setDiagnosisResult(updatedDiag);
      if (!isLockedByMode) {
        backgroundTaskService.updateSupportDiagnosis(updatedDiag);
        onAddXP?.(15);
      }
      setReevaluateUserNotes('');
      setShowReevaluateInput(false);
      soundEffects.play('stageComplete');
    } catch (err: any) {
      console.error('Błąd ponownej weryfikacji przyczyn:', err);
      setReevaluationErrorRetryable(!err?.nonRetryable);
      setReevaluationError(
        err?.message || 'Nie udało się przeprowadzić ponownej weryfikacji przyczyn przez AI. Spróbuj ponownie.'
      );
    } finally {
      setIsReevaluatingCauses(false);
    }
  };

  const activeProcedureContext = useMemo(
    () => (diagnosisResult ? resolveStepsForHypothesis(diagnosisResult, diagnosisResult.selectedHypothesisId) : null),
    [diagnosisResult]
  );

  const activeProcedureSteps = activeProcedureContext?.steps || [];
  const activeStepIndex = activeProcedureContext
    ? Math.max(
        0,
        Math.min(
          Math.max(0, activeProcedureSteps.length - 1),
          diagnosisResult?.activeProcedureStepIndex?.[activeProcedureContext.hypothesisKey] ?? 0
        )
      )
    : 0;
  const activeProcedureStep = activeProcedureSteps[activeStepIndex] || null;
  const activeProcedureStats = useMemo(
    () => computeProcedureProgressStats(activeProcedureSteps),
    [activeProcedureSteps]
  );

  const reportHypothesisSummary = useMemo(
    () => getSupportHypothesisSummary(diagnosisResult),
    [diagnosisResult]
  );

  const verifiedReportSources = useMemo(
    () => collectVerifiedReportSources(diagnosisResult),
    [diagnosisResult]
  );

  const reportStepFeedbackSummary = useMemo(
    () => summarizeReportStepFeedback(activeProcedureSteps.length > 0 ? activeProcedureSteps : diagnosisResult?.safeSteps || []),
    [activeProcedureSteps, diagnosisResult?.safeSteps]
  );

  const handleSelectHypothesis = (hypothesisKey: string) => {
    if (!diagnosisResult || !hypothesisKey) return;
    soundEffects.play('nav');
    setActiveFeedbackStepForm(null);
    const currentIndices = diagnosisResult.activeProcedureStepIndex || {};
    const nextDiag: TechDiagnosis = {
      ...diagnosisResult,
      selectedHypothesisId: hypothesisKey,
      activeProcedureStepIndex: {
        ...currentIndices,
        [hypothesisKey]: currentIndices[hypothesisKey] ?? 0
      }
    };
    setDiagnosisResult(nextDiag);
    if (isLockedByMode) return;
    backgroundTaskService.updateSupportDiagnosis(nextDiag);
    const canonicalDiagId = nextDiag.diagnosticId || nextDiag.id;
    if (canonicalDiagId) {
      void aiService.updateSupportStepProgress({
        diagnosticId: canonicalDiagId,
        selectedHypothesisId: hypothesisKey,
        activeProcedureStepIndex: nextDiag.activeProcedureStepIndex
      });
    }
  };

  const handleProcedureAction = (action: ProcedureStepAction, targetIndex?: number) => {
    if (!diagnosisResult || !activeProcedureContext) return;
    const nextDiag = applyProcedureTransitionToDiagnosis(diagnosisResult, action, {
      hypothesisKey: activeProcedureContext.hypothesisKey,
      targetIndex
    });
    setActiveFeedbackStepForm(null);
    setDiagnosisResult(nextDiag);
    if (!isLockedByMode) {
      backgroundTaskService.updateSupportDiagnosis(nextDiag);
    }

    if (action === 'complete_and_next' || action === 'mark_completed') {
      soundEffects.play('stageComplete');
      if (!isLockedByMode) {
        onAddXP?.(5);
      }
    } else {
      soundEffects.play('click');
    }

    const canonicalDiagId = nextDiag.diagnosticId || nextDiag.id;
    if (!isLockedByMode && canonicalDiagId) {
      void aiService.updateSupportStepProgress({
        diagnosticId: canonicalDiagId,
        selectedHypothesisId: nextDiag.selectedHypothesisId,
        activeProcedureStepIndex: nextDiag.activeProcedureStepIndex,
        hypothesisKey: activeProcedureContext.hypothesisKey,
        action,
        targetIndex
      });
    }
  };

  const persistStepFeedbackProgress = useCallback(
    async (params: {
      diag: TechDiagnosis;
      hypothesisKey?: string;
      step: TechDiagnosis['safeSteps'][0];
      feedback: 'helped' | 'failed' | null;
      status: 'completed' | 'failed' | 'current';
    }) => {
      const canonicalDiagId = params.diag.diagnosticId || params.diag.id;
      const stepKey = getStepDeepenKey(params.diag.id, params.step);
      setStepFeedbackSyncErrors((prev) => {
        if (!prev[stepKey]) return prev;
        const next = { ...prev };
        delete next[stepKey];
        return next;
      });
      if (!canonicalDiagId) return;

      const syncRes = await aiService.updateSupportStepProgress({
        diagnosticId: canonicalDiagId,
        hypothesisKey: params.hypothesisKey,
        stepId: params.step.stepId,
        stepNumber: params.step.stepNumber,
        status: params.status,
        feedback: params.feedback
      });

      if (!syncRes.synced && syncRes.error) {
        setStepFeedbackSyncErrors((prev) => ({
          ...prev,
          [stepKey]: {
            message: syncRes.error!,
            retryable: Boolean(syncRes.retryable)
          }
        }));
      }
    },
    [getStepDeepenKey]
  );

  const handleStepFeedback = (stepNumber: number, feedback: 'helped' | 'failed') => {
    if (!diagnosisResult) return;
    setAlternativeFixErrors((prev) => {
      if (!prev[stepNumber]) return prev;
      const next = { ...prev };
      delete next[stepNumber];
      return next;
    });

    const targetIdx = activeProcedureSteps.findIndex((s) => s.stepNumber === stepNumber);
    const targetStep =
      (targetIdx >= 0 ? activeProcedureSteps[targetIdx] : undefined) ||
      diagnosisResult.safeSteps.find((s) => s.stepNumber === stepNumber);
    if (!targetStep) return;

    if (feedback === 'helped') {
      const isClearing = targetStep.feedback === 'helped';
      const nextFeedback: 'helped' | null = isClearing ? null : 'helped';
      const nextStatus: 'completed' | 'current' = isClearing ? 'current' : 'completed';

      let nextDiag: TechDiagnosis;
      if (isClearing) {
        const targetHyKey = activeProcedureContext?.hypothesisKey;
        const patchCleared = (s: TechDiagnosis['safeSteps'][0]) => {
          const matches = targetStep.stepId ? s.stepId === targetStep.stepId : s.stepNumber === stepNumber;
          return matches ? { ...s, feedback: null, status: 'current' as const } : s;
        };
        nextDiag = {
          ...diagnosisResult,
          possibleCauses: (diagnosisResult.possibleCauses || []).map((c, idx) => {
            const cKey = getCauseProcedureKey(c, idx);
            if ((!targetHyKey || cKey === targetHyKey) && Array.isArray(c.steps)) {
              return { ...c, steps: c.steps.map(patchCleared) };
            }
            return c;
          }),
          safeSteps: (diagnosisResult.safeSteps || []).map(patchCleared)
        };
      } else {
        nextDiag = applyProcedureTransitionToDiagnosis(diagnosisResult, 'mark_completed', {
          hypothesisKey: activeProcedureContext?.hypothesisKey,
          targetIndex: targetIdx >= 0 ? targetIdx : undefined
        });
      }

      setDiagnosisResult(nextDiag);
      if (!isLockedByMode) {
        backgroundTaskService.updateSupportDiagnosis(nextDiag);
        void persistStepFeedbackProgress({
          diag: nextDiag,
          hypothesisKey: activeProcedureContext?.hypothesisKey,
          step: targetStep,
          feedback: nextFeedback,
          status: nextStatus
        });
      }
      if (!isClearing) {
        soundEffects.play('stageComplete');
        if (!isLockedByMode) {
          onAddXP?.(10);
        }
      } else {
        soundEffects.play('click');
      }
      setActiveFeedbackStepForm(null);
    } else {
      setActiveFeedbackStepForm(activeFeedbackStepForm === stepNumber ? null : stepNumber);
      soundEffects.play('click');
    }
  };

  const handleGenerateAlternativeFix = async (stepNumber: number) => {
    if (!diagnosisResult || alternativeLoadingStep[stepNumber]) return;
    const step =
      activeProcedureSteps.find((s) => s.stepNumber === stepNumber) ||
      diagnosisResult.safeSteps.find((s) => s.stepNumber === stepNumber);
    if (!step) return;
    const note = stepFeedbackNotes[stepNumber] || 'Krok nie przyniósł rezultatu lub wystąpił błąd.';
    const targetHyKey = activeProcedureContext?.hypothesisKey;
    setAlternativeLoadingStep((prev) => ({ ...prev, [stepNumber]: true }));
    setAlternativeFixErrors((prev) => {
      if (!prev[stepNumber]) return prev;
      const next = { ...prev };
      delete next[stepNumber];
      return next;
    });
    soundEffects.play('pop');
    try {
      const res = await aiService.getAlternativeStepFix(step, note, diagnosisResult.query, {
        diagnosisId: diagnosisResult.diagnosticId || diagnosisResult.id,
        hypothesisKey: targetHyKey
      });
      const patchFailedStep = (s: TechDiagnosis['safeSteps'][0]) => {
        const matches = step.stepId ? s.stepId === step.stepId : s.stepNumber === stepNumber;
        return matches
          ? {
              ...s,
              status: 'failed' as const,
              feedback: 'failed' as const,
              feedbackNote: note,
              alternativeProposal: res.alternativeProposal
            }
          : s;
      };
      const nextDiag: TechDiagnosis = {
        ...diagnosisResult,
        possibleCauses: (diagnosisResult.possibleCauses || []).map((c, idx) => {
          const cKey = getCauseProcedureKey(c, idx);
          if ((!targetHyKey || cKey === targetHyKey) && Array.isArray(c.steps)) {
            return { ...c, steps: c.steps.map(patchFailedStep) };
          }
          return c;
        }),
        safeSteps: (diagnosisResult.safeSteps || []).map(patchFailedStep)
      };
      setDiagnosisResult(nextDiag);
      if (!isLockedByMode) {
        backgroundTaskService.updateSupportDiagnosis(nextDiag);
        const canonicalDiagId = nextDiag.diagnosticId || nextDiag.id;
        if (canonicalDiagId) {
          void aiService.updateSupportStepProgress({
            diagnosticId: canonicalDiagId,
            hypothesisKey: targetHyKey,
            stepId: step.stepId,
            stepNumber,
            status: 'failed',
            feedback: 'failed',
            feedbackNote: note,
            alternativeProposal: res.alternativeProposal
          });
        }
        onAddXP?.(15);
      }
      soundEffects.play('stageComplete');
      setActiveFeedbackStepForm(null);
    } catch (err: any) {
      console.error('Błąd generowania procedury alternatywnej:', err);
      setAlternativeFixErrors((prev) => ({
        ...prev,
        [stepNumber]:
          err?.message || 'Nie udało się wygenerować alternatywnej procedury naprawczej z AI. Spróbuj ponownie.'
      }));
    } finally {
      setAlternativeLoadingStep((prev) => ({ ...prev, [stepNumber]: false }));
    }
  };

  /**
   * Stage 7 — Poziom 1: Pogłębienie wybranej hipotezy źródłowej z AI (autorytatywny kontekst po diagnosticId + lock przeciw duplikacji).
   */
  const handleDeepenHypothesis = async (cause: TechDiagnosisCause, causeIndex: number, forceRetry = false) => {
    if (!diagnosisResult) return;
    const canonicalDiagId = diagnosisResult.diagnosticId || diagnosisResult.id;
    const hyDeepenKey = getHypothesisDeepenKey(canonicalDiagId, cause, causeIndex);
    const causeHyKey = getCauseProcedureKey(cause, causeIndex);
    const currentUserId = isLockedByMode ? 'non_personalized_ephemeral' : (profile?.id || 'guest');

    const existingDeep = deepenedHypotheses[hyDeepenKey] || cause.deepenedAnalysis;
    if (existingDeep && !forceRetry) {
      setExpandedDeepHypotheses((prev) => ({ ...prev, [hyDeepenKey]: !prev[hyDeepenKey] }));
      return;
    }

    if (inFlightDeepenHypothesesRef.current.has(hyDeepenKey) || deepeningHypothesisLoading[hyDeepenKey]) {
      return;
    }

    inFlightDeepenHypothesesRef.current.add(hyDeepenKey);
    setDeepenHypothesisErrors((prev) => {
      if (!prev[hyDeepenKey]) return prev;
      const next = { ...prev };
      delete next[hyDeepenKey];
      return next;
    });
    setDeepeningHypothesisLoading((prev) => ({ ...prev, [hyDeepenKey]: true }));
    soundEffects.play('pop');

    try {
      const res = await aiService.deepenTechHypothesis({
        diagnosticId: canonicalDiagId,
        hypothesisId: cause.hypothesisId,
        hypothesisKey: causeHyKey,
        hypothesisTitle: cause.cause,
        hypothesisDescription: cause.description,
        issueQuery: diagnosisResult.query || issueQuery
      });

      setDeepenedHypotheses((prev) => ({ ...prev, [hyDeepenKey]: res.deepenedAnalysis }));
      setExpandedDeepHypotheses((prev) => ({ ...prev, [hyDeepenKey]: true }));

      setDiagnosisResult((prev) => {
        if (!prev) return prev;
        if (res.diagnosis) return res.diagnosis;
        return {
          ...prev,
          possibleCauses: (prev.possibleCauses || []).map((c, idx) =>
            getCauseProcedureKey(c, idx) === causeHyKey ? { ...c, deepenedAnalysis: res.deepenedAnalysis } : c
          )
        };
      });

      if (!isLockedByMode) {
        backgroundTaskService.updateSupportHypothesisDeepening(
          diagnosisResult.id,
          causeHyKey,
          res.deepenedAnalysis,
          currentUserId
        );
      }
      soundEffects.play('stageComplete');
    } catch (err: any) {
      console.error('Deepen hypothesis error:', err);
      setDeepenHypothesisErrors((prev) => ({
        ...prev,
        [hyDeepenKey]: {
          message: err?.message || 'Nie udało się wygenerować pogłębionej analizy hipotezy. Spróbuj ponownie.',
          retryable: !err?.nonRetryable
        }
      }));
    } finally {
      inFlightDeepenHypothesesRef.current.delete(hyDeepenKey);
      setDeepeningHypothesisLoading((prev) => ({ ...prev, [hyDeepenKey]: false }));
    }
  };

  /**
   * Stage 7 — Poziom 2: Pogłębienie pojedynczego kroku naprawczego z AI (autorytatywny kontekst po diagnosticId, lock przed dublami i stan błędu).
   */
  const handleDeepenStep = async (step: TechDiagnosis['safeSteps'][0], forceRetry = false) => {
    if (!diagnosisResult) return;
    const stepNum = step.stepNumber;
    const stepKey = getStepDeepenKey(diagnosisResult.id, step);
    const canonicalDiagId = diagnosisResult.diagnosticId || diagnosisResult.id;
    const targetHyKey = activeProcedureContext?.hypothesisKey;
    const currentUserId = isLockedByMode ? 'non_personalized_ephemeral' : (profile?.id || 'guest');

    const existingContent = deepenedSteps[stepKey] || step.deepenedExplanation;
    if (existingContent && !forceRetry) {
      setExpandedDeepSteps((prev) => ({ ...prev, [stepKey]: !prev[stepKey] }));
      return;
    }

    if (inFlightDeepenStepsRef.current.has(stepKey) || deepeningStepLoading[stepKey]) {
      return;
    }

    inFlightDeepenStepsRef.current.add(stepKey);
    setDeepenStepErrors((prev) => {
      if (!prev[stepKey]) return prev;
      const next = { ...prev };
      delete next[stepKey];
      return next;
    });
    setDeepeningStepLoading((prev) => ({ ...prev, [stepKey]: true }));
    soundEffects.play('pop');

    try {
      const analysis = await aiService.deepenTechStep(step, diagnosisResult.query || issueQuery, {
        diagnosisId: canonicalDiagId,
        diagnosticId: canonicalDiagId,
        hypothesisKey: targetHyKey
      });

      setDeepenedSteps((prev) => ({ ...prev, [stepKey]: analysis.deepenedExplanation }));
      if (analysis.deepenedDetails) {
        setDeepenedStepDetails((prev) => ({ ...prev, [stepKey]: analysis.deepenedDetails! }));
      }
      setExpandedDeepSteps((prev) => ({ ...prev, [stepKey]: true }));

      setDiagnosisResult((prev) => {
        if (!prev) return prev;
        const patchStep = (s: TechDiagnosis['safeSteps'][0]) => {
          const matches = step.stepId ? s.stepId === step.stepId : s.stepNumber === stepNum;
          return matches
            ? {
                ...s,
                deepenedExplanation: analysis.deepenedExplanation,
                deepenedDetails: analysis.deepenedDetails ?? s.deepenedDetails
              }
            : s;
        };
        return {
          ...prev,
          possibleCauses: (prev.possibleCauses || []).map((c, idx) => {
            const cKey = getCauseProcedureKey(c, idx);
            if ((!targetHyKey || cKey === targetHyKey || step.stepId) && Array.isArray(c.steps)) {
              return { ...c, steps: c.steps.map(patchStep) };
            }
            return c;
          }),
          safeSteps: (prev.safeSteps || []).map(patchStep)
        };
      });

      if (!isLockedByMode) {
        backgroundTaskService.updateSupportStepDeepening(
          diagnosisResult.id,
          stepNum,
          analysis.deepenedExplanation,
          currentUserId,
          {
            stepId: step.stepId,
            hypothesisKey: targetHyKey,
            deepenedDetails: analysis.deepenedDetails
          }
        );
      }
      soundEffects.play('stageComplete');
    } catch (err: any) {
      console.error('Deepen step error:', err);
      setDeepenStepErrors((prev) => ({
        ...prev,
        [stepKey]: {
          message: err?.message || 'Nie udało się wygenerować pogłębionej analizy tego kroku. Spróbuj ponownie.',
          retryable: !err?.nonRetryable
        }
      }));
    } finally {
      inFlightDeepenStepsRef.current.delete(stepKey);
      setDeepeningStepLoading((prev) => ({ ...prev, [stepKey]: false }));
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (fileList.length === 0) return;
    void processIncomingFiles(fileList);
  };

  const handleDropAttachment = (e: React.DragEvent<HTMLFormElement>) => {
    e.preventDefault();
    setIsDraggingAttachment(false);
    const files = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : [];
    if (files.length > 0) {
      void processIncomingFiles(files);
    }
  };

  const handleReset = () => {
    soundEffects.play('click');
    if (!isLockedByMode) {
      backgroundTaskService.resetSupportTask();
    }
    setSupportTab('diagnose');
    setIsHelpOpen(false);
    setExpandedDiscoverySection(null);
    setDiagnosisResult(null);
    setIssueQuery('');
    setSelectedLibraryTopic(null);
    setSelectedAttachments([]);
    setAttachmentError(null);
    setFormValidationError(null);
    setIsDiagnosing(false);
    setShowOptionalDetails(false);
    setContextFields({
      expectedBehavior: '',
      startedWhen: '',
      deviceOrOs: '',
      errorCodeOrMessage: '',
      attemptedActions: ''
    });
    setProgressPercent(0);
    setTelemetryMessage(DEFAULT_STAGE_MESSAGE);
    setActiveDeviceIndex(0);
    setDeepenedHypotheses({});
    setExpandedDeepHypotheses({});
    setDeepenHypothesisErrors({});
    setDeepenedSteps({});
    setDeepenedStepDetails({});
    setExpandedDeepSteps({});
    setDeepenStepErrors({});
    setStepFeedbackNotes({});
    setActiveFeedbackStepForm(null);
    setStepFeedbackSyncErrors({});
    setDiagnosisError(null);
    setReevaluationError(null);
    setShowReevaluateInput(false);
    setReevaluateUserNotes('');
    setShowReevaluationsHistory(false);
    setAlternativeFixErrors({});
    setSharePanelOpen(false);
    setActiveShareInfo(null);
    setShareError(null);
    setShareConsentContext(false);
    setShareConsentAttachments(false);
    setEditingHistoryId(null);
    setEditingHistoryTitle('');
    setEditingReportTitle(false);
    setReportTitleDraft('');
    setSupportHistory(isLockedByMode ? [] : backgroundTaskService.getSupportHistory());
    mainContainerRef.current?.scrollTo({
      top: 0,
      behavior: prefersReducedMotion ? 'auto' : 'smooth'
    });
  };

  const handleClearHistory = () => {
    if (isLockedByMode) return;
    soundEffects.play('click');
    backgroundTaskService.clearSupportHistory();
    setSupportHistory([]);
    setConfirmDeleteTarget(null);
  };

  const handleDeleteHistoryItem = (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (isLockedByMode) return;
    soundEffects.play('click');
    backgroundTaskService.deleteSupportHistoryItem(id);
    setSupportHistory(backgroundTaskService.getSupportHistory());
    setConfirmDeleteTarget(null);
  };

  const handleToggleResolvedStatus = (
    itemOrDiag: PersistentSupportHistoryItem | TechDiagnosis,
    e?: React.MouseEvent
  ) => {
    if (e) e.stopPropagation();
    if (isLockedByMode) return;
    soundEffects.play('click');
    const isHistoryItem = 'diagnosis' in itemOrDiag;
    const itemId = isHistoryItem ? itemOrDiag.id : itemOrDiag.diagnosticId || itemOrDiag.id;
    const diagId = isHistoryItem
      ? itemOrDiag.diagnosis?.diagnosticId || itemOrDiag.diagnosis?.id || itemOrDiag.id
      : itemOrDiag.diagnosticId || itemOrDiag.id;
    const currentStatus = isHistoryItem
      ? itemOrDiag.status === 'resolved' || !!itemOrDiag.completed
      : itemOrDiag.status === 'resolved';
    const newStatus: 'resolved' | 'in_progress' = currentStatus ? 'in_progress' : 'resolved';

    backgroundTaskService.markSupportHistoryStatus(itemId, newStatus, newStatus === 'resolved');
    if (diagId && diagId !== itemId) {
      backgroundTaskService.markSupportHistoryStatus(diagId, newStatus, newStatus === 'resolved');
    }
    setSupportHistory(backgroundTaskService.getSupportHistory());
    setDiagnosisResult((prev) => {
      if (!prev) return prev;
      if (prev.id === itemId || prev.id === diagId || prev.diagnosticId === diagId) {
        return { ...prev, status: newStatus, updatedAt: new Date().toISOString() };
      }
      return prev;
    });

    if (diagId) {
      void aiService.updateTechDiagnosisStatus(diagId, newStatus);
    }
  };

  const handleRenameSupportTitle = async (
    targetId: string,
    diagnosticId: string | undefined,
    previousTitle: string,
    rawNewTitle: string
  ) => {
    const cleanTitle = rawNewTitle.replace(/\s+/g, ' ').trim().slice(0, 120);
    setEditingHistoryId(null);
    setEditingReportTitle(false);
    if (isLockedByMode || !cleanTitle || cleanTitle === previousTitle.trim()) return;

    soundEffects.play('click');
    if (previousTitle && previousTitle !== cleanTitle) {
      setRenameHistoryAnim({ id: targetId, from: previousTitle });
      window.setTimeout(() => {
        setRenameHistoryAnim((prev) => (prev?.id === targetId ? null : prev));
      }, 3000);
    }

    backgroundTaskService.renameSupportHistoryItem(targetId, cleanTitle);
    if (diagnosticId && diagnosticId !== targetId) {
      backgroundTaskService.renameSupportHistoryItem(diagnosticId, cleanTitle);
    }
    setSupportHistory(backgroundTaskService.getSupportHistory());
    setDiagnosisResult((prev) => {
      if (!prev) return prev;
      if (prev.id === targetId || prev.id === diagnosticId || prev.diagnosticId === diagnosticId) {
        return { ...prev, shortTitle: cleanTitle, updatedAt: new Date().toISOString() };
      }
      return prev;
    });

    if (diagnosticId) {
      await aiService.renameTechDiagnosis(diagnosticId, cleanTitle);
    }
  };

  const likelihoodBadges = {
    wysokie: { label: 'Wysokie prawdopodobieństwo', color: 'bg-rose-500/20 text-rose-300 border-rose-500/30' },
    srednie: { label: 'Średnie prawdopodobieństwo', color: 'bg-amber-500/20 text-amber-300 border-amber-500/30' },
    niskie: { label: 'Niskie prawdopodobieństwo', color: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30' }
  };

  const diagnosticAnimationPlan = useMemo(
    () => buildDiagnosticAnimationPlan(issueQuery, contextFields, selectedAttachments),
    [issueQuery, contextFields, selectedAttachments]
  );

  const handleSupportTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      const nextTab: 'diagnose' | 'history' =
        e.key === 'Home'
          ? 'diagnose'
          : e.key === 'End'
            ? 'history'
            : supportTab === 'diagnose'
              ? 'history'
              : 'diagnose';
      if (nextTab !== supportTab) {
        soundEffects.play('nav');
        setSupportTab(nextTab);
      }
      setFocusedSupportTab(nextTab);
      window.requestAnimationFrame(() => {
        document.getElementById(`support-tab-${nextTab}`)?.focus();
      });
    }
  };

  return (
    <MotionConfig reducedMotion="user">
    <MotionConfig
      reducedMotion={deletedMotion || reducedMotion ? 'always' : 'user'}
      transition={deletedMotion ? { duration: 0 } : undefined}
    >
    <div data-support-view="true" className="flex-1 flex flex-col h-full max-h-full min-h-0 relative overflow-hidden bg-transparent">
      {/* Subtelne, statyczne ilustracje wektorowe w tle: narzędzia diagnostyczne i bezpieczeństwo */}
      <div className="absolute top-16 right-8 pointer-events-none opacity-[0.045] select-none hidden lg:flex items-center gap-6">
        <Wrench className="w-64 h-64 text-cyan-400 -rotate-12" strokeWidth={0.75} shapeRendering="geometricPrecision" />
        <Cpu className="w-52 h-52 text-indigo-300 rotate-6" strokeWidth={0.75} shapeRendering="geometricPrecision" />
      </div>
      <div className="absolute bottom-10 left-10 pointer-events-none opacity-[0.04] select-none hidden lg:flex items-center gap-5">
        <ShieldCheck className="w-56 h-56 text-emerald-400 -rotate-6" strokeWidth={0.75} shapeRendering="geometricPrecision" />
        <Laptop className="w-48 h-48 text-cyan-300 rotate-12" strokeWidth={0.75} shapeRendering="geometricPrecision" />
      </div>
      {/* Komunikat o braku połączenia w stylu Liquid Glass */}
      {!isOnline && (
        <div
          role="status"
          aria-live="polite"
          className="mx-3 sm:mx-6 my-2 liquid-glass-error liquid-glass-grounded rounded-full px-4 py-2 text-xs text-rose-100 flex items-center justify-center space-x-2 z-30"
        >
          <WifiOff className="w-4 h-4 text-rose-300 shrink-0" />
          <span>Brak połączenia z internetem. Diagnoza techniczna wymaga aktywnego połączenia sieciowego.</span>
        </div>
      )}

      {/* Główna zawartość bezpośrednio na stronie ze zintegrowanym pływającym menu */}
      <main
        ref={mainContainerRef}
        className="flex-1 px-3 sm:px-6 py-3 sm:py-4 bg-transparent overflow-y-auto"
      >
        {/* PŁYWAJĄCE TRANSLUCENT MENU KAPSUŁKA (~50% OPACITY) WEWNĄTRZ GŁÓWNEGO KONTENERA */}
        <div className={`sticky top-0 ${isHelpOpen ? 'z-50' : 'z-20'} pb-2 pointer-events-none mb-2`}>
          <div className="relative flex items-center justify-between gap-1.5 sm:gap-2 min-h-[40px] sm:min-h-[44px] w-full">
            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 pointer-events-auto z-10">
              {onOpenSidebar && (
                <SidebarMenuButton onClick={onOpenSidebar} />
              )}
            </div>

            {/* Centrowane pływające menu Liquid Glass: Diagnoza | Historia diagnoz — bez rozpychających marginesów mx-auto */}
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <motion.div
                layout
                role="tablist"
                aria-label="Nawigacja modułu Wsparcie techniczne"
                transition={{ duration: 0.22, ease: [0.25, 0.1, 0.25, 1] }}
                className="pointer-events-auto flex items-center p-1 rounded-full bg-slate-900/40 backdrop-blur-2xl border border-white/10 shadow-[0_8px_32px_rgba(0,0,0,0.36),inset_0_1px_1px_rgba(255,255,255,0.08)] shrink-0"
              >
            <motion.button
              layout
              id="support-tab-diagnose"
              type="button"
              role="tab"
              aria-selected={supportTab === 'diagnose'}
              aria-controls="support-tabpanel-diagnose"
              onKeyDown={handleSupportTabKeyDown}
              onMouseEnter={() => setHoveredSupportTab('diagnose')}
              onMouseLeave={() => setHoveredSupportTab((cur) => (cur === 'diagnose' ? null : cur))}
              onFocus={() => setFocusedSupportTab('diagnose')}
              onBlur={() => setFocusedSupportTab((cur) => (cur === 'diagnose' ? null : cur))}
              onClick={() => {
                soundEffects.play('nav');
                setSupportTab('diagnose');
              }}
              transition={{ duration: 0.22, ease: [0.25, 0.1, 0.25, 1] }}
              title="Diagnoza"
              aria-label="Diagnoza"
              className={`px-2.5 sm:px-3 py-1.5 rounded-full text-[11.5px] sm:text-xs font-semibold transition-colors flex items-center justify-center shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70 ${
                supportTab === 'diagnose'
                  ? 'bg-cyan-500/[0.10] text-white border border-cyan-400/35 shadow-[inset_0_1px_1px_0_rgba(255,255,255,0.22),0_4px_16px_rgba(6,182,212,0.18)] backdrop-blur-xl'
                  : 'text-slate-400 hover:text-white hover:bg-white/[0.06] border border-transparent'
              }`}
            >
              <span className="shrink-0 flex items-center justify-center">
                <AnimatedDiagnosticDrawIcon
                  isHighlighted={hoveredSupportTab === 'diagnose' || focusedSupportTab === 'diagnose'}
                  reducedMotion={prefersReducedMotion}
                />
              </span>
              <AnimatePresence initial={false}>
                {supportTab === 'diagnose' && (
                  <motion.span
                    initial={{ opacity: 0, width: 0, marginLeft: 0 }}
                    animate={{ opacity: 1, width: 'auto', marginLeft: 6 }}
                    exit={{ opacity: 0, width: 0, marginLeft: 0 }}
                    transition={{ duration: 0.22, ease: [0.25, 0.1, 0.25, 1] }}
                    className="overflow-hidden whitespace-nowrap text-[11.5px] sm:text-xs font-semibold inline-block"
                  >
                    Diagnoza
                  </motion.span>
                )}
              </AnimatePresence>
            </motion.button>
            <motion.button
              layout
              id="support-tab-history"
              type="button"
              role="tab"
              aria-selected={supportTab === 'history'}
              aria-controls="support-tabpanel-history"
              onKeyDown={handleSupportTabKeyDown}
              onMouseEnter={() => setHoveredSupportTab('history')}
              onMouseLeave={() => setHoveredSupportTab((cur) => (cur === 'history' ? null : cur))}
              onFocus={() => setFocusedSupportTab('history')}
              onBlur={() => setFocusedSupportTab((cur) => (cur === 'history' ? null : cur))}
              onClick={() => {
                soundEffects.play('nav');
                setSupportTab('history');
              }}
              transition={{ duration: 0.22, ease: [0.25, 0.1, 0.25, 1] }}
              title="Historia"
              aria-label="Historia"
              className={`px-2.5 sm:px-3 py-1.5 rounded-full text-[11.5px] sm:text-xs font-semibold transition-colors flex items-center justify-center shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70 ${
                supportTab === 'history'
                  ? 'bg-cyan-500/[0.10] text-white border border-cyan-400/35 shadow-[inset_0_1px_1px_0_rgba(255,255,255,0.22),0_4px_16px_rgba(6,182,212,0.18)] backdrop-blur-xl'
                  : 'text-slate-400 hover:text-white hover:bg-white/[0.06] border border-transparent'
              }`}
            >
              <span className="shrink-0 flex items-center justify-center">
                <AnimatedHistoryDrawIcon
                  isHighlighted={hoveredSupportTab === 'history' || focusedSupportTab === 'history'}
                  reducedMotion={prefersReducedMotion}
                />
              </span>
              <AnimatePresence initial={false}>
                {supportTab === 'history' && (
                  <motion.span
                    initial={{ opacity: 0, width: 0, marginLeft: 0 }}
                    animate={{ opacity: 1, width: 'auto', marginLeft: 6 }}
                    exit={{ opacity: 0, width: 0, marginLeft: 0 }}
                    transition={{ duration: 0.22, ease: [0.25, 0.1, 0.25, 1] }}
                    className="overflow-hidden whitespace-nowrap inline-flex items-center gap-1.5 text-[11.5px] sm:text-xs font-semibold"
                  >
                    <span>Historia</span>
                    {!isLockedByMode && supportHistory.length > 0 && (
                      <span className="px-1.5 py-0.2 rounded-full bg-white/10 text-white/90 border border-white/15 text-[10px]">
                        {supportHistory.length}
                      </span>
                    )}
                  </motion.span>
                )}
              </AnimatePresence>
            </motion.button>
              </motion.div>
            </div>

            {/* Prawa strona: zwarty okrągły przycisk Nowej diagnozy (Stage 10) oraz okrągły przycisk '?' */}
            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 relative pointer-events-auto z-10">
            <NewDiagnosisCircleButton
              size="sm"
              tooltipPlacement="bottom"
              onClick={handleReset}
            />

            {/* Kontener przycisku '?' z ujednoliconym panelem pomocy GlassHelpOverlay */}
            <div ref={helpDropdownRef} className="relative">
              <CleanQuestionMarkBtn
                size="sm"
                isOpen={isHelpOpen}
                onClick={() => setIsHelpOpen((prev) => !prev)}
                title="Informacje o module Wsparcie techniczne"
              />

              <GlassHelpOverlay
                isOpen={isHelpOpen}
                onClose={() => setIsHelpOpen(false)}
                historyId="support_help"
                placement="dropdown"
                title="Wsparcie Techniczne — Przewodnik"
                subtitle="Aktualny opis autodiagnostyki, procedur krok po kroku i eksportu"
                badge="Diagnostyka AI"
                headerIcon={<Wrench className="w-4 h-4" />}
                headerAccentClassName="bg-cyan-500/25 border-cyan-400/35 text-cyan-300"
                ariaLabel="Wsparcie techniczne — Przewodnik i zasady działania"
                triggerContainerRef={helpDropdownRef}
                tiles={[
                  {
                    id: 'support-hypotheses',
                    title: 'Autodiagnostyka, klikalne hipotezy i siła dowodów',
                    badge: 'Analiza przyczyn',
                    icon: <Activity className="w-4 h-4 text-cyan-300" />,
                    description:
                      'Moduł AI analizuje problemy sprzętowe, systemowe, sieciowe i programistyczne na podstawie podanych faktów i dowodów. Kliknięcie dowolnej hipotezy przyczyny otwiera przypisaną jej procedurę naprawczą.'
                  },
                  {
                    id: 'support-attachments',
                    title: 'Załączniki, schowek (Ctrl+V) i kapsułki kontekstu',
                    badge: 'Maks. 4 pliki',
                    icon: <Terminal className="w-4 h-4 text-indigo-300" />,
                    description:
                      'Wklejaj logi i zrzuty ekranu przez Ctrl+V, przeciągaj pliki lub dodawaj maksymalnie 4 załączniki: zrzuty ekranu (PNG/JPG/WEBP do 5 MB) oraz pliki tekstowe/logi (.txt, .log, .json itp. do 1 MB), a także uzupełniaj opcjonalne kapsułki szczegółów technicznych.'
                  },
                  {
                    id: 'support-discovery',
                    title: '„Problemy z sieci”, „Biblioteka błędów” i Nowa diagnoza',
                    badge: 'Szybki start',
                    icon: <BookOpen className="w-4 h-4 text-cyan-300" />,
                    description:
                      'Rozwijane sekcje „Problemy z sieci” i „Biblioteka błędów” z wyszukiwarką oraz filtrami pozwalają szybko wstawić gotowy opis usterki. Okrągły przycisk Nowej diagnozy otwiera czysty formularz bez utraty zapisanej historii.'
                  },
                  {
                    id: 'support-step-feedback',
                    title: 'Tryb jednego kroku i ocena skuteczności',
                    badge: 'Krok po kroku',
                    icon: <ShieldCheck className="w-4 h-4 text-emerald-300" />,
                    description:
                      'Naprawa prowadzi przez kolejne pojedyncze kroki diagnostyczne. Każdy krok możesz ocenić przyciskami „Krok pomógł” lub „Wystąpił problem” i dopisać własną obserwację.'
                  },
                  {
                    id: 'support-deepening',
                    title: 'Dwupoziomowe pogłębianie z AI i źródła sieciowe',
                    badge: 'Pogłębienie',
                    icon: <Sparkles className="w-4 h-4 text-sky-300" />,
                    description:
                      'Podczas analizy możesz uruchomić pogłębianie z AI dla całej hipotezy lub konkretnego kroku procedury, uzyskując rozszerzone instrukcje i sprawdzone odnośniki do dokumentacji.'
                  },
                  {
                    id: 'support-history-export',
                    title: 'Historia AI, Czat AI, Notatnik, Link prywatny i .md',
                    badge: 'Raporty',
                    icon: <History className="w-4 h-4 text-cyan-300" />,
                    description:
                      'Zakładka „Historia” przechowuje raporty z edytowalnymi tytułami i statusem diagnozy. Z paska dolnego raportu kontynuujesz sprawę w Czacie AI, zapisujesz notatkę, generujesz link z kontrolą udostępniania lub pobierasz Markdown (.md).'
                  }
                ] satisfies GlassHelpTileItem[]}
              />
            </div>
          </div>
        </div>
      </div>

        <div className="max-w-3xl mx-auto space-y-6">
          <AnimatePresence mode="wait">
            <motion.div
              key={supportTab + (diagnosisResult ? '-result' : '-form')}
              role="tabpanel"
              id={supportTab === 'history' ? 'support-tabpanel-history' : 'support-tabpanel-diagnose'}
              aria-labelledby={supportTab === 'history' ? 'support-tab-history' : 'support-tab-diagnose'}
              initial={{ opacity: 0, y: 14, scale: 0.992 }}
              animate={{
                opacity: 1,
                y: 0,
                scale: 1,
                transition: { duration: 0.36, ease: [0.16, 1, 0.3, 1] },
              }}
              exit={{
                opacity: 0,
                y: -8,
                scale: 0.996,
                transition: { duration: 0.16, ease: [0.25, 0.1, 0.25, 1] },
              }}
              className="w-full space-y-6"
            >
              {supportTab === 'history' ? (
                isLockedByMode ? (
                  <div className="min-h-[400px] flex items-center justify-center py-6">
                    <PersonalizationLockCard
                      title="Historia diagnoz technicznych wymaga personalizacji"
                      description="W trybie bez personalizacji diagnostyka techniczna działa wyłącznie tymczasowo w bieżącej sesji, bez zapisywania raportów w historii ani na serwerze. Spersonalizuj profil Kerykio Learn, aby odblokować historię diagnoz i trwały zapis raportów."
                      onOpenPersonalization={onOpenPersonalization}
                      onBack={() => setSupportTab('diagnose')}
                      backLabel="Wróć do Diagnozy"
                    />
                  </div>
                ) : (
                /* HISTORIA DIAGNOZ TECHNICZNYCH (Stage 8 — Uziemione karty Liquid Glass, brak linii i skoków) */
                <div className={`space-y-5 ${fadeInClass} pb-8`}>
                  <div className="flex items-center justify-between pb-2">
                    <div className="flex items-center space-x-3">
                      <div className="w-10 h-10 rounded-2xl smoked-liquid-glass liquid-glass-grounded border border-cyan-400/30 flex items-center justify-center text-cyan-300 shadow-sm">
                        <History className="w-4 h-4" />
                      </div>
                      <div>
                        <h2 className="text-base sm:text-lg font-bold text-white">Historia diagnoz technicznych</h2>
                        <p className="text-xs text-[var(--text-muted)]">
                          Zwięzłe podsumowania, edytowalne tytuły i szybki powrót do pełnych raportów.
                        </p>
                      </div>
                    </div>
                    {supportHistory.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteTarget({ mode: 'all' })}
                        aria-label="Wyczyść całą historię"
                        title="Wyczyść całą historię"
                        className="group/trash w-10 h-10 rounded-full smoked-liquid-glass liquid-glass-grounded flex items-center justify-center text-slate-400 hover:text-rose-200 border border-white/15 hover:border-rose-400/50 transition-colors duration-200 cursor-pointer shadow-md"
                      >
                        <AnimatedTrashIcon className="w-4 h-4 text-slate-400 group-hover/trash:text-rose-300 transition-colors" />
                      </button>
                    )}
                  </div>

                  {supportHistory.length === 0 ? (
                    <div className="text-center py-12 smoked-liquid-glass liquid-glass-grounded rounded-3xl border border-white/15 p-8 space-y-4">
                      <div className="w-12 h-12 rounded-2xl smoked-liquid-glass liquid-glass-grounded border border-cyan-400/30 flex items-center justify-center text-cyan-400 mx-auto">
                        <History className="w-6 h-6" />
                      </div>
                      <h3 className="text-sm sm:text-base font-semibold text-white">Brak zapisanych diagnoz</h3>
                      <p className="text-xs text-slate-300 max-w-sm mx-auto leading-relaxed">
                        Każda przeprowadzona autodiagnostyka zostanie bezpiecznie zapisana tutaj, abyś {tGender('mógł', 'mogła', isLockedByMode ? undefined : profile?.addressForm, 'można było')} powrócić do zaleceń i kroków naprawczych w dowolnym momencie.
                      </p>
                      <button
                        type="button"
                        onClick={() => setSupportTab('diagnose')}
                        className="mt-2 px-5 py-2.5 rounded-full smoked-liquid-glass liquid-glass-grounded bg-cyan-500/25 hover:bg-cyan-500/35 border border-cyan-400/40 text-white text-xs font-semibold shadow-md transition-colors duration-200 inline-flex items-center space-x-1.5 cursor-pointer"
                      >
                        <Activity className="w-3.5 h-3.5" />
                        <span>Rozpocznij pierwszą diagnozę</span>
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="space-y-3.5">
                        {visibleSupportHistory.map((item) => {
                        const isResolved = item.status === 'resolved' || !!item.completed || item.diagnosis?.status === 'resolved';
                        const displayTitle = resolveSupportDisplayTitle(item.diagnosis, item.title, item.query);
                        const { dateLabel, timeLabel } = formatSupportHistoryDateAndTime(
                          item.timestamp,
                          item.createdAt || item.diagnosis?.createdAt
                        );
                        const categoryLabel = getSupportCategoryLabel(item.diagnosis?.category);
                        const causesList = Array.isArray(item.diagnosis?.possibleCauses) ? item.diagnosis.possibleCauses : [];
                        const highLikelihoodCount = causesList.filter((causeObj) => causeObj.likelihood === 'wysokie').length;
                        const factCount = causesList.filter((causeObj) => Boolean(causeObj.isFact)).length;
                        const hypothesisStatePill =
                          causesList.length > 0
                            ? `${causesList.length} ${causesList.length === 1 ? 'hipoteza' : causesList.length < 5 ? 'hipotezy' : 'hipotez'}${
                                factCount > 0
                                  ? ` • ${factCount} potwierdz.`
                                  : highLikelihoodCount > 0
                                    ? ` • ${highLikelihoodCount} wysokie`
                                    : ''
                              }`
                            : 'Analiza wstępna';
                        const isEditingTitle = editingHistoryId === item.id;
                        const canonicalDiagId = item.diagnosis?.diagnosticId || item.diagnosis?.id;
                        const openHistoryReport = () => {
                          setDiagnosisResult(item.diagnosis);
                          setIssueQuery(item.query);
                          setSupportTab('diagnose');
                        };

                        return (
                          <article
                            key={item.id}
                            className="px-4 py-4 sm:px-6 sm:py-4 rounded-[28px] lg:rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/15 hover:border-cyan-400/45 shadow-[inset_0_1px_1px_rgba(255,255,255,0.16),0_10px_26px_rgba(0,0,0,0.28)] transition-colors duration-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5"
                          >
                            <div className="min-w-0 flex-1 space-y-2">
                              {/* Edytowalny krótki tytuł wygenerowany przez AI / użytkownika */}
                              <div className="flex items-start justify-between gap-3">
                                {isEditingTitle ? (
                                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 flex-1" onClick={(e) => e.stopPropagation()}>
                                    <input
                                      type="text"
                                      value={editingHistoryTitle}
                                      onChange={(e) => setEditingHistoryTitle(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          void handleRenameSupportTitle(item.id, canonicalDiagId, displayTitle, editingHistoryTitle);
                                        }
                                        if (e.key === 'Escape') {
                                          setEditingHistoryId(null);
                                        }
                                      }}
                                      autoFocus
                                      maxLength={120}
                                      aria-label="Edytuj tytuł diagnozy"
                                      className="flex-1 min-w-0 w-full sm:w-auto sm:min-w-[200px] px-3.5 py-1.5 rounded-full liquid-glass-input text-xs sm:text-sm font-semibold text-white focus:outline-none"
                                    />
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleRenameSupportTitle(item.id, canonicalDiagId, displayTitle, editingHistoryTitle)
                                      }
                                      aria-label="Zapisz tytuł diagnozy"
                                      title="Zapisz tytuł"
                                      className="w-8 h-8 rounded-full smoked-liquid-glass liquid-glass-grounded border border-emerald-400/40 text-emerald-300 hover:text-white flex items-center justify-center cursor-pointer"
                                    >
                                      <Check className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingHistoryId(null)}
                                      aria-label="Anuluj edycję tytułu"
                                      title="Anuluj"
                                      className="w-8 h-8 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/15 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                ) : (
                                  <div className="flex items-start gap-2 min-w-0 flex-1 group/htitle">
                                    <button
                                      type="button"
                                      onClick={openHistoryReport}
                                      className="text-left min-w-0 flex-1 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70 rounded-xl"
                                    >
                                      <h3 className="text-sm sm:text-base font-bold text-white group-hover/htitle:text-cyan-200 transition-colors leading-snug m-0">
                                        <TypewriterTitle
                                          title={displayTitle}
                                          animateFrom={renameHistoryAnim?.id === item.id ? renameHistoryAnim.from : undefined}
                                        />
                                      </h3>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setEditingHistoryId(item.id);
                                        setEditingHistoryTitle(displayTitle);
                                      }}
                                      aria-label="Edytuj tytuł diagnozy"
                                      title="Edytuj tytuł"
                                      className="w-7 h-7 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/10 hover:border-cyan-400/40 text-slate-400 hover:text-cyan-200 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                                    >
                                      <Pencil className="w-3 h-3" />
                                    </button>
                                  </div>
                                )}
                              </div>

                              {/* Kompaktowe kapsułki metadanych (data, czas, kategoria urządzenia, status, hipotezy) */}
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[11px] px-2.5 py-1 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/12 text-slate-200 inline-flex items-center gap-1.5">
                                  <Calendar className="w-3 h-3 text-cyan-400 shrink-0" />
                                  <span>{dateLabel}</span>
                                </span>
                                {timeLabel && (
                                  <span className="text-[11px] px-2.5 py-1 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/12 text-slate-200 inline-flex items-center gap-1.5">
                                    <Clock className="w-3 h-3 text-cyan-400 shrink-0" />
                                    <span>{timeLabel}</span>
                                  </span>
                                )}
                                <span className="text-[11px] font-medium px-2.5 py-1 rounded-full smoked-liquid-glass liquid-glass-grounded border border-cyan-400/30 text-cyan-200">
                                  {categoryLabel}
                                </span>
                                {isResolved ? (
                                  <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full smoked-liquid-glass liquid-glass-grounded border border-emerald-400/40 bg-emerald-500/15 text-emerald-200 inline-flex items-center gap-1">
                                    <span>Rozwiązano</span>
                                  </span>
                                ) : (
                                  <span className="text-[11px] font-medium px-2.5 py-1 rounded-full smoked-liquid-glass liquid-glass-grounded border border-amber-400/35 bg-amber-500/10 text-amber-200 inline-flex items-center gap-1">
                                    <span>Zdiagnozowano</span>
                                  </span>
                                )}
                                <span className="text-[11px] px-2.5 py-1 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/12 text-slate-300">
                                  {hypothesisStatePill}
                                </span>
                              </div>
                            </div>

                            {/* Pasek akcji po prawej stronie kapsułki */}
                            <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={(e) => handleToggleResolvedStatus(item, e)}
                                onMouseEnter={() => setHoveredResolveId(item.id)}
                                onMouseLeave={() => setHoveredResolveId((prev) => (prev === item.id ? null : prev))}
                                onFocus={() => setHoveredResolveId(item.id)}
                                onBlur={() => setHoveredResolveId((prev) => (prev === item.id ? null : prev))}
                                aria-pressed={isResolved}
                                title={isResolved ? 'Oznacz jako w toku' : 'Oznacz jako rozwiązany'}
                                className={`text-[11.5px] font-medium px-3.5 py-1.5 rounded-full smoked-liquid-glass liquid-glass-grounded border transition-colors cursor-pointer inline-flex items-center gap-2 ${
                                  isResolved
                                    ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200 hover:border-emerald-300/70'
                                    : 'border-white/15 text-slate-300 hover:text-white hover:border-emerald-400/40'
                                }`}
                              >
                                <AnimatedHistoryCheckmark
                                  checked={isResolved}
                                  isHovered={hoveredResolveId === item.id}
                                  reducedMotion={prefersReducedMotion}
                                />
                                <span>{isResolved ? 'Rozwiązano' : 'Oznacz jako rozwiązany'}</span>
                              </button>

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setConfirmDeleteTarget({ mode: 'single', item });
                                }}
                                className="group/trash w-9 h-9 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/12 hover:border-rose-400/45 flex items-center justify-center text-slate-400 hover:text-rose-300 transition-colors duration-200 cursor-pointer"
                                title="Usuń z historii"
                                aria-label="Usuń z historii"
                              >
                                <AnimatedTrashIcon className="w-3.5 h-3.5 text-slate-400 group-hover/trash:text-rose-300 transition-colors" />
                              </button>

                              <button
                                type="button"
                                onClick={openHistoryReport}
                                onMouseEnter={() => setHoveredReadReportId(item.id)}
                                onMouseLeave={() => setHoveredReadReportId((prev) => (prev === item.id ? null : prev))}
                                onFocus={() => setHoveredReadReportId(item.id)}
                                onBlur={() => setHoveredReadReportId((prev) => (prev === item.id ? null : prev))}
                                className="px-4 py-1.5 rounded-full smoked-liquid-glass liquid-glass-grounded bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/45 text-xs font-semibold text-white transition-colors duration-200 inline-flex items-center gap-2 cursor-pointer"
                              >
                                <span>Czytaj raport</span>
                                <AnimatedReadReportArrow
                                  isHovered={hoveredReadReportId === item.id}
                                  reducedMotion={prefersReducedMotion}
                                />
                              </button>
                            </div>
                          </article>
                        );
                      })}
                      </div>
                      {remainingSupportHistory > 0 && (
                        <div className="pt-2 flex justify-center">
                          <button
                            type="button"
                            onClick={() => {
                              soundEffects.play('click');
                              setVisibleSupportHistoryCount((prev) => prev + SUPPORT_HISTORY_LOAD_MORE_STEP);
                            }}
                            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/15 hover:border-cyan-400/45 bg-white/[0.06] hover:bg-cyan-500/20 text-xs font-semibold text-cyan-100 hover:text-white transition-colors duration-200 cursor-pointer"
                          >
                            <ChevronDown className="w-4 h-4 text-cyan-300" />
                            <span>Pokaż więcej</span>
                            <span className="px-2 py-0.5 rounded-full bg-white/[0.08] border border-white/10 text-[10px] font-mono text-cyan-200">
                              +{Math.min(SUPPORT_HISTORY_LOAD_MORE_STEP, remainingSupportHistory)} z {remainingSupportHistory} ukrytych
                            </span>
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
                )
              ) : isDiagnosing ? (
                /* PEŁNY EKRAN AKTYWNEJ ANALIZY DIAGNOSTYCZNEJ */
                <div className={`py-4 sm:py-8 space-y-6 ${fadeInClass}`}>
                  <div className="text-center space-y-2">
                    <div className="w-14 h-14 rounded-2xl liquid-glass-overlay-tile liquid-glass-grounded border border-cyan-400/40 flex items-center justify-center text-cyan-300 mx-auto mb-2 shadow-lg shadow-cyan-500/10">
                      <Activity className={`w-7 h-7 ${prefersReducedMotion ? '' : 'animate-pulse'}`} />
                    </div>
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
                      Analiza zgłoszenia technicznego
                    </h2>
                    <p className="text-xs sm:text-sm text-[var(--text-secondary)] max-w-lg mx-auto leading-relaxed">
                      AI analizuje opis usterki, szczegóły kontekstu oraz załączone materiały, aby dobrać trafne hipotezy i bezpieczne procedury...
                    </p>
                  </div>

                  <div className="p-6 sm:p-8 rounded-3xl smoked-liquid-glass liquid-glass-grounded border border-cyan-500/35 space-y-6 shadow-2xl">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-subtle">
                      <div className="flex items-center space-x-2.5 text-cyan-300 font-bold text-xs uppercase tracking-wider">
                        <Loader2 className={`w-4 h-4 text-cyan-400 ${prefersReducedMotion ? '' : 'animate-spin'}`} />
                        <span>Analiza kontekstu i dobór hipotez</span>
                        <span className="hidden sm:inline-flex items-center px-2.5 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/30 text-[10px] font-semibold normal-case tracking-normal text-cyan-200">
                          {diagnosticAnimationPlan.primaryDomainLabel}
                        </span>
                      </div>
                      <span className="text-sm font-mono font-bold text-cyan-300">
                        {progressPercent}%
                      </span>
                    </div>

                    {/* Kontekstowe kategorie analizy + dynamiczny ostatni kafelek Inne ze stabilnym układem */}
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 py-2">
                      {diagnosticAnimationPlan.tiles.map((tile, idx) => {
                        const Icon = DIAGNOSTIC_STAGE_ICON_MAP[tile.iconName] || Layers;
                        const isActive = activeDeviceIndex === idx;
                        const isCompleted = idx < activeDeviceIndex || progressPercent >= 96;
                        const lineProgress = isCompleted ? 1 : isActive ? 1 : 0;

                        return (
                          <motion.div
                            key={tile.id}
                            layout={false}
                            initial={false}
                            animate={{ opacity: isActive || isCompleted ? 1 : 0.72 }}
                            transition={{ duration: prefersReducedMotion ? 0 : 0.35, ease: 'easeOut' }}
                            className={`relative overflow-hidden p-3.5 rounded-2xl border flex flex-col items-center justify-between gap-2 min-h-[104px] transition-colors duration-300 liquid-glass-grounded ${
                              isActive
                                ? 'liquid-glass-overlay-tile border-cyan-400/75 shadow-lg shadow-cyan-500/15'
                                : isCompleted
                                  ? 'bg-cyan-500/[0.08] border-cyan-400/35'
                                  : 'smoked-liquid-glass border-white/10'
                            }`}
                            title={tile.focusHint}
                          >
                            {/* Płynne rysowanie konturu postępu w obrębie stałej geometrii karty */}
                            <svg
                              className="absolute top-0 left-0 right-0 w-full h-[3px] pointer-events-none"
                              viewBox="0 0 100 3"
                              preserveAspectRatio="none"
                              aria-hidden="true"
                            >
                              <motion.line
                                x1="0"
                                y1="1.5"
                                x2="100"
                                y2="1.5"
                                stroke={isActive ? '#22d3ee' : '#38bdf8'}
                                strokeWidth="3"
                                strokeLinecap="round"
                                initial={{ pathLength: 0, opacity: 0 }}
                                animate={{
                                  pathLength: lineProgress,
                                  opacity: isActive || isCompleted ? 1 : 0
                                }}
                                transition={{
                                  duration: prefersReducedMotion ? 0 : isActive ? 0.55 : 0.25,
                                  ease: [0.16, 1, 0.3, 1]
                                }}
                              />
                            </svg>

                            <div className="w-full flex items-center justify-between">
                              <span
                                className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${
                                  isActive
                                    ? 'bg-cyan-400/20 text-cyan-200 border border-cyan-400/35'
                                    : isCompleted
                                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30'
                                      : 'bg-white/[0.05] text-slate-400 border border-white/10'
                                }`}
                              >
                                {idx + 1}/5
                              </span>

                              {isCompleted ? (
                                <svg className="w-4 h-4 text-emerald-300 shrink-0" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                                  <motion.path
                                    d="M5 13l4 4L19 7"
                                    stroke="currentColor"
                                    strokeWidth="2.4"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    initial={{ pathLength: prefersReducedMotion ? 1 : 0 }}
                                    animate={{ pathLength: 1 }}
                                    transition={{ duration: prefersReducedMotion ? 0 : 0.35, ease: 'easeOut' }}
                                  />
                                </svg>
                              ) : isActive ? (
                                <span className={`w-2 h-2 rounded-full bg-cyan-400 ${prefersReducedMotion ? '' : 'animate-ping'}`} />
                              ) : (
                                <span className="w-2 h-2 rounded-full bg-white/15" />
                              )}
                            </div>

                            <Icon
                              className={`w-6 h-6 transition-colors duration-300 shrink-0 ${
                                isActive ? 'text-cyan-300' : isCompleted ? 'text-cyan-200/90' : 'text-[var(--text-muted)]'
                              }`}
                            />

                            <span className="text-[11px] text-center font-semibold truncate w-full text-[var(--text-primary)]">
                              {tile.label}
                            </span>
                          </motion.div>
                        );
                      })}
                    </div>

                    {/* Płynny pasek postępu 0% - 100% + uczciwy komunikat etapu */}
                    <div className="space-y-2.5">
                      <div className="w-full bg-slate-900/80 rounded-full h-3 overflow-hidden border border-subtle p-0.5">
                        <div
                          className="h-full bg-gradient-to-r from-cyan-500 to-indigo-500 rounded-full transition-all duration-500 ease-out shadow-sm shadow-cyan-500/50"
                          style={{ width: `${progressPercent}%` }}
                        />
                      </div>
                      <p
                        aria-live="polite"
                        className="text-xs text-center text-cyan-200 font-mono min-h-[20px]"
                      >
                        {telemetryMessage}
                      </p>
                    </div>
                  </div>
                </div>
              ) : !diagnosisResult ? (
                /* JEDNOLITY WIDOK ANALIZY / DIAGNOZY: BŁĘDY NA GÓRZE W KAPSUŁCE, 2 ZWIJANE KAPSUŁKI + FORMULARZ BEZ MARGINESÓW */
                <div className={`py-3 sm:py-5 flex flex-col gap-5 ${fadeInClass}`}>
                  {/* Komunikaty błędów i walidacji na samej górze widoku w kształcie kapsułki Liquid Glass */}
                  {(attachmentError || formValidationError) && (
                    <div
                      role="alert"
                      aria-live="assertive"
                      className={`px-4 py-2.5 rounded-full liquid-glass-error liquid-glass-grounded flex items-center justify-between gap-3 text-xs text-rose-100 ${fadeInClass}`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <AlertCircle className="w-4 h-4 text-rose-300 shrink-0" />
                        <span className="leading-snug">{attachmentError || formValidationError}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setAttachmentError(null);
                          setFormValidationError(null);
                        }}
                        aria-label="Zamknij komunikat błędu"
                        className="w-6 h-6 rounded-full liquid-glass-error-button liquid-glass-grounded text-white flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  )}

                  {diagnosisError && (
                    <div
                      role="alert"
                      aria-live="assertive"
                      className={`px-4 py-2.5 rounded-full liquid-glass-error liquid-glass-grounded flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 text-xs text-rose-100 ${fadeInClass}`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-6 h-6 rounded-full bg-rose-500/20 border border-rose-300/35 flex items-center justify-center shrink-0">
                          <AlertTriangle className="w-3.5 h-3.5 text-rose-200" />
                        </div>
                        <p className="leading-snug text-rose-100/95">
                          <strong className="text-white mr-1.5">
                            {diagnosisErrorRetryable ? 'Błąd diagnozy:' : 'Brak usterki do analizy:'}
                          </strong>
                          {diagnosisError}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {diagnosisErrorRetryable && (
                          <button
                            type="button"
                            onClick={() => handleDiagnose()}
                            className="px-3.5 py-1 rounded-full liquid-glass-error-button liquid-glass-grounded text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Ponów próbę
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setDiagnosisError(null)}
                          aria-label="Zamknij komunikat błędu diagnozy"
                          className="w-6 h-6 rounded-full liquid-glass-error-button liquid-glass-grounded text-white flex items-center justify-center cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="text-center flex flex-col gap-2">
                    <div className="w-12 h-12 rounded-2xl liquid-glass-overlay-tile liquid-glass-grounded border-cyan-400/35 flex items-center justify-center text-cyan-300 mx-auto shadow-lg">
                      <Activity className="w-6 h-6" />
                    </div>
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
                      Zdiagnozuj problem techniczny
                    </h2>
                    <p className="text-xs sm:text-sm text-[var(--text-secondary)] max-w-xl mx-auto leading-relaxed">
                      Rozwiń wątki z sieci albo Bibliotekę błędów, aby szybko wstawić szablon zgłoszenia, lub opisz usterkę bezpośrednio poniżej.
                    </p>
                  </div>

                  {/* DWIE ZWIJANE KAPSUŁKI NA GÓRZE + PŁYNNIE ROZWIJANE KAFELKI W PRZEPŁYWIE (PRZESUWAJĄ FORMULARZ W DÓŁ, BEZ WEWNĘTRZNEGO SCROLLA) */}
                  <div>
                    <div className="flex flex-wrap items-center justify-center gap-2.5">
                      <button
                        type="button"
                        aria-expanded={expandedDiscoverySection === 'web'}
                        aria-controls="support-discovery-web-panel"
                        onClick={() => {
                          soundEffects.play('nav');
                          setExpandedDiscoverySection((prev) => (prev === 'web' ? null : 'web'));
                        }}
                        className={`px-4 py-2 rounded-full border text-xs font-semibold inline-flex items-center gap-2 transition-colors duration-200 cursor-pointer liquid-glass-grounded ${
                          expandedDiscoverySection === 'web'
                            ? 'option-glass-selected border-cyan-400/75 text-white'
                            : 'liquid-glass-overlay-tile border-white/15 text-slate-100 hover:border-white/30'
                        }`}
                      >
                        <Globe className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                        <span>Problemy z sieci</span>
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-white/[0.08] border border-white/10 text-cyan-200 inline-flex items-center gap-1">
                          <span>{expandedDiscoverySection === 'web' ? 'Zwiń' : 'Rozwiń'}</span>
                          <ChevronDown
                            className={`w-3 h-3 transition-transform duration-300 ${
                              expandedDiscoverySection === 'web' ? 'rotate-180' : ''
                            }`}
                          />
                        </span>
                      </button>

                      <button
                        type="button"
                        aria-expanded={expandedDiscoverySection === 'library'}
                        aria-controls="support-discovery-library-panel"
                        onClick={() => {
                          soundEffects.play('nav');
                          setExpandedDiscoverySection((prev) => (prev === 'library' ? null : 'library'));
                        }}
                        className={`px-4 py-2 rounded-full border text-xs font-semibold inline-flex items-center gap-2 transition-colors duration-200 cursor-pointer liquid-glass-grounded ${
                          expandedDiscoverySection === 'library'
                            ? 'option-glass-selected border-cyan-400/75 text-white'
                            : 'liquid-glass-overlay-tile border-white/15 text-slate-100 hover:border-white/30'
                        }`}
                      >
                        <BookOpen className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                        <span>Biblioteka błędów</span>
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-white/[0.08] border border-white/10 text-cyan-200 inline-flex items-center gap-1">
                          <span>{expandedDiscoverySection === 'library' ? 'Zwiń' : 'Rozwiń'}</span>
                          <ChevronDown
                            className={`w-3 h-3 transition-transform duration-300 ${
                              expandedDiscoverySection === 'library' ? 'rotate-180' : ''
                            }`}
                          />
                        </span>
                      </button>
                    </div>

                    {/* PŁYNNIE ROZWIJANA SEKCJA (PRZESUWA FORMULARZ PONIŻEJ, BEZ ZEWNĘTRZNEGO PUDEŁKA I BEZ LISTY PRZEWIJANEJ) */}
                    <AnimatePresence initial={false} mode="wait">
                      {expandedDiscoverySection === 'web' && (
                        <motion.div
                          id="support-discovery-web-panel"
                          key="web-panel"
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
                          className="overflow-hidden"
                        >
                          <div className="pt-3.5 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                              <span
                                className={`text-[10.5px] font-medium px-3 py-1 rounded-full liquid-glass-overlay-tile liquid-glass-grounded inline-flex items-center gap-1.5 ${
                                  commonProblemsData.isFallbackOffline
                                    ? 'border-amber-400/35 text-amber-200'
                                    : commonProblemsData.webFeedStatus === 'live' || commonProblemsData.webFeedStatus === 'cached'
                                    ? 'border-cyan-400/35 text-cyan-100'
                                    : 'border-white/15 text-slate-200'
                                }`}
                              >
                                <Globe className="w-3 h-3 text-cyan-300 shrink-0" />
                                <span>
                                  {commonProblemsData.isFallbackOffline
                                    ? 'Tryb lokalny • wyselekcjonowane tematy bazowe'
                                    : commonProblemsData.webFeedStatus === 'live' || commonProblemsData.webFeedStatus === 'cached'
                                    ? 'Bieżące wątki z sieci (StackExchange) • odświeżane w tle'
                                    : 'Wyselekcjonowane tematy techniczne'}
                                </span>
                              </span>

                              <button
                                type="button"
                                onClick={() => setExpandedDiscoverySection(null)}
                                aria-label="Zamknij listę problemów z sieci"
                                className="w-7 h-7 rounded-full liquid-glass-overlay-tile liquid-glass-grounded flex items-center justify-center text-slate-300 hover:text-white cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {commonProblemsData.items.slice(0, commonVisibleCount).map((item) => {
                                const Icon = SUPPORT_ICON_MAP[item.iconName as TechIconName] || Wrench;
                                const isSelected = selectedLibraryTopic?.id === item.id;
                                const badgeText = item.errorCode
                                  ? item.errorCode
                                  : item.sourceType === 'web'
                                  ? item.sourceName || 'Sieć'
                                  : 'Baza';
                                return (
                                  <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => handleSelectProblemForDiagnosis(item)}
                                    className={`p-2.5 sm:p-3 rounded-2xl border text-left transition-colors duration-200 flex flex-col gap-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70 liquid-glass-grounded ${
                                      isSelected
                                        ? 'option-glass-selected border-cyan-400/75 text-white'
                                        : 'liquid-glass-overlay-tile text-slate-200'
                                    }`}
                                  >
                                    <div className="flex items-center justify-between gap-2 w-full">
                                      <div className="flex items-center gap-2 min-w-0">
                                        <div className="w-6 h-6 rounded-lg bg-cyan-500/15 border border-cyan-400/25 flex items-center justify-center text-cyan-300 shrink-0">
                                          <Icon className="w-3.5 h-3.5" />
                                        </div>
                                        <h4 className="text-[11px] sm:text-xs font-semibold text-white leading-snug line-clamp-1">
                                          {item.title}
                                        </h4>
                                      </div>
                                      <span
                                        className="text-[9.5px] px-2 py-0.5 rounded-full bg-white/[0.07] border border-white/15 text-cyan-200 shrink-0 max-w-[96px] truncate font-medium"
                                        title={badgeText}
                                      >
                                        {badgeText}
                                      </span>
                                    </div>
                                    <p className="text-[10.5px] text-slate-300/90 leading-snug line-clamp-2">
                                      {item.shortExplanation}
                                    </p>
                                  </button>
                                );
                              })}
                            </div>

                            {commonProblemsData.items.length > 4 && (
                              <div className="flex items-center justify-center gap-2 pt-0.5 pb-1">
                                {commonVisibleCount < commonProblemsData.items.length && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      soundEffects.play('click');
                                      setCommonVisibleCount((prev) => prev + 4);
                                    }}
                                    className="px-3.5 py-1.5 rounded-full liquid-glass-overlay-tile liquid-glass-grounded text-[11px] font-semibold text-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
                                  >
                                    <span>
                                      Pokaż więcej (+{Math.min(4, commonProblemsData.items.length - commonVisibleCount)})
                                    </span>
                                    <ChevronDown className="w-3.5 h-3.5 text-cyan-300" />
                                  </button>
                                )}
                                {commonVisibleCount > 4 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      soundEffects.play('click');
                                      setCommonVisibleCount(4);
                                    }}
                                    className="px-3 py-1.5 rounded-full liquid-glass-overlay-tile liquid-glass-grounded text-[11px] text-slate-300 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <span>Zwiń listę</span>
                                    <ChevronUp className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </motion.div>
                      )}

                      {expandedDiscoverySection === 'library' && (
                        <motion.div
                          id="support-discovery-library-panel"
                          key="library-panel"
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
                          className="overflow-hidden"
                        >
                          <div className="pt-3.5 space-y-2.5">
                            {/* Pasek wyszukiwarki i zamykania */}
                            <div className="flex items-center justify-between gap-2 px-0.5">
                              <div className="relative flex-1 max-w-xs">
                                <Search className="w-3.5 h-3.5 text-slate-300 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                <input
                                  type="text"
                                  value={librarySearchQuery}
                                  onChange={(e) => {
                                    setLibrarySearchQuery(e.target.value);
                                    setLibraryVisibleCount(4);
                                  }}
                                  placeholder="Filtruj po błędzie, urządzeniu lub kodzie..."
                                  aria-label="Szukaj w Bibliotece błędów"
                                  className="w-full pl-8 pr-7 py-1.5 rounded-full liquid-glass-overlay-tile liquid-glass-grounded text-xs text-white placeholder-slate-400 focus:outline-none focus:border-cyan-400/70 transition-colors"
                                />
                                {librarySearchQuery && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setLibrarySearchQuery('');
                                      setLibraryVisibleCount(4);
                                    }}
                                    aria-label="Wyczyść wyszukiwanie"
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-300 hover:text-white cursor-pointer"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>

                              <button
                                type="button"
                                onClick={() => setExpandedDiscoverySection(null)}
                                aria-label="Zamknij Bibliotekę błędów"
                                className="w-7 h-7 rounded-full liquid-glass-overlay-tile liquid-glass-grounded flex items-center justify-center text-slate-300 hover:text-white cursor-pointer shrink-0"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            {/* Filtry kategorii (widoczne po rozwinięciu kapsułki Biblioteki) */}
                            <div className="flex flex-wrap gap-1.5 px-0.5">
                              <button
                                type="button"
                                onClick={() => {
                                  soundEffects.play('nav');
                                  setLibraryCategoryFilter('all');
                                  setLibraryVisibleCount(4);
                                }}
                                className={`px-2.5 py-1 rounded-full text-[10.5px] font-medium border transition-colors cursor-pointer flex items-center gap-1.5 liquid-glass-grounded ${
                                  libraryCategoryFilter === 'all'
                                    ? 'option-glass-selected border-cyan-400/70 text-white font-semibold'
                                    : 'liquid-glass-overlay-tile text-slate-200'
                                }`}
                              >
                                <span>Wszystkie</span>
                                <span className="text-[10px] opacity-80">{ERROR_LIBRARY_ENTRIES.length}</span>
                              </button>

                              {ERROR_LIBRARY_CATEGORIES.map((cat) => {
                                const count = ERROR_LIBRARY_ENTRIES.filter((e) => e.category === cat.id).length;
                                if (count === 0) return null;
                                const isActive = libraryCategoryFilter === cat.id;
                                return (
                                  <button
                                    key={cat.id}
                                    type="button"
                                    onClick={() => {
                                      soundEffects.play('nav');
                                      setLibraryCategoryFilter(cat.id);
                                      setLibraryVisibleCount(4);
                                    }}
                                    title={cat.description}
                                    className={`px-2.5 py-1 rounded-full text-[10.5px] font-medium border transition-colors cursor-pointer flex items-center gap-1.5 liquid-glass-grounded ${
                                      isActive
                                        ? 'option-glass-selected border-cyan-400/70 text-white font-semibold'
                                        : 'liquid-glass-overlay-tile text-slate-200'
                                    }`}
                                  >
                                    <span>{cat.shortLabel}</span>
                                    <span className="text-[10px] opacity-75">{count}</span>
                                  </button>
                                );
                              })}
                            </div>

                            {filteredLibraryEntries.length === 0 ? (
                              <div className="p-4 rounded-2xl liquid-glass-overlay-tile liquid-glass-grounded text-center space-y-2">
                                <p className="text-xs font-semibold text-white">
                                  Brak pasujących wpisów w Bibliotece dla „{librarySearchQuery}”
                                </p>
                                <div className="flex flex-wrap items-center justify-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setLibrarySearchQuery('');
                                      setLibraryCategoryFilter('all');
                                      setLibraryVisibleCount(4);
                                    }}
                                    className="px-3 py-1 rounded-full liquid-glass-overlay-tile liquid-glass-grounded text-[11px] text-slate-200 cursor-pointer"
                                  >
                                    Wyczyść filtry
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setIssueQuery(librarySearchQuery.trim());
                                      setSelectedLibraryTopic(null);
                                      setExpandedDiscoverySection(null);
                                      const textarea = document.getElementById('issueInput') as HTMLTextAreaElement | null;
                                      textarea?.focus();
                                    }}
                                    className="px-3 py-1 rounded-full option-glass-selected liquid-glass-grounded border border-cyan-400/50 text-[11px] font-semibold text-white inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <span>Wstaw do pola poniżej</span>
                                    <ArrowRight className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  {filteredLibraryEntries.slice(0, libraryVisibleCount).map((entry) => {
                                    const Icon = SUPPORT_ICON_MAP[entry.iconName] || Wrench;
                                    const isSelected = selectedLibraryTopic?.id === entry.id;
                                    const catMeta = ERROR_LIBRARY_CATEGORIES.find((c) => c.id === entry.category);
                                    const pillLabel = entry.errorCode || catMeta?.shortLabel || entry.categoryLabel;
                                    return (
                                      <button
                                        key={entry.id}
                                        type="button"
                                        onClick={() => handleSelectProblemForDiagnosis(entry)}
                                        className={`p-2.5 sm:p-3 rounded-2xl border text-left transition-colors duration-200 flex flex-col gap-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70 liquid-glass-grounded ${
                                          isSelected
                                            ? 'option-glass-selected border-cyan-400/75 text-white'
                                            : 'liquid-glass-overlay-tile text-slate-200'
                                        }`}
                                      >
                                        <div className="flex items-center justify-between gap-2 w-full">
                                          <div className="flex items-center gap-2 min-w-0">
                                            <div className="w-6 h-6 rounded-lg bg-cyan-500/15 border border-cyan-400/25 flex items-center justify-center text-cyan-300 shrink-0">
                                              <Icon className="w-3.5 h-3.5" />
                                            </div>
                                            <h4 className="text-[11px] sm:text-xs font-semibold text-white leading-snug line-clamp-1">
                                              {entry.title}
                                            </h4>
                                          </div>
                                          <span
                                            className="text-[9.5px] font-mono px-2 py-0.5 rounded-full bg-white/[0.07] border border-cyan-400/25 text-cyan-200 shrink-0 max-w-[100px] truncate"
                                            title={pillLabel}
                                          >
                                            {pillLabel}
                                          </span>
                                        </div>
                                        <p className="text-[10.5px] text-slate-300/90 leading-snug line-clamp-2">
                                          {entry.shortExplanation}
                                        </p>
                                      </button>
                                    );
                                  })}
                                </div>

                                {filteredLibraryEntries.length > 4 && (
                                  <div className="flex items-center justify-center gap-2 pt-0.5 pb-1">
                                    {libraryVisibleCount < filteredLibraryEntries.length && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          soundEffects.play('click');
                                          setLibraryVisibleCount((prev) => prev + 4);
                                        }}
                                        className="px-3.5 py-1.5 rounded-full liquid-glass-overlay-tile liquid-glass-grounded text-[11px] font-semibold text-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
                                      >
                                        <span>
                                          Pokaż więcej (+{Math.min(4, filteredLibraryEntries.length - libraryVisibleCount)})
                                        </span>
                                        <ChevronDown className="w-3.5 h-3.5 text-cyan-300" />
                                      </button>
                                    )}
                                    {libraryVisibleCount > 4 && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          soundEffects.play('click');
                                          setLibraryVisibleCount(4);
                                        }}
                                        className="px-3 py-1.5 rounded-full liquid-glass-overlay-tile liquid-glass-grounded text-[11px] text-slate-300 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                                      >
                                        <span>Zwiń listę</span>
                                        <ChevronUp className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  {/* FORMULARZ OPISU PROBLEMU + KAPSUŁKOWE POLA SZCZEGÓŁÓW TECHNICZNYCH (BEZ ZEWNĘTRZNYCH/WEWNĘTRZNYCH MARGINESÓW) */}
                  <form
                    ref={formRef}
                    onSubmit={handleDiagnose}
                    onPaste={handleSupportPaste}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (!isDraggingAttachment) setIsDraggingAttachment(true);
                    }}
                    onDragLeave={() => setIsDraggingAttachment(false)}
                    onDrop={handleDropAttachment}
                    style={{ borderColor: isDraggingAttachment ? 'rgba(34, 211, 238, 0.65)' : undefined }}
                    className="liquid-glass liquid-glass-grounded rounded-3xl p-5 sm:p-6 border border-white/15 flex flex-col gap-3.5 m-0 shadow-xl"
                  >
                    {selectedLibraryTopic && (
                      <div className="flex flex-wrap items-center justify-between gap-2 py-1.5 px-3.5 rounded-full liquid-glass liquid-glass-grounded border border-cyan-400/35 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <BookOpen className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                          <span className="text-slate-200 truncate">
                            Wybrany problem: <strong className="text-white">{selectedLibraryTopic.title}</strong>
                          </span>
                          {selectedLibraryTopic.errorCode && (
                            <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-white/[0.08] border border-cyan-400/30 text-cyan-200 shrink-0">
                              {selectedLibraryTopic.errorCode}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedLibraryTopic(null);
                            setIssueQuery('');
                            soundEffects.play('click');
                          }}
                          className="px-2 py-0.5 rounded-full bg-white/[0.06] hover:bg-white/[0.14] text-[11px] text-slate-200 hover:text-white inline-flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
                        >
                          <X className="w-3 h-3" />
                          <span>Wyczyść</span>
                        </button>
                      </div>
                    )}

                    <div className="flex flex-col gap-2 m-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label htmlFor="issueInput" className="text-xs font-semibold text-[var(--text-secondary)] block">
                          Opis usterki lub treść komunikatu błędu:
                        </label>
                        <span className="text-[11px] text-slate-400 hidden sm:inline">
                          Schowek: Ctrl+V
                        </span>
                      </div>
                      <textarea
                        id="issueInput"
                        value={issueQuery}
                        onChange={(e) => {
                          setIssueQuery(e.target.value);
                          if (formValidationError) setFormValidationError(null);
                          if (diagnosisError && !diagnosisErrorRetryable) setDiagnosisError(null);
                          if (selectedLibraryTopic && !e.target.value.trim()) {
                            setSelectedLibraryTopic(null);
                          }
                        }}
                        onPaste={handleSupportPaste}
                        placeholder="Opisz problem techniczny (np. co się stało, kod błędu, urządzenie i system, lub naciśnij Ctrl+V, aby wkleić zrzut ekranu ze schowka)..."
                        rows={4}
                        className="block w-full m-0 theme-input border border-subtle rounded-2xl p-4 text-sm focus:outline-none focus:border-cyan-500 transition-colors resize-y select-text min-h-[110px] font-mono leading-relaxed"
                      />
                    </div>

                    {/* Opcjonalne ustrukturyzowane pola kontekstowe w kształcie kapsułek (żadne nie jest obowiązkowe) */}
                    <div className="flex flex-col gap-2.5 m-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          aria-expanded={showOptionalDetails}
                          aria-controls="support-optional-details-panel"
                          onClick={() => {
                            soundEffects.play('nav');
                            setShowOptionalDetails((prev) => !prev);
                          }}
                          className="px-3.5 py-1.5 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/12 text-[11px] font-medium text-slate-200 hover:text-white inline-flex items-center gap-2 transition-colors cursor-pointer"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-300" />
                          <span>Szczegóły techniczne (opcjonalne)</span>
                          {filledContextCount > 0 && (
                            <span className="px-1.5 py-0.2 rounded-full bg-cyan-500/20 border border-cyan-400/35 text-cyan-200 text-[10px] font-semibold">
                              {filledContextCount}/5 aktywne dla AI
                            </span>
                          )}
                          <ChevronDown
                            className={`w-3 h-3 text-slate-400 transition-transform duration-200 ${
                              showOptionalDetails ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                      </div>

                      <AnimatePresence initial={false}>
                        {showOptionalDetails && (
                          <motion.div
                            id="support-optional-details-panel"
                            key="optional-context-fields"
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={{ opacity: 0, height: 0 }}
                            transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                            className="overflow-hidden m-0"
                          >
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 m-0">
                              <div className="flex flex-col gap-1 m-0">
                                <label htmlFor="supportDeviceOs" className="text-[11px] font-medium text-slate-300 pl-2 block">
                                  Urządzenie i system operacyjny
                                </label>
                                <input
                                  id="supportDeviceOs"
                                  type="text"
                                  value={contextFields.deviceOrOs || ''}
                                  onChange={(e) => {
                                    setFormValidationError(null);
                                    setContextFields((prev) => ({ ...prev, deviceOrOs: e.target.value }));
                                  }}
                                  placeholder="Np. Laptop Dell, Windows 11 24H2 / iPhone 15 iOS 18"
                                  className="w-full m-0 theme-input bg-slate-950/35 border border-white/15 rounded-full px-4 py-2 text-xs backdrop-blur-xl focus:outline-none focus:border-cyan-400/75 transition-colors"
                                />
                              </div>

                              <div className="flex flex-col gap-1 m-0">
                                <label htmlFor="supportErrorCode" className="text-[11px] font-medium text-slate-300 pl-2 block">
                                  Kod błędu lub dokładny komunikat
                                </label>
                                <input
                                  id="supportErrorCode"
                                  type="text"
                                  value={contextFields.errorCodeOrMessage || ''}
                                  onChange={(e) => {
                                    setFormValidationError(null);
                                    setContextFields((prev) => ({ ...prev, errorCodeOrMessage: e.target.value }));
                                  }}
                                  placeholder="Np. 0x80070005, DNS_PROBE_FINISHED_NXDOMAIN, HTTP 502"
                                  className="w-full m-0 theme-input bg-slate-950/35 border border-white/15 rounded-full px-4 py-2 text-xs font-mono backdrop-blur-xl focus:outline-none focus:border-cyan-400/75 transition-colors"
                                />
                              </div>

                              <div className="flex flex-col gap-1 m-0">
                                <label htmlFor="supportExpected" className="text-[11px] font-medium text-slate-300 pl-2 block">
                                  Czego oczekiwałeś / jak powinno działać
                                </label>
                                <input
                                  id="supportExpected"
                                  type="text"
                                  value={contextFields.expectedBehavior || ''}
                                  onChange={(e) => {
                                    setFormValidationError(null);
                                    setContextFields((prev) => ({ ...prev, expectedBehavior: e.target.value }));
                                  }}
                                  placeholder="Np. Połączenie z uczelnianym Wi-Fi i otwarcie portalu USOS"
                                  className="w-full m-0 theme-input bg-slate-950/35 border border-white/15 rounded-full px-4 py-2 text-xs backdrop-blur-xl focus:outline-none focus:border-cyan-400/75 transition-colors"
                                />
                              </div>

                              <div className="flex flex-col gap-1 m-0">
                                <label htmlFor="supportStartedWhen" className="text-[11px] font-medium text-slate-300 pl-2 block">
                                  Od kiedy występuje / po jakiej zmianie
                                </label>
                                <input
                                  id="supportStartedWhen"
                                  type="text"
                                  value={contextFields.startedWhen || ''}
                                  onChange={(e) => {
                                    setFormValidationError(null);
                                    setContextFields((prev) => ({ ...prev, startedWhen: e.target.value }));
                                  }}
                                  placeholder="Np. Od wczoraj wieczorem po aktualizacji systemu / sterownika"
                                  className="w-full m-0 theme-input bg-slate-950/35 border border-white/15 rounded-full px-4 py-2 text-xs backdrop-blur-xl focus:outline-none focus:border-cyan-400/75 transition-colors"
                                />
                              </div>

                              <div className="flex flex-col gap-1 sm:col-span-2 m-0">
                                <label htmlFor="supportAttempted" className="text-[11px] font-medium text-slate-300 pl-2 block">
                                  Podjęte już działania / dotychczasowe próby naprawy
                                </label>
                                <input
                                  id="supportAttempted"
                                  type="text"
                                  value={contextFields.attemptedActions || ''}
                                  onChange={(e) => {
                                    setFormValidationError(null);
                                    setContextFields((prev) => ({ ...prev, attemptedActions: e.target.value }));
                                  }}
                                  placeholder="Np. Restart laptopa i routera, próba w oknie incognito — bez skutku"
                                  className="w-full m-0 theme-input bg-slate-950/35 border border-white/15 rounded-full px-4 py-2 text-xs backdrop-blur-xl focus:outline-none focus:border-cyan-400/75 transition-colors"
                                />
                              </div>

                              <p className="sm:col-span-2 m-0 pl-2 text-[10.5px] text-slate-400 leading-relaxed">
                                Wpisane szczegóły trafiają bezpośrednio do analizy AI i raportu (żadne pole nie jest obowiązkowe).
                              </p>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>

                    {/* Stany załączników (czytelna lista przesyłanych plików lub zwięzła informacja o obsługiwanych formatach) */}
                    {isProcessingAttachment && (
                      <div
                        role="status"
                        aria-live="polite"
                        className="py-2 px-3.5 rounded-full liquid-glass liquid-glass-grounded border border-cyan-400/30 flex items-center gap-2 text-xs text-cyan-200 m-0"
                      >
                        <Loader2 className={`w-3.5 h-3.5 ${spinClass} shrink-0`} />
                        <span>Sprawdzanie i przygotowywanie załącznika do analizy AI...</span>
                      </div>
                    )}

                    {selectedAttachments.length > 0 ? (
                      <div className="flex flex-col gap-2 m-0">
                        {selectedAttachments.map((att, idx) => {
                          const isImg = att.type === 'image';
                          const lineCount = !isImg && att.content ? att.content.split(/\r?\n/).length : 0;
                          return (
                            <div
                              key={att.id || `${att.name}-${idx}`}
                              className="p-2.5 px-3.5 rounded-full smoked-liquid-glass liquid-glass-grounded border border-cyan-400/30 flex items-center justify-between gap-3 text-xs text-white shadow-md m-0"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                {isImg && att.url ? (
                                  <img
                                    src={att.url}
                                    alt={att.name}
                                    className="w-8 h-8 rounded-full object-cover border border-white/15 shrink-0"
                                  />
                                ) : (
                                  <div className="w-8 h-8 rounded-full bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center text-cyan-300 shrink-0">
                                    <FileText className="w-3.5 h-3.5" />
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <span className="truncate font-medium block text-white">{att.name}</span>
                                  <span className="text-[10px] text-slate-300 flex flex-wrap items-center gap-1.5">
                                    <span>{isImg ? 'Zrzut ekranu (Vision AI)' : `Plik tekstowy / log (${lineCount} linii)`}</span>
                                    {typeof att.size === 'number' && att.size > 0 && (
                                      <span>• {formatBytesCompact(att.size)}</span>
                                    )}
                                    <span className="text-emerald-300 font-medium">• Gotowy do wysyłki</span>
                                  </span>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedAttachments((prev) => prev.filter((_, i) => i !== idx));
                                  setAttachmentError(null);
                                }}
                                className="w-7 h-7 rounded-full smoked-liquid-glass liquid-glass-grounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                                title="Usuń załącznik"
                                aria-label={`Usuń załącznik ${att.name}`}
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      !isProcessingAttachment && (
                        <p className="m-0 text-[11px] text-slate-400 leading-relaxed">
                          Możesz załączyć lub upuścić tu do {MAX_SUPPORT_ATTACHMENTS} plików: zrzuty ekranu (PNG, JPG, WEBP do 5 MB) oraz logi tekstowe (.txt, .log, .json, .csv, .md do 1 MB).
                        </p>
                      )
                    )}

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 m-0">
                      <input
                        type="file"
                        ref={fileInputRef}
                        multiple
                        onChange={handleFileUpload}
                        accept={SUPPORT_FILE_INPUT_ACCEPT}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={selectedAttachments.length >= MAX_SUPPORT_ATTACHMENTS || isProcessingAttachment}
                        className="flex items-center space-x-2 px-4 py-2 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-xs text-slate-200 hover:text-white backdrop-blur-xl shadow-[inset_0_1px_1px_rgba(255,255,255,0.15),0_4px_12px_rgba(0,0,0,0.2)] transition-colors cursor-pointer disabled:opacity-45 self-start sm:self-auto"
                      >
                        <Paperclip className="w-3.5 h-3.5 text-slate-300" />
                        <span>
                          {selectedAttachments.length > 0
                            ? `Dodaj kolejny plik (${selectedAttachments.length}/${MAX_SUPPORT_ATTACHMENTS})`
                            : 'Załącz zrzut ekranu lub plik logów'}
                        </span>
                      </button>

                      <button
                        type="submit"
                        disabled={!hasAnyDiagnosticInput(issueQuery, contextFields, selectedAttachments.length) || isDiagnosing || isProcessingAttachment}
                        className="liquid-glass-button-primary flex items-center space-x-2 px-6 py-2.5 rounded-full text-white text-xs font-semibold disabled:opacity-40 transition-colors cursor-pointer min-h-[42px] shadow-lg self-end sm:self-auto"
                      >
                        <Sparkles className="w-4 h-4" />
                        <span>{isDiagnosing ? 'Diagnozowanie...' : 'Utwórz diagnozę problemu'}</span>
                      </button>
                    </div>
                  </form>
                </div>
              ) : (
                /* WYNIKI DIAGNOSTYKI TECHNICZNEJ — 10-OBSZAROWY CZYTELNY RAPORT (Stage 8) */
                <div className={`space-y-8 ${fadeInClass} pb-10`}>
                  {/* OBSZAR 1: OPIS PROBLEMU, KONTEKST I ZAŁĄCZNIKI + OBSZAR 2: PODSUMOWANIE DIAGNOSTYCZNE */}
                  {/* SEKCJA 1: PODSUMOWANIE PROBLEMU (Priorytet 11.1 & 11.5) */}
                  <div className="p-6 sm:p-7 rounded-3xl liquid-glass liquid-glass-grounded border border-white/15 space-y-5 shadow-xl">
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] uppercase font-bold tracking-wider px-2.5 py-1 rounded-full smoked-liquid-glass liquid-glass-grounded border border-cyan-400/30 text-cyan-300">
                          {getSupportCategoryLabel(diagnosisResult.category)}
                        </span>
                        <span
                          className={`text-[10.5px] font-semibold px-2.5 py-1 rounded-full border ${
                            diagnosisResult.status === 'resolved'
                              ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                              : 'bg-cyan-500/15 text-cyan-200 border-cyan-400/35'
                          }`}
                        >
                          {diagnosisResult.status === 'resolved' ? 'Rozwiązano' : 'Diagnoza ukończona (100%)'}
                        </span>
                      </div>
                    </div>

                    {/* 1. Opis zgłoszenia wraz z edytowalnym tytułem AI */}
                    <div className="space-y-2.5">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-cyan-300/90 block">
                        1. Opis zgłoszenia
                      </span>
                      {editingReportTitle ? (
                        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                          <input
                            type="text"
                            value={reportTitleDraft}
                            onChange={(e) => setReportTitleDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                const rTitle = resolveSupportDisplayTitle(diagnosisResult, undefined, diagnosisResult.query);
                                void handleRenameSupportTitle(
                                  diagnosisResult.id,
                                  diagnosisResult.diagnosticId || diagnosisResult.id,
                                  rTitle,
                                  reportTitleDraft
                                );
                              }
                              if (e.key === 'Escape') {
                                setEditingReportTitle(false);
                              }
                            }}
                            autoFocus
                            maxLength={120}
                            aria-label="Edytuj tytuł raportu"
                            className="flex-1 min-w-0 w-full sm:w-auto sm:min-w-[220px] px-4 py-2 rounded-full liquid-glass-input text-sm sm:text-base font-bold text-white focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const rTitle = resolveSupportDisplayTitle(diagnosisResult, undefined, diagnosisResult.query);
                              void handleRenameSupportTitle(
                                diagnosisResult.id,
                                diagnosisResult.diagnosticId || diagnosisResult.id,
                                rTitle,
                                reportTitleDraft
                              );
                            }}
                            aria-label="Zapisz tytuł raportu"
                            className="w-8 h-8 rounded-full smoked-liquid-glass liquid-glass-grounded border border-emerald-400/40 text-emerald-300 hover:text-white flex items-center justify-center cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingReportTitle(false)}
                            aria-label="Anuluj edycję tytułu raportu"
                            className="w-8 h-8 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/15 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-3">
                          <h2 className="text-lg sm:text-xl font-bold text-[var(--text-primary)] leading-snug m-0">
                            <TypewriterTitle
                              title={resolveSupportDisplayTitle(diagnosisResult, undefined, diagnosisResult.query)}
                              animateFrom={
                                renameHistoryAnim &&
                                (renameHistoryAnim.id === diagnosisResult.id ||
                                  (Boolean(diagnosisResult.diagnosticId) &&
                                    renameHistoryAnim.id === diagnosisResult.diagnosticId))
                                  ? renameHistoryAnim.from
                                  : undefined
                              }
                            />
                          </h2>
                          {!isLockedByMode && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingReportTitle(true);
                              setReportTitleDraft(
                                resolveSupportDisplayTitle(diagnosisResult, undefined, diagnosisResult.query)
                              );
                            }}
                            aria-label="Edytuj tytuł raportu"
                            title="Edytuj tytuł"
                            className="w-8 h-8 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/15 hover:border-cyan-400/45 text-slate-400 hover:text-cyan-200 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          )}
                        </div>
                      )}

                      <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed m-0">
                        {diagnosisResult.query}
                      </p>
                    </div>

                    {diagnosisResult.contextFields && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-medium text-slate-400 mr-1">
                          Uwzględnione szczegóły techniczne:
                        </span>
                        {diagnosisResult.contextFields.deviceOrOs && (
                          <span className="px-2.5 py-0.5 rounded-full bg-white/[0.07] border border-white/15 text-[11px] text-slate-200">
                            Sprzęt / OS: {diagnosisResult.contextFields.deviceOrOs}
                          </span>
                        )}
                        {diagnosisResult.contextFields.errorCodeOrMessage && (
                          <span className="px-2.5 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/30 text-[11px] font-mono text-cyan-200">
                            Kod: {diagnosisResult.contextFields.errorCodeOrMessage}
                          </span>
                        )}
                        {diagnosisResult.contextFields.startedWhen && (
                          <span className="px-2.5 py-0.5 rounded-full bg-white/[0.07] border border-white/15 text-[11px] text-slate-200">
                            Od kiedy: {diagnosisResult.contextFields.startedWhen}
                          </span>
                        )}
                        {diagnosisResult.contextFields.expectedBehavior && (
                          <span className="px-2.5 py-0.5 rounded-full bg-white/[0.07] border border-white/15 text-[11px] text-slate-200">
                            Cel: {diagnosisResult.contextFields.expectedBehavior}
                          </span>
                        )}
                        {diagnosisResult.contextFields.attemptedActions && (
                          <span className="px-2.5 py-0.5 rounded-full bg-white/[0.07] border border-white/15 text-[11px] text-slate-200">
                            Wykluczone próby: {diagnosisResult.contextFields.attemptedActions}
                          </span>
                        )}
                      </div>
                    )}

                    {diagnosisResult.processedAttachments && diagnosisResult.processedAttachments.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-medium text-slate-400 mr-1">
                          Przeanalizowane załączniki:
                        </span>
                        {diagnosisResult.processedAttachments
                          .filter((att) => att.status === 'analyzed')
                          .map((att, aIdx) => (
                            <span
                              key={`${att.name}-${aIdx}`}
                              className="px-2.5 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/30 text-[11px] text-cyan-200 inline-flex items-center gap-1"
                            >
                              <Paperclip className="w-3 h-3" />
                              <span>{att.name}</span>
                            </span>
                          ))}
                      </div>
                    )}

                    {/* 2. Podsumowanie diagnostyczne i mechanizm usterki */}
                    {(diagnosisResult.summaryOfProblem || diagnosisResult.detailedExplanation) && (
                      <div className="p-5 rounded-2xl liquid-glass-card liquid-glass-grounded border border-white/12 space-y-3">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-2">
                          <Cpu className="w-4 h-4 text-cyan-400 shrink-0" />
                          <span>2. Podsumowanie diagnostyczne i mechanizm problemu</span>
                        </span>
                        {diagnosisResult.summaryOfProblem && (
                          <p className="text-xs sm:text-sm text-[var(--text-primary)] leading-relaxed m-0">
                            {diagnosisResult.summaryOfProblem}
                          </p>
                        )}
                        {/* SEKCJA 3: SZCZEGÓŁOWE WYJAŚNIENIE MECHANIZMU USTERKI (Priorytet 11.1 — bez sztywnych atrap) */}
                        {diagnosisResult.detailedExplanation && (
                          <div className="space-y-1.5 pt-1">
                            <span className="text-[11px] font-semibold text-cyan-300/90 block">
                              Szczegółowe wyjaśnienie mechanizmu usterki:
                            </span>
                            <p className="text-xs text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed m-0">
                              {diagnosisResult.detailedExplanation}
                            </p>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="p-4 rounded-2xl liquid-glass-card liquid-glass-grounded border border-cyan-500/20 text-xs text-[var(--text-secondary)] flex items-start space-x-3">
                      <Info className="w-4 h-4 text-cyan-400 flex-shrink-0 mt-0.5" />
                      <p className="leading-relaxed m-0">{diagnosisResult.disclaimer}</p>
                    </div>
                  </div>

                  {/* OBSZAR 3: HIPOTEZY ŹRÓDŁOWE (SEKCJA 2: ZIDENTYFIKOWANE PRZYCZYNY ŹRÓDŁOWE) */}
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center space-x-2">
                        <AlertTriangle className="w-4 h-4 text-amber-400" />
                        <span aria-label="Zidentyfikowane przyczyny źródłowe">3. Hipotezy źródłowe ({reportHypothesisSummary.compactLabel}):</span>
                      </span>
                      <button
                        type="button"
                        aria-expanded={showReevaluateInput}
                        aria-controls="support-reevaluate-panel"
                        onClick={() => {
                          setShowReevaluateInput((prev) => !prev);
                          setReevaluationError(null);
                        }}
                        className="text-xs font-medium text-cyan-400 hover:text-cyan-300 flex items-center space-x-1 transition-colors cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>{showReevaluateInput ? 'Anuluj weryfikację' : 'Zweryfikuj przyczyny ponownie z AI'}</span>
                      </button>
                    </div>

                    {/* Uczciwy bilans dowodów oraz niepewności diagnozy */}
                    {(diagnosisResult.evidenceOverview || diagnosisResult.uncertaintySummary) && (
                      <div className="p-3.5 rounded-2xl liquid-glass-card liquid-glass-grounded border border-white/12 text-xs space-y-1.5">
                        {diagnosisResult.evidenceOverview && (
                          <p className="text-slate-200 leading-relaxed m-0">
                            <strong className="text-cyan-300 mr-1.5">Podstawa dowodowa:</strong>
                            {diagnosisResult.evidenceOverview}
                          </p>
                        )}
                        {diagnosisResult.uncertaintySummary && (
                          <p className="text-amber-200/90 leading-relaxed m-0">
                            <strong className="text-amber-300 mr-1.5">Obszar niepewności:</strong>
                            {diagnosisResult.uncertaintySummary}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Uczciwy komunikat błędu ponownej weryfikacji w stylu Liquid Glass (bez zmyślonych fallbacków) */}
                    {reevaluationError && (
                      <div
                        role="alert"
                        aria-live="assertive"
                        className={`px-4 py-2.5 rounded-full liquid-glass-error liquid-glass-grounded flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 text-xs text-rose-100 ${fadeInClass}`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <AlertTriangle className="w-3.5 h-3.5 text-rose-200 shrink-0" />
                          <span className="leading-snug">{reevaluationError}</span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {reevaluationErrorRetryable && (
                            <button
                              type="button"
                              onClick={handleReevaluateCauses}
                              disabled={isReevaluatingCauses}
                              className="px-3 py-1 rounded-full liquid-glass-error-button liquid-glass-grounded text-white text-[11px] font-semibold cursor-pointer"
                            >
                              Ponów próbę
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setReevaluationError(null)}
                            aria-label="Zamknij błąd ponownej weryfikacji"
                            className="w-6 h-6 rounded-full liquid-glass-error-button liquid-glass-grounded text-white flex items-center justify-center cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Formularz ponownej weryfikacji przyczyn przez AI (Priorytet 11.3 & Etap 5) */}
                    {showReevaluateInput && (
                      <div
                        id="support-reevaluate-panel"
                        className={`p-5 rounded-2xl liquid-glass-overlay-tile liquid-glass-grounded border border-cyan-400/35 space-y-3.5 ${fadeInClass} text-xs`}
                      >
                        <div className="flex items-center space-x-2 text-cyan-300 font-semibold">
                          <Sparkles className="w-4 h-4" />
                          <span>Pogłębiona ponowna analiza przyczyn</span>
                        </div>
                        <p className="text-[var(--text-secondary)] leading-relaxed m-0">
                          Możesz podać dodatkowe spostrzeżenia, nowe kody błędów lub logi, aby AI ponownie zweryfikowało hipotezy względem zapisu tej diagnozy i odnotowało różnice wersji:
                        </p>
                        <textarea
                          value={reevaluateUserNotes}
                          onChange={(e) => setReevaluateUserNotes(e.target.value)}
                          placeholder="Wpisz dodatkowe obserwacje (np. 'W trybie awaryjnym problem nie występuje')..."
                          aria-label="Dodatkowe obserwacje do ponownej weryfikacji przyczyn"
                          className="w-full h-22 p-3.5 rounded-2xl liquid-glass-input text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] resize-none focus:outline-none"
                        />
                        <div className="flex justify-end space-x-2.5">
                          <button
                            type="button"
                            onClick={() => setShowReevaluateInput(false)}
                            className="px-4 py-1.5 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/15 text-[var(--text-secondary)] hover:text-white cursor-pointer transition-colors"
                          >
                            Anuluj
                          </button>
                          <button
                            type="button"
                            onClick={handleReevaluateCauses}
                            disabled={isReevaluatingCauses}
                            className="px-4 py-1.5 rounded-full liquid-glass-button liquid-glass-grounded bg-cyan-500/20 text-cyan-200 border border-cyan-400/45 font-semibold flex items-center space-x-1.5 cursor-pointer disabled:opacity-50"
                          >
                            {isReevaluatingCauses ? (
                              <>
                                <Loader2 className={`w-3.5 h-3.5 ${spinClass} text-cyan-400`} />
                                <span>Weryfikuję przyczyny...</span>
                              </>
                            ) : (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>Uruchom analizę</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Klikalna lista hipotez źródłowych — wybór jednej otwiera jej dedykowaną procedurę naprawczą */}
                    <div className="grid grid-cols-1 gap-3.5" role="list" aria-label="Hipotezy źródłowe">
                      {diagnosisResult.possibleCauses.map((cause, idx) => {
                        const strengthKey = normalizeEvidenceStrength(cause);
                        const strengthLabel = EVIDENCE_STRENGTH_LABELS[strengthKey];
                        const strengthColor =
                          strengthKey === 'mocne_dowody'
                            ? 'bg-emerald-500/15 text-emerald-200 border-emerald-400/30'
                            : strengthKey === 'poszlaki'
                              ? 'bg-amber-500/15 text-amber-200 border-amber-400/30'
                              : 'bg-sky-500/15 text-sky-200 border-sky-400/30';
                        const hyKey = getCauseProcedureKey(cause, idx);
                        const canonicalDiagId = diagnosisResult.diagnosticId || diagnosisResult.id;
                        const hyDeepenKey = getHypothesisDeepenKey(canonicalDiagId, cause, idx);
                        const isSelectedHypothesis = activeProcedureContext?.hypothesisKey === hyKey;
                        const causeStepsCount =
                          Array.isArray(cause.steps) && cause.steps.length > 0
                            ? cause.steps.length
                            : idx === 0
                              ? (diagnosisResult.safeSteps || []).length
                              : 0;
                        const hyDeep = deepenedHypotheses[hyDeepenKey] || cause.deepenedAnalysis;
                        const isLoadingHyDeep = !!deepeningHypothesisLoading[hyDeepenKey];
                        const isExpandedHyDeep = !!expandedDeepHypotheses[hyDeepenKey];
                        const hyDeepError = deepenHypothesisErrors[hyDeepenKey];

                        return (
                          <div
                            key={cause.hypothesisId || idx}
                            className={`p-5 rounded-2xl border space-y-3.5 transition-colors duration-200 liquid-glass-grounded ${
                              isSelectedHypothesis
                                ? 'liquid-glass-overlay-tile border-cyan-400/75 shadow-lg shadow-cyan-500/10'
                                : 'liquid-glass-card border-subtle hover:border-cyan-400/40'
                            }`}
                          >
                            <button
                              type="button"
                              aria-pressed={isSelectedHypothesis}
                              onClick={() => handleSelectHypothesis(hyKey)}
                              className="w-full text-left space-y-3 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70 rounded-xl"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-1.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-semibold text-sm text-[var(--text-primary)]">
                                    {cause.cause}
                                  </span>
                                  {cause.isFact ? (
                                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                      ✓ Fakt z dowodów
                                    </span>
                                  ) : (
                                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300 border border-sky-500/30">
                                      🔍 Hipoteza
                                    </span>
                                  )}
                                  <span
                                    className={`text-[10px] font-semibold px-2.5 py-0.5 rounded-full border ${
                                      isSelectedHypothesis
                                        ? 'bg-cyan-500/25 text-cyan-100 border-cyan-400/60'
                                        : 'bg-white/[0.06] text-slate-300 border-white/15'
                                    }`}
                                  >
                                    {isSelectedHypothesis
                                      ? '✓ Wybrana hipoteza'
                                      : causeStepsCount > 0
                                        ? `Otwórz procedurę (${causeStepsCount})`
                                        : 'Wybierz hipotezę'}
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${strengthColor}`}>
                                    {strengthLabel}
                                  </span>
                                  {typeof cause.confidencePercent === 'number' && cause.confidencePercent > 0 && (
                                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-300 border border-cyan-500/20">
                                      {cause.confidencePercent}% z danych
                                    </span>
                                  )}
                                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${likelihoodBadges[cause.likelihood]?.color}`}>
                                    {likelihoodBadges[cause.likelihood]?.label}
                                  </span>
                                </div>
                              </div>
                              <p className="text-xs text-[var(--text-secondary)] leading-relaxed m-0">
                                {cause.description}
                              </p>

                              {cause.supportingEvidence && cause.supportingEvidence.length > 0 && (
                                <div className="text-[11px] text-emerald-200/90 space-y-0.5 pt-0.5">
                                  <span className="font-semibold text-emerald-300 block">Dowody z przekazanych danych:</span>
                                  <ul className="list-disc pl-4 space-y-0.5">
                                    {cause.supportingEvidence.map((ev, evIdx) => (
                                      <li key={evIdx}>{ev}</li>
                                    ))}
                                  </ul>
                                </div>
                              )}

                              {(cause.uncertaintyNote || (cause.missingInfoForCause && cause.missingInfoForCause.length > 0)) && (
                                <div className="text-[11px] text-amber-200/85 bg-amber-500/[0.06] border border-amber-400/20 rounded-xl p-3 space-y-1">
                                  {cause.uncertaintyNote && (
                                    <p className="m-0">
                                      <strong className="text-amber-300 mr-1">Niepewność:</strong>
                                      {cause.uncertaintyNote}
                                    </p>
                                  )}
                                  {cause.missingInfoForCause && cause.missingInfoForCause.length > 0 && (
                                    <p className="m-0 text-slate-300">
                                      <strong className="text-amber-200 mr-1">Co pozwoli rozstrzygnąć:</strong>
                                      {cause.missingInfoForCause.join(' • ')}
                                    </p>
                                  )}
                                </div>
                              )}
                            </button>

                            {/* Poziom 1 Deepen with AI: pogłębienie konkretnej hipotezy źródłowej */}
                            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                              <button
                                type="button"
                                onClick={() => handleDeepenHypothesis(cause, idx)}
                                disabled={isLoadingHyDeep}
                                aria-expanded={Boolean(hyDeep && isExpandedHyDeep)}
                                aria-controls={`support-hypothesis-deepen-${hyDeepenKey}`}
                                className="px-3.5 py-1.5 rounded-full liquid-glass-button liquid-glass-grounded border border-cyan-400/30 text-[11.5px] font-semibold text-cyan-200 hover:text-white inline-flex items-center gap-2 cursor-pointer disabled:opacity-55 transition-colors"
                              >
                                {isLoadingHyDeep ? (
                                  <>
                                    <Loader2 className={`w-3.5 h-3.5 ${spinClass} text-cyan-400`} />
                                    <span>Pogłębiam hipotezę z AI...</span>
                                  </>
                                ) : hyDeep ? (
                                  <>
                                    <Sparkles className="w-3.5 h-3.5 text-cyan-300" />
                                    <span>{isExpandedHyDeep ? 'Ukryj analizę hipotezy' : 'Pokaż analizę hipotezy (AI)'}</span>
                                    {isExpandedHyDeep ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                  </>
                                ) : (
                                  <>
                                    <Sparkles className="w-3.5 h-3.5 text-cyan-300" />
                                    <span>Pogłęb hipotezę z AI</span>
                                  </>
                                )}
                              </button>

                              {hyDeep?.researchConducted && hyDeep.sources && hyDeep.sources.length > 0 && (
                                <span className="text-[10.5px] px-2.5 py-1 rounded-full smoked-liquid-glass liquid-glass-grounded border border-emerald-400/30 text-emerald-200">
                                  Zweryfikowano źródła sieciowe ({hyDeep.sources.length})
                                </span>
                              )}
                            </div>

                            {/* Niezależny stan błędu i ponowienia dla Poziomu 1 (hipoteza) */}
                            {hyDeepError && (
                              <div
                                role="alert"
                                aria-live="assertive"
                                className="p-3.5 rounded-2xl liquid-glass-error liquid-glass-grounded flex flex-wrap items-center justify-between gap-2.5 text-xs text-rose-100"
                              >
                                <span className="leading-relaxed flex-1 min-w-0">{hyDeepError.message}</span>
                                <div className="flex items-center gap-2 shrink-0">
                                  {hyDeepError.retryable && (
                                    <button
                                      type="button"
                                      onClick={() => handleDeepenHypothesis(cause, idx, true)}
                                      className="px-3 py-1 rounded-full liquid-glass-button liquid-glass-grounded border border-white/25 text-[11px] font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                                    >
                                      <RotateCcw className="w-3 h-3" />
                                      <span>Spróbuj ponownie</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDeepenHypothesisErrors((prev) => {
                                        const next = { ...prev };
                                        delete next[hyDeepenKey];
                                        return next;
                                      })
                                    }
                                    aria-label="Zamknij błąd pogłębiania hipotezy"
                                    className="w-6 h-6 rounded-full liquid-glass-error-button liquid-glass-grounded text-white flex items-center justify-center cursor-pointer"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Rozwinięta karta Poziomu 1: Analiza hipotezy z AI */}
                            {isExpandedHyDeep && hyDeep && (
                              <div
                                id={`support-hypothesis-deepen-${hyDeepenKey}`}
                                className={`p-4 sm:p-5 rounded-2xl smoked-liquid-glass liquid-glass-grounded border border-cyan-400/35 space-y-3 text-xs ${fadeInClass}`}
                              >
                                <div className="flex items-center gap-2 text-cyan-300 font-bold uppercase tracking-wider text-[11px]">
                                  <Sparkles className="w-4 h-4 shrink-0" />
                                  <span>Pogłębiona analiza hipotezy źródłowej (Deep AI):</span>
                                </div>

                                <div className="space-y-2.5 text-[var(--text-primary)] leading-relaxed">
                                  <p className="m-0 font-medium">{hyDeep.summary}</p>
                                  {hyDeep.rootCauseMechanism && hyDeep.rootCauseMechanism !== hyDeep.summary && (
                                    <div className="p-3.5 rounded-2xl liquid-glass-card liquid-glass-grounded border border-white/12 space-y-1">
                                      <span className="font-semibold text-cyan-300 block">Mechanizm techniczny:</span>
                                      <p className="m-0 text-[var(--text-secondary)]">{hyDeep.rootCauseMechanism}</p>
                                    </div>
                                  )}
                                  {hyDeep.diagnosticIndicators && hyDeep.diagnosticIndicators.length > 0 && (
                                    <div className="p-3.5 rounded-2xl liquid-glass-card liquid-glass-grounded border border-emerald-400/20 space-y-1.5">
                                      <span className="font-semibold text-emerald-300 block">Wskaźniki potwierdzające tę hipotezę:</span>
                                      <ul className="list-disc pl-5 space-y-1 text-[var(--text-secondary)] m-0">
                                        {hyDeep.diagnosticIndicators.map((ind, iIdx) => (
                                          <li key={iIdx}>{ind}</li>
                                        ))}
                                      </ul>
                                    </div>
                                  )}
                                  {hyDeep.distinguishingTests && hyDeep.distinguishingTests.length > 0 && (
                                    <div className="p-3.5 rounded-2xl liquid-glass-card liquid-glass-grounded border border-indigo-400/20 space-y-1.5">
                                      <span className="font-semibold text-indigo-300 block">Jak odróżnić od pozostałych hipotez:</span>
                                      <ul className="list-disc pl-5 space-y-1 text-[var(--text-secondary)] m-0">
                                        {hyDeep.distinguishingTests.map((tst, tIdx) => (
                                          <li key={tIdx}>{tst}</li>
                                        ))}
                                      </ul>
                                    </div>
                                  )}
                                  {hyDeep.risksAndEdgeCases && hyDeep.risksAndEdgeCases.length > 0 && (
                                    <div className="p-3.5 rounded-2xl liquid-glass-card liquid-glass-grounded border border-amber-400/25 space-y-1.5">
                                      <span className="font-semibold text-amber-300 block">Ryzyka i wyjątki:</span>
                                      <ul className="list-disc pl-5 space-y-1 text-amber-100/90 m-0">
                                        {hyDeep.risksAndEdgeCases.map((rk, rIdx) => (
                                          <li key={rIdx}>{rk}</li>
                                        ))}
                                      </ul>
                                    </div>
                                  )}
                                  {hyDeep.sources && hyDeep.sources.length > 0 && (
                                    <div className="p-3.5 rounded-2xl liquid-glass-card liquid-glass-grounded border border-cyan-400/20 space-y-2">
                                      <span className="font-semibold text-cyan-300 block">Zweryfikowane źródła sieciowe:</span>
                                      <ul className="space-y-1.5 m-0 list-none pl-0">
                                        {hyDeep.sources.map((src, sIdx) => (
                                          <li key={sIdx}>
                                            <a
                                              href={src.url}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              className="inline-flex items-center gap-1.5 text-cyan-300 hover:text-cyan-100 underline decoration-cyan-400/40"
                                            >
                                              <span>{src.title}</span>
                                              <ExternalLink className="w-3 h-3 shrink-0" />
                                            </a>
                                          </li>
                                        ))}
                                      </ul>
                                    </div>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Historia ponownych analiz przyczyn wraz z różnicami między wersjami */}
                    {Array.isArray(diagnosisResult.causeReevaluations) && diagnosisResult.causeReevaluations.length > 0 && (
                      <div className="pt-1">
                        <button
                          type="button"
                          aria-expanded={showReevaluationsHistory}
                          aria-controls="support-reevaluation-history-panel"
                          onClick={() => setShowReevaluationsHistory((prev) => !prev)}
                          className="text-xs text-[var(--text-muted)] hover:text-cyan-300 flex items-center space-x-1 transition-colors cursor-pointer"
                        >
                          <History className="w-3.5 h-3.5" />
                          <span>Historia ponownych analiz ({diagnosisResult.causeReevaluations.length})</span>
                          {showReevaluationsHistory ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                        </button>

                        {showReevaluationsHistory && (
                          <div id="support-reevaluation-history-panel" className="mt-2 space-y-2 pl-4 border-l-2 border-cyan-500/30">
                            {diagnosisResult.causeReevaluations.map((rev, revIdx) => (
                              <div key={revIdx} className="p-3.5 rounded-2xl liquid-glass-card liquid-glass-grounded border border-white/12 text-xs space-y-1.5">
                                <div className="flex justify-between text-[11px] text-[var(--text-muted)]">
                                  <span>
                                    Weryfikacja #{revIdx + 1}
                                    {rev.version ? ` • Wersja v${rev.version}` : ''}
                                  </span>
                                  <span>{new Date(rev.timestamp).toLocaleString('pl-PL')}</span>
                                </div>
                                <p className="text-[var(--text-primary)] leading-relaxed m-0">{rev.notes}</p>
                                {rev.summaryOfChanges && (
                                  <p className="text-[11px] text-cyan-300 m-0">{rev.summaryOfChanges}</p>
                                )}
                                {Array.isArray(rev.changedItems) && rev.changedItems.length > 0 && (
                                  <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-slate-300">
                                    {rev.changedItems.map((chg, cIdx) => (
                                      <li key={cIdx}>{chg}</li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* OBSZAR 4: DOWODY Z PRZEKAZANYCH DANYCH */}
                  <div className="space-y-3">
                    <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-2">
                      <FileText className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>4. Dowody z przekazanych danych:</span>
                    </span>
                    <div className="p-5 rounded-2xl liquid-glass-card liquid-glass-grounded border border-emerald-400/20 space-y-3 text-xs">
                      {diagnosisResult.evidenceOverview && (
                        <p className="text-[var(--text-primary)] leading-relaxed m-0">
                          {diagnosisResult.evidenceOverview}
                        </p>
                      )}
                      {(() => {
                        const evidenceGroups = (diagnosisResult.possibleCauses || [])
                          .filter((c) => Array.isArray(c.supportingEvidence) && c.supportingEvidence.length > 0)
                          .map((c) => ({ cause: c.cause, items: c.supportingEvidence! }));
                        if (evidenceGroups.length > 0) {
                          return (
                            <div className="space-y-2.5">
                              {evidenceGroups.map((grp, gIdx) => (
                                <div key={gIdx} className="space-y-1">
                                  <span className="font-semibold text-emerald-300 block">{grp.cause}:</span>
                                  <ul className="list-disc pl-5 space-y-1 text-[var(--text-secondary)] m-0">
                                    {grp.items.map((ev, eIdx) => (
                                      <li key={eIdx}>{ev}</li>
                                    ))}
                                  </ul>
                                </div>
                              ))}
                            </div>
                          );
                        }
                        if (!diagnosisResult.evidenceOverview) {
                          return (
                            <p className="text-[var(--text-secondary)] leading-relaxed m-0">
                              Wnioski oparto bezpośrednio na opisie objawów użytkownika bez zewnętrznych logów lub zrzutów ekranu.
                            </p>
                          );
                        }
                        return null;
                      })()}
                    </div>
                  </div>

                  {/* OBSZAR 5: PEWNOŚĆ, NIEPEWNOŚĆ, BRAKUJĄCE DANE I RYZYKA (SEKCJA 7: OGRANICZENIA, RYZYKA) */}
                  {(diagnosisResult.uncertaintySummary ||
                    (Array.isArray(diagnosisResult.missingInfoQuestions) && diagnosisResult.missingInfoQuestions.length > 0) ||
                    (Array.isArray(diagnosisResult.risksAndLimitations) && diagnosisResult.risksAndLimitations.length > 0) ||
                    Boolean(diagnosisResult.escalationGuidance) ||
                    reportHypothesisSummary.count > 0) && (
                    <div className="space-y-3">
                      <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-2">
                        <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
                        <span>5. Pewność, niepewność i ograniczenia:</span>
                      </span>
                      <div className="p-5 rounded-2xl liquid-glass liquid-glass-grounded border border-amber-500/25 space-y-3 text-xs">
                        {reportHypothesisSummary.count > 0 && (
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2.5 py-1 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/12 text-slate-200">
                              Fakty potwierdzone: {reportHypothesisSummary.factCount}
                            </span>
                            <span className="px-2.5 py-1 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/12 text-slate-200">
                              Hipotezy robocze: {reportHypothesisSummary.count - reportHypothesisSummary.factCount}
                            </span>
                          </div>
                        )}
                        {diagnosisResult.uncertaintySummary && (
                          <p className="text-amber-100/90 leading-relaxed m-0">
                            <strong className="text-amber-300 mr-1.5">Obszar niepewności:</strong>
                            {diagnosisResult.uncertaintySummary}
                          </p>
                        )}
                        {diagnosisResult.missingInfoQuestions && diagnosisResult.missingInfoQuestions.length > 0 && (
                          <div className="space-y-1.5">
                            <span className="font-semibold flex items-center gap-1.5 text-amber-200">
                              <HelpCircle className="w-3.5 h-3.5 shrink-0" />
                              <span>Co jeszcze pomoże doprecyzować diagnozę:</span>
                            </span>
                            <ul className="space-y-1 pl-5 list-disc text-amber-100/85 m-0">
                              {diagnosisResult.missingInfoQuestions.map((q, qIdx) => (
                                <li key={qIdx}>{q}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {Array.isArray(diagnosisResult.risksAndLimitations) &&
                          diagnosisResult.risksAndLimitations.map((risk, idx) => (
                            <div key={idx} className="flex items-start gap-2.5 text-amber-200">
                              <span className="text-amber-400 font-bold">⚠️</span>
                              <span className="leading-relaxed">{risk}</span>
                            </div>
                          ))}
                        {diagnosisResult.escalationGuidance && (
                          <p className="text-rose-200 leading-relaxed m-0 pt-1">
                            <strong className="text-rose-300 mr-1">Eskalacja do serwisu:</strong>
                            {diagnosisResult.escalationGuidance}
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  {/* OBSZAR 6: WERYFIKACJA USTĄPIENIA PROBLEMU (SEKCJA 5: WERYFIKACJA USTĄPIENIA) */}
                  <div className="space-y-3">
                    <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-cyan-400 shrink-0" />
                      <span>6. Weryfikacja ustąpienia problemu:</span>
                    </span>
                    <div className="p-5 rounded-2xl liquid-glass liquid-glass-grounded border border-white/12 space-y-2.5 text-xs">
                      <p className="text-[var(--text-primary)] leading-relaxed font-medium m-0">
                        {diagnosisResult.howToVerify}
                      </p>
                      {reportHypothesisSummary.activeCause?.deepenedAnalysis?.distinguishingTests &&
                        reportHypothesisSummary.activeCause.deepenedAnalysis.distinguishingTests.length > 0 && (
                          <div className="pt-2 space-y-1.5">
                            <span className="font-semibold text-indigo-300 block">
                              Dodatkowe testy potwierdzające aktywną hipotezę:
                            </span>
                            <ul className="list-disc pl-5 space-y-1 text-[var(--text-secondary)] m-0">
                              {reportHypothesisSummary.activeCause.deepenedAnalysis.distinguishingTests.map((t, tIdx) => (
                                <li key={tIdx}>{t}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                    </div>
                  </div>

                  {/* OBSZAR 7: PROCEDURY NAPRAWCZE I PROFILAKTYKA */}
                  {/* SEKCJA 4: SZCZEGÓŁOWE PROCEDURY NAPRAWCZE KROK PO KROKU (ONE-STEP-AT-A-TIME PER HIPOTEZA — Stage 6) */}
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center space-x-2">
                        <ShieldCheck className="w-4 h-4 text-emerald-400" />
                        <span>7. Szczegółowe procedury naprawcze:</span>
                      </span>
                      {activeProcedureSteps.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          <span className="px-3 py-1 rounded-full liquid-glass-card liquid-glass-grounded border border-cyan-400/35 text-cyan-200 font-semibold">
                            Krok {activeStepIndex + 1} z {activeProcedureSteps.length}
                          </span>
                          <span className="px-3 py-1 rounded-full liquid-glass-card liquid-glass-grounded border border-emerald-400/30 text-emerald-200">
                            Ukończono: {activeProcedureStats.completedCount}
                          </span>
                          {activeProcedureStats.skippedCount > 0 && (
                            <span className="px-3 py-1 rounded-full liquid-glass-card liquid-glass-grounded border border-amber-400/30 text-amber-200">
                              Pominięto: {activeProcedureStats.skippedCount}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Aktywna hipoteza i kontekstowe sekcje (renderowane tylko gdy mają treść) */}
                    {activeProcedureContext?.cause && (
                      <div className="p-4 sm:p-5 rounded-2xl liquid-glass-card liquid-glass-grounded border border-cyan-500/25 space-y-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2.5">
                          <span className="text-[var(--text-secondary)] leading-relaxed">
                            Procedura dla hipotezy: <strong className="text-[var(--text-primary)]">{activeProcedureContext.cause.cause}</strong>
                          </span>
                          {activeProcedureContext.isSharedFallback && (
                            <span className="text-[10px] px-2.5 py-1 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/15 text-[var(--text-secondary)]">
                              Wspólna lista kroków z diagnozy
                            </span>
                          )}
                        </div>
                        {activeProcedureContext.cause.requiredTools && activeProcedureContext.cause.requiredTools.length > 0 && (
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-primary)]">
                            <span className="font-semibold text-cyan-400">Potrzebne narzędzia / dostęp:</span>
                            {activeProcedureContext.cause.requiredTools.map((tool, tIdx) => (
                              <span key={tIdx} className="px-2.5 py-1 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/15">
                                {tool}
                              </span>
                            ))}
                          </div>
                        )}
                        {activeProcedureContext.cause.hypothesisWarnings && activeProcedureContext.cause.hypothesisWarnings.length > 0 && (
                          <div className="p-3.5 rounded-2xl liquid-glass-card liquid-glass-grounded border border-amber-400/30 text-[11.5px] text-amber-200 space-y-1.5">
                            <span className="font-semibold text-amber-300 flex items-center gap-1.5">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              <span>Ważne ostrzeżenia przed rozpoczęciem:</span>
                            </span>
                            <ul className="list-disc pl-5 space-y-1 leading-relaxed">
                              {activeProcedureContext.cause.hypothesisWarnings.map((w, wIdx) => (
                                <li key={wIdx}>{w}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Przegląd i szybki przeskok między krokami z jawnymi statusami */}
                    {activeProcedureSteps.length > 1 && (
                      <div className="flex flex-wrap items-center gap-2.5" role="navigation" aria-label="Przegląd kroków procedury">
                        {activeProcedureSteps.map((s, sIdx) => {
                          const isFocused = sIdx === activeStepIndex;
                          const st = resolveStepExplicitStatus(s, isFocused);
                          const stMeta = REPAIR_STEP_STATUS_META[st];
                          return (
                            <button
                              key={s.stepId || s.stepNumber || sIdx}
                              type="button"
                              onClick={() => handleProcedureAction('go_to', sIdx)}
                              aria-current={isFocused ? 'step' : undefined}
                              className={`px-3.5 py-1.5 rounded-full border text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer liquid-glass-grounded focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70 ${
                                isFocused
                                  ? 'border-cyan-400/80 bg-cyan-500/20 text-white shadow-sm'
                                  : stMeta.pillClass
                              }`}
                            >
                              <span className="font-bold">{s.stepNumber}.</span>
                              <span className="max-w-[150px] truncate">{s.title || `Krok ${s.stepNumber}`}</span>
                              <span className="text-[10px] opacity-85">• {stMeta.shortLabel}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Pojedynczy aktywny krok procedury (One-Step-at-a-Time) */}
                    {activeProcedureStep && (() => {
                      const step = activeProcedureStep;
                      const stepKey = getStepDeepenKey(diagnosisResult.id, step);
                      const isExpanded = !!expandedDeepSteps[stepKey];
                      const isLoadingDeep = !!deepeningStepLoading[stepKey];
                      const deepContent = deepenedSteps[stepKey] || step.deepenedExplanation;
                      const deepDetails = deepenedStepDetails[stepKey] || step.deepenedDetails;
                      const deepError = deepenStepErrors[stepKey];
                      const feedbackSyncError = stepFeedbackSyncErrors[stepKey];
                      const isCopied = copiedCommandStep === step.stepNumber;
                      const isFeedbackFormOpen = activeFeedbackStepForm === step.stepNumber;
                      const isAltLoading = !!alternativeLoadingStep[step.stepNumber];
                      const explicitStatus = resolveStepExplicitStatus(step, true);
                      const statusMeta = REPAIR_STEP_STATUS_META[explicitStatus];
                      const isFirstStep = activeStepIndex <= 0;
                      const isLastStep = activeStepIndex >= activeProcedureSteps.length - 1;
                      const hasGoalAndLocation = Boolean(step.goal && step.location);
                      const hasExpectedAndVerify = Boolean(step.expectedResult && step.verificationTip);
                      const hasProblemsAndAlt = Boolean(step.potentialProblems && step.alternativeFix);

                      return (
                        <div
                          key={step.stepId || `${activeProcedureContext?.hypothesisKey}_${step.stepNumber}`}
                          className="liquid-glass liquid-glass-grounded rounded-3xl p-6 sm:p-7 border border-white/15 space-y-5 shadow-xl"
                        >
                          {/* Nagłówek kroku + status i nota bezpieczeństwa (bez linii oddzielających) */}
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="flex items-start gap-3 min-w-0 flex-1">
                              <span className="w-8 h-8 rounded-xl smoked-liquid-glass liquid-glass-grounded text-emerald-300 flex items-center justify-center font-bold text-xs border border-emerald-400/35 shrink-0 mt-0.5">
                                {step.stepNumber}
                              </span>
                              <div className="min-w-0 space-y-1">
                                <h3 className="font-bold text-base sm:text-lg text-[var(--text-primary)] leading-snug">
                                  {step.title || `Krok ${step.stepNumber}`}
                                </h3>
                                {step.safetyNote && (
                                  <p className="text-[11.5px] text-emerald-400/90 font-medium leading-relaxed m-0">
                                    🛡️ {step.safetyNote}
                                  </p>
                                )}
                              </div>
                            </div>
                            <span className={`px-3 py-1 rounded-full border text-[11px] font-semibold shrink-0 ${statusMeta.pillClass}`}>
                              {statusMeta.label}
                            </span>
                          </div>

                          {/* Warunkowe narzędzia kroku */}
                          {step.toolsNeeded && step.toolsNeeded.length > 0 && (
                            <div className="p-4 rounded-2xl liquid-glass-card liquid-glass-grounded border border-cyan-400/20 flex flex-wrap items-center gap-2 text-xs text-[var(--text-primary)]">
                              <span className="font-semibold text-cyan-400">Potrzebne do tego kroku:</span>
                              {step.toolsNeeded.map((tool, idx) => (
                                <span key={idx} className="px-2.5 py-1 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/15 text-[11px]">
                                  {tool}
                                </span>
                              ))}
                            </div>
                          )}

                          {/* Warunkowe ostrzeżenie specyficzne dla kroku */}
                          {step.warningNote && (
                            <div className="p-4 rounded-2xl liquid-glass-card liquid-glass-grounded border border-amber-400/35 text-xs text-amber-200 flex items-start gap-3">
                              <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                              <span className="leading-relaxed">{step.warningNote}</span>
                            </div>
                          )}

                          {/* Cel i dokładne miejsce wykonania */}
                          {(step.goal || step.location) && (
                            <div className={`grid grid-cols-1 ${hasGoalAndLocation ? 'md:grid-cols-2' : ''} gap-4 text-xs`}>
                              {step.goal && (
                                <div className="p-4 rounded-2xl liquid-glass-card liquid-glass-grounded border border-indigo-400/25 space-y-2">
                                  <span className="font-bold flex items-center gap-2 text-indigo-400">
                                    <Compass className="w-4 h-4 shrink-0" />
                                    <span>Cel kroku:</span>
                                  </span>
                                  <p className="leading-relaxed text-[var(--text-primary)] pl-6 m-0">{step.goal}</p>
                                </div>
                              )}

                              {step.location && (
                                <div className="p-4 rounded-2xl liquid-glass-card liquid-glass-grounded border border-sky-400/25 space-y-2">
                                  <span className="font-bold flex items-center gap-2 text-sky-400">
                                    <MapPin className="w-4 h-4 shrink-0" />
                                    <span>Dokładne miejsce:</span>
                                  </span>
                                  <p className="text-[var(--text-primary)] font-medium leading-relaxed pl-6 m-0">
                                    {step.location}
                                  </p>
                                </div>
                              )}
                            </div>
                          )}

                          {/* Główna instrukcja: Dokładna akcja */}
                          <div className="p-5 rounded-2xl liquid-glass-overlay-tile liquid-glass-grounded border border-white/18 space-y-3 text-xs">
                            <span className="font-bold text-[var(--text-muted)] uppercase tracking-wider block">
                              Dokładna akcja:
                            </span>
                            <p className="text-sm sm:text-[15px] text-[var(--text-primary)] leading-relaxed m-0">
                              {step.action}
                            </p>

                            {/* Blok polecenia terminala z przyciskiem kopiowania (Priorytet 11.4) */}
                            {step.commandOrAction && (
                              <div className="mt-3 p-3.5 rounded-2xl smoked-liquid-glass liquid-glass-grounded border border-cyan-400/30 font-mono text-xs flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
                                <span className="text-cyan-300 select-all overflow-x-auto break-all">
                                  {step.commandOrAction}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleCopyCommand(step.commandOrAction!, step.stepNumber)}
                                  className="px-3 py-1.5 rounded-full liquid-glass-button liquid-glass-grounded text-cyan-200 text-[11px] font-sans font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer border border-cyan-400/40"
                                >
                                  {isCopied ? (
                                    <>
                                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                                      <span className="text-emerald-300">Skopiowano!</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3.5 h-3.5" />
                                      <span>Kopiuj komendę</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            )}
                          </div>

                          {/* Oczekiwany rezultat i sposób weryfikacji powodzenia kroku (Liquid Glass) */}
                          {(step.expectedResult || step.verificationTip) && (
                            <div className={`grid grid-cols-1 ${hasExpectedAndVerify ? 'md:grid-cols-2' : ''} gap-4 text-xs`}>
                              {step.expectedResult && (
                                <div className="p-4 rounded-2xl liquid-glass-card liquid-glass-grounded border border-emerald-400/25 space-y-2">
                                  <span className="flex items-center gap-2 font-bold text-emerald-400">
                                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                                    <span>Oczekiwany rezultat:</span>
                                  </span>
                                  <p className="text-[var(--text-primary)] leading-relaxed pl-6 m-0">
                                    {step.expectedResult}
                                  </p>
                                </div>
                              )}

                              {step.verificationTip && (
                                <div className="p-4 rounded-2xl liquid-glass-card liquid-glass-grounded border border-cyan-400/25 space-y-2">
                                  <span className="font-bold flex items-center gap-2 text-cyan-400">
                                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                                    <span>Sposób weryfikacji powodzenia kroku:</span>
                                  </span>
                                  <p className="text-[var(--text-primary)] leading-relaxed pl-6 m-0">
                                    {step.verificationTip}
                                  </p>
                                </div>
                              )}
                            </div>
                          )}

                          {/* Możliwe problemy i rozwiązania alternatywne (Liquid Glass) */}
                          {(step.potentialProblems || step.alternativeFix) && (
                            <div className={`grid grid-cols-1 ${hasProblemsAndAlt ? 'md:grid-cols-2' : ''} gap-4 text-xs`}>
                              {step.potentialProblems && (
                                <div className="p-4 rounded-2xl liquid-glass-card liquid-glass-grounded border border-amber-400/25 space-y-2">
                                  <span className="font-bold flex items-center gap-2 text-amber-400">
                                    <AlertTriangle className="w-4 h-4 shrink-0" />
                                    <span>Możliwe problemy:</span>
                                  </span>
                                  <p className="text-[var(--text-primary)] leading-relaxed pl-6 m-0">
                                    {step.potentialProblems}
                                  </p>
                                </div>
                              )}

                              {step.alternativeFix && (
                                <div className="p-4 rounded-2xl liquid-glass-card liquid-glass-grounded border border-indigo-400/25 space-y-2">
                                  <span className="font-bold flex items-center gap-2 text-indigo-400">
                                    <ArrowRight className="w-4 h-4 shrink-0" />
                                    <span>Rozwiązanie alternatywne:</span>
                                  </span>
                                  <p className="text-[var(--text-primary)] leading-relaxed pl-6 m-0">
                                    {step.alternativeFix}
                                  </p>
                                </div>
                              )}
                            </div>
                          )}

                          {/* Warunkowa eskalacja do serwisu */}
                          {(step.serviceEscalation || (isLastStep && activeProcedureContext?.cause?.escalationCriteria)) && (
                            <div className="p-4 rounded-2xl liquid-glass-card liquid-glass-grounded border border-rose-400/30 space-y-2 text-xs">
                              <span className="font-bold flex items-center gap-2 text-rose-400">
                                <ShieldAlert className="w-4 h-4 shrink-0" />
                                <span>Kiedy przekazać sprawę do serwisu / wsparcia:</span>
                              </span>
                              <p className="text-[var(--text-primary)] leading-relaxed pl-6 m-0">
                                {step.serviceEscalation || activeProcedureContext?.cause?.escalationCriteria}
                              </p>
                            </div>
                          )}

                          {/* Alternatywna propozycja z AI po feedbacku (Priorytet 11.7) */}
                          {step.alternativeProposal && (
                            <div className={`p-5 rounded-2xl liquid-glass-overlay-tile liquid-glass-grounded border border-violet-400/35 space-y-2.5 text-xs ${fadeInClass}`}>
                              <span className="font-bold text-violet-300 flex items-center gap-2 uppercase tracking-wider">
                                <Sparkles className="w-4 h-4 text-violet-400 shrink-0" />
                                <span>Wygenerowana alternatywna procedura naprawcza (AI):</span>
                              </span>
                              <div className="text-[var(--text-primary)] leading-relaxed whitespace-pre-wrap pl-6">
                                {step.alternativeProposal}
                              </div>
                            </div>
                          )}

                          {/* Czyste akcje ikonowe z dostępnymi tooltipami nad Pomiń krok i Kontynuuj — bez linii oddzielających */}
                          <div className="pt-2 space-y-3.5">
                            <div className="flex items-center justify-between gap-3">
                              <div className="relative inline-flex items-center justify-center">
                                {hoveredStepAction === 'deepen' && (
                                  <span
                                    id={`tooltip-deepen-${step.stepNumber}`}
                                    role="tooltip"
                                    className="pointer-events-none absolute -top-9 left-0 whitespace-nowrap px-2.5 py-1 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/20 text-[10.5px] font-medium text-cyan-100 shadow-lg z-20"
                                  >
                                    {isExpanded ? 'Ukryj pogłębioną analizę' : 'Pogłęb ten krok z AI'}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleDeepenStep(step)}
                                  onMouseEnter={() => setHoveredStepAction('deepen')}
                                  onMouseLeave={() => setHoveredStepAction((prev) => (prev === 'deepen' ? null : prev))}
                                  onFocus={() => setHoveredStepAction('deepen')}
                                  onBlur={() => setHoveredStepAction((prev) => (prev === 'deepen' ? null : prev))}
                                  disabled={isLoadingDeep}
                                  aria-expanded={Boolean(deepContent && isExpanded)}
                                  aria-controls={`support-step-deepen-${stepKey}`}
                                  aria-describedby={hoveredStepAction === 'deepen' ? `tooltip-deepen-${step.stepNumber}` : undefined}
                                  aria-label={isExpanded ? 'Ukryj pogłębioną analizę' : 'Pogłęb ten krok z AI'}
                                  title={isExpanded ? 'Ukryj pogłębioną analizę' : 'Pogłęb ten krok z AI'}
                                  className={`w-10 h-10 rounded-full liquid-glass-button liquid-glass-grounded flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-50 ${
                                    isExpanded
                                      ? 'border-cyan-400/75 bg-cyan-500/20 text-cyan-200'
                                      : 'border-white/15 text-cyan-300 hover:text-white hover:border-cyan-400/50'
                                  }`}
                                >
                                  {isLoadingDeep ? (
                                    <Loader2 className={`w-4 h-4 ${spinClass} text-cyan-400`} />
                                  ) : (
                                    <StepDeepenAiHoverIcon
                                      isHovered={hoveredStepAction === 'deepen'}
                                      reducedMotion={prefersReducedMotion}
                                    />
                                  )}
                                </button>
                              </div>

                              {/* Ikony oceny kroku bezpośrednio nad Pomiń krok i Kontynuuj — z tooltipami, bez napisów i bez linii */}
                              <div className="flex items-center gap-2.5">
                                <div className="relative inline-flex items-center justify-center">
                                  {hoveredStepAction === 'helped' && (
                                    <span
                                      id={`tooltip-helped-${step.stepNumber}`}
                                      role="tooltip"
                                      className="pointer-events-none absolute -top-9 right-0 whitespace-nowrap px-2.5 py-1 rounded-full smoked-liquid-glass liquid-glass-grounded border border-emerald-400/35 text-[10.5px] font-medium text-emerald-100 shadow-lg z-20"
                                    >
                                      {step.feedback === 'helped' ? 'Krok pomógł (kliknij, aby cofnąć)' : 'Krok pomógł'}
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleStepFeedback(step.stepNumber, 'helped')}
                                    onMouseEnter={() => setHoveredStepAction('helped')}
                                    onMouseLeave={() => setHoveredStepAction((prev) => (prev === 'helped' ? null : prev))}
                                    onFocus={() => setHoveredStepAction('helped')}
                                    onBlur={() => setHoveredStepAction((prev) => (prev === 'helped' ? null : prev))}
                                    aria-pressed={step.feedback === 'helped'}
                                    aria-describedby={hoveredStepAction === 'helped' ? `tooltip-helped-${step.stepNumber}` : undefined}
                                    aria-label="Krok pomógł"
                                    title="Krok pomógł"
                                    className={`w-10 h-10 rounded-full liquid-glass-button liquid-glass-grounded flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                                      step.feedback === 'helped'
                                        ? 'bg-emerald-500/30 border-emerald-400/80 text-emerald-200 shadow-[0_0_12px_rgba(16,185,129,0.28)]'
                                        : 'border-white/15 text-emerald-300/85 hover:text-emerald-200 hover:border-emerald-400/50'
                                    }`}
                                  >
                                    <StepHelpedHoverIcon
                                      isHovered={hoveredStepAction === 'helped'}
                                      isActive={step.feedback === 'helped'}
                                      reducedMotion={prefersReducedMotion}
                                    />
                                  </button>
                                </div>

                                <div className="relative inline-flex items-center justify-center">
                                  {hoveredStepAction === 'failed' && (
                                    <span
                                      id={`tooltip-failed-${step.stepNumber}`}
                                      role="tooltip"
                                      className="pointer-events-none absolute -top-9 right-0 whitespace-nowrap px-2.5 py-1 rounded-full smoked-liquid-glass liquid-glass-grounded border border-amber-400/35 text-[10.5px] font-medium text-amber-100 shadow-lg z-20"
                                    >
                                      Wystąpił problem
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleStepFeedback(step.stepNumber, 'failed')}
                                    onMouseEnter={() => setHoveredStepAction('failed')}
                                    onMouseLeave={() => setHoveredStepAction((prev) => (prev === 'failed' ? null : prev))}
                                    onFocus={() => setHoveredStepAction('failed')}
                                    onBlur={() => setHoveredStepAction((prev) => (prev === 'failed' ? null : prev))}
                                    aria-pressed={step.feedback === 'failed' || isFeedbackFormOpen}
                                    aria-expanded={isFeedbackFormOpen}
                                    aria-controls={`support-step-feedback-${step.stepNumber}`}
                                    aria-describedby={hoveredStepAction === 'failed' ? `tooltip-failed-${step.stepNumber}` : undefined}
                                    aria-label="Wystąpił problem"
                                    title="Wystąpił problem"
                                    className={`w-10 h-10 rounded-full liquid-glass-button liquid-glass-grounded flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                                      step.feedback === 'failed' || isFeedbackFormOpen
                                        ? 'bg-amber-500/30 border-amber-400/80 text-amber-200 shadow-[0_0_12px_rgba(245,158,11,0.28)]'
                                        : 'border-white/15 text-amber-300/85 hover:text-amber-200 hover:border-amber-400/50'
                                    }`}
                                  >
                                    <StepProblemHoverIcon
                                      isHovered={hoveredStepAction === 'failed'}
                                      isActive={step.feedback === 'failed'}
                                      reducedMotion={prefersReducedMotion}
                                    />
                                  </button>
                                </div>
                              </div>
                            </div>

                            {/* Nawigacja krok po kroku (Poprzedni krok • Pomiń krok • Kontynuuj) — bez linii oddzielających */}
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <button
                                type="button"
                                disabled={isFirstStep}
                                onClick={() => handleProcedureAction('prev')}
                                className="px-4 py-2 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/15 text-xs font-semibold text-slate-200 hover:text-white inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition-colors"
                              >
                                <ArrowLeft className="w-3.5 h-3.5" />
                                <span>Poprzedni krok</span>
                              </button>

                              <div className="flex flex-wrap items-center gap-2.5">
                                <button
                                  type="button"
                                  onClick={() => handleProcedureAction('skip_and_next')}
                                  className="px-4 py-2 rounded-full smoked-liquid-glass liquid-glass-grounded border border-amber-400/30 text-xs font-semibold text-amber-200 hover:text-white inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                                >
                                  <SkipForward className="w-3.5 h-3.5" />
                                  <span>Pomiń krok</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleProcedureAction('complete_and_next')}
                                  className="liquid-glass-button-primary px-5 py-2 rounded-full text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer shadow-md"
                                >
                                  <span>{isLastStep && explicitStatus === 'completed' ? 'Ukończono krok' : 'Kontynuuj'}</span>
                                  <ArrowRight className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>

                          {/* Specjalne pole komentarzy / zgłoszenia trudności (Liquid Glass) */}
                          {(isFeedbackFormOpen || step.feedbackNote) && (
                            <div className="pt-1 space-y-3">
                              {step.feedbackNote && !isFeedbackFormOpen && (
                                <div className="p-4 rounded-2xl liquid-glass-card liquid-glass-grounded border border-amber-400/25 space-y-1.5 text-xs">
                                  <span className="font-semibold text-amber-300 flex items-center gap-2">
                                    <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                                    <span>Komentarz do kroku (uwagi użytkownika):</span>
                                  </span>
                                  <p className="text-[var(--text-primary)] leading-relaxed pl-5 m-0">
                                    {step.feedbackNote}
                                  </p>
                                </div>
                              )}

                              {isFeedbackFormOpen && (
                                <div
                                  id={`support-step-feedback-${step.stepNumber}`}
                                  className={`p-5 rounded-2xl liquid-glass-overlay-tile liquid-glass-grounded border border-amber-400/35 space-y-3.5 text-xs ${fadeInClass}`}
                                >
                                  <div className="flex items-center gap-2 text-amber-300 font-semibold">
                                    <MessageSquare className="w-4 h-4 shrink-0" />
                                    <span>Komentarze i uwagi do kroku — AI wygeneruje bezpieczną alternatywę:</span>
                                  </div>
                                  <textarea
                                    value={stepFeedbackNotes[step.stepNumber] || ''}
                                    onChange={(e) =>
                                      setStepFeedbackNotes((prev) => ({ ...prev, [step.stepNumber]: e.target.value }))
                                    }
                                    placeholder="Np. 'Odmowa dostępu do pliku' lub 'Przycisk jest wyszarzony'..."
                                    aria-label="Komentarze i uwagi do kroku"
                                    className="w-full min-h-[88px] p-3.5 rounded-2xl liquid-glass-input text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] resize-y focus:outline-none"
                                  />
                                  {alternativeFixErrors[step.stepNumber] && (
                                    <div
                                      role="alert"
                                      aria-live="assertive"
                                      className="px-4 py-2.5 rounded-full liquid-glass-error liquid-glass-grounded flex items-center justify-between gap-2 text-[11px] text-rose-100"
                                    >
                                      <span className="leading-snug">{alternativeFixErrors[step.stepNumber]}</span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setAlternativeFixErrors((prev) => {
                                            const next = { ...prev };
                                            delete next[step.stepNumber];
                                            return next;
                                          })
                                        }
                                        aria-label="Zamknij błąd procedury alternatywnej"
                                        className="w-5 h-5 rounded-full liquid-glass-error-button liquid-glass-grounded text-white flex items-center justify-center shrink-0 cursor-pointer"
                                      >
                                        <X className="w-2.5 h-2.5" />
                                      </button>
                                    </div>
                                  )}
                                  <div className="flex flex-wrap justify-end gap-2.5">
                                    <button
                                      type="button"
                                      onClick={() => setActiveFeedbackStepForm(null)}
                                      className="px-4 py-1.5 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/15 text-[var(--text-secondary)] hover:text-white cursor-pointer transition-colors"
                                    >
                                      Zamknij
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleGenerateAlternativeFix(step.stepNumber)}
                                      disabled={isAltLoading}
                                      className="px-4 py-1.5 rounded-full liquid-glass-button liquid-glass-grounded bg-amber-500/20 text-amber-200 border border-amber-400/45 font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50"
                                    >
                                      {isAltLoading ? (
                                        <>
                                          <Loader2 className={`w-3.5 h-3.5 ${spinClass}`} />
                                          <span>Generuję alternatywę...</span>
                                        </>
                                      ) : (
                                        <>
                                          <Sparkles className="w-3.5 h-3.5" />
                                          <span>Zaproponuj alternatywę z AI</span>
                                        </>
                                      )}
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          )}

                          {/* Nieblokujący błąd zapisu feedbacku kroku + ponowienie */}
                          {feedbackSyncError && (
                            <div
                              role="alert"
                              aria-live="assertive"
                              className="p-3.5 rounded-2xl liquid-glass-error liquid-glass-grounded flex flex-wrap items-center justify-between gap-2.5 text-xs text-rose-100"
                            >
                              <span className="leading-snug flex-1 min-w-0">{feedbackSyncError.message}</span>
                              <div className="flex items-center gap-2 shrink-0">
                                {feedbackSyncError.retryable && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void persistStepFeedbackProgress({
                                        diag: diagnosisResult,
                                        hypothesisKey: activeProcedureContext?.hypothesisKey,
                                        step,
                                        feedback: step.feedback ?? null,
                                        status: step.feedback === 'helped' ? 'completed' : step.feedback === 'failed' ? 'failed' : 'current'
                                      })
                                    }
                                    className="px-3 py-1 rounded-full liquid-glass-button liquid-glass-grounded border border-white/25 text-[11px] font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    <span>Ponów zapis</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setStepFeedbackSyncErrors((prev) => {
                                      const next = { ...prev };
                                      delete next[stepKey];
                                      return next;
                                    })
                                  }
                                  aria-label="Zamknij komunikat błędu zapisu oceny"
                                  className="w-6 h-6 rounded-full liquid-glass-error-button liquid-glass-grounded text-white flex items-center justify-center cursor-pointer"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                          )}

                          {/* Błąd i ponowienie pogłębienia Poziomu 2 (krok naprawczy) */}
                          {deepError && (
                            <div
                              role="alert"
                              aria-live="assertive"
                              className="p-3.5 rounded-2xl liquid-glass-error liquid-glass-grounded flex flex-wrap items-center justify-between gap-2.5 text-xs text-rose-100"
                            >
                              <span className="leading-snug flex-1 min-w-0">{deepError.message}</span>
                              <div className="flex items-center gap-2 shrink-0">
                                {deepError.retryable && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeepenStep(step, true)}
                                    className="px-3 py-1 rounded-full liquid-glass-button liquid-glass-grounded border border-white/25 text-[11px] font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    <span>Spróbuj ponownie</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDeepenStepErrors((prev) => {
                                      const next = { ...prev };
                                      delete next[stepKey];
                                      return next;
                                    })
                                  }
                                  aria-label="Zamknij błąd pogłębiania kroku"
                                  className="w-6 h-6 rounded-full liquid-glass-error-button liquid-glass-grounded text-white flex items-center justify-center cursor-pointer"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                          )}

                          {/* Karta pogłębionej analizy AI (Stage 7 — Poziom 2: Strukturalna + Komendy + Źródła) */}
                          {isExpanded && deepContent && (
                            <div
                              id={`support-step-deepen-${stepKey}`}
                              className={`p-5 rounded-2xl liquid-glass-overlay-tile liquid-glass-grounded border border-cyan-400/35 space-y-3.5 ${fadeInClass} text-xs`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-bold text-cyan-300 uppercase tracking-wider flex items-center gap-2">
                                  <Sparkles className="w-4 h-4 text-cyan-400 shrink-0" />
                                  <span>Ekspercka analiza kroku (Poziom 2 — Deep AI):</span>
                                </span>
                                {deepDetails?.researchConducted && deepDetails.sources && deepDetails.sources.length > 0 && (
                                  <span className="text-[10.5px] px-2.5 py-0.5 rounded-full smoked-liquid-glass liquid-glass-grounded border border-emerald-400/30 text-emerald-200">
                                    Zweryfikowano źródła ({deepDetails.sources.length})
                                  </span>
                                )}
                              </div>

                              <div className="text-[var(--text-primary)] leading-relaxed whitespace-pre-wrap font-sans">
                                {deepContent}
                              </div>

                              {deepDetails?.underTheHood && deepDetails.underTheHood !== deepContent && (
                                <div className="p-3.5 rounded-2xl liquid-glass-card liquid-glass-grounded border border-white/12 space-y-1">
                                  <span className="font-semibold text-cyan-300 block">Co dzieje się pod maską:</span>
                                  <p className="m-0 text-[var(--text-secondary)] leading-relaxed">{deepDetails.underTheHood}</p>
                                </div>
                              )}

                              {deepDetails?.involvedComponents && deepDetails.involvedComponents.length > 0 && (
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-semibold text-cyan-300">Zaangażowane moduły / usługi:</span>
                                  {deepDetails.involvedComponents.map((comp, cIdx) => (
                                    <span key={cIdx} className="px-2.5 py-1 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/15 text-[11px] text-[var(--text-primary)]">
                                      {comp}
                                    </span>
                                  ))}
                                </div>
                              )}

                              {deepDetails?.commandsWithFlags && deepDetails.commandsWithFlags.length > 0 && (
                                <div className="space-y-2">
                                  <span className="font-semibold text-cyan-300 block">Komendy techniczne i znaczenie flag:</span>
                                  {deepDetails.commandsWithFlags.map((cmdItem, cIdx) => (
                                    <div key={cIdx} className="p-3.5 rounded-2xl smoked-liquid-glass liquid-glass-grounded border border-cyan-400/25 space-y-1.5">
                                      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11.5px] text-cyan-300">
                                        <span className="select-all break-all">{cmdItem.command}</span>
                                        <button
                                          type="button"
                                          onClick={() => handleCopyCommand(cmdItem.command, step.stepNumber)}
                                          className="px-2.5 py-1 rounded-full liquid-glass-button liquid-glass-grounded border border-cyan-400/35 font-sans text-[10.5px] font-semibold text-cyan-200 inline-flex items-center gap-1 cursor-pointer shrink-0"
                                        >
                                          <Copy className="w-3 h-3" />
                                          <span>Kopiuj</span>
                                        </button>
                                      </div>
                                      {cmdItem.explanation && (
                                        <p className="m-0 text-[var(--text-secondary)] leading-relaxed">{cmdItem.explanation}</p>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}

                              {deepDetails?.permissionOrHangFallback && (
                                <div className="p-3.5 rounded-2xl liquid-glass-card liquid-glass-grounded border border-amber-400/25 space-y-1">
                                  <span className="font-semibold text-amber-300 block">Gdy wystąpi odmowa dostępu lub zawieszenie:</span>
                                  <p className="m-0 text-[var(--text-secondary)] leading-relaxed">{deepDetails.permissionOrHangFallback}</p>
                                </div>
                              )}

                              {deepDetails?.sources && deepDetails.sources.length > 0 && (
                                <div className="p-3.5 rounded-2xl liquid-glass-card liquid-glass-grounded border border-cyan-400/20 space-y-1.5">
                                  <span className="font-semibold text-cyan-300 block">Zweryfikowane źródła sieciowe:</span>
                                  <ul className="space-y-1.5 m-0 list-none pl-0">
                                    {deepDetails.sources.map((src, sIdx) => (
                                      <li key={sIdx}>
                                        <a
                                          href={src.url}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-1.5 text-cyan-300 hover:text-cyan-100 underline decoration-cyan-400/40"
                                        >
                                          <span>{src.title}</span>
                                          <ExternalLink className="w-3 h-3 shrink-0" />
                                        </a>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>

                  {/* SEKCJA 6: ZAPOBIEGANIE I PROFILAKTYKA (Priorytet 11.6) */}
                  {Array.isArray(diagnosisResult.preventionTips) && diagnosisResult.preventionTips.length > 0 && (
                    <div className="space-y-3">
                      <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-indigo-400 shrink-0" />
                        <span>Profilaktyka — jak zapobiec nawrotowi usterki:</span>
                      </span>
                      <div className="p-5 rounded-2xl liquid-glass-card liquid-glass-grounded border border-white/12 space-y-2.5 text-xs">
                        {diagnosisResult.preventionTips.map((tip, idx) => (
                          <div key={idx} className="flex items-start gap-2.5">
                            <span className="text-indigo-400 font-bold">•</span>
                            <span className="text-[var(--text-primary)] leading-relaxed">{tip}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* OBSZAR 8: FEEDBACK I POSTĘPY REALIZACJI KROKÓW */}
                  <div className="space-y-3">
                    <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-2">
                      <MessageSquare className="w-4 h-4 text-cyan-400 shrink-0" />
                      <span>8. Feedback i postępy realizacji:</span>
                    </span>
                    <div className="p-5 rounded-2xl liquid-glass-card liquid-glass-grounded border border-white/12 space-y-3 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2.5 py-1 rounded-full smoked-liquid-glass liquid-glass-grounded border border-emerald-400/30 text-emerald-200">
                          Ukończono: {reportStepFeedbackSummary.completedCount}/{reportStepFeedbackSummary.totalSteps}
                        </span>
                        <span className="px-2.5 py-1 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/12 text-slate-200">
                          Pomocne kroki: {reportStepFeedbackSummary.helpedCount}
                        </span>
                        {reportStepFeedbackSummary.failedCount > 0 && (
                          <span className="px-2.5 py-1 rounded-full smoked-liquid-glass liquid-glass-grounded border border-amber-400/35 text-amber-200">
                            Zgłoszone trudności: {reportStepFeedbackSummary.failedCount}
                          </span>
                        )}
                        {reportStepFeedbackSummary.skippedCount > 0 && (
                          <span className="px-2.5 py-1 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/12 text-slate-300">
                            Pominięto: {reportStepFeedbackSummary.skippedCount}
                          </span>
                        )}
                      </div>
                      {reportStepFeedbackSummary.entries.length > 0 ? (
                        <div className="space-y-2">
                          {reportStepFeedbackSummary.entries.map((entry, eIdx) => (
                            <div
                              key={entry.stepId || `${entry.stepNumber}-${eIdx}`}
                              className="p-3.5 rounded-2xl smoked-liquid-glass liquid-glass-grounded border border-white/10 space-y-1"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-semibold text-[var(--text-primary)]">
                                  Krok {entry.stepNumber}: {entry.title}
                                </span>
                                <span
                                  className={`text-[10.5px] font-semibold px-2.5 py-0.5 rounded-full ${
                                    entry.feedback === 'helped'
                                      ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/35'
                                      : 'bg-amber-500/20 text-amber-200 border border-amber-400/35'
                                  }`}
                                >
                                  {entry.feedback === 'helped' ? 'Krok pomógł' : 'Wystąpił problem'}
                                </span>
                              </div>
                              {entry.feedbackNote && (
                                <p className="text-[var(--text-secondary)] leading-relaxed m-0">
                                  Uwagi: {entry.feedbackNote}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[var(--text-secondary)] leading-relaxed m-0">
                          Nie oceniono jeszcze żadnego kroku procedury — skorzystaj z ikon kciuka/alertu pod aktywnym krokiem naprawczym.
                        </p>
                      )}
                    </div>
                  </div>

                  {/* OBSZAR 9: ZWERYFIKOWANE ŹRÓDŁA SIECIOWE (WYŁĄCZNIE GDY UŻYTE) */}
                  {verifiedReportSources.length > 0 && (
                    <div className="space-y-3">
                      <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-2">
                        <Globe className="w-4 h-4 text-cyan-400 shrink-0" />
                        <span>9. Zweryfikowane źródła sieciowe ({verifiedReportSources.length}):</span>
                      </span>
                      <div className="p-5 rounded-2xl liquid-glass-card liquid-glass-grounded border border-cyan-400/25 space-y-2.5 text-xs">
                        {verifiedReportSources.map((src, sIdx) => (
                          <div
                            key={`${src.url}-${sIdx}`}
                            className="p-3.5 rounded-2xl smoked-liquid-glass liquid-glass-grounded border border-white/10 space-y-1"
                          >
                            <a
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 font-semibold text-cyan-300 hover:text-cyan-100 underline decoration-cyan-400/40"
                            >
                              <span>{src.title}</span>
                              <ExternalLink className="w-3 h-3 shrink-0" />
                            </a>
                            {src.originLabel && (
                              <span className="block text-[10.5px] text-slate-400">
                                Zakres: {src.originLabel}
                              </span>
                            )}
                            {src.snippet && (
                              <p className="text-[var(--text-secondary)] leading-relaxed m-0">{src.snippet}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* OBSZAR 10: STATUS DIAGNOZY */}
                  <div className="space-y-3">
                    <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-2">
                      <Activity className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>10. Status diagnozy:</span>
                    </span>
                    <div className="p-5 rounded-2xl liquid-glass liquid-glass-grounded border border-white/15 flex flex-wrap items-center justify-between gap-4 text-xs">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-[11px] font-semibold px-3 py-1 rounded-full border ${
                              diagnosisResult.status === 'resolved'
                                ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                                : 'bg-cyan-500/15 border-cyan-400/35 text-cyan-200'
                            }`}
                          >
                            {diagnosisResult.status === 'resolved' ? 'Rozwiązano' : 'W trakcie diagnostyki / naprawy'}
                          </span>
                          <span className="text-[11px] px-2.5 py-1 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/12 text-slate-300">
                            Wersja v{diagnosisResult.version || 1}
                          </span>
                          {diagnosisResult.createdAt && (
                            <span className="text-[11px] text-[var(--text-muted)]">
                              {formatSupportHistoryDateAndTime(undefined, diagnosisResult.createdAt).combinedLabel}
                            </span>
                          )}
                        </div>
                        <p className="text-[var(--text-secondary)] m-0 leading-relaxed">
                          Zrealizowano {activeProcedureStats.completedCount} z {activeProcedureStats.total} kroków bieżącej hipotezy.
                        </p>
                      </div>

                      {!isLockedByMode && (
                      <button
                        type="button"
                        onClick={() => handleToggleResolvedStatus(diagnosisResult)}
                        onMouseEnter={() => setHoveredResolveId('report-status')}
                        onMouseLeave={() => setHoveredResolveId((prev) => (prev === 'report-status' ? null : prev))}
                        aria-pressed={diagnosisResult.status === 'resolved'}
                        className={`px-4 py-2 rounded-full smoked-liquid-glass liquid-glass-grounded border text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors ${
                          diagnosisResult.status === 'resolved'
                            ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
                            : 'border-white/20 text-white hover:border-emerald-400/45'
                        }`}
                      >
                        <AnimatedHistoryCheckmark
                          checked={diagnosisResult.status === 'resolved'}
                          isHovered={hoveredResolveId === 'report-status'}
                          reducedMotion={prefersReducedMotion}
                        />
                        <span>{diagnosisResult.status === 'resolved' ? 'Rozwiązano' : 'Oznacz jako rozwiązany'}</span>
                      </button>
                      )}
                    </div>
                  </div>

                  {/* PŁYWAJĄCY DOLNY PASEK AKCJI LIQUID GLASS (Stage 9: Kontynuuj w czacie, Zapisz, Udostępnij, Pobierz, Nowa diagnoza) */}
                  <div className="sticky bottom-2 sm:bottom-3 z-20 pt-2 flex flex-col items-center gap-2.5 pointer-events-none">
                    {dockToast && (
                      <div
                        role="status"
                        aria-live="polite"
                        className={`pointer-events-auto px-4 py-2 rounded-full smoked-liquid-glass liquid-glass-grounded border border-cyan-400/35 text-xs text-cyan-100 shadow-xl ${fadeInClass}`}
                      >
                        {dockToast.message}
                      </div>
                    )}

                    {sharePanelOpen && (
                      <div
                        id="support-share-popover"
                        role="region"
                        aria-label="Ustawienia bezpiecznego udostępniania raportu"
                        className={`pointer-events-auto w-full max-w-xl p-5 rounded-3xl liquid-glass-overlay-tile liquid-glass-grounded border border-purple-400/35 space-y-3.5 shadow-2xl text-xs ${fadeInClass}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-purple-200 flex items-center gap-2">
                            <Lock className="w-4 h-4 text-purple-300 shrink-0" />
                            <span>Bezpieczne udostępnianie (dane prywatne domyślnie ukryte)</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => setSharePanelOpen(false)}
                            aria-label="Zamknij panel udostępniania"
                            className="w-7 h-7 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/15 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <p className="text-[11px] text-slate-300 leading-relaxed m-0">
                          Publiczny link nigdy nie ujawnia Twoich danych konta, profilu, adresów e-mail ani zawartości surowych logów i obrazów. Możesz wyrazić opcjonalną zgodę na dołączenie kontekstu:
                        </p>

                        <div className="space-y-2">
                          <label className="flex items-center gap-2.5 text-[11.5px] text-slate-200 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={shareConsentContext}
                              onChange={(e) => setShareConsentContext(e.target.checked)}
                              className="rounded border-white/25 bg-slate-900/60 text-purple-400 focus:ring-purple-400"
                            />
                            <span>Dołącz podane szczegóły techniczne (sprzęt/system, kod błędu)</span>
                          </label>
                          <label className="flex items-center gap-2.5 text-[11.5px] text-slate-200 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={shareConsentAttachments}
                              onChange={(e) => setShareConsentAttachments(e.target.checked)}
                              className="rounded border-white/25 bg-slate-900/60 text-purple-400 focus:ring-purple-400"
                            />
                            <span>Dołącz same nazwy załączonych plików (bez treści i zdjęć)</span>
                          </label>
                        </div>

                        {shareError && (
                          <div
                            role="alert"
                            aria-live="assertive"
                            className="px-3.5 py-2 rounded-full liquid-glass-error liquid-glass-grounded text-[11px] text-rose-100"
                          >
                            {shareError}
                          </div>
                        )}

                        {activeShareInfo && (
                          <div className="p-3 rounded-2xl smoked-liquid-glass liquid-glass-grounded border border-emerald-400/30 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-emerald-300 inline-flex items-center gap-1.5">
                                <Link2 className="w-3.5 h-3.5" />
                                <span>Aktywny link udostępnienia gotowy</span>
                              </span>
                              <button
                                type="button"
                                onClick={handleRevokeSupportShare}
                                disabled={isRevokingShare}
                                className="px-3 py-1 rounded-full liquid-glass-error-button liquid-glass-grounded text-[11px] font-semibold text-white cursor-pointer disabled:opacity-50"
                              >
                                {isRevokingShare ? 'Cofanie dostępu...' : 'Cofnij dostęp'}
                              </button>
                            </div>
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                readOnly
                                value={activeShareInfo.shareUrl}
                                aria-label="Link do udostępnionego raportu"
                                className="flex-1 min-w-0 px-3 py-1.5 rounded-full liquid-glass-input text-[11px] font-mono text-cyan-200 select-all"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  if (navigator.clipboard?.writeText) {
                                    void navigator.clipboard.writeText(activeShareInfo.shareUrl);
                                    showDockToast('Skopiowano aktywny link udostępnienia.');
                                  }
                                }}
                                className="px-3 py-1.5 rounded-full liquid-glass-button liquid-glass-grounded border border-white/20 text-[11px] font-semibold text-white inline-flex items-center gap-1 cursor-pointer shrink-0"
                              >
                                <Copy className="w-3 h-3" />
                                <span>Kopiuj</span>
                              </button>
                            </div>
                          </div>
                        )}

                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={handleShareSupportReport}
                            disabled={isSharingReport}
                            className="px-4 py-2 rounded-full liquid-glass-button liquid-glass-grounded bg-purple-500/25 border border-purple-400/45 text-xs font-semibold text-white inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                          >
                            {isSharingReport ? (
                              <>
                                <Loader2 className={`w-3.5 h-3.5 ${spinClass}`} />
                                <span>Generuję bezpieczny link...</span>
                              </>
                            ) : (
                              <>
                                <Share2 className="w-3.5 h-3.5 text-purple-300" />
                                <span>{activeShareInfo ? 'Zaktualizuj i skopiuj link' : 'Wygeneruj bezpieczny link'}</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    )}

                    <nav
                      aria-label="Dolny pasek akcji raportu diagnozy"
                      className="pointer-events-auto max-w-full smoked-liquid-glass liquid-glass-grounded rounded-2xl sm:rounded-full px-2.5 sm:px-3 py-2 border border-white/15 shadow-2xl flex flex-wrap items-center justify-center gap-1.5 sm:gap-2"
                    >
                      {onContinueInChat && (
                        <button
                          type="button"
                          onClick={() => handleContinueInChat()}
                          aria-label="Kontynuuj w czacie AI"
                          title="Kontynuuj w czacie AI"
                          className="liquid-glass-button-primary px-4 py-2 rounded-full text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer shadow-md"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>Kontynuuj w czacie</span>
                        </button>
                      )}

                      {!isLockedByMode && (
                      <button
                        type="button"
                        onClick={handleSaveSupportReport}
                        aria-pressed={isCurrentDiagnosisSaved}
                        title={isCurrentDiagnosisSaved ? 'Raport zapisany w notatniku (kliknij, aby zaktualizować)' : 'Zapisz raport'}
                        className={`px-3.5 py-2 rounded-full smoked-liquid-glass liquid-glass-grounded border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                          isCurrentDiagnosisSaved
                            ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
                            : 'border-white/15 text-amber-200 hover:text-white hover:border-amber-400/45'
                        }`}
                      >
                        {isCurrentDiagnosisSaved ? (
                          <BookmarkCheck className="w-3.5 h-3.5 text-emerald-300" />
                        ) : (
                          <Bookmark className="w-3.5 h-3.5 text-amber-300" />
                        )}
                        <span>{isCurrentDiagnosisSaved ? 'Zapisano' : 'Zapisz'}</span>
                      </button>
                      )}

                      {!isLockedByMode && (
                      <button
                        type="button"
                        onClick={() => setSharePanelOpen((prev) => !prev)}
                        aria-expanded={sharePanelOpen}
                        aria-controls="support-share-popover"
                        title="Udostępnij raport bezpiecznym linkiem"
                        className={`px-3.5 py-2 rounded-full smoked-liquid-glass liquid-glass-grounded border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                          activeShareInfo || sharePanelOpen
                            ? 'bg-purple-500/20 border-purple-400/50 text-purple-200'
                            : 'border-white/15 text-purple-200 hover:text-white hover:border-purple-400/45'
                        }`}
                      >
                        <Share2 className="w-3.5 h-3.5 text-purple-300" />
                        <span>Udostępnij</span>
                      </button>
                      )}

                      <button
                        type="button"
                        onClick={handleDownloadSupportMarkdown}
                        title="Pobierz czysty raport jako plik Markdown (.md)"
                        className="px-3.5 py-2 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/15 hover:border-emerald-400/45 text-xs font-semibold text-emerald-200 hover:text-white inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <FileDown className="w-3.5 h-3.5 text-emerald-300" />
                        <span>Pobierz</span>
                      </button>

                      <NewDiagnosisCircleButton
                        size="md"
                        tooltipPlacement="top"
                        onClick={handleReset}
                      />
                    </nav>
                  </div>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>

      {/* Modal potwierdzenia usunięcia z historii (pojedynczej diagnozy lub całej) */}
      <AnimatePresence>
        {confirmDeleteTarget && (
          <div
            className={`fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm ${fadeInClass}`}
            onClick={() => setConfirmDeleteTarget(null)}
          >
            <motion.div
              role="alertdialog"
              aria-modal="true"
              initial={{ opacity: 0, scale: 0.92, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.92, y: 8 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-3xl smoked-liquid-glass liquid-glass-grounded bg-slate-900/95 border border-white/20 p-6 shadow-2xl space-y-4 text-center backdrop-blur-2xl"
            >
              <div className="w-14 h-14 rounded-2xl liquid-glass-error liquid-glass-grounded flex items-center justify-center text-rose-200 mx-auto">
                <AnimatedTrashIcon isHovered className="w-7 h-7 text-rose-300" />
              </div>
              <div>
                <h3 className="font-bold text-base sm:text-lg text-white">
                  {confirmDeleteTarget.mode === 'all'
                    ? 'Wyczyścić całą historię diagnoz?'
                    : 'Usunąć tę diagnozę z historii?'}
                </h3>
                <p className="text-xs text-slate-300 mt-2 leading-relaxed max-w-sm mx-auto">
                  {confirmDeleteTarget.mode === 'all'
                    ? `Wszystkie zarejestrowane awarie, kody błędów i procedury naprawcze, które ${isLockedByMode ? 'diagnozowano' : tGender('diagnozowałeś', 'diagnozowałaś', profile?.addressForm, 'diagnozowano')}, zostaną trwale usunięte z Twojego konta.`
                    : `Ta zapisana diagnoza techniczna zostanie bezpowrotnie usunięta z Twojej historii.`}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteTarget(null)}
                  className="px-4 py-2.5 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/15 text-xs font-semibold text-slate-300 hover:text-white cursor-pointer transition-colors"
                >
                  Anuluj
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (confirmDeleteTarget.mode === 'all') {
                      handleClearHistory();
                    } else {
                      handleDeleteHistoryItem(confirmDeleteTarget.item.id);
                    }
                  }}
                  className="px-5 py-2.5 rounded-full liquid-glass-error-button liquid-glass-grounded text-xs font-bold text-white cursor-pointer inline-flex items-center gap-1.5 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{confirmDeleteTarget.mode === 'all' ? 'Wyczyść całą historię' : 'Usuń z historii'}</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
    </MotionConfig>
    </MotionConfig>
  );
};
