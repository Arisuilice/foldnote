import { useEffect, useMemo, useState } from "react";
import {
  Check,
  Copy,
  Download,
  FolderOpen,
  Palette,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { CustomSkinInput, SkinDefinition, SkinTokens, ThemeMode } from "../types";
import {
  BUILTIN_SKINS,
  DEFAULT_FONT_MONO,
  DEFAULT_FONT_SANS,
  DEFAULT_FONT_SERIF,
  toHexColor,
  withAlpha,
} from "../lib/skins";

interface SkinStudioModalProps {
  skins: SkinDefinition[];
  activeSkinId: string;
  expanded: boolean;
  onSelectSkin: (skinId: string) => Promise<void>;
  onSaveCustomSkin: (input: CustomSkinInput, applyAfter?: boolean) => Promise<SkinDefinition | null>;
  onDeleteCustomSkin: (skinId: string) => Promise<void>;
  onImportSkinJson: (json: string) => Promise<SkinDefinition | null>;
  onExportSkinJson: (skinId: string) => Promise<string | null>;
  onOpenSkinsDir: () => Promise<void>;
  onPreviewSkin: (skin: SkinDefinition | null) => void;
  onToast: (message: string) => void;
  onClose: () => void;
}

type StudioTab = "gallery" | "editor";
type GalleryFilter = "all" | "dark" | "light" | "custom" | "plugin";

interface DraftState {
  editingId?: string;
  name: string;
  description: string;
  author: string;
  base: ThemeMode;
  surfaceOpacity: number;
  tokens: SkinTokens;
  customCss: string;
}

function parseOpacity(bgSurface: string): number {
  const m = bgSurface.match(/rgba\([^,]+,[^,]+,[^,]+,\s*([0-9.]+)\s*\)/i);
  if (!m) return 0.96;
  const n = Number(m[1]);
  return Number.isFinite(n) ? Math.max(0.65, Math.min(1, n)) : 0.96;
}

function parsePx(value: string, fallback: number): number {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

function draftFromSkin(skin: SkinDefinition, asNew: boolean): DraftState {
  return {
    editingId: asNew ? undefined : skin.id,
    name: asNew ? `${skin.name} Custom` : skin.name,
    description: asNew ? `Customized from ${skin.name}` : skin.description,
    author: asNew ? "You" : skin.author || "You",
    base: skin.base,
    surfaceOpacity: parseOpacity(skin.tokens.bgSurface),
    tokens: structuredClone(skin.tokens),
    customCss: skin.customCss || "",
  };
}

function MiniCardPreview({ skin }: { skin: SkinDefinition }) {
  const t = skin.tokens;
  const radius = Math.min(12, Math.max(4, Math.round(parsePx(t.cardRadius, 14) * 0.65)));
  return (
    <div
      className="w-full h-[86px] p-2.5 flex flex-col justify-between overflow-hidden select-none"
      style={{
        backgroundColor: t.bgSolid,
        border: `1px solid ${t.borderHairline}`,
        borderRadius: `${radius}px`,
        boxShadow: t.pillShadow,
      }}
    >
      <div
        className="flex items-center justify-between pb-1"
        style={{ borderBottom: `1px solid ${t.borderHairline}` }}
      >
        <div className="flex items-center gap-1.5">
          <span
            className="w-[6px] h-[6px] rounded-full"
            style={{ backgroundColor: t.liveDot }}
          />
          <span
            className="h-[4px] w-[26px] rounded-full"
            style={{ backgroundColor: t.textMuted, opacity: 0.65 }}
          />
        </div>
        <div className="flex items-center gap-1">
          <span
            className="w-[5px] h-[5px] rounded-full"
            style={{ backgroundColor: t.borderStrong }}
          />
          <span
            className="w-[5px] h-[5px] rounded-full"
            style={{ backgroundColor: t.accent }}
          />
        </div>
      </div>

      <div className="space-y-1 my-0.5">
        <div
          className="h-[5px] w-[58%] rounded-full"
          style={{ backgroundColor: t.textPrimary }}
        />
        <div
          className="h-[4px] w-[84%] rounded-full"
          style={{ backgroundColor: t.textSecondary, opacity: 0.7 }}
        />
        <div className="flex items-center gap-1.5">
          <span
            className="h-[9px] w-[9px] rounded-[2.5px] inline-flex items-center justify-center shrink-0"
            style={{ backgroundColor: t.checkboxCheckedBg }}
          >
            <span
              className="w-[3.5px] h-[3.5px] rounded-[1px]"
              style={{ backgroundColor: t.checkboxCheckedTick }}
            />
          </span>
          <span
            className="h-[4px] w-[42%] rounded-full"
            style={{ backgroundColor: t.textMuted, opacity: 0.8 }}
          />
        </div>
      </div>

      <div className="flex items-center justify-between">
        <span
          className="h-[10px] w-[28px] rounded-full"
          style={{ backgroundColor: t.bgSubtle, border: `1px solid ${t.borderHairline}` }}
        />
        <span
          className="h-[13px] px-2 rounded-full inline-flex items-center text-[7.5px] font-semibold leading-none"
          style={{ backgroundColor: t.btnPrimaryBg, color: t.btnPrimaryText }}
        >
          Copy
        </span>
      </div>
    </div>
  );
}

function ColorTokenField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (nextHex: string) => void;
}) {
  const hex = toHexColor(value, "#888888");
  return (
    <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] hover:border-[var(--border-strong)] transition-colors">
      <span className="text-[11px] text-[var(--text-secondary)] truncate">{label}</span>
      <span className="flex items-center gap-1.5 shrink-0">
        <span className="fn-mono text-[10px] text-[var(--text-muted)] uppercase">{hex}</span>
        <span
          className="relative w-[18px] h-[18px] rounded-[5px] border border-[var(--border-strong)] overflow-hidden shrink-0 cursor-pointer"
          style={{ backgroundColor: hex }}
        >
          <input
            type="color"
            value={hex}
            onChange={(e) => onChange(e.target.value)}
            className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
          />
        </span>
      </span>
    </label>
  );
}

