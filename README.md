# Sefer

Aplicación de gestión de notas **local-first**, ligera y multiplataforma, inspirada en la simplicidad de un bloc de notas con comodidades de Obsidian sin su peso. El nombre viene del hebreo *sēfer* («libro, rollo»).

- **Shell:** Tauri 2.x (escritorio y, más adelante, móvil)
- **Núcleo / backend:** Rust
- **Frontend:** React + Tailwind CSS + Vite
- **Base de datos local (a partir de Fase 3):** SQLite
- **Plugins:** bundles IIFE instalables en runtime con SDK del host (ADR-0012);
  la app funciona sin ningún plugin

## Requisitos

- Node.js 18+ y npm
- Rust (stable) y Cargo
- Dependencias del sistema de Tauri 2 (en Linux, WebKitGTK 4.1)

## Desarrollo

```bash
npm install
npm run tauri dev
```

Validación local (lo mismo que ejecuta CI):

```bash
npx tsc --noEmit
npm test
npm run build
npm run build:plugin
cd src-tauri && cargo test && cargo check
```

## Build

```bash
npm run tauri build
```

### Plugin de referencia (Almacén)

Se compila por separado en un bundle IIFE instalable sin recompilar la app:

```bash
npm run build:plugin
```

El resultado en `plugins/almacen/dist/` (`index.js`, `style.css`) se instala desde
**Plugins → Instalar desde carpeta…** en una copia ya compilada de Sefer. Para
autores de plugins, el contrato completo está en [docs/PLUGINS.md](docs/PLUGINS.md)
y la versión publicable en [docs/site/index.html](docs/site/index.html).

## Estructura

```
.
├── index.html
├── src/                  # Frontend React + Tailwind
│   ├── main.tsx
│   ├── App.tsx
│   ├── theme.ts          # Tema claro/oscuro/sistema y preferencia de autoguardado
│   ├── i18n/             # Diccionarios es/en, I18nProvider y helpers de traducción
│   ├── types.ts
│   ├── index.css
│   ├── components/       # IconRail, Sidebar, NoteGrid, NoteTabBar, Editor, UnsavedChangesDialog, TodosView, PluginsView, CommandPalette
│   └── plugins/          # PluginRegistry, SDK, cargador Vite, runtime de bundles, instalación y ajustes
├── plugins/              # Plugins de desarrollo
│   ├── ejemplo/          # Plugin integrado mínimo de demostración
│   └── almacen/          # Plugin externo de referencia (React + TipTap + React Flow, compilable a dist/)
├── src-tauri/            # Núcleo Rust (Tauri 2)
│   ├── src/
│   │   ├── main.rs
│   │   ├── lib.rs
│   │   ├── plugins_host.rs  # Manifiestos, assets y estado de plugins instalados
│   │   └── vault_fs.rs      # API genérica de archivos del Vault para plugins
│   ├── capabilities/
│   ├── icons/
│   ├── Cargo.toml
│   ├── build.rs
│   └── tauri.conf.json
├── docs/                 # ADRs, roadmap, contrato de plugins y sitio publicable (docs/site/)
└── CHANGELOG.md          # Historial de cambios
```

## Estado

- [x] **Fase 0 — Andamiaje**: Tauri 2 + React + Vite + Tailwind, comando IPC de ejemplo (`greet`) e información del backend (`app_health`).
- [x] Fase 1 — Vaults y explorador (selección de carpeta nativa; nombre del vault = nombre de la carpeta; watcher `notify`).
- [x] Fase 2 — Notas básicas (CRUD `.md`/`.txt`, editor de texto plano, renombrado).
- [x] Fase 3 — Tags y cuadrículas (frontmatter YAML + índice SQLite, filtro por tag, cuadrícula 1/2/3/4 columnas).
- [x] Fase 4 — Registro de plugins en frontend (`PluginRegistry`, hook `usePluginRegistry`, descubrimiento Vite de `plugins/` y paquetes NPM con `seferPlugin`, pestañas en el riel, paleta `Ctrl/Cmd+K`, límite de errores, plugin de ejemplo)
- [x] Fase 5 — Plugins instalables en tiempo de ejecución (ADR-0012): bundles IIFE cargados desde `<app_data_dir>/plugins/<id>/` con SDK del host y API genérica `vault_fs_*` en el núcleo Rust; instalación desde **Plugins → Instalar desde carpeta…**, con activar/deshabilitar, recargar y desinstalar. El plugin **Almacén** es el primero migrado a este modelo (React + TipTap + React Flow + `npm run build:plugin`, sin crate Tauri propio), con pestaña a ancho completo y explorador de carpetas/notas/lienzos, renombrar/eliminar/mover, editor Markdown WYSIWYG y lienzo Canvas.
- [x] **Todos (beta de escritorio)** — listas y tareas en SQLite, prioridad, vencimiento, recurrencia, recordatorios con notificación local mientras la app está abierta, vínculo opcional con notas y exportación/importación `.ics` (RFC 5545). Ver ADR-0010 y `docs/ROADMAP.md` §2.
- [ ] Fase 6 — Móvil (incluye programación nativa de recordatorios con la app cerrada y validación de SQLite en Android/iOS)
- [ ] Fase 7 — Sync

