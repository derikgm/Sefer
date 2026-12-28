import type { Todo, TodoList } from "../../todos/ipc";
import { dueTone, formatDateTime, noteNameFromPath, recurrenceLabel } from "../../todos/date";
import { useI18n } from "../../i18n";

interface TodoRowProps {
  todo: Todo;
  list?: TodoList;
  now: number;
  showList?: boolean;
  onToggle: (todo: Todo) => void;
  onOpen: (todo: Todo) => void;
  onDelete?: (todo: Todo) => void;
  onOpenNote?: (path: string) => void;
}

function CheckIcon() {
  return (<svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" /></svg>);
}
function RepeatIcon() {
  return (<svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M4 10a6 6 0 0110.5-4M20 14a6 6 0 01-10.5 4M4 5v5h5M20 19v-5h-5" /></svg>);
}
function BellIcon() {
  return (<svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M15 17h5l-1.4-1.4A2 2 0 0118 14.2V11a6 6 0 10-12 0v3.2c0 .5-.2 1-.6 1.4L4 17h5m6 0a3 3 0 11-6 0m6 0H9" /></svg>);
}
function NoteIcon() {
  return (<svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M15.5 3H5a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2V8.5L15.5 3zM15 3v6h6M8 13h8M8 17h5" /></svg>);
}
function FlagIcon() {
  return (<svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3a1 1 0 011 1v1.4l3.1-.7a4 4 0 012.3.1l1.7.7a2 2 0 001.8 0l2.4-1.2A1 1 0 0120 5.2v8.6a1 1 0 01-.6.9l-3.3 1.6a2 2 0 01-1.8 0l-1.7-.7a4 4 0 00-2.3-.1L8 16.2V21a1 1 0 11-2 0V4a1 1 0 011-1z" /></svg>);
}
function TrashIcon() {
  return (<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M19 7l-.9 12.1a2 2 0 01-2 1.9H7.9a2 2 0 01-2-1.9L5 7m5 4v6m4-6v6M9 7V4a1 1 0 011-1h4a1 1 0 011 1v3m-9 0h14" /></svg>);
}

const PRIORITY_STYLES: Record<number, string> = { 1: "text-sky-500", 2: "text-accent-500", 3: "text-red-500" };

export default function TodoRow({ todo, list, now, showList = false, onToggle, onOpen, onDelete, onOpenNote }: TodoRowProps) {
  const { t } = useI18n();
  const nowDate = new Date(now * 1000);
  const tone = todo.dueAt != null ? dueTone(todo.dueAt, nowDate, todo.done) : "normal";
  const dueClass = tone === "overdue" ? "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/30" : tone === "today" ? "bg-accent-500/10 text-accent-600 dark:text-accent-400 border-accent-500/30" : tone === "soon" ? "bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/25" : "bg-elevated text-dim border-line";
  const reminderTone = todo.remindAt != null && !todo.done && todo.remindAt <= now ? "bg-accent-500/10 text-accent-600 dark:text-accent-400 border-accent-500/30" : "bg-elevated text-dim border-line";

  return (
    <div className="group flex items-start gap-3 px-3 py-2.5 rounded-lg hover:bg-hover transition-colors">
      <button type="button" onClick={() => onToggle(todo)} aria-label={todo.done ? t("todoRow.markPending") : t("todoRow.markDone")} title={todo.done ? t("todoRow.markPending") : t("todoRow.markDone")} className={`mt-0.5 w-[18px] h-[18px] shrink-0 rounded-full border flex items-center justify-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${todo.done ? "bg-accent-500 border-accent-500 text-accent-ink" : "border-line hover:border-accent-500 text-transparent"}`}>
        <CheckIcon />
      </button>

      <button type="button" onClick={() => onOpen(todo)} className="flex-1 min-w-0 text-left focus:outline-none" title={t("todoRow.edit")}>
        <span className="flex items-center gap-1.5 min-w-0">
          <span className={`text-sm font-medium truncate ${todo.done ? "line-through text-mute" : "text-ink"}`}>{todo.title}</span>
          {todo.priority > 0 && <span className={`shrink-0 ${PRIORITY_STYLES[todo.priority] ?? "text-accent-500"}`} title={t("todoRow.priority", { level: todo.priority })}><FlagIcon /></span>}
        </span>
        {todo.notes.trim() && <span className="block text-xs text-mute truncate mt-0.5">{todo.notes.trim().split("\n")[0]}</span>}
        <span className="flex flex-wrap items-center gap-1.5 mt-1.5">
          {showList && list && <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border border-line bg-elevated text-dim"><span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: list.color ?? "#f59e0b" }} />{list.name}</span>}
          {todo.dueAt != null && <span className={`text-[10px] px-1.5 py-0.5 rounded border ${todo.done ? "bg-elevated text-mute border-line line-through" : dueClass}`} title={t("todoRow.due")}>{formatDateTime(todo.dueAt, nowDate)}</span>}
          {todo.remindAt != null && <span className={`inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border ${reminderTone}`} title={t("todoRow.reminder")}><BellIcon />{formatDateTime(todo.remindAt, nowDate)}</span>}
          {todo.recurrence && <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border border-line bg-elevated text-dim" title={todo.recurrence}><RepeatIcon />{recurrenceLabel(todo.recurrence)}</span>}
          {todo.notePath && <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border border-line bg-elevated text-dim max-w-[12rem] truncate" title={todo.notePath}><NoteIcon /><span className="truncate">{noteNameFromPath(todo.notePath)}</span></span>}
        </span>
      </button>

      {onOpenNote && todo.notePath && (
        <button type="button" onClick={() => onOpenNote(todo.notePath as string)} aria-label={t("todoRow.openLinkedNote")} title={t("todoRow.openLinkedNoteTitle", { path: todo.notePath })} className="mt-0.5 p-1 rounded text-mute hover:text-accent-500 hover:bg-accent-500/10 opacity-0 group-hover:opacity-100 focus:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 transition">
          <NoteIcon />
        </button>
      )}

      {onDelete && (
        <button type="button" onClick={() => onDelete(todo)} aria-label={t("todoRow.delete")} title={t("todoRow.delete")} className="mt-0.5 p-1 rounded text-mute hover:text-red-500 hover:bg-red-500/10 opacity-0 group-hover:opacity-100 focus:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500 transition">
          <TrashIcon />
        </button>
      )}
    </div>
  );
}
