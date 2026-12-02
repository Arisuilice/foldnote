use crate::{
    persistence::{atomic_json, is_windows_device_name},
    plugins,
    state::{now_ms, AppStateSnapshot, ThemeMode},
};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    fs, io,
    path::{Path, PathBuf},
    sync::OnceLock,
};
use uuid::Uuid;

#[cfg(test)]
mod tests;

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SkinTokens {
    pub bg_surface: String,
    pub bg_solid: String,
    pub bg_subtle: String,
    pub bg_hover: String,
    pub bg_active: String,
    pub border_hairline: String,
    pub border_strong: String,
    pub text_primary: String,
    pub text_secondary: String,
    pub text_muted: String,
    pub accent: String,
    pub btn_primary_bg: String,
    pub btn_primary_text: String,
    pub btn_primary_hover: String,
    pub live_dot: String,
    pub idle_dot: String,
    pub diff_add_bg: String,
    pub diff_add_text: String,
    pub diff_del_bg: String,
    pub diff_del_text: String,
    pub checkbox_border: String,
    pub checkbox_checked_bg: String,
    pub checkbox_checked_border: String,
    pub checkbox_checked_tick: String,
    pub card_shadow: String,
    pub pill_shadow: String,
    pub card_radius: String,
    pub font_family: String,
    pub mono_font_family: String,
    pub backdrop_blur: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SkinDefinition {
    pub id: String,
    pub name: String,
    pub description: String,
    pub author: String,
    pub base: ThemeMode,
    #[serde(default)]
    pub builtin: bool,
    #[serde(default = "default_custom_source")]
    pub source: String,
    pub tokens: SkinTokens,
    #[serde(default)]
    pub custom_css: String,
    #[serde(default)]
    pub created_at: u64,
    #[serde(default)]
    pub updated_at: u64,
}

fn default_custom_source() -> String {
    "custom".into()
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomSkinInput {
    pub id: Option<String>,
    pub name: String,
    pub description: Option<String>,
    pub author: Option<String>,
    pub base: ThemeMode,
    pub tokens: SkinTokens,
    pub custom_css: Option<String>,
}

pub fn builtin_skins() -> &'static [SkinDefinition] {
    static SKINS: OnceLock<Vec<SkinDefinition>> = OnceLock::new();
    SKINS.get_or_init(|| {
        serde_json::from_str(include_str!("skins/builtin.json")).expect("Invalid built-in skins")
    })
}

fn is_builtin(id: &str) -> bool {
    builtin_skins().iter().any(|skin| skin.id == id)
}

pub(crate) fn validate_custom_id(id: &str) -> Result<(), String> {
    if id.is_empty()
        || id.len() > 64
        || !id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'-' | b'_'))
        || is_windows_device_name(id)
    {
        return Err(
            "Skin ID must use 1–64 lowercase ASCII letters, digits, hyphens or underscores".into(),
        );
    }
    if is_builtin(id) {
        return Err(format!("Skin ID '{id}' belongs to a built-in skin"));
    }
    Ok(())
}

pub(crate) fn validate_name(name: &str) -> Result<(), String> {
    if !(1..=80).contains(&name.trim().chars().count()) {
        return Err("Skin name must contain 1–80 characters".into());
    }
    Ok(())
}

fn slug(name: &str) -> String {
    let mut id = String::new();
    for c in name.chars() {
        let c = c.to_ascii_lowercase();
        if c.is_ascii_alphanumeric() || c == '_' {
            id.push(c);
        } else if !id.is_empty() && !id.ends_with('-') {
            id.push('-');
        }
        if id.len() == 64 {
            break;
        }
    }
    id.truncate(id.trim_end_matches('-').len());
    id
}

fn skin_path(data_dir: &Path, id: &str) -> PathBuf {
    data_dir.join("skins").join(format!("{id}.json"))
}

fn read_custom(path: &Path, id: &str) -> Result<SkinDefinition, String> {
    validate_custom_id(id)?;
    let result = (|| -> io::Result<SkinDefinition> {
        if !fs::symlink_metadata(path)?.file_type().is_file() {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "Expected a skin file",
            ));
        }
        Ok(serde_json::from_reader(io::BufReader::new(
            fs::File::open(path)?,
        ))?)
    })();
    let mut skin = result.map_err(|e| format!("Reading {}: {e}", path.display()))?;
    if skin.id != id {
        return Err(format!("Skin ID does not match {}", path.display()));
    }
    validate_name(&skin.name)?;
    skin.builtin = false;
    skin.source = default_custom_source();
    Ok(skin)
}

