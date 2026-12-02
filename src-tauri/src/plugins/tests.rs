use super::*;
use crate::state::ThemeMode;

fn request(template: &str) -> PluginScaffoldRequest {
    PluginScaffoldRequest {
        id: format!("test-{template}"),
        name: format!("Demo {template}"),
        description: "Custom plugin for testing".into(),
        author: "Tester".into(),
        template: template.into(),
    }
}

fn select_skin(data_dir: &Path, store: &mut Store, id: &str) {
    let mut next = store.snapshot.clone();
    let available = skins::list_all_skins(data_dir, &next.enabled_plugins).unwrap();
    assert!(available.iter().any(|skin| skin.id == id));
    next.skin_id = id.into();
    skins::sync_active_skin(&mut next, &available);
    store.commit(next).unwrap();
}

#[test]
fn marketplace_install_update_enable_disable_and_uninstall_round_trip() {
    let dir = tempfile::tempdir().unwrap();
    let dir = dir.path();
    let mut store = Store::open(dir.join("state.json")).unwrap();
    let entries = list_marketplace_plugins(dir, None, None).unwrap();
    assert_eq!(entries.len(), 7);
    assert!(entries.iter().all(|item| item.official && !item.installed));
    assert_eq!(
        list_marketplace_plugins(dir, None, Some("featured"))
            .unwrap()
            .len(),
        5
    );
    let results = list_marketplace_plugins(dir, Some("tOc"), Some("markdown")).unwrap();
    assert_eq!(results.len(), 1);
    assert_eq!(results[0].manifest.id, "markdown-toc");
    for entry in &entries {
        let id = &entry.manifest.id;
        let plugin = install_marketplace_plugin(dir, id).unwrap();
        assert_eq!(plugin.source, "marketplace");
        assert_eq!(plugin.manifest, entry.manifest);
        assert!(plugin.load_error.is_none());
        assert!(plugin.script_code.contains("module.exports = {"));
        assert!(plugin.script_code.contains("activate(api)"));
        assert!(Path::new(&plugin.install_dir).join(README).is_file());
        assert!(Path::new(&plugin.install_dir).join(META).is_file());
    }
    let id = "word-stats";
    set_plugin_enabled(dir, &mut store, id, true).unwrap();
    set_plugin_enabled(dir, &mut store, id, true).unwrap();
    assert_eq!(
        Store::open(dir.join("state.json"))
            .unwrap()
            .snapshot
            .enabled_plugins,
        [id]
    );
    let installed = list_installed_plugins(dir, &store.snapshot.enabled_plugins).unwrap();
    let plugin = installed
        .iter()
        .find(|plugin| plugin.manifest.id == id)
        .unwrap();
    assert!(plugin.enabled);
    let mut source = get_plugin_source(dir, id).unwrap();
    let mut manifest = plugin.manifest.clone();
    manifest.version = "0.8.0".into();
    source.manifest_json = serde_json::to_string(&manifest).unwrap();
    save_plugin_source(dir, id, source).unwrap();
    let entry = list_marketplace_plugins(dir, Some(id), None)
        .unwrap()
        .remove(0);
    assert!(entry.installed && entry.update_available);
    assert_eq!(entry.installed_version.as_deref(), Some("0.8.0"));
    let updated = install_marketplace_plugin(dir, id).unwrap();
    assert_eq!(updated.installed_at, plugin.installed_at);
    assert!(updated.updated_at > plugin.updated_at);
    assert!(!list_marketplace_plugins(dir, Some(id), None).unwrap()[0].update_available);
    set_plugin_enabled(dir, &mut store, id, false).unwrap();
    assert!(store.snapshot.enabled_plugins.is_empty());
    uninstall_plugin(dir, &mut store, id).unwrap();
    assert!(!plugin_path(dir, id).unwrap().exists());
    assert!(!list_marketplace_plugins(dir, Some(id), None).unwrap()[0].installed);
    assert!(set_plugin_enabled(dir, &mut store, id, true).is_err());
    assert!(install_marketplace_plugin(dir, "not-a-plugin").is_err());
}

