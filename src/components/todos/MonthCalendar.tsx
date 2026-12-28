import type { Todo, TodoList } from "../../todos/ipc";
import { buildMonthGrid, getWeekdayLabels, localDayKey, monthLabel } from "../../todos/date";
import { useI18n } from "../../i18n";
import TodoRow from "./TodoRow";

interface MonthCalendarProps {
  year: number;
  monthIndex: number;
  selectedDay: string;
  todos: Todo[];
  lists: TodoList[];
  now: number;
  onSelectDay: (key: string) => void;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onToday: () => void;
  onToggle: (todo: Todo) => void;
  onOpen: (todo: Todo) => void;
  onDelete: (todo: Todo) => void;
  onAddOnDay: (key: string) => void;
}

function listColor(lists: TodoList[], listId: string): string {
  return lists.find((l) => l.id === listId)?.color ?? "#f59e0b";
}

export default function MonthCalendar({ year, monthIndex, selectedDay, todos, lists, now, onSelectDay, onPrevMonth, onNextMonth, onToday, onToggle, onOpen, onDelete, onAddOnDay }: MonthCalendarProps) {
  const { t, locale } = useI18n();
  const nowDate = new Date(now * 1000);
  const cells = buildMonthGrid(year, monthIndex, nowDate);
  const weekdayLabels = getWeekdayLabels();
  const byDay = new Map<string, Todo[]>();
  for (const todo of todos) {
    if (todo.dueAt == null) continue;
    const key = localDayKey(todo.dueAt);
    const arr = byDay.get(key);
    if (arr) arr.push(todo); else byDay.set(key, [todo]);
  }
  const agenda = (byDay.get(selectedDay) ?? []).slice().sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    return (a.dueAt ?? 0) - (b.dueAt ?? 0);
  });

  const dayLabel = (key: string): string => {
    const [y, m, d] = key.split("-").map(Number);
    const date = new Date(y, (m || 1) - 1, d || 1);
    return date.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" });
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-line bg-surface overflow-hidden">
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-line">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-ink capitalize">{monthLabel(year, monthIndex)}</h3>
            <button type="button" onClick={onToday} className="px-2 py-1 text-[11px] rounded-md border border-line text-dim hover:text-ink hover:bg-hover transition-colors">{t("calendar.today")}</button>
          </div>
          <div className="flex items-center gap-1">
            <button type="button" onClick={onPrevMonth} aria-label={t("calendar.prevMonth")} className="p-1.5 rounded-lg text-dim hover:text-ink hover:bg-hover transition-colors">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
            </button>
            <button type="button" onClick={onNextMonth} aria-label={t("calendar.nextMonth")} className="p-1.5 rounded-lg text-dim hover:text-ink hover:bg-hover transition-colors">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-7 border-b border-line bg-base/40">
          {weekdayLabels.map((d, i) => <div key={`${d}-${i}`} className="py-2 text-center text-[10px] font-semibold uppercase tracking-wider text-mute">{d}</div>)}
        </div>

        <div className="grid grid-cols-7">
          {cells.map((cell) => {
            const dayTodos = byDay.get(cell.key) ?? [];
            const selected = cell.key === selectedDay;
            return (
              <button key={cell.key} type="button" onClick={() => onSelectDay(cell.key)} className={`min-h-[86px] sm:min-h-[104px] p-1.5 text-left border-b border-r border-line last:border-r-0 align-top transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500 ${cell.inMonth ? "bg-surface hover:bg-hover/60" : "bg-base/50 text-mute"} ${selected ? "ring-2 ring-inset ring-accent-500" : ""}`}>
                <div className="flex items-center justify-between mb-1">
                  <span className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs ${cell.isToday ? "bg-accent-500 text-accent-ink font-semibold" : cell.inMonth ? "text-ink" : "text-mute"}`}>{cell.date.getDate()}</span>
                  {dayTodos.length > 0 && <span className="text-[10px] text-mute hidden sm:inline">{dayTodos.length}</span>}
                </div>
                <div className="space-y-0.5">
                  {dayTodos.slice(0, 2).map((item) => (
                    <div key={item.id} className={`flex items-center gap-1 px-1 py-0.5 rounded text-[10px] truncate ${item.done ? "text-mute line-through bg-elevated" : "text-ink bg-elevated"}`} title={item.title}>
                      <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: listColor(lists, item.listId) }} />
                      <span className="truncate">{item.title}</span>
                    </div>
                  ))}
                  {dayTodos.length > 2 && <div className="px-1 text-[10px] text-mute">{t("calendar.more", { count: dayTodos.length - 2 })}</div>}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="rounded-xl border border-line bg-surface">
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-line">
          <h3 className="text-sm font-semibold text-ink capitalize truncate">{dayLabel(selectedDay)}</h3>
          <button type="button" onClick={() => onAddOnDay(selectedDay)} className="px-2.5 py-1.5 text-xs font-medium rounded-lg bg-accent-500 text-accent-ink hover:bg-accent-600 transition-colors shrink-0">{t("calendar.addTask")}</button>
        </div>
        {agenda.length === 0 ? (
          <p className="px-4 py-6 text-center text-xs text-mute">{t("calendar.noTasksDay")}</p>
        ) : (
          <div className="p-1.5">
            {agenda.map((item) => <TodoRow key={item.id} todo={item} list={lists.find((l) => l.id === item.listId)} now={now} showList onToggle={onToggle} onOpen={onOpen} onDelete={onDelete} />)}
          </div>
        )}
      </div>
    </div>
  );
}
