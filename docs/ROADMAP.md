# Roadmap y funcionalidades planificadas

Notas de diseño para funcionalidades acordadas pero aún no implementadas, o
implementadas solo en su base. La especificación general vive en `prompt.md`;
las decisiones técnicas en `docs/ADR.md`.

---

## 1. Guardado manual vs. guardado automático

**Estado:** implementado (base). Ver ADR-0004.

- En la nota (editor), el usuario puede elegir entre:
  - **Guardado manual:** los cambios se guardan al pulsar **Guardar**. Mientras
    haya cambios pendientes se muestra un **punto** junto al nombre del archivo
    (se eliminó el texto «sin guardar»).
  - **Guardado automático:** los cambios se guardan solos ~700 ms después de
    dejar de escribir. En este modo no se muestra el punto.
- La preferencia se guarda en `localStorage` con la clave `sefer_autosave`
  (valor `"true"`/`"false"`, por defecto manual) y se cambia desde el icono de
  **Opciones** (engranaje) del riel izquierdo.
- Renombrar el archivo desde el título funciona en ambos modos: si el nombre no
  tiene extensión `.md`/`.txt`, se añade `.md`.

- **Filtro por etiquetas en el explorador:** el sidebar muestra «Todas» y los
  tags del vault activo; al elegir uno se filtra la cuadrícula.
- **Atajo de guardado:** `Ctrl+S` / `Cmd+S` guarda la nota abierta.
- **Ventana redimensionable sin mínimos:** `tauri.conf.json` no impone
  `minWidth`/`minHeight`, para poder revisar el diseño en anchos tipo móvil.
- **Cierre de ventana seguro:** si hay cambios pendientes, `onCloseRequested`
  muestra `UnsavedChangesDialog` (Guardar / Descartar / Cancelar); solo se
  destruye la ventana con `destroy()` tras resolver la confirmación.
- **Errores de guardado visibles:** un banner en el editor muestra el error y
  ofrece **Reintentar** sin descartar el contenido local.
- **Pestañas persistentes por vault:** las rutas abiertas se guardan en
  `localStorage` por vault y se revalidan contra el disco al arrancar; las que
  ya no existen se ignoran sin romper la sesión.
- **Pruebas y CI:** Vitest cubre `src/editorFormat.ts` (transformaciones,
  historial y búsqueda/reemplazo), `src/markdown.ts` (render y tareas),
  frontmatter y los helpers de modos de Almacén; `cargo test` cubre el índice
  SQLite, `recent_writes` y la whitelist de enlaces externos; GitHub Actions
  ejecuta `tsc`, tests, builds y `cargo test`/`cargo check`.

### Pendiente / ampliaciones futuras

- Opciones por nota o por Vault, no solo globales (autoguardado por vault o
  nota, y preferencia de modo Markdown por nota en Almacén).

---

## 2. Todos: tareas, recordatorios, notificaciones y calendario

**Estado:** implementado en versión beta para escritorio. Ver ADR-0010.
La sección «Todos» del riel abre ahora la vista completa de listas, tareas,
recordatorios y calendario; el sidebar contextual muestra las listas con su
color y contador de pendientes.

#### Qué incluye la beta de escritorio

- **Backend (`src-tauri/src/todos.rs`):** esquema SQLite (`todo_lists`,
  `todos`, `reminders`), lista «Personal» sembrada por defecto, CRUD de listas
  y tareas, marcar/desmarcar con clonado de la siguiente ocurrencia para
  tareas recurrentes, sincronización de un recordatorio pendiente por tarea
  (`todos.remind_at` → `reminders`), planificador abstracto
  `ReminderScheduler` (`DesktopScheduler`/`MobileScheduler`), hilo en segundo
  plano que dispara avisos vencidos cada 10 s (notificación nativa +
  `reminder:fired` + `reminders:changed`), exportación/importación `.ics`
  (RFC 5545: `VEVENT`/`VTODO`, `VALARM`, `RRULE` con `DAILY`/`WEEKLY`+`BYDAY`/
  `MONTHLY`/`YEARLY`, `INTERVAL`, `UNTIL`, `TZID`).
