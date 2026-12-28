import { useEffect, useState } from "react";
import type { Todo, TodoList } from "../../todos/ipc";
import { createTodo, updateTodo } from "../../todos/ipc";
import {
  epochToLocalInput,
  localInputToEpoch,
  startOfLocalDay,
  addLocalDays,
  getPriorityLabels,
  getRecurrenceOptions,
  recurrenceLabel,
  noteNameFromPath,
} from "../../todos/date";
import { getTimezone } from "../../todos/ipc";
import { emitTodosChanged } from "../../todos/bus";
import { ensureNotificationPermission } from "../../todos/notifications";
import { useI18n } from "../../i18n";
import NotePickerDialog from "./NotePickerDialog";

interface NoteOption {
  name: string;
  path: string;
}

interface TodoEditorModalProps {
  todo: Todo | null;
  lists: TodoList[];
  defaultListId: string;
  defaultDueAt?: number | null;
  notes: NoteOption[];
  hasVault: boolean;
  onClose: () => void;
}

function timeAt(date: Date, h: number, m: number): number {
  return Math.floor(new Date(date.getFullYear(), date.getMonth(), date.getDate(), h, m, 0, 0).getTime() / 1000);
}

export default function TodoEditorModal({
  todo,
  lists,
  defaultListId,
  defaultDueAt = null,
  notes,
  hasVault,
  onClose,
}: TodoEditorModalProps) {
  const { t } = useI18n();
  const [title, setTitle] = useState(todo?.title ?? "");
  const [body, setBody] = useState(todo?.notes ?? "");
  const [listId, setListId] = useState(todo?.listId ?? (defaultListId || lists[0]?.id || ""));
  const [priority, setPriority] = useState(todo?.priority ?? 0);
  const [dueInput, setDueInput] = useState(epochToLocalInput(todo?.dueAt ?? defaultDueAt));
  const [remindInput, setRemindInput] = useState(epochToLocalInput(todo?.remindAt ?? null));
  const [recurrence, setRecurrence] = useState(todo?.recurrence ?? "");
  const [notePath, setNotePath] = useState(todo?.notePath ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notePickerOpen, setNotePickerOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !notePickerOpen) onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose, notePickerOpen]);

  const recurrenceOptions = getRecurrenceOptions();
  const priorityLabels = getPriorityLabels();

  const setQuickDue = (kind: "today" | "tomorrow" | "nextWeek") => {
    const today = new Date();
    const target =
      kind === "today" ? today : kind === "tomorrow" ? addLocalDays(startOfLocalDay(today), 1) : addLocalDays(startOfLocalDay(today), 7);
    setDueInput(epochToLocalInput(timeAt(target, 9, 0)));
  };

  const handleSave = async () => {
    if (saving) return;
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError(t("todoEditor.titleRequired"));
      return;
    }
    if (!listId) {
      setError(t("todoEditor.listRequired"));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const dueAt = localInputToEpoch(dueInput);
      const remindAt = localInputToEpoch(remindInput);
      let link = notePath.trim();
      if (link && !/\.(md|txt)$/i.test(link)) link = `${link}.md`;
      const draft = {
        listId,
        title: cleanTitle,
        notes: body,
        dueAt,
        remindAt,
        recurrence: recurrence.trim() ? recurrence.trim() : null,
        priority,
        notePath: link ? link : null,
        timezone: getTimezone(),
      };
      if (remindAt != null) void ensureNotificationPermission();
      if (todo) await updateTodo(todo.id, draft);
      else await createTodo(draft);
      emitTodosChanged();
      onClose();
    } catch (err) {
      console.error("Error guardando tarea:", err);
      setError(String(err));
    } finally {
      setSaving(false);
    }
  };

  const linkedName = notePath ? noteNameFromPath(notePath) : "";

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-[8vh] overflow-y-auto"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !notePickerOpen) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={todo ? t("todoEditor.editTitle") : t("todoEditor.newTitle")}
    >
      <div className="w-full max-w-lg rounded-2xl border border-line bg-surface shadow-2xl shadow-black/20 dark:shadow-black/60">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-line">
          <h3 className="text-sm font-semibold text-ink">{todo ? t("todoEditor.editTitle") : t("todoEditor.newTitle")}</h3>
          <button type="button" onClick={onClose} className="p-1 rounded-lg text-mute hover:text-ink hover:bg-hover transition-colors" aria-label={t("common.close")}>
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div>
            <label className="block text-[11px] font-semibold text-mute uppercase tracking-wider mb-1.5">{t("todoEditor.title")}</label>
            <input autoFocus type="text" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void handleSave(); }} placeholder={t("todoEditor.titlePlaceholder")} className="w-full px-3 py-2.5 rounded-lg border border-line bg-base text-sm text-ink placeholder:text-mute focus:outline-none focus:ring-2 focus:ring-accent-500/60" />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-mute uppercase tracking-wider mb-1.5">{t("todoEditor.notes")}</label>
            <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} placeholder={t("todoEditor.notesPlaceholder")} className="w-full px-3 py-2 rounded-lg border border-line bg-base text-sm text-ink placeholder:text-mute focus:outline-none focus:ring-2 focus:ring-accent-500/60 resize-y" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-mute uppercase tracking-wider mb-1.5">{t("todoEditor.list")}</label>
              <select value={listId} onChange={(e) => setListId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-line bg-base text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent-500/60">
                {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-mute uppercase tracking-wider mb-1.5">{t("todoEditor.priority")}</label>
              <select value={priority} onChange={(e) => setPriority(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-line bg-base text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent-500/60">
                {[0, 1, 2, 3].map((p) => <option key={p} value={p}>{priorityLabels[p]}</option>)}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-mute uppercase tracking-wider mb-1.5">{t("todoEditor.due")}</label>
            <div className="flex flex-wrap items-center gap-2">
              <input type="datetime-local" value={dueInput} onChange={(e) => setDueInput(e.target.value)} className="flex-1 min-w-[13rem] px-3 py-2 rounded-lg border border-line bg-base text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent-500/60" />
              <div className="flex gap-1">
                <button type="button" onClick={() => setQuickDue("today")} className="px-2 py-1.5 text-xs rounded-md border border-line text-dim hover:text-ink hover:bg-hover transition-colors">{t("todoEditor.dueToday")}</button>
                <button type="button" onClick={() => setQuickDue("tomorrow")} className="px-2 py-1.5 text-xs rounded-md border border-line text-dim hover:text-ink hover:bg-hover transition-colors">{t("todoEditor.dueTomorrow")}</button>
                <button type="button" onClick={() => setQuickDue("nextWeek")} className="px-2 py-1.5 text-xs rounded-md border border-line text-dim hover:text-ink hover:bg-hover transition-colors">{t("todoEditor.dueWeek")}</button>
                {dueInput && <button type="button" onClick={() => setDueInput("")} className="px-2 py-1.5 text-xs rounded-md border border-line text-mute hover:text-red-500 hover:border-red-500/40 transition-colors" title={t("todoEditor.clearDue")}>✕</button>}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-mute uppercase tracking-wider mb-1.5">{t("todoEditor.reminder")}</label>
            <div className="flex flex-wrap items-center gap-2">
              <input type="datetime-local" value={remindInput} onChange={(e) => setRemindInput(e.target.value)} className="flex-1 min-w-[13rem] px-3 py-2 rounded-lg border border-line bg-base text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent-500/60" />
              <button type="button" onClick={() => { if (!dueInput) { setQuickDue("today"); return; } const due = localInputToEpoch(dueInput); if (due != null) setRemindInput(epochToLocalInput(due - 15 * 60)); }} className="px-2 py-1.5 text-xs rounded-md border border-line text-dim hover:text-ink hover:bg-hover transition-colors" title={t("todoEditor.remindBeforeTitle")}>{t("todoEditor.remindBefore")}</button>
              {remindInput && <button type="button" onClick={() => setRemindInput("")} className="px-2 py-1.5 text-xs rounded-md border border-line text-mute hover:text-red-500 hover:border-red-500/40 transition-colors" title={t("todoEditor.clearReminder")}>✕</button>}
            </div>
            <p className="text-[11px] text-mute mt-1.5 leading-relaxed">{t("todoEditor.reminderHelp")}</p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-mute uppercase tracking-wider mb-1.5">{t("todoEditor.recurrence")}</label>
              <select value={recurrence} onChange={(e) => setRecurrence(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-line bg-base text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent-500/60">
                {recurrenceOptions.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                {recurrence && !recurrenceOptions.some((o) => o.value === recurrence) && <option value={recurrence}>{t("todoEditor.customRecurrence", { value: recurrenceLabel(recurrence) === t("recurrence.custom") ? recurrence : recurrence })}</option>}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-mute uppercase tracking-wider mb-1.5">{t("todoEditor.linkedNote")}</label>
              <div className="flex items-center gap-2 min-w-0">
                <div className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-line bg-base text-sm">
                  {notePath ? (
                    <div className="min-w-0">
                      <div className="text-ink truncate">{linkedName}</div>
                      <div className="text-[10px] text-mute truncate">{notePath}</div>
                    </div>
                  ) : (
                    <div className="text-mute truncate">{t("todoEditor.noLinkedNote")}</div>
                  )}
                </div>
                <button type="button" onClick={() => setNotePickerOpen(true)} disabled={!hasVault} className="px-2.5 py-2 rounded-lg border border-line text-xs font-medium text-dim hover:text-ink hover:bg-hover disabled:opacity-50 disabled:cursor-not-allowed transition-colors" title={!hasVault ? t("todoEditor.noVaultForNotes") : undefined}>
                  {notePath ? t("todoEditor.changeNote") : t("todoEditor.linkNote")}
                </button>
                {notePath && (
                  <button type="button" onClick={() => setNotePath("")} className="px-2 py-2 rounded-lg border border-line text-xs text-mute hover:text-red-500 hover:border-red-500/40 transition-colors" title={t("todoEditor.unlinkNote")}>
                    ✕
                  </button>
                )}
              </div>
              {!hasVault && <p className="text-[11px] text-mute mt-1.5">{t("todoEditor.noVaultForNotes")}</p>}
            </div>
          </div>

          {error && <p className="text-xs text-red-600 dark:text-red-400 bg-red-500/10 border border-red-500/25 rounded-lg px-3 py-2">{error}</p>}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-line">
          <button type="button" onClick={onClose} className="px-3.5 py-2 rounded-lg text-sm text-dim hover:text-ink hover:bg-hover transition-colors">{t("common.cancel")}</button>
          <button type="button" onClick={() => void handleSave()} disabled={saving} className="px-4 py-2 rounded-lg text-sm font-medium bg-accent-500 text-accent-ink hover:bg-accent-600 disabled:opacity-60 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-400">
            {saving ? t("todoEditor.saving") : todo ? t("todoEditor.saveChanges") : t("todoEditor.createTask")}
          </button>
        </div>
      </div>

      {notePickerOpen && (
        <NotePickerDialog
          notes={notes}
          selectedPath={notePath || null}
          onSelect={(path) => {
            setNotePath(path);
            setNotePickerOpen(false);
          }}
          onClose={() => setNotePickerOpen(false)}
        />
      )}
    </div>
  );
}
