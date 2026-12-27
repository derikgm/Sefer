# Guía de Plugins de Sefer

Sefer funciona **sin ningún plugin**. Un plugin añade pestañas al riel, comandos
a la paleta (`Ctrl/⌘+K`), ajustes y componentes reutilizables.

Desde **ADR-0012**, la forma principal de añadir plugins es **instalarlos en una
copia ya compilada de Sefer**, sin recompilar ni tocar el código de la
aplicación. También se mantiene un modo *integrado* para desarrollar plugins
dentro del repositorio.

| Modo | Cuándo | Carga |
|---|---|---|
| **Instalado (runtime)** | Usuarios de la app compilada | `<app_data_dir>/plugins/<id>/` al arrancar o desde **Plugins → Instalar desde carpeta…** |
| **Integrado (dev)** | Desarrollo dentro del repo | `plugins/<id>/index.tsx` o paquete NPM con `seferPlugin`, descubierto por Vite |

---

## 1. Estructura de un plugin instalable

Un plugin distribuible es una carpeta con:

```
mi-plugin/
├── plugin.json     # manifiesto obligatorio
├── index.js        # bundle IIFE compilado (entry)
└── style.css       # CSS propio opcional (Tailwind + tokens del host)
```

La app copia esa carpeta a `<app_data_dir>/plugins/<id>/` y guarda el estado
activado/desactivado en `<app_data_dir>/plugins/plugins_state.json`. También
registra una huella SHA-256 de los archivos en `.integrity.json` y conserva hasta
3 copias de versiones anteriores en `.backups/` antes de reemplazar un plugin.

> No se cargan `.tsx` ni imports sin compilar: el WebView ejecuta `index.js`,
> que debe venir ya empaquetado. React, el SDK y la IPC los aporta el host.

---

## 2. Manifiesto `plugin.json`

```json
{
  "id": "mi-plugin",
  "name": "Mi plugin",
  "version": "0.1.0",
  "description": "Qué hace este plugin.",
  "apiVersion": 1,
  "minAppVersion": "0.1.0",
  "entry": "index.js",
  "style": "style.css",
  "permissions": ["vault.read", "vault.write", "settings", "i18n"],
  "i18n": {
    "es": { "name": "Mi plugin", "description": "Qué hace este plugin." },
    "en": { "name": "My plugin", "description": "What this plugin does." }
  }
}
```

| Campo | Obligatorio | Descripción |
|---|---|---|
| `id` | sí | Identificador único (`[a-zA-Z0-9._-]`, sin `..`, máx. 64). Debe coincidir con el nombre de la carpeta. |
| `name` | sí | Nombre visible en la sección Plugins. |
| `version` | no | Versión semántica (por defecto `0.0.0`). |
| `description` | no | Descripción breve. |
| `apiVersion` | no | Versión del contrato del host; hoy se soporta **`1`**. |
| `entry` | no | Archivo JS relativo (por defecto `index.js`). |
| `style` | no | Hoja CSS relativa; se inyecta acotada al plugin al cargarlo. |
| `minAppVersion` | no | Versión mínima **obligatoria** de Sefer (semver); se comprueba al instalar, listar y cargar. |
| `permissions` | no | Capacidades declaradas que habilitan las API del host (ver §7). |
| `i18n` | no | Diccionarios por idioma (`es` como base de fallback); `name` y `description` localizan los metadatos. |

`entry` y `style` se validan en Rust: rutas relativas, sin `..` ni archivos
ocultos, y dentro de la carpeta del plugin. El límite de tamaño de instalación
es de 20 MB.

---

## 3. SDK del host (`@sefer/plugin-sdk`)

Al evaluar `index.js`, Sefer inyecta el objeto `SeferPluginRuntime`, que
contiene **una única instancia de React** (la misma de la app) y todos los
servicios del host. En tu código fuente importas de `@sefer/plugin-sdk`; al
compilar el bundle, ese identificador se externaliza a `SeferPluginRuntime`.

