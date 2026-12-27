import {
  isPermissionGranted,
  requestPermission,
} from "@tauri-apps/plugin-notification";

export type PermissionResult = "granted" | "denied" | "unsupported";

let cached: PermissionResult | null = null;

/** Pide permiso de notificaciones solo la primera vez que hace falta. */
export async function ensureNotificationPermission(): Promise<PermissionResult> {
  if (cached === "granted") return "granted";
  try {
    if (await isPermissionGranted()) {
      cached = "granted";
      return "granted";
    }
    const permission = await requestPermission();
    cached = permission === "granted" ? "granted" : "denied";
    return cached;
  } catch {
    return "unsupported";
  }
}
