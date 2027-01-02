/**
 * Lógica pura de los modos Markdown de Almacén (ROADMAP §5).
 *
 * Sin dependencias de React ni del DOM para poder probarla con Vitest.
 */

export type AlmacenMarkdownMode = "wysiwyg" | "live" | "source";

export const ALMACEN_MARKDOWN_MODES: readonly AlmacenMarkdownMode[] = [
  "wysiwyg",
  "live",
  "source",
];

/** Normaliza valores persistidos (incluye el antiguo id "split" -> "live"). */
export function normalizeMarkdownMode(value: unknown): AlmacenMarkdownMode {
  if (value === "live" || value === "source") return value;
  if (value === "split") return "live";
  return "wysiwyg";
}

export interface SplitMarkdown {
  /**
   * Bloque YAML completo (de `---` inicial a `---` de cierre, incluyendo el
   * salto de línea tras el cierre si lo había). Vacío si no hay frontmatter.
   */
  frontmatter: string;
  /** Resto del archivo. */
  body: string;
}

const FRONTMATTER_RE = /^---[ \t]*\r?\n(?:[\s\S]*?\r?\n)?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;

/**
 * Separa frontmatter y cuerpo de forma que `composeMarkdown` reproduce el
 * archivo original carácter a carácter.
 */
export function splitFrontmatter(raw: string): SplitMarkdown {
  const match = raw.match(FRONTMATTER_RE);
  if (!match) return { frontmatter: "", body: raw };
  return {
    frontmatter: match[0],
    body: raw.slice(match[0].length),
  };
}

/** Recompone frontmatter y cuerpo sin alterar el frontmatter original. */
export function composeMarkdown(frontmatter: string, body: string): string {
  if (!frontmatter) return body;
  if (body.length > 0 && !frontmatter.endsWith("\n") && !body.startsWith("\n")) {
    return `${frontmatter}\n${body}`;
  }
  return frontmatter + body;
}

