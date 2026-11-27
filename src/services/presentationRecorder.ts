export type PresentationRecordingStatus =
  | 'idle'
  | 'requesting'
  | 'recording'
  | 'paused'
  | 'finalizing'
  | 'completed'
  | 'error';

export interface SupportedRecordingFormat {
  mimeType: string;
  extension: 'mp4' | 'webm';
  label: string;
}

export interface PresentationRecordingArtifact {
  filename: string;
  mimeType: string;
  extension: 'mp4' | 'webm';
  sizeBytes: number;
  downloadUrl: string;
  createdAt: string;
}

const MIME_CANDIDATES: ReadonlyArray<SupportedRecordingFormat> = [
  { mimeType: 'video/mp4;codecs=avc1.640028', extension: 'mp4', label: 'MP4 (H.264 High)' },
  { mimeType: 'video/mp4;codecs=avc1.42E01E', extension: 'mp4', label: 'MP4 (H.264)' },
  { mimeType: 'video/mp4', extension: 'mp4', label: 'MP4' },
  { mimeType: 'video/webm;codecs=vp9', extension: 'webm', label: 'WebM (VP9)' },
  { mimeType: 'video/webm;codecs=vp8', extension: 'webm', label: 'WebM (VP8)' },
  { mimeType: 'video/webm', extension: 'webm', label: 'WebM' }
];

/**
 * Probes real browser MediaRecorder support in priority order.
 * Never reports MP4 unless `MediaRecorder.isTypeSupported` returns true for an MP4 MIME type.
 */
export function detectSupportedRecordingFormat(
  isSupportedFn?: (mime: string) => boolean
): SupportedRecordingFormat | null {
  const probe =
    isSupportedFn ??
    (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
      ? (mime: string) => {
          try {
            return MediaRecorder.isTypeSupported(mime);
          } catch {
            return false;
          }
        }
      : null);

  if (!probe) return null;

  for (const candidate of MIME_CANDIDATES) {
    if (probe(candidate.mimeType)) {
      return candidate;
    }
  }
  return null;
}

export function isTabCaptureSupported(): boolean {
  return Boolean(
    typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getDisplayMedia === 'function' &&
      typeof MediaRecorder !== 'undefined'
  );
}

export function buildPresentationFilename(extension: 'mp4' | 'webm', date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `kerykio-learn-presentation-${yyyy}-${mm}-${dd}-${hh}-${min}-${ss}.${extension}`;
}

export function resolveExtensionForMime(mimeType: string): 'mp4' | 'webm' {
  return mimeType.toLowerCase().includes('mp4') ? 'mp4' : 'webm';
}

export function triggerBlobDownload(url: string, filename: string): void {
  if (typeof document === 'undefined') return;
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    try {
      document.body.removeChild(link);
    } catch {}
  }, 500);
}

/**
 * Optional browser-tab MediaRecorder controller for Presentation Mode.
 * Audio/microphone capture is intentionally disabled; narration is added externally.
 */
export class PresentationTabRecorder {
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private selectedFormat: SupportedRecordingFormat | null = null;
  private lastArtifact: PresentationRecordingArtifact | null = null;
  private onUnexpectedTrackEnd?: () => void;

  public async prepareTabCapture(onUnexpectedEnd?: () => void): Promise<SupportedRecordingFormat> {
    this.disposeStreamOnly();
    this.chunks = [];
    this.onUnexpectedTrackEnd = onUnexpectedEnd;

    if (!isTabCaptureSupported()) {
      throw new Error(
        'Ta przeglądarka nie obsługuje przechwytywania karty lub MediaRecorder. Użyj OBS lub nowoczesnej przeglądarki Chromium/Edge/Chrome.'
      );
    }

    const format = detectSupportedRecordingFormat();
    if (!format) {
      throw new Error(
        'Przeglądarka nie zgłasza żadnego obsługiwanego kodeka wideo (MP4/WebM) dla MediaRecorder.'
      );
    }

    const displayMediaOptions = {
      video: {
        displaySurface: 'browser',
        width: { ideal: 1920, max: 2560 },
        height: { ideal: 1080, max: 1440 },
        frameRate: { ideal: 60, max: 60 }
      },
      audio: false,
      preferCurrentTab: true,
      selfBrowserSurface: 'include',
      surfaceSwitching: 'exclude',
      systemAudio: 'exclude'
    } as DisplayMediaStreamOptions;

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia(displayMediaOptions);
    } catch (err: any) {
      if (err?.name === 'NotAllowedError' || err?.name === 'AbortError') {
        throw new Error(
          'Anulowano lub odmówiono uprawnienia do nagrywania karty przeglądarki. Możesz włączyć nagrywanie ponownie lub nagrać prezentację w OBS.'
        );
      }
      throw new Error(err?.message || 'Nie udało się rozpocząć przechwytywania karty przeglądarki.');
    }

