export type Theme = "light" | "dark" | "system";

const THEME_KEY = "sefer_theme";
const AUTOSAVE_KEY = "sefer_autosave";
const TABS_KEY_PREFIX = "sefer_tabs_v1:";

export function getStoredTheme(): Theme {
  const saved = localStorage.getItem(THEME_KEY);
  return saved === "light" || saved === "dark" || saved === "system"
    ? saved
    : "system";
}

export function resolveTheme(theme: Theme): "light" | "dark" {
  if (theme === "system") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  }
  return theme;
}

export function applyTheme(theme: Theme): void {
  const resolved = resolveTheme(theme);
  document.documentElement.classList.toggle("dark", resolved === "dark");
  document.documentElement.style.colorScheme = resolved;
}

export function saveTheme(theme: Theme): void {
  localStorage.setItem(THEME_KEY, theme);
  applyTheme(theme);
}

export function nextTheme(theme: Theme): Theme {
  return theme === "light" ? "dark" : theme === "dark" ? "system" : "light";
}

export const THEME_LABELS: Record<Theme, string> = {
  light: "Claro",
  dark: "Oscuro",
  system: "Sistema",
};

export function getAutoSavePreference(): boolean {
  return localStorage.getItem(AUTOSAVE_KEY) === "true";
}

export function saveAutoSavePreference(enabled: boolean): void {
  localStorage.setItem(AUTOSAVE_KEY, enabled ? "true" : "false");
}

export interface StoredTabState {
  path: string;
  name: string;
}

export interface StoredTabsSession {
  tabs: StoredTabState[];
  activePath: string | null;
}

function tabsKey(vaultPath: string): string {
  return `${TABS_KEY_PREFIX}${encodeURIComponent(vaultPath)}`;
}

export function loadTabsSession(vaultPath: string): StoredTabsSession {
  try {
    const raw = localStorage.getItem(tabsKey(vaultPath));
    if (!raw) return { tabs: [], activePath: null };
    const parsed = JSON.parse(raw) as Partial<StoredTabsSession>;
    const tabs = Array.isArray(parsed.tabs)
      ? parsed.tabs
          .filter((t): t is StoredTabState => !!t && typeof t.path === "string" && typeof t.name === "string")
          .map((t) => ({ path: t.path, name: t.name }))
      : [];
    return {
      tabs,
      activePath: typeof parsed.activePath === "string" ? parsed.activePath : null,
    };
  } catch {
    return { tabs: [], activePath: null };
  }
}

export function saveTabsSession(vaultPath: string, session: StoredTabsSession): void {
  try {
    localStorage.setItem(tabsKey(vaultPath), JSON.stringify(session));
  } catch {
    /* ignore quota/storage errors */
  }
}
