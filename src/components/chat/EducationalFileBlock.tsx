import React, { useState, useEffect } from 'react';
import {
  FileText,
  Table,
  Presentation,
  Download,
  Check,
  FileCode,
  Sparkles,
  Lock,
  ArrowDownToLine
} from 'lucide-react';
import {
  EducationalDocument,
  fileGenerationService,
  computeStableDocumentFileId
} from '../../services/fileGenerationService';
import { fileQuotaService, FileQuotaState } from '../../services/fileQuotaService';
import { soundEffects } from '../../utils/soundEffects';

interface Props {
  documentData: EducationalDocument;
}

export const EducationalFileBlock: React.FC<Props> = ({ documentData }) => {
  const [quota, setQuota] = useState<FileQuotaState>(fileQuotaService.getQuota());
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadSuccess, setDownloadSuccess] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  useEffect(() => {
    const unsub = fileQuotaService.subscribe(setQuota);
    fileQuotaService.fetchQuota().then(setQuota).catch(() => {});
    return unsub;
  }, []);

  const type = (documentData.type || 'pdf').toLowerCase();
  const isPdf = type === 'pdf';
  const isDocx = type === 'docx' || type === 'word' || type === 'doc';
  const isXlsx = type === 'xlsx' || type === 'excel' || type === 'sheet';
  const isPptx = type === 'pptx' || type === 'powerpoint' || type === 'slides';

  const ext = isPdf ? 'pdf' : isDocx ? 'docx' : isXlsx ? 'xlsx' : 'pptx';

  const typeLabel = isPdf
    ? 'Dokument PDF'
    : isDocx
    ? 'Dokument Word (.docx)'
    : isXlsx
    ? 'Arkusz Excel (.xlsx)'
    : 'Prezentacja PowerPoint (.pptx)';

  const iconBg = isPdf
    ? 'bg-rose-500/20 text-rose-300 border-rose-400/35'
    : isDocx
    ? 'bg-sky-500/20 text-sky-300 border-sky-400/35'
    : isXlsx
    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/35'
    : 'bg-amber-500/20 text-amber-300 border-amber-400/35';

  const buttonGlass = isPdf
    ? 'bg-rose-500/20 hover:bg-rose-500/30 text-rose-100 border-rose-400/40 shadow-[0_2px_12px_rgba(244,63,94,0.25)]'
    : isDocx
    ? 'bg-sky-500/20 hover:bg-sky-500/30 text-sky-100 border-sky-400/40 shadow-[0_2px_12px_rgba(14,165,233,0.25)]'
    : isXlsx
    ? 'bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-100 border-emerald-400/40 shadow-[0_2px_12px_rgba(16,185,129,0.25)]'
    : 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 border-amber-400/40 shadow-[0_2px_12px_rgba(245,158,11,0.25)]';

  const Icon = isPdf
    ? FileText
    : isDocx
    ? FileCode
    : isXlsx
    ? Table
    : Presentation;

  // Bezpieczna nazwa pliku z rozszerzeniem
  const rawTitle = (documentData.title || 'plik_edukacyjny').trim();
  const cleanBase = rawTitle.replace(/[\/\\:*?"<>|]/g, '_').replace(/\s+/g, '_');
  const filename = cleanBase.toLowerCase().endsWith(`.${ext}`) ? cleanBase : `${cleanBase}.${ext}`;

  const stableFileId = computeStableDocumentFileId(documentData);

  // Sprawdzenie, czy ten konkretny dokument (po stabilnym fileId) był już liczony w limicie
  const isAlreadyCounted = quota.generatedFiles.some((f) => f.fileId === stableFileId);

  const canDownload = quota.remaining > 0 || isAlreadyCounted;

  const handleDownload = async () => {
    if (!canDownload || isDownloading) return;

    soundEffects.play('click');
    setIsDownloading(true);
    setDownloadError(null);

    try {
      const normalizedDoc: EducationalDocument = {
        ...documentData,
        fileId: stableFileId
      };
      if (isDocx) {
        await fileGenerationService.downloadDocx(normalizedDoc);
      } else if (isXlsx) {
        await fileGenerationService.downloadXlsx(normalizedDoc);
      } else if (isPptx) {
        await fileGenerationService.downloadPptx(normalizedDoc);
      } else {
        await fileGenerationService.downloadPdf(normalizedDoc);
      }

      setQuota(fileQuotaService.getQuota());
      soundEffects.play('pop');
      setDownloadSuccess(true);
      setTimeout(() => setDownloadSuccess(false), 3500);
    } catch (err: any) {
      console.error('Błąd pobierania pliku:', err);
      setQuota(fileQuotaService.getQuota());
      setDownloadError(err?.message || 'Nie udało się pobrać pliku.');
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <div className="my-3 w-full max-w-xl mx-auto">
      {/* Smukła, horyzontalna kapsułka z efektem Apple Liquid Glass (50% przezroczystości + blur) */}
      <div
        data-fluid-tier="card"
        className="rounded-full liquid-water-glass bg-slate-900/60 dark:bg-slate-950/70 border border-white/20 backdrop-blur-2xl px-3.5 sm:px-4 py-2 sm:py-2.5 shadow-[0_8px_24px_rgba(0,0,0,0.35)] hover:border-white/30 transition-all flex items-center justify-between gap-3 group"
      >
        
        {/* Lewa strona: okrągła mała ikonka + komunikat "Wygenerowano plik, jest gotowy do pobrania" */}
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div
            className={`w-9 h-9 rounded-full flex items-center justify-center border shrink-0 shadow-sm backdrop-blur-md ${iconBg} transition-transform group-hover:scale-105`}
            title={typeLabel}
          >
            <Icon className="w-4 h-4" />
          </div>

          <div className="min-w-0 flex-1">
            <h4 className="text-xs sm:text-[13px] font-semibold text-white/95 leading-snug truncate">
              Wygenerowano plik, jest gotowy do pobrania
            </h4>
            <div className="text-[11px] text-slate-400 flex items-center gap-1.5 truncate mt-0.5">
              <span
                onClick={canDownload ? handleDownload : undefined}
                className={`font-mono text-slate-300 truncate max-w-[200px] sm:max-w-[260px] ${
                  canDownload ? 'cursor-pointer hover:underline hover:text-white' : ''
                }`}
                title={filename}
              >
                {filename}
              </span>
              <span>•</span>
              <span className="shrink-0 text-slate-400 text-[10px]">
                {quota.remaining > 0 ? `Pozostało ${quota.remaining}/5` : 'Limit 5/5'}
              </span>
            </div>
          </div>
        </div>

        {/* Prawa strona: Kapsułkowy przycisk z efektem liquid glass */}
        <div className="shrink-0">
          <button
            type="button"
            disabled={!canDownload || isDownloading}
            onClick={handleDownload}
            className={`rounded-full px-3.5 sm:px-4 py-1.5 text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer backdrop-blur-xl border shadow-sm ${
              downloadSuccess
                ? 'bg-emerald-500/25 text-emerald-200 border-emerald-400/40 shadow-[0_0_12px_rgba(16,185,129,0.35)]'
                : canDownload
                ? `${buttonGlass}`
                : 'bg-white/10 text-slate-400 cursor-not-allowed border-white/10 opacity-60'
            }`}
            title={canDownload ? `Pobierz plik ${filename}` : 'Wykorzystano limit 5 plików na konto'}
          >
            {isDownloading ? (
              <>
                <span className="w-3.5 h-3.5 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                <span className="hidden sm:inline">Pobieranie...</span>
              </>
            ) : downloadSuccess ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-300" />
                <span>Pobrano!</span>
              </>
            ) : canDownload ? (
              <>
                <ArrowDownToLine className="w-3.5 h-3.5" />
                <span>Pobierz</span>
              </>
            ) : (
              <>
                <Lock className="w-3.5 h-3.5" />
                <span>Limit</span>
              </>
            )}
          </button>
        </div>
      </div>
      {downloadError && (
        <div className="mt-1.5 px-3.5 py-1.5 rounded-2xl bg-rose-500/15 border border-rose-400/35 text-[11px] text-rose-200">
          {downloadError}
        </div>
      )}
    </div>
  );
};
