import { useEffect, useRef, useState } from "react";
import { Section, pluginSectionId } from "../types";
import type { Theme } from "../theme";
import { usePluginRegistry } from "../plugins/usePluginRegistry";
import { useI18n, type Language } from "../i18n";

interface IconRailProps {
  section: Section;
  onSectionChange: (section: Section) => void;
  theme: Theme;
  onCycleTheme: () => void;
  autoSave: boolean;
  onToggleAutoSave: () => void;
}

function AppMarkIcon() {
  return (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M4 5.5A2.5 2.5 0 016.5 3H20v15H6.5A2.5 2.5 0 004 20.5v-15zM4 20.5A2.5 2.5 0 016.5 18H20v3H6.5A2.5 2.5 0 014 18.5v2zM8 7.5h8M8 11h5" />
    </svg>
  );
}
function PencilIcon() {
  return (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0115.75 21H5.25A2.25 2.25 0 013 18.75V8.25A2.25 2.25 0 015.25 6H10" />
    </svg>
  );
}
function ChecklistIcon() {
  return (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
    </svg>
  );
}
function PuzzleIcon() {
  return (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M14.5 4a2 2 0 00-4 0v.5A1.5 1.5 0 019 6H7a2 2 0 00-2 2v2a1.5 1.5 0 001.5 1.5h.5a2 2 0 010 4h-.5A1.5 1.5 0 005 17v2a2 2 0 002 2h2a1.5 1.5 0 001.5-1.5V19a2 2 0 014 0v.5A1.5 1.5 0 0016 21h2a2 2 0 002-2v-2a1.5 1.5 0 00-1.5-1.5H18a2 2 0 010-4h.5A1.5 1.5 0 0020 10V8a2 2 0 00-2-2h-2a1.5 1.5 0 01-1.5-1.5V4z" />
    </svg>
  );
}
function SunIcon() {
  return (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M12 3v1.5M12 19.5V21M4.22 4.22l1.06 1.06M18.72 18.72l1.06 1.06M3 12h1.5M19.5 12H21M4.22 19.78l1.06-1.06M18.72 5.28l1.06-1.06M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
    </svg>
  );
}
function MoonIcon() {
  return (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z" />
    </svg>
  );
}
function MonitorIcon() {
  return (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M9 17.25v1.5m6-1.5v1.5M3.75 17.25h16.5A1.5 1.5 0 0021.75 15.75V5.25a1.5 1.5 0 00-1.5-1.5H3.75a1.5 1.5 0 00-1.5 1.5v10.5a1.5 1.5 0 001.5 1.5z" />
    </svg>
  );
}
function GearIcon() {
  return (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
    </svg>
  );
}

const railButtonBase =
  "w-10 h-10 rounded-xl flex items-center justify-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500";
function railButtonClass(active: boolean): string {
  return `${railButtonBase} ${active ? "bg-accent-500/15 text-accent-600 dark:text-accent-400" : "text-dim hover:text-ink hover:bg-hover"}`;
}