#[test]
fn disabling_and_uninstalling_the_provider_persists_the_matching_fallback() {
    let dir = tempfile::tempdir().unwrap();
    let dir = dir.path();
    let mut store = Store::open(dir.join("state.json")).unwrap();
    let id = "skin-cyberpunk";
    install_marketplace_plugin(dir, id).unwrap();
    assert_eq!(skins::list_all_skins(dir, &[]).unwrap().len(), 8);
    set_plugin_enabled(dir, &mut store, id, true).unwrap();
    let skin_id = "plugin-cyberpunk-neon";
    select_skin(dir, &mut store, skin_id);
    let json = skins::export_skin_json(dir, &store.snapshot.enabled_plugins, skin_id).unwrap();
    let skin: SkinDefinition = serde_json::from_str(&json).unwrap();
    assert_eq!(skin.source, "plugin:skin-cyberpunk");
    assert!(!skin.builtin);
    assert_eq!(skin.tokens.bg_solid, "#0d0b1a");
    set_plugin_enabled(dir, &mut store, id, false).unwrap();
    assert_eq!(store.snapshot.skin_id, "dark");
    assert_eq!(store.snapshot.theme, ThemeMode::Dark);
    assert_eq!(
        skins::list_all_skins(dir, &store.snapshot.enabled_plugins)
            .unwrap()
            .len(),
        8
    );

    let mut source = get_plugin_source(dir, id).unwrap();
    let mut manifest = parse_manifest(&source.manifest_json, Some(id)).unwrap();
    manifest.contributes.skins[0].base = ThemeMode::Light;
    source.manifest_json = serde_json::to_string(&manifest).unwrap();
    save_plugin_source(dir, id, source).unwrap();
    set_plugin_enabled(dir, &mut store, id, true).unwrap();
    select_skin(dir, &mut store, skin_id);
    uninstall_plugin(dir, &mut store, id).unwrap();
    let snapshot = Store::open(dir.join("state.json")).unwrap().snapshot;
    assert_eq!(snapshot.skin_id, "light");
    assert_eq!(snapshot.theme, ThemeMode::Light);
    assert!(snapshot.enabled_plugins.is_empty());
}

#[test]
fn uninstall_restores_the_package_when_state_cannot_be_saved() {
    let dir = tempfile::tempdir().unwrap();
    let dir = dir.path();
    let state_path = dir.join("state.json");
    let mut store = Store::open(state_path.clone()).unwrap();
    let id = "skin-cyberpunk";
    let plugin = install_marketplace_plugin(dir, id).unwrap();
    set_plugin_enabled(dir, &mut store, id, true).unwrap();
    select_skin(dir, &mut store, "plugin-cyberpunk-neon");
    fs::remove_file(&state_path).unwrap();
    fs::create_dir(&state_path).unwrap();
    assert!(uninstall_plugin(dir, &mut store, id).is_err());
    assert_eq!(store.snapshot.skin_id, "plugin-cyberpunk-neon");
    assert_eq!(
        get_plugin_source(dir, id).unwrap().script_code,
        plugin.script_code
    );
}

