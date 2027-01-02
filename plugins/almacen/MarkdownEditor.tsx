import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Markdown } from "tiptap-markdown";
import { useI18n } from "@sefer/plugin-sdk";
import {
  composeMarkdown,
  highlightMarkdownLines,
  lineIndexAtOffset,
  mapOffsetBetweenLengths,
  normalizeMarkdownMode,
  splitFrontmatter,
  type AlmacenMarkdownMode,
  type MarkdownTokenKind,
} from "./markdownModes";

export type { AlmacenMarkdownMode } from "./markdownModes";

interface MarkdownEditorProps {
  /** Cuerpo Markdown (sin frontmatter) en los modos WYSIWYG/Live. */
  value: string;
  /** Bloque YAML completo, conservado tal cual en los tres modos. */
  frontmatter?: string;
  onChange: (markdown: string) => void;
  /** Se llama cuando el frontmatter cambia editando en Live o Código fuente. */
  onFrontmatterChange?: (frontmatter: string) => void;
  /** Tamaño de letra en píxeles (configurable desde Plugins). */
  fontSize?: number;
  mode?: AlmacenMarkdownMode;
}

function sharedTextStyle(fontSize: number): CSSProperties {
  return {
    fontFamily:
      'ui-monospace, "SFMono-Regular", Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
    fontSize: `${fontSize}px`,
    lineHeight: 1.65,
    letterSpacing: 0,
    tabSize: 4,
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
    wordBreak: "break-word",
    margin: 0,
  };
}

const TOKEN_CLASS: Record<MarkdownTokenKind, string> = {
  plain: "text-ink",
  mark: "text-mute",
  heading: "text-accent-600 dark:text-accent-400 font-semibold",
  bold: "font-semibold text-ink",
  italic: "italic text-ink",
  strike: "line-through text-dim",
  code: "text-emerald-600 dark:text-emerald-400",
  fence: "text-mute",
  quote: "italic text-dim",
  link: "text-accent-600 dark:text-accent-400 underline",
  url: "text-mute",
  list: "text-accent-600 dark:text-accent-400",
  yamlKey: "text-accent-600 dark:text-accent-400",
  yaml: "text-dim",
};

function tokenClass(kind: MarkdownTokenKind, activeLine: boolean): string {
  if (kind === "mark") return activeLine ? "text-mute" : "text-mute/40";
  return TOKEN_CLASS[kind];
}

function getMarkdown(editor: NonNullable<ReturnType<typeof useEditor>>): string {
  const storage = editor.storage as unknown as {
    markdown?: { getMarkdown?: () => string };
  };
  return storage.markdown?.getMarkdown?.() ?? editor.getText();
}

function docText(editor: NonNullable<ReturnType<typeof useEditor>>): string {
  try {
    const doc = editor.state.doc;
    return doc.textBetween(0, doc.content.size, "\n", "\n");
  } catch {
    return "";
  }
}

function textOffsetToPmPos(
  editor: NonNullable<ReturnType<typeof useEditor>>,
  target: number,
): number {
  const doc = editor.state.doc;
  try {
    let lo = 0;
    let hi = doc.content.size;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      const len = doc.textBetween(0, mid, "\n", "\n").length;
      if (len < target) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  } catch {
    return 0;
  }
}

/**
 * Editor Markdown de Almacén con tres modos (ROADMAP §5):
 * - `wysiwyg`: TipTap (ProseMirror), serializado a Markdown.
 * - `live`: Markdown con formato en vivo sobre un textarea invisible y un
 *   overlay resaltado; las marcas se atenúan fuera de la línea activa.
 * - `source`: Markdown plano con el frontmatter incluido.
 *
 * En `live` y `source` se reutiliza el mismo `<textarea>` montado para
 * conservar cursor, selección, scroll e historial de deshacer nativo. TipTap
 * permanece montado (oculto) para no perder su estado ni su historial.
 */
