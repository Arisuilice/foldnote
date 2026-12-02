import type {
  InstalledPlugin,
  PluginCommandContribution,
  PluginPanelOutput,
  PluginRuntimeLog,
  PluginToolbarButton,
} from "../types";

export interface PluginHostBridge {
  getContent: () => string;
  setContent: (next: string) => void;
  toast: (message: string) => void;
  showPanel: (output: PluginPanelOutput) => void;
  copyToClipboard: (text: string) => Promise<void>;
  archiveNote: (content: string, message?: string) => Promise<void>;
  getStorage: (pluginId: string) => Promise<unknown>;
  setStorage: (pluginId: string, data: unknown) => Promise<void>;
}

export interface RegisteredPluginCommand {
  pluginId: string;
  pluginName: string;
  command: PluginCommandContribution;
  key: string;
}

export interface RegisteredToolbarButton {
  pluginId: string;
  pluginName: string;
  button: PluginToolbarButton;
  commandKey: string;
}

type CommandHandler = (ctx: { content: string }) => void | Promise<void>;

interface LoadedInstance {
  plugin: InstalledPlugin;
  deactivate?: () => void;
  handlers: Map<string, CommandHandler>;
}

const LOG_LIMIT = 80;

export class PluginRuntimeManager {
  private instances = new Map<string, LoadedInstance>();
  private logs: PluginRuntimeLog[] = [];
  private listeners = new Set<() => void>();
  private host: PluginHostBridge;

  constructor(host: PluginHostBridge) {
    this.host = host;
  }

  updateHost(host: PluginHostBridge) {
    this.host = host;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit() {
    for (const listener of this.listeners) listener();
  }

  private addLog(pluginId: string, level: PluginRuntimeLog["level"], message: string) {
    this.logs = [
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        pluginId,
        level,
        message,
        timestamp: Date.now(),
      },
      ...this.logs,
    ].slice(0, LOG_LIMIT);
    this.emit();
  }

  getLogs(): PluginRuntimeLog[] {
    return this.logs;
  }

  clearLogs() {
    this.logs = [];
    this.emit();
  }

  private syncPluginStyle(pluginId: string, css: string | null) {
    if (typeof document === "undefined") return;
    const selector = `style[data-foldnote-plugin="${CSS.escape(pluginId)}"]`;
    const existing = document.head.querySelector<HTMLStyleElement>(selector);
    const trimmed = css?.trim() ?? "";
    if (!trimmed) {
      existing?.remove();
      return;
    }
    const styleEl = existing ?? document.createElement("style");
    styleEl.dataset.foldnotePlugin = pluginId;
    styleEl.textContent = trimmed;
    if (!existing) document.head.appendChild(styleEl);
  }

  private removeAllStylesExcept(activeIds: Set<string>) {
    if (typeof document === "undefined") return;
    document.head
      .querySelectorAll<HTMLStyleElement>("style[data-foldnote-plugin]")
      .forEach((el) => {
        const id = el.dataset.foldnotePlugin;
        if (!id || !activeIds.has(id)) el.remove();
      });
  }

