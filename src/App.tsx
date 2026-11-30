import { useCallback, useEffect, useRef, useState } from "react";
import type {
  AppStateSnapshot,
  ClipboardCapturedEvent,
  ExpandedLayout,
  ThemeMode,
  WindowMode,
} from "./types";
import * as ipc from "./lib/ipc";
import { toggleTaskCheckbox } from "./lib/markdown";
import { ActiveArchiveStrip } from "./components/ActiveArchiveStrip";
import { ArchivePopover } from "./components/ArchivePopover";
import { CollapsedPill } from "./components/CollapsedPill";
import { CompactCard } from "./components/CompactCard";
import { ExpandedWorkbench } from "./components/ExpandedWorkbench";
import { HistoryPopover } from "./components/HistoryPopover";
import { NoteDock, type FeedbackAction, type Panel } from "./components/NoteDock";
import { SettingsPopover } from "./components/SettingsPopover";
import { ToastBar } from "./components/ToastBar";

const initialState: AppStateSnapshot = {
  content: "",
  mode: "collapsed",
  autoPaste: true,
  alwaysOnTop: true,
  theme: "dark",
  history: [],
  archives: [],
  activeArchiveId: null,
  launchAtStartup: false,
  miniCapsule: false,
};

export default function App() {
  const [state, setState] = useState(initialState);
  const [ready, setReady] = useState(false);
  const [compactSubMode, setCompactSubMode] = useState<"preview" | "edit">("preview");
  const [expandedLayout, setExpandedLayout] = useState<ExpandedLayout>("split");
  const [panel, setPanel] = useState<Panel>(null);
  const [initialHistoryId, setInitialHistoryId] = useState<string | null>(null);
  const [flash, setFlash] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackAction | null>(null);
  const [toast, setToast] = useState<{ message: string; undoable: boolean } | null>(null);
  const undoContentRef = useRef<string | null>(null);
  const saveTimer = useRef<number | undefined>(undefined);
  const toastTimer = useRef<number | undefined>(undefined);
  const flashTimer = useRef<number | undefined>(undefined);
  const feedbackTimer = useRef<number | undefined>(undefined);
  const trigger = useRef<HTMLElement | null>(null);

  // A draft stays visible across metadata events. Serialize its write ahead of actions
  // such as Clear, whose Rust command snapshots the previously persisted content.
  const draft = useRef<{ text: string; serial: number } | null>(null);
  const serial = useRef(0);
  const savedSerial = useRef(0);
  const externalChange = useRef(0);
  const queue = useRef(Promise.resolve());
  const localAction = useRef(false);
  const backendText = useRef("");

  const notify = useCallback((message: string, undoable = false) => {
    window.clearTimeout(toastTimer.current);
    setToast({ message, undoable });
    toastTimer.current = window.setTimeout(() => setToast(null), 3000);
  }, []);

  const triggerFlash = useCallback(() => {
    window.clearTimeout(flashTimer.current);
    setFlash(true);
    flashTimer.current = window.setTimeout(() => setFlash(false), 900);
  }, []);

  function showFeedback(action: FeedbackAction) {
    window.clearTimeout(feedbackTimer.current);
    setFeedback(action);
    feedbackTimer.current = window.setTimeout(() => setFeedback(null), 1150);
  }

  const apply = useCallback((snapshot: AppStateSnapshot) => {
    backendText.current = snapshot.content;
    const pending = draft.current;
    setState(pending ? { ...snapshot, content: pending.text } : snapshot);
  }, []);

  const run = useCallback(
    (action?: () => Promise<AppStateSnapshot>, done?: (s: AppStateSnapshot) => void) => {
      window.clearTimeout(saveTimer.current);
      const pending = draft.current;
      const epoch = externalChange.current;
      let success = false;
      const operation = queue.current
        .then(async () => {
          if (externalChange.current !== epoch) return;
          if (pending && pending.serial > savedSerial.current) {
            const saved = await ipc.saveContent(pending.text);
            if (externalChange.current !== epoch) return;
            savedSerial.current = pending.serial;
            if (draft.current === pending) draft.current = null;
            apply(saved);
          }
          if (action) {
            localAction.current = true;
            try {
              const snapshot = await action();
              if (externalChange.current !== epoch) return;
              apply(snapshot);
              done?.(snapshot);
            } finally {
              localAction.current = false;
            }
          }
          success = true;
        })
        .catch((error) => notify(error instanceof Error ? error.message : String(error)));
      queue.current = operation;
      return operation.then(() => success);
    },
    [apply, notify]
  );

  function changeContent(text: string) {
    draft.current = { text, serial: ++serial.current };
    setState((previous) => ({ ...previous, content: text }));
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      void run();
    }, 280);
  }

  const closePanel = useCallback(() => {
    setPanel(null);
    trigger.current?.focus();
  }, []);

  function openPanel(next: Exclude<Panel, null>, historyId: string | null = null) {
    if (panel === next && !historyId) {
      closePanel();
      return;
    }
    trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setInitialHistoryId(historyId);
    setPanel(next);
  }

  useEffect(() => {
    if (!panel) return;
    document.querySelector<HTMLElement>("[data-panel-host] button")?.focus();
    const outside = (e: PointerEvent) => {
      if (
        e.target instanceof Element &&
        !e.target.closest("[data-panel-host], [data-popover-trigger]")
      )
        setPanel(null);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [panel]);

  useEffect(() => {
    let alive = true;
    let unsubscribe: (() => void) | undefined;
    function cancelDraft() {
      window.clearTimeout(saveTimer.current);
      draft.current = null;
      externalChange.current++;
    }
    function received(evt: ClipboardCapturedEvent, message: string, archiveId: string | null) {
      if (!alive) return;
      cancelDraft();
      undoContentRef.current = evt.previousContent;
      backendText.current = evt.content;
      setState((previous) => ({
        ...previous,
        content: evt.content,
        activeArchiveId: archiveId,
        history: evt.historyItem
          ? [
              evt.historyItem,
              ...previous.history.filter((h) => h.id !== evt.historyItem?.id),
            ].slice(0, 20)
          : previous.history,
      }));
      triggerFlash();
      notify(message, true);
    }
    async function initialize() {
      const off = await ipc
        .subscribeBackendEvents({
          onClipboardCaptured: (evt) => received(evt, "Captured from clipboard", null),
          onCliContentReceived: (evt) =>
            received(evt, evt.title ? `CLI · ${evt.title}` : "Updated via CLI", evt.archiveId),
          onWindowModeChanged: ({ mode }) => {
            if (alive) setState((previous) => ({ ...previous, mode }));
          },
          onStateUpdated: (snapshot) => {
            if (!alive) return;
            // CLI clear/rollback can also publish a replacement without a content event.
            if (draft.current && snapshot.content !== backendText.current && !localAction.current)
              cancelDraft();
            apply(snapshot);
          },
        })
        .catch((error) => {
          if (alive) notify(String(error));
          return () => {};
        });
      if (!alive) {
        off();
        return;
      }
      unsubscribe = off;
      const snapshot = await ipc.getAppState();
      if (alive) apply(snapshot);
    }
    initialize()
      .catch((error) => {
        if (alive) notify(String(error));
      })
      .finally(() => {
        if (alive) setReady(true);
      });
    const blur = () => {
      void run();
    };
    window.addEventListener("blur", blur);
    return () => {
      alive = false;
      unsubscribe?.();
      window.removeEventListener("blur", blur);
      for (const timer of [saveTimer, flashTimer, feedbackTimer, toastTimer])
        window.clearTimeout(timer.current);
    };
  }, [apply, notify, run, triggerFlash]);

  useEffect(() => {
    setPanel(null);
    if (state.mode === "collapsed") setCompactSubMode("preview");
  }, [state.mode]);

  function updatePreference<
    K extends "mode" | "theme" | "miniCapsule" | "launchAtStartup" | "autoPaste" | "alwaysOnTop",
  >(key: K, request: () => Promise<AppStateSnapshot[K]>) {
    void run(
      async () => {
        await request();
        return ipc.getAppState();
      },
      (s) => {
        if (key === "autoPaste") notify(s.autoPaste ? "Auto-paste enabled" : "Manual paste mode");
        if (key === "alwaysOnTop") notify(s.alwaysOnTop ? "Pinned on top" : "Unpinned");
      }
    );
  }

  const changeMode = (mode: WindowMode) => updatePreference("mode", () => ipc.setWindowMode(mode));
  const toggleAuto = () => updatePreference("autoPaste", () => ipc.setAutoPaste(!state.autoPaste));
  const activeArchive = state.archives.find((item) => item.id === state.activeArchiveId);
  const modified = !!activeArchive && activeArchive.content !== state.content;

  function commit(message?: string, createNew = false) {
    const text = state.content;
    if (!text.trim()) return Promise.resolve(false);
    const command =
      activeArchive && !createNew
        ? () => ipc.updateArchiveItem(activeArchive.id, text, message)
        : () => ipc.archiveNote(text, { message, createNew });
    return run(command, (s) => {
      showFeedback("archive");
      const current = s.archives.find((item) => item.id === s.activeArchiveId);
      notify(
        activeArchive && !createNew
          ? modified
            ? `Committed v${current?.versionCount}`
            : "Already synced"
          : "Saved to archive"
      );
    });
  }

  function replace(
    action: () => Promise<AppStateSnapshot>,
    message: string,
    feedbackKind?: FeedbackAction
  ) {
    const previous = state.content;
    return run(action, () => {
      undoContentRef.current = previous;
      if (feedbackKind) showFeedback(feedbackKind);
      setPanel(null);
      notify(message, true);
    });
  }

  function clear() {
    if (state.content) void replace(ipc.clearContent, "Cleared", "clear");
  }
  function copy() {
    if (state.content)
      void run(
        () => ipc.copyToClipboard(state.content),
        () => showFeedback("copy")
      );
  }
  function cut() {
    if (state.content)
      void replace(() => ipc.cutToClipboard(state.content), "Cut to clipboard", "cut");
  }
  function undo() {
    const previous = undoContentRef.current;
    if (previous !== null)
      void run(
        () => ipc.saveContent(previous),
        () => {
          undoContentRef.current = null;
          setToast(null);
        }
      );
  }

  async function loadRevision(id: string, hash: string) {
    const previous = state.content;
    await run(
      async () => {
        const text = await ipc.getArchiveRevisionContent(id, hash);
        if (id !== state.activeArchiveId) apply(await ipc.restoreArchiveItem(id));
        return ipc.saveContent(text);
      },
      () => {
        undoContentRef.current = previous;
        setPanel(null);
        setCompactSubMode("edit");
        if (expandedLayout === "preview") setExpandedLayout("edit");
        requestAnimationFrame(() => document.querySelector("textarea")?.focus());
        notify(`Loaded ${hash.slice(0, 7)}`, true);
      }
    );
  }
  async function rollback(id: string, hash: string) {
    await run(
      () => ipc.rollbackArchiveItem(id, hash),
      () => notify(`Rolled back to ${hash.slice(0, 7)}`)
    );
  }
  function paste() {
    const previous = state.content;
    return run(ipc.pasteFromClipboard, (snapshot) => {
      if (snapshot.content === previous) {
        notify("Clipboard matches current note");
        return;
      }
      undoContentRef.current = previous;
      triggerFlash();
      notify("Pasted from clipboard", true);
    });
  }

  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing) return;
      const key = e.key.toLowerCase();
      if (key === "escape") {
        e.preventDefault();
        if (e.repeat) return;
        if (panel) closePanel();
        else if (state.mode === "compact" && compactSubMode === "edit")
          setCompactSubMode("preview");
        else if (state.mode === "expanded") changeMode("compact");
        else if (state.mode === "compact") changeMode("collapsed");
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (key === "e" && !e.shiftKey) {
        e.preventDefault();
        changeMode(state.mode === "expanded" ? "compact" : "expanded");
        return;
      }
      if (e.shiftKey && key === "c") {
        e.preventDefault();
        copy();
        return;
      }
      if (e.shiftKey && key === "x") {
        e.preventDefault();
        cut();
        return;
      }
      if (state.mode === "collapsed") return;
      if (e.shiftKey && (key === "backspace" || key === "delete") && state.content) {
        e.preventDefault();
        clear();
      }
      if (!e.shiftKey && key === "s") {
        e.preventDefault();
        void commit();
      }
      if (
        !e.shiftKey &&
        key === "v" &&
        !(e.target instanceof Element && e.target.closest("textarea, input"))
      ) {
        e.preventDefault();
        void paste();
      }
      if (!e.shiftKey && state.mode === "expanded" && ["1", "2", "3"].includes(key)) {
        e.preventDefault();
        setExpandedLayout(key === "1" ? "edit" : key === "2" ? "split" : "preview");
      }
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  });

  if (!ready) return null;
  const overlays = (
    <>
      {panel && (
        <div data-panel-host>
          {panel === "settings" && (
            <SettingsPopover
              theme={state.theme}
              miniCapsule={state.miniCapsule}
              launchAtStartup={state.launchAtStartup}
              onTheme={(value: ThemeMode) => updatePreference("theme", () => ipc.setTheme(value))}
              onMiniCapsule={(value) =>
                updatePreference("miniCapsule", () => ipc.setMiniCapsule(value))
              }
              onLaunchAtStartup={(value) =>
                updatePreference("launchAtStartup", () => ipc.setLaunchAtStartup(value))
              }
              onToast={notify}
              onClose={closePanel}
            />
          )}
          {panel === "history" && (
            <HistoryPopover
              items={state.history}
              onClose={closePanel}
              onSelect={(id) => replace(() => ipc.restoreHistoryItem(id), "Snapshot restored")}
              onArchive={(id) =>
                run(
                  () => ipc.archiveHistoryItem(id),
                  () => notify("Saved to archive")
                )
              }
              onClear={() => run(ipc.clearHistory, closePanel)}
            />
          )}
          {panel === "archive" && (
            <ArchivePopover
              items={state.archives}
              onHistoryArchiveChange={setInitialHistoryId}
              initialHistoryArchiveId={initialHistoryId}
              activeArchiveId={state.activeArchiveId}
              canArchiveCurrent={!!state.content.trim()}
              onSaveNew={() => commit(undefined, true)}
              onSelect={(id) => replace(() => ipc.restoreArchiveItem(id), "Archive restored")}
              onCopy={(id) =>
                ipc.copyArchiveItem(id).then(
                  () => notify("Copied from archive"),
                  () => notify("Copy failed")
                )
              }
              onDelete={(id) =>
                run(
                  () => ipc.deleteArchiveItem(id),
                  () => notify("Removed from archive")
                )
              }
              onLoadRevision={loadRevision}
              onRollback={rollback}
              onClose={closePanel}
            />
          )}
        </div>
      )}
      {toast && <ToastBar {...toast} onUndo={undo} />}
    </>
  );
  const shared = {
    content: state.content,
    autoPaste: state.autoPaste,
    flashCapture: flash,
    settingsOpen: panel === "settings",
    overlays,
    archiveStrip: activeArchive && (
      <ActiveArchiveStrip
        key={`${activeArchive.id}-${activeArchive.versionCount}`}
        item={activeArchive}
        modified={modified}
        canCommit={!!state.content.trim()}
        onCommit={commit}
        onHistory={() => openPanel("archive", activeArchive.id)}
        onDetach={() => run(ipc.detachActiveArchive, () => notify("Archive detached"))}
      />
    ),
    dock: (
      <NoteDock
        content={state.content}
        archiveCount={state.archives.length}
        linked={!!activeArchive}
        modified={modified}
        expanded={state.mode === "expanded"}
        panel={panel}
        feedback={feedback}
        onPanel={openPanel}
        onArchive={() => commit()}
        onClear={clear}
        onCopy={copy}
        onCut={cut}
        onBack={() => changeMode("compact")}
      />
    ),
    onChangeContent: changeContent,
    onToggleTask: (index: number) => changeContent(toggleTaskCheckbox(state.content, index)),
    onToggleAutoPaste: toggleAuto,
    onManualPaste: paste,
    onToggleSettings: () => openPanel("settings"),
    onCollapse: () => changeMode("collapsed"),
    onStartDrag: () => {
      ipc.startWindowDrag().catch((error) => notify(String(error)));
    },
  };
  return (
    <div
      className={`w-full h-full theme-${state.theme}`}
      data-mode={state.mode}
      data-panel={panel}
      data-mini={state.miniCapsule}
      data-browser={!ipc.isTauriRuntime()}
    >
      {state.mode === "collapsed" && (
        <CollapsedPill
          content={state.content}
          miniCapsule={state.miniCapsule}
          autoPaste={state.autoPaste}
          flashCapture={flash}
          onExpand={() => changeMode("compact")}
          onToggleAutoPaste={toggleAuto}
          onStartDrag={shared.onStartDrag}
        />
      )}
      {state.mode === "compact" && (
        <CompactCard
          {...shared}
          alwaysOnTop={state.alwaysOnTop}
          subMode={compactSubMode}
          onToggleSubMode={() => setCompactSubMode((m) => (m === "edit" ? "preview" : "edit"))}
          onEnterEdit={() => setCompactSubMode("edit")}
          onToggleAlwaysOnTop={() =>
            updatePreference("alwaysOnTop", () => ipc.setAlwaysOnTop(!state.alwaysOnTop))
          }
          onExpand={() => changeMode("expanded")}
        />
      )}
      {state.mode === "expanded" && (
        <ExpandedWorkbench
          {...shared}
          layout={expandedLayout}
          onChangeLayout={setExpandedLayout}
          onShrinkToCompact={() => changeMode("compact")}
        />
      )}
    </div>
  );
}
