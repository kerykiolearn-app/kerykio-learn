import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Share2,
  X,
  Link,
  Copy,
  Check,
  FileText,
  Printer,
  Sparkles,
  ExternalLink,
  MessageSquare,
  AlertCircle
} from 'lucide-react';
import { ChatMessage } from '../../types';
import { aiService } from '../../services/aiService';
import { soundEffects } from '../../utils/soundEffects';

interface ShareChatModalProps {
  isOpen: boolean;
  onClose: () => void;
  conversationTitle?: string;
  conversationId?: string;
  messages: ChatMessage[];
}

function stripInternalTags(text: string): string {
  return (text || '').replace(/<!--\s*PLAN_TAG:[^>]*-->/g, '').trim();
}

/**
 * Błyskawiczny, izolowany generator czystego dokumentu do druku i zapisu PDF.
 * Drukowanie przez dedykowany, lekki iframe eliminuje zawieszanie podglądu ("Loading preview..."),
 * blokady wskaźnika w Chrome oraz błędy typu "Print failed" wynikające z ciężkich shaderów,
 * WebGL, canvasu i filtrów backdrop-filter głównej aplikacji.
 */
function printChatDocument(title: string, messages: ChatMessage[]) {
  if (typeof document === 'undefined') return;

  const existingFrame = document.getElementById('kerykio-chat-print-frame');
  if (existingFrame) {
    try {
      existingFrame.remove();
    } catch {
      // Ignoruj
    }
  }

  const iframe = document.createElement('iframe');
  iframe.id = 'kerykio-chat-print-frame';
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document || iframe.contentDocument;
  if (!doc) {
    window.print();
    return;
  }

  const escapeHtml = (str: string) =>
    (str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');

  const formattedDate = new Date().toLocaleDateString('pl-PL', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });

  const validMsgs = messages.filter(
    (m) =>
      m &&
      (typeof m.text === 'string'
        ? m.text.trim().length > 0
        : !!(m.attachment || m.attachments || m.interactiveElement))
  );

  const messagesHtml = validMsgs
    .map((m) => {
      const isUser = m.sender === 'user';
      const senderLabel = isUser ? 'Uczeń' : 'Kerykio Learn AI';
      const cleanText = stripInternalTags(m.text || '');

      const formattedBody = escapeHtml(cleanText)
        .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
        .replace(/\*(.*?)\*/g, '<em>$1</em>')
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\n\n+/g, '</p><p>')
        .replace(/\n/g, '<br/>');

      return `
        <div class="message-card ${isUser ? 'user-msg' : 'ai-msg'}">
          <div class="message-header">
            <span class="badge ${isUser ? 'user-badge' : 'ai-badge'}">${senderLabel}</span>
            <span class="timestamp">${escapeHtml(m.timestamp || '')}</span>
          </div>
          <div class="message-body">
            <p>${formattedBody}</p>
          </div>
        </div>
      `;
    })
    .join('');

  const html = `<!DOCTYPE html>
<html lang="pl">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)} — Kerykio Learn</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 16mm 14mm 16mm 14mm;
    }
    *, *::before, *::after {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      font-size: 10.5pt;
      line-height: 1.55;
      color: #0f172a;
      background: #ffffff;
      padding: 0;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    .print-header {
      border-bottom: 2px solid #3b82f6;
      padding-bottom: 12px;
      margin-bottom: 18px;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
    }
    .brand-title {
      font-size: 15pt;
      font-weight: 800;
      color: #1d4ed8;
      letter-spacing: -0.4px;
    }
    .brand-sub {
      font-size: 8.5pt;
      color: #64748b;
      margin-top: 2px;
    }
    .meta-box {
      text-align: right;
      font-size: 8.5pt;
      color: #64748b;
    }
    .conversation-title {
      font-size: 12.5pt;
      font-weight: 700;
      color: #0f172a;
      margin-bottom: 16px;
      padding: 9px 13px;
      background: #f1f5f9;
      border-left: 4px solid #3b82f6;
      border-radius: 6px;
    }
    .messages-container {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .message-card {
      page-break-inside: avoid;
      break-inside: avoid;
      padding: 11px 14px;
      border-radius: 8px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
    }
    .user-msg {
      background: #eff6ff;
      border-color: #bfdbfe;
    }
    .ai-msg {
      background: #ffffff;
      border-color: #e2e8f0;
    }
    .message-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 6px;
      padding-bottom: 4px;
      border-bottom: 1px solid rgba(0, 0, 0, 0.05);
    }
    .badge {
      display: inline-block;
      font-size: 7.5pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      padding: 2px 7px;
      border-radius: 4px;
    }
    .user-badge {
      background: #dbeafe;
      color: #1e40af;
    }
    .ai-badge {
      background: #e0e7ff;
      color: #4338ca;
    }
    .timestamp {
      font-size: 7.5pt;
      color: #94a3b8;
      font-family: monospace;
    }
    .message-body {
      font-size: 9.5pt;
      color: #1e293b;
    }
    .message-body p {
      margin-bottom: 6px;
    }
    .message-body p:last-child {
      margin-bottom: 0;
    }
    .message-body strong {
      color: #0f172a;
      font-weight: 700;
    }
    .message-body code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 8.5pt;
      background: rgba(0, 0, 0, 0.06);
      padding: 1px 4px;
      border-radius: 3px;
    }
    .print-footer {
      margin-top: 22px;
      padding-top: 10px;
      border-top: 1px solid #e2e8f0;
      display: flex;
      justify-content: space-between;
      font-size: 8pt;
      color: #94a3b8;
      page-break-inside: avoid;
      break-inside: avoid;
    }
  </style>
</head>
<body>
  <div class="print-header">
    <div>
      <div class="brand-title">Kerykio Learn</div>
      <div class="brand-sub">Twój Inteligentny Asystent Edukacyjny</div>
    </div>
    <div class="meta-box">
      <div>Data wygenerowania: ${escapeHtml(formattedDate)}</div>
      <div>Liczba wiadomości: ${validMsgs.length}</div>
    </div>
  </div>

  <div class="conversation-title">${escapeHtml(title)}</div>

  <div class="messages-container">
    ${messagesHtml}
  </div>

  <div class="print-footer">
    <span>Kerykio Learn — Dokument edukacyjny</span>
    <span>Wygenerowano z aplikacji</span>
  </div>
</body>
</html>`;

  doc.open();
  doc.write(html);
  doc.close();

  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch (err) {
      console.warn('Iframe print error, falling back to window.print', err);
      window.print();
    } finally {
      setTimeout(() => {
        try {
          iframe.remove();
        } catch {
          // Ignoruj
        }
      }, 45000);
    }
  }, 100);
}

