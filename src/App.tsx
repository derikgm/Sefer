import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useI18n } from "./i18n";
import { usePluginRegistry } from "./plugins/usePluginRegistry";
import { usePluginGeneration } from "./plugins/runtime";
import { applyTheme, getAutoSavePreference, getStoredTheme, loadTabsSession, nextTheme, saveAutoSavePreference, saveTabsSession, saveTheme, type Theme } from "./theme";
import { pluginSectionId, type FileEntry, type NoteCard, type OpenTab, type Section, type Vault } from "./types";
import type { PaletteCommand } from "./components/CommandPalette";
import CommandPalette from "./components/CommandPalette";
import IconRail from "./components/IconRail";
import Sidebar from "./components/Sidebar";
import NoteGrid from "./components/NoteGrid";
import NoteTabBar from "./components/NoteTabBar";
import Editor, { type EditorHandle } from "./components/Editor";
import UnsavedChangesDialog from "./components/UnsavedChangesDialog";
import TodosView from "./components/TodosView";
import PluginsView from "./components/PluginsView";
import PluginErrorBoundary from "./plugins/PluginErrorBoundary";

type PendingClose =
  | { kind: "tab"; id: string }
  | { kind: "tabs"; ids: string[]; vault?: Vault }
  | { kind: "window" };

