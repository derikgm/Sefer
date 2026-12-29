//! API genérica de archivos del Vault para plugins instalados en runtime.
//!
//! Sustituye al crate `tauri-plugin-almacen`: los comandos viven en el núcleo,
//! están acotados a los Vaults registrados y aplican las mismas validaciones
//! de rutas relativas, ocultos y enlaces simbólicos.

use crate::AppState;
use serde::Serialize;
use std::fs;
use std::path::{Component, Path, PathBuf};
use tauri::{AppHandle, State};

/// Comprueba el permiso declarado por el plugin instalado que llama.
/// `None` indica un plugin integrado en el binario (confianza del host).
fn check_permission(
    app: &AppHandle,
    plugin_id: &Option<String>,
    permission: &str,
) -> Result<(), String> {
    match plugin_id {
        Some(id) => crate::plugins_host::check_plugin_permission(app, id, permission),
        None => Ok(()),
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultFsEntry {
    pub name: String,
    /// Ruta relativa al Vault, siempre con separador `/`.
    pub relative_path: String,
    /// `folder`, `markdown`, `canvas` u `other`.
    pub kind: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct VaultFsListing {
    pub entries: Vec<VaultFsEntry>,
}

fn ensure_registered_vault(
    state: &State<'_, AppState>,
    vault_path: &str,
) -> Result<PathBuf, String> {
    let requested = fs::canonicalize(vault_path)
        .map_err(|e| format!("El Vault no existe o no es accesible ({vault_path}): {e}"))?;
    let vaults = state.vaults.lock().map_err(|e| e.to_string())?;
    if !vaults.iter().any(|v| {
        fs::canonicalize(&v.path)
            .map(|p| p == requested)
            .unwrap_or(false)
    }) {
        return Err("El Vault no está registrado en Sefer.".into());
    }
    if !requested.is_dir() {
        return Err("El Vault no es una carpeta.".into());
    }
    Ok(requested)
}

fn normalize_relative(relative_path: &str) -> Result<PathBuf, String> {
    let rel = Path::new(relative_path);
    if rel.is_absolute() {
        return Err("La ruta debe ser relativa al Vault.".into());
    }
    let mut clean = PathBuf::new();
    for component in rel.components() {
        match component {
            Component::Normal(part) => {
                let s = part.to_string_lossy();
                if s.starts_with('.') {
                    return Err(format!(
                        "No se permiten archivos o carpetas ocultos: «{s}»."
                    ));
                }
                clean.push(part);
            }
            Component::CurDir => {}
            _ => return Err("Ruta fuera del Vault no permitida.".into()),
        }
    }
    if clean.as_os_str().is_empty() {
        return Err("La ruta no puede estar vacía.".into());
    }
    Ok(clean)
}

fn ensure_existing_ancestor_in_root(root: &Path, target: &Path) -> Result<(), String> {
    let mut current = target;
    loop {
        if fs::symlink_metadata(current).is_ok() {
            let canonical = fs::canonicalize(current)
                .map_err(|e| format!("No se pudo resolver la ruta en el Vault: {e}"))?;
            if !canonical.starts_with(root) {
                return Err("La ruta apunta fuera del Vault.".into());
            }
            return Ok(());
        }
        match current.parent() {
            Some(parent) => current = parent,
            None => return Err("Ruta fuera del Vault no permitida.".into()),
        }
    }
}

fn reject_symlink(path: &Path) -> Result<(), String> {
    if let Ok(meta) = fs::symlink_metadata(path) {
        if meta.file_type().is_symlink() {
            return Err("No se permiten enlaces simbólicos dentro del Vault.".into());
        }
    }
    Ok(())
}

fn resolve_existing(root: &Path, relative_path: &str) -> Result<PathBuf, String> {
    let clean = normalize_relative(relative_path)?;
    let target = root.join(clean);
    ensure_existing_ancestor_in_root(root, &target)?;
    reject_symlink(&target)?;
    if !target.exists() {
        return Err(format!("No se encontró «{relative_path}» en el Vault."));
    }
    Ok(target)
}

fn check_extension(path: &Path, allowed: &[&str], label: &str) -> Result<(), String> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase())
        .unwrap_or_default();
    if allowed.contains(&ext.as_str()) {
        Ok(())
    } else {
        Err(format!(
            "Extensión no válida para {label}: «{}». Se esperaba {}.",
            path.to_string_lossy(),
            allowed.join(" o ")
        ))
    }
}

fn resolve_for_write(
    root: &Path,
    relative_path: &str,
    allowed: &[&str],
    label: &str,
) -> Result<PathBuf, String> {
    let clean = normalize_relative(relative_path)?;
    check_extension(&clean, allowed, label)?;
    let target = root.join(clean);
    ensure_existing_ancestor_in_root(root, &target)?;
    reject_symlink(&target)?;
    if target.is_dir() {
        return Err(format!(
            "«{relative_path}» es una carpeta, no un archivo {label}."
        ));
    }
    Ok(target)
}

#[tauri::command(async)]
pub fn vault_fs_read_markdown(
    state: State<'_, AppState>,
    app: AppHandle,
    vault_path: String,
    relative_path: String,
    plugin_id: Option<String>,
) -> Result<String, String> {
    check_permission(&app, &plugin_id, "vault.read")?;
    let root = ensure_registered_vault(&state, &vault_path)?;
    let path = resolve_for_write(&root, &relative_path, &["md", "txt"], "Markdown")?;
    fs::read_to_string(&path).map_err(|e| format!("No se pudo leer {relative_path}: {e}"))
}

#[tauri::command(async)]
pub fn vault_fs_save_markdown(
    state: State<'_, AppState>,
    app: AppHandle,
    vault_path: String,
    relative_path: String,
    content: String,
    plugin_id: Option<String>,
) -> Result<(), String> {
    check_permission(&app, &plugin_id, "vault.write")?;
    let root = ensure_registered_vault(&state, &vault_path)?;
    let path = resolve_for_write(&root, &relative_path, &["md", "txt"], "Markdown")?;
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("No se pudo crear la carpeta de {relative_path}: {e}"))?;
        }
    }
    let path_str = path.to_string_lossy().to_string();
    crate::mark_internal_write(&state.recent_writes, &path_str);
    fs::write(&path, &content).map_err(|e| format!("No se pudo guardar {relative_path}: {e}"))?;
    let _ = crate::reindex_note(&state, &path_str, &content);
    Ok(())
}