- **IPC:** `list_todo_lists`, `create_todo_list`, `update_todo_list`,
  `delete_todo_list`, `list_todos`, `create_todo`, `update_todo`,
  `delete_todo`, `set_todo_done`, `schedule_reminder`, `cancel_reminder`,
  `list_reminders`, `list_due_reminders`, `scheduler_info`, `export_ics`,
  `import_ics`.
- **Frontend:** vista lista con filtros (Pendientes, Hoy, Próximas, Vencidas,
  Completadas), agrupación por vencimiento (Vencidas, Hoy, Mañana, Próximos
  7 días, Más adelante, Sin fecha, Completadas), alta rápida, modal de edición
  completo (título, notas, lista, prioridad, vencimiento, recordatorio,
  recurrencia y nota vinculada), vista calendario mensual con agenda del día,
  avisos emergentes al dispararse un recordatorio, exportación/importación
  `.ics` con el diálogo del sistema.
- **Permisos:** `notification:default` en capabilities; el permiso de
  notificaciones se solicita solo cuando el usuario define un recordatorio.
- **Aviso visible:** la UI indica que los recordatorios solo suenan mientras
  la app está abierta y que, para recibirlos con la app cerrada, hay que
  exportar el `.ics` al calendario.

#### Pendiente (fases posteriores)

- **Fase 6 (móvil):** programación nativa real con la app cerrada
  (`AlarmManager` en Android, `UNUserNotificationCenter` en iOS), reprogramar
  al arrancar/abrir, validar la compilación de SQLite y notificaciones en
  Android/iOS.
- **Opcional:** integración nativa con el calendario del sistema y
  sincronización bidireccional usando `reminders.external_id`.
- **Fase 7 (sync):** sincronizar listas/tareas entre dispositivos.

### Modelo de datos previsto (SQLite)

```sql
CREATE TABLE todo_lists (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  color       TEXT,
  created_at  INTEGER NOT NULL
);

CREATE TABLE todos (
  id           TEXT PRIMARY KEY,
  list_id      TEXT REFERENCES todo_lists(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  notes        TEXT NOT NULL DEFAULT '',
  done         INTEGER NOT NULL DEFAULT 0,
  due_at       INTEGER,          -- epoch UTC (opcional)
  remind_at    INTEGER,          -- epoch UTC (opcional)
  recurrence   TEXT,             -- p. ej. RFC 5545 RRULE ("FREQ=WEEKLY;...")
  priority     INTEGER NOT NULL DEFAULT 0,
  note_path    TEXT,             -- vínculo opcional a una nota del Vault
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);

CREATE TABLE reminders (
  id           TEXT PRIMARY KEY,
  todo_id      TEXT NOT NULL REFERENCES todos(id) ON DELETE CASCADE,
  remind_at    INTEGER NOT NULL, -- epoch UTC
  timezone     TEXT NOT NULL,    -- IANA, p. ej. "Europe/Madrid"
  channel      TEXT NOT NULL DEFAULT 'notification', -- notification | calendar
  status       TEXT NOT NULL DEFAULT 'pending',     -- pending | fired | cancelled
  external_id  TEXT,             -- id devuelto por SO/calendario para cancelar
  created_at   INTEGER NOT NULL
);
```

- Las fechas se guardan en UTC (`chrono`) con la zona horaria IANA asociada
  para calcular correctamente recurrencias y cambios de horario.
- El vínculo con notas es opcional (`todos.note_path`), nunca una dependencia
  dura: la app debe seguir funcionando sin notas ni plugins.

### Notificaciones y recordatorios

1. **Base Tauri:** usar `tauri-plugin-notification` para notificaciones locales
   inmediatas en escritorio y móvil. Añadir sus permisos en
   `src-tauri/capabilities/` y solicitar permiso al usuario en el primer uso
   (Android 13+ `POST_NOTIFICATIONS`, iOS `UNUserNotificationCenter`, macOS,
   Windows y Linux según su gestor de notificaciones).