```tsx
import {
  useI18n,
  usePluginSetting,
  vaultFs,
  type PluginApi,
  type PluginTabProps,
  type SeferPlugin,
  type SeferPluginMeta,
} from "@sefer/plugin-sdk";
```

### API disponible

| Export | Uso |
|---|---|
| `React`, `jsxRuntime`, `ReactDOM` | Instancias del host (no las empaquetes). |
| `pluginId`, `appVersion`, `permissions` | Identidad, versión de Sefer y permisos del plugin instalado (ausentes/vacíos en integrados). |
| `invoke`, `listen` | IPC de Tauri y eventos (`@tauri-apps/api`), acotados por permisos. |
| `readAsset(asset)` | Lee un asset de texto del plugin (`entry`, `style` o ruta relativa). |
| `readAssetDataUrl(asset)` | Lee un asset binario (imagen, fuente, wasm…) como `data:<mime>;base64,…`. |
| `useI18n()`, `translate()`, `t()`, `getCurrentLanguage()`, `getIntlLocale()` | Internacionalización (`es` por defecto, fallback `es`) con el diccionario del manifiesto. |
| `usePluginSetting(pluginId, key, defaultValue)` | Leer un ajuste con suscripción reactiva (requiere `settings` y el `pluginId` propio). |
| `usePluginSettingsValues(pluginId)` | Todos los ajustes del plugin. |
| `setPluginSetting(pluginId, key, value)` | Guardar un ajuste (localStorage del equipo). |
| `resetPluginSettings(pluginId)` | Restablecer los ajustes. |
| `vaultFs.*` | API de archivos del Vault (§4), con `pluginId` enlazado. |
| Tipos | `SeferPlugin`, `PluginApi`, `PluginTab`, `PluginTabProps`, `PluginCommand`, `PluginSettingsSchema`, `PluginManifest`, `InstalledPluginInfo`, `PluginInspection`, `VaultFsEntry`, `SeferPluginRuntime`, `PluginDictionary`. |

### Forma de un plugin

Se exporta `default` (objeto declarativo o función `activate`), o bien
`plugin` / `activate` como export nombrado, con `meta` opcional:

```tsx
// Forma declarativa
const plugin: SeferPlugin = {
  id: "mi-plugin",
  name: "Mi plugin",
  version: "0.1.0",
  tabs: [{ id: "panel", label: "Mi panel", component: MiPanel }],
  commands: [{ id: "abrir", title: "Mi plugin: abrir", run: () => {} }],
  settings: { fields: [/* … */] },
};
export default plugin;
```

```tsx
// Forma imperativa (recomendada para metadatos i18n)
export const meta: SeferPluginMeta = {
  id: "mi-plugin",
  name: "Mi plugin",
  version: "0.1.0",
};

export function activate(api: PluginApi) {
  api.registerTab({ id: "panel", label: "Mi panel", component: MiPanel });
  api.registerCommand({ id: "abrir", title: "Mi plugin: abrir", run: ... });
  api.registerComponent("Tarjeta", Tarjeta);
  api.registerSettings({ fields: [...] });
}
export default activate;
```

`PluginApi` incluye `api.t(key, vars)` para traducir con el diccionario `i18n`
del manifiesto y fallback al catálogo del host.

`PluginTabProps` recibe `{ vault: Vault | null }` (el Vault activo o `null`).
Los ids de pestañas y comandos se cualifican automáticamente como
`<pluginId>:<id>`. Para navegar a una pestaña desde un comando:

```ts
window.dispatchEvent(
  new CustomEvent("sefer:navigate", {
    detail: { tabId: `${api.pluginId}:panel` },
  }),
);
```

---

## 4. API de backend: `vaultFs`

El núcleo de Sefer expone comandos Rust genéricos (**no hace falta un crate
Rust por plugin**) acotados a los Vaults registrados en la app. Se consumen con
`vaultFs` del SDK:

