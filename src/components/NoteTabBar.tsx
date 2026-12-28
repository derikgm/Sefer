import { useI18n } from "../i18n";
import type { OpenTab } from "../types";

interface NoteTabBarProps {
  tabs: OpenTab[];
  activeTabId: string | null;
  autoSave: boolean;
  onActivate: (id: string | null) => void;
  onClose: (id: string) => void;
  onCloseAll: () => void;
}

function GridIcon() {
  return (
    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z" />
    </svg>
  );
}

export default function NoteTabBar({
  tabs,
  activeTabId,
  autoSave,
  onActivate,
  onClose,
  onCloseAll,
}: NoteTabBarProps) {
  const { t } = useI18n();

  return (
    <div
      className="flex items-center h-10 border-b border-line bg-surface shrink-0 overflow-x-auto"
      role="tablist"
      aria-label={t("tabs.ariaLabel")}
    >
      <button
        type="button"
        onClick={() => onActivate(null)}
        title={t("tabs.showGrid")}
        aria-label={t("tabs.showGrid")}
        className={`h-full px-3 flex items-center gap-1.5 text-xs border-r border-line shrink-0 transition-colors ${
          activeTabId === null
            ? "bg-base text-ink border-t-2 border-t-accent-500"
            : "text-dim hover:text-ink hover:bg-hover"
        }`}
      >
        <GridIcon />
        <span className="hidden sm:inline">{t("tabs.grid")}</span>
      </button>

      <div className="flex-1 flex items-center min-w-0 h-full">
        {tabs.map((tab) => {
          const active = tab.id === activeTabId;
          return (
            <div
              key={tab.id}
              role="tab"
              aria-selected={active}
              className={`group flex items-center gap-1.5 h-full px-3 border-r border-line text-xs shrink-0 max-w-56 transition-colors ${
                active
                  ? "bg-base text-ink border-t-2 border-t-accent-500"
                  : "text-dim hover:text-ink hover:bg-hover border-t-2 border-t-transparent"
              }`}
            >
              <button
                type="button"
                onClick={() => onActivate(tab.id)}
                className="truncate min-w-0 text-left focus:outline-none"
                title={tab.path}
              >
                {tab.name}
              </button>
              {tab.dirty && !autoSave && (
                <span
                  className="w-2 h-2 rounded-full bg-accent-500 ring-2 ring-accent-500/25 shrink-0"
                  title={t("editor.unsaved")}
                  aria-label={t("editor.unsaved")}
                />
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onClose(tab.id);
                }}
                title={t("tabs.close", { name: tab.name })}
                aria-label={t("tabs.close", { name: tab.name })}
                className="w-5 h-5 flex items-center justify-center rounded shrink-0 text-mute hover:text-ink hover:bg-hover focus:outline-none"
              >
                ×
              </button>
            </div>
          );
        })}
      </div>

      {tabs.length > 0 && (
        <button
          type="button"
          onClick={onCloseAll}
          title={t("tabs.closeAll")}
          aria-label={t("tabs.closeAll")}
          className="h-full px-3 text-xs text-mute hover:text-ink hover:bg-hover border-l border-line shrink-0 transition-colors"
        >
          {t("tabs.closeAllShort")}
        </button>
      )}
    </div>
  );
}
