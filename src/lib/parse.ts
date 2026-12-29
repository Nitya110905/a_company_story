import type { InputError, InputErrorCode } from './types';

/** 1 MB of text is far more than any company's filings; beyond it we refuse politely. */
export const MAX_INPUT_CHARS = 1_000_000;

export type ParseResult = { ok: true; data: unknown } | { ok: false; error: InputError };

export function inputError(
  code: InputErrorCode,
  title: string,
  message: string,
  extra: Partial<Omit<InputError, 'code' | 'title' | 'message'>> = {},
): InputError {
  return { code, title, message, hint: null, path: null, line: null, column: null, detail: null, ...extra };
}

/** 1-based line and column for a 0-based character offset. */
export function lineColumnAt(text: string, offset: number): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(offset, text.length));
  let line = 1;
  let lastBreak = -1;
  for (let i = 0; i < clamped; i++) {
    if (text.charCodeAt(i) === 10) {
      line++;
      lastBreak = i;
    }
  }
  return { line, column: clamped - lastBreak };
}

/**
 * Finds where JSON.parse failed. JavaScript engines word this differently
 * ("at position 7 (line 1 column 8)", "Unexpected end of JSON input", …), so we
 * use whatever the message gives and fall back to the end of the text.
 */
function locateJsonError(message: string, text: string): { line: number; column: number } | null {
  const lc = /line (\d+) column (\d+)/i.exec(message);
  if (lc) return { line: Number(lc[1]), column: Number(lc[2]) };
  const pos = /position (\d+)/i.exec(message);
  if (pos) return lineColumnAt(text, Number(pos[1]));
  if (/end of (JSON )?input|unterminated|unexpected end/i.test(message)) return lineColumnAt(text, text.trimEnd().length);
  return null;
}

/**
 * Turns user-supplied text into a JSON value. Never throws.
 * Strips a leading byte-order mark, which some editors add when saving.
 */
export function safeParse(input: unknown): ParseResult {
  if (typeof input !== 'string') {
    return {
      ok: false,
      error: inputError('EMPTY_INPUT', 'Nothing to read', 'Paste some JSON or choose a file to begin.'),
    };
  }

  const text = input.replace(/^\uFEFF/, '');
  if (text.trim() === '') {
    return {
      ok: false,
      error: inputError('EMPTY_INPUT', 'Nothing to read', 'Paste some JSON or choose a file to begin.'),
    };
  }

  if (text.length > MAX_INPUT_CHARS) {
    return {
      ok: false,
      error: inputError(
        'INPUT_TOO_LARGE',
        'This file is too large',
        `We can read up to ${(MAX_INPUT_CHARS / 1_000_000).toString()} MB of text. This input is about ${(text.length / 1_000_000).toFixed(1)} MB.`,
        { hint: 'Try a file with a single company’s filings.' },
      ),
    };
  }

  try {
    return { ok: true, data: JSON.parse(text) as unknown };
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    const at = locateJsonError(detail, text);
    return {
      ok: false,
      error: inputError(
        'INVALID_JSON',
        "This isn't valid JSON",
        at
          ? `We couldn't read the data. The problem is around line ${at.line}, column ${at.column}.`
          : "We couldn't read the data.",
        {
          hint: 'Check for a missing comma, quote or bracket, or a comma after the last item in a list.',
          line: at?.line ?? null,
          column: at?.column ?? null,
          detail,
        },
      ),
    };
  }
}