#[test]
fn local_install_rejects_traversal_absolute_paths_and_manifest_collisions() {
    let source = tempfile::tempdir().unwrap();
    let dest = tempfile::tempdir().unwrap();
    let mut manifest = catalog::entries()[0].manifest.clone();
    manifest.id = "local-test".into();
    let manifest_path = source.path().join(MANIFEST);
    for path in [
        "../index.js",
        r"dir\..\index.js",
        "/index.js",
        r"C:\index.js",
        "C:index.js",
        r"\\server\index.js",
        "index.js:other",
        "plugin.json/sub.js",
        "readme.MD",
        ".foldnote-meta.json",
        "aux.js",
    ] {
        manifest.entry = path.into();
        atomic_json(&manifest_path, &manifest).unwrap();
        assert!(
            install_local_plugin(dest.path(), source.path()).is_err(),
            "{path}"
        );
    }
    manifest.entry = "scripts/index.js".into();
    manifest.style = Some("../outside.css".into());
    atomic_json(&manifest_path, &manifest).unwrap();
    assert!(install_local_plugin(dest.path(), source.path()).is_err());
    assert!(!dest.path().join("plugins").exists());

    manifest.style = Some(r"themes\main.css".into());
    atomic_json(&manifest_path, &manifest).unwrap();
    write_text(
        &source.path().join("scripts/index.js"),
        "module.exports = { activate(api) {} };\n",
    )
    .unwrap();
    write_text(&source.path().join("themes/main.css"), "/* local style */").unwrap();
    write_text(&source.path().join(README), "Local README").unwrap();
    let plugin = install_local_plugin(dest.path(), source.path()).unwrap();
    assert_eq!(plugin.source, "local");
    assert_eq!(plugin.style_css.as_deref(), Some("/* local style */"));
    assert!(plugin.load_error.is_none());
    assert_eq!(
        get_plugin_source(dest.path(), &manifest.id)
            .unwrap()
            .readme_md,
        "Local README"
    );
}

#[test]
fn local_install_rejects_entry_symlinks_outside_the_source() {
    let source = tempfile::tempdir().unwrap();
    let outside = tempfile::tempdir().unwrap();
    let script = outside.path().join("outside.js");
    fs::write(&script, "outside").unwrap();
    let entry = source.path().join("index.js");
    #[cfg(windows)]
    if let Err(e) = std::os::windows::fs::symlink_file(&script, &entry) {
        if e.raw_os_error() == Some(1314) {
            return; // Creating symlinks requires Windows Developer Mode or elevation.
        }
        panic!("{e}");
    }
    #[cfg(unix)]
    std::os::unix::fs::symlink(&script, &entry).unwrap();
    let manifest = &catalog::entries()[0].manifest;
    atomic_json(&source.path().join(MANIFEST), manifest).unwrap();
    let error = install_local_plugin(outside.path(), source.path()).unwrap_err();
    assert!(error.contains("inside the plugin directory"), "{error}");
}

#[test]
fn scaffolds_have_complete_editable_packages() {
    let dir = tempfile::tempdir().unwrap();
    for template in ["command", "markdown", "skin"] {
        let req = request(template);
        let id = req.id.clone();
        let plugin = scaffold_plugin(dir.path(), req.clone()).unwrap();
        assert_eq!(plugin.source, "scaffold");
        assert!(plugin.script_code.contains("module.exports = {"));
        assert!(plugin.script_code.contains("api.commands.register(\"run\""));
        assert!(plugin.load_error.is_none());
        assert_eq!(plugin.manifest.contributes.commands[0].id, "run");
        assert_eq!(
            plugin.manifest.contributes.skins.len(),
            usize::from(template == "skin")
        );
        let path = Path::new(&plugin.install_dir);
        for name in [MANIFEST, META, README, "index.js", "style.css"] {
            assert!(path.join(name).is_file(), "{name}");
        }
        assert!(get_plugin_source(dir.path(), &id)
            .unwrap()
            .readme_md
            .contains("## Commands"));
        assert!(scaffold_plugin(dir.path(), req).is_err());
    }
    assert!(scaffold_plugin(dir.path(), request("invalid-template")).is_err());
    for id in ["Xy", "a", "-abc", "plugins/abc", "con"] {
        let mut req = request("command");
        req.id = id.into();
        assert!(scaffold_plugin(dir.path(), req).is_err(), "{id}");
    }
}

