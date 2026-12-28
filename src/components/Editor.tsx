import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useI18n } from "../i18n";
import { composeNote, normalizeTags, parseNote, sanitizeTag, type ParsedNote } from "../frontmatter";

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
  onClick: () => void;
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
  const [dirty, setDirty] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState(fileName);
  const [addingTag, setAddingTag] = useState(false);
  const [tagInput, setTagInput] = useState("");

  const diskRef = useRef("");
  const currentPathRef = useRef(filePath);
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);
  const performSaveRef = useRef<(silent: boolean) => Promise<boolean>>(async () => false);
  const loadRef = useRef<() => Promise<void>>(async () => {});
  const renameInputRef = useRef<HTMLInputElement>(null);
  const tagInputRef = useRef<HTMLInputElement>(null);
  currentPathRef.current = currentPath;

  const isMarkdown = /\.md$/i.test(currentPath);

  const loadTagSuggestions = async () => {
    try {
      const all = await invoke<string[]>("get_all_tags", { vaultPath });
      setAvailableTags(all);
    } catch {
      /* El índice de tags puede no estar listo todavía. */
    }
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
          setParsed(p);
          setBody(p.body);
          setTags(p.tags);
          setDirty(false);
          dirtyRef.current = false;
          setConflict(false);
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

    savingRef.current = true;
    setSaving(true);
    try {
      if (targetPath !== currentPath) {
        await invoke("rename_note", {
          oldPath: currentPath,
          newPath: targetPath,
        });
        setCurrentPath(targetPath);
      }

      await invoke("save_note", { path: targetPath, content: contentToSave });
      diskRef.current = contentToSave;
      setTitle(targetName);
      setDirty(false);
      dirtyRef.current = false;
      setConflict(false);
      onSaveComplete(targetPath, targetName);
      void loadTagSuggestions();
      return true;
    } catch (err) {
      console.error("Error guardando nota:", err);
      if (!silent) alert(t("editor.saveError", { error: String(err) }));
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
    void listen<string>("vault-changed", async (event) => {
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
      void loadTagSuggestions();
      try {
        const disk = await invoke<string>("read_note", { path });
        if (disk === diskRef.current) return;
        if (dirtyRef.current) {
          setConflict(true);
        } else {
          const p = parseNote(disk);
          diskRef.current = disk;
          setParsed(p);
          setBody(p.body);
          setTags(p.tags);
        }
      } catch {
        /* El archivo fue borrado o movido fuera de la app. */
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten) unlisten();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vaultPath]);

  // Atajo Ctrl/Cmd + S para guardar manualmente (solo en la pestaña activa).
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (!loading && !savingRef.current) {
          void performSave(false);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // performSave usa el estado del render actual.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, loading, title, body, tags, parsed, currentPath]);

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
      setTitle(nextName);
      markDirty();
    }
  };

  const startAddTag = () => {
    if (!isMarkdown) return;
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

      {loading ? (
        <div className="flex-1 flex items-center justify-center text-mute text-sm">
          {t("editor.loading")}
        </div>
      ) : (
        <textarea
          value={body}
          onChange={(e) => {
            setBody(e.target.value);
            markDirty();
          }}
          spellCheck={false}
          className="flex-1 w-full p-6 bg-base text-ink resize-none focus:outline-none font-mono text-sm leading-relaxed placeholder:text-mute"
          placeholder={t("editor.placeholder")}
        />
      )}
    </div>
  );
}
