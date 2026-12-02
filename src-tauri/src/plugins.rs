mod catalog;
#[cfg(test)]
mod tests;

use crate::{
    persistence::{self, atomic_json, atomic_write, is_windows_device_name, Store},
    skins::{self, SkinDefinition},
    state::now_ms,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    fs, io,
    path::{Path, PathBuf},
};

const MANIFEST: &str = "plugin.json";
const README: &str = "README.md";
const META: &str = ".foldnote-meta.json";

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PluginCommandContribution {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub shortcut: Option<String>,
    #[serde(default)]
    pub icon: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PluginToolbarButton {
    pub id: String,
    pub command_id: String,
    pub title: String,
    #[serde(default)]
    pub icon: Option<String>,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PluginContributes {
    #[serde(default)]
    pub commands: Vec<PluginCommandContribution>,
    #[serde(default)]
    pub toolbar_buttons: Vec<PluginToolbarButton>,
    #[serde(default)]
    pub skins: Vec<SkinDefinition>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PluginManifest {
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub author: String,
    pub category: String,
    #[serde(default = "default_entry")]
    pub entry: String,
    #[serde(default)]
    pub style: Option<String>,
    #[serde(default)]
    pub permissions: Vec<String>,
    #[serde(default)]
    pub contributes: PluginContributes,
    #[serde(default)]
    pub min_app_version: Option<String>,
    #[serde(default)]
    pub homepage: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
}

fn default_entry() -> String {
    "index.js".into()
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct InstalledPlugin {
    pub manifest: PluginManifest,
    pub enabled: bool,
    pub source: String,
    pub install_dir: String,
    pub installed_at: u64,
    pub updated_at: u64,
    pub script_code: String,
    pub style_css: Option<String>,
    pub load_error: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketplacePluginEntry {
    pub manifest: PluginManifest,
    pub featured: bool,
    pub downloads: u64,
    pub rating: f32,
    pub official: bool,
    pub updated_at: u64,
    pub installed: bool,
    pub installed_version: Option<String>,
    pub update_available: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginScaffoldRequest {
    pub id: String,
    pub name: String,
    pub description: String,
    pub author: String,
    pub template: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PluginSourceFiles {
    pub manifest_json: String,
    pub script_code: String,
    pub style_css: String,
    pub readme_md: String,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Metadata {
    source: String,
    installed_at: u64,
    updated_at: u64,
}

fn validate_id(id: &str) -> Result<(), String> {
    let alphanumeric = |b: u8| b.is_ascii_lowercase() || b.is_ascii_digit();
    if (2..=64).contains(&id.len())
        && id.bytes().next().is_some_and(alphanumeric)
        && id
            .bytes()
            .all(|b| alphanumeric(b) || matches!(b, b'-' | b'_'))
        && !is_windows_device_name(id)
    {
        return Ok(());
    }
    Err("Plugin ID must start with a lowercase ASCII letter or digit and use 2–64 lowercase ASCII letters, digits, hyphens or underscores".into())
}

fn relative_path(value: &str) -> Result<PathBuf, String> {
    let components = value.split(['/', '\\']);
    if value.contains("..")
        || components.clone().any(|part| {
            part.is_empty()
                || part.ends_with(['.', ' '])
                || is_windows_device_name(part)
                || part
                    .chars()
                    .any(|c| c.is_control() || matches!(c, ':' | '<' | '>' | '"' | '|' | '?' | '*'))
        })
    {
        return Err(format!("Invalid relative plugin path '{value}'"));
    }
    Ok(components.collect())
}

fn validate_manifest(manifest: &PluginManifest) -> Result<(), String> {
    validate_id(&manifest.id)?;
    let entry = relative_path(&manifest.entry)?;
    let style = manifest.style.as_deref().map(relative_path).transpose()?;
    let mut paths = vec![
        PathBuf::from(MANIFEST),
        PathBuf::from(META),
        PathBuf::from("readme.md"),
    ];
    for path in std::iter::once(entry).chain(style) {
        let key = PathBuf::from(path.to_string_lossy().to_lowercase());
        if paths
            .iter()
            .any(|p| key.starts_with(p) || p.starts_with(&key))
        {
            return Err(format!("Conflicting plugin path '{}'", path.display()));
        }
        paths.push(key);
    }
    for skin in &manifest.contributes.skins {
        skins::validate_custom_id(&skin.id)?;
        skins::validate_name(&skin.name)?;
    }
    Ok(())
}

fn plugin_path(data_dir: &Path, id: &str) -> Result<PathBuf, String> {
    validate_id(id)?;
    Ok(data_dir.join("plugins").join(id))
}

fn installed_dir(data_dir: &Path, id: &str) -> Result<Option<PathBuf>, String> {
    let path = plugin_path(data_dir, id)?;
    match fs::symlink_metadata(&path) {
        Ok(info) if info.file_type().is_dir() => {
            let root = fs::canonicalize(path.parent().unwrap()).map_err(|e| e.to_string())?;
            let resolved = fs::canonicalize(&path).map_err(|e| e.to_string())?;
            if resolved != root.join(id) {
                return Err(format!(
                    "Plugin directory '{}' redirects to another path",
                    path.display()
                ));
            }
            Ok(Some(path))
        }
        Ok(_) => Err(format!("Expected a plugin directory at {}", path.display())),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Reading {}: {e}", path.display())),
    }
}

fn require_installed(data_dir: &Path, id: &str) -> Result<PathBuf, String> {
    installed_dir(data_dir, id)?.ok_or_else(|| format!("Plugin '{id}' is not installed"))
}

fn read_file(dir: &Path, path: &Path) -> io::Result<String> {
    let root = fs::canonicalize(dir)?;
    let file = fs::canonicalize(root.join(path))?;
    if !file.starts_with(root) || !fs::metadata(&file)?.is_file() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Expected a file inside the plugin directory",
        ));
    }
    fs::read_to_string(file)
}

fn read_text(dir: &Path, path: &Path) -> Result<String, String> {
    read_file(dir, path).map_err(|e| format!("Reading {}: {e}", dir.join(path).display()))
}

fn read_optional(dir: &Path, path: &Path) -> Result<Option<String>, String> {
    match read_file(dir, path) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Reading {}: {e}", dir.join(path).display())),
    }
}

fn parse_manifest(json: &str, expected_id: Option<&str>) -> Result<PluginManifest, String> {
    let manifest: PluginManifest = serde_json::from_str(json.trim_start_matches('\u{feff}'))
        .map_err(|e| format!("Invalid plugin manifest: {e}"))?;
    if expected_id.is_some_and(|id| id != manifest.id) {
        return Err("Plugin manifest ID does not match the installed plugin ID".into());
    }
    Ok(manifest)
}

fn read_manifest(dir: &Path, expected_id: Option<&str>) -> Result<PluginManifest, String> {
    parse_manifest(&read_text(dir, Path::new(MANIFEST))?, expected_id)
}

fn read_metadata(dir: &Path) -> Result<Metadata, String> {
    match read_optional(dir, Path::new(META))? {
        Some(json) => {
            serde_json::from_str(&json).map_err(|e| format!("Invalid plugin metadata: {e}"))
        }
        None => Ok(Metadata {
            source: "local".into(),
            installed_at: 0,
            updated_at: 0,
        }),
    }
}

fn load_installed(dir: &Path, id: &str, enabled: bool) -> Result<InstalledPlugin, String> {
    let manifest = read_manifest(dir, Some(id))?;
    let mut plugin = InstalledPlugin {
        manifest,
        enabled,
        source: "local".into(),
        install_dir: dir.to_string_lossy().into_owned(),
        installed_at: 0,
        updated_at: 0,
        script_code: String::new(),
        style_css: None,
        load_error: None,
    };
    let result: Result<(), String> = (|| {
        let meta = read_metadata(dir)?;
        plugin.source = meta.source;
        plugin.installed_at = meta.installed_at;
        plugin.updated_at = meta.updated_at;
        validate_manifest(&plugin.manifest)?;
        plugin.script_code = read_text(dir, &relative_path(&plugin.manifest.entry)?)?;
        if let Some(style) = &plugin.manifest.style {
            plugin.style_css = Some(read_text(dir, &relative_path(style)?)?);
        }
        Ok(())
    })();
    plugin.load_error = result.err();
    Ok(plugin)
}

pub fn list_installed_plugins(
    data_dir: &Path,
    enabled_plugins: &[String],
) -> Result<Vec<InstalledPlugin>, String> {
    let root = data_dir.join("plugins");
    let entries = match fs::read_dir(&root) {
        Ok(entries) => entries,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(format!("Listing {}: {e}", root.display())),
    };
    let mut plugins = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|e| e.to_string())?;
        if let Some(id) = entry.file_name().to_str() {
            if let Ok(Some(dir)) = installed_dir(data_dir, id) {
                if let Ok(plugin) = load_installed(
                    &dir,
                    id,
                    enabled_plugins.iter().any(|enabled| enabled == id),
                ) {
                    plugins.push(plugin);
                }
            }
        }
    }
    plugins.sort_by(|a, b| a.manifest.id.cmp(&b.manifest.id));
    Ok(plugins)
}

pub(crate) fn contributed_skins<'a>(
    data_dir: &'a Path,
    enabled_plugins: &'a [String],
) -> impl Iterator<Item = SkinDefinition> + 'a {
    enabled_plugins
        .iter()
        .filter_map(|id| {
            let dir = installed_dir(data_dir, id).ok()??;
            let manifest = read_manifest(&dir, Some(id)).ok()?;
            validate_manifest(&manifest).ok()?;
            Some(manifest.contributes.skins.into_iter().map(move |mut skin| {
                skin.source = format!("plugin:{id}");
                skin.builtin = false;
                skin
            }))
        })
        .flatten()
}

