import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Blocks,
  Check,
  Code2,
  Download,
  FolderInput,
  FolderOpen,
  Play,
  Plus,
  RefreshCw,
  Save,
  Search,
  Shield,
  Sparkles,
  Star,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import type {
  InstalledPlugin,
  MarketplacePluginEntry,
  PluginRuntimeLog,
  PluginScaffoldRequest,
  PluginScaffoldTemplate,
  PluginSourceFiles,
} from "../types";

interface PluginHubModalProps {
  installed: InstalledPlugin[];
  marketplace: MarketplacePluginEntry[];
  logs: PluginRuntimeLog[];
  expanded: boolean;
  onRefreshMarketplace: (query?: string, category?: string) => Promise<void>;
  onInstallMarketplace: (pluginId: string) => Promise<void>;
  onInstallLocal: (sourceDir: string) => Promise<void>;
  onUninstall: (pluginId: string) => Promise<void>;
  onToggleEnabled: (pluginId: string, enabled: boolean) => Promise<void>;
  onReloadPlugins: () => Promise<void>;
  onScaffoldPlugin: (req: PluginScaffoldRequest) => Promise<InstalledPlugin | null>;
  onGetSource: (pluginId: string) => Promise<PluginSourceFiles | null>;
  onSaveSource: (pluginId: string, files: PluginSourceFiles) => Promise<InstalledPlugin | null>;
  onRunCommand: (pluginId: string, commandId: string) => Promise<void>;
  onClearLogs: () => void;
  onOpenPluginsDir: () => Promise<void>;
  onToast: (message: string) => void;
  onClose: () => void;
}

type HubTab = "market" | "installed" | "dev";
type SourceTab = "scriptCode" | "manifestJson" | "styleCss" | "readmeMd";

const CATEGORIES = [
  { id: "all", label: "All" },
  { id: "featured", label: "Featured" },
  { id: "markdown", label: "Markdown" },
  { id: "productivity", label: "Productivity" },
  { id: "developer", label: "Developer" },
  { id: "editor", label: "Editor" },
  { id: "theme", label: "Skins" },
] as const;

const SDK_CHEATSHEET = `module.exports = {
  activate(api) {
    api.commands.register("my-action", async () => {
      const md = api.note.getContent();
      api.note.setContent(md + "\\n\\nHello from FoldNote Plugin!");
      api.ui.toast("Done!");
    });
  },
  deactivate() {}
};`;