export function SkinStudioModal({
  skins,
  activeSkinId,
  expanded,
  onSelectSkin,
  onSaveCustomSkin,
  onDeleteCustomSkin,
  onImportSkinJson,
  onExportSkinJson,
  onOpenSkinsDir,
  onPreviewSkin,
  onToast,
  onClose,
}: SkinStudioModalProps) {
  const [tab, setTab] = useState<StudioTab>("gallery");
  const [filter, setFilter] = useState<GalleryFilter>("all");
  const [showImport, setShowImport] = useState(false);
  const [importText, setImportText] = useState("");
  const [livePreview, setLivePreview] = useState(true);
  const [saving, setSaving] = useState(false);

  const activeSkin = useMemo(
    () => skins.find((s) => s.id === activeSkinId) ?? skins[0] ?? BUILTIN_SKINS[0],
    [skins, activeSkinId]
  );

  const [draft, setDraft] = useState<DraftState>(() => draftFromSkin(activeSkin, true));

  const previewSkinObj = useMemo<SkinDefinition>(
    () => ({
      id: draft.editingId || "preview-draft",
      name: draft.name || "Untitled Skin",
      description: draft.description || "Custom skin",
      author: draft.author || "You",
      base: draft.base,
      builtin: false,
      source: "custom",
      tokens: draft.tokens,
      customCss: draft.customCss,
      createdAt: 0,
      updatedAt: 0,
    }),
    [draft]
  );

  useEffect(() => {
    if (tab === "editor" && livePreview) {
      onPreviewSkin(previewSkinObj);
    } else {
      onPreviewSkin(null);
    }
  }, [tab, livePreview, previewSkinObj, onPreviewSkin]);

  useEffect(() => {
    return () => onPreviewSkin(null);
  }, [onPreviewSkin]);

  const filteredSkins = useMemo(() => {
    return skins.filter((s) => {
      if (filter === "all") return true;
      if (filter === "dark") return s.base === "dark";
      if (filter === "light") return s.base === "light";
      if (filter === "custom") return s.source === "custom";
      if (filter === "plugin") return s.source.startsWith("plugin:");
      return true;
    });
  }, [skins, filter]);

  function openNewFrom(skin: SkinDefinition, asNew: boolean) {
    setDraft(draftFromSkin(skin, asNew));
    setTab("editor");
  }

  function updateToken<K extends keyof SkinTokens>(key: K, value: SkinTokens[K]) {
    setDraft((prev) => ({
      ...prev,
      tokens: { ...prev.tokens, [key]: value },
    }));
  }

  function updateSolidAndSurface(hex: string) {
    setDraft((prev) => ({
      ...prev,
      tokens: {
        ...prev.tokens,
        bgSolid: hex,
        bgSurface: withAlpha(hex, prev.surfaceOpacity),
      },
    }));
  }

  function updateOpacity(opacity: number) {
    setDraft((prev) => ({
      ...prev,
      surfaceOpacity: opacity,
      tokens: {
        ...prev.tokens,
        bgSurface: withAlpha(prev.tokens.bgSolid, opacity),
      },
    }));
  }

  function updateAccent(hex: string) {
    setDraft((prev) => ({
      ...prev,
      tokens: {
        ...prev.tokens,
        accent: hex,
        checkboxCheckedBg: hex,
        checkboxCheckedBorder: hex,
        bgActive: withAlpha(hex, prev.base === "dark" ? 0.18 : 0.13),
      },
    }));
  }

  async function handleSave(applyAfter: boolean) {
    if (!draft.name.trim()) {
      onToast("Please enter a skin name");
      return;
    }
    setSaving(true);
    try {
      const saved = await onSaveCustomSkin(
        {
          id: draft.editingId,
          name: draft.name.trim(),
          description: draft.description.trim() || "Custom FoldNote skin",
          author: draft.author.trim() || "You",
          base: draft.base,
          tokens: draft.tokens,
          customCss: draft.customCss,
        },
        applyAfter
      );
      if (saved) {
        onPreviewSkin(null);
        setTab("gallery");
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleImport() {
    if (!importText.trim()) return;
    const imported = await onImportSkinJson(importText);
    if (imported) {
      setImportText("");
      setShowImport(false);
    }
  }

  async function handleExport(skinId: string) {
    const json = await onExportSkinJson(skinId);
    if (!json) return;
    try {
      await navigator.clipboard.writeText(json);
      onToast("Skin JSON copied to clipboard");
    } catch {
      onToast("Exported skin JSON");
    }
  }

  const radiusNum = parsePx(draft.tokens.cardRadius, 14);
  const blurNum = parsePx(draft.tokens.backdropBlur, 24);

  return (
    <section
      aria-label="Skin Studio"
      className="fn-sheet absolute inset-0 z-[35] flex flex-col overflow-hidden"
    >
      {/* Header */}
      <header className="fn-popover-header px-3 gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Palette size={14} style={{ color: "var(--accent)" }} className="shrink-0" />
          <h2 className="text-[12.5px] font-semibold truncate">Skin Studio</h2>
          {expanded && <span className="fn-badge">{skins.length}</span>}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <div className="fn-segments" role="tablist" aria-label="Skin Studio views">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "gallery"}
              aria-pressed={tab === "gallery"}
              onClick={() => setTab("gallery")}
            >
              Gallery
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "editor"}
              aria-pressed={tab === "editor"}
              onClick={() => setTab("editor")}
            >
              Customize
            </button>
          </div>
          <button
            type="button"
            className="fn-icon"
            title="Open skins folder"
            aria-label="Open skins folder"
            onClick={() => void onOpenSkinsDir()}
          >
            <FolderOpen size={13} />
          </button>
          <button
            type="button"
            className="fn-icon"
            onClick={onClose}
            aria-label="Close Skin Studio"
          >
            <X size={14} />
          </button>
        </div>
      </header>

      {tab === "gallery" ? (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {/* Toolbar */}
          <div className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)]">
            <div className="flex items-center gap-1 flex-wrap">
              {(
                [
                  ["all", "All"],
                  ["dark", "Dark"],
                  ["light", "Light"],
                  ["custom", "Custom"],
                  ["plugin", "Plugin"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className="fn-chip"
                  data-active={filter === id}
                  onClick={() => setFilter(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className="fn-small-button"
                onClick={() => setShowImport((v) => !v)}
              >
                <Upload size={11} />
                Import
              </button>
              <button
                type="button"
                className="fn-small-button fn-small-primary"
                onClick={() => openNewFrom(activeSkin, true)}
              >
                <Plus size={11} />
                New Skin
              </button>
            </div>
          </div>

          {/* Import JSON drawer */}
          {showImport && (
            <div className="px-3.5 py-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] space-y-2">
              <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                <span>Paste Skin JSON to import as a custom skin</span>
                <button
                  type="button"
                  className="text-[10.5px] underline cursor-pointer"
                  onClick={() => setShowImport(false)}
                >
                  Cancel
                </button>
              </div>
              <textarea
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                rows={3}
                placeholder='{"name":"My Skin","base":"dark","tokens":{...}}'
                className="w-full rounded-[7px] border border-[var(--border-strong)] bg-[var(--bg-solid)] px-2.5 py-1.5 fn-mono text-[11px] text-[var(--text-primary)] outline-none resize-none"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  className="fn-small-button fn-small-primary"
                  disabled={!importText.trim()}
                  onClick={() => void handleImport()}
                >
                  Import &amp; Save
                </button>
              </div>
            </div>
          )}

          {/* Skin Grid */}
          <div className="flex-1 min-h-0 overflow-y-auto fn-scroll p-3.5">
            {filteredSkins.length === 0 ? (
              <div className="fn-empty py-10 space-y-2">
                <p>No skins in this category yet.</p>
                <button
                  type="button"
                  className="fn-small-button"
                  onClick={() => openNewFrom(activeSkin, true)}
                >
                  <Plus size={11} />
                  Create Custom Skin
                </button>
              </div>
            ) : (
              <div
                className={`grid gap-2.5 ${
                  expanded ? "grid-cols-3" : "grid-cols-2"
                }`}
              >
                {filteredSkins.map((skin) => {
                  const isActive = skin.id === activeSkinId;
                  const isCustom = skin.source === "custom";
                  const isPlugin = skin.source.startsWith("plugin:");
                  return (
                    <div
                      key={skin.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => void onSelectSkin(skin.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          void onSelectSkin(skin.id);
                        }
                      }}
                      className="group relative flex flex-col gap-2 p-2 rounded-[11px] border text-left transition-all cursor-pointer"
                      style={{
                        borderColor: isActive
                          ? "var(--accent)"
                          : "var(--border-hairline)",
                        backgroundColor: isActive
                          ? "var(--bg-active)"
                          : "var(--bg-subtle)",
                      }}
                    >
                      <MiniCardPreview skin={skin} />

                      <div className="min-w-0 px-0.5">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[11.5px] font-semibold truncate text-[var(--text-primary)]">
                            {skin.name}
                          </span>
                          {isActive && (
                            <span
                              className="w-[16px] h-[16px] rounded-full inline-flex items-center justify-center shrink-0"
                              style={{
                                backgroundColor: "var(--btn-primary-bg)",
                                color: "var(--btn-primary-text)",
                              }}
                            >
                              <Check size={10} strokeWidth={2.5} />
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-[var(--text-muted)] truncate mt-0.5">
                          {skin.description}
                        </p>
                      </div>

                      <div
                        className="flex items-center justify-between gap-1 px-0.5 pt-1 border-t border-[var(--border-hairline)]"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <span className="fn-badge">
                          {isCustom ? "Custom" : isPlugin ? "Plugin" : skin.base}
                        </span>
                        <div className="flex items-center gap-0.5">
                          {isCustom && (
                            <button
                              type="button"
                              className="fn-icon !w-[20px] !h-[20px]"
                              title="Edit custom skin"
                              onClick={() => openNewFrom(skin, false)}
                            >
                              <Sparkles size={11} />
                            </button>
                          )}
                          <button
                            type="button"
                            className="fn-icon !w-[20px] !h-[20px]"
                            title="Duplicate & customize"
                            onClick={() => openNewFrom(skin, true)}
                          >
                            <Copy size={11} />
                          </button>
                          <button
                            type="button"
                            className="fn-icon !w-[20px] !h-[20px]"
                            title="Export JSON to clipboard"
                            onClick={() => void handleExport(skin.id)}
                          >
                            <Download size={11} />
                          </button>
                          {isCustom && (
                            <button
                              type="button"
                              className="fn-icon !w-[20px] !h-[20px]"
                              title="Delete custom skin"
                              onClick={() => void onDeleteCustomSkin(skin.id)}
                            >
                              <Trash2 size={11} />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Custom Skin Editor */
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div
            className={`flex-1 min-h-0 overflow-y-auto fn-scroll p-3.5 ${
              expanded ? "grid grid-cols-[1.15fr_0.85fr] gap-4" : "space-y-3"
            }`}
          >
            {/* Left / Main Controls */}
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[10.5px] text-[var(--text-secondary)]">Skin Name</span>
                  <input
                    value={draft.name}
                    onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
                    placeholder="My Studio Theme"
                    className="w-full rounded-[7px] border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-[11.5px] text-[var(--text-primary)] outline-none"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10.5px] text-[var(--text-secondary)]">Base Preset</span>
                  <div className="flex items-center gap-1.5">
                    <div className="fn-segments flex-1">
                      {(["dark", "light"] as const).map((b) => (
                        <button
                          key={b}
                          type="button"
                          className="flex-1"
                          aria-pressed={draft.base === b}
                          onClick={() => setDraft((p) => ({ ...p, base: b }))}
                        >
                          {b === "dark" ? "Dark" : "Light"}
                        </button>
                      ))}
                    </div>
                  </div>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[10.5px] text-[var(--text-secondary)]">Description</span>
                  <input
                    value={draft.description}
                    onChange={(e) => setDraft((p) => ({ ...p, description: e.target.value }))}
                    placeholder="Short mood description"
                    className="w-full rounded-[7px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-[11.5px] text-[var(--text-primary)] outline-none"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10.5px] text-[var(--text-secondary)]">Clone From</span>
                  <select
                    value=""
                    onChange={(e) => {
                      const found = skins.find((s) => s.id === e.target.value);
                      if (found) setDraft((prev) => ({ ...draftFromSkin(found, true), editingId: prev.editingId, name: prev.name }));
                    }}
                    className="w-full rounded-[7px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-1.5 text-[11.5px] text-[var(--text-primary)] outline-none"
                  >
                    <option value="">Load preset palette…</option>
                    {skins.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.base})
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {/* Color Grid */}
              <div className="space-y-1.5">
                <div className="text-[10.5px] font-medium text-[var(--text-secondary)]">
                  Color Palette
                </div>
                <div className={`grid gap-1.5 ${expanded ? "grid-cols-2" : "grid-cols-1"}`}>
                  <ColorTokenField
                    label="Surface / Solid"
                    value={draft.tokens.bgSolid}
                    onChange={updateSolidAndSurface}
                  />
                  <ColorTokenField
                    label="Subtle Panel"
                    value={draft.tokens.bgSubtle}
                    onChange={(hex) => updateToken("bgSubtle", hex)}
                  />
                  <ColorTokenField
                    label="Primary Ink"
                    value={draft.tokens.textPrimary}
                    onChange={(hex) => updateToken("textPrimary", hex)}
                  />
                  <ColorTokenField
                    label="Secondary Ink"
                    value={draft.tokens.textSecondary}
                    onChange={(hex) => updateToken("textSecondary", hex)}
                  />
                  <ColorTokenField
                    label="Accent"
                    value={draft.tokens.accent}
                    onChange={updateAccent}
                  />
                  <ColorTokenField
                    label="Hairline Border"
                    value={draft.tokens.borderHairline}
                    onChange={(hex) => updateToken("borderHairline", hex)}
                  />
                  <ColorTokenField
                    label="Primary Button"
                    value={draft.tokens.btnPrimaryBg}
                    onChange={(hex) => {
                      updateToken("btnPrimaryBg", hex);
                      updateToken("btnPrimaryHover", hex);
                    }}
                  />
                  <ColorTokenField
                    label="Button Text"
                    value={draft.tokens.btnPrimaryText}
                    onChange={(hex) => updateToken("btnPrimaryText", hex)}
                  />
                  <ColorTokenField
                    label="Live Dot"
                    value={draft.tokens.liveDot}
                    onChange={(hex) => updateToken("liveDot", hex)}
                  />
                  <ColorTokenField
                    label="Strong Border"
                    value={draft.tokens.borderStrong}
                    onChange={(hex) => updateToken("borderStrong", hex)}
                  />
                </div>
              </div>

              {/* Surface Geometry & Typography */}
              <div className="grid grid-cols-3 gap-2 pt-1">
                <label className="space-y-1">
                  <div className="flex justify-between text-[10px] text-[var(--text-secondary)]">
                    <span>Opacity</span>
                    <span className="fn-mono">{Math.round(draft.surfaceOpacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.75}
                    max={1}
                    step={0.01}
                    value={draft.surfaceOpacity}
                    onChange={(e) => updateOpacity(Number(e.target.value))}
                    className="w-full accent-[var(--accent)]"
                  />
                </label>

                <label className="space-y-1">
                  <div className="flex justify-between text-[10px] text-[var(--text-secondary)]">
                    <span>Radius</span>
                    <span className="fn-mono">{radiusNum}px</span>
                  </div>
                  <input
                    type="range"
                    min={6}
                    max={22}
                    step={1}
                    value={radiusNum}
                    onChange={(e) => updateToken("cardRadius", `${e.target.value}px`)}
                    className="w-full accent-[var(--accent)]"
                  />
                </label>

                <label className="space-y-1">
                  <div className="flex justify-between text-[10px] text-[var(--text-secondary)]">
                    <span>Blur</span>
                    <span className="fn-mono">{blurNum}px</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={32}
                    step={2}
                    value={blurNum}
                    onChange={(e) => updateToken("backdropBlur", `${e.target.value}px`)}
                    className="w-full accent-[var(--accent)]"
                  />
                </label>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] text-[var(--text-secondary)]">Typography</span>
                <div className="fn-segments">
                  {(
                    [
                      ["Sans", DEFAULT_FONT_SANS],
                      ["Serif", DEFAULT_FONT_SERIF],
                      ["Mono", DEFAULT_FONT_MONO],
                    ] as const
                  ).map(([label, font]) => (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={draft.tokens.fontFamily === font}
                      onClick={() => updateToken("fontFamily", font)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Right / Preview + Custom CSS */}
            <div className="space-y-3 flex flex-col">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10.5px] font-medium text-[var(--text-secondary)]">
                    Live Preview
                  </span>
                  <label className="inline-flex items-center gap-1.5 text-[10.5px] text-[var(--text-secondary)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={livePreview}
                      onChange={(e) => setLivePreview(e.target.checked)}
                    />
                    Apply live to window
                  </label>
                </div>
                <MiniCardPreview skin={previewSkinObj} />
              </div>

              <label className="flex-1 flex flex-col space-y-1 min-h-[120px]">
                <div className="flex items-center justify-between text-[10.5px] text-[var(--text-secondary)]">
                  <span>Custom CSS (Optional)</span>
                  <span className="fn-mono text-[9.5px] text-[var(--text-muted)]">
                    .md-prose, .fn-dock
                  </span>
                </div>
                <textarea
                  value={draft.customCss}
                  onChange={(e) => setDraft((p) => ({ ...p, customCss: e.target.value }))}
                  spellCheck={false}
                  placeholder={`/* Optional CSS overrides */\n.md-prose h1 { color: var(--accent); }`}
                  className="flex-1 min-h-[110px] w-full rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-2.5 fn-mono text-[11px] leading-relaxed text-[var(--text-primary)] outline-none resize-none"
                />
              </label>
            </div>
          </div>

          {/* Editor Footer */}
          <footer className="px-3.5 py-2.5 border-t border-[var(--border-hairline)] flex items-center justify-between gap-2 bg-[var(--bg-solid)]">
            <button
              type="button"
              className="fn-small-button"
              onClick={() => {
                onPreviewSkin(null);
                setTab("gallery");
              }}
            >
              Back to Gallery
            </button>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className="fn-small-button"
                disabled={saving}
                onClick={() => void handleSave(false)}
              >
                Save Only
              </button>
              <button
                type="button"
                className="fn-small-button fn-small-primary"
                disabled={saving}
                onClick={() => void handleSave(true)}
              >
                <Check size={11} />
                {draft.editingId ? "Update & Apply" : "Save & Apply"}
              </button>
            </div>
          </footer>
        </div>
      )}
    </section>
  );
}
