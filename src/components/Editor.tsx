import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useI18n } from "../i18n";
import { composeNote, normalizeTags, parseNote, sanitizeTag, type ParsedNote } from "../frontmatter";
import { renderMarkdownPreview, toggleTaskInMarkdown } from "../markdown";
import {
  EditorHistory,
  type TextTransform,
  findMatches as findTextMatches,
  replaceAllMatches as replaceAllTextMatches,
  replaceMatchAt,
  transformCodeBlock,
  transformDivider,
  transformLines,
  transformLink,
  wrapMatchIndex,
  wrapSelection,
} from "../editorFormat";

export interface EditorHandle {
  /** Guarda la nota y devuelve si el guardado terminó correctamente. */
  save: () => Promise<boolean>;
  /** Recarga el contenido desde disco, descartando cambios locales. */
  reload: () => Promise<void>;
}

interface EditorProps {
  filePath: string;
  fileName: string;
  vaultPath: string;
  autoSave: boolean;
  /** Solo la pestaña activa atiende Ctrl/Cmd+S y los atajos de edición. */
  active: boolean;
  tabId: string;
  onClose: () => void;
  onSaveComplete: (newPath: string, newName: string) => void;
  onDirtyChange: (dirty: boolean) => void;
  registerHandle: (tabId: string, handle: EditorHandle | null) => void;
}

function splitPath(fullPath: string): { dir: string; sep: string } {
  const sep = fullPath.includes("\\") ? "\\" : "/";
  const idx = fullPath.lastIndexOf(sep);
  return { dir: idx >= 0 ? fullPath.slice(0, idx) : "", sep };
}

function normalizeName(raw: string): string {
  const trimmed = raw.trim();
  return /\.(md|txt)$/i.test(trimmed) ? trimmed : `${trimmed}.md`;
}

function IconButton({
  title,
  onClick,
  disabled = false,
  active = false,
  children,
}: {
  title: string;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  active?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      disabled={disabled}
      className={`h-7 w-7 flex items-center justify-center rounded-md transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-accent-500 disabled:opacity-40 ${
        active
          ? "text-accent-600 dark:text-accent-400 bg-accent-500/15"
          : "text-dim hover:text-ink hover:bg-hover"
      }`}
    >
      {children}
    </button>
  );
}

const ICON_PROPS = {
  className: "w-4 h-4",
  fill: "none",
  viewBox: "0 0 24 24",
  stroke: "currentColor",
  "aria-hidden": true as const,
};

