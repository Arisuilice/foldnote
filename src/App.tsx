import { useCallback, useEffect, useRef, useState } from "react";
import type {
  AppStateSnapshot,
  ExpandedLayout,
  ThemeMode,
  WindowMode,
} from "./types";
import {
  archiveNote,
  clearHistory,
  copyArchiveItem,
  copyToClipboard,
  cutToClipboard,
  deleteArchiveItem,
  getAppState,
  pasteFromClipboard,
  restoreArchiveItem,
  restoreHistoryItem,
  saveContent,
  setAlwaysOnTop,
  setAutoPaste,
  setTheme,
  setWindowMode,
  startWindowDrag,
  subscribeBackendEvents,
} from "./lib/ipc";
import { toggleTaskCheckbox } from "./lib/markdown";
import { CollapsedPill } from "./components/CollapsedPill";
import { CompactCard } from "./components/CompactCard";
import { ExpandedWorkbench } from "./components/ExpandedWorkbench";

export default function App() {
  const [state, setState] = useState<AppStateSnapshot>({
    content: "",
    mode: "collapsed",
    autoPaste: true,
    alwaysOnTop: true,
    theme: "dark",
    history: [],
    archives: [],
  });
  const [ready, setReady] = useState(false);
  const [compactSubMode, setCompactSubMode] = useState<"preview" | "edit">(
    "preview"
  );
  const [expandedLayout, setExpandedLayout] = useState<ExpandedLayout>("split");
  const [showHistory, setShowHistory] = useState(false);
  const [showArchive, setShowArchive] = useState(false);
  const [flashCapture, setFlashCapture] = useState(false);
  const [feedbackAction, setFeedbackAction] = useState<
    "copy" | "cut" | "archive" | null
  >(null);
  const [toast, setToast] = useState<{
    message: string;
    undoable?: boolean;
  } | null>(null);

  const undoContentRef = useRef<string | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const contentRef = useRef(state.content);
  contentRef.current = state.content;

  const triggerToast = useCallback((message: string, undoable = false) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ message, undoable });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3000);
  }, []);

  const triggerFlash = useCallback(() => {
    if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
    setFlashCapture(true);
    flashTimerRef.current = window.setTimeout(() => {
      setFlashCapture(false);
    }, 900);
  }, []);

  const triggerFeedback = useCallback((kind: "copy" | "cut" | "archive") => {
    if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
    setFeedbackAction(kind);
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedbackAction(null);
    }, 1150);
  }, []);

  const flushPendingSave = useCallback(async () => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      await saveContent(contentRef.current).catch(() => {});
    }
  }, []);

  // Hydrate state + subscribe to Rust backend events
  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | null = null;

    getAppState()
      .then((snapshot) => {
        if (!active) return;
        setState(snapshot);
        setReady(true);
      })
      .catch(() => {
        if (active) setReady(true);
      });

    subscribeBackendEvents({
      onClipboardCaptured: (evt) => {
        if (!active) return;
        if (saveTimerRef.current) {
          window.clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
        undoContentRef.current = evt.previousContent;
        setState((prev) => ({
          ...prev,
          content: evt.content,
          history: evt.historyItem
            ? [
                evt.historyItem,
                ...prev.history.filter((h) => h.id !== evt.historyItem?.id),
              ].slice(0, 20)
            : prev.history,
        }));
        triggerFlash();
        triggerToast("Captured from clipboard", Boolean(evt.previousContent));
      },
      onWindowModeChanged: ({ mode }) => {
        if (!active) return;
        setState((prev) => ({ ...prev, mode }));
        setShowHistory(false);
        setShowArchive(false);
        if (mode === "collapsed") {
          setCompactSubMode("preview");
        }
      },
      onStateUpdated: (snapshot) => {
        if (!active) return;
        setState(snapshot);
      },
    }).then((fn) => {
      if (active) {
        unlisten = fn;
      } else {
        fn();
      }
    });

    return () => {
      active = false;
      unlisten?.();
    };
  }, [triggerFlash, triggerToast]);

  // Flush debounced edits immediately when the window loses focus (before auto-collapse)
  useEffect(() => {
    const onBlur = () => {
      flushPendingSave();
    };
    window.addEventListener("blur", onBlur);
    return () => window.removeEventListener("blur", onBlur);
  }, [flushPendingSave]);

  const handleModeChange = useCallback(
    async (nextMode: WindowMode) => {
      await flushPendingSave();
      setShowHistory(false);
      setShowArchive(false);
      if (nextMode === "collapsed") {
        setCompactSubMode("preview");
      }
      setState((prev) => ({ ...prev, mode: nextMode }));
      try {
        const confirmed = await setWindowMode(nextMode);
        setState((prev) => ({ ...prev, mode: confirmed }));
      } catch {
        // Keep optimistic state if in browser fallback
      }
    },
    [flushPendingSave]
  );

  const handleChangeContent = useCallback((nextContent: string) => {
    setState((prev) => ({ ...prev, content: nextContent }));
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      saveContent(nextContent).catch(() => {});
    }, 280);
  }, []);

  const handleToggleTask = useCallback(
    (taskIndex: number) => {
      const updated = toggleTaskCheckbox(contentRef.current, taskIndex);
      handleChangeContent(updated);
    },
    [handleChangeContent]
  );

  const handleToggleAutoPaste = useCallback(async () => {
    const next = !state.autoPaste;
    setState((prev) => ({ ...prev, autoPaste: next }));
    try {
      const confirmed = await setAutoPaste(next);
      setState((prev) => ({ ...prev, autoPaste: confirmed }));
      triggerToast(confirmed ? "Auto-paste enabled" : "Manual paste mode");
    } catch {
      setState((prev) => ({ ...prev, autoPaste: !next }));
    }
  }, [state.autoPaste, triggerToast]);

  const handleToggleAlwaysOnTop = useCallback(async () => {
    const next = !state.alwaysOnTop;
    setState((prev) => ({ ...prev, alwaysOnTop: next }));
    try {
      const confirmed = await setAlwaysOnTop(next);
      setState((prev) => ({ ...prev, alwaysOnTop: confirmed }));
      triggerToast(confirmed ? "Pinned on top" : "Unpinned");
    } catch {
      setState((prev) => ({ ...prev, alwaysOnTop: !next }));
    }
  }, [state.alwaysOnTop, triggerToast]);

  const handleToggleTheme = useCallback(async () => {
    const next: ThemeMode = state.theme === "dark" ? "light" : "dark";
    setState((prev) => ({ ...prev, theme: next }));
    try {
      const confirmed = await setTheme(next);
      setState((prev) => ({ ...prev, theme: confirmed }));
    } catch {
      // ignore
    }
  }, [state.theme]);

  const handleManualPaste = useCallback(async () => {
    await flushPendingSave();
    const prevContent = contentRef.current;
    try {
      const snapshot = await pasteFromClipboard();
      if (snapshot.content !== prevContent) {
        undoContentRef.current = prevContent;
        setState(snapshot);
        triggerFlash();
        triggerToast("Pasted from clipboard", Boolean(prevContent));
      } else {
        triggerToast("Clipboard matches current note");
      }
    } catch {
      triggerToast("Clipboard has no text");
    }
  }, [flushPendingSave, triggerFlash, triggerToast]);

  const handleCopy = useCallback(async () => {
    const text = contentRef.current;
    if (!text) return;
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    try {
      const snapshot = await copyToClipboard(text);
      setState(snapshot);
      triggerFeedback("copy");
    } catch {
      triggerToast("Copy failed");
    }
  }, [triggerFeedback, triggerToast]);

  const handleCut = useCallback(async () => {
    const text = contentRef.current;
    if (!text) return;
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    undoContentRef.current = text;
    try {
      const snapshot = await cutToClipboard(text);
      setState(snapshot);
      triggerFeedback("cut");
      triggerToast("Cut to clipboard", true);
    } catch {
      triggerToast("Cut failed");
    }
  }, [triggerFeedback, triggerToast]);

  const handleUndo = useCallback(async () => {
    const prev = undoContentRef.current;
    if (prev === null) return;
    undoContentRef.current = null;
    setToast(null);
    setState((curr) => ({ ...curr, content: prev }));
    try {
      const snapshot = await saveContent(prev);
      setState(snapshot);
    } catch {
      // ignore
    }
  }, []);

  const handleSelectHistory = useCallback(
    async (id: string) => {
      await flushPendingSave();
      undoContentRef.current = contentRef.current;
      try {
        const snapshot = await restoreHistoryItem(id);
        setState(snapshot);
        setShowHistory(false);
        triggerToast("Snapshot restored", Boolean(undoContentRef.current));
      } catch {
        triggerToast("Failed to restore snapshot");
      }
    },
    [flushPendingSave, triggerToast]
  );

  const handleClearHistory = useCallback(async () => {
    try {
      const snapshot = await clearHistory();
      setState(snapshot);
      setShowHistory(false);
    } catch {
      // ignore
    }
  }, []);

  const handleArchiveCurrent = useCallback(async () => {
    const text = contentRef.current;
    if (!text.trim()) return;
    await flushPendingSave();
    const existed = state.archives.some((a) => a.content === text);
    try {
      const snapshot = await archiveNote(text);
      setState(snapshot);
      triggerFeedback("archive");
      triggerToast(existed ? "Updated in archive" : "Saved to archive");
    } catch {
      triggerToast("Archive failed");
    }
  }, [flushPendingSave, state.archives, triggerFeedback, triggerToast]);

  const handleArchiveText = useCallback(
    async (text: string) => {
      if (!text.trim()) return;
      try {
        const snapshot = await archiveNote(text);
        setState(snapshot);
        triggerToast("Saved to archive");
      } catch {
        triggerToast("Archive failed");
      }
    },
    [triggerToast]
  );

  const handleSelectArchive = useCallback(
    async (id: string) => {
      await flushPendingSave();
      undoContentRef.current = contentRef.current;
      try {
        const snapshot = await restoreArchiveItem(id);
        setState(snapshot);
        setShowArchive(false);
        triggerToast("Archive restored", Boolean(undoContentRef.current));
      } catch {
        triggerToast("Failed to restore archive");
      }
    },
    [flushPendingSave, triggerToast]
  );

  const handleCopyArchive = useCallback(
    async (id: string) => {
      try {
        await copyArchiveItem(id);
        triggerToast("Copied from archive");
      } catch {
        triggerToast("Copy failed");
      }
    },
    [triggerToast]
  );

  const handleDeleteArchive = useCallback(
    async (id: string) => {
      try {
        const snapshot = await deleteArchiveItem(id);
        setState(snapshot);
        triggerToast("Removed from archive");
      } catch {
        triggerToast("Delete failed");
      }
    },
    [triggerToast]
  );

  const handleStartDrag = useCallback(() => {
    startWindowDrag().catch(() => {});
  }, []);

  // Global in-window keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;

      if (e.key === "Escape") {
        if (showArchive) {
          setShowArchive(false);
          return;
        }
        if (showHistory) {
          setShowHistory(false);
          return;
        }
        if (state.mode === "compact" && compactSubMode === "edit") {
          setCompactSubMode("preview");
          return;
        }
        if (state.mode === "expanded") {
          handleModeChange("compact");
          return;
        }
        if (state.mode === "compact") {
          handleModeChange("collapsed");
          return;
        }
      }

      if (
        mod &&
        !e.shiftKey &&
        e.key.toLowerCase() === "s" &&
        state.mode !== "collapsed"
      ) {
        e.preventDefault();
        handleArchiveCurrent();
        return;
      }

      if (mod && !e.shiftKey && e.key.toLowerCase() === "e") {
        e.preventDefault();
        if (state.mode === "expanded") {
          handleModeChange("compact");
        } else {
          handleModeChange("expanded");
        }
        return;
      }

      if (mod && e.shiftKey && e.key.toLowerCase() === "c") {
        e.preventDefault();
        handleCopy();
        return;
      }

      if (mod && e.shiftKey && e.key.toLowerCase() === "x") {
        e.preventDefault();
        handleCut();
        return;
      }

      if (
        mod &&
        !e.shiftKey &&
        e.key.toLowerCase() === "v" &&
        state.mode !== "collapsed"
      ) {
        const tag = (document.activeElement?.tagName ?? "").toUpperCase();
        if (tag !== "TEXTAREA" && tag !== "INPUT") {
          e.preventDefault();
          handleManualPaste();
          return;
        }
      }

      if (state.mode === "expanded" && mod && !e.shiftKey) {
        if (e.key === "1") {
          e.preventDefault();
          setExpandedLayout("edit");
        } else if (e.key === "2") {
          e.preventDefault();
          setExpandedLayout("split");
        } else if (e.key === "3") {
          e.preventDefault();
          setExpandedLayout("preview");
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    compactSubMode,
    handleArchiveCurrent,
    handleCopy,
    handleCut,
    handleManualPaste,
    handleModeChange,
    showArchive,
    showHistory,
    state.mode,
  ]);

  if (!ready) {
    return null;
  }

  const isCurrentArchived =
    Boolean(state.content.trim()) &&
    state.archives.some((a) => a.content === state.content);

  return (
    <div
      className={`w-full h-full ${
        state.theme === "dark" ? "theme-dark" : "theme-light"
      }`}
    >
      {state.mode === "collapsed" && (
        <CollapsedPill
          content={state.content}
          autoPaste={state.autoPaste}
          flashCapture={flashCapture}
          onExpand={() => handleModeChange("compact")}
          onToggleAutoPaste={handleToggleAutoPaste}
          onStartDrag={handleStartDrag}
        />
      )}

      {state.mode === "compact" && (
        <CompactCard
          content={state.content}
          autoPaste={state.autoPaste}
          alwaysOnTop={state.alwaysOnTop}
          theme={state.theme}
          subMode={compactSubMode}
          history={state.history}
          archives={state.archives}
          showHistory={showHistory}
          showArchive={showArchive}
          isCurrentArchived={isCurrentArchived}
          flashCapture={flashCapture}
          feedbackAction={feedbackAction}
          toast={toast}
          onChangeContent={handleChangeContent}
          onToggleTask={handleToggleTask}
          onToggleAutoPaste={handleToggleAutoPaste}
          onManualPaste={handleManualPaste}
          onToggleSubMode={() =>
            setCompactSubMode((m) => (m === "preview" ? "edit" : "preview"))
          }
          onEnterEdit={() => setCompactSubMode("edit")}
          onToggleTheme={handleToggleTheme}
          onToggleAlwaysOnTop={handleToggleAlwaysOnTop}
          onExpand={() => handleModeChange("expanded")}
          onCollapse={() => handleModeChange("collapsed")}
          onArchiveCurrent={handleArchiveCurrent}
          onArchiveText={handleArchiveText}
          onCopy={handleCopy}
          onCut={handleCut}
          onToggleHistory={() => {
            setShowArchive(false);
            setShowHistory((s) => !s);
          }}
          onSelectHistory={handleSelectHistory}
          onClearHistory={handleClearHistory}
          onCloseHistory={() => setShowHistory(false)}
          onToggleArchive={() => {
            setShowHistory(false);
            setShowArchive((s) => !s);
          }}
          onSelectArchive={handleSelectArchive}
          onCopyArchive={handleCopyArchive}
          onDeleteArchive={handleDeleteArchive}
          onCloseArchive={() => setShowArchive(false)}
          onUndo={handleUndo}
          onStartDrag={handleStartDrag}
        />
      )}

      {state.mode === "expanded" && (
        <ExpandedWorkbench
          content={state.content}
          autoPaste={state.autoPaste}
          theme={state.theme}
          layout={expandedLayout}
          history={state.history}
          archives={state.archives}
          showHistory={showHistory}
          showArchive={showArchive}
          isCurrentArchived={isCurrentArchived}
          flashCapture={flashCapture}
          feedbackAction={feedbackAction}
          toast={toast}
          onChangeContent={handleChangeContent}
          onToggleTask={handleToggleTask}
          onChangeLayout={setExpandedLayout}
          onToggleAutoPaste={handleToggleAutoPaste}
          onManualPaste={handleManualPaste}
          onToggleTheme={handleToggleTheme}
          onShrinkToCompact={() => handleModeChange("compact")}
          onCollapse={() => handleModeChange("collapsed")}
          onArchiveCurrent={handleArchiveCurrent}
          onArchiveText={handleArchiveText}
          onCopy={handleCopy}
          onCut={handleCut}
          onToggleHistory={() => {
            setShowArchive(false);
            setShowHistory((s) => !s);
          }}
          onSelectHistory={handleSelectHistory}
          onClearHistory={handleClearHistory}
          onCloseHistory={() => setShowHistory(false)}
          onToggleArchive={() => {
            setShowHistory(false);
            setShowArchive((s) => !s);
          }}
          onSelectArchive={handleSelectArchive}
          onCopyArchive={handleCopyArchive}
          onDeleteArchive={handleDeleteArchive}
          onCloseArchive={() => setShowArchive(false)}
          onUndo={handleUndo}
          onStartDrag={handleStartDrag}
        />
      )}
    </div>
  );
}
