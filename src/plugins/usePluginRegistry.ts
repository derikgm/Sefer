import { useSyncExternalStore } from "react";
import { pluginRegistry, type RegistrySnapshot } from "./registry";

/**
 * Hook de React que se suscribe al PluginRegistry y devuelve el snapshot
 * actual (plugins, pestañas, comandos y errores).
 */
export function usePluginRegistry(): RegistrySnapshot {
  return useSyncExternalStore(
    pluginRegistry.subscribe,
    pluginRegistry.getSnapshot,
  );
}
