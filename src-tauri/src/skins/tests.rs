use super::*;

fn input(id: Option<&str>, name: &str) -> CustomSkinInput {
    CustomSkinInput {
        id: id.map(str::to_owned),
        name: name.into(),
        description: Some("Editorial test".into()),
        author: Some("FoldNote".into()),
        base: ThemeMode::Light,
        tokens: builtin_skins()[1].tokens.clone(),
        custom_css: Some(".fn-card { opacity: 0.95; }".into()),
    }
}

#[test]
fn builtins_have_the_expected_ids_names_bases_and_palette_anchors() {
    let skins = builtin_skins();
    assert_eq!(skins.len(), 8);
    for (skin, (id, name, base, bg, text, accent)) in skins.iter().zip([
        (
            "dark",
            "Obsidian",
            ThemeMode::Dark,
            "#111111",
            "#f5f5f5",
            "#f5f5f5",
        ),
        (
            "light",
            "Paper",
            ThemeMode::Light,
            "#ffffff",
            "#111111",
            "#111111",
        ),
        (
            "sepia",
            "Parchment",
            ThemeMode::Light,
            "#faf5eb",
            "#2c241b",
            "#b4532a",
        ),
        (
            "nord",
            "Nordic Frost",
            ThemeMode::Dark,
            "#1d232e",
            "#eceff4",
            "#7cc4d9",
        ),
        (
            "matcha",
            "Matcha Mist",
            ThemeMode::Light,
            "#f3f6f1",
            "#1d2b22",
            "#3a7d5c",
        ),
        (
            "midnight",
            "Midnight Ink",
            ThemeMode::Dark,
            "#0f1424",
            "#e8eeff",
            "#7c9eff",
        ),
        (
            "rose",
            "Blush Quartz",
            ThemeMode::Light,
            "#fdf5f6",
            "#2b1c22",
            "#c24d6e",
        ),
        (
            "amber",
            "Phosphor",
            ThemeMode::Dark,
            "#161411",
            "#f5ebd6",
            "#f2a93b",
        ),
    ]) {
        assert_eq!(skin.id, id);
        assert_eq!(skin.name, name);
        assert_eq!(skin.base, base);
        assert_eq!(skin.tokens.bg_solid, bg);
        assert_eq!(skin.tokens.text_primary, text);
        assert_eq!(skin.tokens.accent, accent);
        assert!(skin.builtin);
        assert_eq!(skin.source, "builtin");
        let wire = serde_json::to_value(skin).unwrap();
        assert_eq!(wire["tokens"].as_object().unwrap().len(), 30);
        assert_eq!(wire["tokens"]["bgSolid"], bg);
        assert_eq!(
            serde_json::from_value::<SkinDefinition>(wire).unwrap(),
            *skin
        );
    }
    assert_eq!(skins[0].tokens.bg_surface, "rgba(17, 17, 17, 0.96)");
    assert_eq!(skins[1].tokens.bg_surface, "rgba(255, 255, 255, 0.97)");
}

#[test]
fn custom_skin_crud_persists_newest_first_and_preserves_creation_time() {
    let dir = tempfile::tempdir().unwrap();
    let dir = dir.path();
    let first = save_custom_skin(dir, input(None, "  Evening Paper  ")).unwrap();
    assert_eq!(first.id, "evening-paper");
    assert_eq!(first.name, "Evening Paper");
    assert_eq!(first.source, "custom");
    let second = save_custom_skin(dir, input(Some("v2"), "Another Skin")).unwrap();
    let edited = save_custom_skin(dir, input(Some(&first.id), "Revised Paper")).unwrap();
    assert_eq!(edited.created_at, first.created_at);
    assert!(edited.updated_at > first.updated_at);
    let list = list_all_skins(dir, &[]).unwrap();
    assert_eq!(&list[..8], builtin_skins());
    assert_eq!(list[8], edited);
    assert_eq!(list[9], second);
    let disk: SkinDefinition =
        serde_json::from_slice(&fs::read(skin_path(dir, &first.id)).unwrap()).unwrap();
    assert_eq!(disk, edited);
    delete_custom_skin(dir, &edited.id).unwrap();
    assert!(export_skin_json(dir, &[], &edited.id).is_err());
    assert_eq!(list_all_skins(dir, &[]).unwrap().len(), 9);
}

#[test]
fn import_accepts_both_formats_and_replaces_claimed_provenance() {
    let dir = tempfile::tempdir().unwrap();
    let dir = dir.path();
    let builtin_json = export_skin_json(dir, &[], "dark").unwrap();
    assert!(builtin_json.contains("\n  \"tokens\": {"));
    let imported = import_skin_json(dir, &builtin_json).unwrap();
    assert_eq!(imported.id, "custom-dark");
    assert_eq!(imported.source, "custom");
    assert!(!imported.builtin);
    assert!(imported.created_at > 0);
    assert_eq!(imported.tokens, builtin_skins()[0].tokens);
    let input_json = serde_json::to_string(&input(Some(""), "墨色")).unwrap();
    let imported = import_skin_json(dir, &input_json).unwrap();
    assert!(imported.id.starts_with("custom-"));
    assert_eq!(
        serde_json::from_str::<SkinDefinition>(&export_skin_json(dir, &[], &imported.id).unwrap())
            .unwrap(),
        imported,
    );
    assert!(import_skin_json(dir, "[]").is_err());
}

#[test]
fn invalid_names_ids_and_corrupt_files_do_not_shadow_builtins() {
    let dir = tempfile::tempdir().unwrap();
    let dir = dir.path();
    for id in [
        "dark", "DARK", "../other", "a/b", r"a\b", "a..b", "COM1", "aux", " x",
    ] {
        assert!(
            save_custom_skin(dir, input(Some(id), "Demo")).is_err(),
            "{id}"
        );
        assert!(delete_custom_skin(dir, id).is_err(), "{id}");
    }
    assert!(save_custom_skin(dir, input(Some(&"a".repeat(65)), "Demo")).is_err());
    assert!(save_custom_skin(dir, input(None, " \t")).is_err());
    assert!(save_custom_skin(dir, input(None, &"墨".repeat(81))).is_err());
    let path = skin_path(dir, "broken");
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, "{bad").unwrap();
    assert_eq!(list_all_skins(dir, &[]).unwrap(), builtin_skins());
}
