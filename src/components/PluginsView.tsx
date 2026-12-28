import { useSyncExternalStore, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { usePluginRegistry } from "../plugins/usePluginRegistry";
import {
  installPlugin,
  inspectPluginFolder,
  installedPluginsStore,
  loadInstalledPlugins,
  setPluginEnabled,
  uninstallPlugin,
} from "../plugins/runtime";
import { localizePluginMeta } from "../plugins/i18n";
import type {
  PluginErrorInfo,
  PluginSettingsSchema,
  SeferPlugin,
  RegisteredCommand,
  RegisteredTab,
} from "../plugins/types";
import {
  resetPluginSettings,
  setPluginSetting,
  usePluginSettingsValues,
} from "../plugins/settings";
import { useI18n } from "../i18n";

interface PluginsViewProps {
  onOpenTab: (tabId: string) => void;
}

function PuzzleIcon({ className }: { className?: string }) {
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
        d="M14.5 4a2 2 0 00-4 0v.5A1.5 1.5 0 019 6H7a2 2 0 00-2 2v2a1.5 1.5 0 001.5 1.5h.5a2 2 0 010 4h-.5A1.5 1.5 0 005 17v2a2 2 0 002 2h2a1.5 1.5 0 001.5-1.5V19a2 2 0 014 0v.5A1.5 1.5 0 0016 21h2a2 2 0 002-2v-2a1.5 1.5 0 00-1.5-1.5H18a2 2 0 010-4h.5A1.5 1.5 0 0020 10V8a2 2 0 00-2-2h-2a1.5 1.5 0 01-1.5-1.5V4z"
      />
    </svg>
  );
}

interface FieldProps {
  pluginId: string;
  field: PluginSettingsSchema["fields"][number];
  value: unknown;
  onChange: (value: unknown) => void;
}

