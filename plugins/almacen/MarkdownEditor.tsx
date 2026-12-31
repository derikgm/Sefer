import { useEffect, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Markdown } from "tiptap-markdown";
import { renderMarkdownPreview } from "./markdownPreview";

export type AlmacenMarkdownMode = "wysiwyg" | "split" | "source";

interface MarkdownEditorProps {
  /** Contenido Markdown inicial (sin frontmatter). */
  value: string;
  onChange: (markdown: string) => void;
  /** Tamaño de letra en píxeles (configurable desde Plugins). */
  fontSize?: number;
  mode?: AlmacenMarkdownMode;
}

/**
 * Editor Markdown WYSIWYG basado en TipTap (ProseMirror). El contenido se
 * edita con formato enriquecido y se serializa a Markdown plano.
 */
export default function MarkdownEditor({
  value,
  onChange,
  fontSize = 15,
  mode = "wysiwyg",
}: MarkdownEditorProps) {
  const [sourceDraft, setSourceDraft] = useState(value);

  useEffect(() => {
    setSourceDraft(value);
  }, [value]);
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
      const storage = ed.storage as unknown as {
        markdown?: { getMarkdown?: () => string };
      };
      onChange(storage.markdown?.getMarkdown?.() ?? ed.getText());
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

  // Sincronizar cambios externos (lectura del disco) sin perder el foco.
  useEffect(() => {
    if (!editor || mode === "source") return;
    const storage = editor.storage as unknown as {
      markdown?: { getMarkdown?: () => string };
    };
    const current = storage.markdown?.getMarkdown?.() ?? "";
    if (current.trim() === value.trim()) return;
    editor.commands.setContent(value, { emitUpdate: false });
  }, [editor, value, mode]);

  if (mode === "source") {
    return (
      <div className="px-6 py-5 max-w-4xl mx-auto h-full" style={{ fontSize: `${fontSize}px` }}>
        <textarea
          value={sourceDraft}
          onChange={(e) => {
            setSourceDraft(e.target.value);
            onChange(e.target.value);
          }}
          spellCheck={false}
          className="w-full min-h-[60vh] h-full resize-y rounded-lg border border-line bg-base text-ink p-4 font-mono text-sm leading-relaxed focus:outline-none focus:ring-1 focus:ring-accent-500"
          aria-label="Markdown source"
        />
      </div>
    );
  }

  if (mode === "split") {
    return (
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 px-6 py-5 max-w-6xl mx-auto" style={{ fontSize: `${fontSize}px` }}>
        <div className="min-w-0 border border-line rounded-lg bg-surface p-4">
          <EditorContent editor={editor} />
        </div>
        <div className="min-w-0 border border-line rounded-lg bg-surface p-4 overflow-auto">
          <div className="text-[11px] uppercase tracking-wide text-mute mb-3">Preview</div>
          <div
            className="almacen-markdown-preview prose-like text-ink text-sm leading-relaxed [&_h1]:text-2xl [&_h1]:font-bold [&_h2]:text-xl [&_h2]:font-semibold [&_p]:my-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_blockquote]:border-l-2 [&_blockquote]:border-accent-500/60 [&_blockquote]:pl-3 [&_code]:bg-elevated [&_code]:px-1 [&_code]:rounded [&_pre]:bg-elevated [&_pre]:p-3 [&_pre]:rounded-lg [&_a]:text-accent-600 dark:[&_a]:text-accent-400 [&_a]:underline"
            dangerouslySetInnerHTML={{ __html: renderMarkdownPreview(value) }}
          />
        </div>
      </div>
    );
  }

  return (
    <div
      className="px-6 py-5 max-w-3xl mx-auto"
      style={{ fontSize: `${fontSize}px` }}
    >
      <EditorContent editor={editor} />
    </div>
  );
}
