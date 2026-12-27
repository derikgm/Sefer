import { getCurrentLanguage, translate, type Language } from "../i18n";

/** Catálogo propio de un plugin: idioma → clave plana → texto. */
export type PluginDictionary = Record<string, Record<string, string>>;

type Vars = Record<string, string | number>;

function format(str: string, vars?: Vars): string {
  if (!vars) return str;
  return str.replace(/\{(\w+)\}/g, (_, key: string) => {
    const value = vars[key];
    return value === undefined ? `{${key}}` : String(value);
  });
}

/** Textos del plugin para el idioma activo, con fallback a `es`. */
export function getPluginStrings(
  dictionary: PluginDictionary | undefined,
  lang: Language = getCurrentLanguage(),
): Record<string, string> {
  if (!dictionary) return {};
  return { ...(dictionary.es ?? {}), ...(dictionary[lang] ?? {}) };
}

/** Traducción con el diccionario del plugin y fallback al catálogo del host. */
export function translateWithPlugin(
  dictionary: PluginDictionary | undefined,
  key: string,
  lang: Language = getCurrentLanguage(),
  vars?: Vars,
): string {
  const value = getPluginStrings(dictionary, lang)[key];
  return value !== undefined
    ? format(value, vars)
    : translate(lang, key, vars);
}

/** Aplica `name` y `description` localizados del manifiesto si existen. */
export function localizePluginMeta<T extends { name: string; description?: string; i18n?: PluginDictionary }>(
  info: T,
  lang: Language = getCurrentLanguage(),
): T {
  const strings = getPluginStrings(info.i18n, lang);
  if (!strings.name && !strings.description) return info;
  return {
    ...info,
    name: strings.name ?? info.name,
    description: strings.description ?? info.description,
  };
}
