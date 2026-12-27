export interface Vault {
  id: string;
  name: string;
  path: string;
}

export interface FileEntry {
  name: string;
  path: string;
  is_dir: boolean;
}

export interface NoteCard {
  name: string;
  path: string;
  tags: string[];
  preview: string;
}

export type GridColumns = 1 | 2 | 3 | 4;

/** Pestaña abierta del workspace de notas (ADR-0005 / ADR-0013). */
export interface OpenTab {
  id: string;
  path: string;
  name: string;
  dirty: boolean;
  autoSave?: boolean;
}

export type BuiltinSection = "notas" | "todos" | "plugins";

/** Sección activa: una de las integradas o una pestaña de plugin. */
export type Section = BuiltinSection | `plugin:${string}`;

/** Convierte el id cualificado de una pestaña de plugin en sección. */
export function pluginSectionId(tabId: string): Section {
  return `plugin:${tabId}`;
}
