import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AppStateSnapshot,
  ClipboardCapturedEvent,
  CustomSkinInput,
  ExpandedLayout,
  InstalledPlugin,
  MarketplacePluginEntry,
  PluginPanelOutput,
  PluginRuntimeLog,
  PluginScaffoldRequest,
  PluginSourceFiles,
  SkinDefinition,
  WindowMode,
} from "./types";
import * as ipc from "./lib/ipc";
import { toggleTaskCheckbox } from "./lib/markdown";
import {
  BUILTIN_SKINS,
  resolveActiveSkin,
  skinTokensToCssVars,
  syncActiveSkinCustomCss,
} from "./lib/skins";
import {
  PluginRuntimeManager,
  type RegisteredPluginCommand,
  type RegisteredToolbarButton,
} from "./lib/pluginRuntime";
import { ActiveArchiveStrip } from "./components/ActiveArchiveStrip";
import { ArchivePopover } from "./components/ArchivePopover";
import { CollapsedPill } from "./components/CollapsedPill";
import { CompactCard } from "./components/CompactCard";
import { ExpandedWorkbench } from "./components/ExpandedWorkbench";
import { HistoryPopover } from "./components/HistoryPopover";
import { NoteDock, type FeedbackAction, type Panel } from "./components/NoteDock";
import { PluginActionsPopover } from "./components/PluginActionsPopover";
import { PluginHubModal } from "./components/PluginHubModal";
import { PluginResultModal } from "./components/PluginResultModal";
import { SettingsPopover } from "./components/SettingsPopover";
import { SkinStudioModal } from "./components/SkinStudioModal";
import { ToastBar } from "./components/ToastBar";

const initialState: AppStateSnapshot = {
  content: "",
  mode: "collapsed",
  autoPaste: true,
  alwaysOnTop: true,
  theme: "dark",
  skinId: "dark",
  enabledPlugins: [],
  history: [],
  archives: [],
  activeArchiveId: null,
  launchAtStartup: false,
  miniCapsule: false,
};