export default function App() {
  const { t } = useI18n();
  const { plugins, tabs: pluginTabs, commands } = usePluginRegistry();
  const pluginGeneration = usePluginGeneration();
  const [section, setSection] = useState<Section>("notas");
  const [activeVault, setActiveVault] = useState<Vault | null>(null);
  const [tabs, setTabs] = useState<OpenTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [pendingClose, setPendingClose] = useState<PendingClose | null>(null);
  const [closeBusy, setCloseBusy] = useState(false);
  const [theme, setTheme] = useState<Theme>(() => getStoredTheme());
  const [autoSave, setAutoSave] = useState<boolean>(() => getAutoSavePreference());
  const handlesRef = useRef<Map<string, EditorHandle>>(new Map());
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const tabSeq = useRef(0);

  const activePluginTab = pluginTabs.find((tab) => pluginSectionId(tab.id) === section) ?? null;
  const ActivePluginComponent = activePluginTab?.component;

  useEffect(() => {
    if (section.startsWith("plugin:") && !activePluginTab) setSection("notas");
  }, [section, activePluginTab]);

  useEffect(() => {
    const onNavigate = (event: Event) => {
      const detail = (event as CustomEvent).detail as { tabId?: string; section?: Section } | undefined;
      if (detail?.section) setSection(detail.section);
      else if (detail?.tabId) setSection(pluginSectionId(detail.tabId));
    };
    window.addEventListener("sefer:navigate", onNavigate);
    return () => window.removeEventListener("sefer:navigate", onNavigate);
  }, []);

  useEffect(() => {
    applyTheme(theme);
    if (theme !== "system") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme("system");
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [theme]);

  const handleCycleTheme = () => {
    const next = nextTheme(theme);
    saveTheme(next);
    setTheme(next);
  };

  const handleToggleAutoSave = () => {
    const next = !autoSave;
    saveAutoSavePreference(next);
    setAutoSave(next);
  };

  const bumpRefresh = () => setRefreshKey((k) => k + 1);

  const registerHandle = useCallback((id: string, handle: EditorHandle | null) => {
    if (handle) handlesRef.current.set(id, handle);
    else handlesRef.current.delete(id);
  }, []);

  const handleDirtyChange = useCallback((id: string, dirty: boolean) => {
    setTabs((prev) => {
      const current = prev.find((tab) => tab.id === id);
      if (!current || current.dirty === dirty) return prev;
      return prev.map((tab) => (tab.id === id ? { ...tab, dirty } : tab));
    });
  }, []);

  const notifyNotesChanged = useCallback((renamed: boolean) => {
    window.dispatchEvent(new CustomEvent("sefer:notes-changed", { detail: { renamed } }));
  }, []);

  const handleSaveComplete = useCallback((id: string, newPath: string, newName: string) => {
    const previous = tabsRef.current.find((tab) => tab.id === id);
    const renamed = !!previous && previous.path !== newPath;
    setTabs((prev) =>
      prev.map((tab) =>
        tab.id === id ? { ...tab, path: newPath, name: newName, dirty: false } : tab,
      ),
    );
    // La cuadrícula no está montada mientras se edita; si hay una nota
    // renombrada o etiquetas nuevas, la barra lateral se actualiza sin
    // remontar nada ni reescanear el vault de forma bloqueante.
    notifyNotesChanged(renamed);
  }, [notifyNotesChanged]);

  // Persistir pestañas abiertas por vault (solo ruta/nombre; dirty no persiste).
  useEffect(() => {
    if (!activeVault) return;
    const session = {
      tabs: tabs.map((tab) => ({ path: tab.path, name: tab.name })),
      activePath: tabs.find((tab) => tab.id === activeTabId)?.path ?? null,
    };
    saveTabsSession(activeVault.path, session);
  }, [activeVault, tabs, activeTabId]);

  const removeTabs = useCallback((ids: string[]) => {
    const closing = new Set(ids);
    setTabs((prev) => prev.filter((tab) => !closing.has(tab.id)));
    setActiveTabId((current) => (current && closing.has(current) ? null : current));
  }, []);

  const switchVault = useCallback((vault: Vault) => {
    setTabs([]);
    setActiveTabId(null);
    setActiveVault(vault);
    setSelectedTag(null);
    bumpRefresh();
  }, []);

  // Restaurar pestañas al cambiar de vault; revalida que existan en disco.
  useEffect(() => {
    if (!activeVault) return;
    let cancelled = false;
    const restore = async () => {
      const stored = loadTabsSession(activeVault.path);
      if (stored.tabs.length === 0) return;
      const restored: OpenTab[] = [];
      for (const item of stored.tabs) {
        try {
          await invoke<string>("read_note", { path: item.path });
          restored.push({
            id: `note-${++tabSeq.current}`,
            path: item.path,
            name: item.name,
            dirty: false,
            autoSave,
          });
        } catch {
          // La nota ya no existe o no es legible; se omite.
        }
      }
      if (cancelled) return;
      setTabs(restored);
      const active = restored.find((t) => t.path === stored.activePath) ?? restored[restored.length - 1] ?? null;
      setActiveTabId(active?.id ?? null);
    };
    void restore();
    return () => {
      cancelled = true;
    };
    // autoSave solo define default de nuevas pestañas; no debe re-restaurar sesión.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeVault?.id, activeVault?.path]);

  const requestCloseTab = useCallback((id: string) => {
    const tab = tabs.find((item) => item.id === id);
    if (!tab) return;
    if (tab.dirty) {
      setPendingClose({ kind: "tab", id });
      return;
    }
    removeTabs([id]);
  }, [tabs, removeTabs]);

  const requestCloseAll = useCallback(() => {
    if (tabs.length === 0) return;
    if (tabs.some((tab) => tab.dirty)) {
      setPendingClose({ kind: "tabs", ids: tabs.map((tab) => tab.id) });
      return;
    }
    removeTabs(tabs.map((tab) => tab.id));
  }, [tabs, removeTabs]);

  const requestSwitchVault = useCallback((vault: Vault) => {
    if (tabs.some((tab) => tab.dirty)) {
      setPendingClose({ kind: "tabs", ids: tabs.map((tab) => tab.id), vault });
      return;
    }
    switchVault(vault);
  }, [tabs, switchVault]);

  const handleCloseAction = async (action: "save" | "discard") => {
    if (!pendingClose) return;
    setCloseBusy(true);
    try {
      const ids =
        pendingClose.kind === "tab"
          ? [pendingClose.id]
          : pendingClose.kind === "tabs"
            ? pendingClose.ids
            : tabsRef.current.map((tab) => tab.id);
      if (action === "save") {
        for (const id of ids) {
          const handle = handlesRef.current.get(id);
          if (handle && !(await handle.save())) return;
        }
      }
      if (pendingClose.kind === "window") {
        setPendingClose(null);
        // La destrucción cierra la ventana sin volver a disparar confirmación.
        await getCurrentWindow().destroy();
        return;
      }
      removeTabs(ids);
      if (pendingClose.kind === "tabs" && pendingClose.vault) {
        switchVault(pendingClose.vault);
      }
      setPendingClose(null);
    } finally {
      setCloseBusy(false);
    }
  };

  // Confirmar cierre de ventana si hay notas con cambios pendientes.
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void getCurrentWindow()
      .onCloseRequested((event) => {
        const dirtyTabs = tabsRef.current.filter((tab) => tab.dirty);
        if (dirtyTabs.length === 0) return;
        event.preventDefault();
        setPendingClose((current) => current ?? { kind: "window" });
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch((err) => {
        console.error("No se pudo registrar onCloseRequested:", err);
      });
    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  const openNote = useCallback((path: string, name: string) => {
    setSection("notas");
    const existing = tabs.find((tab) => tab.path === path);
    if (existing) {
      setActiveTabId(existing.id);
      return;
    }
    const id = `note-${++tabSeq.current}`;
    setTabs((prev) =>
      prev.some((tab) => tab.path === path)
        ? prev
        : [...prev, { id, path, name, dirty: false, autoSave }],
    );
    setActiveTabId(id);
  }, [tabs, autoSave]);

  const handleCreateNote = async () => {
    if (!activeVault) return;
    let name = prompt(t("app.promptNewNote"));
    if (!name) return;
    name = name.trim();
    if (!name) return;
    if (!/\.(md|txt)$/i.test(name)) name = `${name}.md`;

    const path = joinPath(activeVault.path, name);
    try {
      await invoke("create_note", { path });
      notifyNotesChanged(true);
      bumpRefresh();
      openNote(path, name);
    } catch (err) {
      console.error("Error creando nota:", err);
      alert(t("app.createNoteError", { error: String(err) }));
    }
  };

  const handleDeleteNote = async (filePath: string) => {
    if (!activeVault) return;
    if (!confirm(t("app.confirmDeleteNote"))) return;
    try {
      await invoke("delete_note", { path: filePath });
      removeTabs(tabs.filter((tab) => tab.path === filePath).map((tab) => tab.id));
      notifyNotesChanged(true);
      bumpRefresh();
    } catch (err) {
      console.error("Error borrando nota:", err);
      alert(t("app.deleteNoteError", { error: String(err) }));
    }
  };

  const handleOpenNoteFromGrid = (note: NoteCard) => {
    openNote(note.path, note.name);
  };

  const handleOpenFileFromSidebar = (file: FileEntry) => {
    if (!file.is_dir && /\.(md|txt)$/i.test(file.name)) openNote(file.path, file.name);
  };

  const handleOpenTodoNote = (notePath: string) => {
    if (!notePath) return;
    const parts = notePath.split(/[\\/]/);
    const name = parts[parts.length - 1] || notePath;
    openNote(notePath, name);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === "k") {
        e.preventDefault();
        setPaletteOpen((open) => !open);
      }
      if (section !== "notas" || pendingClose || paletteOpen) return;
      if (mod && key === "w" && activeTabId) {
        e.preventDefault();
        requestCloseTab(activeTabId);
      } else if (mod && (e.key === "Tab" || e.key === "PageDown" || e.key === "PageUp") && tabs.length > 1) {
        e.preventDefault();
        const index = tabs.findIndex((tab) => tab.id === activeTabId);
        const delta = e.key === "PageUp" ? -1 : 1;
        const next = index < 0 ? 0 : (index + delta + tabs.length) % tabs.length;
        setActiveTabId(tabs[next].id);
      } else if (mod && key === "n") {
        e.preventDefault();
        void handleCreateNote();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const themeLabel = t(`theme.${theme}` as "theme.light");
  const paletteCommands: PaletteCommand[] = [
    { id: "sefer:ir-notas", title: t("commandPalette.goNotes"), group: t("commandPalette.navGroup"), run: () => setSection("notas") },
    { id: "sefer:ir-todos", title: t("commandPalette.goTodos"), group: t("commandPalette.navGroup"), run: () => setSection("todos") },
    { id: "sefer:ir-plugins", title: t("commandPalette.goPlugins"), group: t("commandPalette.navGroup"), run: () => setSection("plugins") },
    ...tabs.map((tab) => ({
      id: `sefer:tab-${tab.id}`,
      title: t("commandPalette.openNoteTab", { name: tab.name }),
      group: t("commandPalette.tabsGroup"),
      subtitle: tab.path,
      run: () => {
        setSection("notas");
        setActiveTabId(tab.id);
      },
    })),
    ...pluginTabs.map((tab) => ({
      id: `sefer:abrir-${tab.id}`,
      title: t("commandPalette.openPlugin", { name: tab.label }),
      group: t("commandPalette.navGroup"),
      subtitle: t("commandPalette.pluginSubtitle"),
      run: () => setSection(pluginSectionId(tab.id)),
    })),
    { id: "sefer:cambiar-tema", title: t("commandPalette.toggleTheme", { label: themeLabel }), group: t("commandPalette.appGroup"), run: handleCycleTheme },
    { id: "sefer:guardado-automatico", title: autoSave ? t("commandPalette.disableAutosave") : t("commandPalette.enableAutosave"), group: t("commandPalette.appGroup"), run: handleToggleAutoSave },
    ...commands.map((command) => ({
      id: `plugin:${command.id}`,
      title: command.title,
      group: t("commandPalette.pluginsGroup"),
      subtitle: plugins.find((p) => p.id === command.pluginId)?.name ?? command.pluginId,
      run: command.run,
    })),
  ];

  const pendingTab = pendingClose?.kind === "tab" ? tabs.find((tab) => tab.id === pendingClose.id) : null;
  const dirtyCount = tabs.filter((tab) => tab.dirty).length;
  const closeDialog = pendingClose
    ? pendingClose.kind === "tab"
      ? {
          title: t("tabs.confirmCloseTitle", { name: pendingTab?.name ?? "" }),
          body: t("tabs.confirmCloseBody"),
          saveLabel: t("tabs.saveAndClose"),
          discardLabel: t("tabs.discardAndClose"),
        }
      : pendingClose.kind === "window"
        ? {
            title: t("tabs.confirmCloseWindowTitle"),
            body: t("tabs.confirmCloseWindowBody", { count: dirtyCount }),
            saveLabel: t("tabs.saveAllAndQuit"),
            discardLabel: t("tabs.discardAllAndQuit"),
          }
      : pendingClose.vault
        ? {
            title: t("tabs.confirmSwitchVaultTitle"),
            body: t("tabs.confirmSwitchVaultBody", { count: dirtyCount }),
            saveLabel: t("tabs.saveAllAndSwitch"),
            discardLabel: t("tabs.discardAllAndSwitch"),
          }
        : {
            title: t("tabs.confirmCloseAllTitle"),
            body: t("tabs.confirmCloseAllBody", { count: dirtyCount }),
            saveLabel: t("tabs.saveAllAndClose"),
            discardLabel: t("tabs.discardAllAndClose"),
          }
    : null;

  return (
    <div className="flex h-screen bg-base text-ink overflow-hidden">
      <IconRail section={section} onSectionChange={setSection} theme={theme} onCycleTheme={handleCycleTheme} autoSave={autoSave} onToggleAutoSave={handleToggleAutoSave} />

      {(section === "notas" || section === "todos") && (
        <Sidebar
          section={section}
          activeVault={activeVault}
          setActiveVault={requestSwitchVault}
          onOpenFile={handleOpenFileFromSidebar}
          selectedTag={selectedTag}
          onSelectTag={setSelectedTag}
        />
      )}

      <main className="flex-1 flex flex-col overflow-hidden min-w-0">
        {/* El workspace de notas permanece montado al cambiar de sección para no perder cambios pendientes. */}
        <div className={section === "notas" ? "flex flex-col flex-1 min-h-0 overflow-hidden" : "hidden"}>
          <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
            {activeVault && tabs.length > 0 && (
              <NoteTabBar
                tabs={tabs}
                activeTabId={activeTabId}
                autoSave={autoSave}
                onActivate={setActiveTabId}
                onClose={requestCloseTab}
                onCloseAll={requestCloseAll}
              />
            )}

            {activeVault && tabs.length > 0 && (
              <div className="flex-1 min-h-0 overflow-hidden">
                {tabs.map((tab) => (
                  <div key={tab.id} className={tab.id === activeTabId ? "h-full" : "hidden"}>
                    <Editor
                      filePath={tab.path}
                      fileName={tab.name}
                      vaultPath={activeVault.path}
                      autoSave={autoSave}
                      active={section === "notas" && tab.id === activeTabId}
                      tabId={tab.id}
                      onClose={() => requestCloseTab(tab.id)}
                      onSaveComplete={(newPath, newName) => handleSaveComplete(tab.id, newPath, newName)}
                      onDirtyChange={(dirty) => handleDirtyChange(tab.id, dirty)}
                      registerHandle={registerHandle}
                    />
                  </div>
                ))}
              </div>
            )}

            {activeVault && activeTabId === null && (
              <div className="flex-1 min-h-0 min-w-0 overflow-hidden p-6 flex flex-col">
                <NoteGrid key={`${activeVault.id}-${refreshKey}`} vault={activeVault} selectedTag={selectedTag} onOpenNote={handleOpenNoteFromGrid} onDeleteNote={(p) => void handleDeleteNote(p)} onCreateNote={() => void handleCreateNote()} />
              </div>
            )}

            {!activeVault && (
              <div className="flex flex-col items-center justify-center h-full text-mute p-6 text-center">
                <svg className="w-16 h-16 mb-4 opacity-30" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                </svg>
                <p className="text-lg mb-2 text-dim">{t("app.welcomeTitle")}</p>
                <p className="text-sm">{t("app.welcomeBody")}</p>
              </div>
            )}
          </div>
        </div>

        <div className={section === "notas" ? "hidden" : "flex-1 overflow-hidden"}>
          {section === "plugins" ? (
            <PluginsView onOpenTab={(tabId) => setSection(pluginSectionId(tabId))} />
          ) : section === "todos" ? (
            <TodosView activeVault={activeVault} onOpenNote={handleOpenTodoNote} />
          ) : activePluginTab && ActivePluginComponent ? (
            <div data-sefer-plugin={activePluginTab.pluginId} className="h-full">
              <PluginErrorBoundary
                key={`${activePluginTab.id}:${pluginGeneration}`}
                pluginId={activePluginTab.pluginId}
                label={activePluginTab.label}
              >
                <ActivePluginComponent vault={activeVault} />
              </PluginErrorBoundary>
            </div>
          ) : section.startsWith("plugin:") ? null : null}
        </div>
      </main>

      {closeDialog && (
        <UnsavedChangesDialog
          title={closeDialog.title}
          body={closeDialog.body}
          saveLabel={closeDialog.saveLabel}
          discardLabel={closeDialog.discardLabel}
          busy={closeBusy}
          onSave={() => void handleCloseAction("save")}
          onDiscard={() => void handleCloseAction("discard")}
          onCancel={() => setPendingClose(null)}
        />
      )}

      <CommandPalette open={paletteOpen} commands={paletteCommands} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}

function joinPath(dir: string, name: string): string {
  const sep = dir.includes("\\") ? "\\" : "/";
  return dir.endsWith(sep) ? `${dir}${name}` : `${dir}${sep}${name}`;
}
