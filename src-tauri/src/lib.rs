mod plugins_host;
mod todos;
mod vault_fs;
use plugins_host::*;
use todos::*;
use vault_fs::*;

use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{Emitter, Manager};
use walkdir::WalkDir;

// ── Tipos ───────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Vault {
    pub id: String,
    pub name: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NoteCard {
    pub name: String,
    pub path: String,
    pub tags: Vec<String>,
    pub preview: String,
}

struct AppState {
    vaults: Mutex<Vec<Vault>>,
    db: Mutex<Connection>,
    watchers: Mutex<Vec<RecommendedWatcher>>,
    /// Rutas escritas por la propia app: el watcher ignora sus eventos para
    /// no reescanear el vault tras cada guardado.
    pub(crate) recent_writes: Arc<Mutex<HashMap<String, Instant>>>,
}

const RECENT_WRITE_TTL_MS: u64 = 1500;

pub(crate) fn mark_internal_write(writes: &Arc<Mutex<HashMap<String, Instant>>>, path: &str) {
    mark_internal_write_at(writes, path, Instant::now());
}

fn mark_internal_write_at(writes: &Arc<Mutex<HashMap<String, Instant>>>, path: &str, now: Instant) {
    if let Ok(mut map) = writes.lock() {
        prune_recent_writes(&mut map, now);
        map.insert(path.to_string(), now);
    }
}

fn prune_recent_writes(map: &mut HashMap<String, Instant>, now: Instant) {
    map.retain(|_, at| now.duration_since(*at) < Duration::from_millis(RECENT_WRITE_TTL_MS));
}

fn is_recent_internal_write(map: &HashMap<String, Instant>, path: &str, now: Instant) -> bool {
    map.get(path)
        .is_some_and(|at| now.duration_since(*at) < Duration::from_millis(RECENT_WRITE_TTL_MS))
}

// ── Fase 0: Comandos base ───────────────────────────────────────────────

#[derive(Serialize)]
struct HealthInfo {
    name: String,
    version: String,
    tauri_version: String,
}

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hola, {name}. El núcleo Rust de Sefer está operativo.")
}

#[tauri::command]
fn app_health(app: tauri::AppHandle) -> HealthInfo {
    let package = app.package_info();
    HealthInfo {
        name: package.name.clone(),
        version: package.version.to_string(),
        tauri_version: tauri::VERSION.to_string(),
    }
}

// ── Fase 1: Vaults y explorador ─────────────────────────────────────────

#[tauri::command(async)]
fn add_vault(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    path: String,
) -> Result<Vault, String> {
    let p = Path::new(&path);
    if !p.exists() || !p.is_dir() {
        return Err(format!(
            "La ruta no existe o no es un directorio: {}",
            path
        ));
    }

    // Si la carpeta ya está registrada, devolvemos el vault existente.
    {
        let vaults = state.vaults.lock().unwrap();
        if let Some(existing) = vaults.iter().find(|v| v.path == path) {
            return Ok(existing.clone());
        }
    }

    // El nombre del vault es el nombre de la carpeta.
    let name = p
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| "Vault".to_string());

    let vault = Vault {
        id: uuid::Uuid::new_v4().to_string(),
        name,
        path: path.clone(),
    };

    // Watcher recursivo: notifica al frontend de cambios externos.
    let watched_path = vault.path.clone();
    let app_handle = app.clone();
    let writes = Arc::clone(&state.recent_writes);
    let mut watcher = notify::recommended_watcher(move |res: Result<notify::Event, notify::Error>| {
        let Ok(event) = res else { return };
        if !event.paths.is_empty() {
            if let Ok(mut map) = writes.lock() {
                let now = Instant::now();
                prune_recent_writes(&mut map, now);
                let all_internal = event.paths.iter().all(|p| {
                    is_recent_internal_write(&map, &p.to_string_lossy().to_string(), now)
                });
                if all_internal {
                    return;
                }
            }
        }
        let _ = app_handle.emit("vault-changed", &watched_path);
    })
    .map_err(|e| format!("No se pudo crear el watcher: {e}"))?;

    watcher
        .watch(p, RecursiveMode::Recursive)
        .map_err(|e| format!("No se pudo observar el vault: {e}"))?;

    state.vaults.lock().unwrap().push(vault.clone());
    state.watchers.lock().unwrap().push(watcher);
    Ok(vault)
}

