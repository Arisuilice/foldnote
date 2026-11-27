export type WindowMode = "collapsed" | "compact" | "expanded";
export type ThemeMode = "light" | "dark";
export type HistorySource = "auto" | "manual" | "edit" | "cut";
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
}

export interface AppStateSnapshot {
  content: string;
  mode: WindowMode;
  autoPaste: boolean;
  alwaysOnTop: boolean;
  theme: ThemeMode;
  history: HistoryItem[];
  archives: ArchiveItem[];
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