2. **Programación con la app cerrada:** una notificación inmediata no basta.
   Hay que abstraer el planificador en Rust detrás de un trait, por ejemplo
   `ReminderScheduler { fn schedule(&self, reminder: &Reminder) …; fn cancel(&self, id: &str) … }`,
   con implementaciones por plataforma:
   - **Android:** `AlarmManager` (o `WorkManager` para avisos no exactos),
     receptor de arranque (`BOOT_COMPLETED`) para reprogramar, permisos
     `SCHEDULE_EXACT_ALARM`/`USE_EXACT_ALARM` cuando corresponda. Requiere un
     pequeño plugin nativo Kotlin.
   - **iOS:** `UNUserNotificationCenter` con `UNCalendarNotificationTrigger` /
     `UNTimeIntervalNotificationTrigger`; reprogramar al abrir la app. Requiere
     plugin nativo Swift.
   - **Escritorio (Linux/macOS/Windows):** notificación nativa del sistema;
     para avisos con la app cerrada, o bien un proceso en segundo plano/
     autostart ligero, o bien delegar en el calendario del sistema mediante
     `.ics` (ver abajo). Si no se puede garantizar el aviso con la app cerrada,
     la UI debe indicarlo claramente.
3. **Degradación elegante:** si una plataforma no permite programar avisos,
   se guarda el recordatorio igualmente y se avisa al abrir la app o se exporta
   al calendario del sistema. La app base debe compilar y funcionar sin el
   plugin nativo de notificaciones.
4. **IPC previsto:** `schedule_reminder(reminder)`, `cancel_reminder(id)`,
   `list_due_reminders()`; los eventos internos pueden notificar al frontend
   con `reminder:fired` / `reminders:changed`.

### Calendario

- **Base multiplataforma (obligatoria primero):** exportar/importar `.ics`
  (RFC 5545) con `VEVENT` y `VALARM` por recordatorio. Un único `.ics` por
  lista o tarea permite abrirlo en Google Calendar, Outlook, Apple Calendario,
  Thunderbird, etc., sin permisos especiales ni plugins nativos.
- **Integración nativa (opcional, por plataforma):**
  - **Android:** `CalendarContract` mediante plugin Kotlin (requiere permiso
    `READ_CALENDAR`/`WRITE_CALENDAR`).
  - **iOS:** `EventKit` mediante plugin Swift (requiere `NSCalendarsUsageDescription`).
  - **macOS:** EventKit o apertura de `.ics`.
  - **Windows/Linux:** apertura del `.ics` con la app predeterminada o
    integración con el calendario del sistema si existe.
- **Sincronización bidireccional:** fase posterior. Guardar `external_id` en
  `reminders` para actualizar/cancelar eventos ya creados y evitar duplicados.
  No asumir que todas las plataformas la soportan; la UI debe ofrecer
  «Exportar a calendario» como opción universal.
- **Privacidad:** todo es local-first; no se envía nada a servidores. Los
  permisos de calendario y notificaciones se piden solo al usar la función.

### Preparación multiplataforma (desde ya)

- Tauri 2 soporta escritorio (Windows, macOS, Linux) y móvil (iOS, Android).
  Evitar APIs exclusivas de escritorio en el núcleo; aislar diferencias con
  `#[cfg(desktop)]`, `#[cfg(mobile)]`, `#[cfg(target_os = "android")]`, etc.
- Rutas de datos siempre con `app.path().app_data_dir()` (nunca rutas fijas de
  escritorio).
- El watcher `notify` y el acceso libre al sistema de archivos tienen
  limitaciones en móvil (sandbox, permisos, suspensión en segundo plano):
  prever rescan al volver a primer plano y usar el selector de carpetas/archivos
  del sistema.
- SQLite (`rusqlite` con `bundled`) es la base local; validar su compilación en
  Android/iOS en la Fase 6 (o valorar `tauri-plugin-sql` si hiciera falta).
- Las capabilities de Tauri deben tener en cuenta permisos por plataforma
  (notificaciones, calendario, archivos); documentar cada permiso nuevo.