  syncPlugins(plugins: InstalledPlugin[]) {
    for (const [id, inst] of this.instances.entries()) {
      try {
        inst.deactivate?.();
      } catch (err) {
        this.addLog(id, "warn", `deactivate() error: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    this.instances.clear();

    const activeIds = new Set<string>();

    for (const plugin of plugins) {
      if (!plugin.enabled) continue;
      const id = plugin.manifest.id;
      activeIds.add(id);

      if (plugin.loadError) {
        this.addLog(id, "error", `Load error: ${plugin.loadError}`);
        continue;
      }

      this.syncPluginStyle(id, plugin.styleCss);
      const handlers = new Map<string, CommandHandler>();
      const permissions = new Set(plugin.manifest.permissions);

      const requirePerm = (perm: string) => {
        if (!permissions.has(perm)) {
          throw new Error(`Plugin '${id}' missing required permission '${perm}'`);
        }
      };

      const api = {
        pluginId: id,
        log: (...args: unknown[]) => {
          this.addLog(
            id,
            "info",
            args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ")
          );
        },
        commands: {
          register: (commandId: string, handler: CommandHandler) => {
            if (typeof handler !== "function") {
              throw new Error(`Command '${commandId}' handler must be a function`);
            }
            handlers.set(commandId, handler);
          },
        },
        note: {
          getContent: () => {
            requirePerm("note:read");
            return this.host.getContent();
          },
          setContent: (next: string) => {
            requirePerm("note:write");
            this.host.setContent(String(next));
          },
          append: (text: string) => {
            requirePerm("note:write");
            this.host.setContent(`${this.host.getContent()}${text}`);
          },
          prepend: (text: string) => {
            requirePerm("note:write");
            this.host.setContent(`${text}${this.host.getContent()}`);
          },
        },
        ui: {
          toast: (message: string) => {
            this.host.toast(String(message));
          },
          showPanel: (title: string, markdown: string) => {
            requirePerm("ui:panel");
            this.host.showPanel({
              pluginId: id,
              pluginName: plugin.manifest.name,
              title: String(title),
              markdown: String(markdown),
            });
          },
        },
        clipboard: {
          copy: async (text: string) => {
            requirePerm("clipboard:write");
            await this.host.copyToClipboard(String(text));
          },
        },
        archive: {
          save: async (content: string, message?: string) => {
            requirePerm("archive:write");
            await this.host.archiveNote(String(content), message);
          },
        },
        storage: {
          get: async () => {
            requirePerm("storage");
            return this.host.getStorage(id);
          },
          set: async (data: unknown) => {
            requirePerm("storage");
            await this.host.setStorage(id, data);
          },
        },
      };

      try {
        const moduleObj: { exports: { activate?: (a: typeof api) => void; deactivate?: () => void } } = {
          exports: {},
        };
        const fn = new Function("api", "exports", "module", plugin.scriptCode);
        fn(api, moduleObj.exports, moduleObj);
        const exported = moduleObj.exports;
        if (typeof exported?.activate === "function") {
          exported.activate(api);
        }
        this.instances.set(id, {
          plugin,
          deactivate: typeof exported?.deactivate === "function" ? exported.deactivate : undefined,
          handlers,
        });
      } catch (err) {
        this.addLog(
          id,
          "error",
          `Activation failed: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }

    this.removeAllStylesExcept(activeIds);
    this.emit();
  }

  getCommands(): RegisteredPluginCommand[] {
    const out: RegisteredPluginCommand[] = [];
    for (const [pluginId, inst] of this.instances.entries()) {
      for (const cmd of inst.plugin.manifest.contributes.commands) {
        out.push({
          pluginId,
          pluginName: inst.plugin.manifest.name,
          command: cmd,
          key: `${pluginId}:${cmd.id}`,
        });
      }
    }
    return out;
  }

  getToolbarButtons(): RegisteredToolbarButton[] {
    const out: RegisteredToolbarButton[] = [];
    for (const [pluginId, inst] of this.instances.entries()) {
      for (const button of inst.plugin.manifest.contributes.toolbarButtons) {
        out.push({
          pluginId,
          pluginName: inst.plugin.manifest.name,
          button,
          commandKey: `${pluginId}:${button.commandId}`,
        });
      }
    }
    return out;
  }

  async runCommand(pluginId: string, commandId: string): Promise<void> {
    const inst = this.instances.get(pluginId);
    if (!inst) {
      const msg = `Plugin '${pluginId}' is not active`;
      this.addLog(pluginId, "error", msg);
      this.host.toast(msg);
      return;
    }
    const handler = inst.handlers.get(commandId);
    if (!handler) {
      const msg = `Command '${commandId}' is not registered by '${pluginId}'`;
      this.addLog(pluginId, "error", msg);
      this.host.toast(msg);
      return;
    }
    try {
      const canRead = inst.plugin.manifest.permissions.includes("note:read");
      await handler({ content: canRead ? this.host.getContent() : "" });
      this.addLog(pluginId, "info", `Executed command '${commandId}'`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.addLog(pluginId, "error", `Command '${commandId}' failed: ${msg}`);
      this.host.toast(`Plugin error: ${msg}`);
    }
  }

  dispose() {
    for (const inst of this.instances.values()) {
      try {
        inst.deactivate?.();
      } catch {
        // Ignore teardown errors
      }
    }
    this.instances.clear();
    this.removeAllStylesExcept(new Set());
  }
}
