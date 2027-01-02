# Decisiones de arquitectura (ADRs)

Registro corto de las decisiones técnicas relevantes de Sefer.

---

## ADR-0001 — Stack base: Tauri 2 + React + Vite + Tailwind CSS

- **Estado:** aceptado
- **Fase:** 0

### Contexto
Se necesita una app de notas local-first, ligera y multiplataforma (escritorio y móvil), con un núcleo pequeño y funcionalidades avanzadas como plugins.

### Decisión
- **Shell:** Tauri 2.x, que permite compilar para Linux, Windows, macOS, iOS y Android reutilizando el mismo backend Rust.
- **Frontend:** React 18 + TypeScript + Vite.
- **Estilos:** Tailwind CSS 3 en todo el diseño; sin CSS ad-hoc salvo justificación.
- **Backend:** Rust idiomático dentro de `src-tauri/`, expuesto al frontend mediante comandos IPC (`#[tauri::command]`).
- **Estructura:** frontend en `src/`, backend en `src-tauri/`, documentación en `docs/`.

### Consecuencias
- El núcleo puede funcionar sin plugins; estos se añadirán como crates y paquetes React en fases posteriores.
- En Fase 0 solo se incluye un comando IPC de ejemplo (`greet`) y uno de diagnóstico (`app_health`) para verificar la comunicación.
- Las dependencias de fases futuras (SQLite, `walkdir`, `notify`, plugin Almacén) no se añaden hasta que la fase correspondiente lo requiera.

---

## ADR-0002 — Identificador y metadatos de la aplicación

- **Estado:** aceptado
- **Fase:** 0

### Decisión
- `productName`: `Sefer`
- `identifier`: `com.sefer.notes`
- Versión inicial: `0.1.0`

### Consecuencias
- El identificador es estable y se usará para rutas de datos de la app en fases posteriores.

---

## ADR-0003 — Doble sidebar, riel de iconos y temas claro/oscuro/sistema

- **Estado:** aceptado
- **Contexto:** la UI tenía pestañas superiores y un sidebar único con selector
  de Vault. Se quiere una navegación más compacta (riel de iconos + sidebar
  contextual) y cambio rápido de tema.

### Decisión
- **Riel de iconos** (`src/components/IconRail.tsx`) a la izquierda, con:
  - secciones **Notas** (lápiz) y **Todos** (checklist) arriba;
  - **tema** y **Opciones** (engranaje) abajo del todo.
- **Sidebar contextual** (`Sidebar.tsx`) que cambia según la sección: en Notas
  muestra el explorador del Vault y el selector de Vault; en Todos muestra el
  marcador de lugar de tareas.
- **Temas:** claro, oscuro y sistema, con preferencia en `localStorage`
  (`sefer_theme`) y ciclo sol → luna → monitor en el riel. Se aplica la clase
  `dark` en `<html>` y se escucha `prefers-color-scheme` cuando el tema es
  «sistema».
- **Colores semánticos en Tailwind:** variables CSS (`--c-base`, `--c-surface`,
  `--c-elevated`, `--c-line`, `--c-ink`, `--c-dim`, `--c-mute`, `--c-hover`) y
  colores `base`, `surface`, `elevated`, `line`, `ink`, `dim`, `mute`, `hover`
  en `tailwind.config.js`, para no duplicar clases `dark:` por todas partes.

### Consecuencias
- Toda la UI usa clases semánticas; los componentes nuevos deben seguir el
  mismo patrón en lugar de colores `slate-*` fijos.
- Las opciones viven en un popover mínimo desde el engranaje; se ampliarán en
  una fase posterior.
- La sección «Todos» queda preparada en navegación y documentación
  (`docs/ROADMAP.md`), sin funcionalidad todavía.

---

## ADR-0004 — Guardado manual y guardado automático

- **Estado:** aceptado
- **Contexto:** el editor solo guardaba al pulsar «Guardar» y mostraba el texto
  «sin guardar». Se quiere que el usuario elija entre guardado manual y
  automático.

### Decisión
- Preferencia global en `localStorage` (`sefer_autosave`), por defecto manual.
- Se alterna desde el popover de **Opciones** (icono de engranaje).
- En modo automático, el editor guarda con un retardo de ~700 ms tras dejar de
  escribir; en modo manual, un punto ámbar junto al título indica cambios
  pendientes (se retiró el texto «sin guardar»).
- El guardado (manual o automático) comparte la misma lógica: renombra si el
  título cambió (añadiendo `.md` si falta extensión) y escribe el contenido.

### Consecuencias
- Ampliaciones previstas (guardar al cerrar, conflictos con cambios externos,
  estado de error) en `docs/ROADMAP.md`.

---

## ADR-0005 — Planificación: Todos con recordatorios/calendario y pestañas de notas

