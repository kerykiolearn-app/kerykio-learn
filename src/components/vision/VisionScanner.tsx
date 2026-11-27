import React, { useState } from 'react';
import { NoteAnalysisResult } from '../../types';
import { aiEngine } from '../../services/aiEngine';
import { PREDEFINED_SAMPLES, PredefinedSampleNote } from '../../services/knowledgeDatabase';
import { triggerSuccessConfetti } from '../../utils/confetti';
import {
  ScanEye,
  Upload,
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  Sparkles,
  FileText,
  Lightbulb,
  ArrowRight,
  Eye,
  Layers
} from 'lucide-react';

interface VisionScannerProps {
  onIncrementXP: (amount: number) => void;
}

export const VisionScanner: React.FC<VisionScannerProps> = ({ onIncrementXP }) => {
  const [selectedSample, setSelectedSample] = useState<PredefinedSampleNote | null>(PREDEFINED_SAMPLES[0]);
  const [customImageBase64, setCustomImageBase64] = useState<string | null>(null);
  const [analysisResult, setAnalysisResult] = useState<NoteAnalysisResult | null>(PREDEFINED_SAMPLES[0].analysis);
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  const handleSelectSample = (sample: PredefinedSampleNote) => {
    setSelectedSample(sample);
    setCustomImageBase64(null);
    setAnalysisResult(sample.analysis);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async () => {
      const base64 = reader.result as string;
      setCustomImageBase64(base64);
      setSelectedSample(null);
      setIsAnalyzing(true);

      try {
        const result = await aiEngine.analyzeNoteImage(base64);
        setAnalysisResult(result);
        onIncrementXP(40);
        triggerSuccessConfetti();
      } catch (err) {
        console.error(err);
      } finally {
        setIsAnalyzing(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const currentImageSrc = customImageBase64 || selectedSample?.imageUrl || '';

  return (
    <div className="space-y-6 animate-fadeIn max-w-6xl mx-auto">
      {/* Nagłówek modułu */}
      <div className="bg-slate-900/60 p-4 sm:p-5 rounded-2xl border border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2">
            <h2 className="text-xl font-bold text-white">Multimodalny Skaner i Weryfikator Prac</h2>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 font-medium">
              Vision AI & OCR
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Wgraj zdjęcie odręcznych obliczeń, kodu lub wykresu. AI analizuje tok rozumowania i precyzyjnie lokalizuje błędy.
          </p>
        </div>

        {/* Przycisk wgrania własnego pliku */}
        <label className="cursor-pointer inline-flex items-center space-x-2 px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium shadow-md shadow-cyan-600/20 transition-all">
          <Upload className="w-4 h-4" />
          <span>Wgraj zdjęcie zadania z dysku</span>
          <input
            type="file"
            accept="image/*"
            onChange={handleFileUpload}
            className="hidden"
          />
        </label>
      </div>

      {/* Szybki wybór próbek demonstracyjnych */}
      <div>
        <p className="text-xs text-slate-400 mb-2 font-medium">
          Wybierz gotową próbkę pracy uczniowskiej do natychmiastowej demonstracji:
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {PREDEFINED_SAMPLES.map((sample) => {
            const isSelected = selectedSample?.id === sample.id;
            return (
              <button
                key={sample.id}
                onClick={() => handleSelectSample(sample)}
                className={`text-left p-3 rounded-xl border transition-all ${
                  isSelected
                    ? 'bg-cyan-950/40 border-cyan-500/50 shadow-sm'
                    : 'bg-slate-900/40 border-slate-800 hover:bg-slate-850 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-semibold text-white truncate">{sample.title}</span>
                  <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                    {sample.subject}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 line-clamp-2">{sample.description}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Główna sekcja robocza: Zdjęcie (Lewo) + Analiza AI (Prawo) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Lewa kolumna: Podgląd obrazu */}
        <div className="lg:col-span-5 bg-slate-900/80 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between shadow-xl">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-300 flex items-center space-x-1.5">
                <Eye className="w-3.5 h-3.5 text-cyan-400" />
                <span>Oryginalny dokument / praca</span>
              </span>
              {selectedSample && (
                <span className="text-[11px] text-cyan-400 font-medium">Próbka testowa</span>
              )}
            </div>

            <div className="relative rounded-xl overflow-hidden border border-slate-800 bg-slate-950 h-72 sm:h-80 flex items-center justify-center">
              {currentImageSrc ? (
                <img
                  src={currentImageSrc}
                  alt="Zadanie do analizy"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="text-center p-6 text-slate-500">
                  <Upload className="w-8 h-8 mx-auto mb-2 opacity-50" />
                  <p className="text-xs">Brak wybranego obrazu</p>
                </div>
              )}

              {isAnalyzing && (
                <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm flex flex-col items-center justify-center space-y-3">
                  <div className="w-10 h-10 border-2 border-cyan-400 border-t-transparent rounded-full animate-spin" />
                  <p className="text-xs text-cyan-300 font-medium">Skanowanie OCR i analiza toku rozumowania...</p>
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 p-3 bg-slate-950/60 rounded-xl border border-slate-800 text-[11px] text-slate-400">
            <p className="font-semibold text-slate-300 mb-0.5">Zastosowanie pedagogiczne:</p>
            Pozwala nauczycielom i uczniom zaoszczędzić godziny na ręcznym sprawdzaniu prac, wskazując błędy wraz z dydaktycznym wyjaśnieniem ich natury.
          </div>
        </div>

        {/* Prawa kolumna: Wyniki analizy AI */}
        <div className="lg:col-span-7 bg-slate-900/80 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xl space-y-5">
          {analysisResult ? (
            <>
              {/* Status weryfikacji i Tytuł */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-800">
                <div>
                  <span className="text-[11px] font-semibold text-cyan-400 uppercase tracking-wider">
                    {analysisResult.detectedSubject}
                  </span>
                  <h3 className="text-lg font-bold text-white mt-0.5">
                    {analysisResult.title}
                  </h3>
                </div>

                <div>
                  {analysisResult.verification === 'correct' && (
                    <span className="inline-flex items-center space-x-1.5 px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 text-xs font-semibold">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Rozwiązanie w 100% poprawne</span>
                    </span>
                  )}
                  {analysisResult.verification === 'partially_correct' && (
                    <span className="inline-flex items-center space-x-1.5 px-3 py-1 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/30 text-xs font-semibold">
                      <AlertTriangle className="w-4 h-4" />
                      <span>Częściowo poprawne (optymalizacja)</span>
                    </span>
                  )}
                  {analysisResult.verification === 'contains_errors' && (
                    <span className="inline-flex items-center space-x-1.5 px-3 py-1 rounded-full bg-rose-500/10 text-rose-400 border border-rose-500/30 text-xs font-semibold">
                      <AlertTriangle className="w-4 h-4" />
                      <span>Zawiera błędy obliczeniowe</span>
                    </span>
                  )}
                </div>
              </div>

              {/* Transkrypcja odczytanego tekstu / kroków */}
              <div className="bg-slate-950/60 p-3.5 rounded-xl border border-slate-800 space-y-1">
                <span className="text-xs font-semibold text-slate-400 flex items-center space-x-1.5">
                  <FileText className="w-3.5 h-3.5" />
                  <span>Odczytany zapis matematyczny / kod:</span>
                </span>
                <pre className="text-xs font-mono text-cyan-200 bg-slate-900/80 p-2.5 rounded-lg border border-slate-800 overflow-x-auto whitespace-pre-wrap">
                  {analysisResult.transcription}
                </pre>
              </div>

              {/* Wykryte błędy krok po kroku */}
              {analysisResult.errorsFound.length > 0 ? (
                <div className="space-y-3">
                  <h4 className="text-xs font-bold text-rose-400 uppercase tracking-wide flex items-center space-x-1.5">
                    <AlertTriangle className="w-4 h-4" />
                    <span>Lokalizacja błędu i diagnoza dydaktyczna:</span>
                  </h4>

                  {analysisResult.errorsFound.map((err, idx) => (
                    <div
                      key={idx}
                      className="p-4 rounded-xl bg-rose-950/20 border border-rose-800/40 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between text-rose-300 font-semibold">
                        <span>{err.lineOrStep}</span>
                      </div>
                      <p className="text-slate-300">{err.description}</p>

                      <div className="bg-slate-950/80 p-2.5 rounded-lg border border-slate-800 text-slate-200">
                        <span className="text-emerald-400 font-semibold">Prawidłowy krok: </span>
                        <span>{err.correction}</span>
                      </div>

                      <div className="flex items-start space-x-1.5 text-amber-300/90 pt-1">
                        <Lightbulb className="w-4 h-4 flex-shrink-0 mt-0.5" />
                        <span><strong>Wskazówka na przyszłość:</strong> {err.learningTip}</span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-emerald-950/20 border border-emerald-800/40 text-xs text-emerald-300 flex items-center space-x-2">
                  <CheckCircle2 className="w-5 h-5 flex-shrink-0" />
                  <span>
                    Brak błędów logicznych lub obliczeniowych w toku rozumowania. Uczeń wykazał się pełnym zrozumieniem tematu!
                  </span>
                </div>
              )}

              {/* Zalecenie dalszej pracy (Rekomendacja) */}
              <div className="bg-slate-950/60 p-4 rounded-xl border border-slate-800 space-y-2 text-xs">
                <span className="font-semibold text-indigo-400 flex items-center space-x-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Kolejny krok edukacyjny (Zadanie utrwalające):</span>
                </span>
                <p className="text-slate-300 leading-relaxed">
                  {analysisResult.recommendedFollowUp}
                </p>
              </div>
            </>
          ) : (
            <div className="text-center py-12 text-slate-500 text-sm">
              Wybierz próbkę lub prześlij zdjęcie, aby zobaczyć analizę.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
