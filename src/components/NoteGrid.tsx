import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { NoteCard, GridColumns, Vault } from "../types";
import { useI18n } from "../i18n";

interface NoteGridProps {
  vault: Vault;
  selectedTag: string | null;
  onOpenNote: (note: NoteCard) => void;
  onDeleteNote: (path: string) => void;
  onCreateNote: () => void;
}

const GRID_KEY = "sefer_grid_columns";

export default function NoteGrid({
  vault,
  selectedTag,
  onOpenNote,
  onDeleteNote,
  onCreateNote,
}: NoteGridProps) {
  const { t } = useI18n();
  const [notes, setNotes] = useState<NoteCard[]>([]);
  const [columns, setColumns] = useState<GridColumns>(() => {
    const saved = localStorage.getItem(GRID_KEY);
    return (saved ? parseInt(saved, 10) : 3) as GridColumns;
  });

  const loadData = useCallback(async () => {
    try {
      const fetchedNotes = await invoke<NoteCard[]>("get_notes_with_tags", {
        vaultPath: vault.path,
      });
      setNotes(fetchedNotes);
    } catch (err) {
      console.error("Error cargando notas/tags:", err);
    }
  }, [vault.path]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let timer: number | undefined;
    const scheduleReload = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => void loadData(), 250);
    };
    const onLocalChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ renamed?: boolean }>).detail;
      if (detail?.renamed) scheduleReload();
    };
    listen<string>("vault-changed", (event) => {
      if (event.payload === vault.path) scheduleReload();
    }).then((fn) => {
      unlisten = fn;
    });
    window.addEventListener("sefer:notes-changed", onLocalChanged);
    return () => {
      if (timer) window.clearTimeout(timer);
      window.removeEventListener("sefer:notes-changed", onLocalChanged);
      if (unlisten) unlisten();
    };
  }, [vault.path, loadData]);

  const changeColumns = (cols: GridColumns) => {
    setColumns(cols);
    localStorage.setItem(GRID_KEY, cols.toString());
  };

  const filteredNotes = selectedTag
    ? notes.filter((n) => n.tags.includes(selectedTag))
    : notes;

  const gridClass = {
    1: "grid-cols-1",
    2: "grid-cols-1 sm:grid-cols-2",
    3: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3",
    4: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4",
  }[columns];

  return (
    <div className="flex flex-col flex-1 min-h-0">
      {/* Cabecera de la cuadrícula: contador, columnas y nueva nota */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4 pb-3 border-b border-line shrink-0">
        <span className="text-sm text-dim">
          {t(
            filteredNotes.length === 1 ? "notes.noteOne" : "notes.noteMany",
            { count: filteredNotes.length },
          )}
          {selectedTag && (
            <span className="text-accent-600 dark:text-accent-400 ml-1">
              #{selectedTag}
            </span>
          )}
        </span>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-xs text-mute">{t("notes.columns")}</span>
            {([1, 2, 3, 4] as GridColumns[]).map((c) => (
              <button
                key={c}
                onClick={() => changeColumns(c)}
                className={`w-7 h-7 text-xs font-bold rounded flex items-center justify-center transition-colors ${
                  columns === c
                    ? "bg-accent-600 text-accent-ink"
                    : "bg-elevated text-dim hover:bg-hover hover:text-ink"
                }`}
              >
                {c}
              </button>
            ))}
          </div>
          <button
            onClick={onCreateNote}
            className="px-3 py-1.5 bg-accent-600 hover:bg-accent-500 text-accent-ink text-sm font-medium rounded-md transition-colors"
          >
            {t("notes.new")}
          </button>
        </div>
      </div>

      {/* Cuadrícula de notas */}
      {filteredNotes.length === 0 ? (
        <div className="flex-1 flex items-center justify-center text-mute text-sm">
          {selectedTag
            ? t("notes.emptyWithTag", { tag: selectedTag })
            : t("notes.emptyInVault")}
        </div>
      ) : (
        <div className={`grid ${gridClass} gap-3 content-start flex-1 min-h-0 overflow-y-auto`}>
          {filteredNotes.map((note) => (
            <div
              key={note.path}
              onClick={() => onOpenNote(note)}
              className="group p-4 bg-surface border border-line rounded-lg cursor-pointer hover:border-accent-500/50 hover:bg-hover transition-all"
            >
              <div className="flex items-start justify-between gap-2 mb-1">
                <h3 className="font-medium text-ink truncate">{note.name}</h3>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteNote(note.path);
                  }}
                  className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-red-500 dark:text-red-400 hover:text-red-400 dark:hover:text-red-300 text-xs px-1 transition-opacity"
                  title={t("notes.delete")}
                >
                  ✕
                </button>
              </div>
              <p className="text-xs text-mute line-clamp-3 mb-2">
                {note.preview || t("notes.emptyNote")}
              </p>
              {note.tags.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {note.tags.map((t) => (
                    <span
                      key={t}
                      className="text-[10px] px-1.5 py-0.5 bg-elevated text-accent-600 dark:text-accent-400 rounded"
                    >
                      #{t}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
