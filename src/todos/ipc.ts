import { invoke } from "@tauri-apps/api/core";

export interface TodoList {
  id: string;
  name: string;
  color: string | null;
  createdAt: number;
}

export interface Todo {
  id: string;
  listId: string;
  title: string;
  notes: string;
  done: boolean;
  dueAt: number | null;
  remindAt: number | null;
  recurrence: string | null;
  priority: number;
  notePath: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface Reminder {
  id: string;
  todoId: string;
  remindAt: number;
  timezone: string;
  channel: string;
  status: "pending" | "fired" | "cancelled" | string;
  externalId: string | null;
  createdAt: number;
}

export interface FiredReminder {
  reminder: Reminder;
  todo: Todo | null;
}

export interface SchedulerInfo {
  platform: string;
  backgroundWhenClosed: boolean;
  nativeCalendar: boolean;
  mechanism: string;
}

export interface ImportSummary {
  imported: number;
  skipped: number;
}

export interface TodoDraft {
  listId: string;
  title: string;
  notes: string;
  dueAt: number | null;
  remindAt: number | null;
  recurrence: string | null;
  priority: number;
  notePath: string | null;
  timezone: string;
}

export function getTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export const listTodoLists = () => invoke<TodoList[]>("list_todo_lists");

export const createTodoList = (name: string, color: string | null) =>
  invoke<TodoList>("create_todo_list", { name, color });

export const updateTodoList = (
  id: string,
  name: string,
  color: string | null,
) => invoke<TodoList>("update_todo_list", { id, name, color });

export const deleteTodoList = (id: string) =>
  invoke<void>("delete_todo_list", { id });

export const listTodos = (listId: string | null) =>
  invoke<Todo[]>("list_todos", { listId });

export const createTodo = (draft: TodoDraft) =>
  invoke<Todo>("create_todo", {
    listId: draft.listId,
    title: draft.title,
    notes: draft.notes,
    dueAt: draft.dueAt,
    remindAt: draft.remindAt,
    recurrence: draft.recurrence,
    priority: draft.priority,
    notePath: draft.notePath,
    timezone: draft.timezone,
  });

export const updateTodo = (id: string, draft: TodoDraft) =>
  invoke<Todo>("update_todo", {
    id,
    listId: draft.listId,
    title: draft.title,
    notes: draft.notes,
    dueAt: draft.dueAt,
    remindAt: draft.remindAt,
    recurrence: draft.recurrence,
    priority: draft.priority,
    notePath: draft.notePath,
    timezone: draft.timezone,
  });

export const deleteTodo = (id: string) => invoke<void>("delete_todo", { id });

export const setTodoDone = (id: string, done: boolean) =>
  invoke<void>("set_todo_done", { id, done });

export const scheduleReminder = (
  todoId: string,
  remindAt: number,
  timezone: string,
  channel = "notification",
) =>
  invoke<Reminder>("schedule_reminder", {
    todoId,
    remindAt,
    timezone,
    channel,
  });

export const cancelReminder = (id: string) =>
  invoke<void>("cancel_reminder", { id });

export const listReminders = (todoId: string | null = null) =>
  invoke<Reminder[]>("list_reminders", { todoId });

export const listDueReminders = () =>
  invoke<Reminder[]>("list_due_reminders");

export const schedulerInfo = () => invoke<SchedulerInfo>("scheduler_info");

export const exportIcs = (
  path: string,
  listId: string | null,
  includeCompleted: boolean,
) => invoke<number>("export_ics", { path, listId, includeCompleted });

export const importIcs = (path: string, listId: string | null) =>
  invoke<ImportSummary>("import_ics", { path, listId });