#[tauri::command]
fn list_vaults(state: tauri::State<'_, AppState>) -> Vec<Vault> {
    state.vaults.lock().unwrap().clone()
}

#[tauri::command(async)]
fn scan_vault(path: String) -> Result<Vec<FileEntry>, String> {
    let dir = Path::new(&path);
    if !dir.exists() {
        return Err("Ruta no encontrada".into());
    }
    let mut entries = Vec::new();
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let p = entry.path();
        entries.push(FileEntry {
            name: p
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .to_string(),
            path: p.to_string_lossy().to_string(),
            is_dir: p.is_dir(),
        });
    }
    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(entries)
}

// ── Fase 2: Notas básicas ───────────────────────────────────────────────

#[tauri::command(async)]
fn read_note(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| format!("Error leyendo {}: {}", path, e))
}

/// Actualiza el índice SQLite de una sola nota tras guardarla, sin recorrer
/// todo el vault en el hilo principal.
pub(crate) fn reindex_note(
    state: &AppState,
    path: &str,
    content: &str,
) -> Result<(), String> {
    let ext = Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("");
    if ext != "md" && ext != "txt" {
        return Ok(());
    }
    let name = Path::new(path)
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .to_string();
    let tags = if ext == "md" {
        extract_tags_from_frontmatter(content)
    } else {
        Vec::new()
    };
    let trimmed = content.trim_start();
    let body = if trimmed.starts_with("---") {
        if let Some(end) = trimmed[3..].find("\n---") {
            trimmed[end + 7..].trim_start()
        } else {
            trimmed
        }
    } else {
        trimmed
    };
    let preview: String = body.chars().take(120).collect();
    let preview = preview.replace('\n', " ");

    let conn = state.db.lock().map_err(|_| "Índice bloqueado".to_string())?;
    let vault_path: Option<String> = conn
        .query_row(
            "SELECT vault_path FROM notes WHERE path = ?1",
            params![path],
            |row| row.get(0),
        )
        .ok();
    let vault_path = match vault_path {
        Some(v) => v,
        None => return Ok(()),
    };
    let tx = conn
        .unchecked_transaction()
        .map_err(|e| format!("Error iniciando transacción: {e}"))?;
    tx.execute("DELETE FROM note_tags WHERE note_path = ?1", params![path])
        .map_err(|e| e.to_string())?;
    tx.execute(
        "INSERT OR REPLACE INTO notes (path, vault_path, name, preview, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![
            path,
            vault_path,
            name,
            preview,
            chrono::Utc::now().timestamp()
        ],
    )
    .map_err(|e| e.to_string())?;
    {
        let mut insert_tag = tx
            .prepare_cached("INSERT OR IGNORE INTO note_tags (note_path, tag) VALUES (?1, ?2)")
            .map_err(|e| e.to_string())?;
        for tag in &tags {
            insert_tag
                .execute(params![path, tag])
                .map_err(|e| e.to_string())?;
        }
    }
    tx.commit().map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn save_note(
    state: tauri::State<'_, AppState>,
    path: String,
    content: String,
) -> Result<(), String> {
    mark_internal_write(&state.recent_writes, &path);
    fs::write(&path, &content).map_err(|e| format!("Error guardando {}: {}", path, e))?;
    // El índice puede no contener aún la nota (p. ej. recién creada); no es
    // un error de guardado si no hay fila que actualizar.
    let _ = reindex_note(&state, &path, &content);
    Ok(())
}

