import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  AppStateSnapshot,
  ArchiveItem,
  ArchiveRevision,
  ArchiveDiff,
  RuntimeInfoSummary,
  CliContentEvent,
  ClipboardCapturedEvent,
  CustomSkinInput,
  HistoryItem,
  InstalledPlugin,
  MarketplacePluginEntry,
  PluginScaffoldRequest,
  PluginSourceFiles,
  SkinDefinition,
  ThemeMode,
  WindowMode,
  WindowModeChangedEvent,
} from "../types";
import { mockCommit, mockDiff, mockHistory, mockId, mockRevisionContent } from "./mockArchive";
import { BUILTIN_SKINS } from "./skins";
import {
  mockGetPluginSource,
  mockGetPluginStorage,
  mockInstallMarketplacePlugin,
  mockListInstalledPlugins,
  mockListMarketplacePlugins,
  mockPluginSkins,
  mockSavePluginSource,
  mockScaffoldPlugin,
  mockSetPluginEnabled,
  mockSetPluginStorage,
  mockUninstallPlugin,
} from "./mockPlugins";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

const DEFAULT_WELCOME = `# FoldNote

> Minimalist floating Markdown clipboard.

- [x] Auto-capture copied Markdown
- [ ] Double-click card to edit inline
- [ ] Switch skins or craft your own theme
- [ ] Browse Plugin Market to extend FoldNote

\`\`\`ts
const sync = true;
\`\`\``;

// Browser-only mock fallback for standalone Vite UI preview
const mockState: AppStateSnapshot = {
  content: DEFAULT_WELCOME,
  mode: "expanded",
  autoPaste: true,
  alwaysOnTop: true,
  theme: "dark",
  skinId: "dark",
  enabledPlugins: [],
  history: [
    {
      id: "mock-1",
      content: DEFAULT_WELCOME,
      preview: "FoldNote",
      createdAt: Date.now() - 120_000,
      source: "auto",
    },
  ],
  archives: [],
  activeArchiveId: null,
  launchAtStartup: false,
  miniCapsule: false,
};

const mockCustomSkins = new Map<string, SkinDefinition>();