#[tauri::command(async)]
pub fn vault_fs_read_canvas(
    state: State<'_, AppState>,
    app: AppHandle,
    vault_path: String,
    relative_path: String,
    plugin_id: Option<String>,
) -> Result<serde_json::Value, String> {
    check_permission(&app, &plugin_id, "vault.read")?;
    let root = ensure_registered_vault(&state, &vault_path)?;
    let path = resolve_for_write(&root, &relative_path, &["canvas"], "Canvas")?;
    let raw =
        fs::read_to_string(&path).map_err(|e| format!("No se pudo leer {relative_path}: {e}"))?;
    serde_json::from_str(&raw)
        .map_err(|e| format!("El archivo {relative_path} no es un Canvas JSON válido: {e}"))
}

#[tauri::command(async)]
pub fn vault_fs_save_canvas(
    state: State<'_, AppState>,
    app: AppHandle,
    vault_path: String,
    relative_path: String,
    canvas: serde_json::Value,
    plugin_id: Option<String>,
) -> Result<(), String> {
    check_permission(&app, &plugin_id, "vault.write")?;
    let root = ensure_registered_vault(&state, &vault_path)?;
    let path = resolve_for_write(&root, &relative_path, &["canvas"], "Canvas")?;
    let obj = canvas
        .as_object()
        .ok_or_else(|| "El Canvas debe ser un objeto JSON.".to_string())?;
    if !obj.get("nodes").map(|v| v.is_array()).unwrap_or(false)
        || !obj.get("edges").map(|v| v.is_array()).unwrap_or(false)
    {
        return Err("El Canvas debe contener los arrays «nodes» y «edges».".into());
    }
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("No se pudo crear la carpeta de {relative_path}: {e}"))?;
        }
    }
    let pretty = serde_json::to_string_pretty(&canvas)
        .map_err(|e| format!("No se pudo serializar el Canvas: {e}"))?;
    crate::mark_internal_write(&state.recent_writes, &path.to_string_lossy());
    fs::write(&path, pretty).map_err(|e| format!("No se pudo guardar {relative_path}: {e}"))
}

