import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react';
import { MAX_INPUT_CHARS, type InputError, type PipelineResult } from '../../lib';
import { PRESETS } from './presets';
import { AlertIcon, CloseIcon, FileIcon } from '../ui/Icons';

interface DrawerProps {
  open: boolean;
  onClose: () => void;
  onLoad: (text: string, name: string) => PipelineResult;
  onReset: () => void;
}

/** Bytes we'll read from a file before handing it to the parser (which caps characters). */
const MAX_FILE_BYTES = MAX_INPUT_CHARS * 2;

/**
 * Side drawer (full screen on mobile) to paste or upload JSON.
 * Everything runs in the browser; nothing is uploaded anywhere.
 * Errors stay inside the drawer and the current page is left untouched.
 */
export function DataSourceDrawer({ open, onClose, onLoad, onReset }: DrawerProps) {
  const ids = useId();
  const [text, setText] = useState('');
  const [name, setName] = useState('Pasted JSON');
  const [error, setError] = useState<InputError | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  // Focus management, Escape to close, background scroll lock.
  useEffect(() => {
    if (!open) return;
    returnFocus.current = document.activeElement as HTMLElement | null;
    textareaRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab' && panelRef.current) {
        const focusables = panelRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), textarea, input, summary, [href]',
        );
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      returnFocus.current?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  const load = () => {
    const r = onLoad(text, name);
    if (r.ok) {
      setError(null);
      onClose();
    } else {
      setError(r.error);
    }
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setError({
        code: 'INPUT_TOO_LARGE',
        title: 'This file is too large',
        message: `“${file.name}” is ${(file.size / 1_000_000).toFixed(1)} MB. We can read files up to about 1 MB.`,
        hint: 'Try a file with a single company’s filings.',
        path: null,
        line: null,
        column: null,
        detail: null,
      });
      return;
    }
    const contents = await file.text();
    setText(contents);
    setName(file.name);
    // An empty file would otherwise look as if nothing happened, so say so straight away.
    setError(
      contents.trim()
        ? null
        : {
            code: 'EMPTY_INPUT',
            title: 'This file is empty',
            message: `“${file.name}” has nothing in it.`,
            hint: 'Choose a file that contains the company’s filings, or paste them above.',
            path: null,
            line: null,
            column: null,
            detail: null,
          },
    );
  };

  return (
    <div className="fixed inset-0 z-50" role="presentation">
      <div className="absolute inset-0 bg-slate-900/40" onClick={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${ids}-title`}
        aria-describedby={`${ids}-desc`}
        className="absolute inset-y-0 right-0 flex w-full flex-col bg-white shadow-xl sm:max-w-lg"
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <h2 id={`${ids}-title`} className="text-base font-semibold text-slate-900">
              Try your own data
            </h2>
            <p id={`${ids}-desc`} className="mt-1 text-sm text-slate-500">
              Paste or upload JSON shaped like the sample. It's read in your browser and never uploaded.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="-mr-1 rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close"
          >
            <CloseIcon className="size-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">Quick tests</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setText(p.text);
                  setName(p.label);
                  setError(null);
                }}
                className="rounded-full border border-slate-300 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="mt-5 flex items-center justify-between gap-3">
            <label htmlFor={`${ids}-text`} className="text-sm font-medium text-slate-900">
              JSON
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-medium text-blue-700 hover:underline focus-within:outline-2 focus-within:outline-blue-600">
              <FileIcon className="size-4" />
              Choose a file…
              <input type="file" accept=".json,application/json" onChange={onFile} className="sr-only" />
            </label>
          </div>
          <textarea
            id={`${ids}-text`}
            ref={textareaRef}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setName('Pasted JSON');
            }}
            spellCheck={false}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${ids}-error` : undefined}
            placeholder={'{\n  "company": "…",\n  "filings": [ … ]\n}'}
            className="mt-2 h-72 w-full resize-y rounded-lg border border-slate-300 bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none sm:h-80"
          />

          {error && (
            <div id={`${ids}-error`} role="alert" className="mt-3 rounded-lg border border-rose-200 bg-conflict-soft p-3 text-sm text-rose-900">
              <p className="flex items-center gap-2 font-semibold">
                <AlertIcon className="size-4 shrink-0 text-conflict" />
                {error.title}
              </p>
              <p className="mt-1">{error.message}</p>
              {error.hint && <p className="mt-1 text-rose-800">{error.hint}</p>}
              {error.detail && (
                <details className="mt-2 text-xs text-rose-800">
                  <summary className="cursor-pointer font-medium">Technical details</summary>
                  <p className="mt-1 font-mono break-all">{error.detail}</p>
                </details>
              )}
              <p className="mt-2 text-xs text-rose-800">The page still shows the previous data.</p>
            </div>
          )}
        </div>

        <div className="flex flex-col-reverse gap-2 border-t border-slate-200 px-5 py-4 sm:flex-row sm:justify-between">
          <button
            type="button"
            onClick={() => {
              onReset();
              setError(null);
              onClose();
            }}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Reset to sample
          </button>
          <button
            type="button"
            onClick={load}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            Load data
          </button>
        </div>
      </div>
    </div>
  );
}
