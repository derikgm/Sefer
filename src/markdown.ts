import MarkdownIt from "markdown-it";
import taskLists from "markdown-it-task-lists";

const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true,
});

md.use(taskLists, { enabled: false, label: true });

const mdPreview = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true,
});

mdPreview.use(taskLists, { enabled: true, label: true });

export function renderMarkdown(source: string): string {
  return md.render(source);
}

export function renderMarkdownPreview(source: string): string {
  return mdPreview.render(source);
}

const TASK_LINE_RE = /^([ \t]*(?:>[ \t]*)*(?:[-*+]|\d+\.)[ \t]+)\[([ xX])\](?=[ \t]|$)/;

/**
 * Alterna la tarea número `taskIndex` (base 0, contando checklists en orden de
 * aparición) entre `[ ]` y `[x]`. Conserva el resto del texto y los saltos de
 * línea originales. Si el índice no existe, devuelve el texto sin cambios.
 */
export function toggleTaskInMarkdown(source: string, taskIndex: number): string {
  if (taskIndex < 0) return source;
  const lines = source.split("\n");
  let seen = 0;
  let fenceChar = "";
  let fenceLen = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const fence = /^[ \t]*(`{3,}|~{3,})/.exec(line);
    if (fence) {
      const marker = fence[1]!;
      if (!fenceChar) {
        fenceChar = marker[0]!;
        fenceLen = marker.length;
      } else if (marker[0] === fenceChar && marker.length >= fenceLen) {
        fenceChar = "";
        fenceLen = 0;
      }
      continue;
    }
    if (fenceChar) continue;
    const m = TASK_LINE_RE.exec(line);
    if (!m) continue;
    if (seen === taskIndex) {
      const prefix = m[1]!;
      const marker = m[2]!.toLowerCase() === "x" ? "[ ]" : "[x]";
      lines[i] = `${prefix}${marker}${line.slice(prefix.length + 3)}`;
      return lines.join("\n");
    }
    seen++;
  }
  return source;
}

