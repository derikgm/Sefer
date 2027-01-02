export type TextTransform = (
  value: string,
  start: number,
  end: number,
) => { value: string; start: number; end: number };

export const BLOCK_PREFIX = /^(?:#{1,6}\s+|>\s?|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+\.\s+)/;

export function wrapSelection(before: string, after: string, placeholder: string): TextTransform {
  return (value, start, end) => {
    const selected = value.slice(start, end);
    const inner = selected || placeholder;
    const next = value.slice(0, start) + before + inner + after + value.slice(end);
    const selStart = start + before.length;
    return { value: next, start: selStart, end: selStart + inner.length };
  };
}

export function transformCodeBlock(): TextTransform {
  return (value, start, end) => {
    const selected = value.slice(start, end);
    const inner = selected || "";
    const next = `${value.slice(0, start)}\`\`\`\n${inner}\n\`\`\`${value.slice(end)}`;
    if (selected) {
      const selStart = start + 4;
      return { value: next, start: selStart, end: selStart + inner.length };
    }
    const caret = start + 4;
    return { value: next, start: caret, end: caret };
  };
}

export function transformLink(placeholder: string): TextTransform {
  return (value, start, end) => {
    const selected = value.slice(start, end);
    const label = selected || placeholder;
    const url = "https://";
    const next = `${value.slice(0, start)}[${label}](${url})${value.slice(end)}`;
    const urlStart = start + label.length + 3;
    return { value: next, start: urlStart, end: urlStart + url.length };
  };
}

export function transformDivider(): TextTransform {
  return (value, start, end) => {
    const before = value.slice(0, start);
    const insert = before.length === 0 || before.endsWith("\n") ? "---\n\n" : "\n\n---\n\n";
    const next = before + insert + value.slice(end);
    const caret = start + insert.length;
    return { value: next, start: caret, end: caret };
  };
}

export type LineKind = "heading" | "quote" | "bullet" | "numbered" | "task";

export function transformLines(kind: LineKind, level = 1): TextTransform {
  const test: RegExp = {
    heading: /^#{1,6}\s+/,
    quote: /^>\s?/,
    bullet: /^[-*+]\s+(?!\[[ xX]\]\s+)/,
    numbered: /^\d+\.\s+/,
    task: /^[-*+]\s+\[[ xX]\]\s+/,
  }[kind];
  const prefixFor = (index: number) =>
    kind === "heading"
      ? `${"#".repeat(level)} `
      : kind === "quote"
        ? "> "
        : kind === "bullet"
          ? "- "
          : kind === "task"
            ? "- [ ] "
            : `${index + 1}. `;
  return (value, start, end) => {
    const lineStart = start === 0 ? 0 : value.lastIndexOf("\n", start - 1) + 1;
    let lineEnd = value.indexOf("\n", end);
    if (lineEnd === -1) lineEnd = value.length;
    const block = value.slice(lineStart, lineEnd);
    const lines = block.split("\n");
    const allMatch = lines.every((line) => test.test(line));
    const nextLines = lines.map((line, index) => {
      if (lines.length > 1 && line.trim().length === 0) return line;
      if (allMatch) return line.replace(test, "");
      return prefixFor(index) + line.replace(BLOCK_PREFIX, "");
    });
    const nextBlock = nextLines.join("\n");
    const next = value.slice(0, lineStart) + nextBlock + value.slice(lineEnd);
    if (start === end) {
      const caret = lineStart + nextBlock.length;
      return { value: next, start: caret, end: caret };
    }
    return { value: next, start: lineStart, end: lineStart + nextBlock.length };
  };
}

export interface EditorSnapshot {
  body: string;
  title: string;
  tags: string[];
}

export class EditorHistory {
  past: EditorSnapshot[] = [];
  future: EditorSnapshot[] = [];
  lastAt = 0;
  lastKind = "";
  private limit: number;
  private mergeWindowMs: number;

  constructor(options?: { limit?: number; mergeWindowMs?: number }) {
    this.limit = options?.limit ?? 200;
    this.mergeWindowMs = options?.mergeWindowMs ?? 700;
  }

  reset(): void {
    this.past = [];
    this.future = [];
    this.lastKind = "";
    this.lastAt = 0;
  }

  canUndo(): boolean {
    return this.past.length > 0;
  }

  canRedo(): boolean {
    return this.future.length > 0;
  }

  push(current: EditorSnapshot, kind: string, now = performance.now()): boolean {
    if (this.lastKind === kind && now - this.lastAt < this.mergeWindowMs) {
      this.lastAt = now;
      return false;
    }
    this.past.push(cloneSnapshot(current));
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
    this.lastKind = kind;
    this.lastAt = now;
    return true;
  }

  undo(current: EditorSnapshot): EditorSnapshot | null {
    const prev = this.past.pop();
    if (!prev) return null;
    this.future.push(cloneSnapshot(current));
    this.lastKind = "";
    this.lastAt = 0;
    return cloneSnapshot(prev);
  }

  redo(current: EditorSnapshot): EditorSnapshot | null {
    const next = this.future.pop();
    if (!next) return null;
    this.past.push(cloneSnapshot(current));
    this.lastKind = "";
    this.lastAt = 0;
    return cloneSnapshot(next);
  }
}

export function cloneSnapshot(snapshot: EditorSnapshot): EditorSnapshot {
  return { body: snapshot.body, title: snapshot.title, tags: [...snapshot.tags] };
}

/**
 * Posiciones (no solapadas, sin distinguir mayúsculas) de `query` en `text`.
 * La búsqueda es literal: caracteres como `.` o `*` no son expresiones regulares.
 */
export function findMatches(text: string, query: string): number[] {
  if (!query) return [];
  const hay = text.toLowerCase();
  const needle = query.toLowerCase();
  const out: number[] = [];
  let pos = 0;
  while (pos <= hay.length - needle.length) {
    const idx = hay.indexOf(needle, pos);
    if (idx === -1) break;
    out.push(idx);
    pos = idx + needle.length;
  }
  return out;
}

/** Normaliza un índice de coincidencia para que ciclo dentro de `0..total-1`. */
export function wrapMatchIndex(index: number, total: number): number {
  if (total <= 0) return 0;
  return ((index % total) + total) % total;
}

export interface ReplaceMatchResult {
  text: string;
  /** Índice (en el nuevo listado de coincidencias) de la siguiente coincidencia. */
  nextIndex: number;
}

/**
 * Reemplaza la coincidencia indicada (con envoltura circular del índice) y
 * devuelve el texto resultante y el índice de la siguiente coincidencia a
 * seleccionar (la primera posterior al texto insertado, o la primera del todo).
 */
export function replaceMatchAt(
  text: string,
  query: string,
  replacement: string,
  index: number,
): ReplaceMatchResult | null {
  const matches = findMatches(text, query);
  if (matches.length === 0) return null;
  const start = matches[wrapMatchIndex(index, matches.length)];
  if (start === undefined) return null;
  const nextText =
    text.slice(0, start) + replacement + text.slice(start + query.length);
  const nextMatches = findMatches(nextText, query);
  if (nextMatches.length === 0) {
    return { text: nextText, nextIndex: 0 };
  }
  const searchAfter = start + replacement.length;
  const following = nextMatches.findIndex((pos) => pos >= searchAfter);
  return {
    text: nextText,
    nextIndex: following === -1 ? 0 : following,
  };
}

/** Reemplaza todas las coincidencias literales y devuelve el texto y cuántas reemplazó. */
export function replaceAllMatches(
  text: string,
  query: string,
  replacement: string,
): { text: string; count: number } {
  if (!query) return { text, count: 0 };
  const hay = text.toLowerCase();
  const needle = query.toLowerCase();
  const parts: string[] = [];
  let pos = 0;
  let count = 0;
  while (pos <= text.length) {
    const idx = hay.indexOf(needle, pos);
    if (idx === -1) {
      parts.push(text.slice(pos));
      break;
    }
    parts.push(text.slice(pos, idx), replacement);
    count += 1;
    pos = idx + needle.length;
  }
  if (count === 0) return { text, count: 0 };
  return { text: parts.join(""), count };
}
