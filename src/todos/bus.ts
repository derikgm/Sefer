// Pequeño bus de eventos de ventana para coordinar Sidebar y TodosView.

export const TODOS_CHANGED_EVENT = "sefer:todos-changed";
export const TODOS_SELECT_LIST_EVENT = "sefer:todos-select-list";

export function emitTodosChanged(): void {
  window.dispatchEvent(new CustomEvent(TODOS_CHANGED_EVENT));
}

export function onTodosChanged(handler: () => void): () => void {
  const listener = () => handler();
  window.addEventListener(TODOS_CHANGED_EVENT, listener);
  return () => window.removeEventListener(TODOS_CHANGED_EVENT, listener);
}

export function emitSelectTodoList(listId: string | null): void {
  window.dispatchEvent(
    new CustomEvent<string | null>(TODOS_SELECT_LIST_EVENT, {
      detail: listId,
    }),
  );
}

export function onSelectTodoList(handler: (listId: string | null) => void): () => void {
  const listener = (event: Event) => {
    handler((event as CustomEvent<string | null>).detail ?? null);
  };
  window.addEventListener(TODOS_SELECT_LIST_EVENT, listener);
  return () => window.removeEventListener(TODOS_SELECT_LIST_EVENT, listener);
}

export const SELECTED_LIST_STORAGE_KEY = "sefer_todo_list";

export const TODOS_ACTIVE_LIST_EVENT = "sefer:todos-active-list";

export function emitActiveTodoList(listId: string | null): void {
  window.dispatchEvent(
    new CustomEvent<string | null>(TODOS_ACTIVE_LIST_EVENT, {
      detail: listId,
    }),
  );
}

export function onActiveTodoList(handler: (listId: string | null) => void): () => void {
  const listener = (event: Event) => {
    handler((event as CustomEvent<string | null>).detail ?? null);
  };
  window.addEventListener(TODOS_ACTIVE_LIST_EVENT, listener);
  return () => window.removeEventListener(TODOS_ACTIVE_LIST_EVENT, listener);
}