#[tauri::command(async)]
pub fn vault_fs_create_folder(
    state: State<'_, AppState>,
    app: AppHandle,
    vault_path: String,
    relative_path: String,
    plugin_id: Option<String>,
) -> Result<(), String> {
    check_permission(&app, &plugin_id, "vault.write")?;
    let root = ensure_registered_vault(&state, &vault_path)?;
    let clean = normalize_relative(&relative_path)?;
    let target = root.join(clean);
    ensure_existing_ancestor_in_root(&root, &target)?;
    if fs::symlink_metadata(&target).is_ok() {
        return Err(format!("Ya existe «{relative_path}» en el Vault."));
    }
    crate::mark_internal_write(&state.recent_writes, &target.to_string_lossy());
    fs::create_dir_all(&target)
        .map_err(|e| format!("No se pudo crear la carpeta {relative_path}: {e}"))
}

#[tauri::command(async)]
pub fn vault_fs_rename_entry(
    state: State<'_, AppState>,
    app: AppHandle,
    vault_path: String,
    from_relative: String,
    to_relative: String,
    plugin_id: Option<String>,
) -> Result<(), String> {
    check_permission(&app, &plugin_id, "vault.write")?;
    let root = ensure_registered_vault(&state, &vault_path)?;
    let source = resolve_existing(&root, &from_relative)?;
    let dest_clean = normalize_relative(&to_relative)?;
    let dest = root.join(dest_clean);
    ensure_existing_ancestor_in_root(&root, &dest)?;
    if source == dest {
        return Ok(());
    }
    if source.is_dir() && dest.starts_with(&source) {
        return Err("No se puede mover una carpeta dentro de sí misma.".into());
    }
    if fs::symlink_metadata(&dest).is_ok() {
        return Err(format!("Ya existe «{to_relative}» en el Vault."));
    }
    crate::mark_internal_write(&state.recent_writes, &source.to_string_lossy());
    crate::mark_internal_write(&state.recent_writes, &dest.to_string_lossy());
    fs::rename(&source, &dest)
        .map_err(|e| format!("No se pudo mover «{from_relative}» a «{to_relative}»: {e}"))?;
    let source_str = source.to_string_lossy().to_string();
    let dest_str = dest.to_string_lossy().to_string();
    if source.is_dir() {
        crate::remove_from_index(&state, &source_str);
    } else {
        crate::rename_in_index(&state, &source_str, &dest_str);
    }
    Ok(())
}

#[tauri::command(async)]
pub fn vault_fs_delete_entry(
    state: State<'_, AppState>,
    app: AppHandle,
    vault_path: String,
    relative_path: String,
    plugin_id: Option<String>,
) -> Result<(), String> {
    check_permission(&app, &plugin_id, "vault.write")?;
    let root = ensure_registered_vault(&state, &vault_path)?;
    let target = resolve_existing(&root, &relative_path)?;
    let meta =
        fs::symlink_metadata(&target).map_err(|e| format!("No se pudo leer {relative_path}: {e}"))?;
    let result = if meta.is_dir() {
        fs::remove_dir_all(&target)
    } else {
        fs::remove_file(&target)
    };
    crate::mark_internal_write(&state.recent_writes, &target.to_string_lossy());
    result.map_err(|e| format!("No se pudo eliminar {relative_path}: {e}"))?;
    crate::remove_from_index(&state, &target.to_string_lossy());
    Ok(())
}

fn collect_entries(dir: &Path, rel_prefix: &str, entries: &mut Vec<VaultFsEntry>) {
    let Ok(read_dir) = fs::read_dir(dir) else {
        return;
    };
    for entry in read_dir.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_symlink() {
            continue;
        }
        let relative_path = if rel_prefix.is_empty() {
            name.clone()
        } else {
            format!("{rel_prefix}/{name}")
        };
        let path = entry.path();
        if file_type.is_dir() {
            entries.push(VaultFsEntry {
                name,
                relative_path: relative_path.clone(),
                kind: "folder".into(),
            });
            collect_entries(&path, &relative_path, entries);
        } else if file_type.is_file() {
            let ext = path
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.to_lowercase())
                .unwrap_or_default();
            let kind = match ext.as_str() {
                "md" | "txt" => "markdown",
                "canvas" => "canvas",
                _ => "other",
            };
            entries.push(VaultFsEntry {
                name,
                relative_path,
                kind: kind.into(),
            });
        }
    }
}

#[tauri::command(async)]
pub fn vault_fs_list(
    state: State<'_, AppState>,
    app: AppHandle,
    vault_path: String,
    plugin_id: Option<String>,
) -> Result<VaultFsListing, String> {
    check_permission(&app, &plugin_id, "vault.read")?;
    let root = ensure_registered_vault(&state, &vault_path)?;
    let mut entries = Vec::new();
    collect_entries(&root, "", &mut entries);
    Ok(VaultFsListing { entries })
}
