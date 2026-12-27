import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useI18n } from "../i18n";

export interface EditorHandle {
  /** Guarda la nota y devuelve si el guardado terminó correctamente. */
  save: () => Promise<boolean>;
  /** Recarga el contenido desde disco, descartando cambios locales. */
  reload: () => Promise<void>;
}

interface EditorProps {
  filePath: string;
  fileName: string;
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

export default function Editor({
  filePath,
  fileName,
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
  const [content, setContent] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [conflict, setConflict] = useState(false);
  const contentRef = useRef("");
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);
  const performSaveRef = useRef<(silent: boolean) => Promise<boolean>>(async () => false);
  const loadRef = useRef<() => Promise<void>>(async () => {});

  // La identidad del editor es la pestaña: cargar solo al montar evita
  // recargar (y perder cursor/deshacer) cuando se renombra el archivo.
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      try {
        const text = await invoke<string>("read_note", { path: filePath });
        if (!cancelled) {
          setContent(text);
          contentRef.current = text;
          setDirty(false);
          dirtyRef.current = false;
          setConflict(false);
        }
      } catch (err) {
        console.error("Error leyendo nota:", err);
        if (!cancelled) {
          setContent("");
          contentRef.current = "";
          alert(t("editor.readError", { error: String(err) }));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    loadRef.current = load;
    void load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    dirtyRef.current = dirty;
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);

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
    const contentToSave = content;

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
      setTitle(targetName);
      if (contentRef.current === contentToSave) {
        setDirty(false);
        dirtyRef.current = false;
      }
      setConflict(false);
      onSaveComplete(targetPath, targetName);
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
      const root = event.payload;
      const { dir, sep } = splitPath(currentPath);
      const rootPrefix = root ? root.replace(/[\\/]+$/, "") + sep : "";
      if (!rootPrefix || (dir !== rootPrefix.slice(0, -1) && !dir.startsWith(rootPrefix))) {
        return;
      }
      try {
        const disk = await invoke<string>("read_note", { path: currentPath });
        if (disk === contentRef.current) {
          setConflict(false);
          return;
        }
        if (dirtyRef.current) {
          setConflict(true);
        } else {
          setContent(disk);
          contentRef.current = disk;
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
  }, [currentPath]);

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
    // performSave usa title/content/currentPath del render actual.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, loading, title, content, currentPath]);

  // Guardado automático con un pequeño retardo tras dejar de escribir.
  useEffect(() => {
    if (!autoSave || !dirty || loading || conflict) return;
    const timer = window.setTimeout(() => {
      void performSave(true);
    }, 700);
    return () => window.clearTimeout(timer);
    // performSave se recrea en cada render; las dependencias reflejan los
    // cambios reales que deben reiniciar el temporizador.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSave, dirty, loading, conflict, content, title, currentPath]);

  return (
    <div className="flex flex-col h-full bg-base">
      <div className="h-12 border-b border-line flex items-center justify-between px-4 bg-surface shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <input
            type="text"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setDirty(true);
            }}
            className="bg-transparent text-ink font-medium text-sm focus:outline-none focus:border-b border-amber-500 min-w-0 w-64"
            aria-label={t("editor.titleAria")}
          />
          {dirty && !autoSave && (
            <span
              className="w-2 h-2 rounded-full bg-amber-500 shrink-0"
              title={t("editor.unsaved")}
              aria-label={t("editor.unsaved")}
            />
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => void performSave(false)}
            disabled={saving || loading}
            className="px-3 py-1 bg-amber-600 hover:bg-amber-500 text-white rounded text-sm font-medium transition-colors disabled:opacity-50"
          >
            {saving ? t("editor.saving") : t("editor.save")}
          </button>
          <button
            onClick={onClose}
            className="px-3 py-1 border border-line text-dim hover:text-ink hover:bg-hover rounded text-sm font-medium transition-colors"
          >
            {t("editor.close")}
          </button>
        </div>
      </div>

      {conflict && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-amber-500/40 bg-amber-500/10 text-xs text-ink shrink-0">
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
              className="px-2 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white transition-colors"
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
          value={content}
          onChange={(e) => {
            setContent(e.target.value);
            contentRef.current = e.target.value;
            setDirty(true);
          }}
          spellCheck={false}
          className="flex-1 w-full p-6 bg-base text-ink resize-none focus:outline-none font-mono text-sm leading-relaxed placeholder:text-mute"
          placeholder={t("editor.placeholder")}
        />
      )}
    </div>
  );
}
