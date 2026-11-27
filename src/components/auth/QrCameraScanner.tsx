import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Camera,
  ImagePlus,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  X
} from 'lucide-react';
import { soundEffects } from '../../utils/soundEffects';
import { extractClientPairingToken } from '../../services/existingAccountConnect';
import {
  createNativeQrDetector,
  decodeQrFromImageFile,
  decodeQrWithJsQr
} from '../../utils/qrScannerDecoder';

export interface QrCameraScannerProps {
  onDetected: (rawQrValue: string) => void;
  onClose: () => void;
  disabled?: boolean;
}

const SCAN_INTERVAL_MS = 140;

export const QrCameraScanner: React.FC<QrCameraScannerProps> = ({
  onDetected,
  onClose,
  disabled = false
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const detectedOnceRef = useRef<boolean>(false);
  const isUnmountedRef = useRef<boolean>(false);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [status, setStatus] = useState<'initializing' | 'scanning' | 'decoding_file' | 'error'>('initializing');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [hintMessage, setHintMessage] = useState<string | null>(null);

  const stopCameraStream = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore track stop error
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      try {
        videoRef.current.srcObject = null;
      } catch {
        // ignore video cleanup error
      }
    }
  }, []);

  const handleCandidateQrText = useCallback(
    (rawValue: string | null | undefined): boolean => {
      if (!rawValue || detectedOnceRef.current) return false;
      const trimmed = rawValue.trim();
      if (!trimmed) return false;

      const token = extractClientPairingToken(trimmed);
      if (!token) {
        setHintMessage('Zeskanowany kod nie jest kodem parowania Kerykio Learn. Nakieruj aparat na kod QR z drugiego urządzenia.');
        return false;
      }

      detectedOnceRef.current = true;
      soundEffects.play('pop');
      stopCameraStream();
      onDetected(trimmed);
      return true;
    },
    [onDetected, stopCameraStream]
  );

  useEffect(() => {
    isUnmountedRef.current = false;
    detectedOnceRef.current = false;

    const startScanner = async () => {
      stopCameraStream();
      setStatus('initializing');
      setErrorMessage(null);
      setHintMessage(null);

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setStatus('error');
        setErrorMessage(
          typeof window !== 'undefined' && !window.isSecureContext
            ? 'Dostęp do aparatu wymaga bezpiecznego połączenia HTTPS. Możesz jednak wgrać zdjęcie kodu QR poniżej.'
            : 'Twoja przeglądarka nie udostępnia podglądu kamery na żywo. Możesz wgrać zdjęcie kodu QR lub wkleić link poniżej.'
        );
        return;
      }

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 720 }
          },
          audio: false
        });
      } catch (err: any) {
        if (isUnmountedRef.current) return;
        const name = String(err?.name || '');
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setErrorMessage('Brak zgody na dostęp do aparatu. Zezwól na kamerę w ustawieniach przeglądarki lub wybierz zdjęcie kodu QR.');
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setErrorMessage('Nie wykryto kamery w tym urządzeniu. Możesz wgrać zdjęcie kodu QR lub wkleić jednorazowy link.');
        } else {
          setErrorMessage('Nie udało się uruchomić aparatu w aplikacji. Możesz spróbować ponownie lub wybrać zdjęcie kodu QR.');
        }
        setStatus('error');
        return;
      }

      if (isUnmountedRef.current) {
        stream.getTracks().forEach((t) => {
          try { t.stop(); } catch {}
        });
        return;
      }

      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) {
        stopCameraStream();
        return;
      }

      video.srcObject = stream;
      video.setAttribute('playsinline', 'true');
      try {
        await video.play();
      } catch {
        // Autoplay fallback jest obsługiwany przez atrybuty muted/playsInline
      }

      if (isUnmountedRef.current) {
        stopCameraStream();
        return;
      }

      setStatus('scanning');

      const nativeDetector = await createNativeQrDetector();

      const scanFrame = async () => {
        if (isUnmountedRef.current || detectedOnceRef.current || disabled) return;
        const currentVideo = videoRef.current;
        if (!currentVideo || currentVideo.readyState < 2 || currentVideo.videoWidth === 0 || currentVideo.videoHeight === 0) {
          timerRef.current = setTimeout(() => void scanFrame(), SCAN_INTERVAL_MS);
          return;
        }

        try {
          if (nativeDetector) {
            const detected = await nativeDetector.detect(currentVideo);
            const firstMatch = detected.find((item) => typeof item?.rawValue === 'string' && item.rawValue.trim().length > 0);
            if (firstMatch?.rawValue && handleCandidateQrText(firstMatch.rawValue)) {
              return;
            }
          } else {
            let canvas = canvasRef.current;
            if (!canvas) {
              canvas = document.createElement('canvas');
              canvasRef.current = canvas;
            }
            const maxDim = 640;
            const scale = Math.min(1, maxDim / Math.max(currentVideo.videoWidth, currentVideo.videoHeight));
            const targetW = Math.max(1, Math.round(currentVideo.videoWidth * scale));
            const targetH = Math.max(1, Math.round(currentVideo.videoHeight * scale));
            if (canvas.width !== targetW || canvas.height !== targetH) {
              canvas.width = targetW;
              canvas.height = targetH;
            }
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(currentVideo, 0, 0, targetW, targetH);
              const imgData = ctx.getImageData(0, 0, targetW, targetH);
              const decoded = await decodeQrWithJsQr(imgData.data, targetW, targetH);
              if (decoded && handleCandidateQrText(decoded)) {
                return;
              }
            }
          }
        } catch {
          // Pojedyncza klatka nie zatrzymuje skanera
        }

        if (!isUnmountedRef.current && !detectedOnceRef.current) {
          timerRef.current = setTimeout(() => void scanFrame(), SCAN_INTERVAL_MS);
        }
      };

      timerRef.current = setTimeout(() => void scanFrame(), SCAN_INTERVAL_MS);
    };

    void startScanner();

    return () => {
      isUnmountedRef.current = true;
      stopCameraStream();
    };
  }, [disabled, facingMode, handleCandidateQrText, stopCameraStream]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setStatus('decoding_file');
    setErrorMessage(null);
    setHintMessage(null);
    try {
      const decoded = await decodeQrFromImageFile(file);
      if (!decoded) {
        setHintMessage('Nie udało się odczytać kodu QR z wybranego zdjęcia. Upewnij się, że cały kod QR jest wyraźny.');
        setStatus(streamRef.current ? 'scanning' : 'error');
        return;
      }
      if (!handleCandidateQrText(decoded)) {
        setStatus(streamRef.current ? 'scanning' : 'error');
      }
    } catch {
      setErrorMessage('Nie udało się odczytać pliku obrazu kodu QR.');
      setStatus(streamRef.current ? 'scanning' : 'error');
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopCameraStream();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, stopCameraStream]);

  const scannerOverlay = (
    <div
      className="fixed inset-0 z-[10060] flex items-center justify-center p-3 sm:p-6 bg-slate-950/80 backdrop-blur-md overflow-y-auto animate-fadeIn"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          stopCameraStream();
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Skaner kodu QR w aplikacji"
        className="w-full max-w-md my-auto p-4 sm:p-5 rounded-3xl bg-slate-950/92 border border-indigo-400/40 space-y-3 shadow-2xl"
        data-testid="qr-camera-scanner"
      >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-full bg-indigo-500/20 border border-indigo-400/40 flex items-center justify-center text-indigo-300 shrink-0">
            <Camera className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold text-white truncate">Skaner kodu QR w aplikacji</p>
            <p className="text-[10px] text-slate-300 truncate">
              Wyśrodkuj kod QR wewnątrz zaokrąglonego pola
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {status !== 'error' && (
            <button
              type="button"
              onClick={() => {
                soundEffects.play('pop');
                setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'));
              }}
              className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-slate-200 hover:text-white transition-colors cursor-pointer"
              title="Przełącz kamerę (przód / tył)"
              aria-label="Przełącz kamerę"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              stopCameraStream();
              onClose();
            }}
            className="px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-slate-200 hover:text-white flex items-center gap-1 transition-colors cursor-pointer"
            aria-label="Zamknij skaner QR"
          >
            <X className="w-3.5 h-3.5" />
            <span>Zamknij</span>
          </button>
        </div>
      </div>

      {/* Wyśrodkowane, ładnie zaokrąglone pole celownika aparatu */}
      <div className="relative mx-auto w-full max-w-[280px] aspect-square rounded-[28px] overflow-hidden bg-slate-900 border-2 border-indigo-400/45 shadow-inner flex items-center justify-center">
        <video
          ref={videoRef}
          muted
          playsInline
          autoPlay
          className={`w-full h-full object-cover transition-opacity duration-300 ${
            status === 'scanning' ? 'opacity-100' : 'opacity-25'
          } ${facingMode === 'user' ? '-scale-x-100' : ''}`}
        />

        {/* Przyciemniona ramka z wyśrodkowanym zaokrąglonym okienkiem na kod QR */}
        {status !== 'error' && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="relative w-[68%] h-[68%] rounded-2xl border-2 border-indigo-300/80 shadow-[0_0_0_999px_rgba(2,6,23,0.48)]">
              <span className="absolute -top-0.5 -left-0.5 w-5 h-5 border-t-[3px] border-l-[3px] border-emerald-400 rounded-tl-2xl" />
              <span className="absolute -top-0.5 -right-0.5 w-5 h-5 border-t-[3px] border-r-[3px] border-emerald-400 rounded-tr-2xl" />
              <span className="absolute -bottom-0.5 -left-0.5 w-5 h-5 border-b-[3px] border-l-[3px] border-emerald-400 rounded-bl-2xl" />
              <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 border-b-[3px] border-r-[3px] border-emerald-400 rounded-br-2xl" />
            </div>
          </div>
        )}

        {(status === 'initializing' || status === 'decoding_file') && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/65 backdrop-blur-sm p-4 text-center">
            <Loader2 className="w-6 h-6 text-indigo-300 animate-spin" />
            <span className="text-xs font-medium text-slate-200">
              {status === 'decoding_file' ? 'Odczytuję kod QR ze zdjęcia...' : 'Uruchamiam aparat...'}
            </span>
          </div>
        )}

        {status === 'error' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-slate-950/90 p-5 text-center">
            <ShieldAlert className="w-7 h-7 text-amber-300 shrink-0" />
            <p className="text-[11px] sm:text-xs text-slate-200 leading-relaxed">
              {errorMessage || 'Aparat jest niedostępny na tym urządzeniu.'}
            </p>
          </div>
        )}
      </div>

      {hintMessage && (
        <div
          role="status"
          className="p-2.5 rounded-2xl bg-amber-500/15 border border-amber-400/35 text-[11px] text-amber-100 flex items-start gap-2"
        >
          <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
          <span>{hintMessage}</span>
        </div>
      )}

      {/* Opcjonalny fallback zdjęciem z aparatu / galerii bez opuszczania aplikacji */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <span className="text-[10px] text-slate-400">
          Kamera zamyka się automatycznie po wykryciu kodu.
        </span>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFileChange}
          className="hidden"
          aria-hidden="true"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={status === 'decoding_file'}
          className="px-3 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 text-[11px] font-semibold text-slate-200 hover:text-white flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
        >
          <ImagePlus className="w-3.5 h-3.5 text-indigo-300" />
          <span>Zrób / wybierz zdjęcie QR</span>
        </button>
      </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(scannerOverlay, document.body);
  }
  return scannerOverlay;
};

export default QrCameraScanner;
