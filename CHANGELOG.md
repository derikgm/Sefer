# Changelog

## No publicado aún — base local-first, plugins instalables y pestañas de notas

### Añadido
- **Vaults y notas**: explorador de carpetas, watcher `notify`, CRUD de `.md`/`.txt`,
  renombrado desde el título, frontmatter YAML, tags y cuadrícula de 1–4 columnas
  con filtro por etiquetas (Fases 1–3, ADR-0004).
- **Pestañas de notas múltiples** (ADR-0013): barra de pestañas, editor por
  pestaña montado de forma estable, atajos `Ctrl/Cmd+N/S/W/Tab` y
  `PageUp`/`PageDown`, paleta con las notas abiertas, confirmación de tres salidas
  (Guardar / Descartar / Cancelar) al cerrar cambios pendientes o cambiar de vault,
  y aviso de conflicto ante cambios externos del archivo.
- **Todos (beta de escritorio)**: listas, tareas, prioridades, vencimiento,
  recurrencia, recordatorios con la app abierta y exportación/importación `.ics`
  (ADR-0010).
- **Plugins instalables en tiempo de ejecución** (ADR-0012): bundles IIFE en
  `<app_data_dir>/plugins/<id>/`, SDK del host, API genérica `vault_fs_*`,
  permisos enlazados al `pluginId`, `minAppVersion`, huella SHA-256 con
  `.integrity.json`, backups automáticos, assets, i18n de metadatos, CSS acotado
  y gestión desde **Plugins** (instalar desde carpeta, activar/deshabilitar,
  recargar, desinstalar). La app funciona sin plugins.
- **Plugin Almacén** migrado a bundle externo (React + TipTap + React Flow),
  compilado con `npm run build:plugin`.
- **i18n** español por defecto e inglés, persistido en `localStorage` con fallback
  a `es` (ADR-0011); temas claro/oscuro/sistema y guardado automático opcional.
- **Documentación publicable para autores de plugins**: `docs/PLUGINS.md` y sitio
  estático en `docs/site/`.
- **Cierre seguro y sesión**: confirmación al cerrar la ventana del sistema si
  hay cambios pendientes (`onCloseRequested` + `UnsavedChangesDialog`), banner
  de error de guardado con **Reintentar** y persistencia de pestañas por vault
  en `localStorage` revalidando que los archivos siguen existiendo.
- **Edición Markdown en el editor de notas**: búsqueda y reemplazo (`Ctrl/Cmd+F`)
  con contador, navegación y reemplazo de todas las coincidencias; apertura de
  enlaces externos en el navegador mediante `open_external_url` con whitelist
  `http`/`https`/`mailto`; checkboxes clicables en la vista previa
  (`toggleTaskInMarkdown`, ignorando bloques de código); y ayuda de atajos con
  `?`.
- **Almacén — modos Markdown (ADR-0016)**: WYSIWYG, Live Preview (marcas de
  sintaxis atenuadas fuera de la línea activa) y Código fuente con frontmatter.
  La preferencia se guarda en ajustes del plugin (`split` antiguo → `live`),
  los tres modos conservan frontmatter, CRLF y saltos de línea, y cambiar de
  modo no pierde texto, cursor ni historial de deshacer.
- **Calidad y CI**: Vitest con tests de `editorFormat`, frontmatter, render
  Markdown/tareas y helpers de modos y resaltado de Almacén; tests Rust del
  índice SQLite, `recent_writes` y whitelist de URL; flujo de GitHub Actions
  con `tsc`, tests, builds y `cargo test`/`cargo check`.

### Cambiado
- **Editor sin cabecera y con propiedades tipo Obsidian**: se retiró la barra
  superior de título/Guardar/Cerrar; ahora hay una barra fina de iconos y una
  banda de etiquetas (chips con borde y `×`, alta con autocompletado desde el
  vault) que reescribe solo `tags` en el frontmatter YAML (ADR-0014).
- **Paleta negro carbón + amarillo**: tema oscuro `#121212`–`#2e2e2e` con
  amarillo vivo y tema claro blanco con dorado legible; las clases
  `amber-*` se sustituyeron por el token semántico `accent-*`, también en el
  plugin Almacén y en el sitio de documentación (ADR-0014).
- **Indicador de cambios pendientes** más visible (círculo amarillo con halo)
  junto al nombre de la pestaña cuando el autoguardado está desactivado.
- **Notas Markdown en el editor normal**: las notas `.md` (no solo las del
  plugin Almacén) tienen vista previa renderizada con `markdown-it` +
  `markdown-it-task-lists` (encabezados, listas, checklists, citas, código,
  tablas, enlaces), botón/atajo `Ctrl/Cmd+E` para alternar editar/vista previa
  y menú contextual (clic derecho o botón de formato) con encabezados H1–H6,
  negrita, cursiva, tachado, código, bloque de código, cita, listas con
  viñetas/numeradas/de tareas, enlace, línea divisoria, deshacer/rehacer y
  vista previa. Atajos `Ctrl/Cmd+B`, `Ctrl/Cmd+I` y `Ctrl/Cmd+K` en el cuerpo.
- **Deshacer/rehacer (`Ctrl/Cmd+Z`, `Ctrl+Shift+Z`, `Ctrl/Cmd+Y`)** en el
  editor de notas, con historial propio para texto, título y etiquetas,
  agrupación de pulsaciones y botones en la barra fina. No interfiere con los
  campos de renombrar ni de etiquetas, que conservan su deshacer nativo.
- **Paleta claro/oscuro actualizada**: modo claro blanco con dorado (ámbar
  legible sobre blanco) y modo oscuro carbón `#121212` con dorado vivo; se
  retiraron los restos azules (`sky-*`) de Todos y del plugin Almacén.

### Corregido
- **Espacio gigante sobre el tabbar en cuadrícula**: el contenedor de notas y
  la cuadrícula ahora usan `flex-1 min-h-0` con scroll interno, por lo que la
  cuadrícula ocupa todo el alto disponible con o sin pestañas abiertas.
- **Freeze/lentitud al guardar con `Ctrl+S`** (ADR-0015): los comandos de
  archivo de Rust pasan a asíncronos (`#[tauri::command(async)]`), `save_note`
  reindexa solo la nota guardada en SQLite en vez de recorrer el vault, el
  watcher ignora las escrituras propias recientes y el frontend deja de
  reescanear el vault/remontar la cuadrícula tras cada guardado; renombrar ya
  no reescribe el contenido si no cambió, y las sugerencias de etiquetas se
  cargan solo al abrir el campo de etiqueta.
- Error `Can't find variable: process` al cargar el bundle de Almacén y ausencia
  del icono en el IconRail: doble capa con `define: { "process.env.NODE_ENV": ... }`
  en la compilación del plugin y un shim de `process` inyectado por el runtime del
  host (`src/plugins/runtime.ts`).
- El CSS del plugin Almacén incluía clases `amber-*` obsoletas: la configuración
  de Tailwind ahora solo lee las fuentes (`*.{ts,tsx}`) y no el `dist/` anterior.

### Pendiente
- Preferencias por nota/Vault (autoguardado y modo Markdown de Almacén por nota),
  Fase 6 (móvil), Fase 7 (sync), recordatorios con la app cerrada y
  distribución/firma.
