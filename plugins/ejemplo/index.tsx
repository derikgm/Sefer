import { useEffect, useState } from "react";
import type { PluginTabProps, SeferPlugin } from "../../src/plugins/types";
import { getCurrentLanguage, translate, useI18n } from "../../src/i18n";

const tr = (key: string) => translate(getCurrentLanguage(), key);

function ClockIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      aria-hidden="true"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={1.8}
        d="M12 8v4l3 2m6-2a9 9 0 11-18 0 9 9 0 0118 0z"
      />
    </svg>
  );
}

function ExamplePanel({ vault }: PluginTabProps) {
  const { t, locale } = useI18n();
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-2xl mx-auto">
        <div className="flex items-center gap-3 mb-2">
          <h2 className="text-2xl font-semibold text-ink">
            {t("ejemplo.panelTitle")}
          </h2>
          <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30">
            {t("ejemplo.badge")}
          </span>
        </div>
        <p className="text-sm text-dim mb-6 leading-relaxed">
          {t("ejemplo.intro", {
            file: "plugins/ejemplo/index.tsx",
            registry: "PluginRegistry",
            folder: "plugins/ejemplo/",
          })}
        </p>

        <div className="grid gap-3 sm:grid-cols-2 mb-3">
          <div className="p-4 rounded-xl border border-line bg-surface">
            <h3 className="text-xs font-bold text-mute uppercase tracking-wider mb-2">
              {t("ejemplo.activeVault")}
            </h3>
            {vault ? (
              <>
                <p className="text-sm font-medium text-ink truncate">
                  {vault.name}
                </p>
                <p className="text-xs text-mute mt-1 break-all">{vault.path}</p>
              </>
            ) : (
              <p className="text-sm text-dim">{t("ejemplo.noVault")}</p>
            )}
          </div>
          <div className="p-4 rounded-xl border border-line bg-surface">
            <h3 className="text-xs font-bold text-mute uppercase tracking-wider mb-2">
              {t("ejemplo.localTime")}
            </h3>
            <p className="text-2xl font-mono text-ink tabular-nums">
              {now.toLocaleTimeString(locale)}
            </p>
          </div>
        </div>

        <div className="p-4 rounded-xl border border-line bg-surface">
          <h3 className="text-xs font-bold text-mute uppercase tracking-wider mb-2">
            {t("ejemplo.exampleCommand")}
          </h3>
          <p className="text-sm text-dim leading-relaxed">
            {t("ejemplo.commandHint", { ctrl: "Ctrl", k: "K" })}
          </p>
        </div>
      </div>
    </div>
  );
}

const examplePlugin: SeferPlugin = {
  id: "ejemplo",
  name: tr("ejemplo.name"),
  version: "0.1.0",
  description: tr("ejemplo.description"),
  tabs: [
    {
      id: "panel",
      label: tr("ejemplo.name"),
      icon: ClockIcon,
      component: ExamplePanel,
    },
  ],
  commands: [
    {
      id: "saludar",
      title: tr("ejemplo.commandTitle"),
      run: () => {
        window.alert(tr("ejemplo.alert"));
      },
    },
  ],
};

export default examplePlugin;