    const videoTrack = stream.getVideoTracks()[0];
    if (!videoTrack) {
      stream.getTracks().forEach((t) => t.stop());
      throw new Error('Wybrane źródło nie zawiera ścieżki wideo.');
    }

    videoTrack.addEventListener('ended', () => {
      if (this.recorder && this.recorder.state !== 'inactive') {
        this.onUnexpectedTrackEnd?.();
      }
    });

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, {
        mimeType: format.mimeType,
        videoBitsPerSecond: 8_000_000
      });
    } catch {
      recorder = new MediaRecorder(stream);
    }

    const actualMime = recorder.mimeType || format.mimeType;
    this.selectedFormat = {
      mimeType: actualMime,
      extension: resolveExtensionForMime(actualMime),
      label: format.label
    };
    this.stream = stream;
    this.recorder = recorder;

    recorder.addEventListener('dataavailable', (event: BlobEvent) => {
      if (event.data && event.data.size > 0) {
        this.chunks.push(event.data);
      }
    });

    return this.selectedFormat;
  }

  public beginRecording(): void {
    if (!this.recorder) {
      throw new Error('Strumień przechwytywania karty nie został jeszcze przygotowany.');
    }
    if (this.recorder.state === 'inactive') {
      this.chunks = [];
      this.recorder.start(500);
    }
  }

  public isPrepared(): boolean {
    return Boolean(this.stream && this.recorder && this.recorder.state === 'inactive');
  }

  public async startTabCapture(onUnexpectedEnd?: () => void): Promise<SupportedRecordingFormat> {
    const fmt = await this.prepareTabCapture(onUnexpectedEnd);
    this.beginRecording();
    return fmt;
  }

  public pause(): void {
    if (this.recorder && this.recorder.state === 'recording') {
      try {
        this.recorder.pause();
      } catch {}
    }
  }

  public resume(): void {
    if (this.recorder && this.recorder.state === 'paused') {
      try {
        this.recorder.resume();
      } catch {}
    }
  }

  public isActive(): boolean {
    return Boolean(this.recorder && (this.recorder.state === 'recording' || this.recorder.state === 'paused'));
  }

  public async stopAndDownload(): Promise<PresentationRecordingArtifact> {
    const recorder = this.recorder;
    const stream = this.stream;
    const format = this.selectedFormat;

    if (!recorder || !format) {
      this.disposeStreamOnly();
      throw new Error('Brak aktywnego nagrania do sfinalizowania.');
    }

    if (recorder.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        const finalize = () => {
          recorder.removeEventListener('stop', finalize);
          recorder.removeEventListener('error', finalize);
          resolve();
        };
        recorder.addEventListener('stop', finalize, { once: true });
        recorder.addEventListener('error', finalize, { once: true });
        try {
          recorder.requestData();
        } catch {}
        try {
          recorder.stop();
        } catch {
          resolve();
        }
        window.setTimeout(resolve, 2500);
      });
    }

    stream?.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {}
    });
    this.stream = null;
    this.recorder = null;

    const actualMime = format.mimeType || 'video/webm';
    const blob = new Blob(this.chunks, { type: actualMime });
    this.chunks = [];

    if (blob.size === 0) {
      throw new Error('Plik nagrania jest pusty (0 B). Sprawdź uprawnienia przechwytywania karty w przeglądarce.');
    }

    if (this.lastArtifact?.downloadUrl) {
      try {
        URL.revokeObjectURL(this.lastArtifact.downloadUrl);
      } catch {}
    }

    const extension = resolveExtensionForMime(actualMime);
    const filename = buildPresentationFilename(extension);
    const downloadUrl = URL.createObjectURL(blob);

    const artifact: PresentationRecordingArtifact = {
      filename,
      mimeType: actualMime,
      extension,
      sizeBytes: blob.size,
      downloadUrl,
      createdAt: new Date().toISOString()
    };
    this.lastArtifact = artifact;

    triggerBlobDownload(downloadUrl, filename);
    return artifact;
  }

  public getLastArtifact(): PresentationRecordingArtifact | null {
    return this.lastArtifact;
  }

  public redownloadLast(): void {
    if (this.lastArtifact) {
      triggerBlobDownload(this.lastArtifact.downloadUrl, this.lastArtifact.filename);
    }
  }

  public disposeStreamOnly(): void {
    if (this.recorder && this.recorder.state !== 'inactive') {
      try {
        this.recorder.stop();
      } catch {}
    }
    if (this.stream) {
      this.stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {}
      });
    }
    this.recorder = null;
    this.stream = null;
  }

  public disposeAll(): void {
    this.disposeStreamOnly();
    if (this.lastArtifact?.downloadUrl) {
      try {
        URL.revokeObjectURL(this.lastArtifact.downloadUrl);
      } catch {}
    }
    this.lastArtifact = null;
    this.chunks = [];
  }
}