```ts
const { entries } = await vaultFs.list(vault.path);
const text = await vaultFs.readMarkdown(vault.path, "notas/inicio.md");
await vaultFs.saveMarkdown(vault.path, "notas/inicio.md", text + "\n");
```

| Método | Comando IPC | Descripción |
|---|---|---|
| `list(vaultPath)` | `vault_fs_list` | Lista recursiva de carpetas, `.md`/`.txt`, `.canvas` y otros archivos. |
| `readMarkdown(vaultPath, relativePath)` | `vault_fs_read_markdown` | Lee `.md` o `.txt`. |
| `saveMarkdown(vaultPath, relativePath, content)` | `vault_fs_save_markdown` | Escribe `.md`/`.txt` (crea carpetas intermedias). |
| `readCanvas(vaultPath, relativePath)` | `vault_fs_read_canvas` | Lee `.canvas` JSON (`nodes`, `edges`). |
| `saveCanvas(vaultPath, relativePath, canvas)` | `vault_fs_save_canvas` | Valida `nodes`/`edges` y guarda JSON formateado. |
| `createFolder(vaultPath, relativePath)` | `vault_fs_create_folder` | Crea una carpeta. |
| `renameEntry(vaultPath, from, to)` | `vault_fs_rename_entry` | Renombra o mueve archivos/carpetas. |
| `deleteEntry(vaultPath, relativePath)` | `vault_fs_delete_entry` | Borra archivos o carpetas. |

**Validaciones del núcleo:** el Vault debe estar registrado en Sefer; todas las
rutas son relativas, se rechazan `..`, rutas absolutas, archivos/ambiguos
ocultos (que empiecen por `.`) y enlaces simbólicos; no se puede mover una
carpeta dentro de sí misma. Los comandos de lectura (`list`, `readMarkdown`,
`readCanvas`) exigen el permiso `vault.read`, y los de escritura (`saveMarkdown`,
`saveCanvas`, `createFolder`, `renameEntry`, `deleteEntry`) exigen
`vault.write`; el `pluginId` lo enlaza el SDK automáticamente.

Si en el futuro necesitas otra capacidad nativa (red, base de datos propia,
procesamiento pesado), la vía prevista es ampliar la API del host o un runtime
WASM/sidecar — no compilar un crate por plugin.

---

## 5. Compilar un plugin

Sefer incluye la configuración de referencia en
`plugins/almacen/vite.plugin.config.ts` y
`plugins/almacen/tailwind.plugin.config.js`. Para un plugin nuevo:

1. Crea una carpeta propia con tus `.tsx`, `plugin.json`, `plugin.css` y una
   configuración Vite en modo librería `IIFE` con `name: "SeferPluginBundle"`:

```ts
// vite.plugin.config.ts (punto de partida)
export default defineConfig({
  plugins: [react()],
  build: {
    lib: {
      entry: "index.tsx",
      formats: ["iife"],
      name: "SeferPluginBundle",
      fileName: () => "index.js",
    },
    rollupOptions: {
      external: [
        "react",
        "react/jsx-runtime",
        "react-dom",
        "react-dom/client",
        "@sefer/plugin-sdk",
        "@tauri-apps/api/core",
        "@tauri-apps/api/event",
      ],
      output: {
        globals: {
          "react": "SeferPluginRuntime.React",
          "react/jsx-runtime": "SeferPluginRuntime.jsxRuntime",
          "react-dom": "SeferPluginRuntime.ReactDOM",
          "react-dom/client": "SeferPluginRuntime.ReactDOM",
          "@sefer/plugin-sdk": "SeferPluginRuntime",
          "@tauri-apps/api/core": "SeferPluginRuntime",
          "@tauri-apps/api/event": "SeferPluginRuntime",
        },
        assetFileNames: (i) =>
          i.name?.endsWith(".css") ? "style.css" : "assets/[name][extname]",
      },
    },
  },
});
```

