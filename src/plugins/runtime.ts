import { useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { registerModule, type LoadReport } from "./loader";
import { pluginRegistry } from "./registry";
import { createPluginRuntime, type PluginRuntimeContext } from "./sdk";
import { deletePluginSettings } from "./settings";
import { scopePluginCss } from "./css";
import type {
  InstalledPluginInfo,
  PluginErrorInfo,
  PluginInspection,
  PluginPermission,
  SeferPluginModule,
} from "./types";

/** Versión del contrato de plugins soportada por este host. */
export const RUNTIME_API_VERSION = 1;

export const KNOWN_PERMISSIONS: readonly PluginPermission[] = [
  "vault.read",
  "vault.write",
  "settings",
  "i18n",
  "dialog",
  "notification",
];

function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

let appVersionPromise: Promise<string> | null = null;

/** Versión de Sefer (semver) notificada por el núcleo Rust. */
export function getAppVersion(): Promise<string> {
  if (!appVersionPromise) {
    appVersionPromise = invoke<{ version: string }>("app_health")
      .then((health) => health.version)
      .catch((err) => {
        appVersionPromise = null;
        throw err;
      });
  }
  return appVersionPromise;
}

function parseSemver(value: string): [number, number, number] | null {
  const match = value.trim().match(/^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** Comprobación semver de versión mínima (defensa en profundidad del frontend). */
export function isVersionAtLeast(actual: string, required: string): boolean {
  const a = parseSemver(actual);
  const r = parseSemver(required);
  if (!a || !r) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] !== r[i]) return a[i] > r[i];
  }
  return true;
}

let installedSnapshot: InstalledPluginInfo[] = [];
const installedListeners = new Set<() => void>();

/** Estado de plugins instalados en `<app_data_dir>/plugins/`. */
export const installedPluginsStore = {
  subscribe: (listener: () => void): (() => void) => {
    installedListeners.add(listener);
    return () => installedListeners.delete(listener);
  },
  getSnapshot: (): InstalledPluginInfo[] => installedSnapshot,
};

function setInstalled(list: InstalledPluginInfo[]): void {
  installedSnapshot = list;
  for (const listener of installedListeners) listener();
}

/** Generación de carga: permite remontar vistas de plugins al recargar. */
let generation = 0;
const generationListeners = new Set<() => void>();

export const pluginGenerationStore = {
  subscribe: (listener: () => void): (() => void) => {
    generationListeners.add(listener);
    return () => generationListeners.delete(listener);
  },
  getSnapshot: (): number => generation,
};

export function usePluginGeneration(): number {
  return useSyncExternalStore(
    pluginGenerationStore.subscribe,
    pluginGenerationStore.getSnapshot,
    pluginGenerationStore.getSnapshot,
  );
}

function bumpGeneration(): void {
  generation += 1;
  for (const listener of generationListeners) listener();
}

const styleElements = new Map<string, HTMLStyleElement>();
let loadedIds: string[] = [];
let knownInstalledIds = new Set<string>();

function injectStyle(id: string, css: string): void {
  if (typeof document === "undefined") return;
  removeStyle(id);
  const el = document.createElement("style");
  el.dataset.seferPlugin = id;
  el.textContent = scopePluginCss(css, id);
  document.head.appendChild(el);
  styleElements.set(id, el);
}

function removeStyle(id: string): void {
  const el = styleElements.get(id);
  if (el) {
    el.remove();
    styleElements.delete(id);
  }
}

/**
 * Shim mínimo de `process` para bundles de terceros compilados sin `define`.
 * Se pasa como parámetro de `new Function`, así que queda acotado al bundle y
 * a las funciones creadas desde él sin contaminar el global del host.
 */
const PLUGIN_PROCESS_SHIM = Object.freeze({
  env: Object.freeze({ NODE_ENV: "production" }),
  browser: true,
  nextTick: (fn: (...args: unknown[]) => void, ...args: unknown[]) => {
    queueMicrotask(() => fn(...args));
  },
});

/**
 * Evalúa un bundle IIFE compilado con `vite.plugin.config.ts`.
 * El bundle recibe el host acotado al plugin como `SeferPluginRuntime` y
 * devuelve el objeto exportado en `SeferPluginBundle`.
 */
