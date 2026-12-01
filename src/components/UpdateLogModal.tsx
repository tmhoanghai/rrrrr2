import React, { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { Language } from '@/types';
import { getUiExtras } from '@/lib/i18nExtended';

interface UpdateLogModalProps {
  isOpen: boolean;
  onClose: () => void;
  isLight: boolean;
  language?: Language;
}

const SOURCE_HEADER = 'Update Log';
const SOURCE_CLOSE_LABEL = 'Close';

const ITEMS = [
  'added MCP (demo)',
  'added graph drawer',
  'added shape drawer',
  'fixed code running error',
  'added song playlist',
  'added new algorithms',
  'added chart drawer',
];

const SOURCE_SIGNATURE = `${SOURCE_HEADER}|${SOURCE_CLOSE_LABEL}|${ITEMS.join('||')}`;
const CACHE_STORAGE_PREFIX = 'tm_update_log_i18n_v1:';

interface TranslatedUpdateLog {
  signature: string;
  header: string;
  closeLabel: string;
  items: string[];
}

const memoryTranslationCache = new Map<string, TranslatedUpdateLog>();

function readCachedTranslation(lang: Language): TranslatedUpdateLog | null {
  const mem = memoryTranslationCache.get(lang);
  if (mem && mem.signature === SOURCE_SIGNATURE) {
    return mem;
  }
  try {
    const raw = window.localStorage.getItem(`${CACHE_STORAGE_PREFIX}${lang}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TranslatedUpdateLog;
    if (
      parsed &&
      parsed.signature === SOURCE_SIGNATURE &&
      Array.isArray(parsed.items) &&
      parsed.items.length === ITEMS.length
    ) {
      memoryTranslationCache.set(lang, parsed);
      return parsed;
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

function writeCachedTranslation(lang: Language, entry: TranslatedUpdateLog) {
  memoryTranslationCache.set(lang, entry);
  try {
    window.localStorage.setItem(`${CACHE_STORAGE_PREFIX}${lang}`, JSON.stringify(entry));
  } catch {
    // Ignore storage write errors
  }
}

const INITIAL_ASSEMBLED_MS = 1200;
const ASSEMBLED_MS = 6000;
const DETACHED_MS = 6800;

export const UpdateLogModal: React.FC<UpdateLogModalProps> = ({
  isOpen,
  onClose,
  isLight,
  language = Language.ENGLISH,
}) => {
  const [phase, setPhase] = useState<'assembled' | 'detached'>('assembled');
  const [translated, setTranslated] = useState<{
    header: string;
    closeLabel: string;
    items: string[];
  }>({
    header: SOURCE_HEADER,
    closeLabel: SOURCE_CLOSE_LABEL,
    items: ITEMS,
  });
  const [isTranslating, setIsTranslating] = useState(false);
  const [translateError, setTranslateError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  const handleRetry = useCallback(() => {
    setRetryTick((prev) => prev + 1);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) {
      setPhase('assembled');
      return;
    }

    let timerId: number | null = null;
    let cancelled = false;

    const scheduleNext = (current: 'assembled' | 'detached', waitMs: number) => {
      timerId = window.setTimeout(() => {
        if (cancelled) return;
        const next = current === 'assembled' ? 'detached' : 'assembled';
        setPhase(next);
        scheduleNext(next, next === 'detached' ? DETACHED_MS : ASSEMBLED_MS);
      }, waitMs);
    };

    setPhase('assembled');
    scheduleNext('assembled', INITIAL_ASSEMBLED_MS);

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    if (language === Language.ENGLISH) {
      setTranslated({
        header: SOURCE_HEADER,
        closeLabel: SOURCE_CLOSE_LABEL,
        items: ITEMS,
      });
      setIsTranslating(false);
      setTranslateError(null);
      return;
    }

    const cached = readCachedTranslation(language);
    if (cached) {
      setTranslated({
        header: cached.header,
        closeLabel: cached.closeLabel,
        items: cached.items,
      });
      setIsTranslating(false);
      setTranslateError(null);
      return;
    }

    const controller = new AbortController();
    let cancelled = false;

    setTranslated({
      header: SOURCE_HEADER,
      closeLabel: SOURCE_CLOSE_LABEL,
      items: ITEMS,
    });
    setIsTranslating(true);
    setTranslateError(null);

    (async () => {
      try {
        const resp = await fetch('/api/v2/kernel/translate-update-log', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            header: SOURCE_HEADER,
            closeLabel: SOURCE_CLOSE_LABEL,
            items: ITEMS,
            targetLanguage: language,
          }),
          signal: controller.signal,
        });

        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          throw new Error(String(data?.error || `HTTP ${resp.status}`));
        }

        const nextEntry: TranslatedUpdateLog = {
          signature: SOURCE_SIGNATURE,
          header: String(data?.header || SOURCE_HEADER).trim() || SOURCE_HEADER,
          closeLabel: String(data?.closeLabel || SOURCE_CLOSE_LABEL).trim() || SOURCE_CLOSE_LABEL,
          items: Array.isArray(data?.items) && data.items.length === ITEMS.length
            ? data.items.map((item: any, idx: number) => String(item || ITEMS[idx]).trim() || ITEMS[idx])
            : ITEMS,
        };

        if (!cancelled) {
          writeCachedTranslation(language, nextEntry);
          setTranslated({
            header: nextEntry.header,
            closeLabel: nextEntry.closeLabel,
            items: nextEntry.items,
          });
          setIsTranslating(false);
          setTranslateError(null);
        }
      } catch (err: any) {
        if (cancelled || err?.name === 'AbortError') return;
        setIsTranslating(false);
        setTranslateError(String(err?.message || getUiExtras(language).updateLog.translationFailed));
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [isOpen, language, retryTick]);

  if (!isOpen) return null;

  const isDetached = phase === 'detached';

  const cornerFilter = isDetached
    ? 'drop-shadow(0 0 6px rgba(34, 211, 238, 0.95)) drop-shadow(0 0 14px rgba(16, 185, 129, 0.65))'
    : 'drop-shadow(0 0 4px rgba(34, 211, 238, 0.6))';

  const cornerBaseTransition: React.CSSProperties = {
    transition: 'transform 680ms cubic-bezier(0.22, 1, 0.36, 1)',
    willChange: 'transform',
  };

  return (
    <div
      className={`fixed inset-0 z-[9995] flex items-center justify-center p-6 backdrop-blur-[2px] ${
        isLight ? 'bg-slate-900/20' : 'bg-slate-950/35'
      }`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <style>{`
        @keyframes tmFloatBobA {
          0%, 100% { transform: translate3d(0px, 0px, 0); }
          50% { transform: translate3d(-4px, -6px, 0); }
        }
        @keyframes tmFloatBobB {
          0%, 100% { transform: translate3d(0px, 0px, 0); }
          50% { transform: translate3d(4px, -6px, 0); }
        }
        @keyframes tmFloatBobC {
          0%, 100% { transform: translate3d(0px, 0px, 0); }
          50% { transform: translate3d(-4px, 6px, 0); }
        }
        @keyframes tmFloatBobD {
          0%, 100% { transform: translate3d(0px, 0px, 0); }
          50% { transform: translate3d(4px, 6px, 0); }
        }
        .tm-float-tl { animation: tmFloatBobA 2.4s ease-in-out infinite; }
        .tm-float-tr { animation: tmFloatBobB 2.6s ease-in-out infinite; }
        .tm-float-bl { animation: tmFloatBobC 2.5s ease-in-out infinite; }
        .tm-float-br { animation: tmFloatBobD 2.3s ease-in-out infinite; }
      `}</style>

      <div
        role="dialog"
        aria-modal="true"
        aria-label={translated.header}
        className="relative w-full max-w-sm"
      >
        {/* 4 Glowing Square Corners — detach outward, levitate smoothly, then reassemble */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-1 -left-1 z-30"
          style={{
            ...cornerBaseTransition,
            transform: isDetached ? 'translate3d(-24px, -24px, 0)' : 'translate3d(0px, 0px, 0)',
          }}
        >
          <span
            style={{ filter: cornerFilter }}
            className={`block w-4 h-4 border-t-2 border-l-2 border-cyan-400 ${
              isDetached ? 'tm-float-tl' : ''
            }`}
          />
        </span>

        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-1 -right-1 z-30"
          style={{
            ...cornerBaseTransition,
            transform: isDetached ? 'translate3d(24px, -24px, 0)' : 'translate3d(0px, 0px, 0)',
          }}
        >
          <span
            style={{ filter: cornerFilter }}
            className={`block w-4 h-4 border-t-2 border-r-2 border-cyan-400 ${
              isDetached ? 'tm-float-tr' : ''
            }`}
          />
        </span>

        <span
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-1 -left-1 z-30"
          style={{
            ...cornerBaseTransition,
            transform: isDetached ? 'translate3d(-24px, 24px, 0)' : 'translate3d(0px, 0px, 0)',
          }}
        >
          <span
            style={{ filter: cornerFilter }}
            className={`block w-4 h-4 border-b-2 border-l-2 border-emerald-400 ${
              isDetached ? 'tm-float-bl' : ''
            }`}
          />
        </span>

        <span
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-1 -right-1 z-30"
          style={{
            ...cornerBaseTransition,
            transform: isDetached ? 'translate3d(24px, 24px, 0)' : 'translate3d(0px, 0px, 0)',
          }}
        >
          <span
            style={{ filter: cornerFilter }}
            className={`block w-4 h-4 border-b-2 border-r-2 border-emerald-400 ${
              isDetached ? 'tm-float-br' : ''
            }`}
          />
        </span>

        {/* Segmented outer frame lines that break apart ("mất mảng") when detached */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-20 overflow-visible"
        >
          <span
            className={`absolute top-0 left-4 right-[52%] h-[1px] transition-all duration-700 ${
              isDetached
                ? 'opacity-30 -translate-y-1.5 bg-cyan-400/70'
                : isLight
                ? 'opacity-100 bg-zinc-300'
                : 'opacity-100 bg-white/25'
            }`}
          />
          <span
            className={`absolute top-0 left-[64%] right-4 h-[1px] transition-all duration-700 ${
              isDetached
                ? 'opacity-0 translate-x-3'
                : isLight
                ? 'opacity-100 bg-zinc-300'
                : 'opacity-100 bg-white/25'
            }`}
          />
          <span
            className={`absolute bottom-0 left-4 right-[42%] h-[1px] transition-all duration-700 ${
              isDetached
                ? 'opacity-0 -translate-x-3'
                : isLight
                ? 'opacity-100 bg-zinc-300'
                : 'opacity-100 bg-white/25'
            }`}
          />
          <span
            className={`absolute bottom-0 left-[56%] right-4 h-[1px] transition-all duration-700 ${
              isDetached
                ? 'opacity-30 translate-y-1.5 bg-emerald-400/70'
                : isLight
                ? 'opacity-100 bg-zinc-300'
                : 'opacity-100 bg-white/25'
            }`}
          />
          <span
            className={`absolute left-0 top-4 bottom-[45%] w-[1px] transition-all duration-700 ${
              isDetached
                ? 'opacity-0 -translate-x-2'
                : isLight
                ? 'opacity-100 bg-zinc-300'
                : 'opacity-100 bg-white/25'
            }`}
          />
          <span
            className={`absolute left-0 top-[64%] bottom-4 w-[1px] transition-all duration-700 ${
              isDetached
                ? 'opacity-30 -translate-x-1.5 bg-cyan-400/60'
                : isLight
                ? 'opacity-100 bg-zinc-300'
                : 'opacity-100 bg-white/25'
            }`}
          />
          <span
            className={`absolute right-0 top-4 bottom-[55%] w-[1px] transition-all duration-700 ${
              isDetached
                ? 'opacity-30 translate-x-1.5 bg-cyan-400/60'
                : isLight
                ? 'opacity-100 bg-zinc-300'
                : 'opacity-100 bg-white/25'
            }`}
          />
          <span
            className={`absolute right-0 top-[52%] bottom-4 w-[1px] transition-all duration-700 ${
              isDetached
                ? 'opacity-0 translate-x-2'
                : isLight
                ? 'opacity-100 bg-zinc-300'
                : 'opacity-100 bg-white/25'
            }`}
          />
        </div>

        {/* Main Minimalist Panel — crisp frosted glass background */}
        <div
          className={`relative p-5 backdrop-blur-xl transition-all duration-700 ${
            isLight
              ? 'bg-white/92 text-zinc-900 shadow-xl shadow-slate-900/12'
              : 'bg-[#10192b]/88 text-zinc-100 shadow-xl shadow-cyan-950/35'
          }`}
          style={
            isDetached
              ? {
                  clipPath:
                    'polygon(14px 0%, 50% 0%, 53% 8px, 68% 8px, 70% 0%, calc(100% - 14px) 0%, 100% 14px, 100% 36%, calc(100% - 9px) 40%, calc(100% - 9px) 60%, 100% 62%, 100% calc(100% - 14px), calc(100% - 14px) 100%, 48% 100%, 45% calc(100% - 9px), 29% calc(100% - 9px), 27% 100%, 14px 100%, 0% calc(100% - 14px), 0% 66%, 9px 62%, 9px 44%, 0% 41%, 0% 14px)',
                }
              : undefined
          }
        >
          {/* Minimalist Close Button */}
          <button
            type="button"
            onClick={onClose}
            className={`absolute top-3.5 right-3.5 w-7 h-7 flex items-center justify-center transition-colors ${
              isLight
                ? 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/60'
                : 'text-zinc-300 hover:text-white hover:bg-white/10'
            }`}
            aria-label={translated.closeLabel}
          >
            <X size={15} />
          </button>

          {/* Header */}
          <div className="mb-4 pr-8">
            <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.18em] text-cyan-400">
              <span>{translated.header}</span>
              {isTranslating && (
                <span className="opacity-60 animate-pulse" aria-hidden="true">
                  ...
                </span>
              )}
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <h2 className="text-base font-bold tracking-tight">TheMaster</h2>
              <span className="text-xs font-mono opacity-70">ver 2.8</span>
            </div>
          </div>

          <div
            className={`h-px w-full mb-3.5 transition-all duration-700 ${
              isDetached
                ? isLight
                  ? 'bg-zinc-400/50 scale-x-75 origin-left'
                  : 'bg-cyan-400/40 scale-x-75 origin-left'
                : isLight
                ? 'bg-zinc-300'
                : 'bg-white/20'
            }`}
          />

          {/* Plain text list without individual boxes */}
          <div
            className={`space-y-1.5 max-h-72 overflow-y-auto pr-1 transition-opacity duration-300 ${
              isTranslating ? 'opacity-65' : 'opacity-100'
            }`}
          >
            {translated.items.map((item, idx) => (
              <div
                key={idx}
                className={`text-xs font-mono leading-relaxed py-0.5 transition-opacity duration-500 ${
                  isLight ? 'text-zinc-800' : 'text-zinc-100'
                }`}
              >
                - {item}
              </div>
            ))}
          </div>

          {translateError && (
            <div className="mt-3 flex items-center justify-between gap-2 text-[11px] font-mono opacity-70">
              <span className="truncate">{translateError}</span>
              <button
                type="button"
                onClick={handleRetry}
                className="shrink-0 underline underline-offset-2 text-cyan-400 hover:opacity-100 cursor-pointer"
              >
                {getUiExtras(language).updateLog.retry}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default UpdateLogModal;