2. Compila tus dependencias propias **dentro** del bundle (por ejemplo
   `@xyflow/react`, `@tiptap/*`), pero deja fuera React y el SDK. Añade
   `define: { "process.env.NODE_ENV": JSON.stringify("production") }` a la
   configuración Vite: el WebView no define `process` y muchas dependencias lo
   consultan. El host además pasa un shim mínimo de `process` al evaluar el
   bundle como red de seguridad.
3. Genera `style.css` con Tailwind apuntando a los tokens semánticos del host:
   `base`, `surface`, `elevated`, `line`, `ink`, `dim`, `mute`, `hover` definidos
   como `rgb(var(--c-*) / <alpha-value>)`. Así el plugin respeta tema claro,
   oscuro y personalizado sin duplicar colores.
4. Copia `plugin.json` al directorio de salida. El resultado debe contener
   `plugin.json`, `index.js` y, si aplica, `style.css`.

Para compilar el plugin **Almacén** incluido como referencia:

```bash
npm run build:plugin
```

Esto genera `plugins/almacen/dist/`, una carpeta instalable tal cual.

---

## 6. Instalación desde la app

En **Plugins → Instalar desde carpeta…**:

1. Selecciona la carpeta compilada del plugin (la que contiene `plugin.json`).
2. Sefer **inspecciona el manifiesto antes de instalar** y muestra una
   confirmación con nombre, versión, permisos declarados y, si ya existía, la
   versión instalada previamente. El rango de permisos se muestra en ese
   diálogo, sin ejecutar todavía el código del plugin.
3. Al confirmar, valida el manifiesto, `apiVersion` y `minAppVersion`, conserva
   hasta 3 copias de la versión anterior en `.backups/`, copia la carpeta a
   `<app_data_dir>/plugins/<id>/`, escribe la huella SHA-256 en
   `.integrity.json` y carga el plugin en caliente.
4. Desde la misma pantalla puedes **activar/desactivar**, **recargar** o
   **desinstalar** cada plugin, y ver de forma aislada los errores de carga y
   un aviso si la integridad de los archivos instalados ya no coincide con la
   huella original.

Al desinstalar se eliminan también los ajustes guardados de ese plugin. Los
cambios de archivos de un plugin requieren reinstalarlo o pulsar **Recargar
plugins**; al recargar se remonta su vista activa para evitar estado antiguo.
Los ajustes de cada plugin se guardan en `localStorage` bajo
`sefer:plugin-settings`.

---

## 7. Seguridad, versiones y limitaciones

- **Modelo de plugins de confianza:** `index.js` se ejecuta en el mismo WebView
  que Sefer. Instala solo plugins de fuentes que conozcas.
- **Permisos comprobados:** un plugin instalado recibe un `pluginId` enlazado.
  Tanto el SDK (`invoke`, `vaultFs`, ajustes) como Rust (`vault_fs_*`,
  `check_plugin_permission`) verifican que ese `pluginId` esté declarado en
  `plugin.json` con el permiso necesario (`vault.read`, `vault.write`,
  `settings`, `dialog`, `notification`) y que la huella de integridad siga
  coincidiendo. Los comandos de gestión de plugins (`install_plugin_from_folder`,
  `uninstall_plugin`, `set_plugin_enabled`, `list_installed_plugins`,
  `read_plugin_asset`, `read_plugin_asset_base64`) son solo del host y no se
  exponen a los plugins. Esto **no es un sandbox**: el JS sigue pudiendo usar
  APIs del navegador. Los plugins integrados (dev) no llevan este filtro.
- **CSP:** `tauri.conf.json` restringe el origen a `'self'` y bloquea frames,
  objetos y formularios; permite `'unsafe-eval'` porque los bundles instalables
  se evalúan con `new Function`, e `'unsafe-inline'` para estilos y gráficos.
  No se carga código desde orígenes remotos. Al evaluar el bundle se inyecta un
  `process` mínimo (`env.NODE_ENV = "production"`), pero cada plugin debe
  compilar con `define: { "process.env.NODE_ENV": "\"production\"" }` para no
  depender de Node en el WebView.