function SettingsField({ pluginId, field, value, onChange }: FieldProps) {
  const id = `plugin-${pluginId}-${field.key}`;

  if (field.type === "boolean") {
    const checked = typeof value === "boolean" ? value : field.defaultValue;
    return (
      <div className="flex items-start justify-between gap-4 py-3">
        <div className="min-w-0">
          <label htmlFor={id} className="block text-sm font-medium text-ink">
            {field.label}
          </label>
          {field.description && (
            <p className="text-xs text-dim mt-0.5 leading-relaxed">
              {field.description}
            </p>
          )}
        </div>
        <button
          id={id}
          type="button"
          role="switch"
          aria-checked={checked}
          aria-label={field.label}
          onClick={() => onChange(!checked)}
          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${
            checked ? "bg-accent-600" : "bg-line"
          }`}
        >
          <span
            className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
              checked ? "translate-x-4" : "translate-x-0.5"
            }`}
          />
        </button>
      </div>
    );
  }

  if (field.type === "select") {
    const current =
      typeof value === "string" ? value : field.defaultValue;
    return (
      <div className="flex items-start justify-between gap-4 py-3">
        <div className="min-w-0">
          <label htmlFor={id} className="block text-sm font-medium text-ink">
            {field.label}
          </label>
          {field.description && (
            <p className="text-xs text-dim mt-0.5 leading-relaxed">
              {field.description}
            </p>
          )}
        </div>
        <select
          id={id}
          value={current}
          onChange={(e) => onChange(e.target.value)}
          className="shrink-0 rounded-lg border border-line bg-elevated px-2.5 py-1.5 text-sm text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
        >
          {field.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
    );
  }

  const current = typeof value === "string" ? value : field.defaultValue;
  return (
    <div className="py-3">
      <label htmlFor={id} className="block text-sm font-medium text-ink">
        {field.label}
      </label>
      {field.description && (
        <p className="text-xs text-dim mt-0.5 leading-relaxed">
          {field.description}
        </p>
      )}
      <input
        id={id}
        type="text"
        value={current}
        placeholder={field.placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="mt-2 w-full rounded-lg border border-line bg-elevated px-3 py-1.5 text-sm text-ink placeholder:text-mute focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
      />
    </div>
  );
}

interface PluginCardProps {
  plugin: SeferPlugin;
  tabs: RegisteredTab[];
  commands: RegisteredCommand[];
  schema?: PluginSettingsSchema;
  error?: PluginErrorInfo;
  onOpenTab: (tabId: string) => void;
}

function PluginCard({
  plugin,
  tabs,
  commands,
  schema,
  error,
  onOpenTab,
}: PluginCardProps) {
  const { t, lang } = useI18n();
  const values = usePluginSettingsValues(plugin.id);
  const hasOverrides = Object.keys(values).length > 0;
  const localized = localizePluginMeta(plugin, lang);

  return (
    <section className="rounded-2xl border border-line bg-surface overflow-hidden">
      <div className="p-5 flex items-start gap-4">
        <div className="w-10 h-10 rounded-xl bg-accent-500/15 text-accent-600 dark:text-accent-400 flex items-center justify-center shrink-0">
          <PuzzleIcon className="w-5 h-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center flex-wrap gap-2">
            <h2 className="text-base font-semibold text-ink">{localized.name}</h2>
            <span className="px-2 py-0.5 text-[10px] rounded-full bg-elevated border border-line text-mute">
              v{plugin.version}
            </span>
            <span className="px-2 py-0.5 text-[10px] rounded-full bg-accent-500/10 border border-accent-500/30 text-accent-600 dark:text-accent-400">
              {t("plugins.active")}
            </span>
            <span className="px-2 py-0.5 text-[10px] rounded-full bg-elevated border border-line text-mute">
              {plugin.origin === "installed"
                ? t("plugins.originInstalled")
                : t("plugins.originIntegrated")}
            </span>
          </div>
          <p className="text-[11px] text-mute mt-0.5 font-mono break-all">
            {plugin.id}
          </p>
          {localized.description && (
            <p className="text-sm text-dim mt-2 leading-relaxed">
              {localized.description}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2 mt-3">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => onOpenTab(tab.id)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-accent-500/15 text-accent-600 dark:text-accent-400 hover:bg-accent-500/25 border border-accent-500/30 transition-colors"
              >
                {t("plugins.openTab", { name: tab.label })}
              </button>
            ))}
            {commands.length > 0 && (
              <span className="text-[11px] text-mute">
                {commands.length}{" "}
                {t(commands.length === 1 ? "plugins.commandOne" : "plugins.commandMany")}
              </span>
            )}
          </div>

          {(tabs.length > 0 || commands.length > 0) && (
            <div className="mt-3 pt-3 border-t border-line flex flex-col gap-1 text-[11px] text-mute">
              {tabs.length > 0 && (
                <p>
                  <span className="font-medium text-dim">{t("plugins.tabsLabel")}</span>{" "}
                  {tabs.map((tab) => tab.label).join(", ")}
                </p>
              )}
              {commands.length > 0 && (
                <p>
                  <span className="font-medium text-dim">{t("plugins.commandsLabel")}</span>{" "}
                  {commands.map((command) => command.title).join(" · ")}
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {error && (
        <div className="mx-5 mb-4 px-3 py-2 rounded-lg text-xs text-red-600 dark:text-red-400 bg-red-500/10 border border-red-500/30 break-words">
          {error.message}
          {error.disabled ? ` ${t("plugins.disabledSuffix")}` : ""}
        </div>
      )}

      {schema && schema.fields.length > 0 && (
        <div className="border-t border-line bg-base/40 px-5 py-2">
          <div className="flex items-center justify-between gap-3 pt-2 pb-1">
            <h3 className="text-xs font-bold text-mute uppercase tracking-wider">
              {t("plugins.configuration")}
            </h3>
            <button
              type="button"
              onClick={() => resetPluginSettings(plugin.id)}
              disabled={!hasOverrides}
              className="text-[11px] text-dim hover:text-ink disabled:text-mute disabled:cursor-default transition-colors"
            >
              {t("plugins.reset")}
            </button>
          </div>
          <div className="divide-y divide-line">
            {schema.fields.map((field) => (
              <SettingsField
                key={field.key}
                pluginId={plugin.id}
                field={field}
                value={values[field.key]}
                onChange={(value) =>
                  setPluginSetting(plugin.id, field.key, value)
                }
              />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

/** Gestión de plugins instalados en `<app_data_dir>/plugins/`. */
function InstallSection() {
  const { t, lang } = useI18n();
  const installed = useSyncExternalStore(
    installedPluginsStore.subscribe,
    installedPluginsStore.getSnapshot,
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleInstall = async () => {
    setError(null);
    setMessage(null);
    try {
      const selected = await open({
        directory: true,
        multiple: false,
        title: t("plugins.installTitle"),
      });
      if (typeof selected !== "string") return;
      const inspection = await inspectPluginFolder(selected);
      const meta = localizePluginMeta(inspection, lang);
      const perms = inspection.permissions ?? [];
      const permissions =
        perms.length > 0 ? perms.join(", ") : t("plugins.noPermissions");
      const confirmMessage = [
        t("plugins.installConfirm", {
          name: meta.name,
          version: inspection.version,
          permissions,
        }),
        inspection.installedVersion
          ? t("plugins.installConfirmReplace", {
              previous: inspection.installedVersion,
              version: inspection.version,
            })
          : "",
      ]
        .filter(Boolean)
        .join("\n\n");
      if (!window.confirm(confirmMessage)) return;
      setBusy(true);
      const info = await installPlugin(selected);
      setMessage(t("plugins.installSuccess", { name: info.name }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleToggle = async (id: string, enabled: boolean) => {
    setError(null);
    try {
      await setPluginEnabled(id, enabled);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleUninstall = async (id: string) => {
    if (!window.confirm(t("plugins.uninstallConfirm", { name: id }))) return;
    setError(null);
    setMessage(null);
    try {
      await uninstallPlugin(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <section className="rounded-2xl border border-line bg-surface p-5 mb-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold text-ink">
            {t("plugins.installTitle")}
          </h2>
          <p className="text-xs text-dim mt-1 leading-relaxed">
            {t("plugins.installHelp")}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleInstall()}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-accent-600 text-accent-ink hover:bg-accent-700 disabled:opacity-50 transition-colors"
          >
            {t("plugins.installButton")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void loadInstalledPlugins()}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-elevated border border-line text-ink hover:bg-hover disabled:opacity-50 transition-colors"
          >
            {t("plugins.reload")}
          </button>
        </div>
      </div>

      {message && (
        <p className="mt-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
          {message}
        </p>
      )}
      {error && (
        <p className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-400 break-words">
          {error}
        </p>
      )}

      {installed.length === 0 ? (
        <p className="text-[11px] text-mute mt-4">{t("plugins.notInstalled")}</p>
      ) : (
        <div className="mt-4 border-t border-line divide-y divide-line">
          {installed.map((rawInfo) => {
            const info = localizePluginMeta(rawInfo, lang);
            return (
              <div
                key={info.id}
                className="py-2.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-medium text-ink">
                      {info.name}
                    </span>
                    <span className="text-[10px] text-mute font-mono">
                      v{info.version}
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-elevated border border-line text-mute">
                      {info.enabled ? t("plugins.enabled") : t("plugins.disabled")}
                    </span>
                    {!info.integrityOk && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400">
                        {t("plugins.integrityWarning")}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-mute font-mono break-all">
                    {info.id} · apiVersion {info.apiVersion}
                    {info.minAppVersion
                      ? ` · ${t("plugins.minVersionLabel", { version: info.minAppVersion })}`
                      : ""}
                  </p>
                  {info.description && (
                    <p className="text-xs text-dim mt-0.5 leading-relaxed">
                      {info.description}
                    </p>
                  )}
                  {info.permissions && info.permissions.length > 0 && (
                    <p className="text-[10px] text-mute mt-0.5">
                      {info.permissions.join(" · ")}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleToggle(info.id, !info.enabled)}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-elevated border border-line text-ink hover:bg-hover disabled:opacity-50 transition-colors"
                  >
                    {info.enabled
                      ? t("plugins.disabled")
                      : t("plugins.enabled")}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleUninstall(info.id)}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-medium text-red-600 dark:text-red-400 bg-red-500/10 border border-red-500/30 hover:bg-red-500/20 disabled:opacity-50 transition-colors"
                  >
                    {t("plugins.uninstall")}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <p className="text-[11px] text-mute mt-3 leading-relaxed">
        {t("plugins.securityNote")}
      </p>
    </section>
  );
}

/**
 * Sección integrada «Plugins»: muestra los plugins cargados, su información,
 * pestañas/comandos, errores y sus opciones de configuración.
 */
export default function PluginsView({ onOpenTab }: PluginsViewProps) {
  const { t } = useI18n();
  const { plugins, tabs, commands, errors, settings } = usePluginRegistry();
  const orphanErrors = errors.filter(
    (error) => !plugins.some((plugin) => plugin.id === error.pluginId),
  );
  const totalErrors = errors.length;

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-4xl mx-auto px-6 py-8">
        <header className="mb-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-accent-500/15 text-accent-600 dark:text-accent-400 flex items-center justify-center">
              <PuzzleIcon className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-ink">{t("plugins.title")}</h1>
              <p className="text-sm text-dim">{t("plugins.subtitle")}</p>
            </div>
          </div>
        </header>

        <InstallSection />

        {orphanErrors.length > 0 && (
          <div className="mb-5 space-y-2">
            <h2 className="text-xs font-bold text-red-600 dark:text-red-400 uppercase tracking-wider">
              {t("plugins.orphanErrors")}
            </h2>
            {orphanErrors.map((error) => (
              <div
                key={error.pluginId}
                className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3"
              >
                <p className="text-sm font-medium text-ink font-mono break-all">
                  {error.pluginId}
                </p>
                <p className="text-xs text-red-600 dark:text-red-400 mt-1 break-words leading-relaxed">
                  {error.message}
                  {error.disabled ? ` ${t("plugins.disabledSuffix")}` : ""}
                </p>
              </div>
            ))}
          </div>
        )}

        {plugins.length === 0 && totalErrors === 0 ? (
          <div className="rounded-2xl border border-dashed border-line bg-surface px-6 py-12 text-center">
            <PuzzleIcon className="w-10 h-10 mx-auto text-mute opacity-50" />
            <p className="text-base font-medium text-ink mt-3">
              {t("plugins.emptyTitle")}
            </p>
            <p className="text-sm text-dim mt-1 max-w-md mx-auto leading-relaxed">
              {t("plugins.emptyHelp")}
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            {plugins.map((plugin) => (
              <PluginCard
                key={plugin.id}
                plugin={plugin}
                tabs={tabs.filter((tab) => tab.pluginId === plugin.id)}
                commands={commands.filter(
                  (command) => command.pluginId === plugin.id,
                )}
                schema={settings[plugin.id]}
                error={errors.find((error) => error.pluginId === plugin.id)}
                onOpenTab={onOpenTab}
              />
            ))}
          </div>
        )}

        <p className="text-[11px] text-mute mt-6 leading-relaxed">
          {t("plugins.footer")}
        </p>
      </div>
    </div>
  );
}
