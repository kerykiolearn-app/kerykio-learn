import React, { useState } from 'react';
import { UserAccount } from '../../types';
import { LogIn, UserPlus, X, Shield, AlertCircle, RefreshCw, Eye, EyeOff, Check, Hash } from 'lucide-react';
import { triggerSuccessConfetti } from '../../utils/confetti';
import { authService } from '../../services/authService';
import { soundEffects } from '../../utils/soundEffects';
import { KerykioLogo } from '../common/KerykioLogo';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLoginSuccess: (account: UserAccount) => void;
  currentAccount: UserAccount | null;
}

type AuthMode = 'login' | 'register';

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  onLoginSuccess,
  currentAccount: _currentAccount
}) => {
  const [mode, setMode] = useState<AuthMode>('login');
  const [username, setUsername] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  // Walidacja hasła w czasie rzeczywistym
  const hasMinLen = password.length >= 6;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasSpecial = /[^a-zA-Z\d\s]/.test(password);
  const isPasswordValid = hasMinLen && hasUpper && hasLower && hasDigit && hasSpecial;

  // Formatowanie wprowadzanego identyfikatora (usunięcie początkowego # i spacji)
  const handleUsernameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const clean = e.target.value.replace(/^[#\s]+/, '');
    setUsername(clean);
  };

  const handleGuest = async () => {
    setIsLoading(true);
    await authService.logout();
    const guest = authService.getCurrentAccount();
    onLoginSuccess(guest);
    setIsLoading(false);
    onClose();
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanTag = username.replace(/[\/\\<>"\0]/g, '').trim();
    if (!cleanTag || cleanTag.length < 3) {
      setError('Identyfikator użytkownika musi mieć co najmniej 3 znaki.');
      return;
    }
    if (!isPasswordValid) {
      setError('Hasło musi mieć min. 6 znaków oraz zawierać wielką literę, małą literę, cyfrę i znak specjalny.');
      return;
    }

    setIsLoading(true);
    try {
      const fullUsername = `#${cleanTag.toLowerCase()}`;
      const registeredAccount = await authService.register(
        fullUsername,
        password,
        name.trim() || undefined
      );
      triggerSuccessConfetti();
      onLoginSuccess(registeredAccount);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Błąd rejestracji konta.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanTag = username.replace(/[\/\\<>"\0]/g, '').trim();
    if (!cleanTag) {
      setError('Wpisz swój identyfikator użytkownika (#alex_204).');
      return;
    }
    if (!password) {
      setError('Podaj hasło.');
      return;
    }

    setIsLoading(true);
    try {
      const fullUsername = `#${cleanTag.toLowerCase()}`;
      const loggedAccount = await authService.login(fullUsername, password);
      triggerSuccessConfetti();
      onLoginSuccess(loggedAccount);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Błąd logowania. Sprawdź identyfikator i hasło.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-3 sm:p-4 bg-slate-950/50 backdrop-blur-[20px] animate-fadeIn">
      <div className="relative w-full max-w-md liquid-glass rounded-3xl p-5 sm:p-7 border border-subtle shadow-2xl space-y-5 max-h-[96dvh] overflow-y-auto">
        {/* Nagłówek modala */}
        <div className="flex items-center justify-between pb-3 border-b border-subtle">
          <div className="flex items-center space-x-3">
            <KerykioLogo size={36} />
            <div>
              <h2 className="text-base font-bold text-white tracking-tight">
                {mode === 'login' ? 'Zaloguj się do Kerykio Learn' : 'Utwórz konto Kerykio Learn'}
              </h2>
              <p className="text-xs text-slate-400">
                Identyfikator z prefiksem # oraz bezpieczne hasło
              </p>
            </div>
          </div>

          <button
            onClick={() => {
              soundEffects.play('popupClose');
              onClose();
            }}
            className="p-1.5 rounded-xl liquid-glass-button text-slate-400 hover:text-white transition-colors"
            title="Zamknij"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Przełącznik trybów: Logowanie / Rejestracja */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl liquid-glass border border-subtle">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`py-2 rounded-xl text-xs font-semibold transition-all ${
              mode === 'login'
                ? 'bg-indigo-600/50 backdrop-blur-[20px] border border-indigo-400/30 text-white shadow-md'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Logowanie
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
            }}
            className={`py-2 rounded-xl text-xs font-semibold transition-all ${
              mode === 'register'
                ? 'bg-indigo-600/50 backdrop-blur-[20px] border border-indigo-400/30 text-white shadow-md'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Rejestracja
          </button>
        </div>

        {/* Komunikat błędu */}
        {error && (
          <div className="p-3 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs flex items-center space-x-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* FORMULARZ LOGOWANIA */}
        {mode === 'login' && (
          <form onSubmit={handleLoginSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300 flex items-center justify-between">
                <span>Identyfikator użytkownika</span>
                <span className="text-[11px] text-slate-500 font-normal">np. #alex_204</span>
              </label>
              <div className="relative flex items-center">
                <span className="absolute left-3.5 text-indigo-400 font-mono font-bold text-sm pointer-events-none select-none">
                  #
                </span>
                <input
                  type="text"
                  value={username}
                  onChange={handleUsernameChange}
                  placeholder="alex_204"
                  required
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  className="w-full pl-8 pr-3.5 py-3 rounded-2xl bg-slate-900/70 border border-subtle text-white placeholder-slate-500 text-sm focus:outline-none focus:border-indigo-500 transition-colors font-mono"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300">Hasło</label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  className="w-full px-3.5 py-3 pr-10 rounded-2xl bg-slate-900/70 border border-subtle text-white placeholder-slate-500 text-sm focus:outline-none focus:border-indigo-500 transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white transition-colors p-1"
                  title={showPassword ? 'Ukryj hasło' : 'Pokaż hasło'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-3.5 bg-indigo-600/50 hover:bg-indigo-600/70 border border-indigo-400/30 disabled:opacity-50 text-white rounded-2xl text-sm font-semibold shadow-lg shadow-indigo-600/25 backdrop-blur-[20px] transition-colors flex items-center justify-center space-x-2 cursor-pointer"
            >
              {isLoading ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Logowanie...</span>
                </>
              ) : (
                <>
                  <LogIn className="w-4 h-4" />
                  <span>Zaloguj się</span>
                </>
              )}
            </button>
          </form>
        )}

        {/* FORMULARZ REJESTRACJI */}
        {mode === 'register' && (
          <form onSubmit={handleRegisterSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300 flex items-center justify-between">
                <span>Identyfikator użytkownika (wymagany)</span>
                <span className="text-[11px] text-slate-500 font-normal">stały prefiks #</span>
              </label>
              <div className="relative flex items-center">
                <span className="absolute left-3.5 text-indigo-400 font-mono font-bold text-sm pointer-events-none select-none">
                  #
                </span>
                <input
                  type="text"
                  value={username}
                  onChange={handleUsernameChange}
                  placeholder="alex_204"
                  required
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  className="w-full pl-8 pr-3.5 py-3 rounded-2xl bg-slate-900/70 border border-subtle text-white placeholder-slate-500 text-sm focus:outline-none focus:border-indigo-500 transition-colors font-mono"
                />
              </div>
              <p className="text-[11px] text-slate-500 px-1">
                Min. 3 znaki. Dopuszczalne wszystkie znaki (litery, cyfry, podkreślenia, kropki).
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300">
                Imię lub pseudonim (opcjonalnie)
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="np. Piotr"
                className="w-full px-3.5 py-3 rounded-2xl bg-slate-900/70 border border-subtle text-white placeholder-slate-500 text-sm focus:outline-none focus:border-indigo-500 transition-colors"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300">Hasło</label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  className="w-full px-3.5 py-3 pr-10 rounded-2xl bg-slate-900/70 border border-subtle text-white placeholder-slate-500 text-sm focus:outline-none focus:border-indigo-500 transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white transition-colors p-1"
                  title={showPassword ? 'Ukryj hasło' : 'Pokaż hasło'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              {/* Lista wymagań hasła */}
              <div className="p-3 rounded-xl bg-white/[0.03] border border-subtle grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                <div
                  className={`flex items-center space-x-1.5 transition-colors ${
                    hasMinLen ? 'text-emerald-400 font-medium' : 'text-slate-400'
                  }`}
                >
                  <Check
                    className={`w-3.5 h-3.5 ${hasMinLen ? 'text-emerald-400' : 'text-slate-600'}`}
                  />
                  <span>Min. 6 znaków</span>
                </div>
                <div
                  className={`flex items-center space-x-1.5 transition-colors ${
                    hasUpper ? 'text-emerald-400 font-medium' : 'text-slate-400'
                  }`}
                >
                  <Check
                    className={`w-3.5 h-3.5 ${hasUpper ? 'text-emerald-400' : 'text-slate-600'}`}
                  />
                  <span>Wielka litera</span>
                </div>
                <div
                  className={`flex items-center space-x-1.5 transition-colors ${
                    hasLower ? 'text-emerald-400 font-medium' : 'text-slate-400'
                  }`}
                >
                  <Check
                    className={`w-3.5 h-3.5 ${hasLower ? 'text-emerald-400' : 'text-slate-600'}`}
                  />
                  <span>Mała litera</span>
                </div>
                <div
                  className={`flex items-center space-x-1.5 transition-colors ${
                    hasDigit ? 'text-emerald-400 font-medium' : 'text-slate-400'
                  }`}
                >
                  <Check
                    className={`w-3.5 h-3.5 ${hasDigit ? 'text-emerald-400' : 'text-slate-600'}`}
                  />
                  <span>Min. 1 cyfra</span>
                </div>
                <div
                  className={`flex items-center space-x-1.5 transition-colors ${
                    hasSpecial ? 'text-emerald-400 font-medium' : 'text-slate-400'
                  }`}
                >
                  <Check
                    className={`w-3.5 h-3.5 ${hasSpecial ? 'text-emerald-400' : 'text-slate-600'}`}
                  />
                  <span>Znak specjalny</span>
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading || !isPasswordValid || username.trim().length < 3}
              className="w-full py-3.5 bg-indigo-600/50 hover:bg-indigo-600/70 border border-indigo-400/30 disabled:opacity-50 text-white rounded-2xl text-sm font-semibold shadow-lg shadow-indigo-600/25 backdrop-blur-[20px] transition-colors flex items-center justify-center space-x-2 cursor-pointer"
            >
              {isLoading ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Tworzenie konta...</span>
                </>
              ) : (
                <>
                  <UserPlus className="w-4 h-4" />
                  <span>Utwórz konto</span>
                </>
              )}
            </button>
          </form>
        )}

        {/* Opcja trybu gościa */}
        <div className="pt-2 border-t border-subtle flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
          <button
            type="button"
            onClick={handleGuest}
            className="text-slate-400 hover:text-white transition-colors"
          >
            Kontynuuj jako Gość
          </button>
          <div className="flex items-center space-x-1.5 text-slate-500 text-[11px]">
            <Shield className="w-3.5 h-3.5" />
            <span>PBKDF2 / SHA-512</span>
          </div>
        </div>
      </div>
    </div>
  );
};