export function PluginHubModal({
  installed,
  marketplace,
  logs,
  expanded,
  onRefreshMarketplace,
  onInstallMarketplace,
  onInstallLocal,
  onUninstall,
  onToggleEnabled,
  onReloadPlugins,
  onScaffoldPlugin,
  onGetSource,
  onSaveSource,
  onRunCommand,
  onClearLogs,
  onOpenPluginsDir,
  onToast,
  onClose,
}: PluginHubModalProps) {
  const [tab, setTab] = useState<HubTab>("market");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [localPath, setLocalPath] = useState("");
  const [showLocalInstall, setShowLocalInstall] = useState(false);

  // Dev Studio state
  const [devMode, setDevMode] = useState<"editor" | "scaffold" | "console">("scaffold");
  const [selectedPluginId, setSelectedPluginId] = useState<string>("");
  const [sourceTab, setSourceTab] = useState<SourceTab>("scriptCode");
  const [sourceDraft, setSourceDraft] = useState<PluginSourceFiles | null>(null);
  const [savingSource, setSavingSource] = useState(false);
  const [showSdkRef, setShowSdkRef] = useState(false);

  // Scaffold form
  const [scaffoldId, setScaffoldId] = useState("my-helper");
  const [scaffoldName, setScaffoldName] = useState("My Note Helper");
  const [scaffoldDesc, setScaffoldDesc] = useState("Custom action for FoldNote cards");
  const [scaffoldAuthor, setScaffoldAuthor] = useState("Developer");
  const [scaffoldTemplate, setScaffoldTemplate] = useState<PluginScaffoldTemplate>("command");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void onRefreshMarketplace(query || undefined, category === "all" ? undefined : category);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [query, category, onRefreshMarketplace]);

  const loadPluginForEdit = useCallback(
    async (pluginId: string) => {
      setSelectedPluginId(pluginId);
      setDevMode("editor");
      setTab("dev");
      const files = await onGetSource(pluginId);
      if (files) setSourceDraft(files);
    },
    [onGetSource]
  );

  useEffect(() => {
    if (tab === "dev" && devMode === "editor" && !selectedPluginId && installed.length > 0) {
      void loadPluginForEdit(installed[0].manifest.id);
    }
  }, [tab, devMode, selectedPluginId, installed, loadPluginForEdit]);

  const selectedPlugin = useMemo(
    () => installed.find((p) => p.manifest.id === selectedPluginId) ?? null,
    [installed, selectedPluginId]
  );

  async function handleInstall(pluginId: string) {
    setBusyId(pluginId);
    try {
      await onInstallMarketplace(pluginId);
    } finally {
      setBusyId(null);
    }
  }

  async function handleUninstall(pluginId: string) {
    setBusyId(pluginId);
    try {
      await onUninstall(pluginId);
      if (selectedPluginId === pluginId) {
        setSelectedPluginId("");
        setSourceDraft(null);
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleInstallLocal() {
    if (!localPath.trim()) return;
    setBusyId("__local__");
    try {
      await onInstallLocal(localPath.trim());
      setLocalPath("");
      setShowLocalInstall(false);
    } finally {
      setBusyId(null);
    }
  }

  async function handleScaffold() {
    if (!scaffoldId.trim() || !scaffoldName.trim()) {
      onToast("Plugin ID and Name are required");
      return;
    }
    setBusyId("__scaffold__");
    try {
      const created = await onScaffoldPlugin({
        id: scaffoldId.trim().toLowerCase(),
        name: scaffoldName.trim(),
        description: scaffoldDesc.trim() || "Custom FoldNote plugin",
        author: scaffoldAuthor.trim() || "Developer",
        template: scaffoldTemplate,
      });
      if (created) {
        await loadPluginForEdit(created.manifest.id);
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleSaveSource() {
    if (!selectedPluginId || !sourceDraft) return;
    setSavingSource(true);
    try {
      await onSaveSource(selectedPluginId, sourceDraft);
    } finally {
      setSavingSource(false);
    }
  }

  return (
    <section
      aria-label="Plugin Market & Dev Studio"
      className="fn-sheet absolute inset-0 z-[35] flex flex-col overflow-hidden"
    >
      {/* Header */}
      <header className="fn-popover-header px-3 gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Blocks size={14} style={{ color: "var(--accent)" }} className="shrink-0" />
          <h2 className="text-[12.5px] font-semibold truncate">Plugins</h2>
          <span className="fn-badge">{installed.filter((p) => p.enabled).length} active</span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {expanded && (
            <div className="fn-segments" role="tablist" aria-label="Plugin Hub views">
              <button
                type="button"
                role="tab"
                aria-selected={tab === "market"}
                aria-pressed={tab === "market"}
                onClick={() => setTab("market")}
              >
                Market
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "installed"}
                aria-pressed={tab === "installed"}
                onClick={() => setTab("installed")}
              >
                Installed ({installed.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "dev"}
                aria-pressed={tab === "dev"}
                onClick={() => setTab("dev")}
              >
                Dev Studio
              </button>
            </div>
          )}
          <button
            type="button"
            className="fn-icon"
            title="Reload plugins from disk"
            aria-label="Reload plugins"
            onClick={() => void onReloadPlugins()}
          >
            <RefreshCw size={12.5} />
          </button>
          <button
            type="button"
            className="fn-icon"
            title="Open plugins folder"
            aria-label="Open plugins folder"
            onClick={() => void onOpenPluginsDir()}
          >
            <FolderOpen size={13} />
          </button>
          <button
            type="button"
            className="fn-icon"
            onClick={onClose}
            aria-label="Close Plugin Hub"
          >
            <X size={14} />
          </button>
        </div>
      </header>

      {!expanded && (
        <div className="px-3 py-1.5 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]">
          <div className="fn-segments w-full" role="tablist" aria-label="Plugin Hub views">
            <button
              type="button"
              role="tab"
              className="flex-1"
              aria-selected={tab === "market"}
              aria-pressed={tab === "market"}
              onClick={() => setTab("market")}
            >
              Market
            </button>
            <button
              type="button"
              role="tab"
              className="flex-1"
              aria-selected={tab === "installed"}
              aria-pressed={tab === "installed"}
              onClick={() => setTab("installed")}
            >
              Installed ({installed.length})
            </button>
            <button
              type="button"
              role="tab"
              className="flex-1"
              aria-selected={tab === "dev"}
              aria-pressed={tab === "dev"}
              onClick={() => setTab("dev")}
            >
              Dev Studio
            </button>
          </div>
        </div>
      )}

      {/* TAB 1: MARKETPLACE */}
      {tab === "market" && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="px-3.5 py-2 space-y-2 border-b border-[var(--border-hairline)]">
            <div className="flex items-center gap-2">
              <div className="flex-1 flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]">
                <Search size={12} className="text-[var(--text-muted)] shrink-0" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search plugins, tags, authors..."
                  className="w-full bg-transparent text-[11.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
                />
              </div>
              <button
                type="button"
                className="fn-small-button"
                onClick={() => {
                  setTab("dev");
                  setDevMode("scaffold");
                }}
              >
                <Code2 size={11} />
                Build Plugin
              </button>
            </div>

            <div className="flex items-center gap-1 flex-wrap">
              {CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="fn-chip"
                  data-active={category === c.id}
                  onClick={() => setCategory(c.id)}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto fn-scroll p-3.5">
            {marketplace.length === 0 ? (
              <div className="fn-empty py-10">No matching plugins found.</div>
            ) : (
              <div className={`grid gap-2.5 ${expanded ? "grid-cols-2" : "grid-cols-1"}`}>
                {marketplace.map((entry) => {
                  const m = entry.manifest;
                  const isBusy = busyId === m.id;
                  return (
                    <article
                      key={m.id}
                      className="flex flex-col justify-between gap-2.5 p-3 rounded-[11px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] hover:border-[var(--border-strong)] transition-colors"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <h3 className="text-[12.5px] font-semibold text-[var(--text-primary)] truncate">
                                {m.name}
                              </h3>
                              {entry.official && (
                                <span
                                  className="fn-badge"
                                  style={{ borderColor: "var(--accent)", color: "var(--accent)" }}
                                >
                                  Official
                                </span>
                              )}
                              <span className="fn-badge fn-mono">v{m.version}</span>
                            </div>
                            <div className="flex items-center gap-2 mt-0.5 text-[10px] text-[var(--text-muted)]">
                              <span>{m.author}</span>
                              {entry.rating > 0 && (
                                <span className="inline-flex items-center gap-0.5">
                                  <Star size={9.5} fill="currentColor" />
                                  {entry.rating.toFixed(1)}
                                </span>
                              )}
                              {entry.downloads > 0 ? (
                                <span>{entry.downloads.toLocaleString()} installs</span>
                              ) : (
                                <span>Bundled</span>
                              )}
                            </div>
                          </div>

                          <div className="shrink-0">
                            {entry.installed ? (
                              <div className="flex items-center gap-1">
                                <span className="fn-small-button !cursor-default opacity-80">
                                  <Check size={11} />
                                  Installed
                                </span>
                                <button
                                  type="button"
                                  className="fn-icon !w-[22px] !h-[22px]"
                                  title="Uninstall"
                                  disabled={isBusy}
                                  onClick={() => void handleUninstall(m.id)}
                                >
                                  <Trash2 size={11.5} />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                className="fn-small-button fn-small-primary"
                                disabled={isBusy}
                                onClick={() => void handleInstall(m.id)}
                              >
                                <Download size={11} />
                                {isBusy ? "Installing..." : "Install"}
                              </button>
                            )}
                          </div>
                        </div>

                        <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                          {m.description}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)] flex-wrap">
                        <div className="flex items-center gap-1 flex-wrap">
                          <span className="fn-badge">{m.category}</span>
                          {m.contributes.commands.length > 0 && (
                            <span className="fn-badge">
                              {m.contributes.commands.length} cmd
                            </span>
                          )}
                          {m.contributes.skins.length > 0 && (
                            <span className="fn-badge">
                              +{m.contributes.skins.length} skin
                            </span>
                          )}
                        </div>
                        <span
                          className="inline-flex items-center gap-1 text-[9.5px] text-[var(--text-muted)] fn-mono"
                          title={`Permissions: ${m.permissions.join(", ") || "none"}`}
                        >
                          <Shield size={10} />
                          {m.permissions.length} perm
                        </span>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: INSTALLED PLUGINS */}
      {tab === "installed" && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="px-3.5 py-2 flex items-center justify-between gap-2 border-b border-[var(--border-hairline)]">
            <span className="text-[11px] text-[var(--text-secondary)]">
              {installed.length} installed · {installed.filter((p) => p.enabled).length} enabled
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className="fn-small-button"
                onClick={() => setShowLocalInstall((v) => !v)}
              >
                <FolderInput size={11} />
                Install Local
              </button>
              <button
                type="button"
                className="fn-small-button fn-small-primary"
                onClick={() => {
                  setTab("dev");
                  setDevMode("scaffold");
                }}
              >
                <Plus size={11} />
                New Plugin
              </button>
            </div>
          </div>

          {showLocalInstall && (
            <div className="px-3.5 py-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] space-y-1.5">
              <div className="text-[11px] text-[var(--text-secondary)]">
                Enter absolute path to a local plugin directory containing{" "}
                <code className="fn-mono">plugin.json</code>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  value={localPath}
                  onChange={(e) => setLocalPath(e.target.value)}
                  placeholder="D:\my-foldnote-plugin"
                  className="flex-1 rounded-[7px] border border-[var(--border-strong)] bg-[var(--bg-solid)] px-2.5 py-1 fn-mono text-[11px] text-[var(--text-primary)] outline-none"
                />
                <button
                  type="button"
                  className="fn-small-button fn-small-primary"
                  disabled={!localPath.trim() || busyId === "__local__"}
                  onClick={() => void handleInstallLocal()}
                >
                  Install
                </button>
              </div>
            </div>
          )}

          <div className="flex-1 min-h-0 overflow-y-auto fn-scroll p-3.5 space-y-2">
            {installed.length === 0 ? (
              <div className="fn-empty py-10 space-y-2.5">
                <p>No plugins installed yet.</p>
                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    className="fn-small-button fn-small-primary"
                    onClick={() => setTab("market")}
                  >
                    Browse Market
                  </button>
                  <button
                    type="button"
                    className="fn-small-button"
                    onClick={() => {
                      setTab("dev");
                      setDevMode("scaffold");
                    }}
                  >
                    Create Plugin
                  </button>
                </div>
              </div>
            ) : (
              installed.map((plugin) => {
                const m = plugin.manifest;
                return (
                  <div
                    key={m.id}
                    className="p-3 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <strong className="text-[12px] text-[var(--text-primary)]">
                            {m.name}
                          </strong>
                          <span className="fn-badge fn-mono">v{m.version}</span>
                          <span className="fn-badge">{plugin.source}</span>
                        </div>
                        <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                          {m.description}
                        </p>
                        {plugin.loadError && (
                          <p className="text-[10.5px] mt-1 fn-mono text-[var(--diff-del-text)]">
                            Error: {plugin.loadError}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          className="fn-small-button"
                          title="Edit source in Dev Studio"
                          onClick={() => void loadPluginForEdit(m.id)}
                        >
                          <Code2 size={11} />
                          Code
                        </button>
                        <button
                          type="button"
                          role="switch"
                          aria-label={`Toggle ${m.name}`}
                          aria-checked={plugin.enabled}
                          onClick={() => void onToggleEnabled(m.id, !plugin.enabled)}
                          className="cursor-pointer"
                        >
                          <span className="fn-switch block">
                            <span />
                          </span>
                        </button>
                        <button
                          type="button"
                          className="fn-icon"
                          title="Uninstall plugin"
                          onClick={() => void handleUninstall(m.id)}
                        >
                          <Trash2 size={12.5} />
                        </button>
                      </div>
                    </div>

                    {plugin.enabled && m.contributes.commands.length > 0 && (
                      <div className="flex items-center gap-1.5 flex-wrap pt-1.5 border-t border-[var(--border-hairline)]">
                        {m.contributes.commands.map((cmd) => (
                          <button
                            key={cmd.id}
                            type="button"
                            className="fn-small-button"
                            title={cmd.description}
                            onClick={() => {
                              void onRunCommand(m.id, cmd.id);
                            }}
                          >
                            <Play size={10} />
                            {cmd.title}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 3: DEVELOPER STUDIO */}
      {tab === "dev" && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {/* Sub-nav */}
          <div className="px-3.5 py-2 flex items-center justify-between gap-2 border-b border-[var(--border-hairline)]">
            <div className="flex items-center gap-1">
              <button
                type="button"
                className="fn-chip"
                data-active={devMode === "scaffold"}
                onClick={() => setDevMode("scaffold")}
              >
                <Sparkles size={10.5} />
                Scaffold
              </button>
              <button
                type="button"
                className="fn-chip"
                data-active={devMode === "editor"}
                onClick={() => setDevMode("editor")}
              >
                <Code2 size={10.5} />
                Live Editor
              </button>
              <button
                type="button"
                className="fn-chip"
                data-active={devMode === "console"}
                onClick={() => setDevMode("console")}
              >
                <Terminal size={10.5} />
                Console ({logs.length})
              </button>
            </div>

            <button
              type="button"
              className="fn-small-button"
              onClick={() => setShowSdkRef((v) => !v)}
            >
              {showSdkRef ? "Hide SDK" : "SDK Guide"}
            </button>
          </div>

          {showSdkRef && (
            <div className="px-3.5 py-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] space-y-1.5">
              <div className="flex items-center justify-between text-[10.5px] text-[var(--text-secondary)]">
                <span>
                  FoldNote Plugin API — <code>note</code>, <code>commands</code>,{" "}
                  <code>ui</code>, <code>clipboard</code>, <code>archive</code>,{" "}
                  <code>storage</code>
                </span>
                <span className="fn-mono text-[9.5px] text-[var(--text-muted)]">
                  docs/PLUGIN_DEV.md
                </span>
              </div>
              <pre className="p-2 rounded-[7px] bg-[var(--bg-solid)] border border-[var(--border-hairline)] fn-mono text-[10.5px] leading-relaxed overflow-x-auto text-[var(--text-primary)]">
                {SDK_CHEATSHEET}
              </pre>
            </div>
          )}

          {/* Scaffold Generator */}
          {devMode === "scaffold" && (
            <div className="flex-1 min-h-0 overflow-y-auto fn-scroll p-3.5 space-y-3">
              <div className="space-y-1">
                <h3 className="text-[12px] font-semibold text-[var(--text-primary)]">
                  Create a New Plugin Starter
                </h3>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Generates <code className="fn-mono">plugin.json</code>,{" "}
                  <code className="fn-mono">index.js</code>,{" "}
                  <code className="fn-mono">style.css</code>, and{" "}
                  <code className="fn-mono">README.md</code> directly inside your FoldNote plugins
                  directory and activates it immediately.
                </p>
              </div>

              <div className={`grid gap-2 ${expanded ? "grid-cols-3" : "grid-cols-1"}`}>
                {(
                  [
                    [
                      "command",
                      "Command Action",
                      "Registers toolbar & palette commands with Panel output",
                    ],
                    [
                      "markdown",
                      "Markdown Transform",
                      "Reads & transforms active Markdown note content",
                    ],
                    [
                      "skin",
                      "Custom Skin Pack",
                      "Contributes a custom theme into Skin Studio",
                    ],
                  ] as const
                ).map(([tpl, title, desc]) => (
                  <button
                    key={tpl}
                    type="button"
                    onClick={() => setScaffoldTemplate(tpl)}
                    className="p-2.5 rounded-[9px] border text-left transition-colors cursor-pointer"
                    style={{
                      borderColor:
                        scaffoldTemplate === tpl
                          ? "var(--accent)"
                          : "var(--border-hairline)",
                      backgroundColor:
                        scaffoldTemplate === tpl ? "var(--bg-active)" : "var(--bg-subtle)",
                    }}
                  >
                    <div className="text-[11.5px] font-semibold text-[var(--text-primary)]">
                      {title}
                    </div>
                    <p className="text-[10px] text-[var(--text-muted)] mt-0.5 leading-snug">
                      {desc}
                    </p>
                  </button>
                ))}
              </div>

              <div className={`grid gap-2.5 ${expanded ? "grid-cols-2" : "grid-cols-1"}`}>
                <label className="space-y-1">
                  <span className="text-[10.5px] text-[var(--text-secondary)]">
                    Plugin ID (kebab-case)
                  </span>
                  <input
                    value={scaffoldId}
                    onChange={(e) => setScaffoldId(e.target.value)}
                    placeholder="my-plugin"
                    className="w-full rounded-[7px] border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-2.5 py-1.5 fn-mono text-[11.5px] text-[var(--text-primary)] outline-none"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10.5px] text-[var(--text-secondary)]">Display Name</span>
                  <input
                    value={scaffoldName}
                    onChange={(e) => setScaffoldName(e.target.value)}
                    placeholder="My Note Helper"
                    className="w-full rounded-[7px] border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-[11.5px] text-[var(--text-primary)] outline-none"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10.5px] text-[var(--text-secondary)]">Author</span>
                  <input
                    value={scaffoldAuthor}
                    onChange={(e) => setScaffoldAuthor(e.target.value)}
                    placeholder="Your Name"
                    className="w-full rounded-[7px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-[11.5px] text-[var(--text-primary)] outline-none"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10.5px] text-[var(--text-secondary)]">Description</span>
                  <input
                    value={scaffoldDesc}
                    onChange={(e) => setScaffoldDesc(e.target.value)}
                    placeholder="What does your plugin do?"
                    className="w-full rounded-[7px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-[11.5px] text-[var(--text-primary)] outline-none"
                  />
                </label>
              </div>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  className="fn-small-button"
                  onClick={() => void onOpenPluginsDir()}
                >
                  <FolderOpen size={11} />
                  Open Plugins Directory
                </button>
                <button
                  type="button"
                  className="fn-small-button fn-small-primary"
                  disabled={busyId === "__scaffold__"}
                  onClick={() => void handleScaffold()}
                >
                  <Plus size={11} />
                  {busyId === "__scaffold__" ? "Creating..." : "Create & Open in Editor"}
                </button>
              </div>
            </div>
          )}

          {/* Live Code Editor */}
          {devMode === "editor" && (
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              <div className="px-3.5 py-2 flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] flex-wrap">
                <div className="flex items-center gap-2 min-w-0">
                  <select
                    value={selectedPluginId}
                    onChange={(e) => {
                      if (e.target.value) void loadPluginForEdit(e.target.value);
                    }}
                    className="rounded-[7px] border border-[var(--border-strong)] bg-[var(--bg-solid)] px-2 py-1 text-[11px] text-[var(--text-primary)] outline-none"
                  >
                    <option value="">Select installed plugin…</option>
                    {installed.map((p) => (
                      <option key={p.manifest.id} value={p.manifest.id}>
                        {p.manifest.name} ({p.manifest.id})
                      </option>
                    ))}
                  </select>

                  <div className="fn-segments">
                    {(
                      [
                        ["scriptCode", "index.js"],
                        ["manifestJson", "plugin.json"],
                        ["styleCss", "style.css"],
                        ["readmeMd", "README.md"],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={sourceTab === key}
                        onClick={() => setSourceTab(key)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  {selectedPlugin && selectedPlugin.manifest.contributes.commands[0] && (
                    <button
                      type="button"
                      className="fn-small-button"
                      onClick={() =>
                        void onRunCommand(
                          selectedPlugin.manifest.id,
                          selectedPlugin.manifest.contributes.commands[0].id
                        )
                      }
                    >
                      <Play size={10.5} />
                      Test Run
                    </button>
                  )}
                  <button
                    type="button"
                    className="fn-small-button fn-small-primary"
                    disabled={!sourceDraft || savingSource}
                    onClick={() => void handleSaveSource()}
                  >
                    <Save size={10.5} />
                    {savingSource ? "Saving..." : "Save & Reload"}
                  </button>
                </div>
              </div>

              {sourceDraft ? (
                <textarea
                  value={sourceDraft[sourceTab]}
                  onChange={(e) =>
                    setSourceDraft((prev) =>
                      prev ? { ...prev, [sourceTab]: e.target.value } : prev
                    )
                  }
                  spellCheck={false}
                  className="flex-1 min-h-0 w-full bg-[var(--bg-solid)] p-3.5 fn-mono text-[11.5px] leading-[1.65] text-[var(--text-primary)] outline-none resize-none fn-scroll select-text"
                />
              ) : (
                <div className="fn-empty flex-1 flex flex-col items-center justify-center gap-2">
                  <p>Install or scaffold a plugin to edit its source live.</p>
                  <button
                    type="button"
                    className="fn-small-button fn-small-primary"
                    onClick={() => setDevMode("scaffold")}
                  >
                    Create Starter Plugin
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Runtime Console */}
          {devMode === "console" && (
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              <div className="px-3.5 py-1.5 flex items-center justify-between border-b border-[var(--border-hairline)]">
                <span className="text-[10.5px] text-[var(--text-secondary)]">
                  Plugin Runtime Logs &amp; Errors
                </span>
                <button
                  type="button"
                  className="fn-small-button"
                  disabled={logs.length === 0}
                  onClick={onClearLogs}
                >
                  Clear
                </button>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto fn-scroll p-3 space-y-1.5 fn-mono text-[11px]">
                {logs.length === 0 ? (
                  <div className="fn-empty py-8">No runtime logs yet.</div>
                ) : (
                  logs.map((entry) => (
                    <div
                      key={entry.id}
                      className="px-2.5 py-1.5 rounded-[6px] border border-[var(--border-hairline)] flex items-start gap-2"
                      style={{
                        backgroundColor:
                          entry.level === "error"
                            ? "var(--diff-del-bg)"
                            : "var(--bg-subtle)",
                        color:
                          entry.level === "error"
                            ? "var(--diff-del-text)"
                            : "var(--text-primary)",
                      }}
                    >
                      <span className="fn-badge shrink-0">{entry.pluginId}</span>
                      <span className="flex-1 break-all">{entry.message}</span>
                      <span className="text-[9.5px] text-[var(--text-muted)] shrink-0">
                        {new Date(entry.timestamp).toLocaleTimeString()}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
