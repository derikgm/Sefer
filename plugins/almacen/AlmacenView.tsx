import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import {
  listen,
  setPluginSetting,
  useI18n,
  usePluginSetting,
  type PluginTabProps,
} from "@sefer/plugin-sdk";
import MarkdownEditor, { type AlmacenMarkdownMode } from "./MarkdownEditor";
import CanvasBoard from "./CanvasBoard";
import FileTree, { type InlineRequest } from "./FileTree";
import {
  almacenIpc,
  EMPTY_CANVAS,
  type AlmacenEntry,
  type CanvasDocument,
} from "./ipc";
import {
  baseName,
  displayName,
  isSameOrDescendant,
  joinRelative,
  parentPath,
  replacePrefix,
} from "./fileTree";

function splitFrontmatter(raw: string): { frontmatter: string; body: string } {
  const match = raw.match(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/);
  if (!match) return { frontmatter: "", body: raw };
  return {
    frontmatter: match[0].replace(/\r?\n$/, ""),
    body: raw.slice(match[0].length),
  };
}

function composeMarkdown(frontmatter: string, body: string): string {
  if (!frontmatter) return body;
  return `${frontmatter}\n${body}`;
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

type Translator = (key: string, vars?: Record<string, string | number>) => string;

function validateName(name: string, t: Translator): string | null {
  if (!name) return t("almacen.validationEmpty");
  if (/[\\/]/.test(name)) return t("almacen.validationSlash");
  if (name === "." || name === ".." || name.startsWith(".")) {
    return t("almacen.validationDot");
  }
  if (/[<>:"|?*]/.test(name)) {
    return t("almacen.validationChars");
  }
  return null;
}

function ToolButton({
  title,
  onClick,
  children,
}: {
  title: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      className="p-1.5 rounded-md text-dim hover:text-ink hover:bg-hover transition-colors"
    >
      {children}
    </button>
  );
}

function NewNoteIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M14 3H7v18h10V6l-3-3zm0 0v3h3M12 11v6M9 14h6" />
    </svg>
  );
}

function NewFolderIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7zm9 10v-6m-3 3h6" />
    </svg>
  );
}

function NewCanvasIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
      <rect x="3" y="4" width="7" height="6" rx="1.2" />
      <rect x="14" y="14" width="7" height="6" rx="1.2" />
      <path strokeLinecap="round" d="M10 7h2.5a1.5 1.5 0 011.5 1.5V14" />
    </svg>
  );
}

function RefreshIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M20 12a8 8 0 10-2.3 5.6M20 4v5h-5" />
    </svg>
  );
}