export default function MarkdownEditor({
  value,
  frontmatter = "",
  onChange,
  onFrontmatterChange,
  fontSize = 15,
  mode = "wysiwyg",
}: MarkdownEditorProps) {
  const { t } = useI18n();
  const effectiveMode = normalizeMarkdownMode(mode);
  const composed = composeMarkdown(frontmatter, value);
  const [rawDraft, setRawDraft] = useState(composed);
  const [activeLine, setActiveLine] = useState(0);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const overlayRef = useRef<HTMLPreElement | null>(null);
  const wysiwygScrollRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef({ wysiwygTop: 0, wysiwygLeft: 0 });
  const previousModeRef = useRef<AlmacenMarkdownMode>(effectiveMode);

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onFrontmatterChangeRef = useRef(onFrontmatterChange);
  onFrontmatterChangeRef.current = onFrontmatterChange;
  const frontmatterRef = useRef(frontmatter);
  frontmatterRef.current = frontmatter;
  const valueRef = useRef(value);
  valueRef.current = value;
  const rawDraftRef = useRef(rawDraft);
  rawDraftRef.current = rawDraft;
  const lastEmittedRef = useRef<string | null>(null);

  // Mantener el borrador crudo sincronizado con el contenido del padre. La
  // identidad compose(split(x)) === x evita saltos de cursor al editar.
  useEffect(() => {
    setRawDraft((prev) => (prev === composed ? prev : composed));
  }, [composed]);

  const editor = useEditor({
    extensions: [
      StarterKit,
      Markdown.configure({
        html: false,
        tightLists: true,
        breaks: false,
        linkify: true,
        transformPastedText: true,
        transformCopiedText: true,
      }),
    ],
    content: value,
    onUpdate: ({ editor: ed }) => {
      const markdown = getMarkdown(ed);
      lastEmittedRef.current = markdown;
      onChangeRef.current(markdown);
    },
    editorProps: {
      attributes: {
        class: [
          "tiptap min-h-[50vh] focus:outline-none text-ink leading-relaxed",
          "[&_h1]:text-3xl [&_h1]:font-bold [&_h1]:mt-6 [&_h1]:mb-3",
          "[&_h2]:text-2xl [&_h2]:font-semibold [&_h2]:mt-5 [&_h2]:mb-2",
          "[&_h3]:text-xl [&_h3]:font-semibold [&_h3]:mt-4 [&_h3]:mb-2",
          "[&_p]:my-2 [&_p]:min-h-[1.25rem]",
          "[&_strong]:font-semibold [&_em]:italic [&_s]:line-through",
          "[&_ul]:list-disc [&_ul]:pl-6 [&_ul]:my-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_ol]:my-2 [&_li]:my-0.5",
          "[&_blockquote]:border-l-2 [&_blockquote]:border-accent-500/60 [&_blockquote]:pl-3 [&_blockquote]:text-dim [&_blockquote]:my-3",
          "[&_code]:px-1 [&_code]:py-0.5 [&_code]:rounded [&_code]:bg-elevated [&_code]:text-[13px] [&_code]:font-mono",
          "[&_pre]:bg-elevated [&_pre]:border [&_pre]:border-line [&_pre]:rounded-lg [&_pre]:p-3 [&_pre]:my-3 [&_pre]:overflow-x-auto [&_pre_code]:bg-transparent [&_pre_code]:p-0",
          "[&_a]:text-accent-600 dark:[&_a]:text-accent-400 [&_a]:underline",
          "[&_hr]:border-line [&_hr]:my-5",
        ].join(" "),
      },
    },
  });

  // Sincronizar cambios externos (lectura del disco) sin llamar a onChange.
  // Solo se refresca TipTap mientras está visible: en Live/Código se edita el
  // textarea y TipTap se actualiza al volver a WYSIWYG.
  useEffect(() => {
    if (!editor || effectiveMode !== "wysiwyg") return;
    if (value === lastEmittedRef.current) return;
    const current = getMarkdown(editor);
    if (current === value) {
      lastEmittedRef.current = value;
      return;
    }
    editor.commands.setContent(value, { emitUpdate: false });
    lastEmittedRef.current = value;
  }, [editor, value, effectiveMode]);

  const syncOverlayScroll = () => {
    const ta = textareaRef.current;
    const ov = overlayRef.current;
    if (!ta || !ov) return;
    ov.scrollTop = ta.scrollTop;
    ov.scrollLeft = ta.scrollLeft;
  };

  useLayoutEffect(() => {
    syncOverlayScroll();
  }, [rawDraft, effectiveMode]);

  // Al cambiar de modo, mapear el cursor entre TipTap y el textarea y devolver
  // el foco al editor recién mostrado.
  useEffect(() => {
    const prev = previousModeRef.current;
    if (prev === effectiveMode) return;
    previousModeRef.current = effectiveMode;
    const raf = window.requestAnimationFrame(() => {
      if (effectiveMode === "wysiwyg") {
        const ed = editor;
        const ta = textareaRef.current;
        if (!ed) return;
        const raw = rawDraftRef.current;
        const body = valueRef.current;
        let bodyOff = 0;
        if (ta) {
          const fmLen = splitFrontmatter(raw).frontmatter.length;
          bodyOff = Math.max(0, Math.min(body.length, ta.selectionStart - fmLen));
        }
        const total = docText(ed).length;
        const target = mapOffsetBetweenLengths(bodyOff, body.length, total);
        const pos = textOffsetToPmPos(ed, target);
        ed.commands.setTextSelection(pos);
        ed.commands.focus(pos);
        const sc = wysiwygScrollRef.current;
        if (sc) sc.scrollTop = scrollRef.current.wysiwygTop;
      } else {
        const ta = textareaRef.current;
        if (!ta) return;
        if (prev === "wysiwyg" && editor) {
          const raw = rawDraftRef.current;
          const body = valueRef.current;
          const fmLen = splitFrontmatter(raw).frontmatter.length;
          const selection = docText(editor);
          let before = 0;
          try {
            before = editor.state.doc.textBetween(
              0,
              editor.state.selection.from,
              "\n",
              "\n",
            ).length;
          } catch {
            before = 0;
          }
          const bodyOff = mapOffsetBetweenLengths(
            before,
            selection.length,
            body.length,
          );
          const rawOff = Math.max(
            0,
            Math.min(raw.length, fmLen + Math.max(0, Math.min(body.length, bodyOff))),
          );
          ta.setSelectionRange(rawOff, rawOff);
        }
        ta.focus();
        setActiveLine(lineIndexAtOffset(ta.value, ta.selectionStart));
        syncOverlayScroll();
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [effectiveMode, editor]);

  const updateActiveLine = (ta: HTMLTextAreaElement) => {
    setActiveLine(lineIndexAtOffset(ta.value, ta.selectionStart));
  };

  const handleRawChange = (nextRaw: string) => {
    setRawDraft(nextRaw);
    const parts = splitFrontmatter(nextRaw);
    if (parts.frontmatter !== frontmatterRef.current) {
      onFrontmatterChangeRef.current?.(parts.frontmatter);
    }
    if (parts.body !== valueRef.current) {
      onChangeRef.current(parts.body);
    }
  };

  const lines = highlightMarkdownLines(rawDraft);
  const textStyle = sharedTextStyle(fontSize);
  const showOverlay = effectiveMode === "live";

  return (
    <div className="h-full min-h-0 flex flex-col overflow-hidden">
      <div
        ref={wysiwygScrollRef}
        className={effectiveMode === "wysiwyg" ? "h-full min-h-0 overflow-y-auto" : "hidden"}
        onScroll={(e) => {
          scrollRef.current.wysiwygTop = e.currentTarget.scrollTop;
          scrollRef.current.wysiwygLeft = e.currentTarget.scrollLeft;
        }}
      >
        <div
          className="px-6 py-5 max-w-3xl mx-auto"
          style={{ fontSize: `${fontSize}px` }}
        >
          <EditorContent editor={editor} />
        </div>
      </div>

      <div
        className={
          effectiveMode === "wysiwyg"
            ? "hidden"
            : "flex-1 min-h-0 min-w-0 px-4 py-4 md:px-6 md:py-5"
        }
      >
        <div className="relative h-full max-w-4xl mx-auto">
          {showOverlay && (
            <pre
              ref={overlayRef}
              aria-hidden="true"
              className="pointer-events-none select-none absolute inset-0 overflow-hidden m-0 p-4 rounded-lg border border-transparent"
              style={textStyle}
            >
              {lines.map((tokens, lineIdx) => (
                <Fragment key={lineIdx}>
                  {tokens.map((token, tokenIdx) => (
                    <span
                      key={tokenIdx}
                      className={tokenClass(token.kind, lineIdx === activeLine)}
                    >
                      {token.text}
                    </span>
                  ))}
                  {lineIdx < lines.length - 1 ? "\n" : null}
                </Fragment>
              ))}
              {(rawDraft.length === 0 || rawDraft.endsWith("\n")) && "\u200b"}
            </pre>
          )}
          <textarea
            ref={textareaRef}
            value={rawDraft}
            onChange={(e) => {
              handleRawChange(e.target.value);
              updateActiveLine(e.currentTarget);
            }}
            onSelect={(e) => updateActiveLine(e.currentTarget)}
            onClick={(e) => updateActiveLine(e.currentTarget)}
            onKeyUp={(e) => updateActiveLine(e.currentTarget)}
            onScroll={() => {
              syncOverlayScroll();
            }}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            wrap="soft"
            aria-label={t("almacen.editorAria")}
            className={`block w-full h-full resize-none m-0 p-4 rounded-lg border focus:outline-none focus:ring-1 focus:ring-accent-500 ${
              showOverlay
                ? "bg-transparent text-transparent caret-accent-500 border-line selection:bg-accent-500/25"
                : "bg-surface text-ink border-line"
            }`}
            style={textStyle}
          />
        </div>
      </div>
    </div>
  );
}