#[test]
fn source_edits_publish_together_and_reject_invalid_manifests() {
    let dir = tempfile::tempdir().unwrap();
    let dir = dir.path();
    let plugin = scaffold_plugin(dir, request("command")).unwrap();
    let asset = Path::new(&plugin.install_dir).join("assets/example.md");
    write_text(&asset, "Plugin example").unwrap();
    let id = &plugin.manifest.id;
    let original = get_plugin_source(dir, id).unwrap();
    let mut edited = original.clone();
    let mut manifest = plugin.manifest.clone();
    manifest.id = "renamed".into();
    edited.manifest_json = serde_json::to_string(&manifest).unwrap();
    assert!(save_plugin_source(dir, id, edited.clone()).is_err());
    manifest.id = id.clone();
    manifest.entry = "../external.js".into();
    edited.manifest_json = serde_json::to_string(&manifest).unwrap();
    assert!(save_plugin_source(dir, id, edited.clone()).is_err());
    edited.manifest_json = "{bad".into();
    assert!(save_plugin_source(dir, id, edited.clone()).is_err());
    assert_eq!(get_plugin_source(dir, id).unwrap(), original);

    manifest.entry = "lib/main.js".into();
    manifest.style = Some("style/main.css".into());
    edited.manifest_json = serde_json::to_string(&manifest).unwrap();
    edited.script_code = "module.exports = { activate(api) { api.ui.toast('edited'); } };".into();
    edited.style_css = "/* edited */".into();
    edited.readme_md = "# Edited".into();
    let saved = save_plugin_source(dir, id, edited.clone()).unwrap();
    assert_eq!(saved.manifest, manifest);
    assert_eq!(saved.installed_at, plugin.installed_at);
    assert!(saved.updated_at > plugin.updated_at);
    assert_eq!(saved.source, "scaffold");
    assert_eq!(get_plugin_source(dir, id).unwrap(), edited);
    assert!(Path::new(&saved.install_dir).join("lib/main.js").is_file());
    assert_eq!(fs::read_to_string(asset).unwrap(), "Plugin example");

    fs::remove_file(Path::new(&saved.install_dir).join("lib/main.js")).unwrap();
    assert!(list_installed_plugins(dir, &[]).unwrap()[0]
        .load_error
        .is_some());
    assert!(get_plugin_source(dir, id).unwrap().script_code.is_empty());
}

#[test]
fn source_editor_persists_css_for_a_plugin_without_a_style_field() {
    let dir = tempfile::tempdir().unwrap();
    let id = "word-stats";
    install_marketplace_plugin(dir.path(), id).unwrap();
    let mut edited = get_plugin_source(dir.path(), id).unwrap();
    edited.style_css = "/* added in studio */".into();
    let saved = save_plugin_source(dir.path(), id, edited).unwrap();
    assert_eq!(saved.manifest.style.as_deref(), Some("style.css"));
    assert_eq!(saved.style_css.as_deref(), Some("/* added in studio */"));
    assert_eq!(
        get_plugin_source(dir.path(), id).unwrap().style_css,
        "/* added in studio */"
    );
}

#[test]
fn plugin_storage_is_isolated_and_accepts_any_json_value() {
    let dir = tempfile::tempdir().unwrap();
    let dir = dir.path();
    assert_eq!(
        get_plugin_storage(dir, "first").unwrap(),
        serde_json::json!({})
    );
    let value = serde_json::json!({"greeting":"你好","list":[true, null, 42]});
    set_plugin_storage(dir, "first", &value).unwrap();
    set_plugin_storage(dir, "second", &Value::Null).unwrap();
    assert_eq!(get_plugin_storage(dir, "first").unwrap(), value);
    assert_eq!(get_plugin_storage(dir, "second").unwrap(), Value::Null);
    assert!(get_plugin_storage(dir, "../first").is_err());
    assert!(set_plugin_storage(dir, "a/b", &value).is_err());
    assert!(open_data_subdir("../data").is_err());
}