fn write_text(path: &Path, value: &str) -> Result<(), String> {
    atomic_write(path, |out| out.write_all(value.as_bytes()))
        .map_err(|e| format!("Saving {}: {e}", path.display()))
}

fn move_dir(from: &Path, to: &Path) -> Result<(), String> {
    fs::rename(from, to).map_err(|e| format!("Moving {} to {}: {e}", from.display(), to.display()))
}

fn copy_package_files(from: &Path, to: &Path) -> io::Result<()> {
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let source = entry.path();
        let target = to.join(entry.file_name());
        let kind = entry.file_type()?;
        if kind.is_dir() && fs::canonicalize(&source)? == from.join(entry.file_name()) {
            fs::create_dir(&target)?;
            copy_package_files(&source, &target)?;
        } else if kind.is_file() {
            fs::copy(&source, &target)?;
        } else {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                format!("Cannot copy plugin asset '{}'", source.display()),
            ));
        }
    }
    Ok(())
}

enum PackageWrite {
    Install,
    Replace,
    Edit,
}

// Keep the prior directory intact until the completed replacement can be published.
fn with_parked_plugin<T>(
    dir: &Path,
    operation: impl FnOnce() -> Result<T, String>,
) -> Result<T, String> {
    let backup = tempfile::Builder::new()
        .prefix(".backup-")
        .tempdir_in(dir.parent().unwrap())
        .map_err(|e| e.to_string())?;
    let old = backup.path().join(dir.file_name().unwrap());
    move_dir(dir, &old)?;
    let result = operation();
    if let Err(error) = &result {
        if let Err(restore) = move_dir(&old, dir) {
            let backup = backup.keep();
            return Err(format!(
                "{error}. Restoring the previous plugin: {restore}. Backup: {}",
                backup.display()
            ));
        }
    }
    result
}