function MenuItem({
  onClick,
  danger,
  children,
}: {
  onClick: () => void;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-hover ${
        danger ? "text-red-600 dark:text-red-400" : "text-ink"
      }`}
    >
      {children}
    </button>
  );
}

type MenuState = { x: number; y: number; target: AlmacenEntry | null };

export default function AlmacenView({ vault }: PluginTabProps) {
  const { t } = useI18n();
  const autosave = usePluginSetting("almacen", "autosave", true);
  const showMinimap = usePluginSetting("almacen", "showMinimap", true);
  const fontSize = Number(usePluginSetting("almacen", "fontSize", "15"));
  const storedMode = usePluginSetting("almacen", "markdownMode", "wysiwyg") as string;
  const markdownMode: AlmacenMarkdownMode =
    storedMode === "split" || storedMode === "source" ? storedMode : "wysiwyg";
  const setMarkdownMode = (mode: AlmacenMarkdownMode) => {
    setPluginSetting("almacen", "markdownMode", mode);
  };

  const [entries, setEntries] = useState<AlmacenEntry[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [active, setActive] = useState<AlmacenEntry | null>(null);
  const activeRef = useRef<AlmacenEntry | null>(null);
  activeRef.current = active;
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [inline, setInline] = useState<InlineRequest | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);

  // Estado del editor Markdown
  const [mdFrontmatter, setMdFrontmatter] = useState("");
  const [mdValue, setMdValue] = useState("");
  const [mdOriginal, setMdOriginal] = useState("");

  // Estado del lienzo Canvas
  const [canvasDoc, setCanvasDoc] = useState<CanvasDocument | null>(null);
  const [savedCanvasJson, setSavedCanvasJson] = useState("");
  const [canvasError, setCanvasError] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const savedTimer = useRef<number | undefined>(undefined);
  const savingCount = useRef(0);
  const pendingSaves = useRef<Set<Promise<unknown>>>(new Set());
  const listSeq = useRef(0);
  const refreshTimer = useRef<number | undefined>(undefined);

  const mdDirty =
    active?.kind === "markdown" &&
    composeMarkdown(mdFrontmatter, mdValue) !== mdOriginal;
  const canvasDirty =
    active?.kind === "canvas" &&
    canvasDoc !== null &&
    JSON.stringify(canvasDoc) !== savedCanvasJson;
  const dirty = mdDirty || canvasDirty;

  const flashSaved = useCallback(() => {
    setSavedFlash(true);
    window.clearTimeout(savedTimer.current);
    savedTimer.current = window.setTimeout(() => setSavedFlash(false), 1800);
  }, []);

  useEffect(() => {
    return () => {
      window.clearTimeout(savedTimer.current);
      window.clearTimeout(refreshTimer.current);
    };
  }, []);

  const beginSave = useCallback(() => {
    savingCount.current += 1;
    setSaving(true);
  }, []);

  const endSave = useCallback(() => {
    savingCount.current = Math.max(0, savingCount.current - 1);
    if (savingCount.current === 0) setSaving(false);
  }, []);

  const refreshListing = useCallback(
    async (vaultPath: string): Promise<AlmacenEntry[] | null> => {
      const seq = ++listSeq.current;
      try {
        const result = await almacenIpc.list(vaultPath);
        if (seq === listSeq.current) {
          setEntries(result.entries);
          setLoadError(null);
        }
        return result.entries;
      } catch (err) {
        if (seq === listSeq.current) setLoadError(errorText(err));
        return null;
      }
    },
    [],
  );

  const resetEditor = useCallback(() => {
    setActive(null);
    setMdFrontmatter("");
    setMdValue("");
    setMdOriginal("");
    setCanvasDoc(null);
    setSavedCanvasJson("");
    setCanvasError(null);
  }, []);

  // Al cambiar de Vault: limpiar selección, estado y recargar.
  useEffect(() => {
    resetEditor();
    setExpanded(new Set());
    setInline(null);
    setMenu(null);
    setSavedFlash(false);
    if (vault) {
      void refreshListing(vault.path);
    } else {
      setEntries([]);
    }
  }, [vault, refreshListing, resetEditor]);

  // Cambios externos en el Vault (watcher del núcleo).
  useEffect(() => {
    if (!vault) return;
    let unlisten: (() => void) | undefined;
    void listen<string>("vault-changed", (event) => {
      if (event.payload !== vault.path) return;
      window.clearTimeout(refreshTimer.current);
      refreshTimer.current = window.setTimeout(() => {
        void refreshListing(vault.path);
      }, 250);
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      window.clearTimeout(refreshTimer.current);
      unlisten?.();
    };
  }, [vault, refreshListing]);

  const reveal = useCallback((relativePath: string) => {
    const parts = relativePath.split("/");
    if (parts.length <= 1) return;
    setExpanded((prev) => {
      const next = new Set(prev);
      let current = "";
      for (let i = 0; i < parts.length - 1; i++) {
        current = current ? `${current}/${parts[i]}` : parts[i];
        next.add(current);
      }
      return next;
    });
  }, []);

  const toggleFolder = useCallback((path: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);

  const trackSave = useCallback(<T,>(task: Promise<T>): Promise<T> => {
    pendingSaves.current.add(task);
    void task.finally(() => pendingSaves.current.delete(task));
    return task;
  }, []);

  const saveMarkdownNow = useCallback(async (): Promise<boolean> => {
    if (!vault || !active || active.kind !== "markdown") return true;
    const file = active;
    const content = composeMarkdown(mdFrontmatter, mdValue);
    if (content === mdOriginal) return true;
    beginSave();
    try {
      await trackSave(
        almacenIpc.saveMarkdown(vault.path, file.relativePath, content),
      );
      if (activeRef.current?.relativePath === file.relativePath) {
        setMdOriginal(content);
      }
      setLoadError(null);
      flashSaved();
      return true;
    } catch (err) {
      setLoadError(errorText(err));
      return false;
    } finally {
      endSave();
    }
  }, [
    vault,
    active,
    mdFrontmatter,
    mdValue,
    mdOriginal,
    beginSave,
    endSave,
    trackSave,
    flashSaved,
  ]);

  const saveCanvasNow = useCallback(async (): Promise<boolean> => {
    if (!vault || !active || active.kind !== "canvas" || !canvasDoc) return true;
    const file = active;
    beginSave();
    try {
      await trackSave(
        almacenIpc.saveCanvas(vault.path, file.relativePath, canvasDoc),
      );
      if (activeRef.current?.relativePath === file.relativePath) {
        setSavedCanvasJson(JSON.stringify(canvasDoc));
      }
      setCanvasError(null);
      setLoadError(null);
      flashSaved();
      return true;
    } catch (err) {
      setCanvasError(errorText(err));
      return false;
    } finally {
      endSave();
    }
  }, [
    vault,
    active,
    canvasDoc,
    beginSave,
    endSave,
    trackSave,
    flashSaved,
  ]);

  const flushActive = useCallback(async (): Promise<boolean> => {
    if (active?.kind === "markdown" && mdDirty) return saveMarkdownNow();
    if (active?.kind === "canvas" && canvasDirty) return saveCanvasNow();
    return true;
  }, [active, mdDirty, canvasDirty, saveMarkdownNow, saveCanvasNow]);

  const openEntry = useCallback(
    async (entry: AlmacenEntry) => {
      if (!vault) return;
      setMenu(null);
      if (entry.kind === "folder") {
        toggleFolder(entry.relativePath);
        return;
      }
      if (
        active?.relativePath === entry.relativePath &&
        active.kind === entry.kind
      ) {
        return;
      }
      const ok = await flushActive();
      if (!ok) return;
      if (entry.kind === "other") {
        setActive(entry);
        setMdFrontmatter("");
        setMdValue("");
        setMdOriginal("");
        setCanvasDoc(null);
        setSavedCanvasJson("");
        setCanvasError(null);
        setLoadError(null);
        reveal(entry.relativePath);
        return;
      }
      try {
        if (entry.kind === "markdown") {
          const raw = await almacenIpc.readMarkdown(
            vault.path,
            entry.relativePath,
          );
          const { frontmatter, body } = splitFrontmatter(raw);
          setActive(entry);
          setMdFrontmatter(frontmatter);
          setMdValue(body);
          setMdOriginal(raw);
          setCanvasDoc(null);
          setSavedCanvasJson("");
          setCanvasError(null);
        } else {
          const doc = await almacenIpc.readCanvas(
            vault.path,
            entry.relativePath,
          );
          const normalized: CanvasDocument = {
            ...doc,
            nodes: Array.isArray(doc.nodes) ? doc.nodes : [],
            edges: Array.isArray(doc.edges) ? doc.edges : [],
          };
          setActive(entry);
          setCanvasDoc(normalized);
          setSavedCanvasJson(JSON.stringify(normalized));
          setMdFrontmatter("");
          setMdValue("");
          setMdOriginal("");
          setCanvasError(null);
        }
        setLoadError(null);
        reveal(entry.relativePath);
      } catch (err) {
        setLoadError(errorText(err));
      }
    },
    [vault, active, flushActive, reveal, toggleFolder],
  );

  // Guardado automático (configurable en Plugins) con un pequeño retardo.
  useEffect(() => {
    if (!autosave || !mdDirty || saving) return;
    const timer = window.setTimeout(() => {
      void saveMarkdownNow();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [autosave, mdDirty, saving, saveMarkdownNow]);

  useEffect(() => {
    if (!autosave || !canvasDirty || saving) return;
    const timer = window.setTimeout(() => {
      void saveCanvasNow();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [autosave, canvasDirty, saving, saveCanvasNow]);

  // Ctrl/Cmd+S guarda el documento activo.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "s") return;
      e.preventDefault();
      if (active?.kind === "markdown" && mdDirty) {
        void saveMarkdownNow();
      } else if (active?.kind === "canvas" && canvasDirty) {
        void saveCanvasNow();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active, mdDirty, canvasDirty, saveMarkdownNow, saveCanvasNow]);

  // Cerrar menú contextual con clic fuera o Escape.
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(null);
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  const startCreate = useCallback(
    (type: "markdown" | "canvas" | "folder", parent = "") => {
      if (parent) {
        setExpanded((prev) => new Set(prev).add(parent));
      }
      setMenu(null);
      setLoadError(null);
      setInline({ mode: "create", parent, type });
    },
    [],
  );

  const renameOrMove = useCallback(
    async (from: string, to: string): Promise<boolean> => {
      if (!vault || from === to) return true;
      const affectsActive =
        active !== null && isSameOrDescendant(active.relativePath, from);
      if (affectsActive) {
        const ok = await flushActive();
        if (!ok) return false;
      }
      try {
        await almacenIpc.renameEntry(vault.path, from, to);
        setActive((prev) => {
          if (!prev || !isSameOrDescendant(prev.relativePath, from)) {
            return prev;
          }
          const nextPath = replacePrefix(prev.relativePath, from, to);
          return { ...prev, relativePath: nextPath, name: baseName(nextPath) };
        });
        setExpanded((prev) => {
          const next = new Set<string>();
          for (const p of prev) next.add(replacePrefix(p, from, to));
          return next;
        });
        setInline(null);
        setMenu(null);
        setLoadError(null);
        await refreshListing(vault.path);
        return true;
      } catch (err) {
        setLoadError(errorText(err));
        return false;
      }
    },
    [vault, active, flushActive, refreshListing],
  );

  const handleMove = useCallback(
    async (from: string, targetFolder: string) => {
      if (!vault) return;
      const dest = joinRelative(targetFolder, baseName(from));
      if (dest === from || parentPath(from) === targetFolder) return;
      if (targetFolder && isSameOrDescendant(targetFolder, from)) return;
      if (entries.some((e) => e.relativePath === dest)) {
        setLoadError(`Ya existe «${baseName(from)}» en esa carpeta.`);
        return;
      }
      const affectsActive =
        active !== null && isSameOrDescendant(active.relativePath, from);
      const ok = await renameOrMove(from, dest);
      if (ok && targetFolder && (affectsActive || expanded.has(targetFolder))) {
        setExpanded((prev) => new Set(prev).add(targetFolder));
      }
    },
    [vault, entries, active, expanded, renameOrMove],
  );

  const submitInline = useCallback(
    async (request: InlineRequest, value: string): Promise<boolean> => {
      if (!vault) return false;
      const name = value.trim();
      const problem = validateName(name, t);
      if (problem) {
        setLoadError(problem);
        return false;
      }
      if (request.mode === "create") {
        let fileName = name;
        if (request.type === "markdown" && !/\.(md|txt)$/i.test(fileName)) {
          fileName = `${fileName}.md`;
        }
        if (request.type === "canvas" && !/\.canvas$/i.test(fileName)) {
          fileName = `${fileName}.canvas`;
        }
        const targetPath = joinRelative(request.parent, fileName);
        if (entries.some((e) => e.relativePath === targetPath)) {
          setLoadError(`Ya existe «${fileName}» en esa carpeta.`);
          return false;
        }
        try {
          if (request.type === "folder") {
            await almacenIpc.createFolder(vault.path, targetPath);
          } else if (request.type === "canvas") {
            await almacenIpc.saveCanvas(vault.path, targetPath, EMPTY_CANVAS);
          } else {
            await almacenIpc.saveMarkdown(vault.path, targetPath, "");
          }
          setInline(null);
          setLoadError(null);
          if (request.parent) {
            setExpanded((prev) => new Set(prev).add(request.parent));
          }
          const updated = await refreshListing(vault.path);
          if (request.type === "folder") {
            setExpanded((prev) => new Set(prev).add(targetPath));
          } else {
            const kind = request.type === "canvas" ? "canvas" : "markdown";
            const entry = updated?.find((e) => e.relativePath === targetPath) ?? {
              name: fileName,
              relativePath: targetPath,
              kind: kind as "markdown" | "canvas",
            };
            await openEntry(entry);
          }
          return true;
        } catch (err) {
          setLoadError(errorText(err));
          return false;
        }
      }

      const target = request.target;
      let newName = name;
      if (target.kind === "markdown" && /\.md$/i.test(target.name)) {
        if (!/\.(md|txt)$/i.test(newName)) newName = `${newName}.md`;
      } else if (target.kind === "canvas") {
        if (!/\.canvas$/i.test(newName)) newName = `${newName}.canvas`;
      }
      if (newName === target.name) {
        setInline(null);
        return true;
      }
      const parent = parentPath(target.relativePath);
      const destPath = joinRelative(parent, newName);
      if (entries.some((e) => e.relativePath === destPath)) {
        setLoadError(t("almacen.alreadyExists", { name: newName }));
        return false;
      }
      return renameOrMove(target.relativePath, destPath);
    },
    [vault, entries, openEntry, refreshListing, renameOrMove, t],
  );

  const startRename = useCallback((entry: AlmacenEntry) => {
    setMenu(null);
    setLoadError(null);
    setInline({ mode: "rename", target: entry });
    if (entry.kind === "folder") {
      setExpanded((prev) => new Set(prev).add(entry.relativePath));
    }
  }, []);

  const deleteEntry = useCallback(
    async (entry: AlmacenEntry) => {
      if (!vault) return;
      setMenu(null);
      const isFolder = entry.kind === "folder";
      const message = isFolder
        ? t("almacen.deleteFolderConfirm", { name: entry.name })
        : t("almacen.deleteConfirm", { name: entry.name });
      if (!window.confirm(message)) return;
      const affectsActive =
        active !== null && isSameOrDescendant(active.relativePath, entry.relativePath);
      if (affectsActive) {
        resetEditor();
        if (pendingSaves.current.size > 0) {
          await Promise.allSettled(Array.from(pendingSaves.current));
        }
      }
      try {
        await almacenIpc.deleteEntry(vault.path, entry.relativePath);
        setExpanded((prev) => {
          const next = new Set<string>();
          for (const p of prev) {
            if (!isSameOrDescendant(p, entry.relativePath)) next.add(p);
          }
          return next;
        });
        setInline((prev) =>
          prev?.mode === "rename" &&
          isSameOrDescendant(prev.target.relativePath, entry.relativePath)
            ? null
            : prev,
        );
        setLoadError(null);
        await refreshListing(vault.path);
      } catch (err) {
        setLoadError(errorText(err));
      }
    },
    [vault, active, resetEditor, refreshListing, t],
  );

  const openMenuAt = (event: ReactMouseEvent, target: AlmacenEntry | null) => {
    setMenu({ x: event.clientX, y: event.clientY, target });
  };

  if (!vault) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-6 text-center">
        <span className="inline-block px-2 py-0.5 text-[10px] uppercase tracking-wider rounded-full bg-accent-500/10 text-accent-600 dark:text-accent-400 border border-accent-500/30 mb-3">
          {t("almacen.pluginBadge")}
        </span>
        <p className="text-lg text-ink font-medium mb-1">
          {t("almacen.noVaultTitle")}
        </p>
        <p className="text-sm text-mute max-w-sm">
          {t("almacen.noVaultBody")}
        </p>
      </div>
    );
  }

  const activeEditable =
    active !== null && (active.kind === "markdown" || active.kind === "canvas");
  const menuWidth = 200;
  const menuHeight = menu
    ? menu.target === null
      ? 170
      : menu.target.kind === "folder"
        ? 210
        : 120
    : 0;
  const menuLeft = menu ? Math.max(8, Math.min(menu.x, window.innerWidth - menuWidth - 8)) : 0;
  const menuTop = menu ? Math.max(8, Math.min(menu.y, window.innerHeight - menuHeight - 8)) : 0;
  const menuFolder =
    menu?.target && menu.target.kind === "folder"
      ? menu.target.relativePath
      : "";

  return (
    <div className="flex h-full min-h-0">
      {/* Explorador único tipo Obsidian */}
      <div className="w-60 shrink-0 border-r border-line bg-surface flex flex-col min-h-0">
        <div className="px-3 pt-3 pb-2 border-b border-line shrink-0">
          <div className="min-w-0">
            <h3 className="text-xs font-bold text-mute uppercase tracking-wider">
              {t("almacen.title")}
            </h3>
            <p className="text-[11px] text-dim truncate" title={vault.path}>
              {vault.name}
            </p>
          </div>
          <div className="mt-2 flex items-center gap-0.5">
            <ToolButton
              title={t("almacen.newNoteTooltip")}
              onClick={() => startCreate("markdown", "")}
            >
              <NewNoteIcon />
            </ToolButton>
            <ToolButton
              title={t("almacen.newFolder")}
              onClick={() => startCreate("folder", "")}
            >
              <NewFolderIcon />
            </ToolButton>
            <ToolButton
              title={t("almacen.newCanvasTooltip")}
              onClick={() => startCreate("canvas", "")}
            >
              <NewCanvasIcon />
            </ToolButton>
            <span className="flex-1" />
            <ToolButton
              title={t("almacen.reloadTooltip")}
              onClick={() => void refreshListing(vault.path)}
            >
              <RefreshIcon />
            </ToolButton>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto min-h-0">
          <FileTree
            entries={entries}
            activePath={active?.relativePath ?? null}
            expanded={expanded}
            inline={inline}
            onSubmitInline={submitInline}
            onCancelInline={() => setInline(null)}
            onToggleFolder={toggleFolder}
            onOpen={(entry) => void openEntry(entry)}
            onEntryContextMenu={(e, entry) => {
              e.preventDefault();
              openMenuAt(e, entry);
            }}
            onRootContextMenu={(e) => openMenuAt(e, null)}
            onMove={handleMove}
          />
        </div>
      </div>

      {/* Contenido del archivo activo */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        <div className="h-12 px-4 border-b border-line flex items-center justify-between gap-3 shrink-0 bg-surface">
          <div className="min-w-0 flex items-center gap-2">
            {active ? (
              <>
                <span className="text-sm font-medium text-ink truncate">
                  {displayName(active)}
                </span>
                <span
                  className="text-[11px] text-mute truncate hidden sm:inline"
                  title={active.relativePath}
                >
                  {parentPath(active.relativePath) || "/"}
                </span>
              </>
            ) : (
              <span className="text-sm text-mute">
                {t("almacen.chooseFile")}
              </span>
            )}
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {activeEditable && (
              <span
                className={`text-[11px] ${
                  dirty
                    ? "text-accent-600 dark:text-accent-400"
                    : savedFlash
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-mute"
                }`}
              >
                {saving
                  ? "Guardando…"
                  : dirty
                    ? t("almacen.unsaved")
                    : savedFlash
                      ? t("almacen.saved")
                      : t("almacen.noChanges")}
              </span>
            )}
            {activeEditable && (
              <button
                type="button"
                onClick={() =>
                  void (active?.kind === "markdown"
                    ? saveMarkdownNow()
                    : saveCanvasNow())
                }
                disabled={!dirty || saving}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-accent-500/15 text-accent-600 dark:text-accent-400 hover:bg-accent-500/25 border border-accent-500/30 transition-colors disabled:opacity-40 disabled:cursor-default"
                title={t("almacen.saveShortcut")}
              >
                {t("almacen.save")}
              </button>
            )}
          </div>
        </div>

        {(loadError || canvasError) && (
          <div className="mx-4 mt-3 px-3 py-2 rounded-lg text-xs text-red-600 dark:text-red-400 bg-red-500/10 border border-red-500/30 break-words shrink-0">
            {loadError ?? canvasError}
          </div>
        )}

        {active?.kind === "markdown" ? (
          <div className="flex-1 min-h-0 flex flex-col">
            <div className="px-4 py-2 border-b border-line bg-surface/60 flex items-center gap-2 shrink-0">
              <span className="text-[11px] text-mute mr-1">Vista</span>
              {([
                ["wysiwyg", "WYSIWYG"],
                ["split", "Live"],
                ["source", "Código"],
              ] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMarkdownMode(id)}
                  className={`px-2 py-1 rounded text-[11px] border transition-colors ${
                    markdownMode === id
                      ? "bg-accent-500/15 text-accent-600 dark:text-accent-400 border-accent-500/30"
                      : "text-dim border-line hover:text-ink hover:bg-hover"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex-1 overflow-y-auto min-h-0">
              <MarkdownEditor
                key={active.relativePath}
                value={mdValue}
                onChange={setMdValue}
                fontSize={fontSize}
                mode={markdownMode}
              />
            </div>
          </div>
        ) : active?.kind === "canvas" && canvasDoc ? (
          <CanvasBoard
            key={active.relativePath}
            document={canvasDoc}
            onChange={(doc) => setCanvasDoc(doc)}
            showMinimap={showMinimap}
          />
        ) : active?.kind === "other" ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center gap-1.5">
            <p className="text-sm text-ink font-medium">{active.name}</p>
            <p className="text-xs text-mute max-w-sm">
              {t("almacen.unsupportedBody")}
            </p>
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center gap-3">
            <p className="text-sm text-mute">
              {t("almacen.emptySelectBody")}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => startCreate("markdown", "")}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-accent-500/15 text-accent-600 dark:text-accent-400 hover:bg-accent-500/25 border border-accent-500/30 transition-colors"
              >
                {t("almacen.newMarkdown")}
              </button>
              <button
                type="button"
                onClick={() => startCreate("canvas", "")}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-elevated text-dim hover:text-ink border border-line transition-colors"
              >
                {t("almacen.newCanvas")}
              </button>
              <button
                type="button"
                onClick={() => startCreate("folder", "")}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-elevated text-dim hover:text-ink border border-line transition-colors"
              >
                {t("almacen.newFolder")}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Menú contextual */}
      {menu && (
        <div
          className="fixed z-50 min-w-[190px] rounded-lg border border-line bg-surface shadow-xl py-1"
          style={{ left: menuLeft, top: menuTop }}
          onMouseDown={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
        >
          {menu.target === null ? (
            <>
              <MenuItem onClick={() => startCreate("markdown", "")}>
                {t("almacen.newMarkdown")}
              </MenuItem>
              <MenuItem onClick={() => startCreate("folder", "")}>
                {t("almacen.newFolder")}
              </MenuItem>
              <MenuItem onClick={() => startCreate("canvas", "")}>
                {t("almacen.newCanvas")}
              </MenuItem>
              <div className="my-1 border-t border-line" />
              <MenuItem
                onClick={() => {
                  setMenu(null);
                  void refreshListing(vault.path);
                }}
              >
                {t("almacen.reload")}
              </MenuItem>
            </>
          ) : menu.target.kind === "folder" ? (
            <>
              <MenuItem onClick={() => startCreate("markdown", menuFolder)}>
                {t("almacen.contextNewNoteHere")}
              </MenuItem>
              <MenuItem onClick={() => startCreate("folder", menuFolder)}>
                {t("almacen.contextNewFolderHere")}
              </MenuItem>
              <MenuItem onClick={() => startCreate("canvas", menuFolder)}>
                {t("almacen.contextNewCanvasHere")}
              </MenuItem>
              <div className="my-1 border-t border-line" />
              <MenuItem onClick={() => startRename(menu.target!)}>
                {t("almacen.rename")}
              </MenuItem>
              <MenuItem danger onClick={() => void deleteEntry(menu.target!)}>
                {t("almacen.delete")}
              </MenuItem>
            </>
          ) : (
            <>
              <MenuItem
                onClick={() => {
                  const target = menu.target;
                  setMenu(null);
                  if (target) void openEntry(target);
                }}
              >
                {t("almacen.open")}
              </MenuItem>
              <div className="my-1 border-t border-line" />
              <MenuItem onClick={() => startRename(menu.target!)}>
                {t("almacen.rename")}
              </MenuItem>
              <MenuItem danger onClick={() => void deleteEntry(menu.target!)}>
                {t("almacen.delete")}
              </MenuItem>
            </>
          )}
        </div>
      )}
    </div>
  );
}