export default function IconRail({ section, onSectionChange, theme, onCycleTheme, autoSave, onToggleAutoSave }: IconRailProps) {
  const { plugins, tabs: pluginTabs } = usePluginRegistry();
  const { t, lang, setLang } = useI18n();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!settingsOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) setSettingsOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSettingsOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [settingsOpen]);

  const themeLabel = t(`theme.${theme}` as "theme.light");
  const languageOptions: { id: Language; label: string }[] = [
    { id: "es", label: t("language.es") },
    { id: "en", label: t("language.en") },
  ];

  return (
    <nav className="w-14 shrink-0 bg-surface border-r border-line flex flex-col items-center justify-between py-3" aria-label={t("nav.main")}>
      <div className="flex flex-col items-center gap-1.5">
        <div className="w-10 h-10 rounded-xl bg-accent-500/15 text-accent-600 dark:text-accent-400 flex items-center justify-center" title={t("nav.appName")} aria-label={t("nav.appName")}>
          <AppMarkIcon />
        </div>
        <div className="w-6 h-px bg-line my-1" />
        <button onClick={() => onSectionChange("notas")} className={railButtonClass(section === "notas")} title={t("nav.notes")} aria-label={t("nav.notes")} aria-current={section === "notas" ? "page" : undefined}>
          <PencilIcon />
        </button>
        <button onClick={() => onSectionChange("todos")} className={railButtonClass(section === "todos")} title={t("nav.todos")} aria-label={t("nav.todos")} aria-current={section === "todos" ? "page" : undefined}>
          <ChecklistIcon />
        </button>
        {pluginTabs.length > 0 && <div className="w-6 h-px bg-line my-1" />}
        {pluginTabs.map((tab) => {
          const TabIcon = tab.icon ?? PuzzleIcon;
          const active = section === pluginSectionId(tab.id);
          const pluginName = plugins.find((p) => p.id === tab.pluginId)?.name ?? tab.pluginId;
          return (
            <button key={tab.id} onClick={() => onSectionChange(pluginSectionId(tab.id))} className={railButtonClass(active)} title={`${tab.label} · ${pluginName}`} aria-label={tab.label} aria-current={active ? "page" : undefined}>
              <TabIcon className="w-5 h-5" />
            </button>
          );
        })}
      </div>

      <div ref={settingsRef} className="relative flex flex-col items-center gap-1.5">
        {settingsOpen && (
          <div className="absolute bottom-0 left-full ml-3 w-72 max-w-[calc(100vw-4.5rem)] max-h-[75vh] overflow-y-auto rounded-xl border border-line bg-surface p-4 shadow-2xl shadow-black/20 z-50">
            <h3 className="text-sm font-semibold text-ink mb-3">{t("options.title")}</h3>

            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink">{t("options.autosave")}</p>
                <p className="text-xs text-dim mt-1 leading-relaxed">{t("options.autosaveHelp")}</p>
              </div>
              <button role="switch" aria-checked={autoSave} aria-label={t("options.autosaveAria")} onClick={onToggleAutoSave} className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${autoSave ? "bg-accent-600" : "bg-line"}`}>
                <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${autoSave ? "translate-x-4" : "translate-x-0.5"}`} />
              </button>
            </div>

            <div className="mt-4 pt-3 border-t border-line">
              <h4 className="text-xs font-bold text-mute uppercase tracking-wider mb-2">{t("options.language")}</h4>
              <p className="text-xs text-dim leading-relaxed mb-2">{t("options.languageHelp")}</p>
              <div className="grid grid-cols-2 gap-2">
                {languageOptions.map((opt) => (
                  <button key={opt.id} type="button" onClick={() => setLang(opt.id)} className={`px-3 py-2 rounded-lg text-xs font-medium border transition-colors ${lang === opt.id ? "bg-accent-500/15 text-accent-600 dark:text-accent-400 border-accent-500/30" : "border-line text-dim hover:text-ink hover:bg-hover"}`}>
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4 pt-3 border-t border-line">
              <h4 className="text-xs font-bold text-mute uppercase tracking-wider mb-2">{t("options.plugins")}</h4>
              <p className="text-xs text-dim leading-relaxed mb-2">
                {plugins.length === 0 ? t("options.noPlugins") : t(plugins.length === 1 ? "options.pluginsLoaded" : "options.pluginsLoadedPlural", { count: plugins.length })}
              </p>
              <button type="button" onClick={() => { setSettingsOpen(false); onSectionChange("plugins"); }} className="w-full px-3 py-2 rounded-lg text-xs font-medium bg-accent-500/15 text-accent-600 dark:text-accent-400 hover:bg-accent-500/25 border border-accent-500/30 transition-colors">
                {t("options.viewPlugins")}
              </button>
            </div>

            <div className="mt-4 pt-3 border-t border-line space-y-1">
              <p className="text-xs text-mute">{t("options.currentTheme")} <span className="text-dim">{themeLabel}</span></p>
              <p className="text-xs text-mute">{t("options.commandPalette")} <kbd className="px-1 py-0.5 text-[10px] rounded border border-line">Ctrl/⌘ K</kbd></p>
            </div>
          </div>
        )}

        <button onClick={() => onSectionChange("plugins")} className={railButtonClass(section === "plugins")} title={t("nav.pluginCount", { count: plugins.length })} aria-label={t("nav.plugins")} aria-current={section === "plugins" ? "page" : undefined}>
          <PuzzleIcon />
        </button>
        <button onClick={onCycleTheme} className={railButtonClass(false)} title={t("nav.themeChange", { label: themeLabel })} aria-label={t("nav.themeAria", { label: themeLabel })}>
          {theme === "light" ? <SunIcon /> : theme === "dark" ? <MoonIcon /> : <MonitorIcon />}
        </button>
        <button onClick={() => setSettingsOpen((open) => !open)} className={railButtonClass(settingsOpen)} title={t("nav.options")} aria-label={t("nav.options")} aria-haspopup="dialog" aria-expanded={settingsOpen}>
          <GearIcon />
        </button>
      </div>
    </nav>
  );
}
