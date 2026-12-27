import { useSyncExternalStore } from "react";

type PluginValues = Record<string, unknown>;
type AllPluginValues = Record<string, PluginValues>;

const STORAGE_KEY = "sefer:plugin-settings";
const EMPTY: PluginValues = {};
const SERVER_EMPTY: PluginValues = {};

let cache: AllPluginValues | null = null;
const listeners = new Set<() => void>();

function load(): AllPluginValues {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    cache =
      parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as AllPluginValues)
        : {};
  } catch {
    cache = {};
  }
  return cache;
}

function persist(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(load()));
  } catch (err) {
    console.warn("[sefer-plugins] No se pudo guardar la configuración:", err);
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notify(): void {
  for (const listener of listeners) listener();
}

/** Valores de configuración actuales de un plugin (estable por plugin). */
export function getPluginSettingsValues(pluginId: string): PluginValues {
  return load()[pluginId] ?? EMPTY;
}

export function getPluginSettingValue<T>(
  pluginId: string,
  key: string,
  defaultValue: T,
): T {
  const values = getPluginSettingsValues(pluginId);
  return (values[key] ?? defaultValue) as T;
}

export function setPluginSetting(
  pluginId: string,
  key: string,
  value: unknown,
): void {
  const all = load();
  const current = all[pluginId] ?? {};
  cache = { ...all, [pluginId]: { ...current, [key]: value } };
  persist();
  notify();
}

export function resetPluginSettings(pluginId: string): void {
  const all = load();
  if (!(pluginId in all)) return;
  const next = { ...all };
  delete next[pluginId];
  cache = next;
  if (Object.keys(next).length === 0) {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Sin localStorage no hay nada que limpiar.
    }
  } else {
    persist();
  }
  notify();
}

/** Alias explícito para limpiar los ajustes al desinstalar un plugin. */
export const deletePluginSettings = resetPluginSettings;

/** Hook: todos los valores de configuración de un plugin. */
export function usePluginSettingsValues(pluginId: string): PluginValues {
  return useSyncExternalStore(
    subscribe,
    () => getPluginSettingsValues(pluginId),
    () => SERVER_EMPTY,
  );
}

/** Hook: un valor concreto de configuración, con su valor por defecto. */
export function usePluginSetting<T>(
  pluginId: string,
  key: string,
  defaultValue: T,
): T {
  const values = usePluginSettingsValues(pluginId);
  return (values[key] ?? defaultValue) as T;
}