### Mejoras de UI ya incluidas

- **Pestañas de notas múltiples** (`ADR-0013`): varias notas abiertas a la vez
  con estado y guardado independientes, barra de pestañas, atajos
  `Ctrl/Cmd+N/S/W/Tab`, confirmación al cerrar cambios pendientes y aviso de
  conflicto si el archivo cambia fuera de la app.
- **Editor sin barra superior**: la barra de pestañas ya lleva el título y el
  cierre, así que el editor muestra solo una barra fina de iconos (Guardar,
  Renombrar, Añadir etiqueta, Cerrar) y una banda de propiedades con las
  etiquetas como chips `#tag` con `×` y sugerencias del vault. Las etiquetas se
  sincronizan con el frontmatter YAML sin perder el resto de claves. El círculo
  amarillo junto al nombre de la pestaña indica cambios sin guardar cuando el
  autoguardado está desactivado.
- **Paleta negro carbón + dorado y blanco + dorado**: tema oscuro con negros
  `#121212` / `#181818` / `#202020` / `#2e2e2e` (8-9/10, sin negro absoluto) y
  acento dorado vivo, tema claro en blanco con dorado legible y token semántico
  `accent` compartido entre la app y los plugins (sin azules residuales).
- **Markdown en notas normales**: vista previa renderizada para `.md` con
  `Ctrl/Cmd+E`, búsqueda/reemplazo (`Ctrl/Cmd+F`), checkboxes clicables en la
  vista previa, enlaces externos abiertos en el navegador, ayuda de atajos
  (`?`), menú contextual de formato (clic derecho) con encabezados, listas,
  negrita, cursiva, código, citas, enlaces y más, y deshacer/rehacer
  (`Ctrl/Cmd+Z`, `Ctrl+Shift+Z`) con historial propio. El guardado usa
  comandos Rust asíncronos e índice incremental para evitar bloqueos.
- **Almacén con modos Markdown (ADR-0016)**: WYSIWYG, Live Preview con marcas
  atenuadas y Código fuente con frontmatter, con preferencia persistida y sin
  perder texto, cursor ni deshacer al cambiar de modo.
- **Protección y sesión**: confirmación al cerrar la ventana con cambios
  pendientes, banner de error de guardado con reintento y pestañas abiertas
  persistentes por vault.
- Riel de iconos con doble sidebar solo en Notas/Todos (los plugins y la
  sección Plugins ocupan todo el ancho), tema claro/oscuro/sistema, popover de
  Opciones con guardado automático, selector de idioma (español por defecto /
  inglés, persistido en `localStorage` con fallback al español; ver ADR-0011) y
  sección **Plugins** para ver y configurar extensiones.
- Documentación de decisiones y hoja de ruta: `docs/ADR.md` y `docs/ROADMAP.md`
  (incluye el diseño histórico de Todos y de las pestañas de notas).

## Documentación

- [Decisiones de arquitectura](docs/ADR.md)
- [Contrato de plugins](docs/PLUGINS.md)
- [Sitio de documentación para autores de plugins](docs/site/index.html) (publicable tal cual; ver `docs/site/README.md`)
- [Roadmap y funcionalidades planificadas](docs/ROADMAP.md)
- [Changelog](CHANGELOG.md)
