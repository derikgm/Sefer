import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../i18n";

interface NoteOption {
  name: string;
  path: string;
}

interface NotePickerDialogProps {
  notes: NoteOption[];
  selectedPath: string | null;
  onSelect: (path: string) => void;
  onClose: () => void;
}

export default function NotePickerDialog({ notes, selectedPath, onSelect, onClose }: NotePickerDialogProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter((n) => n.name.toLowerCase().includes(q) || n.path.toLowerCase().includes(q));
  }, [notes, query]);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center bg-black/45 p-4 pt-[12vh]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-label={t("todoEditor.pickNoteTitle")}
    >
      <div className="w-full max-w-lg rounded-2xl border border-line bg-surface shadow-2xl shadow-black/20 dark:shadow-black/60 overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-line">
          <div>
            <h4 className="text-sm font-semibold text-ink">{t("todoEditor.pickNoteTitle")}</h4>
            <p className="text-[11px] text-mute mt-0.5">{t("todoEditor.pickNoteHint")}</p>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-lg text-mute hover:text-ink hover:bg-hover transition-colors" aria-label={t("common.close")}>
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <div className="p-3 border-b border-line">
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("todoEditor.pickNoteSearch")}
            className="w-full px-3 py-2 rounded-lg border border-line bg-base text-sm text-ink placeholder:text-mute focus:outline-none focus:ring-2 focus:ring-accent-500/60"
          />
        </div>

        <div className="max-h-[50vh] overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-mute">{t("todoEditor.pickNoteEmpty")}</p>
          ) : (
            <div className="space-y-1">
              {filtered.map((note) => {
                const active = note.path === selectedPath;
                return (
                  <button
                    key={note.path}
                    type="button"
                    onClick={() => onSelect(note.path)}
                    className={`w-full text-left px-3 py-2 rounded-lg border transition-colors ${active ? "bg-accent-500/10 border-accent-500/30 text-ink" : "border-transparent hover:bg-hover text-ink"}`}
                  >
                    <div className="text-sm font-medium truncate">{note.name}</div>
                    <div className="text-[11px] text-mute truncate mt-0.5">{note.path}</div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
