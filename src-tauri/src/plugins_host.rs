//! Host de plugins instalados en tiempo de ejecución.
//!
//! Los plugins viven en `<app_data_dir>/plugins/<id>/` con un `plugin.json`,
//! un bundle JS (`index.js`) y opcionalmente `style.css` y otros assets. El
//! núcleo valida el manifiesto (incluida `minAppVersion`), gestiona el estado
//! activado/desactivado, comprueba la integridad de los archivos instalados,
//! verifica permisos y sirve los assets al frontend sin exponer rutas arbitrarias.

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use semver::Version;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

const MAX_PLUGIN_BYTES: u64 = 20 * 1024 * 1024;
const SUPPORTED_API_VERSION: u32 = 1;
const STATE_FILE: &str = "plugins_state.json";
const INTEGRITY_FILE: &str = ".integrity.json";
const BACKUPS_DIR: &str = ".backups";
const MAX_BACKUPS: usize = 3;

/// Resultado de validar una carpeta de plugin antes de instalarla.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginInspection {
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: Option<String>,
    pub api_version: u32,
    pub min_app_version: Option<String>,
    pub permissions: Vec<String>,
    pub i18n: BTreeMap<String, PluginTranslations>,
    /// Versión instalada previamente, si se va a reemplazar.
    pub installed_version: Option<String>,
}

/// Traducciones que un plugin aporta para sus metadatos y textos propios.
/// En el manifiesto: `"i18n": { "es": { "name": "…", "tab.label": "…" } }`.
#[derive(Debug, Clone, Deserialize, Serialize, Default)]
pub struct PluginTranslations {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(flatten)]
    pub strings: HashMap<String, String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PluginManifest {
    id: String,
    name: String,
    #[serde(default = "default_version")]
    version: String,
    #[serde(default)]
    description: Option<String>,
    #[serde(default = "default_api_version")]
    api_version: u32,
    #[serde(default = "default_entry")]
    entry: String,
    #[serde(default)]
    style: Option<String>,
    #[serde(default)]
    min_app_version: Option<String>,
    #[serde(default)]
    permissions: Vec<String>,
    #[serde(default)]
    i18n: BTreeMap<String, PluginTranslations>,
}

fn default_version() -> String {
    "0.0.0".into()
}

fn default_api_version() -> u32 {
    SUPPORTED_API_VERSION
}

fn default_entry() -> String {
    "index.js".into()
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledPluginInfo {
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: Option<String>,
    pub api_version: u32,
    pub min_app_version: Option<String>,
    pub permissions: Vec<String>,
    pub i18n: BTreeMap<String, PluginTranslations>,
    pub enabled: bool,
    pub entry: String,
    pub style: Option<String>,
    /// `false` si los archivos instalados no coinciden con el hash de instalación.
    pub integrity_ok: bool,
    /// Huella SHA-256 de los archivos del plugin (útil para diagnosticar).
    pub integrity_hash: Option<String>,
}

fn plugins_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("No se pudo obtener app_data_dir: {e}"))?
        .join("plugins");
    fs::create_dir_all(&dir)
        .map_err(|e| format!("No se pudo crear la carpeta de plugins: {e}"))?;
    Ok(dir)
}

fn app_version(app: &AppHandle) -> Result<Version, String> {
    let v = &app.package_info().version;
    Ok(Version::new(v.major, v.minor, v.patch))
}

fn valid_id(id: &str) -> Result<(), String> {
    if id.is_empty() || id.len() > 64 {
        return Err("El id del plugin está vacío o es demasiado largo.".into());
    }
    let valid = id
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.')
        && !id.starts_with('.')
        && !id.contains("..");
    if !valid {
        return Err(format!(
            "Id de plugin no válido «{id}»: usa letras, números, guiones y puntos sin «..»."
        ));
    }
    Ok(())
}