export default function Editor({
  filePath,
  fileName,
  vaultPath,
  autoSave,
  active,
  tabId,
  onClose,
  onSaveComplete,
  onDirtyChange,
  registerHandle,
}: EditorProps) {
  const { t } = useI18n();
  const [currentPath, setCurrentPath] = useState(filePath);
  const [title, setTitle] = useState(fileName);
  const [parsed, setParsed] = useState<ParsedNote>({ sep: "\n", frontmatter: [], tags: [], body: "" });
  const [body, setBody] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [availableTags, setAvailableTags] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState(fileName);
  const [addingTag, setAddingTag] = useState(false);
  const [tagInput, setTagInput] = useState("");
  const [preview, setPreview] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [replaceQuery, setReplaceQuery] = useState("");
  const [findIndex, setFindIndex] = useState(0);
  const [showHelp, setShowHelp] = useState(false);
  const findInputRef = useRef<HTMLInputElement>(null);

  const diskRef = useRef("");
  const currentPathRef = useRef(filePath);
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);
  const performSaveRef = useRef<(silent: boolean) => Promise<boolean>>(async () => false);
  const loadRef = useRef<() => Promise<void>>(async () => {});
  const renameInputRef = useRef<HTMLInputElement>(null);
  const tagInputRef = useRef<HTMLInputElement>(null);
  const bodyTextareaRef = useRef<HTMLTextAreaElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const savedTitleRef = useRef(fileName);
  const bodyRef = useRef("");
  const titleRef = useRef(fileName);
  const tagsRef = useRef<string[]>([]);
  const parsedRef = useRef<ParsedNote>({ sep: "\n", frontmatter: [], tags: [], body: "" });
  const historyRef = useRef(new EditorHistory({ limit: 200, mergeWindowMs: 700 }));
  currentPathRef.current = currentPath;
  bodyRef.current = body;
  titleRef.current = title;
  tagsRef.current = tags;
  parsedRef.current = parsed;

  const isMarkdown = /\.md$/i.test(currentPath);

  const syncHistoryFlags = () => {
    const h = historyRef.current;
    setCanUndo(h.canUndo());
    setCanRedo(h.canRedo());
  };

  const resetHistory = () => {
    historyRef.current.reset();
    setCanUndo(false);
    setCanRedo(false);
  };

  const currentSnapshot = () => ({
    body: bodyRef.current,
    title: titleRef.current,
    tags: tagsRef.current,
  });

  const pushHistory = (kind: string) => {
    historyRef.current.push(currentSnapshot(), kind);
    syncHistoryFlags();
  };

  const applySnapshot = (snap: { body: string; title: string; tags: string[] }) => {
    bodyRef.current = snap.body;
    titleRef.current = snap.title;
    tagsRef.current = [...snap.tags];
    setBody(snap.body);
    setTitle(snap.title);
    setTags([...snap.tags]);
    const clean =
      composeNote(parsedRef.current, snap.tags, snap.body) === diskRef.current &&
      snap.title === savedTitleRef.current;
    setDirty(!clean);
    dirtyRef.current = !clean;
  };

  const undo = () => {
    const prev = historyRef.current.undo(currentSnapshot());
    if (!prev) return;
    applySnapshot(prev);
    syncHistoryFlags();
  };

  const redo = () => {
    const next = historyRef.current.redo(currentSnapshot());
    if (!next) return;
    applySnapshot(next);
    syncHistoryFlags();
  };

  const applyBodyTransform = (transform: TextTransform) => {
    const ta = bodyTextareaRef.current;
    if (!ta || !isMarkdown) return;
    const res = transform(ta.value, ta.selectionStart, ta.selectionEnd);
    if (res.value === ta.value) return;
    pushHistory("format");
    setMenu(null);
    bodyRef.current = res.value;
    setBody(res.value);
    markDirty();
    window.requestAnimationFrame(() => {
      const el = bodyTextareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(res.start, res.end);
    });
  };

  const openMenuAt = (x: number, y: number) => {
    const width = 230;
    const height = 430;
    setMenu({
      x: Math.max(8, Math.min(x, window.innerWidth - width - 8)),
      y: Math.max(8, Math.min(y, window.innerHeight - height - 8)),
    });
  };

  const loadTagSuggestions = async () => {
    try {
      const all = await invoke<string[]>("get_all_tags", { vaultPath });
      setAvailableTags(all);
    } catch {
      /* El índice de tags puede no estar listo todavía. */
    }
  };

  const findMatches = useMemo(
    () => findTextMatches(body, findQuery),
    [body, findQuery],
  );

  useEffect(() => {
    if (findIndex >= findMatches.length) setFindIndex(0);
  }, [findMatches.length, findIndex]);

  /**
   * Selecciona la coincidencia que empieza en `start` y acerca su línea a la
   * zona visible. Por defecto no roba el foco al buscador para poder pulsar
   * Enter/Shift+Enter repetidamente; `focusEditor` se usa al cerrar el buscador.
   */
  const selectMatchRange = (
    start: number,
    length: number,
    focusEditor = false,
  ) => {
    const end = start + length;
    window.requestAnimationFrame(() => {
      const ta = bodyTextareaRef.current;
      if (!ta) return;
      ta.setSelectionRange(start, end);
      if (focusEditor) {
        ta.focus();
        return;
      }
      const lineHeight = parseFloat(window.getComputedStyle(ta).lineHeight) || 20;
      const line = bodyRef.current.slice(0, start).split("\n").length - 1;
      const lineTop = line * lineHeight;
      const lineBottom = lineTop + lineHeight;
      if (lineTop < ta.scrollTop) {
        ta.scrollTop = Math.max(0, lineTop - ta.clientHeight / 3);
      } else if (lineBottom > ta.scrollTop + ta.clientHeight) {
        ta.scrollTop = Math.max(0, lineBottom - ta.clientHeight + lineHeight * 2);
      }
    });
  };

  const selectMatch = (index: number) => {
    const total = findMatches.length;
    if (!findQuery || total === 0) return;
    const next = wrapMatchIndex(index, total);
    const start = findMatches[next];
    if (start === undefined) return;
    setFindIndex(next);
    selectMatchRange(start, findQuery.length);
  };

  const closeFind = (focusEditor = true) => {
    setFindOpen(false);
    if (focusEditor) {
      const matches = findTextMatches(bodyRef.current, findQuery);
      const start = matches[wrapMatchIndex(findIndex, matches.length)];
      window.requestAnimationFrame(() => {
        const ta = bodyTextareaRef.current;
        if (!ta) return;
        ta.focus();
        if (start !== undefined) {
          ta.setSelectionRange(start, start + findQuery.length);
        }
      });
    }
  };

  const openFind = () => {
    if (preview) setPreview(false);
    setFindOpen(true);
    setShowHelp(false);
    window.requestAnimationFrame(() => findInputRef.current?.focus());
  };

  const replaceCurrent = () => {
    if (!findQuery) return;
    const result = replaceMatchAt(
      bodyRef.current,
      findQuery,
      replaceQuery,
      findIndex,
    );
    if (!result) return;
    if (result.text !== bodyRef.current) {
      pushHistory("replace");
      bodyRef.current = result.text;
      setBody(result.text);
      markDirty();
    }
    setFindIndex(result.nextIndex);
    const nextMatches = findTextMatches(result.text, findQuery);
    if (nextMatches.length > 0) {
      const start = nextMatches[result.nextIndex] ?? nextMatches[0];
      if (start !== undefined) selectMatchRange(start, findQuery.length);
    }
  };

  const handleReplaceAll = () => {
    const result = replaceAllTextMatches(
      bodyRef.current,
      findQuery,
      replaceQuery,
    );
    if (result.count === 0 || result.text === bodyRef.current) return;
    pushHistory("replace");
    bodyRef.current = result.text;
    setBody(result.text);
    markDirty();
    setFindIndex(0);
  };

  // La identidad del editor es la pestaña: cargar solo al montar evita
  // recargar (y perder cursor/deshacer) cuando se renombra el archivo.
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      try {
        const text = await invoke<string>("read_note", { path: currentPathRef.current });
        if (!cancelled) {
          const p = parseNote(text);
          diskRef.current = text;
          savedTitleRef.current = titleRef.current;
          setParsed(p);
          parsedRef.current = p;
          setBody(p.body);
          setTags(p.tags);
          setDirty(false);
          dirtyRef.current = false;
          setConflict(false);
          resetHistory();
        }
      } catch (err) {
        console.error("Error leyendo nota:", err);
        if (!cancelled) {
          setParsed({ sep: "\n", frontmatter: [], tags: [], body: "" });
          setBody("");
          diskRef.current = "";
          alert(t("editor.readError", { error: String(err) }));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    loadRef.current = load;
    void load();
    void loadTagSuggestions();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onDirtyChangeRef = useRef(onDirtyChange);
  onDirtyChangeRef.current = onDirtyChange;
  useEffect(() => {
    dirtyRef.current = dirty;
    onDirtyChangeRef.current(dirty);
  }, [dirty]);

  const markDirty = () => {
    setDirty(true);
    dirtyRef.current = true;
  };

  const applyTags = (nextTags: string[]) => {
    const clean = normalizeTags(nextTags);
    if (clean.join("\0") === tags.join("\0")) return;
    pushHistory("tags");
    setTags(clean);
    markDirty();
  };

  const addTag = (raw: string) => {
    const clean = normalizeTags([raw]);
    if (clean.length === 0) return;
    applyTags([...tags, ...clean.filter((tag) => !tags.includes(tag))]);
  };

  const performSave = async (silent: boolean): Promise<boolean> => {
    if (savingRef.current) return false;

    const cleanTitle = title.trim();
    if (!cleanTitle) {
      if (!silent) alert(t("editor.titleEmpty"));
      return false;
    }

    const targetName = normalizeName(cleanTitle);
    const { dir, sep } = splitPath(currentPath);
    const targetPath = dir ? `${dir}${sep}${targetName}` : targetName;
    const contentToSave = composeNote(parsed, tags, body);
    const renamed = targetPath !== currentPath;
    const contentChanged = contentToSave !== diskRef.current;

    savingRef.current = true;
    setSaving(true);
    try {
      if (renamed) {
        await invoke("rename_note", {
          oldPath: currentPath,
          newPath: targetPath,
        });
        setCurrentPath(targetPath);
      }

      // Si solo cambió el nombre, renombrar ya movió el archivo intacto.
      if (contentChanged || !renamed) {
        if (contentChanged) {
          await invoke("save_note", { path: targetPath, content: contentToSave });
        }
        diskRef.current = contentToSave;
      }
      savedTitleRef.current = targetName;
      setTitle(targetName);
      setDirty(false);
      dirtyRef.current = false;
      setConflict(false);
      setSaveError(null);
      onSaveComplete(targetPath, targetName);
      return true;
    } catch (err) {
      console.error("Error guardando nota:", err);
      const message = err instanceof Error ? err.message : String(err);
      setSaveError(message);
      if (!silent) {
        // El banner ya muestra el error; mantenemos el alert fuera para no duplicar ruido.
      }
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };
  performSaveRef.current = performSave;

  const handle = useMemo<EditorHandle>(
    () => ({
      save: () => performSaveRef.current(false),
      reload: () => loadRef.current(),
    }),
    [],
  );

  useEffect(() => {
    registerHandle(tabId, handle);
    return () => registerHandle(tabId, null);
  }, [tabId, registerHandle, handle]);

  // Si el archivo cambia fuera de la app, recargamos si no hay cambios locales;
  // si los hay, avisamos de conflicto en lugar de sobrescribir en silencio.
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let timer: number | undefined;
    let cancelled = false;
    const checkExternalChange = async () => {
      const path = currentPathRef.current;
      try {
        const disk = await invoke<string>("read_note", { path });
        if (cancelled || disk === diskRef.current) return;
        if (dirtyRef.current) {
          setConflict(true);
        } else {
          const p = parseNote(disk);
          diskRef.current = disk;
          setParsed(p);
          parsedRef.current = p;
          setBody(p.body);
          setTags(p.tags);
          resetHistory();
        }
      } catch {
        /* El archivo fue borrado o movido fuera de la app. */
      }
    };
    void listen<string>("vault-changed", (event) => {
      const root = event.payload.replace(/[\\/]+$/, "");
      const path = currentPathRef.current;
      if (
        root &&
        path !== root &&
        !path.startsWith(`${root}/`) &&
        !path.startsWith(`${root}\\`)
      ) {
        return;
      }
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => void checkExternalChange(), 250);
    }).then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    });
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
      if (unlisten) unlisten();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vaultPath]);

  // Atajos de la pestaña activa: guardar, buscar, deshacer/rehacer, formato y vista previa.
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      const inBody = e.target === bodyTextareaRef.current;
      const inFind = e.target === findInputRef.current;
      if (mod && key === "s") {
        e.preventDefault();
        if (!loading && !savingRef.current) {
          void performSave(false);
        }
        return;
      }
      if (mod && key === "f") {
        e.preventDefault();
        openFind();
        return;
      }
      if (!mod && (e.key === "?" || (e.key === "/" && e.shiftKey)) && !inBody && !inFind && !renaming && !addingTag) {
        e.preventDefault();
        setShowHelp((v) => !v);
        return;
      }
      if ((inBody || inFind) && e.key === "Escape" && findOpen) {
        e.preventDefault();
        closeFind();
        return;
      }
      if (inBody && mod && (key === "z" || key === "y")) {
        e.preventDefault();
        if (key === "y" || e.shiftKey) redo();
        else undo();
        return;
      }
      if (inBody && isMarkdown && !preview && mod && (key === "b" || key === "i" || key === "k")) {
        e.preventDefault();
        if (key === "b") applyBodyTransform(wrapSelection("**", "**", "negrita"));
        else if (key === "i") applyBodyTransform(wrapSelection("*", "*", "cursiva"));
        else applyBodyTransform(transformLink("texto"));
        return;
      }
      if (active && isMarkdown && mod && key === "e") {
        e.preventDefault();
        setPreview((value) => !value);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // performSave y applyBodyTransform usan el estado del render actual.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, loading, title, body, tags, parsed, currentPath, isMarkdown, preview, findOpen, renaming, addingTag, findIndex, findQuery, replaceQuery]);

  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(null);
    };
    const onBlur = () => setMenu(null);
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("blur", onBlur);
    };
  }, [menu]);

  useEffect(() => {
    if (!active) setMenu(null);
  }, [active]);

  // Guardado automático con un pequeño retardo tras dejar de escribir.
  useEffect(() => {
    if (!autoSave || !dirty || loading || conflict) return;
    const timer = window.setTimeout(() => {
      void performSave(true);
    }, 700);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSave, dirty, loading, conflict, body, tags, parsed, title, currentPath]);

  const startRename = () => {
    setRenameDraft(title);
    setRenaming(true);
    window.requestAnimationFrame(() => renameInputRef.current?.select());
  };

  const commitRename = () => {
    const clean = renameDraft.trim();
    setRenaming(false);
    if (!clean) return;
    const nextName = normalizeName(clean);
    if (nextName !== title) {
      pushHistory("title");
      setTitle(nextName);
      markDirty();
    }
  };

  const startAddTag = () => {
    if (!isMarkdown) return;
    void loadTagSuggestions();
    setAddingTag(true);
    setTagInput("");
    window.requestAnimationFrame(() => tagInputRef.current?.focus());
  };

  const commitTag = () => {
    if (tagInput.trim()) addTag(tagInput);
    setTagInput("");
  };

  const suggestions = useMemo(() => {
    const q = sanitizeTag(tagInput);
    return availableTags
      .filter((tag) => !tags.includes(tag) && (!q || tag.includes(q)))
      .slice(0, 8);
  }, [availableTags, tags, tagInput]);

  const menuGroups: {
    titleKey: string;
    items: { id: string; label: string; run: () => void }[];
  }[] = [
    {
      titleKey: "editor.menu.headingsGroup",
      items: [1, 2, 3, 4, 5, 6].map((level) => ({
        id: `h${level}`,
        label: t(`editor.menu.heading${level}` as "editor.menu.heading1"),
        run: () => applyBodyTransform(transformLines("heading", level)),
      })),
    },
    {
      titleKey: "editor.menu.formatGroup",
      items: [
        { id: "bold", label: t("editor.menu.bold"), run: () => applyBodyTransform(wrapSelection("**", "**", "negrita")) },
        { id: "italic", label: t("editor.menu.italic"), run: () => applyBodyTransform(wrapSelection("*", "*", "cursiva")) },
        { id: "strike", label: t("editor.menu.strike"), run: () => applyBodyTransform(wrapSelection("~~", "~~", "tachado")) },
        { id: "code", label: t("editor.menu.inlineCode"), run: () => applyBodyTransform(wrapSelection("`", "`", "código")) },
        { id: "codeblock", label: t("editor.menu.codeBlock"), run: () => applyBodyTransform(transformCodeBlock()) },
        { id: "quote", label: t("editor.menu.quote"), run: () => applyBodyTransform(transformLines("quote")) },
      ],
    },
    {
      titleKey: "editor.menu.listsGroup",
      items: [
        { id: "bullet", label: t("editor.menu.bulletList"), run: () => applyBodyTransform(transformLines("bullet")) },
        { id: "numbered", label: t("editor.menu.numberedList"), run: () => applyBodyTransform(transformLines("numbered")) },
        { id: "task", label: t("editor.menu.taskList"), run: () => applyBodyTransform(transformLines("task")) },
      ],
    },
    {
      titleKey: "editor.menu.insertGroup",
      items: [
        { id: "link", label: t("editor.menu.link"), run: () => applyBodyTransform(transformLink("texto")) },
        { id: "divider", label: t("editor.menu.divider"), run: () => applyBodyTransform(transformDivider()) },
      ],
    },
    {
      titleKey: "editor.menu.actionsGroup",
      items: [
        { id: "undo", label: t("editor.undo"), run: () => { setMenu(null); undo(); } },
        { id: "redo", label: t("editor.redo"), run: () => { setMenu(null); redo(); } },
        ...(isMarkdown
          ? [{ id: "preview", label: t("editor.menu.preview"), run: () => { setMenu(null); setPreview((v) => !v); } }]
          : []),
      ],
    },
  ];

  return (
    <div className="flex flex-col h-full bg-base">
      {/* Barra fina de acciones disponibles para la nota activa */}
      <div className="h-9 border-b border-line bg-elevated/60 flex items-center justify-between gap-2 px-3 shrink-0">
        <div className="flex items-center gap-1 min-w-0">
          {renaming ? (
            <input
              ref={renameInputRef}
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitRename();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  setRenaming(false);
                }
              }}
              onBlur={commitRename}
              className="h-6 px-2 text-xs rounded border border-accent-500 bg-surface text-ink focus:outline-none w-56"
              aria-label={t("editorBar.renameAria")}
            />
          ) : (
            <>
              <IconButton
                title={t("editorBar.save")}
                onClick={() => void performSave(false)}
                disabled={saving || loading}
                active={dirty && !autoSave}
              >
                <svg {...ICON_PROPS}>
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M5 3h11l3 3v14a1 1 0 01-1 1H5a1 1 0 01-1-1V4a1 1 0 011-1z" />
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M8 3v5h7V3M8 21v-6h8v6" />
                </svg>
              </IconButton>
              <IconButton
                title={t("editor.undo")}
                onClick={undo}
                disabled={loading || !canUndo}
              >
                <svg {...ICON_PROPS}>
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3" />
                </svg>
              </IconButton>
              <IconButton
                title={t("editor.redo")}
                onClick={redo}
                disabled={loading || !canRedo}
              >
                <svg {...ICON_PROPS}>
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3" />
                </svg>
              </IconButton>
              <IconButton title={t("editorBar.rename")} onClick={startRename} disabled={loading}>
                <svg {...ICON_PROPS}>
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M15.5 4.5l4 4M4 20l4.5-1 11-11a1.5 1.5 0 00-2.12-2.12L6.38 16.88 4 20z" />
                </svg>
              </IconButton>
              <IconButton
                title={isMarkdown ? t("editorBar.addTag") : t("editorBar.txtNoTags")}
                onClick={startAddTag}
                disabled={loading || !isMarkdown}
              >
                <svg {...ICON_PROPS}>
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M3 11V4a1 1 0 011-1h7l9 9-8 8-9-9z" />
                  <circle cx="7.5" cy="7.5" r="1.25" />
                </svg>
              </IconButton>
              <span className="w-px h-4 bg-line mx-1" aria-hidden="true" />
              {isMarkdown && !preview && (
                <IconButton
                  title={t("editor.format")}
                  active={menu !== null}
                  onClick={(e) => {
                    if (menu) {
                      setMenu(null);
                      return;
                    }
                    const rect = e.currentTarget.getBoundingClientRect();
                    openMenuAt(rect.left, rect.bottom + 4);
                  }}
                >
                  <svg {...ICON_PROPS}>
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M4 6h16M4 12h10M4 18h13" />
                  </svg>
                </IconButton>
              )}
              {isMarkdown && (
                <IconButton
                  title={preview ? t("editor.edit") : t("editor.preview")}
                  active={preview}
                  onClick={() => setPreview((value) => !value)}
                >
                  {preview ? (
                    <svg {...ICON_PROPS}>
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M15.5 4.5l4 4M4 20l4.5-1 11-11a1.5 1.5 0 00-2.12-2.12L6.38 16.88 4 20z" />
                    </svg>
                  ) : (
                    <svg {...ICON_PROPS}>
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
                      <circle cx="12" cy="12" r="2.5" />
                    </svg>
                  )}
                </IconButton>
              )}
              <span className="w-px h-4 bg-line mx-1" aria-hidden="true" />
              <IconButton title={t("editorBar.close")} onClick={onClose}>
                <svg {...ICON_PROPS}>
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M6 6l12 12M18 6L6 18" />
                </svg>
              </IconButton>
            </>
          )}
        </div>
        <span
          className={`text-[11px] shrink-0 ${
            dirty && !autoSave ? "text-accent-600 dark:text-accent-400" : "text-mute"
          }`}
        >
          {saving
            ? t("editorBar.saving")
            : dirty && !autoSave
              ? t("editorBar.unsaved")
              : t("editorBar.saved")}
        </span>
      </div>

      {/* Propiedades de la nota: etiquetas con borde, X para quitar y alta rápida */}
      {isMarkdown ? (
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-line bg-surface shrink-0">
          <span className="text-[11px] font-medium uppercase tracking-wide text-mute shrink-0">
            {t("editorBar.tagsLabel")}
          </span>
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            {tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 rounded-md border border-accent-500/40 bg-accent-500/10 px-2 py-0.5 text-xs text-accent-600 dark:text-accent-300"
              >
                <span>#{tag}</span>
                <button
                  type="button"
                  onClick={() => applyTags(tags.filter((item) => item !== tag))}
                  title={t("editorBar.removeTag", { tag })}
                  aria-label={t("editorBar.removeTag", { tag })}
                  className="leading-none text-accent-600/70 dark:text-accent-300/70 hover:text-ink focus:outline-none"
                >
                  ×
                </button>
              </span>
            ))}

            {addingTag ? (
              <div className="relative flex items-center">
                <input
                  ref={tagInputRef}
                  type="text"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === ",") {
                      e.preventDefault();
                      commitTag();
                      tagInputRef.current?.focus();
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      setAddingTag(false);
                      setTagInput("");
                    }
                  }}
                  onBlur={() => {
                    if (tagInput.trim()) commitTag();
                    setAddingTag(false);
                  }}
                  placeholder={t("editorBar.tagPlaceholder")}
                  className="h-6 w-52 px-2 text-xs rounded-md border border-accent-500/60 bg-base text-ink placeholder:text-mute focus:outline-none focus:ring-1 focus:ring-accent-500"
                  aria-label={t("editorBar.addTag")}
                />
                {suggestions.length > 0 && (
                  <div className="absolute left-0 top-full mt-1 z-20 min-w-44 max-h-48 overflow-y-auto rounded-lg border border-line bg-surface shadow-xl shadow-black/30 py-1">
                    <div className="px-2 py-1 text-[10px] uppercase tracking-wide text-mute">
                      {t("editorBar.suggestions")}
                    </div>
                    {suggestions.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          addTag(tag);
                          setTagInput("");
                          tagInputRef.current?.focus();
                        }}
                        className="w-full text-left px-2 py-1 text-xs text-ink hover:bg-hover hover:text-accent-600 dark:hover:text-accent-300 transition-colors"
                      >
                        #{tag}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={startAddTag}
                className="inline-flex items-center gap-1 rounded-md border border-dashed border-line px-2 py-0.5 text-xs text-dim hover:text-ink hover:border-accent-500/60 hover:bg-hover transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-accent-500"
              >
                + {t("editorBar.addTag")}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="px-3 py-1.5 border-b border-line bg-surface text-[11px] text-mute shrink-0">
          {t("editorBar.txtNoTags")}
        </div>
      )}

      {findOpen && (
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-line bg-surface shrink-0">
          <input
            ref={findInputRef}
            value={findQuery}
            onChange={(e) => {
              const nextQuery = e.target.value;
              setFindQuery(nextQuery);
              setFindIndex(0);
              const matches = findTextMatches(bodyRef.current, nextQuery);
              if (nextQuery && matches[0] !== undefined) {
                selectMatchRange(matches[0], nextQuery.length);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (e.shiftKey) selectMatch(findIndex - 1);
                else selectMatch(findIndex + 1);
              } else if (e.key === "Escape") {
                e.preventDefault();
                closeFind();
              }
            }}
            placeholder={t("editor.findPlaceholder")}
            className="h-7 px-2 text-xs rounded border border-line bg-base text-ink focus:outline-none focus:ring-1 focus:ring-accent-500 w-52"
            aria-label={t("editor.find")}
          />
          <input
            value={replaceQuery}
            onChange={(e) => setReplaceQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); replaceCurrent(); } }}
            placeholder={t("editor.replacePlaceholder")}
            className="h-7 px-2 text-xs rounded border border-line bg-base text-ink focus:outline-none focus:ring-1 focus:ring-accent-500 w-52"
          />
          <span className="text-[11px] text-mute min-w-24">
            {findQuery
              ? findMatches.length > 0
                ? `${wrapMatchIndex(findIndex, findMatches.length) + 1}/${findMatches.length}`
                : t("editor.noMatches")
              : ""}
          </span>
          <button type="button" onClick={() => selectMatch(findIndex - 1)} className="px-2 py-1 text-xs rounded border border-line text-dim hover:text-ink hover:bg-hover">{t("editor.prevMatch")}</button>
          <button type="button" onClick={() => selectMatch(findIndex + 1)} className="px-2 py-1 text-xs rounded border border-line text-dim hover:text-ink hover:bg-hover">{t("editor.nextMatch")}</button>
          <button type="button" onClick={replaceCurrent} className="px-2 py-1 text-xs rounded border border-line text-dim hover:text-ink hover:bg-hover">{t("editor.replace")}</button>
          <button type="button" onClick={handleReplaceAll} className="px-2 py-1 text-xs rounded border border-line text-dim hover:text-ink hover:bg-hover">{t("editor.replaceAll")}</button>
          <button type="button" onClick={() => closeFind()} className="px-2 py-1 text-xs rounded border border-line text-dim hover:text-ink hover:bg-hover">{t("editor.closeFind")}</button>
        </div>
      )}

      {showHelp && (
        <div className="px-4 py-3 border-b border-line bg-surface shrink-0 text-xs text-ink">
          <div className="flex items-center justify-between gap-2 mb-2">
            <div>
              <p className="font-medium">{t("editor.helpTitle")}</p>
              <p className="text-mute">{t("editor.helpBody")}</p>
            </div>
            <button type="button" onClick={() => setShowHelp(false)} className="px-2 py-1 rounded border border-line text-dim hover:text-ink hover:bg-hover">{t("common.close")}</button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-dim">
            <div><span className="text-ink">Ctrl/Cmd+S</span> — {t("editor.shortcutSave")}</div>
            <div><span className="text-ink">Ctrl/Cmd+F</span> — {t("editor.shortcutFind")}</div>
            <div><span className="text-ink">Ctrl/Cmd+B</span> — {t("editor.shortcutBold")}</div>
            <div><span className="text-ink">Ctrl/Cmd+I</span> — {t("editor.shortcutItalic")}</div>
            <div><span className="text-ink">Ctrl/Cmd+K</span> — {t("editor.shortcutLink")}</div>
            <div><span className="text-ink">Ctrl/Cmd+Z</span> — {t("editor.shortcutUndo")}</div>
            <div><span className="text-ink">Ctrl/Cmd+Shift+Z / Ctrl+Y</span> — {t("editor.shortcutRedo")}</div>
            <div><span className="text-ink">Ctrl/Cmd+E</span> — {t("editor.shortcutPreview")}</div>
            <div><span className="text-ink">?</span> — {t("editor.shortcutHelp")}</div>
          </div>
        </div>
      )}

      {conflict && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-accent-500/40 bg-accent-500/10 text-xs text-ink shrink-0">
          <span>{t("editor.conflictBody")}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConflict(false)}
              className="px-2 py-1 rounded border border-line text-dim hover:text-ink hover:bg-hover transition-colors"
            >
              {t("editor.conflictKeep")}
            </button>
            <button
              type="button"
              onClick={() => void loadRef.current()}
              className="px-2 py-1 rounded bg-accent-600 hover:bg-accent-500 text-accent-ink transition-colors"
            >
              {t("editor.conflictReload")}
            </button>
          </div>
        </div>
      )}

      {saveError && !conflict && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-red-500/40 bg-red-500/10 text-xs text-ink shrink-0">
          <span className="min-w-0 break-words">{t("editor.saveError", { error: saveError })}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSaveError(null)}
              className="px-2 py-1 rounded border border-line text-dim hover:text-ink hover:bg-hover transition-colors"
            >
              {t("editor.dismiss")}
            </button>
            <button
              type="button"
              onClick={() => void performSave(false)}
              disabled={saving || loading}
              className="px-2 py-1 rounded bg-accent-600 hover:bg-accent-500 text-accent-ink transition-colors disabled:opacity-50"
            >
              {t("editor.retrySave")}
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="flex-1 flex items-center justify-center text-mute text-sm">
          {t("editor.loading")}
        </div>
      ) : preview && isMarkdown ? (
        <div className="flex-1 min-h-0 overflow-y-auto p-6">
          {body.trim() ? (
            <div
              className="markdown-preview max-w-3xl"
              dangerouslySetInnerHTML={{ __html: renderMarkdownPreview(body) }}
              onClick={(e) => {
                const target = e.target as HTMLElement;
                const link = target.closest("a[href]") as HTMLAnchorElement | null;
                if (link) {
                  const href = link.getAttribute("href") || "";
                  if (/^(https?:|mailto:)/i.test(href)) {
                    e.preventDefault();
                    void invoke("open_external_url", { url: href }).catch((err) => {
                      console.error("No se pudo abrir enlace externo:", err);
                    });
                  }
                  return;
                }
                const checkbox = target.closest('input[type="checkbox"]') as HTMLInputElement | null;
                const taskLabel = target.closest("label");
                const clickable = checkbox
                  ? checkbox.closest("li.task-list-item")
                  : taskLabel?.closest("li.task-list-item") ?? null;
                if (!clickable || (!checkbox && !taskLabel)) return;
                e.preventDefault();
                const container = e.currentTarget;
                if (!container.contains(clickable)) return;
                const items = Array.from(container.querySelectorAll("li.task-list-item"));
                const index = items.indexOf(clickable);
                if (index < 0) return;
                const next = toggleTaskInMarkdown(bodyRef.current, index);
                if (next === bodyRef.current) return;
                pushHistory("task");
                bodyRef.current = next;
                setBody(next);
                markDirty();
              }}
            />
          ) : (
            <p className="text-sm text-mute">{t("editor.previewEmpty")}</p>
          )}
        </div>
      ) : (
        <textarea
          ref={bodyTextareaRef}
          value={body}
          onChange={(e) => {
            pushHistory("body");
            setBody(e.target.value);
            markDirty();
          }}
          onContextMenu={(e) => {
            if (!isMarkdown) return;
            e.preventDefault();
            openMenuAt(e.clientX, e.clientY);
          }}
          spellCheck={false}
          className="flex-1 min-h-0 w-full p-6 bg-base text-ink resize-none focus:outline-none font-mono text-sm leading-relaxed placeholder:text-mute"
          placeholder={t("editor.placeholder")}
        />
      )}

      {menu && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={t("editor.contextMenu")}
          style={{ left: menu.x, top: menu.y }}
          className="fixed z-50 w-[230px] max-h-[430px] overflow-y-auto rounded-lg border border-line bg-surface shadow-2xl shadow-black/40 py-1 text-xs"
          onContextMenu={(e) => e.preventDefault()}
        >
          {menuGroups.map((group) => (
            <div key={group.titleKey} className="border-b border-line/70 last:border-b-0 py-1">
              <div className="px-3 py-1 text-[10px] uppercase tracking-wide text-mute">
                {t(group.titleKey)}
              </div>
              {group.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  onClick={item.run}
                  className="w-full text-left px-3 py-1.5 text-ink hover:bg-hover hover:text-accent-600 dark:hover:text-accent-300 transition-colors"
                >
                  {item.label}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