pub fn list_all_skins(
    data_dir: &Path,
    enabled_plugins: &[String],
) -> Result<Vec<SkinDefinition>, String> {
    let mut skins = builtin_skins().to_vec();
    let mut custom = Vec::new();
    let dir = data_dir.join("skins");
    match fs::read_dir(&dir) {
        Ok(entries) => {
            for entry in entries {
                let path = entry.map_err(|e| e.to_string())?.path();
                if path.extension().and_then(|ext| ext.to_str()) == Some("json") {
                    if let Some(skin) = path
                        .file_stem()
                        .and_then(|id| id.to_str())
                        .and_then(|id| read_custom(&path, id).ok())
                    {
                        custom.push(skin);
                    }
                }
            }
        }
        Err(e) if e.kind() == io::ErrorKind::NotFound => {}
        Err(e) => return Err(format!("Listing {}: {e}", dir.display())),
    }
    custom.sort_by(|a, b| b.updated_at.cmp(&a.updated_at).then(a.id.cmp(&b.id)));
    skins.extend(custom);
    let mut ids: HashSet<String> = skins.iter().map(|skin| skin.id.clone()).collect();
    skins.extend(
        plugins::contributed_skins(data_dir, enabled_plugins)
            .filter(|skin| ids.insert(skin.id.clone())),
    );
    Ok(skins)
}

pub fn save_custom_skin(data_dir: &Path, input: CustomSkinInput) -> Result<SkinDefinition, String> {
    save_skin(data_dir, input, false)
}

fn save_skin(
    data_dir: &Path,
    input: CustomSkinInput,
    importing: bool,
) -> Result<SkinDefinition, String> {
    validate_name(&input.name)?;
    let generated = input.id.as_deref().is_none_or(str::is_empty);
    let mut id = input
        .id
        .filter(|id| !id.is_empty())
        .unwrap_or_else(|| slug(input.name.trim()));
    if (generated || importing) && is_builtin(&id) {
        id = format!("custom-{id}");
    }
    if generated
        && (validate_custom_id(&id).is_err()
            || skin_path(data_dir, &id)
                .try_exists()
                .map_err(|e| e.to_string())?)
    {
        id = format!("custom-{}", &Uuid::new_v4().simple().to_string()[..12]);
    }
    validate_custom_id(&id)?;
    let path = skin_path(data_dir, &id);
    let previous = match fs::symlink_metadata(&path) {
        Ok(_) => Some(read_custom(&path, &id)?),
        Err(e) if e.kind() == io::ErrorKind::NotFound => None,
        Err(e) => return Err(format!("Reading {}: {e}", path.display())),
    };
    let now = now_ms();
    let skin = SkinDefinition {
        id,
        name: input.name.trim().into(),
        description: input.description.unwrap_or_default(),
        author: input.author.unwrap_or_default(),
        base: input.base,
        builtin: false,
        source: default_custom_source(),
        tokens: input.tokens,
        custom_css: input.custom_css.unwrap_or_default(),
        created_at: previous.as_ref().map_or(now, |skin| skin.created_at),
        updated_at: previous.map_or(now, |skin| now.max(skin.updated_at.saturating_add(1))),
    };
    atomic_json(&path, &skin).map_err(|e| format!("Saving {}: {e}", path.display()))?;
    Ok(skin)
}

pub fn delete_custom_skin(data_dir: &Path, skin_id: &str) -> Result<(), String> {
    validate_custom_id(skin_id)?;
    let path = skin_path(data_dir, skin_id);
    fs::remove_file(&path).map_err(|e| format!("Deleting {}: {e}", path.display()))
}

pub fn import_skin_json(data_dir: &Path, json: &str) -> Result<SkinDefinition, String> {
    // An exported definition is also a valid input. Ignore its provenance and timestamps.
    let input = serde_json::from_str(json).map_err(|e| format!("Invalid skin JSON: {e}"))?;
    save_skin(data_dir, input, true)
}

pub fn export_skin_json(
    data_dir: &Path,
    enabled_plugins: &[String],
    skin_id: &str,
) -> Result<String, String> {
    let skins = list_all_skins(data_dir, enabled_plugins)?;
    let skin = skins
        .iter()
        .find(|skin| skin.id == skin_id)
        .ok_or_else(|| format!("Skin '{skin_id}' not found"))?;
    serde_json::to_string_pretty(skin).map_err(|e| e.to_string())
}

pub(crate) fn sync_active_skin(snapshot: &mut AppStateSnapshot, skins: &[SkinDefinition]) {
    if let Some(skin) = skins.iter().find(|skin| skin.id == snapshot.skin_id) {
        snapshot.theme = skin.base;
    } else {
        snapshot.skin_id = snapshot.theme.builtin_skin_id().into();
    }
}