- **Estado:** parcialmente implementado (Todos beta en escritorio, ADR-0010;
  pestañas de notas, ADR-0013)
- **Decisión de diseño:**
  - Los **Todos** son listas de tareas con recordatorios, notificaciones y
    vínculo opcional con el calendario. La base multiplataforma será el
    export/import `.ics`; las notificaciones programadas y el calendario
    nativo se abstraerán por plataforma (Android/iOS/escritorio) y serán
    opcionales, con degradación elegante.
  - Las **notas múltiples tipo tab-bar** se modelarán como una lista de
    pestañas abiertas en el workspace (`OpenTab { id, path, name, dirty }`),
    reutilizable por el futuro plugin «Almacén».

### Consecuencias
- Detalle de modelo de datos, permisos y fases en `docs/ROADMAP.md`.
- El backend debe mantenerse sin suposiciones de escritorio y con rutas
  obtenidas de Tauri (`app_data_dir`), watcher rescan en móvil, etc.

---

## ADR-0006 — Registro de plugins en frontend (Fase 4)

- **Estado:** aceptado
- **Fase:** 4
- **Contexto:** el núcleo debe descubrir y montar pestañas, comandos y
  componentes aportados por plugins sin conocerlos en tiempo de compilación, y
  seguir siendo funcional sin ninguno.

### Decisión
- **Descubrimiento en tiempo de build con un plugin de Vite**
  (`seferPlugins()` en `vite.config.ts`): genera el módulo virtual
  `virtual:sefer-plugins` con `import()` dinámicos. Fuentes:
  - carpeta `plugins/` (`plugins/<id>/index.{ts,tsx,js,jsx,mjs}` o archivos
    sueltos);
  - paquetes NPM en `package.json` cuyo `package.json` declare `seferPlugin`
    (`true`, ruta o `{ entry }`).
- **Registro singleton** (`src/plugins/registry.ts`): mapas de plugins,
  pestañas, comandos, componentes y errores; ids de pestaña/comando
  cualificados como `<pluginId>:<id>`. `registerPlugin()` valida y registra de
  forma atómica; `activate(api)` deshace lo registrado si falla. Expone
  `subscribe`/`getSnapshot` para `useSyncExternalStore`.
- **Hook `usePluginRegistry()`** para que la UI reaccione a los cambios del
  registro sin acoplar el núcleo a plugins concretos.
- **Montaje:** `IconRail` pinta un botón por pestaña registrada; `App` la
  renderiza en una sección `plugin:<idCualificado>` pasándole `{ vault }` como
  prop y la envuelve en `PluginErrorBoundary`. Si la pestaña desaparece, la app
  vuelve a Notas.
- **Cargador aislado** (`src/plugins/loader.ts`): cada plugin se importa y
  registra en su propio `try/catch`; los errores se muestran en Opciones.
- **Límite de errores:** `PluginErrorBoundary` muestra una tarjeta con botón
  «Reintentar»; el registro contabiliza errores de render y desactiva el
  plugin al tercero (`MAX_RUNTIME_ERRORS = 3`).
- **Paleta de comandos** (`CommandPalette`, `Ctrl/Cmd+K`): comandos integrados
  de navegación/aplicación más los comandos registrados por plugins.
- **Tailwind** escanea también `plugins/**` para que las clases de los plugins
  entren en el CSS.
- **Plugin de ejemplo eliminable** en `plugins/ejemplo/` para probar el
  patrón; el contrato completo queda documentado en `docs/PLUGINS.md`.

### Consecuencias
- Añadir un plugin local es crear una carpeta en `plugins/`; el núcleo no se
  toca. Los plugins de terceros pueden distribuirse como paquete NPM con
  `seferPlugin`.
- El descubrimiento ocurre por Vite: en desarrollo HMR recarga la app; en
  build los plugins descubiertos se incluyen en el bundle. Un marketplace
  dinámico en tiempo de ejecución queda fuera de esta fase.
- El plugin «Almacén» (Fase 5) se construye sobre este contrato sin cambios
  en el núcleo.

---

## ADR-0007 — Plugin «Almacén»: Markdown WYSIWYG + Canvas (Fase 5)

- **Estado:** aceptado
- **Fase:** 5
- **Contexto:** se necesita el primer plugin de referencia completo que
  demuestre el patrón crate Rust + plugin React, con editor Markdown
  enriquecido y lienzo Canvas guardados como archivos planos en el Vault.

### Decisión
- **Plugin Tauri propio:** crate `tauri-plugin-almacen` en
  `plugins/almacen/rust`, registrado con `.plugin(almacen_plugin::init())`.
  Usa `tauri::plugin::Builder` y expone los comandos IPC bajo el namespace
  `plugin:almacen|…` (`read_markdown`, `save_markdown`, `read_canvas`,
  `save_canvas`, `list_almacen`). Validación de extensiones y de la estructura
  `{ nodes, edges }` del Canvas en Rust.
