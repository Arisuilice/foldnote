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
  gitBackend: "git" | "fallback";
}