/// Elimina del índice SQLite una nota (o una carpeta entera) sin recorrer el
/// vault. Las etiquetas se borran en cascada.
pub(crate) fn remove_from_index(state: &AppState, path: &str) {
    let Ok(conn) = state.db.lock() else { return };
    let prefix = format!("{}/%", path.trim_end_matches(['/', '\\']));
    let _ = conn.execute(
        "DELETE FROM notes WHERE path = ?1 OR path LIKE ?2",
        params![path, prefix],
    );
}

/// Mueve en el índice SQLite una nota renombrada.
pub(crate) fn rename_in_index(state: &AppState, old_path: &str, new_path: &str) {
    let Ok(conn) = state.db.lock() else { return };
    let name = Path::new(new_path)
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .to_string();
    let Ok(tx) = conn.unchecked_transaction() else { return };
    // Las FK note_tags -> notes impiden actualizar el path en dos pasos;
    // diferimos la comprobación hasta el commit, cuando ambos quedan coherentes.
    let _ = tx.execute_batch("PRAGMA defer_foreign_keys = ON;");
    let _ = tx.execute(
        "UPDATE notes SET path = ?1, name = ?2 WHERE path = ?3",
        params![new_path, name, old_path],
    );
    let _ = tx.execute(
        "UPDATE note_tags SET note_path = ?1 WHERE note_path = ?2",
        params![new_path, old_path],
    );
    let _ = tx.commit();
}

#[tauri::command(async)]
fn create_note(
    state: tauri::State<'_, AppState>,
    path: String,
) -> Result<(), String> {
    if Path::new(&path).exists() {
        return Err("El archivo ya existe".into());
    }
    mark_internal_write(&state.recent_writes, &path);
    fs::write(&path, "").map_err(|e| format!("Error creando {}: {}", path, e))
}

#[tauri::command(async)]
fn delete_note(
    state: tauri::State<'_, AppState>,
    path: String,
) -> Result<(), String> {
    mark_internal_write(&state.recent_writes, &path);
    fs::remove_file(&path).map_err(|e| format!("Error borrando {}: {}", path, e))?;
    remove_from_index(&state, &path);
    Ok(())
}

#[tauri::command(async)]
fn rename_note(
    state: tauri::State<'_, AppState>,
    old_path: String,
    new_path: String,
) -> Result<(), String> {
    mark_internal_write(&state.recent_writes, &old_path);
    mark_internal_write(&state.recent_writes, &new_path);
    fs::rename(&old_path, &new_path).map_err(|e| format!("Error renombrando: {}", e))?;
    rename_in_index(&state, &old_path, &new_path);
    Ok(())
}

// ── Fase 3: Tags y cuadrículas ──────────────────────────────────────────

/// Extrae tags del frontmatter YAML de un archivo .md.
fn extract_tags_from_frontmatter(content: &str) -> Vec<String> {
    let trimmed = content.trim_start();
    if !trimmed.starts_with("---") {
        return Vec::new();
    }
    let after_first = &trimmed[3..];
    if let Some(end_idx) = after_first.find("\n---") {
        let yaml_str = &after_first[..end_idx];
        if let Ok(yaml) = serde_yaml::from_str::<serde_yaml::Value>(yaml_str) {
            if let Some(tags) = yaml.get("tags") {
                let mut result = Vec::new();
                match tags {
                    serde_yaml::Value::Sequence(seq) => {
                        for v in seq {
                            if let Some(s) = v.as_str() {
                                result.push(s.trim().trim_start_matches('#').to_lowercase());
                            }
                        }
                    }
                    serde_yaml::Value::String(s) => {
                        for t in s.split(',') {
                            let t = t.trim().trim_start_matches('#').to_lowercase();
                            if !t.is_empty() {
                                result.push(t);
                            }
                        }
                    }
                    _ => {}
                }
                result.retain(|t| !t.is_empty());
                result.sort();
                result.dedup();
                return result;
            }
        }
    }
    Vec::new()
}

