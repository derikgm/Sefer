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