fn write_package(
    dir: &Path,
    mode: PackageWrite,
    manifest: &PluginManifest,
    files: &PluginSourceFiles,
    metadata: &Metadata,
) -> Result<(), String> {
    validate_manifest(manifest)?;
    let root = dir.parent().unwrap();
    fs::create_dir_all(root).map_err(|e| format!("Creating {}: {e}", root.display()))?;
    let staging = tempfile::Builder::new()
        .prefix(".install-")
        .tempdir_in(root)
        .map_err(|e| e.to_string())?;
    let package = staging.path();
    if matches!(mode, PackageWrite::Edit) {
        let current = fs::canonicalize(dir).map_err(|e| e.to_string())?;
        copy_package_files(&current, package)
            .map_err(|e| format!("Staging {}: {e}", dir.display()))?;
    }
    write_text(&package.join(MANIFEST), &files.manifest_json)?;
    write_text(
        &package.join(relative_path(&manifest.entry)?),
        &files.script_code,
    )?;
    if let Some(style) = &manifest.style {
        write_text(&package.join(relative_path(style)?), &files.style_css)?;
    }
    write_text(&package.join(README), &files.readme_md)?;
    atomic_json(&package.join(META), metadata)
        .map_err(|e| format!("Saving plugin metadata: {e}"))?;
    let publish = || move_dir(package, dir);
    match mode {
        PackageWrite::Install => publish(),
        PackageWrite::Replace | PackageWrite::Edit => with_parked_plugin(dir, publish),
    }
}