/// Resuelve un archivo declarado en el manifiesto o un asset del plugin,
/// garantizando que sea relativo y que no salga de su carpeta.
fn resolve_asset(plugin_dir: &Path, relative: &str) -> Result<PathBuf, String> {
    let rel = Path::new(relative);
    if rel.is_absolute() {
        return Err("Las rutas de assets deben ser relativas al plugin.".into());
    }
    let mut clean = PathBuf::new();
    for component in rel.components() {
        match component {
            Component::Normal(part) => {
                let s = part.to_string_lossy();
                if s.starts_with('.') {
                    return Err(format!("Asset oculto no permitido: «{s}»."));
                }
                clean.push(part);
            }
            Component::CurDir => {}
            _ => return Err("Ruta de asset fuera del plugin no permitida.".into()),
        }
    }
    let root = fs::canonicalize(plugin_dir)
        .map_err(|e| format!("No se pudo resolver la carpeta del plugin: {e}"))?;
    let target = root.join(clean);
    let parent = target
        .parent()
        .ok_or_else(|| "Ruta de asset no válida.".to_string())?;
    let canonical_parent = fs::canonicalize(parent)
        .map_err(|e| format!("No se pudo resolver la carpeta del asset: {e}"))?;
    if !canonical_parent.starts_with(&root) {
        return Err("El asset apunta fuera de la carpeta del plugin.".into());
    }
    if !target.is_file() {
        return Err(format!("No se encontró el asset «{relative}»."));
    }
    Ok(target)
}

fn load_manifest(plugin_dir: &Path, current_version: &Version) -> Result<PluginManifest, String> {
    let raw = fs::read_to_string(plugin_dir.join("plugin.json"))
        .map_err(|e| format!("No se pudo leer plugin.json: {e}"))?;
    let manifest: PluginManifest = serde_json::from_str(&raw)
        .map_err(|e| format!("plugin.json no válido: {e}"))?;
    valid_id(&manifest.id)?;
    if manifest.name.trim().is_empty() {
        return Err("El manifiesto debe incluir un nombre.".into());
    }
    if manifest.api_version != SUPPORTED_API_VERSION {
        return Err(format!(
            "apiVersion {}: esta versión de Sefer soporta apiVersion {}.",
            manifest.api_version, SUPPORTED_API_VERSION
        ));
    }
    if let Some(min) = &manifest.min_app_version {
        let required = Version::parse(min)
            .map_err(|e| format!("minAppVersion «{min}» no es semántica válida: {e}"))?;
        if *current_version < required {
            return Err(format!(
                "El plugin «{}» requiere Sefer >= {min} (instalada: {current_version}).",
                manifest.id
            ));
        }
    }
    resolve_asset(plugin_dir, &manifest.entry)?;
    if let Some(style) = &manifest.style {
        resolve_asset(plugin_dir, style)?;
    }
    Ok(manifest)
}

fn read_json_map<T: for<'de> Deserialize<'de>>(
    app: &AppHandle,
    file: &str,
) -> HashMap<String, T> {
    match plugins_dir(app) {
        Ok(dir) => fs::read_to_string(dir.join(file))
            .ok()
            .and_then(|raw| serde_json::from_str(&raw).ok())
            .unwrap_or_default(),
        Err(_) => HashMap::new(),
    }
}

fn write_json_map<T: Serialize>(
    app: &AppHandle,
    file: &str,
    map: &HashMap<String, T>,
) -> Result<(), String> {
    let path = plugins_dir(app)?.join(file);
    let raw = serde_json::to_string_pretty(map)
        .map_err(|e| format!("No se pudo serializar {file}: {e}"))?;
    fs::write(path, raw).map_err(|e| format!("No se pudo guardar {file}: {e}"))
}

fn read_state(app: &AppHandle) -> HashMap<String, bool> {
    read_json_map(app, STATE_FILE)
}

fn write_state(app: &AppHandle, state: &HashMap<String, bool>) -> Result<(), String> {
    write_json_map(app, STATE_FILE, state)
}

fn read_integrity(app: &AppHandle) -> HashMap<String, String> {
    read_json_map(app, INTEGRITY_FILE)
}

fn write_integrity(app: &AppHandle, integrity: &HashMap<String, String>) -> Result<(), String> {
    write_json_map(app, INTEGRITY_FILE, integrity)
}

/// Recorre los archivos que forman un plugin (excluye ocultos, `rust/` y symlinks).
fn collect_files(
    dir: &Path,
    prefix: &str,
    files: &mut Vec<(String, PathBuf)>,
) -> Result<(), String> {
    let entries = fs::read_dir(dir)
        .map_err(|e| format!("No se pudo leer la carpeta del plugin: {e}"))?;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || name == "rust" {
            continue;
        }
        let path = entry.path();
        let meta = fs::symlink_metadata(&path)
            .map_err(|e| format!("No se pudo inspeccionar «{name}»: {e}"))?;
        if meta.file_type().is_symlink() {
            continue;
        }
        let rel = if prefix.is_empty() {
            name.clone()
        } else {
            format!("{prefix}/{name}")
        };
        if meta.is_dir() {
            collect_files(&path, &rel, files)?;
        } else if meta.is_file() {
            files.push((rel, path));
        }
    }
    Ok(())
}

