import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Sparkles, Download, Eye, RefreshCw, AlertCircle, Image as ImageIcon, X } from 'lucide-react';
import { soundEffects } from '../../utils/soundEffects';

export interface EducationalImageData {
  prompt: string;
  title?: string;
  description?: string;
  subject?: string;
  imageUrl?: string;
}

interface Props {
  data: EducationalImageData;
}

export const EducationalImageBlock: React.FC<Props> = ({ data }) => {
  const [imageUrl, setImageUrl] = useState<string>(data.imageUrl || '');
  const [isLoading, setIsLoading] = useState<boolean>(!data.imageUrl);
  const [error, setError] = useState<string | null>(null);
  const [isZoomed, setIsZoomed] = useState<boolean>(false);

  const title = data.title || 'Ilustracja edukacyjna';
  const description = data.description || '';
  const subject = data.subject || 'Wizualizacja dydaktyczna';
  const prompt = data.prompt || title;

  const fetchImage = async () => {
    setIsLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/chat/generate-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt })
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson?.error || `Błąd serwera: ${res.status}`);
      }

      const resData = await res.json();
      if (!resData.success || !resData.imageUrl) {
        throw new Error(resData.error || 'Nie otrzymano poprawnej grafiki');
      }

      setImageUrl(resData.imageUrl);
      soundEffects.play('pop');
    } catch (err: any) {
      console.error('Błąd generowania ilustracji:', err);
      setError(err?.message || 'Nie udało się wygenerować grafiki edukacyjnej.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!imageUrl && !error) {
      fetchImage();
    }
  }, [prompt]);

  const handleDownload = () => {
    if (!imageUrl) return;
    soundEffects.play('click');
    const a = document.createElement('a');
    a.href = imageUrl;
    const cleanFilename = (title || 'ilustracja')
      .toLowerCase()
      .replace(/[^a-z0-9_-]/gi, '_')
      .slice(0, 40);
    a.download = `${cleanFilename}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <>
      <div
        data-fluid-tier="card"
        className="my-5 w-full max-w-2xl mx-auto rounded-2xl overflow-hidden border border-white/15 bg-slate-900/60 dark:bg-slate-950/70 backdrop-blur-xl shadow-2xl transition-all"
      >
        {/* Górny pasek nagłówka */}
        <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between bg-white/[0.03]">
          <div className="flex items-center gap-2.5">
            <span className="p-1.5 rounded-lg bg-cyan-500/15 border border-cyan-400/25 text-cyan-300">
              <Sparkles className="w-4 h-4" />
            </span>
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-cyan-400 block">
                {subject}
              </span>
              <h4 className="text-sm font-semibold text-white/95 leading-tight">
                {title}
              </h4>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {imageUrl && !isLoading && (
              <>
                <button
                  type="button"
                  onClick={() => setIsZoomed(true)}
                  title="Powiększ grafikę"
                  className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 border border-transparent hover:border-white/10 transition-all text-xs flex items-center gap-1"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Powiększ</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownload}
                  title="Pobierz grafikę (PNG)"
                  className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 border border-transparent hover:border-white/10 transition-all text-xs flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Pobierz</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={fetchImage}
              disabled={isLoading}
              title="Wygeneruj ponownie"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-white/10 transition-all disabled:opacity-40"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-cyan-400' : ''}`} />
            </button>
          </div>
        </div>

        {/* Zawartość: Generowanie / Obraz / Błąd */}
        <div className="p-4 sm:p-5 flex flex-col items-center justify-center">
          {isLoading && (
            <div className="py-12 px-6 flex flex-col items-center justify-center text-center">
              <div className="relative mb-5">
                <div className="w-16 h-16 rounded-2xl bg-cyan-500/10 border border-cyan-400/25 flex items-center justify-center animate-pulse">
                  <ImageIcon className="w-8 h-8 text-cyan-400 animate-bounce" />
                </div>
                <div className="absolute -inset-1 rounded-2xl bg-gradient-to-r from-cyan-500/20 to-blue-500/20 blur-lg -z-10 animate-pulse" />
              </div>
              <h5 className="text-sm font-semibold text-white/90 mb-1">
                Generowanie ilustracji naukowej...
              </h5>
              <p className="text-xs text-slate-400 max-w-sm">
                Tworzenie precyzyjnego schematu dydaktycznego w wysokiej rozdzielczości
              </p>
            </div>
          )}

          {!isLoading && error && (
            <div className="py-8 px-6 flex flex-col items-center justify-center text-center">
              <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-400 mb-3">
                <AlertCircle className="w-6 h-6" />
              </div>
              <p className="text-xs text-rose-300 mb-3 max-w-md">{error}</p>
              <button
                type="button"
                onClick={fetchImage}
                className="px-3.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs text-white font-medium flex items-center gap-2 transition-all"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Spróbuj ponownie
              </button>
            </div>
          )}

          {!isLoading && imageUrl && (
            <div className="w-full flex flex-col items-center">
              <div
                onClick={() => setIsZoomed(true)}
                className="relative group w-full rounded-xl overflow-hidden border border-white/10 bg-black/40 cursor-zoom-in"
              >
                <img
                  src={imageUrl}
                  alt={title}
                  className="w-full h-auto max-h-[460px] object-contain mx-auto transition-transform duration-300 group-hover:scale-[1.01]"
                  loading="lazy"
                />
                <div className="absolute inset-0 bg-slate-950/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                  <span className="px-3 py-1.5 rounded-full bg-slate-900/80 backdrop-blur-md border border-white/20 text-xs font-medium text-white flex items-center gap-1.5 shadow-lg">
                    <Eye className="w-3.5 h-3.5 text-cyan-400" /> Kliknij, aby powiększyć
                  </span>
                </div>
              </div>

              {description && (
                <p className="mt-3 text-xs text-slate-300/90 text-center max-w-xl leading-relaxed">
                  {description}
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Modal powiększenia obrazu (Full-screen view) */}
      <AnimatePresence>
        {isZoomed && imageUrl && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setIsZoomed(false)}
            className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4 sm:p-8"
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              role="dialog"
              aria-modal="true"
              data-fluid-tier="section"
              onClick={(e) => e.stopPropagation()}
              className="relative max-w-5xl max-h-[90vh] bg-slate-900 border border-white/20 rounded-2xl shadow-2xl overflow-hidden flex flex-col"
            >
              <div className="px-5 py-3 border-b border-white/10 flex items-center justify-between bg-white/[0.04]">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-cyan-400" />
                  <span className="text-sm font-semibold text-white">{title}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDownload}
                    className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white transition-all text-xs flex items-center gap-1.5"
                  >
                    <Download className="w-4 h-4" /> Pobierz
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsZoomed(false)}
                    className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white transition-all"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div className="p-4 overflow-auto max-h-[75vh] flex items-center justify-center bg-black/60">
                <img
                  src={imageUrl}
                  alt={title}
                  className="max-w-full max-h-[70vh] object-contain rounded-lg"
                />
              </div>

              {description && (
                <div className="p-3 text-xs text-slate-400 text-center bg-white/[0.02] border-t border-white/10">
                  {description}
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};
