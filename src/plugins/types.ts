import type { ComponentType } from "react";
import type { Vault } from "../types";
import type { PluginDictionary } from "./i18n";

/** Props que recibe el componente de una pestaña aportada por un plugin. */
export interface PluginTabProps {
  /** Vault activo en la app, o null si no hay ninguno abierto. */
  vault: Vault | null;
}

/** Pestaña/sección que un plugin añade al riel de navegación. */
export interface PluginTab {
  /**
   * Identificador local a la pestaña. El registro lo cualifica con el id del
   * plugin (`<pluginId>:<id>`) para evitar colisiones.
   */
  id: string;
  /** Texto visible en tooltips/etiquetas accesibles. */
  label: string;
  /** Icono opcional; recibe las clases de tamaño del riel. */
  icon?: ComponentType<{ className?: string }>;
  component: ComponentType<PluginTabProps>;
}

/** Pestaña ya registrada, con su id cualificado y el plugin que la aporta. */
export interface RegisteredTab extends PluginTab {
  pluginId: string;
}

/** Comando ejecutable desde la paleta (Ctrl/Cmd+K). */
export interface PluginCommand {
  id: string;
  title: string;
  run: () => void | Promise<void>;
}

/** Comando ya registrado, con su id cualificado y el plugin que lo aporta. */
export interface RegisteredCommand extends PluginCommand {
  pluginId: string;
}

/** Campo configurable que un plugin declara y se muestra en la sección Plugins. */
export type PluginSettingField =
  | {
      key: string;
      type: "boolean";
      label: string;
      description?: string;
      defaultValue: boolean;
    }
  | {
      key: string;
      type: "text";
      label: string;
      description?: string;
      defaultValue: string;
      placeholder?: string;
    }
  | {
      key: string;
      type: "select";
      label: string;
      description?: string;
      defaultValue: string;
      options: { value: string; label: string }[];
    };

/** Esquema de configuración que un plugin puede exponer al usuario. */
export interface PluginSettingsSchema {
  fields: PluginSettingField[];
}

/**
 * Manifiesto declarativo de un plugin. El núcleo nunca importa el plugin
 * directamente: el cargador lo descubre y lo registra.
 */
export interface SeferPlugin {
  id: string;
  name: string;
  version: string;
  description?: string;
  tabs?: PluginTab[];
  commands?: PluginCommand[];
  /** Componentes reutilizables que el plugin expone al registro. */
  components?: Record<string, ComponentType<any>>;
  /** Configuración visible y editable desde la sección Plugins. */
  settings?: PluginSettingsSchema;
  /** Origen del plugin: integrado en el bundle o instalado en runtime. */
  origin?: "integrated" | "installed";
  /** Permisos declarados en el manifiesto de un plugin instalado. */
  permissions?: string[];
  /** Catálogo propio de traducciones (idioma → clave → texto). */
  i18n?: PluginDictionary;
}

/** API con la que se registra un plugin mediante `activate(api)`. */
export interface PluginApi {
  readonly pluginId: string;
  /** Traduce con el diccionario del plugin (fallback al catálogo del host). */
  t(key: string, vars?: Record<string, string | number>): string;
  registerTab(tab: PluginTab): void;
  registerCommand(command: PluginCommand): void;
  registerComponent(id: string, component: ComponentType<any>): void;
  registerSettings(schema: PluginSettingsSchema): void;
}

/** Metadatos que un plugin imperativo puede declarar junto a `activate`. */
export type SeferPluginMeta = Pick<SeferPlugin, "id" | "name" | "version"> &
  Pick<Partial<SeferPlugin>, "description" | "origin" | "permissions" | "i18n">;

/** Módulo que puede exportar un archivo de plugin. */
export interface SeferPluginModule {
  /** Forma declarativa recomendada, o función `activate(api)`. */
  default?: SeferPlugin | ((api: PluginApi) => void | Promise<void>);
  /** Alternativa a `default` para plugins declarativos. */
  plugin?: SeferPlugin;
  /** Forma imperativa alternativa. */
  activate?: (api: PluginApi) => void | Promise<void>;
  /** Metadatos opcionales para la forma imperativa (nombre, versión…). */
  meta?: SeferPluginMeta;
}

