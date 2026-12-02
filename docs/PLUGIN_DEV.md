# FoldNote Plugin Development Guide

FoldNote v0.3.0 introduces a local-first Plugin System with a built-in **Plugin Marketplace**, **Developer Studio**, and **Custom Skin Contributions**.

## Quick Start (Inside FoldNote)

1. Open **Plugin Market → Dev Studio → Scaffold**.
2. Choose a template (`Command Action`, `Markdown Transform`, or `Custom Skin Pack`).
3. Enter a kebab-case Plugin ID (e.g. `my-helper`), Display Name, Author, and Description.
4. Click **Create & Open in Editor**. FoldNote creates the plugin directory under `%APPDATA%\foldnote\plugins\<plugin-id>\` and activates it immediately.
5. Edit `index.js`, `plugin.json`, or `style.css` right inside **Live Editor** and click **Save & Reload** to hot-reload.

## Directory Layout

Each plugin lives in its own folder under `%APPDATA%\foldnote\plugins\<id>\`:

```text
my-helper/
├── plugin.json   # Required manifest
├── index.js      # Required JS entry (configurable via manifest.entry)
├── style.css     # Optional CSS injected while plugin is enabled
└── README.md     # Optional documentation
```

You can also install any local plugin folder via **Plugins → Installed → Install Local**.

## Manifest Schema (`plugin.json`)

```json
{
  "id": "my-helper",
  "name": "My Helper",
  "version": "0.1.0",
  "description": "Short description of what this plugin does",
  "author": "Your Name",
  "category": "productivity",
  "entry": "index.js",
  "style": "style.css",
  "permissions": ["note:read", "note:write", "ui:toolbar", "ui:panel", "storage"],
  "contributes": {
    "commands": [
      {
        "id": "run",
        "title": "Run Helper",
        "description": "Transform the active note"
      }
    ],
    "toolbarButtons": [
      {
        "id": "helper-btn",
        "commandId": "run",
        "title": "Helper"
      }
    ],
    "skins": []
  },
  "minAppVersion": "0.3.0",
  "tags": ["markdown", "utility"]
}
```

### Supported Permissions

| Permission | Capability |
| --- | --- |
| `note:read` | `api.note.getContent()` |
| `note:write` | `api.note.setContent()`, `api.note.append()`, `api.note.prepend()` |
| `ui:toolbar` | Display contributed buttons in the Expanded Workbench plugin strip |
| `ui:panel` | `api.ui.showPanel(title, markdown)` |
| `clipboard:write` | `api.clipboard.copy(text)` |
| `archive:write` | `api.archive.save(content, message)` |
| `storage` | `api.storage.get()` and `api.storage.set(data)` |
| `theme:register` | Contribute custom skins via `contributes.skins` |

## Runtime API (`index.js`)

Export `activate(api)` (and optional `deactivate()`) via `module.exports`:

```js
module.exports = {
  activate(api) {
    api.commands.register("run", async () => {
      const content = api.note.getContent();
      const prev = (await api.storage.get()) || { runs: 0 };
      const runs = (prev.runs || 0) + 1;
      await api.storage.set({ runs });

      api.ui.showPanel(
        "Helper Output",
        `# Helper Report\n\n- Characters: **${content.length}**\n- Total runs: **${runs}**`
      );
      api.ui.toast(`Run #${runs} complete`);
    });
  },
  deactivate() {
    // Optional cleanup hook
  },
};
```

## Contributing a Custom Skin via Plugin

Include one or more `SkinDefinition` objects in `contributes.skins` and declare `"theme:register"` in `permissions`. When the plugin is enabled, its skins appear automatically in **Skin Studio** under the **Plugin** filter and in the Settings quick-swatch strip. Disabling or uninstalling the plugin cleanly falls back to the base theme if that skin was active.
