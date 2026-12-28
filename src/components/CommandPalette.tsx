import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../i18n";

export interface PaletteCommand {
  id: string;
  title: string;
  group: string;
  subtitle?: string;
  run: () => void | Promise<void>;
}

interface CommandPaletteProps {
  open: boolean;
  commands: PaletteCommand[];
  onClose: () => void;
}

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export default function CommandPalette({
  open,
  commands,
  onClose,
}: CommandPaletteProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => {
    const q = normalize(query.trim());
    if (!q) return commands;
    const terms = q.split(/\s+/);
    return commands.filter((command) => {
      const haystack = normalize(
        `${command.title} ${command.group} ${command.subtitle ?? ""}`,
      );
      return terms.every((term) => haystack.includes(term));
    });
  }, [commands, query]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setIndex(0);
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    setIndex((current) => {
      if (filtered.length === 0) return 0;
      return Math.min(current, filtered.length - 1);
    });
  }, [filtered.length]);

  if (!open) return null;

  const runCommand = async (command: PaletteCommand | undefined) => {
    if (!command) return;
    onClose();
    try {
      await command.run();
    } catch (err) {
      console.error(`Error ejecutando el comando «${command.id}»:`, err);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (filtered.length > 0) {
        setIndex((i) => (i + 1) % filtered.length);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (filtered.length > 0) {
        setIndex((i) => (i - 1 + filtered.length) % filtered.length);
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      void runCommand(filtered[index]);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center bg-black/40 backdrop-blur-sm p-4 pt-[12vh]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("commandPalette.commands")}
        className="w-full max-w-lg rounded-2xl border border-line bg-surface shadow-2xl shadow-black/25 overflow-hidden"
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-3 px-4 border-b border-line">
          <svg
            className="w-4 h-4 text-mute shrink-0"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M21 21l-4.35-4.35m1.35-5.65a7 7 0 11-14 0 7 7 0 0114 0z"
            />
          </svg>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("commandPalette.placeholder")}
            aria-label={t("commandPalette.commands")}
            className="flex-1 bg-transparent py-3.5 text-sm text-ink placeholder:text-mute focus:outline-none"
          />
          <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] rounded border border-line text-mute">
            Esc
          </kbd>
        </div>

        <div className="max-h-[50vh] overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <p className="px-3 py-8 text-center text-sm text-mute">
              {t("commandPalette.empty")}
            </p>
          ) : (
            <ul role="listbox" aria-label={t("commandPalette.commands")} className="space-y-0.5">
              {filtered.map((command, i) => (
                <li key={command.id} role="option" aria-selected={i === index}>
                  <button
                    type="button"
                    onMouseEnter={() => setIndex(i)}
                    onClick={() => void runCommand(command)}
                    className={`w-full flex items-center justify-between gap-3 text-left px-3 py-2 rounded-lg transition-colors ${
                      i === index
                        ? "bg-accent-500/15 text-accent-700 dark:text-accent-300"
                        : "text-ink hover:bg-hover"
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block text-sm truncate">
                        {command.title}
                      </span>
                      <span className="block text-[11px] text-mute truncate">
                        {command.group}
                        {command.subtitle ? ` · ${command.subtitle}` : ""}
                      </span>
                    </span>
                    {i === index && (
                      <span className="text-[10px] text-mute shrink-0">
                        ↵
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 px-4 py-2 border-t border-line text-[11px] text-mute">
          <span>↑↓ navegar · Enter ejecutar · Esc cerrar</span>
          <span>{filtered.length} comandos</span>
        </div>
      </div>
    </div>
  );
}
