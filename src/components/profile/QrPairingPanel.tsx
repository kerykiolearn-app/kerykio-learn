import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  QrCode,
  Camera,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Loader2,
  Copy,
  Check,
  Smartphone,
  Tablet,
  Monitor,
  ShieldCheck,
  Clock,
  Lock
} from 'lucide-react';
import {
  authService,
  type QrPairingOwnerStatus,
  type QrPairingSessionInfo
} from '../../services/authService';
import { profileService } from '../../services/profileService';
import { buildQrSvgPath, generateQrCodeMatrix } from '../../utils/qrCodeGenerator';
import { soundEffects } from '../../utils/soundEffects';

interface QrPairingPanelProps {
  isPersonalized: boolean;
  onOpenPersonalization?: () => void;
  onOpenExistingAccount?: (tab?: 'recovery' | 'qr', options?: { autoScanQr?: boolean }) => void;
}

function formatCountdown(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function renderDeviceIcon(deviceType?: 'desktop' | 'tablet' | 'mobile' | 'unknown') {
  if (deviceType === 'mobile') return <Smartphone className="w-4 h-4 text-indigo-300 shrink-0" />;
  if (deviceType === 'tablet') return <Tablet className="w-4 h-4 text-indigo-300 shrink-0" />;
  return <Monitor className="w-4 h-4 text-indigo-300 shrink-0" />;
}

export const QrPairingPanel: React.FC<QrPairingPanelProps> = ({
  isPersonalized,
  onOpenPersonalization,
  onOpenExistingAccount
}) => {
  const [session, setSession] = useState<QrPairingSessionInfo | null>(null);
  const [ownerStatus, setOwnerStatus] = useState<QrPairingOwnerStatus | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isActing, setIsActing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsDeviceConnection, setNeedsDeviceConnection] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [isServerAuthenticated, setIsServerAuthenticated] = useState(() => authService.isAuthenticated());
  const [nowMs, setNowMs] = useState(() => Date.now());
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setIsServerAuthenticated(authService.isAuthenticated());
    return authService.subscribe(() => {
      setIsServerAuthenticated(authService.isAuthenticated());
    });
  }, []);

  const qrSvgData = useMemo(() => {
    if (!session?.pairingUrl) return null;
    try {
      const matrix = generateQrCodeMatrix(session.pairingUrl);
      return {
        size: matrix.size,
        path: buildQrSvgPath(matrix)
      };
    } catch {
      return null;
    }
  }, [session?.pairingUrl]);

  const currentStatus = ownerStatus?.status || (session ? 'pending' : null);
  const isTerminal =
    currentStatus === 'consumed' ||
    currentStatus === 'cancelled' ||
    currentStatus === 'rejected' ||
    currentStatus === 'expired';

  // Odliczanie czasu ważności kodu QR co sekundę
  useEffect(() => {
    if (!session || isTerminal) return;
    setNowMs(Date.now());
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(interval);
  }, [session, isTerminal]);

  // Odpytywanie backendu o zeskanowanie kodu QR przez drugie urządzenie
  useEffect(() => {
    if (!session?.pairingId || isTerminal) return;
    let active = true;
    let notifiedConsumed = false;
    const poll = async () => {
      try {
        const status = await authService.getQrPairingStatus(session.pairingId);
        if (!active) return;
        setOwnerStatus(status);
        if (status.status === 'consumed' && !notifiedConsumed) {
          notifiedConsumed = true;
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('kerykio:devices-changed'));
          }
        }
      } catch (err: any) {
        if (!active) return;
        if (err?.status === 401 || err?.status === 404) {
          setOwnerStatus((prev) =>
            prev ? { ...prev, status: 'expired' } : null
          );
        }
      }
    };
    void poll();
    const timer = setInterval(() => {
      void poll();
    }, 1500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [session?.pairingId, isTerminal]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const remainingMs = useMemo(() => {
    if (!session?.expiresAt) return 0;
    return Math.max(0, session.expiresAt - nowMs);
  }, [session?.expiresAt, nowMs]);

  useEffect(() => {
    if (session && !isTerminal && remainingMs === 0) {
      setOwnerStatus((prev) =>
        prev
          ? { ...prev, status: 'expired', remainingMs: 0 }
          : {
              pairingId: session.pairingId,
              status: 'expired',
              createdAt: new Date().toISOString(),
              expiresAt: session.expiresAt,
              remainingMs: 0
            }
      );
    }
  }, [session, isTerminal, remainingMs]);

  const handleGenerateQr = async () => {
    if (!isPersonalized || isLoading) return;
    soundEffects.play('nav');
    setIsLoading(true);
    setError(null);
    setNeedsDeviceConnection(false);
    setCopiedLink(false);

    try {
      if (!authService.isAuthenticated()) {
        await authService.tryRestoreServerCookieSession().catch(() => null);
      }
      if (!authService.isAuthenticated()) {
        const ensured = await profileService.ensureBackendSession();
        if (!ensured.authenticated) {
          setNeedsDeviceConnection(Boolean(ensured.conflict));
          setError(
            ensured.error ||
              'To urządzenie nie ma jeszcze aktywnej sesji konta na serwerze. Połącz je przez „Mam już konto”.'
          );
          return;
        }
      }

      if (session?.pairingId && !isTerminal) {
        await authService.cancelQrPairingSession(session.pairingId).catch(() => {});
      }
      const created = await authService.createQrPairingSession();
      setSession(created);
      setOwnerStatus({
        pairingId: created.pairingId,
        status: 'pending',
        createdAt: new Date().toISOString(),
        expiresAt: created.expiresAt,
        remainingMs: Math.max(0, created.expiresAt - Date.now())
      });
    } catch (err: any) {
      if (err?.status === 401 || err?.code === 'UNAUTHORIZED') {
        setNeedsDeviceConnection(true);
        setError(
          'Sesja tego urządzenia wygasła lub nie została jeszcze połączona z serwerem. Połącz urządzenie przez „Kod QR z urządzenia” lub Klucz Odzyskiwania.'
        );
      } else {
        setError(err?.message || 'Nie udało się wygenerować kodu parowania QR.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleApprove = async () => {
    if (!session?.pairingId || isActing) return;
    soundEffects.play('pop');
    setIsActing(true);
    setError(null);
    try {
      const updated = await authService.approveQrPairingSession(session.pairingId);
      setOwnerStatus(updated);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('kerykio:devices-changed'));
      }
    } catch (err: any) {
      setError(err?.message || 'Nie udało się zatwierdzić urządzenia.');
    } finally {
      setIsActing(false);
    }
  };

  const handleReject = async () => {
    if (!session?.pairingId || isActing) return;
    soundEffects.play('nav');
    setIsActing(true);
    setError(null);
    try {
      const updated = await authService.rejectQrPairingSession(session.pairingId);
      setOwnerStatus(updated);
    } catch (err: any) {
      setError(err?.message || 'Nie udało się odrzucić żądania.');
    } finally {
      setIsActing(false);
    }
  };

  const handleCancel = async () => {
    if (!session?.pairingId || isActing) return;
    soundEffects.play('nav');
    setIsActing(true);
    try {
      await authService.cancelQrPairingSession(session.pairingId);
      setOwnerStatus((prev) => (prev ? { ...prev, status: 'cancelled' } : null));
    } catch {}
    finally {
      setIsActing(false);
    }
  };

  const handleCopyPairingLink = async () => {
    if (!session?.pairingUrl) return;
    try {
      await navigator.clipboard.writeText(session.pairingUrl);
      soundEffects.play('pop');
      setCopiedLink(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      setError('Przeglądarka zablokowała kopiowanie do schowka.');
    }
  };

  if (!isPersonalized) {
    return (
      <section className="smoked-liquid-glass liquid-glass-grounded rounded-3xl p-6 sm:p-7 border border-white/15 space-y-4 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center space-x-3">
            <div className="w-9 h-9 rounded-2xl smoked-liquid-glass bg-indigo-500/20 border border-indigo-400/35 flex items-center justify-center text-indigo-300 shrink-0">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white">Parowanie urządzeń kodem QR</h3>
              <p className="text-[11px] text-slate-300">
                Synchronizacja między urządzeniami wymaga spersonalizowanego konta Kerykio Learn lub połączenia istniejącego konta.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onOpenExistingAccount && (
              <>
                <button
                  type="button"
                  onClick={() => onOpenExistingAccount('qr', { autoScanQr: true })}
                  className="px-4 py-2 rounded-full bg-emerald-600/75 hover:bg-emerald-600/95 text-white text-xs font-bold border border-emerald-400/40 flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Skanuj kod QR aparatem</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenExistingAccount('qr')}
                  className="px-4 py-2 rounded-full liquid-glass-button text-slate-100 hover:text-white text-xs font-semibold border border-white/20 cursor-pointer shrink-0 transition-colors"
                >
                  Mam już konto (Kod QR / Klucz)
                </button>
              </>
            )}
            {onOpenPersonalization && (
              <button
                type="button"
                onClick={onOpenPersonalization}
                className="px-4 py-2 rounded-full bg-indigo-600/60 hover:bg-indigo-600/80 text-white text-xs font-bold border border-indigo-400/40 cursor-pointer shrink-0 transition-colors"
              >
                Spersonalizuj konto
              </button>
            )}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Parowanie nowego urządzenia kodem QR"
      className="smoked-liquid-glass liquid-glass-grounded rounded-3xl p-6 sm:p-7 border border-white/15 space-y-5 shadow-xl transition-colors duration-300"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center space-x-3">
          <div className="w-9 h-9 rounded-2xl smoked-liquid-glass bg-indigo-500/20 border border-indigo-400/35 flex items-center justify-center text-indigo-300 shrink-0">
            <QrCode className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-bold text-white">
              Połącz inne urządzenie kodem QR
            </h3>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              Zeskanuj jednorazowy kod QR na smartfonie, tablecie lub drugim komputerze, aby zsynchronizować to samo konto nauki.
            </p>
          </div>
        </div>

        {!session && isServerAuthenticated && (
          <button
            type="button"
            onClick={handleGenerateQr}
            disabled={isLoading}
            className="px-4 py-2.5 rounded-full bg-indigo-600/65 hover:bg-indigo-600/85 disabled:opacity-50 text-white text-xs font-bold border border-indigo-400/40 shadow-md flex items-center justify-center gap-2 cursor-pointer shrink-0 transition-all"
          >
            {isLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <QrCode className="w-3.5 h-3.5" />}
            <span>{isLoading ? 'Generuję kod QR...' : 'Generuj kod QR'}</span>
          </button>
        )}

        {!session && !isServerAuthenticated && onOpenExistingAccount && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                soundEffects.play('nav');
                onOpenExistingAccount('qr', { autoScanQr: true });
              }}
              data-testid="qr-panel-scan-camera-btn"
              className="px-4 py-2.5 rounded-full bg-indigo-600/75 hover:bg-indigo-600/95 text-white text-xs font-bold border border-indigo-400/45 shadow-md flex items-center justify-center gap-2 cursor-pointer shrink-0 transition-all"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Skanuj kod QR aparatem</span>
            </button>
            <button
              type="button"
              onClick={() => {
                soundEffects.play('nav');
                onOpenExistingAccount('qr');
              }}
              className="px-3.5 py-2.5 rounded-full liquid-glass-button text-slate-100 hover:text-white text-xs font-semibold border border-white/20 cursor-pointer shrink-0 transition-colors"
            >
              Kod / Klucz Odzyskiwania
            </button>
          </div>
        )}
      </div>

      {!session && !isServerAuthenticated && (
        <div className="p-3.5 rounded-2xl bg-indigo-500/10 border border-indigo-400/25 flex items-start gap-2.5 text-[11px] sm:text-xs text-slate-200">
          <Camera className="w-4 h-4 text-indigo-300 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            To urządzenie nie ma obecnie aktywnej sesji konta (np. po wylogowaniu). Użyj <span className="font-semibold text-white">„Skanuj kod QR aparatem”</span> na telefonie/tablecie lub połącz je z innym urządzeniem przez kod parowania / Klucz Odzyskiwania.
          </p>
        </div>
      )}

      {error && (
        <div role="alert" className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-400/35 text-rose-100 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-start gap-2">
            <XCircle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
          {needsDeviceConnection && onOpenExistingAccount && (
            <button
              type="button"
              onClick={() => onOpenExistingAccount('qr')}
              className="px-3.5 py-1.5 rounded-full bg-indigo-600/65 hover:bg-indigo-600/85 text-white text-[11px] font-bold border border-indigo-400/45 shrink-0 cursor-pointer transition-colors"
            >
              Połącz to urządzenie (Kod QR / Klucz)
            </button>
          )}
        </div>
      )}

      {!session && (
        <div className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 flex items-start gap-2.5 text-[11px] sm:text-xs text-slate-300">
          <ShieldCheck className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
          <div className="space-y-1 leading-relaxed">
            <p>
              Kod QR zawiera wyłącznie jednorazowy, krótkotrwały token ważny przez <span className="text-white font-semibold">3 minuty</span>.
            </p>
            <p className="text-slate-400">
              Aby podłączyć drugie urządzenie (np. telefon lub drugi komputer): wygeneruj kod tutaj, a następnie na <span className="text-slate-200 font-medium">tym drugim urządzeniu</span> zeskanuj go lub wklej link parowania w oknie <span className="text-slate-200 font-medium">„Mam już konto → Kod QR z urządzenia”</span>.
            </p>
          </div>
        </div>
      )}

      {session && currentStatus === 'awaiting_approval' && (() => {
        const ownerApprovalOverlay = (
          <div
            className="fixed inset-0 z-[10055] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-fadeIn"
            role="dialog"
            aria-modal="true"
            aria-label="Zatwierdzenie nowego urządzenia"
            data-testid="qr-owner-approval-overlay"
          >
            <div className="w-full max-w-md rounded-3xl smoked-liquid-glass bg-slate-900/92 border border-indigo-400/45 p-5 sm:p-6 shadow-2xl space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-2xl bg-indigo-500/25 border border-indigo-400/40 flex items-center justify-center shrink-0">
                    {renderDeviceIcon(ownerStatus?.candidateDeviceType)}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-white">
                      Nowe urządzenie prosi o połączenie z kontem
                    </p>
                    <p className="text-xs text-indigo-200 truncate">
                      {ownerStatus?.candidateDeviceName || 'Nieznane urządzenie'}
                    </p>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-mono text-indigo-200 flex items-center gap-1 shrink-0">
                  <Clock className="w-3 h-3" />
                  {formatCountdown(remainingMs)}
                </span>
              </div>

              <p className="text-xs text-slate-200 leading-relaxed">
                Zatwierdź tylko wtedy, gdy to Ty właśnie zeskanowałeś kod QR. Po zatwierdzeniu oba urządzenia będą na bieżąco współdzielić Twoje fiszki, quizy, czat i postępy.
              </p>

              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  onClick={handleApprove}
                  disabled={isActing}
                  className="flex-1 py-2.5 px-5 rounded-full bg-emerald-600/80 hover:bg-emerald-600 disabled:opacity-50 text-white text-xs font-bold border border-emerald-400/45 shadow-md flex items-center justify-center gap-2 cursor-pointer transition-all"
                >
                  {isActing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  <span>Zatwierdź urządzenie</span>
                </button>
                <button
                  type="button"
                  onClick={handleReject}
                  disabled={isActing}
                  className="py-2.5 px-5 rounded-full bg-rose-500/20 hover:bg-rose-500/35 disabled:opacity-50 text-rose-100 text-xs font-semibold border border-rose-400/35 flex items-center justify-center gap-2 cursor-pointer transition-all"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Odrzuć</span>
                </button>
              </div>
            </div>
          </div>
        );

        return (
          <>
            <div className="p-4 rounded-2xl bg-indigo-500/15 border border-indigo-400/40 flex items-center justify-between gap-3 text-xs text-indigo-100">
              <div className="flex items-center gap-2 min-w-0">
                <Loader2 className="w-4 h-4 text-indigo-300 animate-spin shrink-0" />
                <span className="truncate font-medium">
                  Oczekiwanie na zatwierdzenie ({ownerStatus?.candidateDeviceName || 'Nowe urządzenie'})...
                </span>
              </div>
              <span className="font-mono text-[11px] shrink-0">{formatCountdown(remainingMs)}</span>
            </div>
            {typeof document !== 'undefined' && document.body
              ? createPortal(ownerApprovalOverlay, document.body)
              : ownerApprovalOverlay}
          </>
        );
      })()}

      {session && (currentStatus === 'pending' || currentStatus === 'approved') && (
        <div className="p-4 sm:p-5 rounded-2xl bg-white/[0.04] border border-white/12 flex flex-col md:flex-row items-center gap-5">
          {/* Ostro rysowany lokalny SVG QR na białej strefie ciszy wymaganej przez kamery */}
          <div className="p-3 rounded-2xl bg-white shadow-lg shrink-0 border border-slate-200">
            {qrSvgData ? (
              <svg
                width={176}
                height={176}
                viewBox={`-4 -4 ${qrSvgData.size + 8} ${qrSvgData.size + 8}`}
                role="img"
                aria-label="Jednorazowy kod QR do połączenia nowego urządzenia"
                shapeRendering="crispEdges"
                className="block w-40 h-40 sm:w-44 sm:h-44"
              >
                <rect x={-4} y={-4} width={qrSvgData.size + 8} height={qrSvgData.size + 8} fill="#ffffff" />
                <path d={qrSvgData.path} fill="#0f172a" />
              </svg>
            ) : (
              <div className="w-40 h-40 flex items-center justify-center text-slate-600 text-xs">
                Błąd renderowania QR
              </div>
            )}
          </div>

          <div className="flex-1 min-w-0 w-full space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-500/20 border border-indigo-400/35 text-indigo-200 text-[11px] font-semibold">
                <Clock className="w-3 h-3" />
                Ważny przez: <span className="font-mono font-bold">{formatCountdown(remainingMs)}</span>
              </span>
              {currentStatus === 'approved' && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 text-[11px] font-semibold">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  Finalizowanie sesji urządzenia...
                </span>
              )}
            </div>

            <ol className="list-decimal list-inside space-y-1 text-xs text-slate-200 leading-relaxed">
              <li>Zeskanuj ten kod QR aparatem na drugim urządzeniu lub otwórz jednorazowy link w oknie <span className="text-white font-semibold">„Mam już konto”</span>.</li>
              <li>Po zeskanowaniu zobaczysz prośbę o zatwierdzenie nowego urządzenia tutaj w Profilu.</li>
            </ol>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={handleCopyPairingLink}
                className="px-3.5 py-2 rounded-full liquid-glass-button text-slate-100 hover:text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedLink ? 'Skopiowano link parowania' : 'Kopiuj jednorazowy link'}</span>
              </button>

              <button
                type="button"
                onClick={handleGenerateQr}
                disabled={isLoading || isActing}
                className="px-3.5 py-2 rounded-full liquid-glass-button text-slate-200 hover:text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                <span>Nowy kod</span>
              </button>

              <button
                type="button"
                onClick={handleCancel}
                disabled={isActing}
                className="px-3.5 py-2 rounded-full text-slate-300 hover:text-rose-200 text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                Anuluj
              </button>
            </div>
          </div>
        </div>
      )}

      {session && (currentStatus === 'consumed' || currentStatus === 'expired' || currentStatus === 'rejected' || currentStatus === 'cancelled') && (
        <div
          className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            currentStatus === 'consumed'
              ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-100'
              : currentStatus === 'expired'
              ? 'bg-amber-500/15 border-amber-400/35 text-amber-100'
              : 'bg-slate-500/15 border-white/15 text-slate-200'
          }`}
        >
          <div className="flex items-start gap-2.5 text-xs">
            {currentStatus === 'consumed' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
            ) : (
              <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <div className="space-y-0.5">
              <p className="font-semibold">
                {currentStatus === 'consumed'
                  ? `Połączono urządzenie (${ownerStatus?.candidateDeviceName || 'Nowe urządzenie'})`
                  : currentStatus === 'expired'
                  ? 'Kod QR wygasł.'
                  : currentStatus === 'rejected'
                  ? 'Połączenie urządzenia zostało odrzucone.'
                  : 'Parowanie kodem QR zostało anulowane.'}
              </p>
              <p className="text-[11px] opacity-85">
                {currentStatus === 'consumed'
                  ? 'Nowe urządzenie korzysta z Twojego konta i synchronizuje dane na bieżąco.'
                  : 'Poprzedni token nie może być ponownie użyty.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleGenerateQr}
            disabled={isLoading}
            className="px-4 py-2 rounded-full bg-indigo-600/65 hover:bg-indigo-600/85 text-white text-xs font-bold border border-indigo-400/40 cursor-pointer shrink-0 transition-all"
          >
            Wygeneruj nowy kod QR
          </button>
        </div>
      )}
    </section>
  );
};