/// Huella determinista de todos los archivos del plugin instalado.
fn compute_integrity(plugin_dir: &Path) -> Result<String, String> {
    let mut files = Vec::new();
    collect_files(plugin_dir, "", &mut files)?;
    files.sort_by(|a, b| a.0.cmp(&b.0));
    let mut hasher = Sha256::new();
    for (rel, path) in files {
        let bytes = fs::read(&path)
            .map_err(|e| format!("No se pudo leer «{rel}» para verificar integridad: {e}"))?;
        hasher.update((rel.len() as u64).to_le_bytes());
        hasher.update(rel.as_bytes());
        hasher.update((bytes.len() as u64).to_le_bytes());
        hasher.update(&bytes);
    }
    Ok(hex::encode(hasher.finalize()))
}

/// Compara la huella actual con la registrada al instalar. Si no hay huella
/// previa (plugin de una versión anterior), la adopta.
fn verify_integrity(app: &AppHandle, id: &str, plugin_dir: &Path) -> Result<(bool, String), String> {
    let current = compute_integrity(plugin_dir)?;
    let mut integrity = read_integrity(app);
    match integrity.get(id).cloned() {
        Some(expected) => Ok((expected == current, current)),
        None => {
            integrity.insert(id.to_string(), current.clone());
            write_integrity(app, &integrity)?;
            Ok((true, current))
        }
    }
}

fn info_from_manifest(
    manifest: PluginManifest,
    state: &HashMap<String, bool>,
    integrity_ok: bool,
    integrity_hash: String,
) -> InstalledPluginInfo {
    let enabled = *state.get(&manifest.id).unwrap_or(&true);
    InstalledPluginInfo {
        id: manifest.id,
        name: manifest.name,
        version: manifest.version,
        description: manifest.description,
        api_version: manifest.api_version,
        min_app_version: manifest.min_app_version,
        permissions: manifest.permissions,
        i18n: manifest.i18n,
        enabled,
        entry: manifest.entry,
        style: manifest.style,
        integrity_ok,
        integrity_hash: Some(integrity_hash),
    }
}

fn info_for_installed_dir(
    app: &AppHandle,
    id: &str,
    current_version: &Version,
    state: &HashMap<String, bool>,
) -> Option<InstalledPluginInfo> {
    let dir = plugins_dir(app).ok()?.join(id);
    let manifest = match load_manifest(&dir, current_version) {
        Ok(manifest) if manifest.id == id => manifest,
        Ok(_) => return None,
        Err(err) => {
            eprintln!("[sefer-plugins] Plugin «{id}» ignorado: {err}");
            return None;
        }
    };
    let (integrity_ok, hash) = match verify_integrity(app, id, &dir) {
        Ok(pair) => pair,
        Err(err) => {
            eprintln!("[sefer-plugins] No se pudo verificar «{id}»: {err}");
            (false, String::new())
        }
    };
    Some(info_from_manifest(
        manifest,
        state,
        integrity_ok,
        hash,
    ))
}

/// Valida un manifiesto desde una carpeta sin instalarlo (para confirmar
/// reemplazos y mostrar errores antes de copiar).
#[tauri::command]
pub fn inspect_plugin_folder(app: AppHandle, path: String) -> Result<PluginInspection, String> {
    let source = fs::canonicalize(&path)
        .map_err(|e| format!("La carpeta del plugin no existe ({path}): {e}"))?;
    if !source.is_dir() {
        return Err("La ruta seleccionada no es una carpeta.".into());
    }
    let current = app_version(&app)?;
    let manifest = load_manifest(&source, &current)?;
    let dest = plugins_dir(&app)?.join(&manifest.id);
    let installed_version = if dest.is_dir() {
        fs::read_to_string(dest.join("plugin.json"))
            .ok()
            .and_then(|raw| serde_json::from_str::<PluginManifest>(&raw).ok())
            .map(|m| m.version)
    } else {
        None
    };
    Ok(PluginInspection {
        id: manifest.id,
        name: manifest.name,
        version: manifest.version,
        description: manifest.description,
        api_version: manifest.api_version,
        min_app_version: manifest.min_app_version,
        permissions: manifest.permissions,
        i18n: manifest.i18n,
        installed_version,
    })
}