fn install(
    data_dir: &Path,
    manifest: &PluginManifest,
    files: &PluginSourceFiles,
    source: &str,
) -> Result<InstalledPlugin, String> {
    let path = plugin_path(data_dir, &manifest.id)?;
    let existing = installed_dir(data_dir, &manifest.id)?;
    if source == "scaffold" && existing.is_some() {
        return Err(format!("Plugin '{}' already exists", manifest.id));
    }
    let previous = existing.as_deref().map(read_metadata).transpose()?;
    let now = now_ms();
    let metadata = Metadata {
        source: source.into(),
        installed_at: previous.as_ref().map_or(now, |meta| meta.installed_at),
        updated_at: previous.map_or(now, |meta| now.max(meta.updated_at.saturating_add(1))),
    };
    let mode = if existing.is_some() {
        PackageWrite::Replace
    } else {
        PackageWrite::Install
    };
    write_package(&path, mode, manifest, files, &metadata)?;
    load_installed(&path, &manifest.id, false)
}

pub fn list_marketplace_plugins(
    data_dir: &Path,
    query: Option<&str>,
    category: Option<&str>,
) -> Result<Vec<MarketplacePluginEntry>, String> {
    let installed = list_installed_plugins(data_dir, &[])?;
    let query = query.unwrap_or_default().trim().to_lowercase();
    let category = category.unwrap_or_default().trim().to_ascii_lowercase();
    Ok(catalog::entries()
        .iter()
        .filter(|item| {
            let manifest = &item.manifest;
            let category_matches = match category.as_str() {
                "" | "all" => true,
                "featured" => item.featured,
                category => manifest.category == category,
            };
            category_matches
                && query.split_whitespace().all(|word| {
                    [
                        &manifest.id,
                        &manifest.name,
                        &manifest.description,
                        &manifest.author,
                    ]
                    .into_iter()
                    .chain(&manifest.tags)
                    .any(|text| text.to_lowercase().contains(word))
                })
        })
        .map(|item| {
            let mut entry = item.clone();
            if let Some(plugin) = installed
                .iter()
                .find(|plugin| plugin.manifest.id == entry.manifest.id)
            {
                entry.installed = true;
                entry.installed_version = Some(plugin.manifest.version.clone());
                entry.update_available = entry.manifest.version != plugin.manifest.version;
            }
            entry
        })
        .collect())
}

pub fn install_marketplace_plugin(
    data_dir: &Path,
    plugin_id: &str,
) -> Result<InstalledPlugin, String> {
    validate_id(plugin_id)?;
    let entry = catalog::entries()
        .iter()
        .find(|item| item.manifest.id == plugin_id)
        .ok_or_else(|| format!("Marketplace plugin '{plugin_id}' not found"))?;
    let files = catalog::marketplace_files(&entry.manifest)?;
    install(data_dir, &entry.manifest, &files, "marketplace")
}

pub fn install_local_plugin(data_dir: &Path, source_dir: &Path) -> Result<InstalledPlugin, String> {
    let manifest_json = read_text(source_dir, Path::new(MANIFEST))?;
    let manifest = parse_manifest(&manifest_json, None)?;
    validate_manifest(&manifest)?;
    let files = PluginSourceFiles {
        manifest_json,
        script_code: read_text(source_dir, &relative_path(&manifest.entry)?)?,
        style_css: match &manifest.style {
            Some(style) => read_text(source_dir, &relative_path(style)?)?,
            None => String::new(),
        },
        readme_md: read_optional(source_dir, Path::new(README))?
            .unwrap_or_else(|| catalog::readme(&manifest)),
    };
    install(data_dir, &manifest, &files, "local")
}

pub fn scaffold_plugin(
    data_dir: &Path,
    request: PluginScaffoldRequest,
) -> Result<InstalledPlugin, String> {
    validate_id(&request.id)?;
    let (manifest, files) = catalog::scaffold(request)?;
    install(data_dir, &manifest, &files, "scaffold")
}

pub fn get_plugin_source(data_dir: &Path, plugin_id: &str) -> Result<PluginSourceFiles, String> {
    let dir = require_installed(data_dir, plugin_id)?;
    let manifest_json = read_text(&dir, Path::new(MANIFEST))?;
    let manifest = parse_manifest(&manifest_json, Some(plugin_id))?;
    validate_manifest(&manifest)?;
    Ok(PluginSourceFiles {
        manifest_json,
        script_code: read_optional(&dir, &relative_path(&manifest.entry)?)?.unwrap_or_default(),
        style_css: match manifest.style {
            Some(style) => read_optional(&dir, &relative_path(&style)?)?.unwrap_or_default(),
            None => String::new(),
        },
        readme_md: read_optional(&dir, Path::new(README))?.unwrap_or_default(),
    })
}