/** Error de carga o de ejecución asociado a un plugin. */
export interface PluginErrorInfo {
  pluginId: string;
  message: string;
  /** `true` si el plugin se desactivó tras superar el límite de errores. */
  disabled?: boolean;
}

/** Manifiesto `plugin.json` de un plugin instalado en tiempo de ejecución. */
export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  description?: string;
  /** Versión del contrato del host; hoy se soporta `1`. */
  apiVersion: number;
  entry: string;
  style?: string;
  /** Versión mínima de Sefer requerida (semver). */
  minAppVersion?: string;
  permissions?: string[];
  /** Catálogo propio del plugin, con `es` como base de fallback. */
  i18n?: PluginDictionary;
}

/** Info de un plugin instalado devuelta por el backend. */
export interface InstalledPluginInfo extends PluginManifest {
  enabled: boolean;
  /** `false` si los archivos cambiaron respecto al hash de instalación. */
  integrityOk: boolean;
  integrityHash?: string;
}

/** Resultado de validar una carpeta antes de instalarla. */
export interface PluginInspection extends PluginManifest {
  /** Versión ya instalada, si existe (la instalación creará una copia de respaldo). */
  installedVersion?: string | null;
}

/** Permisos declarables en `plugin.json` (contrato de la API del host). */
export type PluginPermission =
  | "vault.read"
  | "vault.write"
  | "settings"
  | "i18n"
  | "dialog"
  | "notification";

/**
 * Objeto inyectado por el host a los bundles externos bajo el global
 * `SeferPluginRuntime`. Es la única vía de acceso a React, i18n, ajustes y
 * servicios del backend para un plugin compilado fuera de Sefer.
 */
export interface SeferPluginRuntime {
  /** Id del plugin instalado (ausente en plugins integrados). */
  pluginId?: string;
  /** Versión de Sefer que ejecuta el plugin. */
  appVersion: string;
  /** Permisos declarados en `plugin.json`. */
  permissions: readonly string[];
  React: typeof import("react");
  jsxRuntime: typeof import("react/jsx-runtime");
  ReactDOM: typeof import("react-dom/client");
  invoke: typeof import("@tauri-apps/api/core").invoke;
  listen: typeof import("@tauri-apps/api/event").listen;
  /** Lee un asset de texto del plugin instalado (ruta relativa o `entry`/`style`). */
  readAsset(asset: string): Promise<string>;
  /** Lee un asset binario como data URL (`data:<mime>;base64,…`). */
  readAssetDataUrl(asset: string): Promise<string>;
  useI18n: typeof import("../i18n").useI18n;
  /** Traduce con el diccionario del plugin y fallback al host. */
  t(key: string, vars?: Record<string, string | number>): string;
  /** Igual que la función `translate` del host, con diccionario del plugin. */
  translate: typeof import("../i18n").translate;
  getCurrentLanguage: typeof import("../i18n").getCurrentLanguage;
  getIntlLocale: typeof import("../i18n").getIntlLocale;
  usePluginSetting: typeof import("./settings").usePluginSetting;
  usePluginSettingsValues: typeof import("./settings").usePluginSettingsValues;
  setPluginSetting: typeof import("./settings").setPluginSetting;
  resetPluginSettings: typeof import("./settings").resetPluginSettings;
  vaultFs: {
    list(vaultPath: string): Promise<{ entries: VaultFsEntry[] }>;
    readMarkdown(vaultPath: string, relativePath: string): Promise<string>;
    saveMarkdown(
      vaultPath: string,
      relativePath: string,
      content: string,
    ): Promise<void>;
    readCanvas(
      vaultPath: string,
      relativePath: string,
    ): Promise<Record<string, unknown>>;
    saveCanvas(
      vaultPath: string,
      relativePath: string,
      canvas: Record<string, unknown>,
    ): Promise<void>;
    createFolder(vaultPath: string, relativePath: string): Promise<void>;
    renameEntry(
      vaultPath: string,
      fromRelative: string,
      toRelative: string,
    ): Promise<void>;
    deleteEntry(vaultPath: string, relativePath: string): Promise<void>;
  };
}

/** Entrada del explorador de archivos de un Vault, acotada al Vault activo. */
export interface VaultFsEntry {
  name: string;
  relativePath: string;
  kind: "folder" | "markdown" | "canvas" | "other";
}
