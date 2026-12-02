import { Blocks, Play, Sparkles, X } from "lucide-react";
import type { RegisteredPluginCommand } from "../lib/pluginRuntime";

interface PluginActionsPopoverProps {
  commands: RegisteredPluginCommand[];
  onRunCommand: (pluginId: string, commandId: string) => void;
  onOpenMarket: () => void;
  onClose: () => void;
}

export function PluginActionsPopover({
  commands,
  onRunCommand,
  onOpenMarket,
  onClose,
}: PluginActionsPopoverProps) {
  return (
    <section
      aria-label="Plugin Actions"
      className="fn-popover fn-archive !w-[288px]"
    >
      <header className="fn-popover-header">
        <div className="flex items-center gap-1.5">
          <Sparkles size={13} style={{ color: "var(--accent)" }} />
          <h2>Plugin Actions</h2>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            className="fn-small-button"
            onClick={onOpenMarket}
          >
            <Blocks size={11} />
            Market
          </button>
          <button
            type="button"
            className="fn-icon"
            onClick={onClose}
            aria-label="Close plugin actions"
          >
            <X size={13} />
          </button>
        </div>
      </header>

      <div className="fn-archive-list fn-scroll">
        {commands.length === 0 ? (
          <div className="fn-empty space-y-2 py-5">
            <p>No active plugin commands yet.</p>
            <button
              type="button"
              className="fn-small-button fn-small-primary"
              onClick={onOpenMarket}
            >
              <Blocks size={11} />
              Open Plugin Market
            </button>
          </div>
        ) : (
          commands.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                onRunCommand(item.pluginId, item.command.id);
                onClose();
              }}
              className="w-full text-left flex items-center justify-between gap-2 px-2.5 py-2 rounded-[7px] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
            >
              <div className="min-w-0">
                <div className="text-[11.5px] font-medium text-[var(--text-primary)] truncate">
                  {item.command.title}
                </div>
                <div className="text-[10px] text-[var(--text-muted)] truncate">
                  {item.pluginName}
                  {item.command.description ? ` · ${item.command.description}` : ""}
                </div>
              </div>
              <Play size={11.5} className="shrink-0 text-[var(--text-secondary)]" />
            </button>
          ))
        )}
      </div>
    </section>
  );
}
