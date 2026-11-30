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
  HistoryItem,
  ThemeMode,
  WindowMode,
  WindowModeChangedEvent,
} from "../types";
import { mockCommit, mockDiff, mockHistory, mockId, mockRevisionContent } from "./mockArchive";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

const DEFAULT_WELCOME = `# FoldNote

> Minimalist floating Markdown clipboard.

- [x] Auto-capture copied Markdown
- [ ] Double-click card to edit inline
- [ ] Expand for split-view editing

\`\`\`ts
const sync = true;
\`\`\``;

// Browser-only mock fallback for standalone Vite UI preview
const mockState: AppStateSnapshot = {
  content: DEFAULT_WELCOME,
  mode: "compact",
  autoPaste: true,
  alwaysOnTop: true,
  theme: "dark",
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

function mockPreview(content: string) {
  const line = content.split("\n").map(s => s.trim()).find(Boolean) ?? "";
  const title = line.replace(/^(?:(?:>\s*|(?:#{1,6}|\d{1,9}[.)]|[-*+]|\[[ xX]\])(?:\s+|$)))+/, "");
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
  const item = mockState.archives.find(a => a.id === id);
  if (!item) throw new Error("Archive item not found");
  return item;
}

function saveMockArchive(content: string, existing?: ArchiveItem, message?: string, link = false, force = false) {
  if (!content.trim()) throw new Error("Cannot archive empty content");
  const id = existing?.id ?? mockId();
  const now = Date.now();
  const item: ArchiveItem = {
    id, content, preview: mockPreview(content), createdAt: existing?.createdAt ?? now,
    updatedAt: now, ...mockCommit(id, content, message, force),
  };
  const archives = [item, ...mockState.archives.filter(a => a.id !== id)];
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

export async function archiveNote(content: string, options: { message?: string; createNew?: boolean } = {}): Promise<AppStateSnapshot> {
  if (isTauriRuntime()) return invoke("archive_note", { content, ...options });
  const existing = options.createNew ? undefined :
    mockState.archives.find(a => a.id === mockState.activeArchiveId) ?? mockState.archives.find(a => a.content === content);
  return saveMockArchive(content, existing, options.message, true);
}

export async function updateArchiveItem(id: string, content: string, message?: string): Promise<AppStateSnapshot> {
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
  return isTauriRuntime() ? invoke("get_archive_revision_content", { id, hash }) : mockRevisionContent(id, hash);
}

export async function getArchiveDiff(id: string, hash: string, compareTo?: string): Promise<ArchiveDiff> {
  return isTauriRuntime() ? invoke("get_archive_diff", { id, hash, compareTo }) : mockDiff(id, hash, compareTo);
}

export async function rollbackArchiveItem(id: string, hash: string): Promise<AppStateSnapshot> {
  if (isTauriRuntime()) return invoke("rollback_archive_item", { id, hash });
  return saveMockArchive(mockRevisionContent(id, hash), mockItem(id), `Revert to ${hash.slice(0, 7)}`, false, true);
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
  return { ipcPort: null, ipcActive: false, dataDir: "", archiveRepoDir: "", gitBackend: "fallback" };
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
  const item = mockState.history.find(h => h.id === id);
  if (!item) throw new Error("History item not found");
  if (mockState.archives.some(a => a.content === item.content)) return structuredClone(mockState);
  return saveMockArchive(item.content);
}

export async function startWindowDrag(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>("start_window_drag");
}

export async function subscribeBackendEvents(handlers: {
  onCliContentReceived: (payload: CliContentEvent) => void;
  onClipboardCaptured: (payload: ClipboardCapturedEvent) => void;
  onWindowModeChanged: (payload: WindowModeChangedEvent) => void;
  onStateUpdated: (payload: AppStateSnapshot) => void;
}): Promise<UnlistenFn> {
  if (!isTauriRuntime()) {
    return () => {};
  }

  const subscriptions = await Promise.allSettled([
    listen<CliContentEvent>("cli-content-received", e => handlers.onCliContentReceived(e.payload)),
    listen<ClipboardCapturedEvent>("clipboard-captured", (e) =>
      handlers.onClipboardCaptured(e.payload)
    ),
    listen<WindowModeChangedEvent>("window-mode-changed", (e) =>
      handlers.onWindowModeChanged(e.payload)
    ),
    listen<AppStateSnapshot>("state-updated", (e) =>
      handlers.onStateUpdated(e.payload)
    ),
  ]);

  const unsubscribe = () => {
    for (const subscription of subscriptions) {
      if (subscription.status === "fulfilled") subscription.value();
    }
  };
  const failed = subscriptions.find(result => result.status === "rejected");
  if (failed?.status === "rejected") {
    unsubscribe();
    throw failed.reason;
  }
  return unsubscribe;
}
