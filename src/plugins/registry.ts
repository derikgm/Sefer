import type { ComponentType } from "react";
import { localizePluginMeta, translateWithPlugin, type PluginDictionary } from "./i18n";
import type {
  PluginApi,
  PluginCommand,
  PluginErrorInfo,
  PluginSettingsSchema,
  PluginTab,
  RegisteredCommand,
  RegisteredTab,
  SeferPlugin,
} from "./types";

/** Máximo de errores de ejecución antes de desactivar un plugin. */
export const MAX_RUNTIME_ERRORS = 3;

export interface RegistrySnapshot {
  plugins: SeferPlugin[];
  tabs: RegisteredTab[];
  commands: RegisteredCommand[];
  errors: PluginErrorInfo[];
  settings: Record<string, PluginSettingsSchema>;
}

export type RegistryListener = () => void;

/**
 * Registro central de plugins del frontend. Mantiene pestañas, comandos,
 * componentes y errores; los plugins se registran en tiempo de ejecución y
 * el núcleo funciona sin ninguno.
 */
export class PluginRegistry {
  private plugins = new Map<string, SeferPlugin>();
  private tabs = new Map<string, RegisteredTab>();
  private commands = new Map<string, RegisteredCommand>();
  private components = new Map<string, ComponentType<any>>();
  private componentOwners = new Map<string, string>();
  private errors = new Map<string, PluginErrorInfo>();
  private settings = new Map<string, PluginSettingsSchema>();
  private translations = new Map<string, PluginDictionary>();
  private runtimeErrors = new Map<string, number>();
  private listeners = new Set<RegistryListener>();
  private version = 0;
  private snapshot: RegistrySnapshot = {
    plugins: [],
    tabs: [],
    commands: [],
    errors: [],
    settings: {},
  };

  private qualify(pluginId: string, id: string): string {
    return `${pluginId}:${id}`;
  }

  private refreshSnapshot(): RegistrySnapshot {
    this.version += 1;
    this.snapshot = {
      plugins: Array.from(this.plugins.values()),
      tabs: Array.from(this.tabs.values()),
      commands: Array.from(this.commands.values()),
      errors: Array.from(this.errors.values()),
      settings: Object.fromEntries(this.settings.entries()),
    };
    return this.snapshot;
  }

  private notify(): void {
    this.refreshSnapshot();
    for (const listener of this.listeners) listener();
  }

