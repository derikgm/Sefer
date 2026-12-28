import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open, save } from "@tauri-apps/plugin-dialog";
import type { Vault } from "../types";
import type { FiredReminder, SchedulerInfo, Todo, TodoList } from "../todos/ipc";
import {
  createTodo,
  deleteTodo,
  exportIcs,
  getTimezone,
  importIcs,
  listTodoLists,
  listTodos,
  schedulerInfo,
  setTodoDone,
} from "../todos/ipc";
import {
  addLocalDays,
  endOfDayEpoch,
  formatDateTime,
  localDayKeyFromDate,
  startOfLocalDay,
} from "../todos/date";
import { SELECTED_LIST_STORAGE_KEY, emitActiveTodoList, onSelectTodoList } from "../todos/bus";
import { useI18n } from "../i18n";
import TodoEditorModal from "./todos/TodoEditorModal";
import TodoGroups from "./todos/TodoGroups";
import MonthCalendar from "./todos/MonthCalendar";

interface TodosViewProps {
  activeVault: Vault | null;
  onOpenNote: (path: string) => void;
}

type Filter = "pendientes" | "hoy" | "proximas" | "vencidas" | "completadas";
type ViewMode = "lista" | "calendario";
type ToastTone = "info" | "success" | "error" | "reminder";

interface ToastItem {
  id: number;
  title: string;
  body: string;
  tone: ToastTone;
}

const REMINDER_NOTICE_KEY = "sefer_todos_reminder_notice_dismissed";

const TOAST_STYLES: Record<ToastTone, string> = {
  info: "border-line bg-surface",
  success: "border-emerald-500/40 bg-surface",
  error: "border-red-500/40 bg-surface",
  reminder: "border-accent-500/60 bg-surface",
};
const TOAST_ICON: Record<ToastTone, string> = {
  info: "text-accent-500",
  success: "text-emerald-500",
  error: "text-red-500",
  reminder: "text-accent-500",
};