/** Línea (base 0) donde cae el desplazamiento de cursor indicado. */
export function lineIndexAtOffset(text: string, offset: number): number {
  const end = Math.max(0, Math.min(offset, text.length));
  let line = 0;
  for (let i = 0; i < end; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

/** Escala proporcionalmente un desplazamiento entre dos longitudes. */
export function mapOffsetBetweenLengths(
  offset: number,
  fromLength: number,
  toLength: number,
): number {
  if (fromLength <= 0 || toLength <= 0) return 0;
  const clamped = Math.max(0, Math.min(offset, fromLength));
  return Math.max(
    0,
    Math.min(toLength, Math.round((clamped / fromLength) * toLength)),
  );
}

export type MarkdownTokenKind =
  | "plain"
  | "mark"
  | "heading"
  | "bold"
  | "italic"
  | "strike"
  | "code"
  | "fence"
  | "quote"
  | "link"
  | "url"
  | "list"
  | "yamlKey"
  | "yaml";

export interface MarkdownToken {
  text: string;
  kind: MarkdownTokenKind;
}

function tok(text: string, kind: MarkdownTokenKind): MarkdownToken {
  return { text, kind };
}

const LINK_RE = /^\[([^\]\n]*)\]\(([^()\n]*(?:\([^()]*\)[^()\n]*)*)\)/;

function inlineTokens(text: string, baseKind: MarkdownTokenKind): MarkdownToken[] {
  const out: MarkdownToken[] = [];
  let plainStart = 0;
  let i = 0;

  const flush = (to: number) => {
    if (to > plainStart) out.push(tok(text.slice(plainStart, to), baseKind));
  };

  while (i < text.length) {
    const ch = text[i];

    if (ch === "`") {
      let run = 1;
      while (i + run < text.length && text[i + run] === "`") run++;
      const delim = text.slice(i, i + run);
      const close = text.indexOf(delim, i + run);
      if (close > i + run) {
        flush(i);
        out.push(tok(text.slice(i, i + run), "mark"));
        out.push(tok(text.slice(i + run, close), "code"));
        out.push(tok(text.slice(close, close + run), "mark"));
        i = close + run;
        plainStart = i;
        continue;
      }
      i += run;
      continue;
    }

    const two = text.slice(i, i + 2);
    if (two === "**" || two === "__" || two === "~~") {
      if (
        two === "__" &&
        i > 0 &&
        /[A-Za-z0-9]/.test(text[i - 1]!)
      ) {
        i += 2;
        continue;
      }
      const close = text.indexOf(two, i + 2);
      if (close > i + 2 && !/\s/.test(text[i + 2]!)) {
        flush(i);
        out.push(tok(text.slice(i, i + 2), "mark"));
        const innerKind: MarkdownTokenKind =
          two === "~~" ? "strike" : "bold";
        out.push(tok(text.slice(i + 2, close), innerKind));
        out.push(tok(text.slice(close, close + 2), "mark"));
        i = close + 2;
        plainStart = i;
        continue;
      }
      i += 2;
      continue;
    }

    if (ch === "*" || ch === "_") {
      if (text[i + 1] === ch) {
        i += 2;
        continue;
      }
      if (ch === "_" && i > 0 && /[A-Za-z0-9]/.test(text[i - 1]!)) {
        i++;
        continue;
      }
      if (i + 1 >= text.length || /\s/.test(text[i + 1]!)) {
        i++;
        continue;
      }
      let close = text.indexOf(ch, i + 1);
      while (close !== -1) {
        const before = text[close - 1]!;
        const after = text[close + 1] ?? "";
        if (
          before !== "\\" &&
          !/\s/.test(before) &&
          text[close - 2] !== ch &&
          !(ch === "_" && /[A-Za-z0-9]/.test(after))
        ) {
          break;
        }
        close = text.indexOf(ch, close + 1);
      }
      if (close > i + 1) {
        flush(i);
        out.push(tok(ch, "mark"));
        out.push(tok(text.slice(i + 1, close), "italic"));
        out.push(tok(ch, "mark"));
        i = close + 1;
        plainStart = i;
        continue;
      }
      i++;
      continue;
    }

    if (ch === "[") {
      const m = LINK_RE.exec(text.slice(i));
      if (m) {
        const full = m[0];
        const label = m[1]!;
        const url = m[2]!;
        const labelStart = i + 1;
        const labelEnd = labelStart + label.length;
        const urlStart = labelEnd + 2;
        const urlEnd = urlStart + url.length;
        flush(i);
        out.push(tok(text.slice(i, labelStart), "mark"));
        out.push(tok(text.slice(labelStart, labelEnd), "link"));
        out.push(tok(text.slice(labelEnd, urlStart), "mark"));
        out.push(tok(text.slice(urlStart, urlEnd), "url"));
        out.push(tok(text.slice(urlEnd, i + full.length), "mark"));
        i += full.length;
        plainStart = i;
        continue;
      }
    }

    i++;
  }

  flush(text.length);
  return out;
}

interface HighlightState {
  inFrontmatter: boolean;
  inFence: boolean;
  fenceChar: string;
  fenceLen: number;
}

function highlightLineContent(
  content: string,
  state: HighlightState,
  lineIndex: number,
): MarkdownToken[] {
  if (state.inFrontmatter) {
    if (/^(?:---|\.\.\.)[ \t]*$/.test(content)) {
      state.inFrontmatter = false;
      return [tok(content, "mark")];
    }
    const m = /^(\s*)([^:\s#][^:]*)(:)(.*)$/.exec(content);
    if (m) {
      const [, ws, key, colon, rest] = m;
      return [
        tok(ws!, "yaml"),
        tok(key!, "yamlKey"),
        tok(colon!, "mark"),
        tok(rest!, "yaml"),
      ];
    }
    return [tok(content, "yaml")];
  }

  if (lineIndex === 0 && /^---[ \t]*$/.test(content)) {
    state.inFrontmatter = true;
    return [tok(content, "mark")];
  }

  if (state.inFence) {
    const trimmed = content.trim();
    const closeRe = new RegExp(`^\\${state.fenceChar}{${state.fenceLen},}$`);
    if (closeRe.test(trimmed)) {
      state.inFence = false;
      return [tok(content, "mark")];
    }
    return [tok(content, "code")];
  }

  const fence = /^(\s*)(`{3,}|~{3,})(.*)$/.exec(content);
  if (fence) {
    const [, indent, marker, info] = fence;
    if (!(marker![0] === "`" && info!.includes("`"))) {
      state.inFence = true;
      state.fenceChar = marker![0]!;
      state.fenceLen = marker!.length;
      return [
        tok(indent!, "plain"),
        tok(marker!, "mark"),
        tok(info!, "fence"),
      ];
    }
  }

  const heading = /^(#{1,6})([ \t]+)(.*)$/.exec(content);
  if (heading) {
    const [, marks, space, rest] = heading;
    return [
      tok(marks!, "mark"),
      tok(space!, "plain"),
      ...inlineTokens(rest!, "heading"),
    ];
  }

  const hr = /^(\s*)((?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/.exec(content);
  if (hr) {
    return [tok(content, "mark")];
  }

  const quote = /^(\s*)(>+)([ \t]?)(.*)$/.exec(content);
  if (quote) {
    const [, indent, marks, space, rest] = quote;
    return [
      tok(indent!, "plain"),
      tok(marks!, "mark"),
      tok(space!, "plain"),
      ...inlineTokens(rest!, "quote"),
    ];
  }

  const list = /^(\s*)([-*+]|\d+\.)([ \t]+)(.*)$/.exec(content);
  if (list) {
    const [, indent, marker, space, rest] = list;
    const out: MarkdownToken[] = [
      tok(indent!, "plain"),
      tok(marker!, "list"),
      tok(space!, "plain"),
    ];
    const task = /^(\[[ xX]\])([ \t]+)(.*)$/.exec(rest!);
    if (task) {
      out.push(tok(task[1]!, "code"));
      out.push(tok(task[2]!, "plain"));
      out.push(...inlineTokens(task[3]!, "plain"));
    } else {
      out.push(...inlineTokens(rest!, "plain"));
    }
    return out;
  }

  return inlineTokens(content, "plain");
}

/**
 * Resalta el Markdown línea a línea para la vista «Live».
 *
 * Invariante: concatenando los textos de los tokens de cada línea separados por
 * `\n` se obtiene exactamente `source`. Así el cursor del `<textarea>` siempre
 * coincide píxel a píxel con el texto del overlay.
 */
export function highlightMarkdownLines(source: string): MarkdownToken[][] {
  const state: HighlightState = {
    inFrontmatter: false,
    inFence: false,
    fenceChar: "`",
    fenceLen: 3,
  };
  const lines = source.split("\n");
  return lines.map((line, index) => {
    const hasCR = line.endsWith("\r");
    const content = hasCR ? line.slice(0, -1) : line;
    const tokens = highlightLineContent(content, state, index);
    if (hasCR) tokens.push(tok("\r", "plain"));
    if (tokens.length === 0) return [tok("", "plain")];
    return tokens;
  });
}