- **Plugin frontend imperativo:** `plugins/almacen/index.tsx` exporta `meta`
  y `activate(api)`; registra pestaña, comandos y componentes
  (`MarkdownEditor`, `CanvasBoard`) mediante `registerTab`/`registerCommand`/
  `registerComponent`. Se amplió `activate()` para aceptar metadatos (`meta`).
- **Markdown WYSIWYG:** **TipTap v3** (ProseMirror) + `tiptap-markdown` para
  serializar a Markdown plano. Se eligió frente a CodeMirror 6 porque el
  requisito pide WYSIWYG (CodeMirror es edición de código fuente con resaltado).
  El frontmatter YAML se separa del cuerpo y se conserva intacto al guardar.
- **Canvas:** **`@xyflow/react`** (React Flow) frente a `tldraw` por ser más
  ligero y orientado a diagramas de nodos, y por permitir conversión directa
  a/from Obsidian Canvas JSON (`nodes`/`edges`, lados y flechas). Nodos de texto
  editables; otros tipos se preservan sin editar.
- **Navegación desde plugins:** evento `window` `sefer:navigate`
  (`{ tabId }` o `{ section }`) escuchado por `App`, para que comandos de
  plugins puedan abrir su pestaña sin acoplar el registro a la navegación.
- **Aislamiento:** el núcleo no importa TipTap ni React Flow; si se borra la
  carpeta del plugin y sus dos líneas de registro en Rust, Sefer funciona.

### Consecuencias
- El patrón queda demostrado para terceros: crate Rust + carpeta `plugins/`.
- Se añaden dependencias NPM pesadas (`@tiptap/*`, `@xyflow/react`) usadas
  solo por el plugin; el bundle de la app las incluye mientras el plugin esté
  presente.
- El editor no edita frontmatter YAML visualmente (se preserva); los nodos
  Canvas de tipo `file`/`group` se muestran de solo lectura.
- La sync (Fase 7) podrá tratar `.md` y `.canvas` como archivos planos más.


---

## ADR-0008 — Sección Plugins, configuración por plugin y permisos Tauri 2

- **Estado:** aceptado
- **Contexto:** con el plugin Almacén ya operativo se detectaron dos
  necesidades: (1) Tauri 2 rechazaba sus comandos con
  `almacen.save_markdown not allowed. Plugin not found` porque el crate no
  declaraba permisos de plugin; (2) la información de plugins vivía en un
  popover de Opciones y en un placeholder del sidebar, y no había forma de
  configurar cada plugin. Además el Almacén mostraba un sidebar del núcleo
  redundante junto a su propia lista de archivos.

### Decisión
- **Plugins como plugin Tauri 2 real:** el crate se renombra a
  `tauri-plugin-almacen` con `links = "tauri-plugin-almacen"`, añade
  `tauri-plugin` como build-dependency, un `build.rs` con la lista de
  comandos y `permissions/default.toml` con los permisos `allow-*` generados.
  La capability `src-tauri/capabilities/default.json` incluye
  `"almacen:default"`.
- **Sección Plugins integrada:** botón de puzzle en el riel y vista
  `PluginsView` a ancho completo (sin Sidebar del núcleo), accesible también
  desde la paleta («Ir a Plugins») y desde Opciones. Lista plugins cargados,
  metadatos, pestañas/comandos, errores de carga y configuración; el popover de
  Opciones se simplifica a un resumen con enlace a Plugins.
- **Sidebar solo para secciones del núcleo:** Notas y Todos mantienen la doble
  sidebar; las secciones `plugin:*` y `plugins` ocupan todo el ancho. Se
  elimina el placeholder «Sección de plugin».
- **Configuración declarativa y reactiva:** `PluginSettingsSchema` con campos
  `boolean`/`text`/`select`; los plugins lo declaran en el manifiesto
  (`settings`) o con `api.registerSettings(schema)`. Los valores se persisten
  por plugin en `localStorage` (`sefer:plugin-settings`) y se leen con
  `usePluginSetting`/`usePluginSettingsValues` mediante
  `useSyncExternalStore`. La sección Plugins renderiza los formularios y
  permite restablecer valores.
- **Almacén configurable:** `autosave` (guardado ~1,2 s tras dejar de
  escribir), `showMinimap` (minimapa de React Flow) y `fontSize` (tamaño de
  letra del editor Markdown).

### Consecuencias
- Añadir un comando a un plugin Tauri exige actualizar su `build.rs`, su
  `permissions/default.toml` y, si es nuevo plugin, la capability de la app.
