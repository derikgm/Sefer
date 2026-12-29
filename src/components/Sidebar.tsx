import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { Vault, Section, FileEntry } from "../types";
import type { TodoList } from "../todos/ipc";
import {
  createTodoList,
  deleteTodoList,
  listTodoLists,
  listTodos,
} from "../todos/ipc";
import {
  SELECTED_LIST_STORAGE_KEY,
  emitSelectTodoList,
  onActiveTodoList,
  onTodosChanged,
} from "../todos/bus";
import { useI18n } from "../i18n";

interface SidebarProps {
  section: Section;
  activeVault: Vault | null;
  setActiveVault: (vault: Vault) => void;
  onOpenFile?: (file: FileEntry) => void;
  selectedTag: string | null;
  onSelectTag: (tag: string | null) => void;
}

function truncatePath(p: string, max: number = 34): string {
  if (p.length <= max) return p;
  return "…" + p.slice(-(max - 1));
}

export default function Sidebar({
  section,
  activeVault,
  setActiveVault,
  onOpenFile,
  selectedTag,
  onSelectTag,
}: SidebarProps) {
  const { t } = useI18n();
  const [vaults, setVaults] = useState<Vault[]>([]);
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [tagsExpanded, setTagsExpanded] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [todoLists, setTodoLists] = useState<TodoList[]>([]);
  const [todoPending, setTodoPending] = useState<Record<string, number>>({});
  const [todoSelected, setTodoSelected] = useState<string | null>(() => {
    try {
      return localStorage.getItem(SELECTED_LIST_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [addingList, setAddingList] = useState(false);
  const [newListName, setNewListName] = useState("");
  const [newListColor, setNewListColor] = useState("#f59e0b");
  const [listBusy, setListBusy] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const MAX_VISIBLE_TAGS = 5;

  const loadVaults = async () => {
    try {
      const result = await invoke<Vault[]>("list_vaults");
      setVaults(result);
    } catch (err) {
      console.error("Error cargando vaults:", err);
    }
  };

  const loadFiles = async (path: string) => {
    try {
      const result = await invoke<FileEntry[]>("scan_vault", { path });
      setFiles(result);
    } catch (err) {
      console.error("Error escaneando vault:", err);
    }
  };

  const loadTags = async (path: string) => {
    try {
      const result = await invoke<string[]>("get_all_tags", {
        vaultPath: path,
      });
      setTags(result);
    } catch (err) {
      console.error("Error cargando tags:", err);
    }
  };

  const handlePickVault = async () => {
    if (picking) return;
    setPicking(true);
    try {
      const selected = await open({
        directory: true,
        multiple: false,
        title: t("sidebar.pickVaultTitle"),
      });
      if (typeof selected !== "string") return;

      const vault = await invoke<Vault>("add_vault", { path: selected });
      await loadVaults();
      setActiveVault(vault);
      setMenuOpen(false);
    } catch (err) {
      console.error("Error añadiendo vault:", err);
      alert(t("sidebar.addVaultError", { error: String(err) }));
    } finally {
      setPicking(false);
    }
  };

  const handleTriggerClick = () => {
    if (vaults.length === 0) {
      void handlePickVault();
    } else {
      setMenuOpen((openMenu) => !openMenu);
    }
  };

  useEffect(() => {
    void loadVaults();
  }, []);

  useEffect(() => {
    if (activeVault) {
      setTagsExpanded(false);
      void loadFiles(activeVault.path);
      void loadTags(activeVault.path);
    } else {
      setFiles([]);
      setTags([]);
      setTagsExpanded(false);
    }
  }, [activeVault]);

  useEffect(() => {
    if (!activeVault) return;
    let unlisten: (() => void) | undefined;
    let filesTimer: number | undefined;
    let tagsTimer: number | undefined;
    const path = activeVault.path;
    const scheduleFiles = () => {
      if (filesTimer) window.clearTimeout(filesTimer);
      filesTimer = window.setTimeout(() => void loadFiles(path), 350);
    };
    const scheduleTags = () => {
      if (tagsTimer) window.clearTimeout(tagsTimer);
      tagsTimer = window.setTimeout(() => void loadTags(path), 150);
    };
    listen<string>("vault-changed", (event) => {
      if (event.payload === path) {
        scheduleFiles();
        scheduleTags();
      }
    }).then((fn) => {
      unlisten = fn;
    });
    const onLocalChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ renamed?: boolean }>).detail;
      // Un guardado normal solo puede cambiar etiquetas; escanear el árbol
      // de archivos se reserva para altas, bajas y renombrados.
      if (detail?.renamed) scheduleFiles();
      scheduleTags();
    };
    window.addEventListener("sefer:notes-changed", onLocalChanged);
    return () => {
      if (filesTimer) window.clearTimeout(filesTimer);
      if (tagsTimer) window.clearTimeout(tagsTimer);
      window.removeEventListener("sefer:notes-changed", onLocalChanged);
      if (unlisten) unlisten();
    };
  }, [activeVault]);

  // Listas de Todos: cargar al entrar en la sección y escuchar cambios.
  useEffect(() => {
    if (section !== "todos") return;
    let cancelled = false;
    let unlistenTauri: (() => void) | undefined;
    const loadTodoLists = async () => {
      try {
        const [ls, ts] = await Promise.all([listTodoLists(), listTodos(null)]);
        if (cancelled) return;
        setTodoLists(ls);
        const counts: Record<string, number> = {};
        for (const t of ts) {
          if (!t.done) counts[t.listId] = (counts[t.listId] ?? 0) + 1;
        }
        setTodoPending(counts);
        setTodoSelected((prev) => {
          if (prev && !ls.some((l) => l.id === prev)) {
            try {
              localStorage.removeItem(SELECTED_LIST_STORAGE_KEY);
            } catch {
              /* ignore */
            }
            return null;
          }
          return prev;
        });
      } catch (err) {
        console.error("Error cargando listas de Todos:", err);
      }
    };
    void loadTodoLists();
    const offBus = onTodosChanged(() => void loadTodoLists());
    const offActive = onActiveTodoList(setTodoSelected);
    listen("todos:changed", () => void loadTodoLists())
      .then((fn) => {
        if (cancelled) fn();
        else unlistenTauri = fn;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      offBus();
      offActive();
      if (unlistenTauri) unlistenTauri();
    };
  }, [section]);

  const handleSelectTodoList = (id: string | null) => {
    setTodoSelected(id);
    try {
      if (id) localStorage.setItem(SELECTED_LIST_STORAGE_KEY, id);
      else localStorage.removeItem(SELECTED_LIST_STORAGE_KEY);
    } catch {
      /* ignore */
    }
    emitSelectTodoList(id);
  };

  const handleCreateTodoList = async () => {
    const name = newListName.trim();
    if (!name || listBusy) return;
    setListBusy(true);
    try {
      const created = await createTodoList(name, newListColor);
      setNewListName("");
      setAddingList(false);
      setTodoLists((prev) => [...prev, created]);
      handleSelectTodoList(created.id);
    } catch (err) {
      console.error("Error creando lista:", err);
      alert(t("sidebar.createListError", { error: String(err) }));
    } finally {
      setListBusy(false);
    }
  };

  const handleDeleteTodoList = async (list: TodoList) => {
    if (!confirm(t("sidebar.deleteListConfirm", { name: list.name }))) return;
    try {
      await deleteTodoList(list.id);
      if (todoSelected === list.id) handleSelectTodoList(null);
      setTodoLists((prev) => prev.filter((l) => l.id !== list.id));
    } catch (err) {
      console.error("Error borrando lista:", err);
      alert(t("sidebar.deleteListError", { error: String(err) }));
    }
  };

  const todoPendingTotal = Object.values(todoPending).reduce((a, b) => a + b, 0);

  // Si el tag seleccionado desaparece del vault, volver a "Todas".
  useEffect(() => {
    if (selectedTag && !tags.includes(selectedTag)) {
      onSelectTag(null);
    }
  }, [tags, selectedTag, onSelectTag]);

  // Cerrar el menú al hacer clic fuera o pulsar Escape.
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  const hasHiddenTags = tags.length > MAX_VISIBLE_TAGS;
  const visibleTags =
    hasHiddenTags && !tagsExpanded
      ? selectedTag && !tags.slice(0, MAX_VISIBLE_TAGS).includes(selectedTag)
        ? [...tags.slice(0, MAX_VISIBLE_TAGS), selectedTag]
        : tags.slice(0, MAX_VISIBLE_TAGS)
      : tags;

  return (
    <aside className="w-64 bg-surface border-r border-line flex flex-col h-full min-h-0 shrink-0">
      {/* Nombre de la aplicación */}
      <div className="h-14 px-4 flex items-center border-b border-line shrink-0">
        <span className="text-lg font-bold text-accent-600 dark:text-accent-400 tracking-tight">
          Sefer
        </span>
      </div>

      {section === "notas" ? (
        <>
          <div className="flex-1 overflow-y-auto p-2 min-h-0">
            {activeVault ? (
              <>
                {/* Filtro por etiquetas */}
                <div className="flex items-center justify-between gap-2 px-2 pt-1 mb-2">
                  <h3 className="text-xs font-bold text-mute uppercase tracking-wider">
                    {t("sidebar.tags")}
                  </h3>
                  {hasHiddenTags && (
                    <button
                      type="button"
                      onClick={() => setTagsExpanded((v) => !v)}
                      className="text-[10px] font-medium text-accent-600 dark:text-accent-400 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 rounded"
                      aria-expanded={tagsExpanded}
                      title={
                        tagsExpanded
                          ? t("sidebar.tagsCollapse")
                          : t("sidebar.tagsShowAll", { count: tags.length })
                      }
                    >
                      {tagsExpanded
                        ? t("sidebar.collapse")
                        : t("sidebar.showAll", { count: tags.length })}
                    </button>
                  )}
                </div>
                <ul className="space-y-0.5 mb-4">
                  <li>
                    <button
                      type="button"
                      onClick={() => onSelectTag(null)}
                      className={`w-full text-left text-xs px-2 py-1.5 rounded truncate transition-colors ${
                        selectedTag === null
                          ? "bg-accent-500/15 text-accent-600 dark:text-accent-400 font-medium"
                          : "text-dim hover:text-ink hover:bg-hover"
                      }`}
                    >
                      {t("sidebar.all")}
                    </button>
                  </li>
                  {visibleTags.map((tag) => (
                    <li key={tag}>
                      <button
                        type="button"
                        onClick={() =>
                          onSelectTag(tag === selectedTag ? null : tag)
                        }
                        className={`w-full text-left text-xs px-2 py-1.5 rounded truncate transition-colors ${
                          selectedTag === tag
                            ? "bg-accent-500/15 text-accent-600 dark:text-accent-400 font-medium"
                            : "text-dim hover:text-ink hover:bg-hover"
                        }`}
                        title={`#${tag}`}
                      >
                        #{tag}
                      </button>
                    </li>
                  ))}
                </ul>

                {/* Explorador de archivos */}
                <h3 className="text-xs font-bold text-mute uppercase tracking-wider mb-2 px-2 pt-2 border-t border-line">
                  {t("sidebar.explorer")}
                </h3>
                {files.length === 0 ? (
                  <p className="px-2 text-xs text-mute mb-2">
                    {t("sidebar.emptyFolder")}
                  </p>
                ) : (
                  <ul className="space-y-0.5 pb-2">
                    {files.map((file, idx) => (
                      <li key={`${file.path}-${idx}`}>
                        <button
                          type="button"
                          disabled={file.is_dir}
                          onClick={() => onOpenFile?.(file)}
                          className={`w-full text-left text-xs px-2 py-1.5 rounded truncate transition-colors ${
                            file.is_dir
                              ? "text-mute cursor-default"
                              : "text-dim hover:text-ink hover:bg-hover"
                          }`}
                          title={file.path}
                        >
                          {file.is_dir ? "📁 " : "📄 "}
                          {file.name}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <div className="p-3 text-xs text-mute">
                {t("sidebar.noActiveVault")}
              </div>
            )}
          </div>

          {/* Selector de vault en la parte inferior */}
          <div ref={menuRef} className="relative border-t border-line p-2">
            {menuOpen && (
              <div className="absolute bottom-full left-2 right-2 mb-1 bg-surface border border-line rounded-lg shadow-xl shadow-black/10 dark:shadow-black/40 overflow-hidden z-50">
                <div className="max-h-56 overflow-y-auto py-1">
                  {vaults.map((v) => (
                    <button
                      key={v.id}
                      onClick={() => {
                        setActiveVault(v);
                        setMenuOpen(false);
                      }}
                      className={`w-full text-left px-3 py-2 transition-colors ${
                        activeVault?.id === v.id
                          ? "bg-accent-500/10 text-accent-600 dark:text-accent-400"
                          : "text-ink hover:bg-hover"
                      }`}
                    >
                      <span className="block text-sm font-medium truncate">
                        {v.name}
                      </span>
                      <span
                        className="block text-[10px] text-mute truncate"
                        title={v.path}
                      >
                        {truncatePath(v.path)}
                      </span>
                    </button>
                  ))}
                </div>
                <div className="border-t border-line p-1">
                  <button
                    onClick={() => void handlePickVault()}
                    disabled={picking}
                    className="w-full text-left px-3 py-2 text-sm text-accent-600 dark:text-accent-400 hover:bg-hover rounded flex items-center gap-2 transition-colors disabled:opacity-50"
                  >
                    <span>+</span>
                    <span>
                      {picking ? t("sidebar.opening") : t("sidebar.addVault")}
                    </span>
                  </button>
                </div>
              </div>
            )}

            <button
              onClick={handleTriggerClick}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-left hover:bg-hover transition-colors group"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
            >
              {activeVault ? (
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-ink truncate">
                    {activeVault.name}
                  </span>
                  <span
                    className="block text-[10px] text-mute truncate"
                    title={activeVault.path}
                  >
                    {truncatePath(activeVault.path)}
                  </span>
                </span>
              ) : (
                <span className="text-sm text-dim truncate">
                  {picking ? t("sidebar.opening") : t("sidebar.addVaultAction")}
                </span>
              )}
              {vaults.length > 0 && (
                <svg
                  className={`w-4 h-4 text-mute shrink-0 transition-transform ${
                    menuOpen ? "rotate-180" : ""
                  }`}
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M5 15l7-7 7 7"
                  />
                </svg>
              )}
            </button>
          </div>
        </>
      ) : (
        /* Sección Todos: listas de tareas */
        <div className="flex-1 overflow-y-auto p-2 min-h-0 flex flex-col">
          <div className="flex items-center justify-between gap-2 px-2 pt-1 mb-2">
            <h3 className="text-xs font-bold text-mute uppercase tracking-wider">
              {t("sidebar.lists")}
            </h3>
            <button
              type="button"
              onClick={() => setAddingList((v) => !v)}
              title={t("sidebar.newList")}
              aria-label={t("sidebar.newList")}
              className="p-1 rounded text-mute hover:text-ink hover:bg-hover transition-colors"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M12 5v14M5 12h14" />
              </svg>
            </button>
          </div>

          {addingList && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleCreateTodoList();
              }}
              className="px-2 mb-2 space-y-1.5"
            >
              <input
                autoFocus
                type="text"
                value={newListName}
                onChange={(e) => setNewListName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setAddingList(false);
                    setNewListName("");
                  }
                }}
                placeholder={t("sidebar.listName")}
                className="w-full px-2 py-1.5 rounded-md border border-line bg-base text-xs text-ink placeholder:text-mute focus:outline-none focus:ring-2 focus:ring-accent-500/60"
              />
              <div className="flex items-center gap-1.5">
                <input
                  type="color"
                  value={newListColor}
                  onChange={(e) => setNewListColor(e.target.value)}
                  aria-label={t("sidebar.listColor")}
                  className="w-7 h-7 rounded border border-line bg-base cursor-pointer p-0.5"
                />
                <button
                  type="submit"
                  disabled={!newListName.trim() || listBusy}
                  className="flex-1 px-2 py-1 rounded-md bg-accent-500 text-accent-ink text-xs font-medium hover:bg-accent-600 disabled:opacity-50 transition-colors"
                >
                  {listBusy ? t("sidebar.creating") : t("common.create")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddingList(false);
                    setNewListName("");
                  }}
                  className="px-2 py-1 rounded-md text-xs text-dim hover:text-ink hover:bg-hover transition-colors"
                >
                  {t("common.cancel")}
                </button>
              </div>
            </form>
          )}

          <ul className="space-y-0.5">
            <li>
              <button
                type="button"
                onClick={() => handleSelectTodoList(null)}
                className={`w-full flex items-center gap-2 text-left text-xs px-2 py-1.5 rounded transition-colors ${
                  todoSelected === null
                    ? "bg-accent-500/15 text-accent-600 dark:text-accent-400 font-medium"
                    : "text-dim hover:text-ink hover:bg-hover"
                }`}
              >
                <svg className="w-3.5 h-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={1.8}
                    d="M4 6h16M4 12h16M4 18h10"
                  />
                </svg>
                <span className="flex-1 truncate">
                  {t("sidebar.allLists")}
                </span>
                {todoPendingTotal > 0 && (
                  <span className="text-[10px] text-mute">{todoPendingTotal}</span>
                )}
              </button>
            </li>
            {todoLists.map((list) => {
              const active = todoSelected === list.id;
              return (
                <li key={list.id} className="group flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => handleSelectTodoList(list.id)}
                    title={list.name}
                    className={`flex-1 min-w-0 flex items-center gap-2 text-left text-xs px-2 py-1.5 rounded transition-colors ${
                      active
                        ? "bg-accent-500/15 text-accent-600 dark:text-accent-400 font-medium"
                        : "text-dim hover:text-ink hover:bg-hover"
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: list.color ?? "#f59e0b" }}
                    />
                    <span className="flex-1 truncate">{list.name}</span>
                    {(todoPending[list.id] ?? 0) > 0 && (
                      <span className="text-[10px] text-mute">
                        {todoPending[list.id]}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteTodoList(list)}
                    title={t("sidebar.deleteList")}
                    aria-label={t("sidebar.deleteList", { name: list.name })}
                    className="p-1 rounded text-mute hover:text-red-500 hover:bg-red-500/10 opacity-0 group-hover:opacity-100 focus:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500 transition"
                  >
                    <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 6l12 12M18 6L6 18" />
                    </svg>
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="mt-auto pt-4 px-2">
            <p className="text-[10px] text-mute leading-relaxed border-t border-line pt-3">
              {t("sidebar.remindersFooterShort")}
            </p>
          </div>
        </div>
      )}
    </aside>
  );
}