- UI responsive con Tailwind desde el principio (el riel y el sidebar deben
  adaptarse a pantallas estrechas en móvil).

---

## 3. Varias notas abiertas a la vez (tab-bars)

**Estado:** implementado (ADR-0013, sobre la propuesta de ADR-0005).

El editor se comporta como el de un editor de código: una barra de pestañas con
las notas abiertas y la posibilidad de alternar entre ellas sin perder cambios.
Cada pestaña mantiene su propio editor montado y su estado de guardado; las
pestañas con cambios pendientes muestran un punto y al cerrarlas (o cambiar de
vault) se ofrece Guardar / Descartar / Cancelar. Si el archivo cambia fuera de
la app mientras hay cambios locales, se muestra un aviso de conflicto.

### Atajos implementados

- `Ctrl/Cmd+N`: nueva nota.
- `Ctrl/Cmd+S`: guardar la pestaña activa.
- `Ctrl/Cmd+W`: cerrar la pestaña activa.
- `Ctrl/Cmd+Tab` / `Ctrl/Cmd+PageUp` / `Ctrl/Cmd+PageDown`: alternar pestañas.

### Diseño previsto (histórico)

- **Estado en React (en `App` o en un contexto `WorkspaceContext`):**

  ```ts
  interface OpenTab {
    id: string;          // p. ej. path normalizado o uuid
    path: string;
    name: string;
    dirty: boolean;
    autoSave?: boolean;
  }
  ```

  `tabs: OpenTab[]`, `activeTabId: string | null`. Cada pestaña conserva su
  contenido y estado de guardado; el `Editor` deja de ser de una sola nota y
  pasa a recibir la pestaña activa (o a montarse una instancia por pestaña
  oculta con CSS para no perder scroll/selección).
- **Abrir:** clic en tarjeta de la cuadrícula, en el explorador o botón
  «Nueva nota» añade una pestaña si no está ya abierta y la activa. Si el
  archivo ya está abierto, solo se activa (sin duplicar).
- **Cerrar:** botón `×` por pestaña; si `dirty` y el guardado automático está
  desactivado, pedir confirmación (Guardar / Descartar / Cancelar). Cerrar la
  última pestaña vuelve a la cuadrícula.
- **Renombrar/borrar:** renombrar actualiza `path`/`name` en todas las
  pestañas; borrar una nota abierta cierra su pestaña (avisando si hay cambios
  sin guardar).
- **Guardado:** «Guardar todo» y autoguardado por pestaña; el punto de cambios
  sin guardar se muestra en cada pestaña.
- **Atajos:** `Ctrl/Cmd+W` cerrar pestaña, `Ctrl/Cmd+Tab` siguiente/anterior,
  `Ctrl/Cmd+S` guardar, `Ctrl/Cmd+N` nueva nota.
- **Persistencia opcional:** recordar las pestañas abiertas y la activa en
  `localStorage` (solo rutas; el contenido se relee del disco al arrancar).
- **Convivencia con el watcher:** si un archivo abierto cambia fuera de la app,
  recargar si no hay cambios locales o avisar de conflicto si `dirty`.
- **Relación con plugins (Fase 4/5):** el sistema de pestañas debe ser lo
  bastante genérico como para que el plugin «Almacén» pueda abrir sus propias
  vistas (Markdown enriquecido / Canvas) como pestañas del mismo workspace.

---

## 4. Otros apuntes de diseño ya implementados

- **Doble sidebar:** riel estrecho de iconos a la izquierda (Notas, Todos,
  tema y Opciones) + sidebar contextual (explorador del Vault en Notas;
  marcador de lugar de Todos). Ver ADR-0003.
- **Temas:** claro, oscuro y sistema con iconos (sol, luna, monitor) en el
  riel; preferencia en `localStorage` (`sefer_theme`), aplicada con la clase
  `dark` en `<html>` y variables CSS semánticas en Tailwind. Ver ADR-0003.
