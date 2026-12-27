/**
 * SDK público para plugins de Sefer.
 *
 * Los plugins integrados lo importan como `@sefer/plugin-sdk` (alias a este
 * archivo en `vite.config.ts`). Los plugins instalados en runtime compilan con
 * `@sefer/plugin-sdk` marcado como externo: en la app se resuelve al global
 * `SeferPluginRuntime`, construido aquí por `createPluginRuntime()` y ligado al
 * id, permisos y diccionarios del plugin instalado.
 */
import * as React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import * as ReactDOM from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  getCurrentLanguage,
  getIntlLocale,
  translate,
  useI18n,
  type Language,
} from "../i18n";
import {
  resetPluginSettings,
  setPluginSetting,
  usePluginSetting,
  usePluginSettingsValues,
} from "./settings";
import { getPluginStrings, translateWithPlugin, type PluginDictionary } from "./i18n";
import type { SeferPluginRuntime, VaultFsEntry } from "./types";

type InvokeFn = typeof invoke;
type Vars = Record<string, string | number>;

/** Contexto ligado a un plugin instalado por el host. */
export interface PluginRuntimeContext {
  pluginId?: string;
  permissions?: readonly string[];
  translations?: PluginDictionary;
  appVersion?: string;
}

// Comandos de gestión del host: nunca expuestos a plugins instalados.
const HOST_ONLY_COMMANDS = new Set([
  "install_plugin_from_folder",
  "uninstall_plugin",
  "set_plugin_enabled",
  "list_installed_plugins",
  "read_plugin_asset",
  "read_plugin_asset_base64",
]);

const VAULT_FS_READ = new Set([
  "vault_fs_list",
  "vault_fs_read_markdown",
  "vault_fs_read_canvas",
]);

const VAULT_FS_WRITE = new Set([
  "vault_fs_save_markdown",
  "vault_fs_save_canvas",
  "vault_fs_create_folder",
  "vault_fs_rename_entry",
  "vault_fs_delete_entry",
]);

const CORE_VAULT_READ = new Set([
  "list_vaults",
  "scan_vault",
  "read_note",
  "get_notes_with_tags",
  "get_all_tags",
]);

const CORE_VAULT_WRITE = new Set([
  "save_note",
  "create_note",
  "delete_note",
  "rename_note",
]);

function requiredPermission(command: string): string | null {
  if (VAULT_FS_READ.has(command) || CORE_VAULT_READ.has(command)) return "vault.read";
  if (VAULT_FS_WRITE.has(command) || CORE_VAULT_WRITE.has(command)) return "vault.write";
  if (command.startsWith("plugin:dialog|")) return "dialog";
  if (command.startsWith("plugin:notification|")) return "notification";
  return null;
}

function assertCommandAllowed(command: string, context: PluginRuntimeContext): void {
  if (!context.pluginId) return; // Plugins integrados: confianza del host.
  if (HOST_ONLY_COMMANDS.has(command)) {
    throw new Error(`El comando «${command}» es exclusivo del host de Sefer.`);
  }
  if (command === "app_health" || command === "greet") return;
  const permission = requiredPermission(command);
  if (!permission) {
    throw new Error(`El comando «${command}» no está expuesto a plugins instalados.`);
  }
  if (!context.permissions?.includes(permission)) {
    throw new Error(
      `El plugin «${context.pluginId}» no declara el permiso «${permission}».`,
    );
  }
}

function makeGuardedInvoke(context: PluginRuntimeContext): InvokeFn {
  return (<T>(command: string, args?: Parameters<InvokeFn>[1]): Promise<T> => {
    assertCommandAllowed(command, context);
    return invoke<T>(command, args);
  }) as InvokeFn;
}

function requirePermission(context: PluginRuntimeContext, permission: string): void {
  if (context.pluginId && !context.permissions?.includes(permission)) {
    throw new Error(
      `El plugin «${context.pluginId}» no declara el permiso «${permission}».`,
    );
  }
}

/** Crea el adaptador `vaultFs`; los plugins instalados enlazan su `pluginId`. */
export function createVaultFs(
  rawInvoke: InvokeFn = invoke,
  pluginId?: string,
): SeferPluginRuntime["vaultFs"] {
  const call = <T>(command: string, args: Record<string, unknown>): Promise<T> =>
    rawInvoke<T>(command, pluginId ? { ...args, pluginId } : args);

  return {
    list(vaultPath: string): Promise<{ entries: VaultFsEntry[] }> {
      return call("vault_fs_list", { vaultPath });
    },
    readMarkdown(vaultPath: string, relativePath: string): Promise<string> {
      return call("vault_fs_read_markdown", { vaultPath, relativePath });
    },
    saveMarkdown(
      vaultPath: string,
      relativePath: string,
      content: string,
    ): Promise<void> {
      return call("vault_fs_save_markdown", {
        vaultPath,
        relativePath,
        content,
      });
    },
    readCanvas(
      vaultPath: string,
      relativePath: string,
    ): Promise<Record<string, unknown>> {
      return call("vault_fs_read_canvas", { vaultPath, relativePath });
    },
    saveCanvas(
      vaultPath: string,
      relativePath: string,
      canvas: Record<string, unknown>,
    ): Promise<void> {
      return call("vault_fs_save_canvas", {
        vaultPath,
        relativePath,
        canvas,
      });
    },
    createFolder(vaultPath: string, relativePath: string): Promise<void> {
      return call("vault_fs_create_folder", { vaultPath, relativePath });
    },
    renameEntry(
      vaultPath: string,
      fromRelative: string,
      toRelative: string,
    ): Promise<void> {
      return call("vault_fs_rename_entry", {
        vaultPath,
        fromRelative,
        toRelative,
      });
    },
    deleteEntry(vaultPath: string, relativePath: string): Promise<void> {
      return call("vault_fs_delete_entry", { vaultPath, relativePath });
    },
  };
}

