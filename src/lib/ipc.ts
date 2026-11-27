import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  AppStateSnapshot,
  ClipboardCapturedEvent,
  HistoryItem,
  ThemeMode,
  WindowMode,
  WindowModeChangedEvent,
} from "../types";
import { getPreviewLine } from "./markdown";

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
let mockState: AppStateSnapshot = {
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
};

function pushMockHistory(content: string, source: HistoryItem["source"]) {
  if (!content.trim()) return;
  if (mockState.history[0]?.content === content) return;
  mockState.history = [
    {
      id: `mock-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      content,
      preview: getPreviewLine(content),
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
    mockState.content = content;
    await navigator.clipboard?.writeText(content).catch(() => {});
    return structuredClone(mockState);
  }
  return invoke<AppStateSnapshot>("copy_to_clipboard", { content });
}

export async function cutToClipboard(content: string): Promise<AppStateSnapshot> {
  if (!isTauriRuntime()) {
    await navigator.clipboard?.writeText(content).catch(() => {});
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

export async function archiveNote(content: string): Promise<AppStateSnapshot> {
  if (!isTauriRuntime()) {
    if (!content.trim()) throw new Error("Cannot archive empty content");
    const existing = mockState.archives.find((a) => a.content === content);
    const id =
      existing?.id ??
      `archive-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    mockState.archives = [
      {
        id,
        content,
        preview: getPreviewLine(content),
        createdAt: Date.now(),
      },
      ...mockState.archives.filter((a) => a.id !== id),
    ].slice(0, 500);
    return structuredClone(mockState);
  }
  return invoke<AppStateSnapshot>("archive_note", { content });
}

export async function restoreArchiveItem(id: string): Promise<AppStateSnapshot> {
  if (!isTauriRuntime()) {
    const found = mockState.archives.find((a) => a.id === id);
    if (!found) throw new Error("Archive item not found");
    if (mockState.content.trim() && mockState.content !== found.content) {
      pushMockHistory(mockState.content, "edit");
    }
    mockState.content = found.content;
    return structuredClone(mockState);
  }
  return invoke<AppStateSnapshot>("restore_archive_item", { id });
}

export async function deleteArchiveItem(id: string): Promise<AppStateSnapshot> {
  if (!isTauriRuntime()) {
    mockState.archives = mockState.archives.filter((a) => a.id !== id);
    return structuredClone(mockState);
  }
  return invoke<AppStateSnapshot>("delete_archive_item", { id });
}

export async function copyArchiveItem(id: string): Promise<void> {
  if (!isTauriRuntime()) {
    const found = mockState.archives.find((a) => a.id === id);
    if (!found) throw new Error("Archive item not found");
    await navigator.clipboard?.writeText(found.content).catch(() => {});
    return;
  }
  await invoke<void>("copy_archive_item", { id });
}

export async function startWindowDrag(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>("start_window_drag");
}

export async function subscribeBackendEvents(handlers: {
  onClipboardCaptured: (payload: ClipboardCapturedEvent) => void;
  onWindowModeChanged: (payload: WindowModeChangedEvent) => void;
  onStateUpdated: (payload: AppStateSnapshot) => void;
}): Promise<UnlistenFn> {
  if (!isTauriRuntime()) {
    return () => {};
  }

  const unlisteners = await Promise.all([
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

  return () => {
    for (const unlisten of unlisteners) {
      unlisten();
    }
  };
}