function mockPreview(content: string) {
  const line = content.split("\n").map((s) => s.trim()).find(Boolean) ?? "";
  const title = line.replace(
    /^(?:(?:>\s*|(?:#{1,6}|\d{1,9}[.)]|[-*+]|\[[ xX]\])(?:\s+|$)))+/,
    ""
  );
  return Array.from(title).slice(0, 60).join("");
}

function pushMockHistory(content: string, source: HistoryItem["source"]) {
  if (source === "clear" || source === "cli" ? !content : !content.trim()) return;
  if (mockState.history[0]?.content === content) return;
  mockState.history = [
    {
      id: mockId(),
      content,
      preview: mockPreview(content),
      createdAt: Date.now(),
      source,
    },
    ...mockState.history,
  ].slice(0, 20);
}

export async function getAppState(): Promise<AppStateSnapshot> {
  if (!isTauriRuntime()) return structuredClone(mockState);
  return invoke<AppStateSnapshot>("get_app_state");
}

export async function setWindowMode(mode: WindowMode): Promise<WindowMode> {
  if (!isTauriRuntime()) {
    mockState.mode = mode;
    return mode;
  }
  return invoke<WindowMode>("set_window_mode", { mode });
}

export async function setAutoPaste(enabled: boolean): Promise<boolean> {
  if (!isTauriRuntime()) {
    mockState.autoPaste = enabled;
    return enabled;
  }
  return invoke<boolean>("set_auto_paste", { enabled });
}

export async function setAlwaysOnTop(enabled: boolean): Promise<boolean> {
  if (!isTauriRuntime()) {
    mockState.alwaysOnTop = enabled;
    return enabled;
  }
  return invoke<boolean>("set_always_on_top", { enabled });
}

export async function setTheme(theme: ThemeMode): Promise<ThemeMode> {
  if (!isTauriRuntime()) {
    mockState.theme = theme;
    mockState.skinId = theme;
    return theme;
  }
  return invoke<ThemeMode>("set_theme", { theme });
}

export async function saveContent(content: string): Promise<AppStateSnapshot> {
  if (!isTauriRuntime()) {
    mockState.content = content;
    return structuredClone(mockState);
  }
  return invoke<AppStateSnapshot>("save_content", { content });
}

export async function pasteFromClipboard(): Promise<AppStateSnapshot> {
  if (!isTauriRuntime()) {
    const text = await navigator.clipboard.readText();
    if (!text.trim()) throw new Error("Clipboard is empty");
    mockState.activeArchiveId = null;
    if (text !== mockState.content) {
      pushMockHistory(mockState.content, "manual");
      mockState.content = text;
    }
    return structuredClone(mockState);
  }
  return invoke<AppStateSnapshot>("paste_from_clipboard");
}

export async function copyToClipboard(content: string): Promise<AppStateSnapshot> {
  if (!isTauriRuntime()) {
    await navigator.clipboard.writeText(content);
    mockState.content = content;
    return structuredClone(mockState);
  }
  return invoke<AppStateSnapshot>("copy_to_clipboard", { content });
}

export async function cutToClipboard(content: string): Promise<AppStateSnapshot> {
  if (!isTauriRuntime()) {
    await navigator.clipboard.writeText(content);
    mockState.activeArchiveId = null;
    pushMockHistory(content, "cut");
    mockState.content = "";
    return structuredClone(mockState);
  }
  return invoke<AppStateSnapshot>("cut_to_clipboard", { content });
}

export async function restoreHistoryItem(id: string): Promise<AppStateSnapshot> {
  if (!isTauriRuntime()) {
    const found = mockState.history.find((h) => h.id === id);
    if (!found) throw new Error("History item not found");
    if (mockState.content.trim() && mockState.content !== found.content) {
      pushMockHistory(mockState.content, "edit");
    }
    mockState.activeArchiveId = null;
    mockState.content = found.content;
    return structuredClone(mockState);
  }
  return invoke<AppStateSnapshot>("restore_history_item", { id });
}

export async function clearHistory(): Promise<AppStateSnapshot> {
  if (!isTauriRuntime()) {
    mockState.history = [];
    return structuredClone(mockState);
  }
  return invoke<AppStateSnapshot>("clear_history");
}

function mockItem(id: string): ArchiveItem {
  const item = mockState.archives.find((a) => a.id === id);
  if (!item) throw new Error("Archive item not found");
  return item;
}

function saveMockArchive(
  content: string,
  existing?: ArchiveItem,
  message?: string,
  link = false,
  force = false
) {
  if (!content.trim()) throw new Error("Cannot archive empty content");
  const id = existing?.id ?? mockId();
  const now = Date.now();
  const item: ArchiveItem = {
    id,
    content,
    preview: mockPreview(content),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    ...mockCommit(id, content, message, force),
  };
  const archives = [item, ...mockState.archives.filter((a) => a.id !== id)];
  const evicted = archives[500];
  if (evicted) {
    mockCommit(evicted.id, null, `Delete archive ${evicted.id}`);
    if (mockState.activeArchiveId === evicted.id) mockState.activeArchiveId = null;
  }
  mockState.archives = archives.slice(0, 500);
  if (link) mockState.activeArchiveId = id;
  if (mockState.activeArchiveId === id) mockState.content = content;
  return structuredClone(mockState);
}

export async function archiveNote(
  content: string,
  options: { message?: string; createNew?: boolean } = {}
): Promise<AppStateSnapshot> {
  if (isTauriRuntime()) return invoke("archive_note", { content, ...options });
  const existing = options.createNew
    ? undefined
    : mockState.archives.find((a) => a.id === mockState.activeArchiveId) ??
      mockState.archives.find((a) => a.content === content);
  return saveMockArchive(content, existing, options.message, true);
}

export async function updateArchiveItem(
  id: string,
  content: string,
  message?: string
): Promise<AppStateSnapshot> {
  if (isTauriRuntime()) return invoke("update_archive_item", { id, content, message });
  return saveMockArchive(content, mockItem(id), message);
}

export async function clearContent(): Promise<AppStateSnapshot> {
  if (isTauriRuntime()) return invoke("clear_content");
  pushMockHistory(mockState.content, "clear");
  mockState.activeArchiveId = null;
  mockState.content = "";
  return structuredClone(mockState);
}

export async function detachActiveArchive(): Promise<AppStateSnapshot> {
  if (isTauriRuntime()) return invoke("detach_active_archive");
  mockState.activeArchiveId = null;
  return structuredClone(mockState);
}

export async function getArchiveHistory(id: string): Promise<ArchiveRevision[]> {
  return isTauriRuntime() ? invoke("get_archive_history", { id }) : mockHistory(id);
}

export async function getArchiveRevisionContent(id: string, hash: string): Promise<string> {
  return isTauriRuntime()
    ? invoke("get_archive_revision_content", { id, hash })
    : mockRevisionContent(id, hash);
}

export async function getArchiveDiff(
  id: string,
  hash: string,
  compareTo?: string
): Promise<ArchiveDiff> {
  return isTauriRuntime()
    ? invoke("get_archive_diff", { id, hash, compareTo })
    : mockDiff(id, hash, compareTo);
}

export async function rollbackArchiveItem(id: string, hash: string): Promise<AppStateSnapshot> {
  if (isTauriRuntime()) return invoke("rollback_archive_item", { id, hash });
  return saveMockArchive(
    mockRevisionContent(id, hash),
    mockItem(id),
    `Revert to ${hash.slice(0, 7)}`,
    false,
    true
  );
}

export async function setLaunchAtStartup(enabled: boolean): Promise<boolean> {
  if (isTauriRuntime()) return invoke("set_launch_at_startup", { enabled });
  mockState.launchAtStartup = enabled;
  return enabled;
}

export async function setMiniCapsule(enabled: boolean): Promise<boolean> {
  if (isTauriRuntime()) return invoke("set_mini_capsule", { enabled });
  mockState.miniCapsule = enabled;
  return enabled;
}

export async function getRuntimeInfo(): Promise<RuntimeInfoSummary> {
  if (isTauriRuntime()) return invoke("get_runtime_info");
  return {
    ipcPort: null,
    ipcActive: false,
    dataDir: "browser-mock://foldnote",
    archiveRepoDir: "browser-mock://foldnote/archive-repo",
    skinsDir: "browser-mock://foldnote/skins",
    pluginsDir: "browser-mock://foldnote/plugins",
    gitBackend: "fallback",
  };
}

export async function restoreArchiveItem(id: string): Promise<AppStateSnapshot> {
  if (!isTauriRuntime()) {
    const found = mockState.archives.find((a) => a.id === id);
    if (!found) throw new Error("Archive item not found");
    if (mockState.content.trim() && mockState.content !== found.content) {
      pushMockHistory(mockState.content, "edit");
    }
    mockState.activeArchiveId = id;
    mockState.content = found.content;
    return structuredClone(mockState);
  }
  return invoke<AppStateSnapshot>("restore_archive_item", { id });
}

export async function deleteArchiveItem(id: string): Promise<AppStateSnapshot> {
  if (!isTauriRuntime()) {
    mockItem(id);
    mockCommit(id, null, `Delete archive ${id}`);
    if (mockState.activeArchiveId === id) mockState.activeArchiveId = null;
    mockState.archives = mockState.archives.filter((a) => a.id !== id);
    return structuredClone(mockState);
  }
  return invoke<AppStateSnapshot>("delete_archive_item", { id });
}

export async function copyArchiveItem(id: string): Promise<void> {
  if (!isTauriRuntime()) {
    const found = mockState.archives.find((a) => a.id === id);
    if (!found) throw new Error("Archive item not found");
    await navigator.clipboard.writeText(found.content);
    return;
  }
  await invoke<void>("copy_archive_item", { id });
}

export async function copyPlainText(content: string): Promise<void> {
  if (isTauriRuntime()) return invoke("copy_plain_text", { content });
  return navigator.clipboard.writeText(content);
}

export async function archiveHistoryItem(id: string): Promise<AppStateSnapshot> {
  if (isTauriRuntime()) return invoke("archive_history_item", { id });
  const item = mockState.history.find((h) => h.id === id);
  if (!item) throw new Error("History item not found");
  if (mockState.archives.some((a) => a.content === item.content)) return structuredClone(mockState);
  return saveMockArchive(item.content);
}

export async function startWindowDrag(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>("start_window_drag");
}

/* ==================== Skin System IPC ==================== */

function listAllMockSkins(): SkinDefinition[] {
  const custom = Array.from(mockCustomSkins.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  const pluginSkins = mockPluginSkins(mockState.enabledPlugins);
  return [...BUILTIN_SKINS, ...custom, ...pluginSkins].map((s) => structuredClone(s));
}

function slugifySkinId(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return cleaned || `custom-${Date.now().toString(36)}`;
}

export async function listSkins(): Promise<SkinDefinition[]> {
  if (isTauriRuntime()) return invoke<SkinDefinition[]>("list_skins");
  return listAllMockSkins();
}

export async function setSkin(skinId: string): Promise<AppStateSnapshot> {
  if (isTauriRuntime()) return invoke<AppStateSnapshot>("set_skin", { skinId });
  const skin = listAllMockSkins().find((s) => s.id === skinId);
  if (!skin) throw new Error(`Skin '${skinId}' not found`);
  mockState.skinId = skin.id;
  mockState.theme = skin.base;
  return structuredClone(mockState);
}

export async function saveCustomSkin(skin: CustomSkinInput): Promise<SkinDefinition> {
  if (isTauriRuntime()) return invoke<SkinDefinition>("save_custom_skin", { skin });
  const name = skin.name.trim();
  if (!name) throw new Error("Skin name is required");
  let id = skin.id?.trim() ? slugifySkinId(skin.id) : slugifySkinId(name);
  if (BUILTIN_SKINS.some((b) => b.id === id)) {
    id = `custom-${id}`;
  }
  const now = Date.now();
  const prev = mockCustomSkins.get(id);
  const saved: SkinDefinition = {
    id,
    name,
    description: skin.description?.trim() || "Custom FoldNote skin",
    author: skin.author?.trim() || "You",
    base: skin.base,
    builtin: false,
    source: "custom",
    tokens: structuredClone(skin.tokens),
    customCss: skin.customCss ?? "",
    createdAt: prev?.createdAt ?? now,
    updatedAt: now,
  };
  mockCustomSkins.set(id, saved);
  return structuredClone(saved);
}

export async function deleteCustomSkin(skinId: string): Promise<AppStateSnapshot> {
  if (isTauriRuntime()) return invoke<AppStateSnapshot>("delete_custom_skin", { skinId });
  const existing = mockCustomSkins.get(skinId);
  if (!existing) throw new Error("Custom skin not found");
  mockCustomSkins.delete(skinId);
  if (mockState.skinId === skinId) {
    mockState.skinId = existing.base;
    mockState.theme = existing.base;
  }
  return structuredClone(mockState);
}

export async function importSkinJson(json: string): Promise<SkinDefinition> {
  if (isTauriRuntime()) return invoke<SkinDefinition>("import_skin_json", { json });
  const parsed = JSON.parse(json) as Partial<CustomSkinInput>;
  if (!parsed || typeof parsed !== "object" || !parsed.name || !parsed.tokens) {
    throw new Error("Invalid skin JSON format");
  }
  return saveCustomSkin({
    id: parsed.id,
    name: parsed.name,
    description: parsed.description,
    author: parsed.author,
    base: parsed.base === "light" ? "light" : "dark",
    tokens: parsed.tokens,
    customCss: parsed.customCss,
  });
}

export async function exportSkinJson(skinId: string): Promise<string> {
  if (isTauriRuntime()) return invoke<string>("export_skin_json", { skinId });
  const found = listAllMockSkins().find((s) => s.id === skinId);
  if (!found) throw new Error("Skin not found");
  return JSON.stringify(found, null, 2);
}

/* ==================== Plugin System & Marketplace IPC ==================== */

export async function listInstalledPlugins(): Promise<InstalledPlugin[]> {
  if (isTauriRuntime()) return invoke<InstalledPlugin[]>("list_installed_plugins");
  return mockListInstalledPlugins();
}

export async function listMarketplacePlugins(
  query?: string,
  category?: string
): Promise<MarketplacePluginEntry[]> {
  if (isTauriRuntime())
    return invoke<MarketplacePluginEntry[]>("list_marketplace_plugins", { query, category });
  return mockListMarketplacePlugins(query, category);
}

export async function installMarketplacePlugin(pluginId: string): Promise<InstalledPlugin> {
  if (isTauriRuntime()) return invoke<InstalledPlugin>("install_marketplace_plugin", { pluginId });
  const plugin = mockInstallMarketplacePlugin(pluginId);
  if (!mockState.enabledPlugins.includes(pluginId)) {
    mockState.enabledPlugins = [...mockState.enabledPlugins, pluginId];
  }
  return plugin;
}

export async function installLocalPlugin(sourceDir: string): Promise<InstalledPlugin> {
  if (isTauriRuntime()) return invoke<InstalledPlugin>("install_local_plugin", { sourceDir });
  throw new Error("Local directory install requires the desktop Tauri runtime");
}

export async function uninstallPlugin(pluginId: string): Promise<AppStateSnapshot> {
  if (isTauriRuntime()) return invoke<AppStateSnapshot>("uninstall_plugin", { pluginId });
  const active = listAllMockSkins().find((s) => s.id === mockState.skinId);
  mockUninstallPlugin(pluginId);
  mockState.enabledPlugins = mockState.enabledPlugins.filter((id) => id !== pluginId);
  if (active?.source === `plugin:${pluginId}`) {
    mockState.skinId = mockState.theme;
  }
  return structuredClone(mockState);
}

export async function setPluginEnabled(
  pluginId: string,
  enabled: boolean
): Promise<AppStateSnapshot> {
  if (isTauriRuntime()) return invoke<AppStateSnapshot>("set_plugin_enabled", { pluginId, enabled });
  const active = listAllMockSkins().find((s) => s.id === mockState.skinId);
  mockSetPluginEnabled(pluginId, enabled);
  if (enabled) {
    if (!mockState.enabledPlugins.includes(pluginId)) {
      mockState.enabledPlugins = [...mockState.enabledPlugins, pluginId];
    }
  } else {
    mockState.enabledPlugins = mockState.enabledPlugins.filter((id) => id !== pluginId);
    if (active?.source === `plugin:${pluginId}`) {
      mockState.skinId = mockState.theme;
    }
  }
  return structuredClone(mockState);
}

export async function reloadPlugins(): Promise<InstalledPlugin[]> {
  if (isTauriRuntime()) return invoke<InstalledPlugin[]>("reload_plugins");
  return mockListInstalledPlugins();
}

export async function scaffoldPlugin(request: PluginScaffoldRequest): Promise<InstalledPlugin> {
  if (isTauriRuntime()) return invoke<InstalledPlugin>("scaffold_plugin", { request });
  const plugin = mockScaffoldPlugin(request);
  if (!mockState.enabledPlugins.includes(plugin.manifest.id)) {
    mockState.enabledPlugins = [...mockState.enabledPlugins, plugin.manifest.id];
  }
  return plugin;
}

export async function getPluginSource(pluginId: string): Promise<PluginSourceFiles> {
  if (isTauriRuntime()) return invoke<PluginSourceFiles>("get_plugin_source", { pluginId });
  return mockGetPluginSource(pluginId);
}

export async function savePluginSource(
  pluginId: string,
  files: PluginSourceFiles
): Promise<InstalledPlugin> {
  if (isTauriRuntime())
    return invoke<InstalledPlugin>("save_plugin_source", { pluginId, files });
  return mockSavePluginSource(pluginId, files);
}

export async function getPluginStorage(pluginId: string): Promise<unknown> {
  if (isTauriRuntime()) return invoke<unknown>("get_plugin_storage", { pluginId });
  return mockGetPluginStorage(pluginId);
}

export async function setPluginStorage(pluginId: string, data: unknown): Promise<void> {
  if (isTauriRuntime()) return invoke<void>("set_plugin_storage", { pluginId, data });
  mockSetPluginStorage(pluginId, data);
}

export async function openDataSubdir(kind: "plugins" | "skins" | "data"): Promise<string> {
  if (isTauriRuntime()) return invoke<string>("open_data_subdir", { kind });
  return `browser-mock://foldnote/${kind}`;
}

export async function subscribeBackendEvents(handlers: {
  onCliContentReceived: (payload: CliContentEvent) => void;
  onClipboardCaptured: (payload: ClipboardCapturedEvent) => void;
  onWindowModeChanged: (payload: WindowModeChangedEvent) => void;
  onStateUpdated: (payload: AppStateSnapshot) => void;
  onSkinsUpdated?: (payload: SkinDefinition[]) => void;
  onPluginsUpdated?: (payload: InstalledPlugin[]) => void;
}): Promise<UnlistenFn> {
  if (!isTauriRuntime()) {
    return () => {};
  }

  const subscriptions = await Promise.allSettled([
    listen<CliContentEvent>("cli-content-received", (e) => handlers.onCliContentReceived(e.payload)),
    listen<ClipboardCapturedEvent>("clipboard-captured", (e) =>
      handlers.onClipboardCaptured(e.payload)
    ),
    listen<WindowModeChangedEvent>("window-mode-changed", (e) =>
      handlers.onWindowModeChanged(e.payload)
    ),
    listen<AppStateSnapshot>("state-updated", (e) => handlers.onStateUpdated(e.payload)),
    listen<SkinDefinition[]>("skins-updated", (e) => handlers.onSkinsUpdated?.(e.payload)),
    listen<InstalledPlugin[]>("plugins-updated", (e) => handlers.onPluginsUpdated?.(e.payload)),
  ]);

  const unsubscribe = () => {
    for (const subscription of subscriptions) {
      if (subscription.status === "fulfilled") subscription.value();
    }
  };
  const failed = subscriptions.find((result) => result.status === "rejected");
  if (failed?.status === "rejected") {
    unsubscribe();
    throw failed.reason;
  }
  return unsubscribe;
}