  /** Suscripción estable para `useSyncExternalStore`. */
  subscribe = (listener: RegistryListener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Snapshot estable para `useSyncExternalStore`. */
  getSnapshot = (): RegistrySnapshot => this.snapshot;

  /** Devuelve una API ligada a un plugin concreto. */
  apiFor(pluginId: string): PluginApi {
    return {
      pluginId,
      t: (key, vars) =>
        translateWithPlugin(this.translations.get(pluginId), key, undefined, vars),
      registerTab: (tab) => {
        this.addTab(pluginId, tab);
        this.notify();
      },
      registerCommand: (command) => {
        this.addCommand(pluginId, command);
        this.notify();
      },
      registerComponent: (id, component) => {
        this.addComponent(pluginId, id, component);
        this.notify();
      },
      registerSettings: (schema) => {
        this.addSettings(pluginId, schema);
        this.notify();
      },
    };
  }

  private addSettings(pluginId: string, schema: PluginSettingsSchema): void {
    if (!schema || !Array.isArray(schema.fields)) {
      throw new Error(
        `Configuración inválida en «${pluginId}»: requiere un array de campos.`,
      );
    }
    const keys = new Set<string>();
    for (const field of schema.fields) {
      if (!field.key || !field.label) {
        throw new Error(
          `Campo de configuración inválido en «${pluginId}»: requiere key y label.`,
        );
      }
      if (keys.has(field.key)) {
        throw new Error(
          `Campo de configuración duplicado «${field.key}» en «${pluginId}».`,
        );
      }
      keys.add(field.key);
      if (field.type === "select" && !Array.isArray(field.options)) {
        throw new Error(
          `El campo «${field.key}» de «${pluginId}» requiere opciones.`,
        );
      }
    }
    this.settings.set(pluginId, schema);
  }

  private addTab(pluginId: string, tab: PluginTab): void {
    if (!tab.id || !tab.label || typeof tab.component !== "function") {
      throw new Error(
        `Pestaña inválida en «${pluginId}»: requiere id, label y component.`,
      );
    }
    const id = this.qualify(pluginId, tab.id);
    this.tabs.set(id, { ...tab, id, pluginId });
  }

  private addCommand(pluginId: string, command: PluginCommand): void {
    if (!command.id || !command.title || typeof command.run !== "function") {
      throw new Error(
        `Comando inválido en «${pluginId}»: requiere id, title y run.`,
      );
    }
    const id = this.qualify(pluginId, command.id);
    this.commands.set(id, { ...command, id, pluginId });
  }

  private addComponent(
    pluginId: string,
    id: string,
    component: ComponentType<any>,
  ): void {
    if (!id || typeof component !== "function") {
      throw new Error(
        `Componente inválido en «${pluginId}»: requiere id y componente.`,
      );
    }
    const key = this.qualify(pluginId, id);
    this.components.set(key, component);
    this.componentOwners.set(key, pluginId);
  }

  /** Registra un plugin declarativo (con `tabs`, `commands`, `components`). */
  registerPlugin(plugin: SeferPlugin): void {
    if (!plugin || typeof plugin.id !== "string" || !plugin.id.trim()) {
      throw new Error("El plugin debe tener un id.");
    }
    if (typeof plugin.name !== "string" || !plugin.name.trim()) {
      throw new Error(`El plugin «${plugin.id}» debe tener un name.`);
    }
    if (typeof plugin.version !== "string") {
      throw new Error(`El plugin «${plugin.id}» debe tener un version.`);
    }
    if (this.plugins.has(plugin.id)) {
      throw new Error(`Ya hay un plugin registrado con id «${plugin.id}».`);
    }

    // Validar todo antes de mutar para que un manifiesto roto no deje nada a medias.
    const tabKeys = new Set<string>();
    for (const tab of plugin.tabs ?? []) {
      if (!tab.id || !tab.label || typeof tab.component !== "function") {
        throw new Error(
          `Pestaña inválida en «${plugin.id}»: requiere id, label y component.`,
        );
      }
      const key = this.qualify(plugin.id, tab.id);
      if (tabKeys.has(key)) {
        throw new Error(`Pestaña duplicada «${tab.id}» en «${plugin.id}».`);
      }
      tabKeys.add(key);
    }
    const commandKeys = new Set<string>();
    for (const command of plugin.commands ?? []) {
      if (!command.id || !command.title || typeof command.run !== "function") {
        throw new Error(
          `Comando inválido en «${plugin.id}»: requiere id, title y run.`,
        );
      }
      const key = this.qualify(plugin.id, command.id);
      if (commandKeys.has(key)) {
        throw new Error(`Comando duplicado «${command.id}» en «${plugin.id}».`);
      }
      commandKeys.add(key);
    }

    if (plugin.i18n) this.translations.set(plugin.id, plugin.i18n);
    this.plugins.set(plugin.id, localizePluginMeta(plugin));
    for (const tab of plugin.tabs ?? []) {
      const id = this.qualify(plugin.id, tab.id);
      this.tabs.set(id, { ...tab, id, pluginId: plugin.id });
    }
    for (const command of plugin.commands ?? []) {
      const id = this.qualify(plugin.id, command.id);
      this.commands.set(id, { ...command, id, pluginId: plugin.id });
    }
    for (const [id, component] of Object.entries(plugin.components ?? {})) {
      this.addComponent(plugin.id, id, component);
    }
    if (plugin.settings) this.addSettings(plugin.id, plugin.settings);
    this.errors.delete(plugin.id);
    this.runtimeErrors.delete(plugin.id);
    this.notify();
  }

  /**
   * Registra un plugin mediante su función `activate(api)`. El id proviene del
   * cargador (p. ej. `local:mi-plugin`).
   */
  async activate(
    loaderId: string,
    activateFn: (api: PluginApi) => void | Promise<void>,
    meta?: Partial<SeferPlugin>,
  ): Promise<string> {
    const pluginId =
      meta?.id && meta.id.trim()
        ? meta.id.trim()
        : loaderId.startsWith("local:") || loaderId.startsWith("npm:")
          ? loaderId.slice(loaderId.indexOf(":") + 1)
          : loaderId;
    if (this.plugins.has(pluginId)) {
      throw new Error(`Ya hay un plugin registrado con id «${pluginId}».`);
    }
    if (meta?.i18n) this.translations.set(pluginId, meta.i18n);
    this.plugins.set(
      pluginId,
      localizePluginMeta({
        id: pluginId,
        name: meta?.name?.trim() || pluginId,
        version: meta?.version?.trim() || "0.0.0",
        description: meta?.description,
        origin: meta?.origin ?? "integrated",
        permissions: meta?.permissions,
        i18n: meta?.i18n,
      }),
    );
    this.errors.delete(pluginId);
    this.runtimeErrors.delete(pluginId);
    this.notify();
    try {
      await activateFn(this.apiFor(pluginId));
    } catch (err) {
      this.unregisterPlugin(pluginId);
      throw err;
    }
    return pluginId;
  }

  /** Quita un plugin y todo lo que aportó. */
  unregisterPlugin(pluginId: string): void {
    let changed = this.plugins.delete(pluginId);
    this.translations.delete(pluginId);
    this.runtimeErrors.delete(pluginId);
    if (this.settings.delete(pluginId)) changed = true;
    for (const [key, tab] of Array.from(this.tabs)) {
      if (tab.pluginId === pluginId) {
        this.tabs.delete(key);
        changed = true;
      }
    }
    for (const [key, command] of Array.from(this.commands)) {
      if (command.pluginId === pluginId) {
        this.commands.delete(key);
        changed = true;
      }
    }
    for (const [key, owner] of Array.from(this.componentOwners)) {
      if (owner === pluginId) {
        this.components.delete(key);
        this.componentOwners.delete(key);
        changed = true;
      }
    }
    if (changed) this.notify();
  }

  clear(): void {
    this.plugins.clear();
    this.tabs.clear();
    this.commands.clear();
    this.components.clear();
    this.componentOwners.clear();
    this.errors.clear();
    this.settings.clear();
    this.translations.clear();
    this.runtimeErrors.clear();
    this.notify();
  }

  hasPlugin(pluginId: string): boolean {
    return this.plugins.has(pluginId);
  }

  getPlugins(): SeferPlugin[] {
    return this.snapshot.plugins;
  }

  getTabs(): RegisteredTab[] {
    return this.snapshot.tabs;
  }

  getCommands(): RegisteredCommand[] {
    return this.snapshot.commands;
  }

  getErrors(): PluginErrorInfo[] {
    return this.snapshot.errors;
  }

  getTab(id: string): RegisteredTab | undefined {
    return this.tabs.get(id);
  }

  getCommand(id: string): RegisteredCommand | undefined {
    return this.commands.get(id);
  }

  getComponent(id: string): ComponentType<any> | undefined {
    return this.components.get(id);
  }

  getComponents(pluginId: string): Record<string, ComponentType<any>> {
    const result: Record<string, ComponentType<any>> = {};
    for (const [key, component] of this.components) {
      if (this.componentOwners.get(key) === pluginId) {
        result[key.slice(pluginId.length + 1)] = component;
      }
    }
    return result;
  }

  /** Guarda un error de carga/activación para mostrarlo en Opciones. */
  reportError(pluginId: string, message: string, disabled = false): void {
    this.errors.set(pluginId, { pluginId, message, disabled });
    this.notify();
  }

  /** Un error de render: al tercero se desactiva el plugin. */
  reportRuntimeError(pluginId: string, message: string): void {
    const count = (this.runtimeErrors.get(pluginId) ?? 0) + 1;
    if (count >= MAX_RUNTIME_ERRORS) {
      this.unregisterPlugin(pluginId);
      this.errors.set(pluginId, {
        pluginId,
        message: `Desactivado tras ${count} errores. Último: ${message}`,
        disabled: true,
      });
      this.notify();
      return;
    }
    this.errors.set(pluginId, {
      pluginId,
      message: `${message} (error ${count}/${MAX_RUNTIME_ERRORS})`,
    });
    this.notify();
  }

  clearError(pluginId: string): void {
    if (this.errors.delete(pluginId)) this.notify();
  }
}

/** Instancia única usada por la app. */
export const pluginRegistry = new PluginRegistry();