- Los plugins pueden ofrecer ajustes al usuario sin tocar el núcleo.
- La app base sigue funcionando sin plugins; si se retira el Almacén hay que
  quitar también `"almacen:default"` de la capability.

---

## ADR-0009 — Almacén: vista única tipo Obsidian

- **Estado:** aceptado
- **Contexto:** el Almacén separaba notas y lienzos con un selector superior
  («Markdown / Canvas») y solo listaba archivos sueltos; se pidió una sola
  vista basada en el explorador de archivos de Obsidian (carpetas, notas,
  lienzos, etc.) sin introducir problemas reales.

### Decisión
- **Explorador único:** se elimina el selector de modo. `AlmacenView` muestra
  un explorador lateral con árbol jerárquico (`FileTree.tsx` + `fileTree.ts`)
  construido a partir del listado plano `list_almacen` y un panel de
  contenido para el archivo activo (Markdown, Canvas u «otro» de solo aviso).
- **Backend ampliado:** `list_almacen` devuelve `entries` con `kind`
  (`folder`/`markdown`/`canvas`/`other`); se añaden `create_folder`,
  `rename_entry` y `delete_entry`, todos restringidos al Vault (rutas
  relativas, sin `..`, ocultos ni enlaces simbólicos). `read_*`/`save_*`
  reciben ahora `vault_path` + `relative_path`.
- **Interacciones tipo Obsidian:** árbol con carpetas primero y orden
  alfabético; extensión `.md`/`.canvas` oculta en el nombre visible; creación
  en línea y renombrado sin extensión para notas/lienzos; menú contextual con
  clic derecho (crear dentro de carpeta, renombrar, eliminar con confirmación,
  actualizar); arrastrar y soltar para mover archivos/carpetas; expansión
  automática de la carpeta del archivo abierto; refresco con el watcher
  `vault-changed`.
- **Integridad:** antes de abrir otro archivo, renombrar/mover o eliminar se
  guarda lo pendiente del activo (salvo eliminar); al renombrar/mover se
  actualizan la ruta activa y las carpetas expandidas; si falla un guardado no
  se cambia de archivo.

### Consecuencias
- El Almacén se comporta como un explorador real del Vault y sigue usando
  archivos planos (`.md`, `.canvas`, carpetas) sin base de datos propia.
- Eliminar es permanente desde el plugin (`delete_entry`), por eso siempre
  pide confirmación; no usa la papelera del sistema.
- Crear/renombrar exige actualizar `build.rs`, `permissions/default.toml` y
  la capability (ya incluidos en `almacen:default`).

---

## ADR-0010 — Todos: SQLite local, recordatorios y calendario .ics (beta escritorio)

- **Estado:** aceptado (beta de escritorio; móvil y sync en fases posteriores)
- **Fase:** 6 (parcial: sección Todos)

### Contexto
La Fase 6 define listas, tareas, recordatorios, notificaciones y calendario
(ver ROADMAP §2 y ADR-0005). Debe funcionar sin plugins, ser local-first,
mantener la app base operativa aunque no haya notificaciones disponibles y
dejar preparado el terreno para móvil y sincronización.

### Decisión
- **Backend propio en `src-tauri/src/todos.rs`:** SQLite (`rusqlite`) con
  tablas `todo_lists`, `todos` y `reminders`; las fechas son epoch UTC en
  segundos y se guarda la zona horaria IANA del recordatorio. La lista
  «Personal» se siembra si no existe ninguna.
- **Recordatorios:** una tarea con `remind_at` mantiene un único recordatorio
  `pending` sincronizado en `reminders`; cambiar/borrar la tarea o
  completarla lo cancela o reprograma. El disparo real lo hace un hilo en
  segundo plano cada 10 s (primer retardo 2 s) que reclama los vencidos,
  emite la notificación nativa con `tauri-plugin-notification`, marca el
  recordatorio como `fired` y emite `reminder:fired` y `reminders:changed`.
  Las tareas recurrentes disparadas completan la tarea actual y crean la
  siguiente ocurrencia con el recordatorio reprogramado.
- **Planificador abstracto:** trait `ReminderScheduler` (`schedule`/`cancel`/
  `info`) con `DesktopScheduler` y `MobileScheduler` (`#[cfg(mobile)]`). En
  esta beta ambos son no-op (`background_when_closed: false`); la UI muestra
  un aviso permanente de que los recordatorios solo suenan con la app abierta
  y sugiere exportar a `.ics`. En Fase 6 las implementaciones nativas móviles
  sustituirán el no-op sin cambiar el resto del módulo.
- **Recurrencia:** subconjunto de RFC 5545 `RRULE` (`DAILY`, `WEEKLY` con
  `BYDAY`, `MONTHLY`, `YEARLY`, `INTERVAL`, `UNTIL`) resuelto con
  `chrono::Local` sobre la zona horaria del recordatorio.
