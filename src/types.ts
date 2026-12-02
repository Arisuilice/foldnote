export type WindowMode = "collapsed" | "compact" | "expanded";
export type ThemeMode = "light" | "dark";
export type HistorySource = "auto" | "manual" | "edit" | "cut" | "clear" | "cli";
export type ExpandedLayout = "edit" | "split" | "preview";

export interface HistoryItem {
  id: string;
  content: string;
  preview: string;
  createdAt: number;
  source: HistorySource;
}

export interface ArchiveItem {
  id: string;
  content: string;
  preview: string;
  createdAt: number;
  updatedAt: number;
  versionCount: number;
  headCommit: string | null;
}

export interface AppStateSnapshot {
  content: string;
  mode: WindowMode;
  autoPaste: boolean;
  alwaysOnTop: boolean;
  theme: ThemeMode;
  skinId: string;
  enabledPlugins: string[];
  history: HistoryItem[];
  archives: ArchiveItem[];
  activeArchiveId: string | null;
  launchAtStartup: boolean;
  miniCapsule: boolean;
}

export interface ClipboardCapturedEvent {
  content: string;
  previousContent: string;
  historyItem: HistoryItem | null;
  timestamp: number;
}

export interface WindowModeChangedEvent {
  mode: WindowMode;
}

export interface CliContentEvent extends ClipboardCapturedEvent {
  title: string | null;
  archiveId: string | null;
}

export interface ArchiveRevision {
  hash: string;
  shortHash: string;
  message: string;
  timestamp: number;
  additions: number;
  deletions: number;
}

export type DiffLineKind = "context" | "added" | "removed";

export interface DiffLine {
  kind: DiffLineKind;
  text: string;
  oldLine: number | null;
  newLine: number | null;
}

export interface ArchiveDiff {
  fromHash: string | null;
  toHash: string;
  additions: number;
  deletions: number;
  lines: DiffLine[];
}

export interface RuntimeInfoSummary {
  ipcPort: number | null;
  ipcActive: boolean;
  dataDir: string;
  archiveRepoDir: string;
  skinsDir?: string;
  pluginsDir?: string;
  gitBackend: "git" | "fallback";
}

/* ==================== Skin System ==================== */

export interface SkinTokens {
  bgSurface: string;
  bgSolid: string;
  bgSubtle: string;
  bgHover: string;
  bgActive: string;
  borderHairline: string;
  borderStrong: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  btnPrimaryBg: string;
  btnPrimaryText: string;
  btnPrimaryHover: string;
  liveDot: string;
  idleDot: string;
  diffAddBg: string;
  diffAddText: string;
  diffDelBg: string;
  diffDelText: string;
  checkboxBorder: string;
  checkboxCheckedBg: string;
  checkboxCheckedBorder: string;
  checkboxCheckedTick: string;
  cardShadow: string;
  pillShadow: string;
  cardRadius: string;
  fontFamily: string;
  monoFontFamily: string;
  backdropBlur: string;
}

export interface SkinDefinition {
  id: string;
  name: string;
  description: string;
  author: string;
  base: ThemeMode;
  builtin: boolean;
  source: string;
  tokens: SkinTokens;
  customCss: string;
  createdAt: number;
  updatedAt: number;
}

export interface CustomSkinInput {
  id?: string;
  name: string;
  description?: string;
  author?: string;
  base: ThemeMode;
  tokens: SkinTokens;
  customCss?: string;
}

/* ==================== Plugin System ==================== */

export type PluginCategory =
  | "editor"
  | "productivity"
  | "markdown"
  | "theme"
  | "developer"
  | "utility";

export interface PluginCommandContribution {
  id: string;
  title: string;
  description: string;
  shortcut?: string | null;
  icon?: string | null;
}

export interface PluginToolbarButton {
  id: string;
  commandId: string;
  title: string;
  icon?: string | null;
}

export interface PluginContributes {
  commands: PluginCommandContribution[];
  toolbarButtons: PluginToolbarButton[];
  skins: SkinDefinition[];
}

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  description: string;
  author: string;
  category: PluginCategory | string;
  entry: string;
  style?: string | null;
  permissions: string[];
  contributes: PluginContributes;
  minAppVersion?: string | null;
  homepage?: string | null;
  tags: string[];
}

export interface InstalledPlugin {
  manifest: PluginManifest;
  enabled: boolean;
  source: string;
  installDir: string;
  installedAt: number;
  updatedAt: number;
  scriptCode: string;
  styleCss: string | null;
  loadError: string | null;
}

export interface MarketplacePluginEntry {
  manifest: PluginManifest;
  featured: boolean;
  downloads: number;
  rating: number;
  official: boolean;
  updatedAt: number;
  installed: boolean;
  installedVersion: string | null;
  updateAvailable: boolean;
}

export type PluginScaffoldTemplate = "command" | "markdown" | "skin";

export interface PluginScaffoldRequest {
  id: string;
  name: string;
  description: string;
  author: string;
  template: PluginScaffoldTemplate;
}

export interface PluginSourceFiles {
  manifestJson: string;
  scriptCode: string;
  styleCss: string;
  readmeMd: string;
}

export interface PluginRuntimeLog {
  id: string;
  pluginId: string;
  level: "info" | "warn" | "error";
  message: string;
  timestamp: number;
}

export interface PluginPanelOutput {
  pluginId: string;
  pluginName: string;
  title: string;
  markdown: string;
}