/// Lista los plugins instalados en `<app_data_dir>/plugins/`. Los plugins con
/// integridad comprometida se devuelven con `integrityOk: false` para que el
/// frontend muestre el aviso en lugar de cargarlos.
#[tauri::command]
pub fn list_installed_plugins(app: AppHandle) -> Result<Vec<InstalledPluginInfo>, String> {
    let dir = plugins_dir(&app)?;
    let current = app_version(&app)?;
    let state = read_state(&app);
    let mut result = Vec::new();
    for entry in fs::read_dir(&dir)
        .map_err(|e| format!("No se pudo leer la carpeta de plugins: {e}"))?
        .flatten()
    {
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || name == STATE_FILE || !entry.path().is_dir() {
            continue;
        }
        if valid_id(&name).is_err() {
            continue;
        }
        if let Some(info) = info_for_installed_dir(&app, &name, &current, &state) {
            result.push(info);
        }
    }
    result.sort_by(|a, b| a.id.cmp(&b.id));
    Ok(result)
}

/// Devuelve el contenido de un asset (`entry`, `style` o ruta relativa propia).
#[tauri::command]
pub fn read_plugin_asset(
    app: AppHandle,
    id: String,
    asset: String,
) -> Result<String, String> {
    valid_id(&id)?;
    let plugin_dir = plugins_dir(&app)?.join(&id);
    if !plugin_dir.is_dir() {
        return Err(format!("El plugin «{id}» no está instalado."));
    }
    let (ok, _) = verify_integrity(&app, &id, &plugin_dir)?;
    if !ok {
        return Err(format!(
            "El plugin «{id}» no pasó la verificación de integridad; reinstálalo."
        ));
    }
    let manifest = load_manifest(&plugin_dir, &app_version(&app)?)?;
    let relative = match asset.as_str() {
        "entry" => manifest.entry,
        "style" => manifest
            .style
            .ok_or_else(|| "El plugin no declara hoja de estilos.".to_string())?,
        other => other.to_string(),
    };
    let path = resolve_asset(&plugin_dir, &relative)?;
    fs::read_to_string(path).map_err(|e| format!("No se pudo leer el asset: {e}"))
}

/// Devuelve un asset binario en base64 (imágenes, fuentes, wasm…).
#[tauri::command]
pub fn read_plugin_asset_base64(
    app: AppHandle,
    id: String,
    asset: String,
) -> Result<String, String> {
    valid_id(&id)?;
    let plugin_dir = plugins_dir(&app)?.join(&id);
    if !plugin_dir.is_dir() {
        return Err(format!("El plugin «{id}» no está instalado."));
    }
    let (ok, _) = verify_integrity(&app, &id, &plugin_dir)?;
    if !ok {
        return Err(format!(
            "El plugin «{id}» no pasó la verificación de integridad; reinstálalo."
        ));
    }
    let path = resolve_asset(&plugin_dir, &asset)?;
    let bytes = fs::read(path).map_err(|e| format!("No se pudo leer el asset: {e}"))?;
    Ok(BASE64.encode(bytes))
}

fn copy_plugin_files(source: &Path, dest: &Path, total: &mut u64) -> Result<(), String> {
    for entry in fs::read_dir(source)
        .map_err(|e| format!("No se pudo leer la carpeta del plugin: {e}"))?
        .flatten()
    {
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || name == "rust" {
            continue;
        }
        let path = entry.path();
        let meta = fs::symlink_metadata(&path)
            .map_err(|e| format!("No se pudo inspeccionar «{name}»: {e}"))?;
        if meta.file_type().is_symlink() {
            continue;
        }
        let target = dest.join(&name);
        if meta.is_dir() {
            fs::create_dir_all(&target)
                .map_err(|e| format!("No se pudo crear «{name}»: {e}"))?;
            copy_plugin_files(&path, &target, total)?;
        } else if meta.is_file() {
            *total += meta.len();
            if *total > MAX_PLUGIN_BYTES {
                return Err("El plugin supera el límite de 20 MB.".into());
            }
            fs::copy(&path, &target)
                .map_err(|e| format!("No se pudo copiar «{name}»: {e}"))?;
        }
    }
    Ok(())
}

/// Guarda una copia de la versión anterior antes de reemplazarla (máx. 3).
fn backup_existing(app: &AppHandle, id: &str, dest: &Path) -> Result<(), String> {
    if !dest.exists() {
        return Ok(());
    }
    let backups = plugins_dir(app)?.join(BACKUPS_DIR);
    fs::create_dir_all(&backups)
        .map_err(|e| format!("No se pudo crear la carpeta de copias: {e}"))?;
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let mut folder = backups.join(format!("{id}-{stamp}"));
    let mut suffix = 1;
    while folder.exists() {
        folder = backups.join(format!("{id}-{stamp}-{suffix}"));
        suffix += 1;
    }
    let mut total = 0u64;
    copy_plugin_files(dest, &folder, &mut total)?;
    // Conserva solo las últimas MAX_BACKUPS copias de este plugin.
    let mut existing: Vec<PathBuf> = fs::read_dir(&backups)
        .map_err(|e| format!("No se pudo leer la carpeta de copias: {e}"))?
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.is_dir()
                && p.file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|name| name.starts_with(&format!("{id}-")))
        })
        .collect();
    existing.sort();
    while existing.len() > MAX_BACKUPS {
        let oldest = existing.remove(0);
        let _ = fs::remove_dir_all(oldest);
    }
    Ok(())
}