- **Calendario universal:** exportación/importación `.ics` (RFC 5545) con
  `VEVENT`+`VALARM` por tarea (escape de texto y plegado de líneas) e
  importación de `VEVENT`/`VTODO` (`SUMMARY`, `DESCRIPTION`, `DTSTART`, `DUE`,
  `RRULE`, `VALARM TRIGGER`, `TZID`). Se usa el diálogo del sistema
  (`@tauri-apps/plugin-dialog`) y no requiere permisos adicionales.
- **IPC y eventos:** comandos camelCase (`list_todo_lists`, `create_todo`,
  `set_todo_done`, `schedule_reminder`, `cancel_reminder`,
  `list_due_reminders`, `scheduler_info`, `export_ics`, `import_ics`, …).
  Eventos `reminder:fired`, `todos:changed`, `reminders:changed`. El frontend
  escucha y refresca; el sidebar y la vista se coordinan con un bus de
  eventos de ventana (`src/todos/bus.ts`) y `localStorage`.
- **Permisos:** capability `notification:default`; el permiso de
  notificaciones se pide solo al definir un recordatorio
  (`ensureNotificationPermission`), degradando a aviso en la UI si se deniega.
- **Vínculo con notas:** `todos.note_path` opcional; el modal permite elegir
  una nota del Vault activo y la fila ofrece abrirla, navegando a Notas sin
  romper el montaje si no hay Vault o nota.

### Consecuencias
- La app base sigue funcionando sin plugins ni permisos concedidos.
- Los datos de Todos viven en `<app_data_dir>/sefer.db` (misma base que el
  resto de la app), portable a móvil.
- Las notificaciones con la app cerrada quedan explícitamente fuera de esta
  beta de escritorio; se cubren con `.ics` y se implementarán de forma nativa
  en Fase 6.

---

## ADR-0011 — Internacionalización ligera con español por defecto

### Contexto
La interfaz nació en español y se pidió poder usarla en otros idiomas sin
añadir una dependencia pesada ni romper el funcionamiento sin plugins.

### Decisión
- **Diccionarios propios y tipados** en `src/i18n/index.tsx` (`es` y `en`,
  claves planas con variables `{nombre}`); sin librerías externas.
- **API:** `I18nProvider` envuelve la app, `useI18n()` expone `t`, `lang`,
  `setLang` y `locale` para componentes React; `translate(lang, key, vars)`,
  `getCurrentLanguage()` y `getIntlLocale()` cubren código no React (helpers de
  fechas y plugins).
- **Fallback:** si falta una clave en el idioma activo se usa la versión en
  español; si tampoco existe se devuelve la propia clave.
- **Persistencia:** `localStorage` con la clave `sefer_language` (`es` por
  defecto), selector en el popover **Opciones** del riel; se actualiza
  `document.documentElement.lang`.
- **Fechas:** helpers de `src/todos/date.ts` formatean con `Intl` según el
  idioma activo.
- **Plugins:** importan la i18n del núcleo por ruta relativa. Sus componentes
  usan `useI18n()`; los metadatos, pestañas, ajustes y comandos registrados en
  `activate` se traducen con `translate(getCurrentLanguage(), …)` en el
  arranque.

### Consecuencias
- Añadir un idioma exige un diccionario nuevo que cumpla `TranslationDict`,
  registrarlo en `DICTS` y ampliar `Language`/`language`/`readStoredLanguage`.
- El cambio de idioma re-renderiza los componentes al instante; los textos
  registrados en el registro de plugins al arrancar se actualizan al reiniciar
  la app.
- No hay pluralización ICU: se usan claves separadas (`noteOne`/`noteMany`,
  `pluginsLoaded`/`pluginsLoadedPlural`).

---

## ADR-0012 — Plugins instalables en tiempo de ejecución y API interna de Vault

### Contexto
La intención original del proyecto era que un usuario pudiera añadir plugins a
una copia **ya compilada** de Sefer sin reconstruir la aplicación. El modelo de
ADR-0006/0007 (descubrimiento en `vite.config.ts` + crate Rust compilado en el
binario) permite desarrollar plugins dentro del repositorio, pero obliga a
recompilar para distribuirlos.

### Decisión
- **Dos orígenes de plugins:**
  1. *Integrados* (modo desarrollo): los descubiertos por
     `virtual:sefer-plugins` en `plugins/` o paquetes NPM con `seferPlugin`.
  2. *Instalados en runtime*: paquetes en `<app_data_dir>/plugins/<id>/` con
     `plugin.json` (manifiesto), `index.js` (bundle IIFE ya compilado) y
     `style.css` opcional. Se cargan al arrancar y se gestionan desde **Plugins**
     (instalar desde carpeta, activar/deshabilitar, desinstalar).