- **Idioma (i18n):** español por defecto y selector de idioma en el popover de
  **Opciones** (español/inglés); diccionarios propios en `src/i18n/index.tsx`
  con fallback al español, persistencia en `sefer_language` y fechas
  localizadas con `Intl`. Plugins y núcleo usan el mismo sistema. Ver ADR-0011.
- **Editor compacto y etiquetas como propiedades:** sin cabecera duplicada,
  barra fina de iconos, banda de etiquetas con chips y autocompletado
  sincronizada con el frontmatter YAML, y círculo de cambios pendientes junto a
  la pestaña. Ver ADR-0014.
- **Paleta negro carbón + amarillo:** negros `#121212`–`#2e2e2e` en oscuro con
  acento amarillo vivo y papel cálido con amarillo profundo en claro; token
  `accent-*` compartido con los plugins. Ver ADR-0014.
- **Recordatorios (Todos):** el aviso de que solo suenan con la app abierta es
  descartable con una X y la decisión se recuerda en `localStorage`
  (`sefer_todos_reminder_notice_dismissed`); la nota vinculada de una tarea se
  elige desde un diálogo con búsqueda en lugar de escribir una ruta.

---

## 5. Almacén: modos de vista del Markdown

**Estado:** implementado (ADR-0016). Los modos viven en
`plugins/almacen/markdownModes.ts` (lógica pura con tests en
`markdownModes.test.ts`) y en `plugins/almacen/MarkdownEditor.tsx`.

Se ofrece, como en Obsidian, varias formas de ver y editar una misma nota sin
cambiar el archivo: el contenido sigue siendo el mismo `.md` en disco y solo
cambia cómo se presenta. Cambiar de modo no pierde texto, cursor ni historial
de deshacer.

### Modos implementados

1. **WYSIWYG:** TipTap (ProseMirror) con formato enriquecido serializado a
   Markdown. El frontmatter YAML queda fuera del editor y se conserva intacto
   al guardar.
2. **Live Preview:** Markdown con formato en vivo sobre un `<textarea>` real y
   un overlay resaltado por tokens. Las marcas de sintaxis se ven atenuadas en
   las líneas inactivas y completas en la línea activa (por ejemplo `_ejemplo_`
   muestra los guiones bajos y el texto en cursiva). No añade dependencias:
   reutiliza el textarea con fuente monoespaciada, colores, peso y tachado.
3. **Código fuente:** el `.md` crudo completo, frontmatter incluido, en el mismo
   `<textarea>` que Live Preview.

### Detalles de implementación

- Preferencia global en los ajustes del plugin (`markdownMode`), persistida al
  instante; el id antiguo `split` se migra a `live` con
  `normalizeMarkdownMode`. Queda pendiente poder elegirla por nota.
- Live y código fuente comparten un único `<textarea>` montado: cambiar entre
  ambos conserva cursor, selección, scroll y el historial de deshacer nativo.
  TipTap permanece montado oculto en esos modos para conservar su estado e
  historial al volver a WYSIWYG.
- `splitFrontmatter` / `composeMarkdown` cumplen
  `compose(split(x)) === x`: conservan frontmatter (incluidos vacío, cierre
  `...`, CRLF y ausencia de salto final) y solo notifican cambios cuando el
  usuario edita de verdad, así que abrir una nota no la marca como modificada.
- Al cambiar de modo se mapea el cursor entre el texto de ProseMirror y el
  textarea.
- El overlay de Live conserva exactamente el texto original (`highlightMarkdownLines`
  garantiza que la concatenación de tokens es la fuente), por lo que el cursor
  coincide con lo pintado.

### Pruebas manuales recomendadas

- Abrir la misma nota en los tres modos sin editar y comprobar que el archivo en
  disco no cambia (hash/`git status`), incluido un archivo con frontmatter CRLF.
- Editar en Live y en Código fuente, deshacer con `Ctrl/Cmd+Z` y cambiar de modo
  comprobando que el texto, el cursor y el scroll se mantienen.
- Editar frontmatter en Código fuente y comprobar que se guarda tal cual.