/// Copia una carpeta de plugin validada a `<app_data_dir>/plugins/<id>/`.
#[tauri::command]
pub fn install_plugin_from_folder(
    app: AppHandle,
    path: String,
) -> Result<InstalledPluginInfo, String> {
    let source = fs::canonicalize(&path)
        .map_err(|e| format!("La carpeta del plugin no existe ({path}): {e}"))?;
    if !source.is_dir() {
        return Err("La ruta seleccionada no es una carpeta.".into());
    }
    let current = app_version(&app)?;
    let manifest = load_manifest(&source, &current)?;
    let dest = plugins_dir(&app)?.join(&manifest.id);
    let mut state = read_state(&app);
    let previously_enabled = state.remove(&manifest.id).unwrap_or(true);
    backup_existing(&app, &manifest.id, &dest)?;
    if dest.exists() {
        fs::remove_dir_all(&dest)
            .map_err(|e| format!("No se pudo reemplazar el plugin instalado: {e}"))?;
    }
    fs::create_dir_all(&dest)
        .map_err(|e| format!("No se pudo crear la carpeta de destino: {e}"))?;
    let mut total = 0u64;
    if let Err(err) = copy_plugin_files(&source, &dest, &mut total) {
        let _ = fs::remove_dir_all(&dest);
        return Err(err);
    }
    let installed = load_manifest(&dest, &current)?;
    let hash = compute_integrity(&dest)?;
    state.insert(installed.id.clone(), previously_enabled);
    let mut integrity = read_integrity(&app);
    integrity.insert(installed.id.clone(), hash.clone());
    write_state(&app, &state)?;
    write_integrity(&app, &integrity)?;
    Ok(info_from_manifest(
        installed,
        &state,
        true,
        hash,
    ))
}

/// Elimina un plugin instalado.
#[tauri::command]
pub fn uninstall_plugin(app: AppHandle, id: String) -> Result<(), String> {
    valid_id(&id)?;
    let dir = plugins_dir(&app)?.join(&id);
    if dir.exists() {
        fs::remove_dir_all(&dir)
            .map_err(|e| format!("No se pudo desinstalar «{id}»: {e}"))?;
    }
    let mut state = read_state(&app);
    if state.remove(&id).is_some() {
        write_state(&app, &state)?;
    }
    let mut integrity = read_integrity(&app);
    if integrity.remove(&id).is_some() {
        write_integrity(&app, &integrity)?;
    }
    Ok(())
}

/// Activa o desactiva un plugin instalado (se aplica al recargar plugins).
#[tauri::command]
pub fn set_plugin_enabled(
    app: AppHandle,
    id: String,
    enabled: bool,
) -> Result<(), String> {
    valid_id(&id)?;
    let dir = plugins_dir(&app)?.join(&id);
    if !dir.is_dir() {
        return Err(format!("El plugin «{id}» no está instalado."));
    }
    load_manifest(&dir, &app_version(&app)?)?;
    let mut state = read_state(&app);
    state.insert(id, enabled);
    write_state(&app, &state)
}

/// Comprueba que un plugin instalado declare el permiso indicado. Los plugins
/// integrados en el binario no pasan `pluginId` y se consideran de confianza.
pub fn check_plugin_permission(
    app: &AppHandle,
    plugin_id: &str,
    permission: &str,
) -> Result<(), String> {
    valid_id(plugin_id)?;
    let dir = plugins_dir(app)?.join(plugin_id);
    if !dir.is_dir() {
        return Err(format!("El plugin «{plugin_id}» no está instalado."));
    }
    let (ok, _) = verify_integrity(app, plugin_id, &dir)?;
    if !ok {
        return Err(format!(
            "El plugin «{plugin_id}» no pasó la verificación de integridad."
        ));
    }
    let manifest = load_manifest(&dir, &app_version(app)?)?;
    if !manifest.permissions.iter().any(|p| p == permission) {
        return Err(format!(
            "El plugin «{plugin_id}» no declara el permiso «{permission}»."
        ));
    }
    Ok(())
}