- **SDK del host (`SeferPluginRuntime`):** el núcleo inyecta al evaluar el
  bundle una única instancia de React/ReactDOM, `react/jsx-runtime`,
  `invoke`/`listen`, i18n, ajustes y el registro de plugins. El bundle se
  compila con Vite en modo librería (`IIFE`, `name: SeferPluginBundle`) y
  externaliza `@sefer/plugin-sdk` y las dependencias del host a ese global,
  evitando duplicar React y permitiendo que el plugin use la IPC de Tauri.
- **Backend como API interna del núcleo:** en lugar de compilar un crate Rust
  por plugin, el núcleo expone un servicio genérico `vault_fs_*` acotado a los
  Vaults registrados (listar, leer texto, escribir texto, crear carpeta,
  renombrar/mover, borrar; sin rutas absolutas, `..`, ocultos ni symlinks).
  Los comandos de gestión de plugins (`list_installed_plugins`,
  `read_plugin_asset`, `install_plugin_from_folder`, `uninstall_plugin`,
  `set_plugin_enabled`) viven en `src-tauri/src/plugins_host.rs`.
- **Almacén como primer plugin externo:** su frontend usa `vault_fs_*` en vez
  de `plugin:almacen|…`, y el crate `tauri-plugin-almacen` deja de registrarse
  en el binario. El mismo código fuente sirve para desarrollo integrado y para
  empaquetarlo como plugin instalable (`plugins/almacen/vite.plugin.config.ts`).
- **Seguridad:** el código JS del plugin se ejecuta en el mismo WebView; el
  manifiesto declara capacidades y el host restringe la API de Vault, pero
  todavía no hay un sandbox por iframe/worker. Se documenta como modelo de
  plugins de confianza instalados manualmente.

### Consecuencias
- Cualquier persona puede desarrollar un plugin en un repositorio aparte,
  compilarlo con `npm run build:plugin` y distribuir la carpeta resultante sin
  tocar el código ni el binario de Sefer.
- El contrato de versiones (`apiVersion` / `minAppVersion`) y el SDK son la API
  pública documentada para autores de plugins.
- Añadir capacidades nativas nuevas significa ampliar la API del host (o, en el
  futuro, un runtime WASM/sidecar), no recompilar por plugin.

---

## ADR-0013 — Pestañas de notas múltiples y protección de cambios pendientes

- **Estado:** aceptado (implementado)
- **Contexto:** hasta la Fase 5 el editor mostraba una sola nota (`activeFile`);
  abrir otra descartaba el contenido sin guardar y no había forma de alternar
  entre notas sin volver a la cuadrícula. ADR-0005 ya proponía un workspace con
  `OpenTab { id, path, name, dirty }` y `docs/ROADMAP.md` §3 lo situaba tras la
  Fase 5. El watcher `notify` ya emite `vault-changed`, pero el editor no lo
  usaba para detectar cambios externos.
- **Decisión:**
  - `App` pasa a ser dueño de `tabs: OpenTab[]` y `activeTabId`, con ids de
    pestaña estables (`note-N`) independientes de la ruta. Por eso renombrar una
    nota no remonta su editor: conserva texto, cursor e historial.
  - El workspace de notas permanece montado (oculto con CSS) al cambiar a Todos,
    Plugins o una pestaña de plugin, de modo que navegar no pierde cambios
    pendientes. Cada pestaña monta su propio `Editor`; el inactivo se oculta con
    `hidden` y solo la pestaña activa atiende `Ctrl/Cmd+S`.
  - La barra de pestañas (`NoteTabBar`) ofrece acceso a la cuadrícula, selección,
    punto de cambios sin guardar y cierre individual o masivo. Atajos:
    `Ctrl/Cmd+W` cerrar, `Ctrl/Cmd+Tab` / `Ctrl/Cmd+PageUp|PageDown` alternar,
    `Ctrl/Cmd+N` nueva nota, `Ctrl/Cmd+S` guardar. La paleta incluye las notas
    abiertas.
  - `Editor` notifica su estado `dirty` a `App` y expone un manejador imperativo
    (`save`, `reload`) para las confirmaciones. Al cerrar una pestaña sucia,
    cambiar de vault o cerrar todas, aparece `UnsavedChangesDialog` con tres
    salidas: Guardar / Descartar / Cancelar.
  - `Editor` escucha `vault-changed`: si el contenido en disco coincide con el
    local (p. ej. nuestro propio guardado), no hace nada; si no hay cambios
    locales, recarga; si los hay, muestra un aviso de conflicto con «Recargar
    desde disco» o «Conservar mis cambios» y pausa el autoguardado mientras el
    conflicto no se resuelva.