fn init_db(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "PRAGMA foreign_keys = ON;
         CREATE TABLE IF NOT EXISTS notes (
             path TEXT PRIMARY KEY,
             vault_path TEXT NOT NULL,
             name TEXT NOT NULL,
             preview TEXT NOT NULL DEFAULT '',
             updated_at INTEGER NOT NULL
         );
         CREATE TABLE IF NOT EXISTS note_tags (
             note_path TEXT NOT NULL,
             tag TEXT NOT NULL,
             PRIMARY KEY (note_path, tag),
             FOREIGN KEY (note_path) REFERENCES notes(path) ON DELETE CASCADE
         );
         CREATE INDEX IF NOT EXISTS idx_notes_vault ON notes(vault_path);
         CREATE INDEX IF NOT EXISTS idx_note_tags_tag ON note_tags(tag);",
    )
    .map_err(|e| format!("Error inicializando base de datos: {e}"))
}

/// Escanea recursivamente un vault, devuelve las notas con tags y
/// actualiza el índice SQLite (tablas notes y note_tags).
#[tauri::command(async)]
fn get_notes_with_tags(
    state: tauri::State<'_, AppState>,
    vault_path: String,
) -> Result<Vec<NoteCard>, String> {
    let root = Path::new(&vault_path);
    if !root.exists() {
        return Err("Vault no encontrado".into());
    }

    let mut notes: Vec<NoteCard> = Vec::new();

    for entry in WalkDir::new(root)
        .follow_links(true)
        .into_iter()
        .filter_map(|e| e.ok())
    {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("");
        if ext != "md" && ext != "txt" {
            continue;
        }

        let content = match fs::read_to_string(path) {
            Ok(c) => c,
            Err(_) => continue,
        };

        let tags = if ext == "md" {
            extract_tags_from_frontmatter(&content)
        } else {
            Vec::new()
        };

        let body = if content.trim_start().starts_with("---") {
            let trimmed = content.trim_start();
            if let Some(end) = trimmed[3..].find("\n---") {
                trimmed[end + 7..].trim_start()
            } else {
                trimmed
            }
        } else {
            content.trim_start()
        };
        let preview: String = body.chars().take(120).collect();
        let name = path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .to_string();

        notes.push(NoteCard {
            name,
            path: path.to_string_lossy().to_string(),
            tags,
            preview: preview.replace('\n', " "),
        });
    }

    notes.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));

    // Actualizar índice SQLite.
    let conn = state.db.lock().unwrap();
    let tx = conn
        .unchecked_transaction()
        .map_err(|e| format!("Error iniciando transacción: {e}"))?;
    tx.execute("DELETE FROM notes WHERE vault_path = ?1", params![vault_path])
        .map_err(|e| format!("Error limpiando índice: {e}"))?;

    let now = chrono::Utc::now().timestamp();
    {
        let mut insert_note = tx
            .prepare_cached(
                "INSERT OR REPLACE INTO notes (path, vault_path, name, preview, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
            )
            .map_err(|e| e.to_string())?;
        let mut insert_tag = tx
            .prepare_cached(
                "INSERT OR IGNORE INTO note_tags (note_path, tag) VALUES (?1, ?2)",
            )
            .map_err(|e| e.to_string())?;

        for note in &notes {
            insert_note
                .execute(params![note.path, vault_path, note.name, note.preview, now])
                .map_err(|e| e.to_string())?;
            for tag in &note.tags {
                insert_tag
                    .execute(params![note.path, tag])
                    .map_err(|e| e.to_string())?;
            }
        }
    }
    tx.commit().map_err(|e| e.to_string())?;

    Ok(notes)
}

fn parse_external_url(raw: &str) -> Result<url::Url, String> {
    let parsed = url::Url::parse(raw).map_err(|e| format!("URL inválida: {e}"))?;
    match parsed.scheme() {
        "http" | "https" | "mailto" => Ok(parsed),
        _ => Err("Solo se permiten enlaces http/https/mailto".into()),
    }
}

