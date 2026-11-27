import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Monitor,
  Pencil,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Tablet,
  Trash2,
  X
} from 'lucide-react';
import { authService, type ConnectedDeviceSession } from '../../services/authService';
import { soundEffects } from '../../utils/soundEffects';

export interface ConnectedDevicesPanelProps {
  isPersonalized: boolean;
  variant?: 'profile' | 'settings';
  showRecoveryKeySection?: boolean;
  onOpenExistingAccount?: (tab?: 'recovery' | 'qr', options?: { autoScanQr?: boolean }) => void;
  onSessionDisconnected?: () => void;
}

function renderDeviceIcon(deviceType?: ConnectedDeviceSession['deviceType']) {
  if (deviceType === 'mobile') return <Smartphone className="w-4 h-4" />;
  if (deviceType === 'tablet') return <Tablet className="w-4 h-4" />;
  return <Monitor className="w-4 h-4" />;
}

function formatMaskedDeviceSuffix(deviceId: string): string {
  const trimmed = String(deviceId || '').trim();
  if (!trimmed) return '---';
  if (trimmed.length <= 6) return `...${trimmed}`;
  return `...${trimmed.slice(-6)}`;
}

function formatDeviceTimestamp(value: string | number | undefined): string {
  if (!value) return 'przed chwilą';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'nieznana';
  try {
    return date.toLocaleString('pl-PL', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ');
  }
}

export const ConnectedDevicesPanel: React.FC<ConnectedDevicesPanelProps> = ({
  isPersonalized,
  variant = 'profile',
  showRecoveryKeySection = true,
  onOpenExistingAccount,
  onSessionDisconnected
}) => {
  const [devices, setDevices] = useState<ConnectedDeviceSession[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [confirmRevokeDeviceId, setConfirmRevokeDeviceId] = useState<string | null>(null);
  const [actingDeviceId, setActingDeviceId] = useState<string | null>(null);

  const [editingDeviceId, setEditingDeviceId] = useState<string | null>(null);
  const [editingDeviceName, setEditingDeviceName] = useState('');
  const [isRenamingDevice, setIsRenamingDevice] = useState(false);

  const [confirmRevokeOthers, setConfirmRevokeOthers] = useState(false);
  const [isRevokingOthers, setIsRevokingOthers] = useState(false);

  const [confirmLogoutCurrent, setConfirmLogoutCurrent] = useState(false);
  const [isLoggingOutCurrent, setIsLoggingOutCurrent] = useState(false);

  const [confirmRotateKey, setConfirmRotateKey] = useState(false);
  const [isRotatingKey, setIsRotatingKey] = useState(false);
  const [issuedRecoveryKey, setIssuedRecoveryKey] = useState<string | null>(null);
  const [isRecoveryKeyVisible, setIsRecoveryKeyVisible] = useState(false);
  const [recoveryKeyConsumedReason, setRecoveryKeyConsumedReason] = useState<
    'peeked' | 'copied' | 'downloaded' | null
  >(null);

  const fetchDevices = useCallback(
    async (silent = false) => {
      if (!isPersonalized || !authService.isAuthenticated()) {
        setDevices([]);
        return;
      }
      if (silent) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setError(null);
      try {
        const list = await authService.listConnectedDevices();
        setDevices(list);
      } catch (err: any) {
        setError(err?.message || 'Nie udało się pobrać listy aktywnych urządzeń.');
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [isPersonalized]
  );

  useEffect(() => {
    if (!isPersonalized) {
      setDevices([]);
      setIssuedRecoveryKey(null);
      return;
    }

    void fetchDevices(false);
    const unsub = authService.subscribe((acc) => {
      if (!acc || acc.isGuest) {
        setDevices([]);
        setIssuedRecoveryKey(null);
        return;
      }
      void fetchDevices(true);
    });

    const handleDevicesUpdated = () => {
      void fetchDevices(true);
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('kerykio:devices-changed', handleDevicesUpdated);
    }

    return () => {
      unsub();
      if (typeof window !== 'undefined') {
        window.removeEventListener('kerykio:devices-changed', handleDevicesUpdated);
      }
    };
  }, [isPersonalized, fetchDevices]);

  const consumeOneTimeRecoveryKey = useCallback(
    (reason: 'peeked' | 'copied' | 'downloaded') => {
      authService.clearLastIssuedRecoveryKey();
      setIssuedRecoveryKey(null);
      setIsRecoveryKeyVisible(false);
      setRecoveryKeyConsumedReason(reason);
    },
    []
  );

  // W Trybie Bez Personalizacji panel urządzeń i rotacja klucza pozostają całkowicie ukryte i nie wykonują zapytań
  if (!isPersonalized) {
    return null;
  }

  const isAuthenticated = authService.isAuthenticated();
  const otherDevices = devices.filter((dev) => !dev.isCurrent);

  const handleRevokeDevice = async (deviceId: string) => {
    if (actingDeviceId) return;
    soundEffects.play('nav');
    setActingDeviceId(deviceId);
    setError(null);
    setStatusMessage(null);
    try {
      const updated = await authService.revokeDeviceSession(deviceId);
      setDevices(updated);
      setConfirmRevokeDeviceId(null);
      setStatusMessage('Wybrane urządzenie zostało odłączone od konta.');
    } catch (err: any) {
      setError(err?.message || 'Nie udało się odłączyć urządzenia.');
    } finally {
      setActingDeviceId(null);
    }
  };

  const handleStartRenameDevice = (dev: ConnectedDeviceSession) => {
    soundEffects.play('pop');
    setError(null);
    setStatusMessage(null);
    setConfirmRevokeDeviceId(null);
    setConfirmLogoutCurrent(false);
    setEditingDeviceId(dev.deviceId);
    setEditingDeviceName(dev.deviceName || '');
  };

  const handleCancelRenameDevice = () => {
    setEditingDeviceId(null);
    setEditingDeviceName('');
  };

  const handleSaveDeviceName = async (deviceId: string) => {
    if (isRenamingDevice) return;
    const trimmed = editingDeviceName.trim().replace(/\s+/g, ' ');
    if (trimmed.length < 2) {
      setError('Nazwa urządzenia musi mieć co najmniej 2 znaki.');
      return;
    }
    soundEffects.play('pop');
    setIsRenamingDevice(true);
    setError(null);
    setStatusMessage(null);
    try {
      const updated = await authService.renameDeviceSession(deviceId, trimmed);
      setDevices(updated);
      setEditingDeviceId(null);
      setEditingDeviceName('');
      setStatusMessage('Zapisano własną nazwę urządzenia.');
    } catch (err: any) {
      setError(err?.message || 'Nie udało się zmienić nazwy urządzenia.');
    } finally {
      setIsRenamingDevice(false);
    }
  };

  const handleRevokeOtherDevices = async () => {
    if (isRevokingOthers) return;
    soundEffects.play('nav');
    setIsRevokingOthers(true);
    setError(null);
    setStatusMessage(null);
    try {
      const result = await authService.revokeOtherDeviceSessions();
      setDevices(result.devices);
      setConfirmRevokeOthers(false);
      setStatusMessage(
        result.revokedCount > 0
          ? `Wylogowano pozostałe urządzenia (${result.revokedCount}).`
          : 'Brak innych aktywnych sesji do wylogowania.'
      );
    } catch (err: any) {
      setError(err?.message || 'Nie udało się wylogować pozostałych urządzeń.');
    } finally {
      setIsRevokingOthers(false);
    }
  };

  const handleLogoutCurrentDevice = async () => {
    if (isLoggingOutCurrent) return;
    soundEffects.play('nav');
    setIsLoggingOutCurrent(true);
    setError(null);
    try {
      await authService.logout();
      setConfirmLogoutCurrent(false);
      onSessionDisconnected?.();
    } catch (err: any) {
      setError(err?.message || 'Nie udało się wylogować bieżącego urządzenia.');
    } finally {
      setIsLoggingOutCurrent(false);
    }
  };

  const handleRotateRecoveryKey = async () => {
    if (isRotatingKey) return;
    soundEffects.play('pop');
    setIsRotatingKey(true);
    setError(null);
    setStatusMessage(null);
    try {
      const nextKey = await authService.rotateRecoveryKey();
      // Klucz trzymamy wyłącznie w bieżącym widoku aż do jednego podglądu / skopiowania / pobrania
      authService.clearLastIssuedRecoveryKey();
      setIssuedRecoveryKey(nextKey);
      setIsRecoveryKeyVisible(false);
      setRecoveryKeyConsumedReason(null);
      setConfirmRotateKey(false);
      setStatusMessage(
        'Wygenerowano nowy Klucz Odzyskiwania. Poprzedni klucz został unieważniony — zapisz nowy teraz (dostęp jednorazowy).'
      );
    } catch (err: any) {
      setError(err?.message || 'Nie udało się odnowić klucza odzyskiwania.');
    } finally {
      setIsRotatingKey(false);
    }
  };

  const handleToggleOneTimeEye = () => {
    if (!issuedRecoveryKey) return;
    soundEffects.play('pop');
    if (!isRecoveryKeyVisible) {
      setIsRecoveryKeyVisible(true);
      return;
    }
    consumeOneTimeRecoveryKey('peeked');
  };

  const handleCopyRecoveryKey = async () => {
    if (!issuedRecoveryKey) return;
    try {
      await navigator.clipboard.writeText(issuedRecoveryKey);
      soundEffects.play('pop');
      consumeOneTimeRecoveryKey('copied');
    } catch {
      setError('Przeglądarka zablokowała kopiowanie do schowka.');
    }
  };

  const handleDownloadRecoveryKey = () => {
    if (!issuedRecoveryKey || typeof document === 'undefined') return;
    try {
      const accountId = authService.getCurrentAccount()?.id || 'konto';
      const createdDate = new Date().toISOString();
      const fileContent = [
        'KERYKIO LEARN — KLUCZ ODZYSKIWANIA KONTA (JEDNORAZOWA KOPIA)',
        '==============================================================',
        `User ID: ${accountId}`,
        `Data wygenerowania: ${createdDate}`,
        `Klucz Odzyskiwania: ${issuedRecoveryKey}`,
        '',
        'WAZNE:',
        '- Zachowaj ten plik w bezpiecznym miejscu (np. menedzer hasel).',
        '- Nie udostepniaj klucza innym osobom.',
        '- Po wygenerowaniu kolejnego klucza ten klucz przestanie dzialac.'
      ].join('\n');

      const blob = new Blob([fileContent], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `kerykio-klucz-odzyskiwania-${accountId}.txt`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      soundEffects.play('pop');
      consumeOneTimeRecoveryKey('downloaded');
    } catch {
      setError('Nie udało się wygenerować pliku z Kluczem Odzyskiwania.');
    }
  };

  const containerClass =
    variant === 'settings'
      ? 'settings-section-card p-6 space-y-5 shadow-lg'
      : 'smoked-liquid-glass liquid-glass-grounded rounded-3xl p-6 sm:p-7 border border-white/15 space-y-5 shadow-xl';

  return (
    <section className={containerClass} data-testid="connected-devices-panel">
      {/* Nagłówek sekcji */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start space-x-3">
          <div className="w-9 h-9 rounded-2xl smoked-liquid-glass bg-indigo-500/20 border border-indigo-400/35 flex items-center justify-center text-indigo-300 shrink-0">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-bold text-white">
              Podłączone urządzenia i aktywne sesje
            </h3>
            <p className="text-[11px] text-slate-300 mt-0.5 leading-relaxed">
              Sprawdź, które urządzenia mają dostęp do Twojego konta Kerykio Learn, odłącz utracone sesje lub odnów Klucz Odzyskiwania.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isAuthenticated && (
            <button
              type="button"
              onClick={() => void fetchDevices(true)}
              disabled={isLoading || isRefreshing}
              className="px-3.5 py-2 rounded-full settings-capsule-btn smoked-liquid-glass border border-white/15 hover:border-indigo-400/50 text-xs font-semibold text-slate-200 hover:text-white flex items-center space-x-1.5 transition-all cursor-pointer disabled:opacity-50"
            >
              {isRefreshing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-300" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5 text-indigo-300" />
              )}
              <span>Odśwież</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-2xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-200 flex items-start space-x-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {statusMessage && (
        <div className="p-3 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 text-xs text-emerald-200 flex items-start space-x-2">
          <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <span>{statusMessage}</span>
        </div>
      )}

      {!isAuthenticated ? (
        <div className="p-4 rounded-2xl settings-row-tile border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-slate-300 leading-relaxed">
            To urządzenie działa obecnie w sesji lokalnej bez tokenu chmurowego. Połącz je aparatem przez kod QR lub Kluczem Odzyskiwania, aby zarządzać sesjami wielu urządzeń.
          </p>
          {onOpenExistingAccount && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onOpenExistingAccount('qr', { autoScanQr: true })}
                className="px-4 py-2 rounded-full bg-indigo-600/85 hover:bg-indigo-500 text-xs font-bold text-white flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Skanuj QR aparatem</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenExistingAccount('qr')}
                className="px-4 py-2 rounded-full smoked-liquid-glass border border-white/15 hover:border-indigo-400/50 text-xs font-semibold text-slate-100 hover:text-white shrink-0 cursor-pointer transition-colors"
              >
                Połącz urządzenie
              </button>
            </div>
          )}
        </div>
      ) : isLoading ? (
        <div className="py-6 flex items-center justify-center space-x-2 text-xs text-slate-300">
          <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
          <span>Ładowanie listy aktywnych urządzeń...</span>
        </div>
      ) : devices.length === 0 ? (
        <div className="p-4 rounded-2xl settings-row-tile border border-white/10 text-xs text-slate-300">
          Brak zarejestrowanych aktywnych sesji urządzeń.
        </div>
      ) : (
        <div className="space-y-3">
          {devices.map((dev) => {
            const isConfirmingRevoke = confirmRevokeDeviceId === dev.deviceId;
            const isActing = actingDeviceId === dev.deviceId;
            const isEditingName = editingDeviceId === dev.deviceId;

            return (
              <div
                key={dev.deviceId}
                className={`p-4 rounded-2xl settings-row-tile border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  dev.isCurrent ? 'border-indigo-400/40 bg-indigo-500/10' : 'border-white/10'
                }`}
              >
                <div className="flex items-start space-x-3 min-w-0 flex-1">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                      dev.isCurrent
                        ? 'bg-indigo-500/25 border-indigo-400/45 text-indigo-200'
                        : 'bg-slate-800/70 border-white/10 text-slate-300'
                    }`}
                  >
                    {renderDeviceIcon(dev.deviceType)}
                  </div>
                  <div className="min-w-0 flex-1">
                    {isEditingName ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={editingDeviceName}
                          onChange={(e) => setEditingDeviceName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleSaveDeviceName(dev.deviceId);
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              handleCancelRenameDevice();
                            }
                          }}
                          maxLength={80}
                          autoFocus
                          placeholder="np. Samsung S23 Piotr"
                          aria-label="Własna nazwa urządzenia"
                          className="w-full sm:w-64 px-3 py-1.5 rounded-xl smoked-liquid-glass border border-indigo-400/50 text-xs sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-indigo-300"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveDeviceName(dev.deviceId)}
                          disabled={isRenamingDevice}
                          className="px-2.5 py-1.5 rounded-full bg-indigo-600/85 hover:bg-indigo-500 text-[11px] font-semibold text-white flex items-center space-x-1 cursor-pointer disabled:opacity-50"
                        >
                          {isRenamingDevice ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                          <span>Zapisz</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleCancelRenameDevice}
                          disabled={isRenamingDevice}
                          className="px-2 py-1.5 rounded-full smoked-liquid-glass border border-white/15 text-[11px] text-slate-300 hover:text-white cursor-pointer"
                          title="Anuluj edycję nazwy"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs sm:text-sm font-bold text-white truncate">
                          {dev.deviceName || 'Nieznane urządzenie'}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleStartRenameDevice(dev)}
                          title="Zmień nazwę urządzenia (np. mój telefon)"
                          aria-label={`Zmień nazwę urządzenia ${dev.deviceName || dev.deviceId}`}
                          className="p-1 rounded-lg smoked-liquid-glass border border-white/10 hover:border-indigo-400/50 text-slate-400 hover:text-indigo-200 transition-colors cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <span className="text-[10px] font-mono text-slate-400">
                          ID {formatMaskedDeviceSuffix(dev.deviceId)}
                        </span>
                        {dev.customName && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-indigo-500/15 border border-indigo-400/30 text-indigo-200">
                            Nazwa własna
                          </span>
                        )}
                        {dev.isCurrent && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 border border-emerald-400/40 text-emerald-200">
                            To urządzenie
                          </span>
                        )}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1 text-[11px] text-slate-400">
                      <span>Połączono: {formatDeviceTimestamp(dev.createdAt)}</span>
                      <span>Ostatnia aktywność: {formatDeviceTimestamp(dev.lastSeenAt)}</span>
                    </div>
                  </div>
                </div>

                {/* Akcje dla urządzenia */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {dev.isCurrent ? (
                    confirmLogoutCurrent ? (
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-amber-200 font-semibold">Wylogować to urządzenie?</span>
                        <button
                          type="button"
                          onClick={() => void handleLogoutCurrentDevice()}
                          disabled={isLoggingOutCurrent}
                          className="px-3 py-1.5 rounded-full bg-rose-600/85 hover:bg-rose-500 text-[11px] font-semibold text-white flex items-center space-x-1 cursor-pointer disabled:opacity-50"
                        >
                          {isLoggingOutCurrent && <Loader2 className="w-3 h-3 animate-spin" />}
                          <span>Tak, wyloguj</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmLogoutCurrent(false)}
                          className="px-2.5 py-1.5 rounded-full smoked-liquid-glass border border-white/15 text-[11px] text-slate-300 hover:text-white cursor-pointer"
                        >
                          Anuluj
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmLogoutCurrent(true)}
                        className="px-3.5 py-1.5 rounded-full smoked-liquid-glass border border-rose-400/35 hover:border-rose-400/70 text-xs font-semibold text-rose-200 hover:text-white flex items-center space-x-1.5 cursor-pointer transition-colors"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Wyloguj to urządzenie</span>
                      </button>
                    )
                  ) : isConfirmingRevoke ? (
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-amber-200 font-semibold">Odłączyć sesję?</span>
                      <button
                        type="button"
                        onClick={() => void handleRevokeDevice(dev.deviceId)}
                        disabled={isActing}
                        className="px-3 py-1.5 rounded-full bg-rose-600/85 hover:bg-rose-500 text-[11px] font-semibold text-white flex items-center space-x-1 cursor-pointer disabled:opacity-50"
                      >
                        {isActing && <Loader2 className="w-3 h-3 animate-spin" />}
                        <span>Tak, odłącz</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRevokeDeviceId(null)}
                        className="px-2.5 py-1.5 rounded-full smoked-liquid-glass border border-white/15 text-[11px] text-slate-300 hover:text-white cursor-pointer"
                      >
                        Anuluj
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmRevokeDeviceId(dev.deviceId)}
                      className="px-3.5 py-1.5 rounded-full smoked-liquid-glass border border-rose-400/30 hover:border-rose-400/65 text-xs font-semibold text-rose-200 hover:text-white flex items-center space-x-1.5 cursor-pointer transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Odłącz</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {otherDevices.length > 0 && (
            <div className="pt-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <span className="text-[11px] text-slate-400">
                Wykryto inne aktywne urządzenia ({otherDevices.length}). W razie zgubienia telefonu możesz je natychmiast odłączyć.
              </span>
              {confirmRevokeOthers ? (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleRevokeOtherDevices()}
                    disabled={isRevokingOthers}
                    className="px-3.5 py-2 rounded-full bg-rose-600/85 hover:bg-rose-500 text-xs font-semibold text-white flex items-center space-x-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {isRevokingOthers && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Potwierdź wylogowanie innych ({otherDevices.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmRevokeOthers(false)}
                    className="px-3 py-2 rounded-full smoked-liquid-glass border border-white/15 text-xs text-slate-300 hover:text-white cursor-pointer"
                  >
                    Anuluj
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmRevokeOthers(true)}
                  className="px-4 py-2 rounded-full smoked-liquid-glass border border-rose-400/40 hover:border-rose-400/75 text-xs font-semibold text-rose-200 hover:text-white shrink-0 cursor-pointer transition-colors"
                >
                  Wyloguj wszystkie inne urządzenia ({otherDevices.length})
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Sekcja rotacji Klucza Odzyskiwania */}
      {isAuthenticated && showRecoveryKeySection && (
        <div className="pt-4 border-t border-white/10 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start space-x-2.5">
              <KeyRound className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-bold text-white">Klucz Odzyskiwania konta</div>
                <p className="text-[11px] text-slate-300 mt-0.5 leading-relaxed">
                  Poprzedniego klucza nie da się podejrzeć wstecz (serwer przechowuje wyłącznie jego kryptograficzny skrót). Po wygenerowaniu nowego klucza możesz go dokładnie raz podejrzeć, skopiować lub pobrać jako plik — potem zniknie na stałe.
                </p>
              </div>
            </div>

            {!confirmRotateKey ? (
              <button
                type="button"
                onClick={() => setConfirmRotateKey(true)}
                className="px-4 py-2 rounded-full settings-capsule-btn smoked-liquid-glass border border-amber-400/35 hover:border-amber-300/70 text-xs font-semibold text-amber-200 hover:text-white shrink-0 cursor-pointer transition-colors"
              >
                Odnów Klucz Odzyskiwania
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleRotateRecoveryKey()}
                  disabled={isRotatingKey}
                  className="px-3.5 py-2 rounded-full bg-amber-600/85 hover:bg-amber-500 text-xs font-semibold text-white flex items-center space-x-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isRotatingKey && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Unieważnij stary i generuj nowy</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmRotateKey(false)}
                  className="px-3 py-2 rounded-full smoked-liquid-glass border border-white/15 text-xs text-slate-300 hover:text-white cursor-pointer"
                >
                  Anuluj
                </button>
              </div>
            )}
          </div>

          {issuedRecoveryKey && (
            <div
              className="p-4 rounded-2xl bg-amber-500/10 border border-amber-400/40 space-y-3"
              data-testid="rotated-recovery-key-box"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-amber-200 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  <span>
                    Nowy Klucz Odzyskiwania — tylko 1 użycie ({isRecoveryKeyVisible ? 'podgląd otwarty' : 'ukryty dla bezpieczeństwa'})
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => consumeOneTimeRecoveryKey('peeked')}
                  className="p-1 rounded-full text-slate-300 hover:text-white cursor-pointer"
                  title="Zamknij i trwale usuń z ekranu"
                  aria-label="Zamknij i usuń klucz z ekranu"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 p-3 rounded-xl bg-slate-950/60 border border-white/10">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <code
                    data-testid="rotated-recovery-key-value"
                    className={`text-xs sm:text-sm font-mono font-bold tracking-wider break-all ${
                      isRecoveryKeyVisible ? 'text-amber-200 select-all' : 'text-slate-400 select-none'
                    }`}
                  >
                    {isRecoveryKeyVisible ? issuedRecoveryKey : 'KREC-••••-••••-••••-••••'}
                  </code>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleToggleOneTimeEye}
                    data-testid="recovery-key-eye-btn"
                    className={`px-3 py-1.5 rounded-full smoked-liquid-glass border text-xs font-semibold flex items-center space-x-1.5 cursor-pointer transition-colors ${
                      isRecoveryKeyVisible
                        ? 'border-rose-400/45 text-rose-100 hover:text-white bg-rose-500/15'
                        : 'border-amber-400/40 text-amber-100 hover:text-white'
                    }`}
                  >
                    {isRecoveryKeyVisible ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>Ukryj na stałe</span>
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        <span>Pokaż (1 raz)</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleCopyRecoveryKey()}
                    data-testid="recovery-key-copy-once-btn"
                    className="px-3 py-1.5 rounded-full smoked-liquid-glass border border-amber-400/40 text-xs font-semibold text-amber-100 hover:text-white flex items-center space-x-1.5 shrink-0 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Kopiuj (1 raz)</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadRecoveryKey}
                    data-testid="recovery-key-download-once-btn"
                    className="px-3 py-1.5 rounded-full bg-amber-600/75 hover:bg-amber-600/95 border border-amber-400/50 text-xs font-bold text-white flex items-center space-x-1.5 shrink-0 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Pobierz (.txt)</span>
                  </button>
                </div>
              </div>

              <p className="text-[11px] text-amber-200/85 leading-relaxed">
                Po pobraniu pliku, jednorazowym skopiowaniu lub zamknięciu podglądu oczkiem klucz zostanie trwale wymazany z pamięci ekranu i nie będzie możliwości podejrzenia go ponownie bez wygenerowania kolejnego klucza.
              </p>
            </div>
          )}

          {!issuedRecoveryKey && recoveryKeyConsumedReason && (
            <div
              className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-400/35 flex items-center justify-between gap-2 text-xs text-emerald-100"
              data-testid="recovery-key-consumed-notice"
            >
              <div className="flex items-start gap-2">
                <Lock className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
                <span>
                  {recoveryKeyConsumedReason === 'downloaded'
                    ? 'Pobrano plik z Kluczem Odzyskiwania. Jednorazowy dostęp wygasł i klucz został usunięty z pamięci ekranu.'
                    : recoveryKeyConsumedReason === 'copied'
                    ? 'Skopiowano Klucz Odzyskiwania do schowka. Jednorazowy dostęp wygasł i klucz został usunięty z pamięci ekranu.'
                    : 'Jednorazowy podgląd Klucza Odzyskiwania został wykorzystany i trwale usunięty z ekranu.'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setRecoveryKeyConsumedReason(null)}
                className="p-1 rounded-full text-emerald-200/80 hover:text-white cursor-pointer shrink-0"
                aria-label="Zamknij komunikat"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