export function evaluatePluginBundle(
  code: string,
  context: PluginRuntimeContext = {},
): SeferPluginModule {
  const runtime = createPluginRuntime(context);
  let factory: (host: typeof runtime, proc: typeof PLUGIN_PROCESS_SHIM) => unknown;
  try {
    factory = new Function(
      "SeferPluginRuntime",
      "process",
      `${code}\n;return typeof SeferPluginBundle !== "undefined" ? SeferPluginBundle : undefined;`,
    ) as (host: typeof runtime, proc: typeof PLUGIN_PROCESS_SHIM) => unknown;
  } catch (err) {
    throw new Error(
      `El bundle no es JavaScript válido: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  const exported = factory(runtime, PLUGIN_PROCESS_SHIM);
  if (!exported || typeof exported !== "object") {
    throw new Error(
      "El bundle no expuso SeferPluginBundle con un plugin válido.",
    );
  }
  return exported as SeferPluginModule;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function loadOne(info: InstalledPluginInfo, appVersion: string): Promise<string | null> {
  if (info.apiVersion !== RUNTIME_API_VERSION) {
    throw new Error(
      `apiVersion ${info.apiVersion} no soportada (se espera ${RUNTIME_API_VERSION}).`,
    );
  }
  if (info.integrityOk === false) {
    throw new Error(
      "La integridad del plugin no coincide con la instalación; reinstálalo desde su carpeta.",
    );
  }
  if (info.minAppVersion && !isVersionAtLeast(appVersion, info.minAppVersion)) {
    throw new Error(
      `El plugin requiere Sefer >= ${info.minAppVersion} (instalada: ${appVersion}).`,
    );
  }
  for (const perm of info.permissions ?? []) {
    if (!KNOWN_PERMISSIONS.includes(perm as PluginPermission)) {
      console.warn(`[sefer-plugins] Permiso desconocido «${perm}» en «${info.id}».`);
    }
  }
  const entry = await invoke<string>("read_plugin_asset", {
    id: info.id,
    asset: "entry",
  });
  if (info.style) {
    const css = await invoke<string>("read_plugin_asset", {
      id: info.id,
      asset: "style",
    });
    injectStyle(info.id, css);
  }
  const context: PluginRuntimeContext = {
    pluginId: info.id,
    permissions: info.permissions ?? [],
    translations: info.i18n,
    appVersion,
  };
  const module = evaluatePluginBundle(entry, context);
  // Los metadatos del manifiesto instalado mandan sobre los del bundle: así el
  // nombre, la versión y la descripción mostrados por el host coinciden con
  // plugin.json (y se localizan con `i18n`), sin claves de traducción crudas.
  const installedModule: SeferPluginModule = {
    ...module,
    meta: {
      ...module.meta,
      id: info.id,
      name: info.name,
      version: info.version,
      description: info.description,
    },
  };
  return registerModule(`installed:${info.id}`, installedModule, {
    origin: "installed",
    permissions: info.permissions,
    i18n: info.i18n,
  });
}

/**
 * Descarga y activa los plugins instalados en `<app_data_dir>/plugins/`.
 * Cada plugin falla de forma aislada; el núcleo arranca aunque ninguno cargue.
 */
export async function loadInstalledPlugins(): Promise<LoadReport> {
  const report: LoadReport = { loaded: [], failed: [] };

  for (const id of loadedIds) {
    pluginRegistry.unregisterPlugin(id);
    pluginRegistry.clearError(id);
    removeStyle(id);
  }
  loadedIds = [];

  if (!isTauri()) {
    bumpGeneration();
    return report;
  }

  let installed: InstalledPluginInfo[];
  try {
    installed = await invoke<InstalledPluginInfo[]>("list_installed_plugins");
  } catch (err) {
    console.error("[sefer-plugins] No se pudieron listar los plugins:", err);
    setInstalled([]);
    bumpGeneration();
    return report;
  }
  setInstalled(installed);

  // Limpia ajustes de plugins que ya no están instalados (p. ej. borrados a mano).
  const currentIds = new Set(installed.map((info) => info.id));
  for (const id of knownInstalledIds) {
    if (!currentIds.has(id)) deletePluginSettings(id);
  }
  knownInstalledIds = currentIds;

  let appVersion = "";
  try {
    appVersion = await getAppVersion();
  } catch (err) {
    console.error("[sefer-plugins] No se pudo obtener la versión de Sefer:", err);
  }

  for (const info of installed) {
    if (!info.enabled) continue;
    loadedIds.push(info.id);
    try {
      const id = await loadOne(info, appVersion);
      if (id) {
        report.loaded.push(id);
        console.info(`[sefer-plugins] Plugin instalado cargado: ${id}`);
      }
    } catch (err) {
      const message = errorMessage(err);
      console.error(`[sefer-plugins] Error cargando «${info.id}»:`, err);
      pluginRegistry.reportError(info.id, message);
      report.failed.push({ pluginId: info.id, message } satisfies PluginErrorInfo);
    }
  }
  bumpGeneration();
  return report;
}

/** Valida una carpeta de plugin antes de instalarla o reemplazarla. */
export function inspectPluginFolder(path: string): Promise<PluginInspection> {
  return invoke<PluginInspection>("inspect_plugin_folder", { path });
}

/** Instala una carpeta de plugin (con `plugin.json` y bundle compilado) y la activa. */
export async function installPlugin(path: string): Promise<InstalledPluginInfo> {
  const info = await invoke<InstalledPluginInfo>("install_plugin_from_folder", {
    path,
  });
  await loadInstalledPlugins();
  return info;
}

/** Desinstala un plugin de `<app_data_dir>/plugins/` y borra sus ajustes. */
export async function uninstallPlugin(id: string): Promise<void> {
  await invoke<void>("uninstall_plugin", { id });
  deletePluginSettings(id);
  await loadInstalledPlugins();
}

/** Activa o desactiva un plugin instalado y recarga el registro. */
export async function setPluginEnabled(
  id: string,
  enabled: boolean,
): Promise<void> {
  await invoke<void>("set_plugin_enabled", { id, enabled });
  await loadInstalledPlugins();
}