- **Consecuencias:**
  - Varias notas pueden permanecer abiertas con estado independiente; borrar una
    nota cierra su pestaña y cambiar de vault cierra todas (tras confirmar si hay
    cambios).
  - El modelo `OpenTab` queda disponible para que futuras vistas (o plugins con
    permisos adecuados) compartan el mismo workspace.
  - No se guarda la lista de pestañas entre sesiones: solo rutas, y el contenido
    se relee del disco al abrir cada pestaña.
- CSP de Tauri restringe el origen a `'self'`, bloquea frames, objetos y
  formularios, y permite `'unsafe-eval'` porque los bundles instalables se
  evalúan con `new Function` en el WebView. Un endurecimiento futuro requerirá
  un esquema de assets firmados o sandbox.

---

## ADR-0014 — Editor compacto con propiedades de etiquetas y paleta negro carbón + amarillo

- **Estado:** aceptado (implementado)
- **Contexto:** con las pestañas (ADR-0013) el editor mantenía una cabecera
  duplicada de título y botones Guardar/Cerrar, mientras las etiquetas solo se
  podían editar a mano en el frontmatter YAML. Además, la paleta anterior
  (azul pizarra + ámbar) resultaba demasiado genérica y el acento no estaba
  centralizado como token semántico.
- **Decisión:**
  - El editor pierde su cabecera de guardar/cerrar: la barra de pestañas ya
    identifica la nota. Queda una barra fina de iconos (Guardar, Renombrar,
    Añadir etiqueta, Cerrar) y un estado textual de guardado, y en la pestaña un
    círculo amarillo con halo indica cambios sin guardar cuando el autoguardado
    está desactivado.
  - Debajo, una banda de propiedades muestra las etiquetas como chips `#tag`
    con `×`, un botón «Añadir etiqueta» con autocompletado desde `get_all_tags`
    y un aviso en notas `.txt` de que las etiquetas solo aplican a `.md`.
  - Un módulo `src/frontmatter.ts` parsea y recompone el frontmatter
    preservando el resto de claves y el separador de líneas; soporta `tags` en
    formato inline `[a, b]`, separado por comas y lista YAML, y normaliza las
    etiquetas con el mismo criterio que el índice SQLite del backend.
  - La paleta pasa a negro carbón en oscuro (`#121212`, `#181818`, `#202020`,
    `#2e2e2e`) con amarillo vivo y papel cálido con amarillo profundo en claro.
    Las clases `amber-*` se sustituyen por un token semántico `accent-*`
    respaldado por variables `--c-accent-*`, compartido entre app, plugin
    Almacén (que debe recompilarse) y sitio de documentación.
- **Consecuencias:**
  - Gestionar etiquetas deja de requerir editar YAML a mano sin perder otras
    propiedades de la nota.
  - El plugin Almacén y cualquier plugin que use las clases `accent-*` se
    alinean automáticamente con el tema; los plugins con clases `amber-*`
    propias conservarán su color hasta que se actualicen.
  - El círculo de cambios pendientes y la barra de acciones solo aparecen en su
    contexto (pestaña/editor), sin añadir altura innecesaria a la ventana.

---

## ADR-0015 — Guardado sin bloqueos y edición Markdown en notas normales

- **Estado:** aceptado (implementado)
- **Contexto:** en vaults sobre FUSE (`fuseblk`) cada operación de archivo
  cuesta decenas o cientos de milisegundos. `save_note`, `rename_note`,
  `create_note` y `read_note` eran comandos Tauri síncronos en el hilo
  principal; el watcher emitía `vault-changed` por la propia escritura, lo que
  provocaba reescaneos completos del vault (`WalkDir` + lectura de cada nota),
  remontaje de la cuadrícula y relecturas de la nota. Además, las notas `.md`
  sencillas solo mostraban texto plano en el editor del núcleo.
- **Decisión:**
  - Los comandos de archivo de `lib.rs` y `vault_fs.rs` se declaran
    `#[tauri::command(async)]` para no bloquear el hilo principal.
  - `save_note` actualiza solo la fila de esa nota y sus etiquetas en SQLite
    (`reindex_note`); crear, borrar y renombrar actualizan el índice de forma
    incremental.
  - El watcher mantiene un registro de escrituras propias (`recent_writes`,
    TTL 1500 ms) y descarta los eventos que solo afectan a esas rutas.
  - El frontend deja de remontar la cuadrícula al guardar: `sefer:notes-changed`
    solo dispara un escaneo del árbol de Sidebar cuando hubo alta, baja o
    renombrado; las etiquetas se refrescan con debounce. Al renombrar sin
    cambiar el texto no se reescribe el archivo. Las sugerencias de etiquetas
    se cargan al abrir el campo de etiqueta.
  - Las notas `.md` del núcleo ganan vista previa Markdown con `markdown-it` y
    `markdown-it-task-lists` (`renderMarkdown` en `src/markdown.ts`), sin HTML
    embebido (`html: false`). El editor mantiene un historial propio de
    body/título/etiquetas para `Ctrl/Cmd+Z`, `Ctrl+Shift+Z` y `Ctrl/Cmd+Y`, y
    ofrece un menú contextual de formato Markdown (clic derecho o botón de la
    barra fina) que transforma la selección o las líneas afectadas.
