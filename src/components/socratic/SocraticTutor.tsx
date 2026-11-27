import React, { useState, useRef, useEffect } from 'react';
import { Message, SubjectType } from '../../types';
import { aiEngine } from '../../services/aiEngine';
import { speechService } from '../../services/speechService';
import { triggerSuccessConfetti } from '../../utils/confetti';
import {
  Send,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Sparkles,
  HelpCircle,
  Lightbulb,
  Brain,
  RotateCcw,
  CheckCircle,
  BookOpen
} from 'lucide-react';

interface SocraticTutorProps {
  onIncrementXP: (amount: number) => void;
  onIncrementQuestions: () => void;
}

export const SocraticTutor: React.FC<SocraticTutorProps> = ({
  onIncrementXP,
  onIncrementQuestions
}) => {
  const [selectedSubject, setSelectedSubject] = useState<SubjectType>('informatyka');
  const [messages, setMessages] = useState<Message[]>([
    {
      id: 'init-1',
      sender: 'tutor',
      text: 'Witaj! Jestem Twoim Sokratejskim Tutorem AI. Nie podam Ci od razu gotowego rozwiązania na tacy — zamiast tego zadam Ci odpowiednie pytania, abyś sam zrozumiał mechanizm i poradził sobie z każdym podobnym problemem na egzaminie. O czym dzisiaj porozmawiamy?',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      hints: [
        'Zadaj pytanie o trudne zagadnienie z algorytmiki',
        'Poproś o pomoc z zadaniem z matematyki lub fizyki'
      ]
    }
  ]);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isSpeakingId, setIsSpeakingId] = useState<string | null>(null);
  const [understandingLevel, setUnderstandingLevel] = useState<number>(20);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isLoading]);

  const sampleStarters = [
    { label: 'Algorytm Dijkstry', query: 'Mam graf z wagami i muszę znaleźć najkrótszą drogę. Dlaczego BFS nie wystarczy i jak działa Dijkstra?' },
    { label: 'Równanie kwadratowe', query: 'Mam równanie 2x² - 4x - 6 = 0 i gubię się przy obliczaniu delty.' },
    { label: 'Rekurencja i złożoność', query: 'Dlaczego mój program obliczający ciąg Fibonacciego zawiesza się dla n=50?' },
    { label: 'II zasada dynamiki', query: 'Jak poprawnie rozpisać siły na równi pochyłej z tarciem?' }
  ];

  const handleSend = async (customText?: string) => {
    const textToSend = customText || inputValue;
    if (!textToSend.trim() || isLoading) return;

    const userMsg: Message = {
      id: Date.now().toString(),
      sender: 'user',
      text: textToSend.trim(),
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputValue('');
    setIsLoading(true);
    onIncrementQuestions();

    try {
      const history = messages
        .filter((m) => m.sender !== 'system')
        .map((m) => ({ sender: m.sender as 'user' | 'tutor', text: m.text }));

      const response = await aiEngine.getSocraticResponse(textToSend, history, selectedSubject);

      const tutorMsg: Message = {
        id: (Date.now() + 1).toString(),
        sender: 'tutor',
        text: response.responseText,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        hints: response.hints,
        conceptCovered: response.conceptCovered
      };

      setMessages((prev) => [...prev, tutorMsg]);
      setUnderstandingLevel((prev) => Math.min(100, prev + 15));
      onIncrementXP(25);

      if (understandingLevel + 15 >= 80) {
        triggerSuccessConfetti();
      }
    } catch (err) {
      console.error(err);
      const errorMsg: Message = {
        id: (Date.now() + 1).toString(),
        sender: 'tutor',
        text: 'Wystąpił problem z połączeniem. Przeanalizujmy podstawowy przypadek: co mówi definicja problemu w Twoim podręczniku?',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleVoiceToggle = () => {
    if (isListening) {
      speechService.stopListening();
      setIsListening(false);
    } else {
      setIsListening(true);
      speechService.startListening(
        (transcript) => {
          setInputValue((prev) => (prev ? `${prev} ${transcript}` : transcript));
          setIsListening(false);
        },
        (error) => {
          console.warn('Voice error:', error);
          setIsListening(false);
        },
        () => {
          setIsListening(false);
        }
      );
    }
  };

  const handleSpeak = (msgId: string, text: string) => {
    if (isSpeakingId === msgId) {
      speechService.stopSpeaking();
      setIsSpeakingId(null);
    } else {
      setIsSpeakingId(msgId);
      speechService.speak(text, () => {
        setIsSpeakingId(null);
      });
    }
  };

  const handleResetChat = () => {
    speechService.stopSpeaking();
    setIsSpeakingId(null);
    setUnderstandingLevel(20);
    setMessages([
      {
        id: Date.now().toString(),
        sender: 'tutor',
        text: `Rozpocznijmy nową sesję dialogu sokratejskiego z dziedziny: ${selectedSubject}. Jakie zagadnienie chcesz dziś rozłożyć na czynniki pierwsze?`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        hints: ['Zadaj pytanie dotyczące bieżącego tematu lekcji']
      }
    ]);
  };

  return (
    <div className="space-y-6 animate-fadeIn max-w-5xl mx-auto">
      {/* Nagłówek i parametry sesji */}
      <div className="bg-slate-900/60 p-4 sm:p-5 rounded-2xl border border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2">
            <h2 className="text-xl font-bold text-white">Sokratejski Korepetytor AI</h2>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 font-medium">
              Metoda Sokratejska
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Tutor naprowadza Cię pytaniami wglądowymi. Uczysz się rozwiązywać problemy samodzielnie.
          </p>
        </div>

        {/* Wybór przedmiotu & Reset */}
        <div className="flex items-center space-x-3 w-full md:w-auto justify-between md:justify-end">
          <div className="flex bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs">
            {(['informatyka', 'matematyka', 'fizyka'] as SubjectType[]).map((subj) => (
              <button
                key={subj}
                onClick={() => setSelectedSubject(subj)}
                className={`px-3 py-1.5 rounded-lg capitalize font-medium transition-all ${
                  selectedSubject === subj
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {subj}
              </button>
            ))}
          </div>

          <button
            onClick={handleResetChat}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white border border-slate-700 transition-colors"
            title="Wyczyść sesję"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Kerykio Mastery Gauge (Pasek Zrozumienia Zagadnienia) */}
      <div className="bg-slate-900/40 px-5 py-3 rounded-xl border border-slate-800/80 flex items-center justify-between gap-4">
        <div className="flex items-center space-x-2.5">
          <Brain className="w-4 h-4 text-indigo-400" />
          <span className="text-xs font-semibold text-slate-300">Wskaźnik Zrozumienia Pojęcia:</span>
        </div>
        <div className="flex-1 max-w-md bg-slate-950 rounded-full h-2.5 overflow-hidden border border-slate-800">
          <div
            className="h-full bg-gradient-to-r from-indigo-500 via-purple-500 to-emerald-400 rounded-full transition-all duration-700"
            style={{ width: `${understandingLevel}%` }}
          />
        </div>
        <span className="text-xs font-bold text-indigo-300">{understandingLevel}%</span>
      </div>

      {/* Okno czatu */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl flex flex-col h-[520px] shadow-xl overflow-hidden">
        {/* Lista wiadomości */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {messages.map((m) => {
            const isTutor = m.sender === 'tutor';
            return (
              <div
                key={m.id}
                className={`flex gap-3 ${isTutor ? 'justify-start' : 'justify-end'}`}
              >
                {isTutor && (
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-indigo-600 to-purple-600 flex items-center justify-center text-white flex-shrink-0 shadow-md shadow-indigo-600/20">
                    <Sparkles className="w-4 h-4" />
                  </div>
                )}

                <div className={`max-w-[85%] sm:max-w-[75%] space-y-2`}>
                  <div
                    className={`rounded-2xl sm:rounded-3xl p-4 text-sm leading-relaxed ${
                      isTutor
                        ? 'chat-bubble-assistant rounded-tl-sm sm:rounded-tl-md'
                        : 'chat-bubble-user rounded-tr-sm sm:rounded-tr-md'
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{m.text}</p>

                    {/* Wskazówki sokratejskie */}
                    {isTutor && m.hints && m.hints.length > 0 && (
                      <div className="mt-3 pt-3 border-t border-slate-700/60 space-y-1.5">
                        <div className="flex items-center space-x-1.5 text-indigo-300 text-xs font-semibold">
                          <Lightbulb className="w-3.5 h-3.5" />
                          <span>Wskazówki naprowadzające (zastanów się):</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {m.hints.map((hint, idx) => (
                            <button
                              key={idx}
                              onClick={() => handleSend(`Moja myśl odnośnie wskazówki: ${hint} to...`)}
                              className="text-left text-xs bg-indigo-950/60 hover:bg-indigo-900/60 text-indigo-200 border border-indigo-700/40 px-2.5 py-1 rounded-lg transition-colors"
                            >
                              💡 {hint}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Narzędzia wiadomości (czas i odsłuch mowy) */}
                  <div className={`flex items-center space-x-2 text-[11px] text-slate-500 px-1 ${isTutor ? 'justify-start' : 'justify-end'}`}>
                    <span>{m.timestamp}</span>
                    {isTutor && (
                      <button
                        onClick={() => handleSpeak(m.id, m.text)}
                        className={`p-1 rounded hover:text-slate-300 transition-colors ${
                          isSpeakingId === m.id ? 'text-indigo-400 animate-pulse' : ''
                        }`}
                        title={isSpeakingId === m.id ? 'Zatrzymaj czytanie' : 'Odsłuchaj lektora'}
                      >
                        {isSpeakingId === m.id ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                      </button>
                    )}
                  </div>
                </div>

                {!isTutor && (
                  <div className="w-8 h-8 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-300 flex-shrink-0">
                    <span className="text-xs font-bold">Ty</span>
                  </div>
                )}
              </div>
            );
          })}

          {isLoading && (
            <div className="flex gap-3 justify-start items-center text-slate-400 text-xs py-2">
              <div className="w-8 h-8 rounded-xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400 animate-pulse">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="flex space-x-1.5 bg-slate-800/60 px-4 py-2.5 rounded-xl border border-slate-700/60 items-center">
                <span className="w-2 h-2 rounded-full bg-indigo-400 animate-bounce" style={{ animationDelay: '0ms' }} />
                <span className="w-2 h-2 rounded-full bg-indigo-400 animate-bounce" style={{ animationDelay: '150ms' }} />
                <span className="w-2 h-2 rounded-full bg-indigo-400 animate-bounce" style={{ animationDelay: '300ms' }} />
                <span className="ml-2 text-slate-300">Tutor układa pytanie naprowadzające...</span>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Sugerowane szybkie tematy (Chips) */}
        {messages.length <= 2 && (
          <div className="px-4 py-2 bg-slate-950/40 border-t border-slate-800/80 flex items-center gap-2 overflow-x-auto text-xs">
            <span className="text-slate-500 whitespace-nowrap">Popularne tematy:</span>
            {sampleStarters.map((item, idx) => (
              <button
                key={idx}
                onClick={() => handleSend(item.query)}
                className="whitespace-nowrap px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-indigo-950 hover:border-indigo-600/40 text-slate-300 hover:text-indigo-200 border border-slate-700/70 transition-all text-xs"
              >
                {item.label}
              </button>
            ))}
          </div>
        )}

        {/* Pasek wprowadzania tekstu i mowy */}
        <div className="p-3 sm:p-4 bg-slate-950/80 border-t border-slate-800">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="flex items-center space-x-2"
          >
            {/* Przycisk mikrofonu (Speech-to-Text) */}
            <button
              type="button"
              onClick={handleVoiceToggle}
              className={`p-2.5 rounded-xl border transition-all ${
                isListening
                  ? 'bg-rose-500/20 text-rose-400 border-rose-500/40 animate-pulse'
                  : 'bg-slate-800 text-slate-400 hover:text-white border-slate-700'
              }`}
              title={isListening ? 'Mów teraz (Kliknij, aby zakończyć)' : 'Włącz dyktowanie głosem'}
            >
              {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>

            <input
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder="Napisz pytanie lub swoją odpowiedź na pytanie tutora..."
              className="flex-1 bg-slate-900 border border-slate-700/80 rounded-xl px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition-all"
            />

            <button
              type="submit"
              disabled={!inputValue.trim() || isLoading}
              className="p-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 text-white font-medium hover:from-indigo-500 hover:to-purple-500 disabled:opacity-40 disabled:cursor-not-allowed shadow-md shadow-indigo-600/20 transition-all"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