export default function App() {
  const [state, setState] = useState(initialState);
  const [skins, setSkins] = useState<SkinDefinition[]>(BUILTIN_SKINS);
  const [previewSkin, setPreviewSkin] = useState<SkinDefinition | null>(null);
  const [installedPlugins, setInstalledPlugins] = useState<InstalledPlugin[]>([]);
  const [marketplacePlugins, setMarketplacePlugins] = useState<MarketplacePluginEntry[]>([]);
  const [pluginCommands, setPluginCommands] = useState<RegisteredPluginCommand[]>([]);
  const [pluginButtons, setPluginButtons] = useState<RegisteredToolbarButton[]>([]);
  const [pluginLogs, setPluginLogs] = useState<PluginRuntimeLog[]>([]);
  const [pluginOutput, setPluginOutput] = useState<PluginPanelOutput | null>(null);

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
  const contentRef = useRef("");
  contentRef.current = state.content;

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

  const changeContent = useCallback(
    (text: string) => {
      draft.current = { text, serial: ++serial.current };
      setState((previous) => ({ ...previous, content: text }));
      window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => {
        void run();
      }, 280);
    },
    [run]
  );

  // Plugin Runtime Manager
  const runtimeRef = useRef<PluginRuntimeManager | null>(null);
  if (!runtimeRef.current) {
    runtimeRef.current = new PluginRuntimeManager({
      getContent: () => contentRef.current,
      setContent: (next) => changeContent(next),
      toast: (msg) => notify(msg),
      showPanel: (out) => setPluginOutput(out),
      copyToClipboard: (text) => ipc.copyPlainText(text),
      archiveNote: async (content, message) => {
        await run(() => ipc.archiveNote(content, { message }));
      },
      getStorage: (pluginId) => ipc.getPluginStorage(pluginId),
      setStorage: (pluginId, data) => ipc.setPluginStorage(pluginId, data),
    });
  }

  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt) return;
    rt.updateHost({
      getContent: () => contentRef.current,
      setContent: (next) => changeContent(next),
      toast: (msg) => notify(msg),
      showPanel: (out) => setPluginOutput(out),
      copyToClipboard: (text) => ipc.copyPlainText(text),
      archiveNote: async (content, message) => {
        await run(() => ipc.archiveNote(content, { message }));
      },
      getStorage: (pluginId) => ipc.getPluginStorage(pluginId),
      setStorage: (pluginId, data) => ipc.setPluginStorage(pluginId, data),
    });
  }, [changeContent, notify, run]);

  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt) return;
    const unsub = rt.subscribe(() => {
      setPluginCommands(rt.getCommands());
      setPluginButtons(rt.getToolbarButtons());
      setPluginLogs(rt.getLogs());
    });
    return () => {
      unsub();
    };
  }, []);

  useEffect(() => {
    runtimeRef.current?.syncPlugins(installedPlugins);
  }, [installedPlugins]);

  useEffect(() => {
    return () => runtimeRef.current?.dispose();
  }, []);

  const refreshSkinsAndPlugins = useCallback(async () => {
    const [nextSkins, nextInstalled, nextMarket] = await Promise.all([
      ipc.listSkins().catch(() => BUILTIN_SKINS),
      ipc.listInstalledPlugins().catch(() => []),
      ipc.listMarketplacePlugins().catch(() => []),
    ]);
    setSkins(nextSkins.length > 0 ? nextSkins : BUILTIN_SKINS);
    setInstalledPlugins(nextInstalled);
    setMarketplacePlugins(nextMarket);
  }, []);

  const refreshMarketplace = useCallback(async (query?: string, category?: string) => {
    try {
      const list = await ipc.listMarketplacePlugins(query, category);
      setMarketplacePlugins(list);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    }
  }, [notify]);

  const closePanel = useCallback(() => {
    setPanel(null);
    setPreviewSkin(null);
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
    // Full-sheet modals ("skins" & "plugins") close via Esc or their close button, not stray outside clicks
    if (panel === "skins" || panel === "plugins") return;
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
            if (draft.current && snapshot.content !== backendText.current && !localAction.current)
              cancelDraft();
            apply(snapshot);
          },
          onSkinsUpdated: (nextSkins) => {
            if (alive && nextSkins.length > 0) setSkins(nextSkins);
          },
          onPluginsUpdated: (nextPlugins) => {
            if (alive) setInstalledPlugins(nextPlugins);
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
      const [snapshot] = await Promise.all([ipc.getAppState(), refreshSkinsAndPlugins()]);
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
  }, [apply, notify, refreshSkinsAndPlugins, run, triggerFlash]);

  useEffect(() => {
    setPanel(null);
    setPreviewSkin(null);
    if (state.mode === "collapsed") setCompactSubMode("preview");
  }, [state.mode]);

  const activeSkin = useMemo(
    () => previewSkin ?? resolveActiveSkin(skins, state.skinId, state.theme),
    [previewSkin, skins, state.skinId, state.theme]
  );

  const skinVars = useMemo(() => skinTokensToCssVars(activeSkin.tokens), [activeSkin]);

  useEffect(() => {
    syncActiveSkinCustomCss(activeSkin.customCss || "");
    return () => syncActiveSkinCustomCss("");
  }, [activeSkin.customCss]);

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

  /* ==================== Skin Handlers ==================== */

  const handleSelectSkin = useCallback(
    async (skinId: string) => {
      await run(
        () => ipc.setSkin(skinId),
        () => {
          const found = skins.find((s) => s.id === skinId);
          if (found) notify(`Skin · ${found.name}`);
        }
      );
    },
    [notify, run, skins]
  );

  const handleSaveCustomSkin = useCallback(
    async (input: CustomSkinInput, applyAfter = true) => {
      try {
        const saved = await ipc.saveCustomSkin(input);
        const nextSkins = await ipc.listSkins();
        setSkins(nextSkins.length > 0 ? nextSkins : BUILTIN_SKINS);
        if (applyAfter) {
          await run(() => ipc.setSkin(saved.id));
        }
        notify(`Saved skin "${saved.name}"`);
        return saved;
      } catch (error) {
        notify(error instanceof Error ? error.message : String(error));
        return null;
      }
    },
    [notify, run]
  );

  const handleDeleteCustomSkin = useCallback(
    async (skinId: string) => {
      await run(
        async () => {
          const snapshot = await ipc.deleteCustomSkin(skinId);
          const nextSkins = await ipc.listSkins();
          setSkins(nextSkins.length > 0 ? nextSkins : BUILTIN_SKINS);
          return snapshot;
        },
        () => notify("Custom skin deleted")
      );
    },
    [notify, run]
  );

  const handleImportSkinJson = useCallback(
    async (json: string) => {
      try {
        const imported = await ipc.importSkinJson(json);
        const nextSkins = await ipc.listSkins();
        setSkins(nextSkins.length > 0 ? nextSkins : BUILTIN_SKINS);
        await run(() => ipc.setSkin(imported.id));
        notify(`Imported skin "${imported.name}"`);
        return imported;
      } catch (error) {
        notify(error instanceof Error ? error.message : String(error));
        return null;
      }
    },
    [notify, run]
  );

  const handleExportSkinJson = useCallback(
    async (skinId: string) => {
      try {
        return await ipc.exportSkinJson(skinId);
      } catch (error) {
        notify(error instanceof Error ? error.message : String(error));
        return null;
      }
    },
    [notify]
  );

  /* ==================== Plugin Handlers ==================== */

  const handleInstallMarketplacePlugin = useCallback(
    async (pluginId: string) => {
      try {
        const installed = await ipc.installMarketplacePlugin(pluginId);
        await refreshSkinsAndPlugins();
        const snapshot = await ipc.getAppState();
        apply(snapshot);
        notify(`Installed "${installed.manifest.name}"`);
      } catch (error) {
        notify(error instanceof Error ? error.message : String(error));
      }
    },
    [apply, notify, refreshSkinsAndPlugins]
  );

  const handleInstallLocalPlugin = useCallback(
    async (sourceDir: string) => {
      try {
        const installed = await ipc.installLocalPlugin(sourceDir);
        await refreshSkinsAndPlugins();
        const snapshot = await ipc.getAppState();
        apply(snapshot);
        notify(
          installed.enabled
            ? `Installed local plugin "${installed.manifest.name}"`
            : `Installed "${installed.manifest.name}" — enable in Installed tab`
        );
      } catch (error) {
        notify(error instanceof Error ? error.message : String(error));
      }
    },
    [apply, notify, refreshSkinsAndPlugins]
  );

  const handleUninstallPlugin = useCallback(
    async (pluginId: string) => {
      await run(
        async () => {
          const snapshot = await ipc.uninstallPlugin(pluginId);
          await refreshSkinsAndPlugins();
          return snapshot;
        },
        () => notify("Plugin uninstalled")
      );
    },
    [notify, refreshSkinsAndPlugins, run]
  );

  const handleTogglePluginEnabled = useCallback(
    async (pluginId: string, enabled: boolean) => {
      await run(
        async () => {
          const snapshot = await ipc.setPluginEnabled(pluginId, enabled);
          await refreshSkinsAndPlugins();
          return snapshot;
        },
        () => notify(enabled ? "Plugin enabled" : "Plugin disabled")
      );
    },
    [notify, refreshSkinsAndPlugins, run]
  );

  const handleReloadPlugins = useCallback(async () => {
    try {
      const reloaded = await ipc.reloadPlugins();
      setInstalledPlugins(reloaded);
      const nextSkins = await ipc.listSkins();
      setSkins(nextSkins.length > 0 ? nextSkins : BUILTIN_SKINS);
      notify(`Reloaded ${reloaded.length} plugin(s)`);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    }
  }, [notify]);

  const handleScaffoldPlugin = useCallback(
    async (req: PluginScaffoldRequest) => {
      try {
        const created = await ipc.scaffoldPlugin(req);
        await refreshSkinsAndPlugins();
        const snapshot = await ipc.getAppState();
        apply(snapshot);
        notify(`Created plugin "${created.manifest.name}"`);
        return created;
      } catch (error) {
        notify(error instanceof Error ? error.message : String(error));
        return null;
      }
    },
    [apply, notify, refreshSkinsAndPlugins]
  );

  const handleGetPluginSource = useCallback(
    async (pluginId: string) => {
      try {
        return await ipc.getPluginSource(pluginId);
      } catch (error) {
        notify(error instanceof Error ? error.message : String(error));
        return null;
      }
    },
    [notify]
  );

  const handleSavePluginSource = useCallback(
    async (pluginId: string, files: PluginSourceFiles) => {
      try {
        const updated = await ipc.savePluginSource(pluginId, files);
        await refreshSkinsAndPlugins();
        notify(`Saved & reloaded "${updated.manifest.name}"`);
        return updated;
      } catch (error) {
        notify(error instanceof Error ? error.message : String(error));
        return null;
      }
    },
    [notify, refreshSkinsAndPlugins]
  );

  const handleRunPluginCommand = useCallback(async (pluginId: string, commandId: string) => {
    await runtimeRef.current?.runCommand(pluginId, commandId);
  }, []);

  const handleOpenDataSubdir = useCallback(
    async (kind: "plugins" | "skins" | "data") => {
      try {
        const path = await ipc.openDataSubdir(kind);
        notify(`Opened ${path}`);
      } catch (error) {
        notify(error instanceof Error ? error.message : String(error));
      }
    },
    [notify]
  );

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
        if (pluginOutput) setPluginOutput(null);
        else if (panel) closePanel();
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

  const isExpanded = state.mode === "expanded";
  const activePluginCount = installedPlugins.filter((p) => p.enabled).length;

  const overlays = (
    <>
      {panel && (
        <div data-panel-host>
          {panel === "settings" && (
            <SettingsPopover
              skins={skins}
              activeSkinId={state.skinId || state.theme}
              activePluginCount={activePluginCount}
              miniCapsule={state.miniCapsule}
              launchAtStartup={state.launchAtStartup}
              onSelectSkin={(id) => void handleSelectSkin(id)}
              onOpenSkinStudio={() => openPanel("skins")}
              onOpenPluginHub={() => openPanel("plugins")}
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
          {panel === "skins" && (
            <SkinStudioModal
              skins={skins}
              activeSkinId={state.skinId || state.theme}
              expanded={isExpanded}
              onSelectSkin={handleSelectSkin}
              onSaveCustomSkin={handleSaveCustomSkin}
              onDeleteCustomSkin={handleDeleteCustomSkin}
              onImportSkinJson={handleImportSkinJson}
              onExportSkinJson={handleExportSkinJson}
              onOpenSkinsDir={() => handleOpenDataSubdir("skins")}
              onPreviewSkin={setPreviewSkin}
              onToast={notify}
              onClose={closePanel}
            />
          )}
          {panel === "plugins" && (
            <PluginHubModal
              installed={installedPlugins}
              marketplace={marketplacePlugins}
              logs={pluginLogs}
              expanded={isExpanded}
              onRefreshMarketplace={refreshMarketplace}
              onInstallMarketplace={handleInstallMarketplacePlugin}
              onInstallLocal={handleInstallLocalPlugin}
              onUninstall={handleUninstallPlugin}
              onToggleEnabled={handleTogglePluginEnabled}
              onReloadPlugins={handleReloadPlugins}
              onScaffoldPlugin={handleScaffoldPlugin}
              onGetSource={handleGetPluginSource}
              onSaveSource={handleSavePluginSource}
              onRunCommand={handleRunPluginCommand}
              onClearLogs={() => runtimeRef.current?.clearLogs()}
              onOpenPluginsDir={() => handleOpenDataSubdir("plugins")}
              onToast={notify}
              onClose={closePanel}
            />
          )}
          {panel === "pluginActions" && (
            <PluginActionsPopover
              commands={pluginCommands}
              onRunCommand={(pid, cid) => void handleRunPluginCommand(pid, cid)}
              onOpenMarket={() => openPanel("plugins")}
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
      {pluginOutput && (
        <PluginResultModal
          output={pluginOutput}
          onCopy={(text) =>
            void ipc.copyPlainText(text).then(
              () => notify("Plugin output copied"),
              () => notify("Copy failed")
            )
          }
          onReplaceNote={(text) => {
            undoContentRef.current = state.content;
            changeContent(text);
            notify("Replaced note with plugin output", true);
          }}
          onClose={() => setPluginOutput(null)}
        />
      )}
      {toast && <ToastBar {...toast} onUndo={undo} />}
    </>
  );

  const shared = {
    content: state.content,
    autoPaste: state.autoPaste,
    flashCapture: flash,
    settingsOpen: panel === "settings",
    skinsOpen: panel === "skins",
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
        pluginCommandCount={pluginCommands.length}
        linked={!!activeArchive}
        modified={modified}
        expanded={isExpanded}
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
    onToggleSkins: () => openPanel("skins"),
    onToggleSettings: () => openPanel("settings"),
    onCollapse: () => changeMode("collapsed"),
    onStartDrag: () => {
      ipc.startWindowDrag().catch((error) => notify(String(error)));
    },
  };

  return (
    <div
      className={`fn-skin-root w-full h-full theme-${activeSkin.base}`}
      style={skinVars}
      data-skin={activeSkin.id}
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
          pluginsOpen={panel === "plugins"}
          pluginButtons={pluginButtons}
          onChangeLayout={setExpandedLayout}
          onTogglePlugins={() => openPanel("plugins")}
          onRunPluginCommand={(pid, cid) => void handleRunPluginCommand(pid, cid)}
          onShrinkToCompact={() => changeMode("compact")}
        />
      )}
    </div>
  );
}