/** API de archivos del Vault, acotada a Vaults registrados en Sefer. */
export const vaultFs = createVaultFs();

const MIME_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  svg: "image/svg+xml",
  webp: "image/webp",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  wasm: "application/wasm",
  json: "application/json",
  css: "text/css",
  txt: "text/plain",
};

function mimeFor(asset: string): string {
  const ext = asset.split(".").pop()?.toLowerCase() ?? "";
  return MIME_TYPES[ext] ?? "application/octet-stream";
}

/** Objeto que el host expone como `SeferPluginRuntime` a los bundles externos. */
export function createPluginRuntime(
  context: PluginRuntimeContext = {},
): SeferPluginRuntime {
  const rawInvoke = context.pluginId
    ? makeGuardedInvoke(context)
    : invoke;
  const pluginId = context.pluginId;
  const dict = context.translations;

  // Se conserva la firma de 3 argumentos del SDK para compatibilidad con
  // bundles ya compilados, pero un plugin instalado solo puede leer/escribir
  // sus propios ajustes y solo si declara el permiso `settings`.
  const assertSettingsAccess = (requestedId: string): void => {
    requirePermission(context, "settings");
    if (pluginId && requestedId !== pluginId) {
      throw new Error(
        `El plugin «${pluginId}» no puede acceder a los ajustes de «${requestedId}».`,
      );
    }
  };

  const boundSettings = {
    usePluginSetting: <T,>(
      requestedId: string,
      key: string,
      defaultValue: T,
    ): T => {
      assertSettingsAccess(requestedId);
      return usePluginSetting(requestedId, key, defaultValue);
    },
    usePluginSettingsValues: (requestedId: string): Record<string, unknown> => {
      assertSettingsAccess(requestedId);
      return usePluginSettingsValues(requestedId);
    },
    setPluginSetting: (requestedId: string, key: string, value: unknown): void => {
      assertSettingsAccess(requestedId);
      setPluginSetting(requestedId, key, value);
    },
    resetPluginSettings: (requestedId: string): void => {
      assertSettingsAccess(requestedId);
      resetPluginSettings(requestedId);
    },
  };

  const boundUseI18n: typeof useI18n = () => {
    const host = useI18n();
    const strings = getPluginStrings(dict, host.lang);
    return {
      ...host,
      t: (key: string, vars?: Vars) =>
        strings[key] !== undefined
          ? translateWithPlugin(dict, key, host.lang, vars)
          : host.t(key, vars),
    };
  };

  return {
    pluginId,
    appVersion: context.appVersion ?? "",
    permissions: context.permissions ?? [],
    React,
    jsxRuntime,
    ReactDOM,
    invoke: rawInvoke,
    listen,
    readAsset(asset: string): Promise<string> {
      if (!pluginId) {
        return Promise.reject(new Error("readAsset solo está disponible para plugins instalados."));
      }
      return invoke<string>("read_plugin_asset", { id: pluginId, asset });
    },
    async readAssetDataUrl(asset: string): Promise<string> {
      if (!pluginId) {
        throw new Error("readAssetDataUrl solo está disponible para plugins instalados.");
      }
      const base64 = await invoke<string>("read_plugin_asset_base64", {
        id: pluginId,
        asset,
      });
      return `data:${mimeFor(asset)};base64,${base64}`;
    },
    useI18n: boundUseI18n,
    t: (key: string, vars?: Vars) =>
      translateWithPlugin(dict, key, getCurrentLanguage(), vars),
    translate: (lang: Language, key: string, vars?: Vars) =>
      translateWithPlugin(dict, key, lang, vars),
    getCurrentLanguage,
    getIntlLocale,
    ...boundSettings,
    vaultFs: createVaultFs(rawInvoke, pluginId),
  };
}

export {
  getCurrentLanguage,
  getIntlLocale,
  invoke,
  listen,
  resetPluginSettings,
  setPluginSetting,
  translate,
  translate as t,
  useI18n,
  usePluginSetting,
  usePluginSettingsValues,
};

export type {
  InstalledPluginInfo,
  PluginApi,
  PluginCommand,
  PluginManifest,
  PluginManifest as PluginManifestInfo,
  PluginPermission,
  PluginSettingsSchema,
  PluginTab,
  PluginTabProps,
  SeferPlugin,
  SeferPluginMeta,
  SeferPluginRuntime,
  VaultFsEntry,
} from "./types";
export type { PluginDictionary } from "./i18n";