export default function TodosView({ activeVault, onOpenNote }: TodosViewProps) {
  const { t } = useI18n();
  const [lists, setLists] = useState<TodoList[]>([]);
  const [todos, setTodos] = useState<Todo[]>([]);
  const [selectedListId, setSelectedListId] = useState<string | null>(() => {
    try { return localStorage.getItem(SELECTED_LIST_STORAGE_KEY); } catch { return null; }
  });
  const [filter, setFilter] = useState<Filter>("pendientes");
  const [viewMode, setViewMode] = useState<ViewMode>("lista");
  const [quickTitle, setQuickTitle] = useState("");
  const [quickBusy, setQuickBusy] = useState(false);
  const [clock, setClock] = useState(() => Math.floor(Date.now() / 1000));
  const [scheduler, setScheduler] = useState<SchedulerInfo | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [editor, setEditor] = useState<{ todo: Todo | null; defaultDueAt: number | null } | null>(null);
  const [noteOptions, setNoteOptions] = useState<{ name: string; path: string }[]>([]);
  const [calendar, setCalendar] = useState(() => { const d = new Date(); return { year: d.getFullYear(), monthIndex: d.getMonth() }; });
  const [selectedDay, setSelectedDay] = useState(() => localDayKeyFromDate(new Date()));
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reminderNoticeDismissed, setReminderNoticeDismissed] = useState<boolean>(() => {
    try { return localStorage.getItem(REMINDER_NOTICE_KEY) === "1"; } catch { return false; }
  });
  const toastSeq = useRef(0);
  const timers = useRef<number[]>([]);

  const dismissReminderNotice = () => {
    setReminderNoticeDismissed(true);
    try { localStorage.setItem(REMINDER_NOTICE_KEY, "1"); } catch { /* ignore */ }
  };

  const pushToast = useCallback((title: string, body = "", tone: ToastTone = "info", ttl = 6000) => {
    const id = ++toastSeq.current;
    setToasts((prev) => [...prev.slice(-3), { id, title, body, tone }]);
    const timer = window.setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), ttl);
    timers.current.push(timer);
  }, []);

  useEffect(() => {
    const list = timers.current;
    return () => { for (const tmr of list) window.clearTimeout(tmr); };
  }, []);

  const load = useCallback(async () => {
    try {
      const [ls, ts] = await Promise.all([listTodoLists(), listTodos(null)]);
      setLists(ls);
      setTodos(ts);
      setLoadError(null);
      setSelectedListId((prev) => {
        if (prev && !ls.some((l) => l.id === prev)) {
          try { localStorage.removeItem(SELECTED_LIST_STORAGE_KEY); } catch { /* ignore */ }
          return null;
        }
        return prev;
      });
    } catch (err) {
      console.error("Error cargando Todos:", err);
      setLoadError(String(err));
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
    schedulerInfo().then(setScheduler).catch(() => {});
  }, [load]);

  useEffect(() => {
    const id = window.setInterval(() => setClock(Math.floor(Date.now() / 1000)), 30000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => onSelectTodoList((id) => {
    setSelectedListId(id);
    try {
      if (id) localStorage.setItem(SELECTED_LIST_STORAGE_KEY, id);
      else localStorage.removeItem(SELECTED_LIST_STORAGE_KEY);
    } catch { /* ignore */ }
  }), []);

  useEffect(() => {
    let cancelled = false;
    const unlisteners: (() => void)[] = [];
    const setup = async () => {
      try {
        const u1 = await listen("todos:changed", () => { void load(); });
        const u2 = await listen<FiredReminder>("reminder:fired", (event) => {
          const item = event.payload;
          const title = item.todo?.title ?? t("todos.reminderTitleFallback");
          const body = item.todo?.notes?.trim() || t("todos.reminderBodyFallback");
          pushToast(title, body, "reminder", 12000);
          setClock(Math.floor(Date.now() / 1000));
          void load();
        });
        if (cancelled) { u1(); u2(); } else { unlisteners.push(u1, u2); }
      } catch { /* fuera de Tauri */ }
    };
    void setup();
    return () => { cancelled = true; unlisteners.forEach((fn) => fn()); };
  }, [load, pushToast, t]);

  useEffect(() => {
    if (!editor || !activeVault) { setNoteOptions([]); return; }
    let cancelled = false;
    invoke<{ name: string; path: string }[]>("get_notes_with_tags", { vaultPath: activeVault.path })
      .then((rows) => { if (!cancelled) setNoteOptions(rows.map((r) => ({ name: r.name, path: r.path }))); })
      .catch(() => { if (!cancelled) setNoteOptions([]); });
    return () => { cancelled = true; };
  }, [editor, activeVault]);

  const now = clock;
  const filters: { id: Filter; label: string }[] = [
    { id: "pendientes", label: t("todos.filterPending") },
    { id: "hoy", label: t("todos.filterToday") },
    { id: "proximas", label: t("todos.filterUpcoming") },
    { id: "vencidas", label: t("todos.filterOverdue") },
    { id: "completadas", label: t("todos.filterDone") },
  ];
  const emptyMessages: Record<Filter, string> = {
    pendientes: t("todos.emptyPending"),
    hoy: t("todos.emptyToday"),
    proximas: t("todos.emptyUpcoming"),
    vencidas: t("todos.emptyOverdue"),
    completadas: t("todos.emptyDone"),
  };

  const selectList = (id: string | null) => {
    setSelectedListId(id);
    try { if (id) localStorage.setItem(SELECTED_LIST_STORAGE_KEY, id); else localStorage.removeItem(SELECTED_LIST_STORAGE_KEY); } catch { /* ignore */ }
    emitActiveTodoList(id);
  };

  const inList = useMemo(() => (selectedListId ? todos.filter((t) => t.listId === selectedListId) : todos), [todos, selectedListId]);

  const passes = useCallback((t: Todo, f: Filter): boolean => {
    const today = new Date(now * 1000);
    const endToday = endOfDayEpoch(today);
    const weekEnd = endOfDayEpoch(addLocalDays(startOfLocalDay(today), 7));
    switch (f) {
      case "pendientes": return !t.done;
      case "hoy": return !t.done && t.dueAt != null && t.dueAt < endToday;
      case "proximas": return !t.done && t.dueAt != null && t.dueAt >= endToday && t.dueAt < weekEnd;
      case "vencidas": return !t.done && t.dueAt != null && t.dueAt < now;
      case "completadas": return t.done;
    }
  }, [now]);

  const counts = useMemo(() => {
    const result = {} as Record<Filter, number>;
    for (const f of filters) result[f.id] = inList.filter((t) => passes(t, f.id)).length;
    return result;
  }, [inList, passes, filters]);

  const visible = useMemo(() => inList.filter((t) => passes(t, filter)), [inList, filter, passes]);
  const selectedList = lists.find((l) => l.id === selectedListId) ?? null;

  const handleQuickAdd = async () => {
    const title = quickTitle.trim();
    if (!title || quickBusy) return;
    const targetList = selectedListId ?? lists[0]?.id;
    if (!targetList) { pushToast(t("todos.noList"), t("todos.noListBody"), "error"); return; }
    setQuickBusy(true);
    try {
      await createTodo({ listId: targetList, title, notes: "", dueAt: null, remindAt: null, recurrence: null, priority: 0, notePath: null, timezone: getTimezone() });
      setQuickTitle("");
    } catch (err) {
      pushToast(t("todos.createError"), String(err), "error");
    } finally {
      setQuickBusy(false);
    }
  };

  const handleToggle = async (todo: Todo) => {
    try { await setTodoDone(todo.id, !todo.done); } catch (err) { pushToast(t("todos.updateError"), String(err), "error"); }
  };

  const handleDelete = async (todo: Todo) => {
    if (!window.confirm(t("todos.deleteConfirm", { title: todo.title }))) return;
    try { await deleteTodo(todo.id); } catch (err) { pushToast(t("todos.deleteError"), String(err), "error"); }
  };

  const handleExport = async () => {
    try {
      const path = await save({ title: t("todos.exportTitle"), defaultPath: `sefer-todos-${localDayKeyFromDate(new Date())}.ics`, filters: [{ name: t("todos.exportFilterName"), extensions: ["ics"] }] });
      if (!path) return;
      const count = await exportIcs(path, selectedListId, true);
      pushToast(t("todos.exportSuccess"), t(count === 1 ? "todos.exportBody" : "todos.exportBodyPlural", { count, path }), "success");
    } catch (err) { pushToast(t("todos.exportError"), String(err), "error"); }
  };

  const handleImport = async () => {
    try {
      const selected = await open({ title: t("todos.importTitle"), multiple: false, filters: [{ name: t("todos.exportFilterName"), extensions: ["ics"] }] });
      if (typeof selected !== "string") return;
      const result = await importIcs(selected, selectedListId);
      const parts = [t(result.imported === 1 ? "todos.importBody" : "todos.importBodyPlural", { imported: result.imported })];
      if (result.skipped > 0) parts.push(t(result.skipped === 1 ? "todos.importSkipped" : "todos.importSkippedPlural", { count: result.skipped }));
      pushToast(t("todos.importSuccess"), parts.join(", "), "success");
      void load();
    } catch (err) { pushToast(t("todos.importError"), String(err), "error"); }
  };

  const addOnDay = (key: string) => {
    const [y, m, d] = key.split("-").map(Number);
    const due = new Date(y, (m || 1) - 1, d || 1, 9, 0, 0).getTime();
    setEditor({ todo: null, defaultDueAt: Math.floor(due / 1000) });
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-5xl mx-auto p-5 sm:p-6 pb-16">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div className="min-w-0">
            <h2 className="text-2xl font-semibold text-ink flex items-center gap-2">
              {t("todos.title")}
              <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 font-medium">{t("common.beta")}</span>
            </h2>
            <p className="text-xs text-dim mt-0.5 truncate">
              {selectedList ? `${t("todos.listLabel")} ${selectedList.name}` : t("todos.allLists")}
              {" · "}
              {inList.filter((t) => !t.done).length} {inList.filter((t) => !t.done).length === 1 ? t("todos.pending") : t("todos.pendingPlural")}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select value={selectedListId ?? ""} onChange={(e) => selectList(e.target.value || null)} aria-label={t("todos.allLists")} className="px-2.5 py-2 rounded-lg border border-line bg-surface text-xs text-ink focus:outline-none focus:ring-2 focus:ring-accent-500/60 max-w-[10rem]">
              <option value="">{t("todos.allLists")}</option>
              {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            <button type="button" onClick={() => void handleImport()} className="px-2.5 py-2 rounded-lg border border-line bg-surface text-xs font-medium text-dim hover:text-ink hover:bg-hover transition-colors" title={t("todos.importAction")}>{t("todos.importAction")}</button>
            <button type="button" onClick={() => void handleExport()} className="px-2.5 py-2 rounded-lg border border-line bg-surface text-xs font-medium text-dim hover:text-ink hover:bg-hover transition-colors" title={t("todos.exportAction")}>{t("todos.exportAction")}</button>
            <button type="button" onClick={() => setEditor({ todo: null, defaultDueAt: null })} className="px-3 py-2 rounded-lg bg-accent-500 text-accent-ink text-xs font-semibold hover:bg-accent-600 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-400">{t("todos.newTask")}</button>
          </div>
        </div>

        {scheduler && !scheduler.backgroundWhenClosed && !reminderNoticeDismissed && (
          <div className="flex items-start gap-2 px-3 py-2 mb-4 rounded-lg border border-accent-500/25 bg-accent-500/5 text-[11px] text-dim leading-relaxed">
            <svg className="w-4 h-4 text-accent-500 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M15 17h5l-1.4-1.4A2 2 0 0118 14.2V11a6 6 0 10-12 0v3.2c0 .5-.2 1-.6 1.4L4 17h5m6 0a3 3 0 11-6 0m6 0H9" />
            </svg>
            <span className="flex-1 min-w-0">{t("todos.reminderBanner")}</span>
            <button type="button" onClick={dismissReminderNotice} className="shrink-0 p-1 rounded text-mute hover:text-ink hover:bg-hover transition-colors" aria-label={t("todos.hideReminderBanner")} title={t("todos.hideReminderBanner")}>
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
        )}

        {loadError && <div className="mb-4 px-3 py-2 rounded-lg border border-red-500/30 bg-red-500/10 text-xs text-red-600 dark:text-red-400">{loadError}</div>}

        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="inline-flex rounded-lg border border-line bg-surface p-0.5">
            {(["lista", "calendario"] as ViewMode[]).map((mode) => (
              <button key={mode} type="button" onClick={() => setViewMode(mode)} className={`px-3 py-1.5 rounded-md text-xs font-medium capitalize transition-colors ${viewMode === mode ? "bg-accent-500/15 text-accent-600 dark:text-accent-400" : "text-dim hover:text-ink"}`}>
                {mode === "lista" ? t("todos.listView") : t("todos.calendarView")}
              </button>
            ))}
          </div>

          {viewMode === "lista" && (
            <div className="flex flex-wrap items-center gap-1">
              {filters.map((f) => (
                <button key={f.id} type="button" onClick={() => setFilter(f.id)} className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${filter === f.id ? "bg-ink text-base" : "text-dim hover:text-ink hover:bg-hover"}`}>
                  {f.label}
                  {counts[f.id] > 0 && <span className={`text-[10px] leading-none px-1.5 py-0.5 rounded-full ${filter === f.id ? "bg-base/20 text-base" : "bg-elevated text-mute"}`}>{counts[f.id]}</span>}
                </button>
              ))}
            </div>
          )}
        </div>

        {viewMode === "lista" && filter !== "completadas" && (
          <div className="mb-4">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-line bg-surface focus-within:ring-2 focus-within:ring-accent-500/50">
              <svg className="w-4 h-4 text-mute shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 5v14M5 12h14" /></svg>
              <input type="text" value={quickTitle} onChange={(e) => setQuickTitle(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void handleQuickAdd(); }} placeholder={selectedList ? t("todos.quickAddPlaceholder", { list: selectedList.name }) : lists[0] ? t("todos.quickAddPlaceholder", { list: lists[0].name }) : t("todos.quickAddPlaceholderFallback")} className="flex-1 min-w-0 bg-transparent text-sm text-ink placeholder:text-mute focus:outline-none py-1.5" />
              {quickTitle.trim() && <button type="button" onClick={() => void handleQuickAdd()} disabled={quickBusy} className="px-2.5 py-1 rounded-md bg-accent-500 text-accent-ink text-xs font-medium hover:bg-accent-600 disabled:opacity-60 transition-colors">{t("todos.add")}</button>}
            </div>
          </div>
        )}

        {!loaded ? (
          <p className="text-xs text-mute text-center py-10">{t("todos.loading")}</p>
        ) : viewMode === "calendario" ? (
          <MonthCalendar year={calendar.year} monthIndex={calendar.monthIndex} selectedDay={selectedDay} todos={inList} lists={lists} now={now} onSelectDay={setSelectedDay}
            onPrevMonth={() => setCalendar((c) => c.monthIndex === 0 ? { year: c.year - 1, monthIndex: 11 } : { ...c, monthIndex: c.monthIndex - 1 })}
            onNextMonth={() => setCalendar((c) => c.monthIndex === 11 ? { year: c.year + 1, monthIndex: 0 } : { ...c, monthIndex: c.monthIndex + 1 })}
            onToday={() => { const d = new Date(); setCalendar({ year: d.getFullYear(), monthIndex: d.getMonth() }); setSelectedDay(localDayKeyFromDate(d)); }}
            onToggle={handleToggle} onOpen={(todo) => setEditor({ todo, defaultDueAt: null })} onDelete={handleDelete} onAddOnDay={addOnDay} />
        ) : (
          <TodoGroups todos={visible} lists={lists} now={now} showList={!selectedListId} emptyMessage={emptyMessages[filter]} onToggle={handleToggle} onOpen={(todo) => setEditor({ todo, defaultDueAt: null })} onDelete={handleDelete} onOpenNote={onOpenNote} />
        )}

        {viewMode === "lista" && filter !== "completadas" && visible.length > 0 && (
          <p className="text-[11px] text-mute mt-4 px-1">
            {visible.filter((t) => t.remindAt != null && !t.done && t.remindAt <= now).length > 0 ? t("todos.hintPendingReminder") : t("todos.hintDefault")}
          </p>
        )}
      </div>

      {editor && (
        <TodoEditorModal key={editor.todo?.id ?? `new-${editor.defaultDueAt ?? "none"}`} todo={editor.todo} lists={lists} defaultListId={selectedListId ?? lists[0]?.id ?? ""} defaultDueAt={editor.defaultDueAt} notes={noteOptions} hasVault={!!activeVault} onClose={() => setEditor(null)} />
      )}

      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 w-80 max-w-[calc(100vw-2rem)]">
          {toasts.map((item) => (
            <div key={item.id} className={`flex items-start gap-2.5 px-3.5 py-3 rounded-xl border shadow-xl shadow-black/10 dark:shadow-black/40 ${TOAST_STYLES[item.tone]}`} role="status">
              <span className={`mt-0.5 shrink-0 ${TOAST_ICON[item.tone]}`}>
                {item.tone === "reminder" ? (
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M15 17h5l-1.4-1.4A2 2 0 0118 14.2V11a6 6 0 10-12 0v3.2c0 .5-.2 1-.6 1.4L4 17h5m6 0a3 3 0 11-6 0m6 0H9" /></svg>
                ) : item.tone === "error" ? (
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v4m0 4h.01M10.3 3.9L2.4 18a2 2 0 001.7 3h15.8a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z" /></svg>
                ) : (
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
                )}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-ink truncate">{item.title}</p>
                {item.body && <p className="text-[11px] text-dim mt-0.5 line-clamp-3 break-words">{item.body}</p>}
                {item.tone === "reminder" && <p className="text-[10px] text-mute mt-1">{formatDateTime(now)}</p>}
              </div>
              <button type="button" onClick={() => setToasts((prev) => prev.filter((x) => x.id !== item.id))} className="text-mute hover:text-ink p-0.5 rounded transition-colors" aria-label={t("todos.closeNotice")}>
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