pub fn save_plugin_source(
    data_dir: &Path,
    plugin_id: &str,
    mut files: PluginSourceFiles,
) -> Result<InstalledPlugin, String> {
    let dir = require_installed(data_dir, plugin_id)?;
    let mut manifest = parse_manifest(&files.manifest_json, Some(plugin_id))?;
    if manifest.style.is_none() && !files.style_css.is_empty() {
        let mut document: Value =
            serde_json::from_str(files.manifest_json.trim_start_matches('\u{feff}'))
                .map_err(|e| e.to_string())?;
        document["style"] = Value::String("style.css".into());
        files.manifest_json =
            serde_json::to_string_pretty(&document).map_err(|e| e.to_string())? + "\n";
        manifest.style = Some("style.css".into());
    }
    let mut metadata = read_metadata(&dir)?;
    metadata.updated_at = now_ms().max(metadata.updated_at.saturating_add(1));
    write_package(&dir, PackageWrite::Edit, &manifest, &files, &metadata)?;
    load_installed(&dir, plugin_id, false)
}

pub fn set_plugin_enabled(
    data_dir: &Path,
    store: &mut Store,
    plugin_id: &str,
    enabled: bool,
) -> Result<(), String> {
    require_installed(data_dir, plugin_id)?;
    let mut next = store.snapshot.clone();
    if enabled {
        if !next.enabled_plugins.iter().any(|id| id == plugin_id) {
            next.enabled_plugins.push(plugin_id.into());
        }
    } else {
        disable(data_dir, &mut next, plugin_id)?;
    }
    let skins = skins::list_all_skins(data_dir, &next.enabled_plugins)?;
    skins::sync_active_skin(&mut next, &skins);
    store.commit(next)
}

fn disable(
    data_dir: &Path,
    next: &mut crate::state::AppStateSnapshot,
    plugin_id: &str,
) -> Result<(), String> {
    let from_plugin = format!("plugin:{plugin_id}");
    if skins::list_all_skins(data_dir, &next.enabled_plugins)?
        .iter()
        .any(|skin| skin.id == next.skin_id && skin.source == from_plugin)
    {
        next.skin_id = next.theme.builtin_skin_id().into();
    }
    next.enabled_plugins.retain(|id| id != plugin_id);
    Ok(())
}

pub fn uninstall_plugin(data_dir: &Path, store: &mut Store, plugin_id: &str) -> Result<(), String> {
    let dir = require_installed(data_dir, plugin_id)?;
    let mut next = store.snapshot.clone();
    disable(data_dir, &mut next, plugin_id)?;
    with_parked_plugin(&dir, || {
        let skins = skins::list_all_skins(data_dir, &next.enabled_plugins)?;
        skins::sync_active_skin(&mut next, &skins);
        store.commit(next)
    })
}

pub fn get_plugin_storage(data_dir: &Path, plugin_id: &str) -> Result<Value, String> {
    validate_id(plugin_id)?;
    let dir = data_dir.join("plugin-storage");
    match read_optional(&dir, Path::new(&format!("{plugin_id}.json")))? {
        Some(json) => serde_json::from_str(&json)
            .map_err(|e| format!("Invalid plugin storage for '{plugin_id}': {e}")),
        None => Ok(serde_json::json!({})),
    }
}

pub fn set_plugin_storage(data_dir: &Path, plugin_id: &str, data: &Value) -> Result<(), String> {
    validate_id(plugin_id)?;
    let path = data_dir
        .join("plugin-storage")
        .join(format!("{plugin_id}.json"));
    atomic_json(&path, data).map_err(|e| format!("Saving {}: {e}", path.display()))
}

pub fn open_data_subdir(kind: &str) -> Result<String, String> {
    let path = match kind {
        "plugins" => persistence::plugins_dir(),
        "skins" => persistence::skins_dir(),
        "data" => persistence::data_dir(),
        _ => return Err(format!("Unknown data directory '{kind}'")),
    }
    .map_err(|e| e.to_string())?;
    fs::create_dir_all(&path).map_err(|e| format!("Creating {}: {e}", path.display()))?;
    #[cfg(windows)]
    std::process::Command::new("explorer.exe")
        .arg(&path)
        .spawn()
        .map_err(|e| format!("Opening {}: {e}", path.display()))?;
    Ok(path.to_string_lossy().into_owned())
}
