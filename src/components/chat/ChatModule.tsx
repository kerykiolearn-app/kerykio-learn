import React, { useState, useRef, useEffect } from 'react';
import { ChatMessage, ResponseStyle, AccessibilitySettings } from '../../types';
import { aiService } from '../../services/aiService';
import { speechService } from '../../services/speechService';
import {
  Send,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  RotateCcw,
  Sparkles,
  Bot,
  User,
  ArrowLeft,
  ChevronRight,
  Sliders,
  Check
} from 'lucide-react';

interface ChatModuleProps {
  messages: ChatMessage[];
  onSendMessage: (text: string) => Promise<void>;
  onResetChat: () => void;
  isLoading: boolean;
  settings: AccessibilitySettings;
  onUpdateStyle: (style: ResponseStyle) => void;
  onBackToDashboard: () => void;
}

export const ChatModule: React.FC<ChatModuleProps> = ({
  messages,
  onSendMessage,
  onResetChat,
  isLoading,
  settings,
  onUpdateStyle,
  onBackToDashboard
}) => {
  const [inputText, setInputText] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isLoading]);

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!inputText.trim() || isLoading) return;
    const text = inputText;
    setInputText('');
    onSendMessage(text);
  };

  const handleVoiceToggle = () => {
    if (isListening) {
      speechService.stopListening();
      setIsListening(false);
    } else {
      setIsListening(true);
      speechService.startListening(
        (transcript) => {
          setInputText((prev) => (prev ? `${prev} ${transcript}` : transcript));
          setIsListening(false);
        },
        (error) => {
          console.warn('Speech recognition error:', error);
          setIsListening(false);
        },
        () => setIsListening(false)
      );
    }
  };

  const handleSpeak = (msgId: string, text: string) => {
    if (speakingMessageId === msgId) {
      speechService.stopSpeaking();
      setSpeakingMessageId(null);
    } else {
      setSpeakingMessageId(msgId);
      speechService.speak(text, () => setSpeakingMessageId(null));
    }
  };

  const emptySuggestions = [
    { label: 'Wyjaśnij mi coś', prompt: 'Chcę, abyś wyjaśnił mi ciekawe zagadnienie w prosty sposób.' },
    { label: 'Pomóż mi z problemem', prompt: 'Nie wiem, jak połączyć telefon z Wi-Fi. Pomożesz mi?' },
    { label: 'Nie rozumiem tego tematu', prompt: 'Nie rozumiem, jak działa algorytm wyszukiwania binarnego.' },
    { label: 'Pomóż mi z komputerem', prompt: 'Mój komputer wolno działa i pokazuje błąd. Co zrobić?' }
  ];

  const stylePills: Array<{ id: ResponseStyle; label: string }> = [
    { id: 'prosto', label: '🌱 Prosto' },
    { id: 'standardowo', label: '⚖️ Standardowo' },
    { id: 'szczegolowo', label: '🔬 Szczegółowo' },
    { id: 'nauka', label: '🎓 Nauka' }
  ];

  return (
    <div className="max-w-4xl mx-auto flex flex-col h-[calc(100vh-140px)] min-h-[550px] animate-fadeIn">
      {/* Pasek narzędziowy czatu */}
      <div className="liquid-glass rounded-2xl p-3 sm:p-4 mb-3 border border-white/10 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center space-x-2">
          <button
            onClick={onBackToDashboard}
            className="p-2 rounded-xl liquid-glass-button text-slate-300 hover:text-white"
            title="Wróć do pulpitu"
            aria-label="Wróć do pulpitu"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h2 className="text-sm sm:text-base font-bold text-white flex items-center space-x-1.5">
              <span>Rozmowa z Asystentem</span>
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
            </h2>
            <p className="text-[11px] text-slate-400 hidden sm:block">
              Zadaj pytanie lub kontynuuj rozmowę w dowolnym temacie
            </p>
          </div>
        </div>

        {/* Przełącznik stylu odpowiedzi na bieżąco */}
        <div className="flex items-center space-x-2">
          <div className="flex bg-slate-950/60 p-1 rounded-xl border border-white/10 text-xs">
            {stylePills.map((p) => (
              <button
                key={p.id}
                onClick={() => onUpdateStyle(p.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all ${
                  settings.responseStyle === p.id
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
                title={`Zmień styl na: ${p.label}`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <button
            onClick={onResetChat}
            className="p-2 rounded-xl liquid-glass-button text-slate-400 hover:text-white"
            title="Rozpocznij nową rozmowę"
            aria-label="Nowa rozmowa"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Kontener wiadomości */}
      <div className="flex-1 liquid-glass rounded-3xl border border-white/10 p-4 sm:p-6 overflow-y-auto space-y-4 shadow-xl">
        {messages.length === 0 ? (
          /* Pusty ekran ze startowymi sugestiami */
          <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-6">
            <div className="w-14 h-14 rounded-3xl bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400 shadow-xl shadow-indigo-500/10">
              <Bot className="w-7 h-7" />
            </div>

            <div className="space-y-1.5 max-w-md">
              <h3 className="text-lg font-bold text-white">Rozpocznij nową rozmowę</h3>
              <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                Możesz zapytać o cokolwiek: od codziennych problemów z telefonem po skomplikowane zagadnienia edukacyjne.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full max-w-lg pt-2">
              {emptySuggestions.map((item, idx) => (
                <button
                  key={idx}
                  onClick={() => onSendMessage(item.prompt)}
                  className="p-3.5 rounded-2xl liquid-glass-card text-left border border-white/10 hover:border-indigo-400/40 text-xs text-slate-300 hover:text-white transition-all group flex items-center justify-between"
                >
                  <span className="font-medium">{item.label}</span>
                  <ChevronRight className="w-4 h-4 text-slate-500 group-hover:text-indigo-400 transform group-hover:translate-x-0.5 transition-all" />
                </button>
              ))}
            </div>
          </div>
        ) : (
          /* Lista wiadomości */
          messages.map((m) => {
            const isUser = m.sender === 'user';
            return (
              <div
                key={m.id}
                className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
              >
                {!isUser && (
                  <div className="w-8 h-8 rounded-xl bg-indigo-600/30 border border-indigo-400/40 flex items-center justify-center text-indigo-300 flex-shrink-0 shadow-md backdrop-blur-[20px]">
                    <Sparkles className="w-4 h-4" />
                  </div>
                )}

                <div className={`max-w-[85%] sm:max-w-[75%] space-y-2`}>
                  <div
                    className={`rounded-2xl sm:rounded-3xl p-4 text-sm leading-relaxed ${
                      isUser
                        ? 'chat-bubble-user rounded-tr-sm sm:rounded-tr-md'
                        : 'chat-bubble-assistant rounded-tl-sm sm:rounded-tl-md'
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{m.text}</p>

                    {/* Sugestie kontynuacji tematu */}
                    {!isUser && m.suggestedFollowUps && m.suggestedFollowUps.length > 0 && (
                      <div className="mt-3 pt-3 border-t border-white/10 space-y-1.5">
                        <p className="text-[11px] font-semibold text-indigo-300">
                          Sugerowane pytania pomocnicze:
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {m.suggestedFollowUps.map((followUp, idx) => (
                            <button
                              key={idx}
                              onClick={() => onSendMessage(followUp)}
                              className="text-left text-xs bg-indigo-950/60 hover:bg-indigo-900/60 text-indigo-200 border border-indigo-700/40 px-2.5 py-1 rounded-lg transition-colors"
                            >
                              💬 {followUp}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Informacja o czasie i odsłuch mowy */}
                  <div className={`flex items-center space-x-2 text-[11px] text-slate-500 px-1 ${isUser ? 'justify-end' : 'justify-start'}`}>
                    <span>{m.timestamp}</span>
                    {!isUser && (
                      <button
                        onClick={() => handleSpeak(m.id, m.text)}
                        className={`p-1 rounded hover:text-slate-300 transition-colors ${
                          speakingMessageId === m.id ? 'text-indigo-400 animate-pulse' : ''
                        }`}
                        title={speakingMessageId === m.id ? 'Zatrzymaj mowę' : 'Odsłuchaj odpowiedź'}
                      >
                        {speakingMessageId === m.id ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                      </button>
                    )}
                  </div>
                </div>

                {isUser && (
                  <div className="w-8 h-8 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-300 flex-shrink-0">
                    <User className="w-4 h-4" />
                  </div>
                )}
              </div>
            );
          })
        )}

        {/* Stan "AI odpowiada..." */}
        {isLoading && (
          <div className="flex gap-3 justify-start items-center text-slate-400 text-xs py-2">
            <div className="w-8 h-8 rounded-xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400 animate-pulse">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="flex space-x-1.5 bg-slate-900/80 px-4 py-3 rounded-2xl border border-white/10 items-center">
              <span className="w-2 h-2 rounded-full bg-indigo-400 animate-bounce" style={{ animationDelay: '0ms' }} />
              <span className="w-2 h-2 rounded-full bg-indigo-400 animate-bounce" style={{ animationDelay: '150ms' }} />
              <span className="w-2 h-2 rounded-full bg-indigo-400 animate-bounce" style={{ animationDelay: '300ms' }} />
              <span className="ml-2 text-slate-300 text-xs">AI odpowiada...</span>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Pasek wprowadzania wiadomości */}
      <div className="mt-3 liquid-glass rounded-2xl p-2.5 sm:p-3 border border-white/10">
        <form onSubmit={handleSubmit} className="flex items-center space-x-2">
          {/* Przycisk mikrofonu (Speech to Text) */}
          <button
            type="button"
            onClick={handleVoiceToggle}
            className={`p-3 rounded-xl border transition-all ${
              isListening
                ? 'bg-rose-500/20 text-rose-400 border-rose-500/40 animate-pulse'
                : 'bg-slate-900 text-slate-400 hover:text-white border-white/10'
            }`}
            title={isListening ? 'Mów teraz (Kliknij, aby zakończyć)' : 'Dyktuj głosem'}
            aria-label="Rozpoznawanie mowy"
          >
            {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>

          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="Napisz wiadomość do asystenta..."
            className="flex-1 bg-slate-900/50 backdrop-blur-[20px] border border-white/10 rounded-xl px-4 py-3 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-400 focus:ring-1 focus:ring-indigo-400 transition-all"
          />

          <button
            type="submit"
            disabled={!inputText.trim() || isLoading}
            className="p-3 rounded-xl bg-indigo-600/50 hover:bg-indigo-600/70 border border-indigo-400/30 text-white font-medium disabled:opacity-40 disabled:cursor-not-allowed shadow-md shadow-indigo-600/25 backdrop-blur-[20px] transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center cursor-pointer"
            aria-label="Wyślij wiadomość"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
};