export const ShareChatModal: React.FC<ShareChatModalProps> = ({
  isOpen,
  onClose,
  conversationTitle = 'Rozmowa z Kerykio Learn',
  conversationId,
  messages = []
}) => {
  const [copiedAction, setCopiedAction] = useState<string | null>(null);
  const [shareId, setShareId] = useState<string>(conversationId || '');
  const [isSyncing, setIsSyncing] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const lastSyncedKeyRef = React.useRef<string>('');

  const validMessages = Array.isArray(messages)
    ? messages.filter((m) => m && (typeof m.text === 'string' ? m.text.trim().length > 0 : !!(m.attachment || m.attachments || m.interactiveElement)))
    : [];
  const hasMessages = validMessages.length > 0;
  const cleanTitle = stripInternalTags(conversationTitle) || 'Rozmowa z Kerykio Learn';

  // Aktualizacja identyfikatora sesji z nadrzędnego komponentu
  useEffect(() => {
    if (conversationId && /^[a-zA-Z0-9_-]{4,80}$/.test(conversationId)) {
      setShareId(conversationId);
    }
  }, [conversationId]);

  useEffect(() => {
    if (!isOpen || !hasMessages) {
      setSyncError(null);
      return;
    }

    const currentMsgCount = validMessages.length;
    const lastMsgId = validMessages[validMessages.length - 1]?.id || '';
    const syncKey = `${conversationId || ''}-${currentMsgCount}-${lastMsgId}`;

    if (lastSyncedKeyRef.current === syncKey && shareId) {
      return;
    }

    let cancelled = false;
    const syncShare = async () => {
      setIsSyncing(true);
      setSyncError(null);
      try {
        const targetShareId =
          (conversationId && /^[a-zA-Z0-9_-]{4,80}$/.test(conversationId))
            ? conversationId
            : (shareId && /^[a-zA-Z0-9_-]{4,80}$/.test(shareId))
              ? shareId
              : `share_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

        const chatData = {
          title: cleanTitle,
          messages: validMessages.map((m) => ({
            id: m.id,
            sender: m.sender,
            text: stripInternalTags(m.text),
            timestamp: m.timestamp
          })),
          createdAt: new Date().toISOString()
        };

        const payload = {
          shareId: targetShareId,
          id: targetShareId,
          chat: chatData,
          title: cleanTitle,
          messages: chatData.messages,
          createdAt: chatData.createdAt
        };

        const resp = await fetch('/api/chat/share', {
          method: 'POST',
          headers: aiService.getRequestHeaders(),
          body: JSON.stringify(payload)
        });

        if (!resp.ok) {
          const errData = await resp.json().catch(() => ({}));
          throw new Error(errData.error || 'Nie udało się przygotować linku udostępniania.');
        }

        const data = await resp.json();
        if (!cancelled) {
          const resolvedId = data.shareId || targetShareId;
          setShareId(resolvedId);
          lastSyncedKeyRef.current = syncKey;
          try {
            if (typeof window !== 'undefined') {
              localStorage.setItem(`kerykio_shared_chat_${resolvedId}`, JSON.stringify({
                shareId: resolvedId,
                chat: data.chat || chatData
              }));
            }
          } catch {}
        }
      } catch (e: any) {
        if (!cancelled) {
          setSyncError(e?.message || 'Nie udało się zapisać udostępnionego czatu.');
        }
      } finally {
        if (!cancelled) {
          setIsSyncing(false);
        }
      }
    };

    syncShare();
    return () => {
      cancelled = true;
    };
  }, [isOpen, hasMessages, conversationId, cleanTitle, validMessages.length]);

  const activeShareId =
    shareId ||
    (conversationId && /^[a-zA-Z0-9_-]{4,80}$/.test(conversationId) ? conversationId : '');

  const currentUrl =
    typeof window !== 'undefined' && activeShareId
      ? `${window.location.origin}${window.location.pathname}#shared-chat=${activeShareId}`
      : '';

  const showCopiedFeedback = (actionKey: string) => {
    soundEffects.play('click');
    setCopiedAction(actionKey);
    setTimeout(() => {
      setCopiedAction((curr) => (curr === actionKey ? null : curr));
    }, 2200);
  };

  const handleCopyLink = () => {
    if (!currentUrl || typeof navigator === 'undefined') return;
    navigator.clipboard.writeText(currentUrl);
    showCopiedFeedback('link');
  };

  const handleCopyText = () => {
    if (!hasMessages) return;
    const formatted = [
      `=== ${cleanTitle.toUpperCase()} ===`,
      `Aplikacja: Kerykio Learn`,
      `Data: ${new Date().toLocaleString()}`,
      `Liczba wiadomości: ${messages.length}`,
      '--------------------------------------------------',
      ...messages.map((m) => {
        const sender = m.sender === 'user' ? 'Uczeń' : 'Kerykio Learn AI';
        return `[${sender} - ${m.timestamp}]:\n${stripInternalTags(m.text)}\n`;
      }),
      '--------------------------------------------------',
      'Wygenerowano w Kerykio Learn'
    ].join('\n\n');

    navigator.clipboard.writeText(formatted);
    showCopiedFeedback('text');
  };

  const handleCopyMarkdown = () => {
    if (!hasMessages) return;
    const formatted = [
      `# ${cleanTitle}`,
      `> Wygenerowano w **Kerykio Learn** (${new Date().toLocaleDateString()})\n`,
      ...messages.map((m) => {
        const isUser = m.sender === 'user';
        return isUser
          ? `### Pytanie (${m.timestamp}):\n${stripInternalTags(m.text)}\n`
          : `### Odpowiedź Kerykio Learn AI (${m.timestamp}):\n${stripInternalTags(m.text)}\n`;
      }),
      '---\n*Kerykio Learn — Twój Inteligentny Asystent Edukacyjny*'
    ].join('\n\n');

    navigator.clipboard.writeText(formatted);
    showCopiedFeedback('markdown');
  };

  const handleNativeShare = async () => {
    if (!hasMessages || !currentUrl) return;
    if (typeof navigator !== 'undefined' && navigator.share) {
      soundEffects.play('click');
      try {
        await navigator.share({
          title: cleanTitle,
          text: `Zobacz moją rozmowę w Kerykio Learn: ${cleanTitle}`,
          url: currentUrl
        });
      } catch (err: any) {
        if (err.name !== 'AbortError') {
          handleCopyLink();
        }
      }
    } else {
      handleCopyLink();
    }
  };

  const handlePrint = () => {
    if (!hasMessages || isPrinting) return;
    soundEffects.play('click');
    setIsPrinting(true);
    try {
      printChatDocument(cleanTitle, validMessages);
    } finally {
      setTimeout(() => {
        setIsPrinting(false);
      }, 1200);
    }
  };

  const modalBody = (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-[9995] flex items-center justify-center p-2.5 sm:p-4 bg-slate-950/55 backdrop-blur-[18px]"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-lg flex flex-col gap-2.5 sm:gap-3 max-h-[94dvh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Pływający nagłówek + osobny okrągły X */}
            <div className="flex items-center gap-2.5 shrink-0">
              <div className="flex-1 min-w-0 px-4 py-2.5 sm:px-5 sm:py-3 rounded-full smoked-liquid-glass border border-sky-400/25 shadow-2xl flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-sky-500/20 border border-sky-400/35 flex items-center justify-center text-sky-300 shrink-0">
                  <Share2 className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold text-[var(--text-primary)] truncate leading-tight">
                    Udostępnij czat
                  </h3>
                  <p className="text-[11px] text-[var(--text-muted)] truncate leading-tight">
                    Podziel się wiedzą lub wyeksportuj rozmowę
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="w-10 h-10 sm:w-11 sm:h-11 rounded-full smoked-liquid-glass border border-subtle/80 flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer shrink-0 shadow-2xl"
                title="Zamknij"
                aria-label="Zamknij okno udostępniania"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Główna karta udostępniania */}
            <div className="rounded-3xl smoked-liquid-glass p-4 sm:p-6 shadow-2xl border border-subtle/80 overflow-y-auto flex flex-col gap-4 min-h-0">
              {!hasMessages ? (
                <div className="p-4 rounded-2xl bg-amber-500/12 border border-amber-400/30 flex items-start gap-3 text-xs text-amber-100">
                  <AlertCircle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-semibold text-[var(--text-primary)]">Brak wiadomości do udostępnienia</p>
                    <p className="text-[var(--text-secondary)] leading-relaxed">
                      Wyślij przynajmniej jedną wiadomość w czacie, aby wygenerować link do rozmowy lub wyeksportować jej treść.
                    </p>
                  </div>
                </div>
              ) : (
                <>
                  {/* Pasek linku */}
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-semibold text-[var(--text-secondary)] uppercase tracking-wider flex items-center gap-1.5">
                      <Link className="w-3.5 h-3.5 text-sky-400" />
                      <span>Link do tej rozmowy</span>
                    </label>
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 p-2 rounded-2xl bg-slate-950/60 border border-subtle">
                      <input
                        type="text"
                        readOnly
                        value={isSyncing ? 'Generowanie bezpiecznego linku...' : (currentUrl || 'Link niedostępny')}
                        className="flex-1 bg-transparent px-2.5 py-1 text-xs text-[var(--text-primary)] font-mono focus:outline-none select-all truncate"
                      />
                      <button
                        type="button"
                        disabled={!currentUrl || isSyncing}
                        onClick={handleCopyLink}
                        className="flex items-center justify-center space-x-1.5 px-3.5 py-2 rounded-xl bg-sky-500/25 border border-sky-400/40 text-sky-100 hover:bg-sky-500/35 disabled:opacity-45 text-xs font-semibold transition-colors cursor-pointer shrink-0"
                      >
                        {copiedAction === 'link' ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                            <span className="text-emerald-300">Skopiowano!</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Kopiuj link</span>
                          </>
                        )}
                      </button>
                    </div>
                    {syncError && (
                      <p className="text-[11px] text-rose-300 pt-0.5">{syncError}</p>
                    )}
                  </div>

                  {/* Opcje eksportu */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={handleCopyText}
                      className="flex items-start gap-3 p-3.5 rounded-2xl liquid-glass-button text-left hover:border-sky-400/35 transition-colors cursor-pointer group"
                    >
                      <div className="w-8 h-8 rounded-xl bg-slate-800/80 border border-white/10 flex items-center justify-center text-slate-300 group-hover:text-sky-300 transition-colors shrink-0">
                        {copiedAction === 'text' ? (
                          <Check className="w-4 h-4 text-emerald-400" />
                        ) : (
                          <MessageSquare className="w-4 h-4" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <span className="text-xs font-bold text-[var(--text-primary)] block truncate">
                          {copiedAction === 'text' ? 'Skopiowano treść!' : 'Kopiuj jako tekst'}
                        </span>
                        <span className="text-[10px] text-[var(--text-muted)] block leading-tight">
                          Czysty tekst z czasem i rolami
                        </span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={handleCopyMarkdown}
                      className="flex items-start gap-3 p-3.5 rounded-2xl liquid-glass-button text-left hover:border-indigo-400/35 transition-colors cursor-pointer group"
                    >
                      <div className="w-8 h-8 rounded-xl bg-slate-800/80 border border-white/10 flex items-center justify-center text-slate-300 group-hover:text-indigo-300 transition-colors shrink-0">
                        {copiedAction === 'markdown' ? (
                          <Check className="w-4 h-4 text-emerald-400" />
                        ) : (
                          <FileText className="w-4 h-4" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <span className="text-xs font-bold text-[var(--text-primary)] block truncate">
                          {copiedAction === 'markdown' ? 'Skopiowano Markdown!' : 'Format Markdown'}
                        </span>
                        <span className="text-[10px] text-[var(--text-muted)] block leading-tight">
                          Do Notion, Obsidian lub Word
                        </span>
                      </div>
                    </button>

                    <button
                      type="button"
                      disabled={isPrinting}
                      onClick={handlePrint}
                      className="flex items-start gap-3 p-3.5 rounded-2xl liquid-glass-button text-left hover:border-emerald-400/35 disabled:opacity-60 transition-colors cursor-pointer group"
                    >
                      <div className="w-8 h-8 rounded-xl bg-slate-800/80 border border-white/10 flex items-center justify-center text-slate-300 group-hover:text-emerald-300 transition-colors shrink-0">
                        {isPrinting ? (
                          <Sparkles className="w-4 h-4 text-emerald-400 animate-spin" />
                        ) : (
                          <Printer className="w-4 h-4" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <span className="text-xs font-bold text-[var(--text-primary)] block truncate">
                          {isPrinting ? 'Generowanie dokumentu...' : 'Drukuj / Zapisz PDF'}
                        </span>
                        <span className="text-[10px] text-[var(--text-muted)] block leading-tight">
                          Przejrzysty wydruk lub PDF do notatek
                        </span>
                      </div>
                    </button>

                    <button
                      type="button"
                      disabled={!currentUrl || isSyncing}
                      onClick={handleNativeShare}
                      className="flex items-start gap-3 p-3.5 rounded-2xl liquid-glass-button text-left hover:border-fuchsia-400/35 disabled:opacity-45 transition-colors cursor-pointer group"
                    >
                      <div className="w-8 h-8 rounded-xl bg-slate-800/80 border border-white/10 flex items-center justify-center text-slate-300 group-hover:text-fuchsia-300 transition-colors shrink-0">
                        <ExternalLink className="w-4 h-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <span className="text-xs font-bold text-[var(--text-primary)] block truncate">
                          Udostępnij w aplikacji
                        </span>
                        <span className="text-[10px] text-[var(--text-muted)] block leading-tight">
                          WhatsApp, Teams, Mail, Discord
                        </span>
                      </div>
                    </button>
                  </div>

                  <div className="pt-1 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                    <span className="flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                      <span>{messages.length} wiadomości w tej sesji</span>
                    </span>
                    <span className="truncate max-w-[200px]">{cleanTitle}</span>
                  </div>
                </>
              )}
            </div>

            {/* Pływający dolny przycisk Gotowe */}
            <button
              type="button"
              onClick={onClose}
              className="w-full py-2.5 sm:py-3 px-6 rounded-full smoked-liquid-glass border border-subtle/80 text-xs sm:text-sm font-semibold text-[var(--text-primary)] hover:border-sky-400/45 shadow-2xl transition-colors cursor-pointer shrink-0"
            >
              Gotowe
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(modalBody, document.body) : modalBody;
};