/// Abre un enlace externo en el navegador del sistema (solo http, https o mailto).
#[tauri::command(async)]
fn open_external_url(url: String) -> Result<(), String> {
    let parsed = parse_external_url(&url)?;
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(parsed.as_str())
            .spawn()
            .map_err(|e| format!("No se pudo abrir el enlace: {e}"))?;
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(parsed.as_str())
            .spawn()
            .map_err(|e| format!("No se pudo abrir el enlace: {e}"))?;
        return Ok(());
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "", parsed.as_str()])
            .spawn()
            .map_err(|e| format!("No se pudo abrir el enlace: {e}"))?;
        return Ok(());
    }
    #[allow(unreachable_code)]
    Err("Plataforma no soportada".into())
}

/// Devuelve todos los tags únicos del vault desde el índice SQLite.
#[tauri::command(async)]
fn get_all_tags(
    state: tauri::State<'_, AppState>,
    vault_path: String,
) -> Result<Vec<String>, String> {
    let conn = state.db.lock().unwrap();
    let mut stmt = conn
        .prepare(
            "SELECT DISTINCT t.tag FROM note_tags t
             JOIN notes n ON n.path = t.note_path
             WHERE n.vault_path = ?1
             ORDER BY t.tag",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![vault_path], |row| row.get::<_, String>(0))
        .map_err(|e| e.to_string())?;
    let mut tags = Vec::new();
    for row in rows {
        tags.push(row.map_err(|e| e.to_string())?);
    }
    Ok(tags)
}

// ── Entry point ─────────────────────────────────────────────────────────

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("No se pudo obtener app_data_dir: {e}"))?;
            fs::create_dir_all(&data_dir)
                .map_err(|e| format!("No se pudo crear app_data_dir: {e}"))?;
            let conn = Connection::open(data_dir.join("sefer.db"))
                .map_err(|e| format!("No se pudo abrir SQLite: {e}"))?;
            init_db(&conn)?;
            init_todo_schema(&conn)?;
            app.manage(AppState {
                vaults: Mutex::new(Vec::new()),
                db: Mutex::new(conn),
                watchers: Mutex::new(Vec::new()),
                recent_writes: Arc::new(Mutex::new(HashMap::new())),
            });
            start_reminder_loop(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            greet,
            app_health,
            add_vault,
            list_vaults,
            scan_vault,
            read_note,
            save_note,
            create_note,
            delete_note,
            rename_note,
            get_notes_with_tags,
            get_all_tags,
            open_external_url,
            list_todo_lists,
            create_todo_list,
            update_todo_list,
            delete_todo_list,
            list_todos,
            create_todo,
            update_todo,
            delete_todo,
            set_todo_done,
            schedule_reminder,
            cancel_reminder,
            list_reminders,
            list_due_reminders,
            scheduler_info,
            export_ics,
            import_ics,
            vault_fs_list,
            vault_fs_read_markdown,
            vault_fs_save_markdown,
            vault_fs_read_canvas,
            vault_fs_save_canvas,
            vault_fs_create_folder,
            vault_fs_rename_entry,
            vault_fs_delete_entry,
            list_installed_plugins,
            inspect_plugin_folder,
            read_plugin_asset,
            read_plugin_asset_base64,
            install_plugin_from_folder,
            uninstall_plugin,
            set_plugin_enabled,
        ])
        .run(tauri::generate_context!())
        .expect("error mientras se ejecutaba la aplicación Sefer");
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;
    use std::sync::{Arc, Mutex};

    fn test_state() -> AppState {
        let conn = Connection::open_in_memory().expect("db");
        init_db(&conn).expect("schema");
        AppState {
            vaults: Mutex::new(Vec::new()),
            db: Mutex::new(conn),
            watchers: Mutex::new(Vec::new()),
            recent_writes: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    fn insert_note(state: &AppState, path: &str, vault: &str, name: &str, content: &str) {
        let conn = state.db.lock().unwrap();
        let tags = extract_tags_from_frontmatter(content);
        let preview = content.replace('\n', " ");
        conn.execute(
            "INSERT INTO notes (path, vault_path, name, preview, updated_at) VALUES (?1, ?2, ?3, ?4, 0)",
            params![path, vault, name, preview],
        )
        .unwrap();
        for tag in tags {
            conn.execute(
                "INSERT OR IGNORE INTO note_tags (note_path, tag) VALUES (?1, ?2)",
                params![path, tag],
            )
            .unwrap();
        }
    }

    #[test]
    fn reindex_note_updates_only_existing_row() {
        let state = test_state();
        insert_note(&state, "/v/a.md", "/v", "a.md", "---\ntags: [old]\n---\nold body");
        reindex_note(&state, "/v/a.md", "---\ntags: [nuevo]\n---\nnuevo cuerpo").unwrap();
        let conn = state.db.lock().unwrap();
        let preview: String = conn
            .query_row("SELECT preview FROM notes WHERE path=?1", params!["/v/a.md"], |r| r.get(0))
            .unwrap();
        assert!(preview.contains("nuevo cuerpo"));
        let tags: Vec<String> = conn
            .prepare("SELECT tag FROM note_tags WHERE note_path=?1 ORDER BY tag")
            .unwrap()
            .query_map(params!["/v/a.md"], |r| r.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(tags, vec!["nuevo"]);
    }

    #[test]
    fn reindex_note_ignores_unknown_path() {
        let state = test_state();
        reindex_note(&state, "/v/nope.md", "hola").unwrap();
        let conn = state.db.lock().unwrap();
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM notes", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 0);
    }

    #[test]
    fn rename_in_index_updates_note_and_tags() {
        let state = test_state();
        insert_note(&state, "/v/a.md", "/v", "a.md", "---\ntags: [x]\n---\nbody");
        rename_in_index(&state, "/v/a.md", "/v/b.md");
        let conn = state.db.lock().unwrap();
        let (path, name): (String, String) = conn
            .query_row("SELECT path,name FROM notes", [], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap();
        assert_eq!(path, "/v/b.md");
        assert_eq!(name, "b.md");
        let tag_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM note_tags WHERE note_path=?1", params!["/v/b.md"], |r| r.get(0))
            .unwrap();
        assert_eq!(tag_count, 1);
    }

    #[test]
    fn remove_from_index_removes_note_and_cascades_tags() {
        let state = test_state();
        insert_note(&state, "/v/a.md", "/v", "a.md", "---\ntags: [x]\n---\nbody");
        remove_from_index(&state, "/v/a.md");
        let conn = state.db.lock().unwrap();
        let notes: i64 = conn.query_row("SELECT COUNT(*) FROM notes", [], |r| r.get(0)).unwrap();
        let tags: i64 = conn.query_row("SELECT COUNT(*) FROM note_tags", [], |r| r.get(0)).unwrap();
        assert_eq!(notes, 0);
        assert_eq!(tags, 0);
    }

    #[test]
    fn recent_write_expires_after_ttl() {
        let mut map: HashMap<String, Instant> = HashMap::new();
        let now = Instant::now();
        map.insert("/v/a.md".to_string(), now - Duration::from_millis(2000));
        prune_recent_writes(&mut map, now);
        assert!(!is_recent_internal_write(&map, "/v/a.md", now));

        let mut map2 = HashMap::new();
        map2.insert("/v/a.md".to_string(), now - Duration::from_millis(200));
        prune_recent_writes(&mut map2, now);
        assert!(is_recent_internal_write(&map2, "/v/a.md", now));
    }

    #[test]
    fn external_url_allows_http_https_and_mailto() {
        assert!(parse_external_url("https://example.com/a?x=1").is_ok());
        assert!(parse_external_url("http://localhost:1420/").is_ok());
        assert!(parse_external_url("mailto:hola@example.com").is_ok());
        assert!(parse_external_url("HTTPS://EXAMPLE.COM").is_ok());
    }

    #[test]
    fn external_url_rejects_dangerous_or_invalid_urls() {
        for raw in [
            "javascript:alert(1)",
            "data:text/html,<script>alert(1)</script>",
            "file:///etc/passwd",
            "ftp://example.com/archivo",
            "smb://servidor/recurso",
            "nota.md",
            "",
        ] {
            assert!(parse_external_url(raw).is_err(), "debería rechazar: {raw}");
        }
    }
}
