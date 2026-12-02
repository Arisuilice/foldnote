use super::*;
use crate::state::ThemeMode;
use std::sync::OnceLock;

const MARKDOWN_HELPERS: &str = include_str!("bundled/markdown.js");
const SKIN_PREVIEW: &str = include_str!("bundled/skin-preview.js");

pub(super) fn entries() -> &'static [MarketplacePluginEntry] {
    static ENTRIES: OnceLock<Vec<MarketplacePluginEntry>> = OnceLock::new();
    ENTRIES.get_or_init(|| {
        serde_json::from_str(include_str!("bundled/catalog.json")).expect("Invalid plugin catalog")
    })
}

fn with_markdown_helpers(script: &str) -> String {
    format!("{MARKDOWN_HELPERS}\n{script}")
}

pub(super) fn marketplace_files(manifest: &PluginManifest) -> Result<PluginSourceFiles, String> {
    let script = match manifest.id.as_str() {
        "markdown-toc" => with_markdown_helpers(include_str!("bundled/markdown-toc.js")),
        "word-stats" => with_markdown_helpers(include_str!("bundled/word-stats.js")),
        "task-organizer" => with_markdown_helpers(include_str!("bundled/task-organizer.js")),
        "json-formatter" => with_markdown_helpers(include_str!("bundled/json-formatter.js")),
        "daily-templates" => include_str!("bundled/daily-templates.js").into(),
        "table-align" => with_markdown_helpers(include_str!("bundled/table-align.js")),
        "skin-cyberpunk" => SKIN_PREVIEW.into(),
        id => return Err(format!("No bundled script for '{id}'")),
    };
    source_files(manifest, script, String::new())
}

pub(super) fn readme(manifest: &PluginManifest) -> String {
    let mut text = format!("# {}\n\n{}\n", manifest.name, manifest.description);
    if !manifest.contributes.commands.is_empty() {
        text.push_str("\n## Commands\n\n");
        for command in &manifest.contributes.commands {
            text.push_str(&format!(
                "- **{}** — {}\n",
                command.title, command.description
            ));
        }
    }
    for skin in &manifest.contributes.skins {
        text.push_str(&format!(
            "\nSelect **{}** from the skin picker after enabling the plugin.\n",
            skin.name
        ));
    }
    text
}

fn source_files(
    manifest: &PluginManifest,
    script_code: String,
    style_css: String,
) -> Result<PluginSourceFiles, String> {
    Ok(PluginSourceFiles {
        manifest_json: serde_json::to_string_pretty(manifest).map_err(|e| e.to_string())? + "\n",
        script_code,
        style_css,
        readme_md: readme(manifest),
    })
}

pub(super) fn scaffold(
    request: PluginScaffoldRequest,
) -> Result<(PluginManifest, PluginSourceFiles), String> {
    let name = if request.name.trim().is_empty() {
        request.id.clone()
    } else {
        request.name.trim().into()
    };
    let (category, title, description, permissions, script) = match request.template.as_str() {
        "command" => (
            "utility",
            "Copy Note",
            "Copy the current note to the clipboard.",
            vec!["clipboard:write"],
            COMMAND_SCAFFOLD.into(),
        ),
        "markdown" => (
            "markdown",
            "Normalize Blank Lines",
            "Collapse repeated blank lines outside fenced code.",
            vec!["note:read", "note:write"],
            with_markdown_helpers(MARKDOWN_SCAFFOLD),
        ),
        "skin" => (
            "theme",
            "Preview Plugin Skin",
            "Show sample Markdown for the active skin.",
            vec!["theme:register", "ui:panel"],
            SKIN_PREVIEW.into(),
        ),
        template => return Err(format!("Unknown plugin scaffold template '{template}'")),
    };
    let mut contributes = PluginContributes {
        commands: vec![PluginCommandContribution {
            id: "run".into(),
            title: title.into(),
            description: description.into(),
            shortcut: None,
            icon: None,
        }],
        ..Default::default()
    };
    if request.template == "skin" {
        let id = if request.id.len() <= 57 {
            format!("plugin-{}", request.id)
        } else {
            request.id.clone()
        };
        let mut tokens = skins::builtin_skins()
            .iter()
            .find(|skin| skin.id == "nord")
            .unwrap()
            .tokens
            .clone();
        tokens.accent = "#b5a8ef".into();
        tokens.btn_primary_bg = "#b5a8ef".into();
        tokens.btn_primary_hover = "#c8bdf5".into();
        contributes.skins.push(SkinDefinition {
            id,
            name: name.clone(),
            description: request.description.clone(),
            author: request.author.clone(),
            base: ThemeMode::Dark,
            builtin: false,
            source: format!("plugin:{}", request.id),
            tokens,
            custom_css: String::new(),
            created_at: now_ms(),
            updated_at: now_ms(),
        });
    } else {
        contributes.toolbar_buttons.push(PluginToolbarButton {
            id: "main-btn".into(),
            command_id: "run".into(),
            title: title.into(),
            icon: None,
        });
    }
    let manifest = PluginManifest {
        id: request.id,
        name,
        version: "0.1.0".into(),
        description: request.description.trim().into(),
        author: request.author.trim().into(),
        category: category.into(),
        entry: default_entry(),
        style: Some("style.css".into()),
        permissions: permissions.into_iter().map(String::from).collect(),
        contributes,
        min_app_version: Some("0.3.0".into()),
        homepage: None,
        tags: vec![request.template],
    };
    let mut files = source_files(&manifest, script, "/* Optional plugin styles. */\n".into())?;
    files.readme_md.push_str("\nEdit plugin.json, index.js, and style.css in Plugin Development, then reload the plugin to try your changes.\n");
    Ok((manifest, files))
}

const COMMAND_SCAFFOLD: &str = r#"module.exports = {
  activate(api) {
    api.commands.register("run", async ({ content }) => {
      if (!content) {
        api.ui.toast("The note is empty");
        return;
      }
      await api.clipboard.copy(content);
      api.ui.toast("Note copied");
    });
  }
};
"#;

const MARKDOWN_SCAFFOLD: &str = r#"module.exports = {
  activate(api) {
    api.commands.register("run", ({ content }) => {
      const lines = content.split(/\r?\n/);
      const outside = outsideFences(lines);
      const next = lines.filter((line, i) => !outside[i] || !outside[i - 1] || line.trim() || lines[i - 1].trim())
        .join(content.includes("\r\n") ? "\r\n" : "\n");
      if (next !== content) api.note.setContent(next);
      api.ui.toast(next === content ? "Blank lines are already normalized" : "Repeated blank lines removed");
    });
  }
};
"#;
