import loaders from "virtual:sefer-plugins";
import { pluginRegistry } from "./registry";
import type { PluginDictionary } from "./i18n";
import type {
  PluginErrorInfo,
  SeferPlugin,
  SeferPluginModule,
} from "./types";

export interface LoadReport {
  loaded: string[];
  failed: PluginErrorInfo[];
}

function isPluginObject(value: unknown): value is SeferPlugin {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as SeferPlugin).id === "string" &&
    typeof (value as SeferPlugin).name === "string"
  );
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

export interface RegisterOptions {
  origin?: "integrated" | "installed";
  permissions?: string[];
  i18n?: PluginDictionary;
}

export async function registerModule(
  loaderId: string,
  module: SeferPluginModule,
  options: RegisterOptions = {},
): Promise<string | null> {
  const exported = module.default ?? module.plugin;
  const moduleMeta = module.meta;
  const dictionary = options.i18n;

  if (typeof exported === "function") {
    return await pluginRegistry.activate(loaderId, exported, {
      ...moduleMeta,
      origin: options.origin ?? moduleMeta?.origin ?? "integrated",
      permissions: options.permissions ?? moduleMeta?.permissions,
      i18n: dictionary ?? moduleMeta?.i18n,
    });
  }

  if (isPluginObject(exported)) {
    const id = exported.id ?? moduleMeta?.id ?? loaderId;
    if (pluginRegistry.hasPlugin(id)) {
      console.warn(
        `[sefer-plugins] «${loaderId}» aporta el plugin «${id}», ya registrado; se omite.`,
      );
      return null;
    }
    pluginRegistry.registerPlugin({
      ...exported,
      origin: options.origin ?? exported.origin ?? "integrated",
      permissions: options.permissions ?? exported.permissions,
      i18n: dictionary ?? exported.i18n,
    });
    return id;
  }

  if (typeof module.activate === "function") {
    return await pluginRegistry.activate(loaderId, module.activate, {
      ...moduleMeta,
      origin: options.origin ?? moduleMeta?.origin ?? "integrated",
      permissions: options.permissions ?? moduleMeta?.permissions,
      i18n: dictionary ?? moduleMeta?.i18n,
    });
  }

  throw new Error(
    "El módulo no exporta un plugin válido (default, plugin o activate).",
  );
}

let pending: Promise<LoadReport> | null = null;

/**
 * Carga todos los plugins descubiertos por Vite (carpeta `plugins/` y paquetes
 * NPM con el campo `seferPlugin`). Cada plugin falla de forma aislada: un error
 * de importación o activación no impide cargar los demás ni arrancar Sefer.
 */
export function loadDiscoveredPlugins(): Promise<LoadReport> {
  if (pending) return pending;

  pending = (async () => {
    const report: LoadReport = { loaded: [], failed: [] };

    for (const loader of loaders) {
      try {
        const module = (await loader.load()) as SeferPluginModule;
        const id = await registerModule(loader.id, module);
        if (id) {
          report.loaded.push(id);
          console.info(`[sefer-plugins] Plugin cargado: ${id}`);
        }
      } catch (err) {
        const message = errorMessage(err);
        console.error(`[sefer-plugins] Error cargando «${loader.id}»:`, err);
        pluginRegistry.reportError(loader.id, message);
        report.failed.push({ pluginId: loader.id, message });
      }
    }

    return report;
  })();

  return pending;
}