- **Consecuencias:**
  - Guardar en vaults FUSE deja de congelar la interfaz y de recorrer el vault
    completo; el coste queda en una escritura + una transacción SQLite pequeña.
  - Las notas `.txt` siguen siendo texto plano. Toda transformación del menú
    contextual es texto Markdown estándar, por lo que el archivo en disco sigue
    siendo portable y el undo del editor puede revertirla.
  - Los estilos de la vista previa viven en `src/index.css` con los tokens del
    tema, por lo que respetan claro/oscuro y la paleta blanco/carbón + dorado.

---

## ADR-0016 — Edición Markdown (búsqueda, enlaces, tareas) y modos de Almacén

- **Estado:** aceptado (implementado)
- **Contexto:** el cierre de los bloques 1–4 dejó pendientes varias piezas de
  edición Markdown y el diseño de los modos de Almacén de `docs/ROADMAP.md` §5.
  Se quería enriquecer el editor sin añadir dependencias pesadas (por ejemplo
  CodeMirror), mantener el archivo `.md` idéntico si no se edita y conservar
  frontmatter y saltos de línea en cualquier modo.
- **Decisión:**
  - **Búsqueda y reemplazo:** la lógica pura vive en `src/editorFormat.ts`
    (`findMatches`, `wrapMatchIndex`, `replaceMatchAt`, `replaceAllMatches`)
    con coincidencia literal sin distinguir mayúsculas. El editor usa `Ctrl/Cmd+F`,
    mantiene el foco en el buscador al navegar/reemplazar y devuelve el foco al
    cuerpo al cerrar con `Escape`.
  - **Enlaces externos:** Rust expone `open_external_url` con el parser
    `parse_external_url`, que solo admite `http`, `https` y `mailto`; el resto
    de esquemas se rechaza antes de invocar al navegador del sistema.
  - **Checklists en vista previa:** `toggleTaskInMarkdown(source, index)` en
    `src/markdown.ts` alterna la casilla de la tarea indicada ignorando fences
    de código (```/~~~). La vista previa distingue el clic en enlaces (que
    tienen prioridad) del clic en checkbox o su etiqueta.
  - **Almacén:** tres modos `wysiwyg`, `live` y `source`, normalizados por
    `normalizeMarkdownMode` (el id legado `split` pasa a `live`). La preferencia
    se guarda en los ajustes del plugin (`markdownMode`).
  - `live` y `source` reutilizan un único `<textarea>` montado, de modo que
    cambiar entre ambos conserva cursor, selección, scroll y el historial de
    deshacer nativo. TipTap permanece montado oculto en esos modos para no
    perder su estado ni su historial al volver a WYSIWYG.
  - `live` pinta un overlay de solo lectura con `highlightMarkdownLines`: los
    tokens conservan exactamente el texto original, usan la misma fuente
    monoespaciada/tamaño/interlineado que el textarea y solo cambian color,
    peso, cursiva o tachado; las marcas de sintaxis se atenúan fuera de la
    línea activa y se ven completas en ella.
  - `splitFrontmatter` y `composeMarkdown` (en `plugins/almacen/markdownModes.ts`)
    cumplen `compose(split(x)) === x`, incluidos frontmatter vacío, cierre
    `...`, CRLF y ausencia de salto final. Los callbacks del editor solo se
    disparan con edición real, nunca desde efectos de sincronización, para que
    abrir una nota no la marque como modificada.
  - Al cambiar de modo se aproxima la posición del cursor entre el texto de
    ProseMirror y el textarea.
- **Consecuencias:**
  - No se añaden dependencias pesadas: Live Preview se apoya en el DOM y en
    tokens propios; el bundle de Almacén solo usa lo ya existente.
  - Los tres modos conservan frontmatter y saltos de línea; el modo código
    fuente incluye el YAML crudo y el WYSIWYG lo mantiene fuera del cuerpo.
  - Las pruebas automatizadas cubren búsqueda/reemplazo, frontmatter, render
    Markdown/tareas, whitelist de URL y helpers de modos/resaltado; los tests
    manuales deben incluir abrir la misma nota en los tres modos sin editar y
    comprobar que el archivo en disco no cambia.
  - Queda como ampliación futura la preferencia de modo por nota y el
    autoguardado por vault/nota; ambos fuera de este alcance.