- **Integridad:** al instalar se guarda `.integrity.json` con el SHA-256 de los
  archivos del plugin. Si los archivos cambian por fuera de Sefer, el plugin se
  marca como alterado (`integrityOk: false`) y deja de concedérsele permisos
  hasta reinstalarlo.
- **Versiones:** `apiVersion` debe ser `1`. `minAppVersion` se compara con
  semver contra la versión real de Sefer al inspeccionar, instalar, listar y
  cargar; un plugin demasiado nuevo se rechaza con un error visible.
- **Assets:** `readAsset` y `readAssetDataUrl` leen solo archivos dentro de la
  carpeta del plugin, con resolución de rutas relativa y rechazo de `..`,
  rutas absolutas, archivos ocultos y escapes de la carpeta. El límite de
  tamaño de instalación es de 20 MB.
- **Aislamiento de CSS:** las reglas del `style.css` del plugin se reescriben
  como descendientes de `[data-sefer-plugin="<id>"]` (incluido `:root`,
  `html`, `body` y `.dark`), de modo que un plugin no pueda alterar el tema ni
  el layout del host.
- **Aislamiento de fallos:** un plugin que falla al cargar, activar o renderizar
  no impide usar el resto de Sefer; tras 3 errores de render se desactiva.
- **Sin sandbox nativo:** no es posible cargar crates Tauri compilados dinámicamente;
  la API del host es la frontera estable entre plugins y Rust.

---

## 8. Internacionalización en plugins

Los plugins pueden usar `useI18n()`, `api.t()` o `translate()` del SDK para
mostrar textos en el idioma activo de Sefer (`es` por defecto con fallback a
`es`; también `en`). Como el catálogo del host es cerrado, un plugin externo
puede declarar su propio diccionario en el manifiesto:

```json
{
  "i18n": {
    "es": { "name": "Mi plugin", "description": "Qué hace." },
    "en": { "name": "My plugin", "description": "What it does." }
  }
}
```

`localizePluginMeta()` usa esos diccionarios para `name` y `description` en la
UI de Plugins, y `t()` / `api.t()` resuelven las claves contra el diccionario
del manifiesto antes de caer al catálogo del host. Para formatear fechas o
números, usa `getIntlLocale()`. Los nombres y etiquetas registrados en
`activate()` pueden localizarse con `translate(getCurrentLanguage(), …)` o
`api.t(…)`.

---

## 9. Modo integrado (desarrollo dentro del repo)

Para desarrollar un plugin sin compilarlo como paquete separado:

- Coloca `plugins/<id>/index.tsx` (o `plugins/<archivo>.tsx`).
- O instala un paquete NPM cuyo `package.json` declare `"seferPlugin": true` o
  `"seferPlugin": "subruta/entrada.js"`.

`vite.config.ts` genera `virtual:sefer-plugins` con esos módulos y
`loadDiscoveredPlugins()` los registra al arrancar. **Una carpeta que contenga
`plugin.json` se considera plugin externo y se excluye de este descubrimiento**:
se compila con su propio Vite y se instala en runtime.

Este modo sigue siendo útil para iterar rápido dentro del repositorio; para
distribuir un plugin a otras personas, usa el modo instalable (§1–§6).

---

## 10. Referencia de implementación

| Pieza | Archivo |
|---|---|
| ADR de la decisión | `docs/ADR.md` (`ADR-0012`) |
| Descubrimiento integrado | `vite.config.ts`, `src/plugins/loader.ts` |
| Registro y aislamiento | `src/plugins/registry.ts`, `src/plugins/PluginErrorBoundary.tsx` |
| SDK | `src/plugins/sdk.ts`, `src/plugins/types.ts` |
| Carga/runtime e instalación | `src/plugins/runtime.ts`, `src-tauri/src/plugins_host.rs` |
| API de Vault | `src-tauri/src/vault_fs.rs` |
| UI de gestión | `src/components/PluginsView.tsx` |
| Plugin de referencia | `plugins/almacen/` |
| Sitio de documentación | `docs/site/` |
