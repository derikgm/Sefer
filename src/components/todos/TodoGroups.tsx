import type { Todo, TodoList } from "../../todos/ipc";
import { addLocalDays, endOfDayEpoch, localDayKey, localDayKeyFromDate, startOfLocalDay } from "../../todos/date";
import { useI18n } from "../../i18n";
import TodoRow from "./TodoRow";

interface TodoGroupsProps {
  todos: Todo[];
  lists: TodoList[];
  now: number;
  showList: boolean;
  emptyMessage: string;
  onToggle: (todo: Todo) => void;
  onOpen: (todo: Todo) => void;
  onDelete: (todo: Todo) => void;
  onOpenNote?: (path: string) => void;
}

function sortTodos(a: Todo, b: Todo): number {
  if (a.done !== b.done) return a.done ? 1 : -1;
  if (a.priority !== b.priority) return b.priority - a.priority;
  const da = a.dueAt ?? Number.POSITIVE_INFINITY;
  const db = b.dueAt ?? Number.POSITIVE_INFINITY;
  if (da !== db) return da - db;
  return a.createdAt - b.createdAt;
}

export default function TodoGroups({ todos, lists, now, showList, emptyMessage, onToggle, onOpen, onDelete, onOpenNote }: TodoGroupsProps) {
  const { t } = useI18n();
  const labels = {
    overdue: t("todoGroups.overdue"),
    today: t("todoGroups.today"),
    tomorrow: t("todoGroups.tomorrow"),
    next7: t("todoGroups.next7"),
    later: t("todoGroups.later"),
    noDate: t("todoGroups.noDate"),
    done: t("todoGroups.done"),
  };
  const groupOrder = [labels.overdue, labels.today, labels.tomorrow, labels.next7, labels.later, labels.noDate, labels.done];

  if (todos.length === 0) {
    return <div className="rounded-xl border border-dashed border-line bg-surface/60 px-4 py-10 text-center"><p className="text-sm text-mute">{emptyMessage}</p></div>;
  }

  const today = new Date(now * 1000);
  const todayKey = localDayKeyFromDate(today);
  const tomorrowKey = localDayKeyFromDate(addLocalDays(startOfLocalDay(today), 1));
  const weekEnd = endOfDayEpoch(addLocalDays(startOfLocalDay(today), 7));

  const groups = new Map<string, Todo[]>();
  for (const todo of todos) {
    let bucket: string;
    if (todo.done) bucket = labels.done;
    else if (todo.dueAt == null) bucket = labels.noDate;
    else if (todo.dueAt < now) bucket = labels.overdue;
    else {
      const key = localDayKey(todo.dueAt);
      if (key === todayKey) bucket = labels.today;
      else if (key === tomorrowKey) bucket = labels.tomorrow;
      else if (todo.dueAt < weekEnd) bucket = labels.next7;
      else bucket = labels.later;
    }
    const arr = groups.get(bucket);
    if (arr) arr.push(todo); else groups.set(bucket, [todo]);
  }

  return (
    <div className="space-y-5">
      {groupOrder.filter((name) => groups.has(name)).map((name) => {
        const items = (groups.get(name) ?? []).slice().sort(sortTodos);
        return (
          <section key={name}>
            <div className="flex items-center gap-2 mb-1.5 px-1">
              <h3 className={`text-[11px] font-bold uppercase tracking-wider ${name === labels.overdue ? "text-red-600 dark:text-red-400" : name === labels.today ? "text-accent-600 dark:text-accent-400" : "text-mute"}`}>{name}</h3>
              <span className="text-[10px] text-mute">{items.length}</span>
              <span className="flex-1 h-px bg-line" />
            </div>
            <div className="rounded-xl border border-line bg-surface p-1.5">
              {items.map((todo) => (
                <TodoRow key={todo.id} todo={todo} list={lists.find((l) => l.id === todo.listId)} now={now} showList={showList} onToggle={onToggle} onOpen={onOpen} onDelete={onDelete} onOpenNote={onOpenNote} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
