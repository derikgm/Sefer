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

### Cambiado
- **Editor sin cabecera y con propiedades tipo Obsidian**: se retiró la barra
  superior de título/Guardar/Cerrar; ahora hay una barra fina de iconos y una
  banda de etiquetas (chips con borde y `×`, alta con autocompletado desde el
  vault) que reescribe solo `tags` en el frontmatter YAML (ADR-0014).
- **Paleta negro carbón + amarillo**: tema oscuro `#121212`–`#2e2e2e` con
  amarillo vivo y tema claro en papel cálido con amarillo profundo; las clases
  `amber-*` se sustituyeron por el token semántico `accent-*`, también en el
  plugin Almacén y en el sitio de documentación (ADR-0014).
- **Indicador de cambios pendientes** más visible (círculo amarillo con halo)
  junto al nombre de la pestaña cuando el autoguardado está desactivado.

### Corregido
- Error `Can't find variable: process` al cargar el bundle de Almacén y ausencia
  del icono en el IconRail: doble capa con `define: { "process.env.NODE_ENV": ... }`
  en la compilación del plugin y un shim de `process` inyectado por el runtime del
  host (`src/plugins/runtime.ts`).
- El CSS del plugin Almacén incluía clases `amber-*` obsoletas: la configuración
  de Tailwind ahora solo lee las fuentes (`*.{ts,tsx}`) y no el `dist/` anterior.

### Pendiente
- Guardado al cerrar la ventana del sistema, indicador de error de guardado con
  reintentos y persistencia de pestañas entre sesiones.
- Modos Markdown de Almacén, Fase 6 (móvil), Fase 7 (sync), tests automatizados/CI.
