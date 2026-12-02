import { Copy, FileEdit, Sparkles, X } from "lucide-react";
import type { PluginPanelOutput } from "../types";
import { MarkdownView } from "./MarkdownView";

interface PluginResultModalProps {
  output: PluginPanelOutput;
  onCopy: (text: string) => void;
  onReplaceNote: (text: string) => void;
  onClose: () => void;
}

export function PluginResultModal({
  output,
  onCopy,
  onReplaceNote,
  onClose,
}: PluginResultModalProps) {
  return (
    <section
      aria-label={output.title}
      className="fn-sheet fn-result-sheet absolute inset-0 z-40 flex flex-col overflow-hidden"
    >
      <header className="fn-popover-header px-3.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <Sparkles size={13.5} style={{ color: "var(--accent)" }} />
          <h2 className="text-[12.5px] font-semibold truncate">{output.title}</h2>
          <span className="fn-badge shrink-0">{output.pluginName}</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            className="fn-small-button"
            onClick={() => onCopy(output.markdown)}
          >
            <Copy size={11} />
            Copy
          </button>
          <button
            type="button"
            className="fn-small-button"
            onClick={() => {
              onReplaceNote(output.markdown);
              onClose();
            }}
          >
            <FileEdit size={11} />
            Use as Note
          </button>
          <button
            type="button"
            className="fn-icon"
            onClick={onClose}
            aria-label="Close plugin output"
          >
            <X size={14} />
          </button>
        </div>
      </header>
      <div className="flex-1 min-h-0 overflow-y-auto fn-scroll px-5 py-4">
        <MarkdownView
          content={output.markdown}
          autoPaste={false}
          onToggleTask={() => {}}
        />
      </div>
    </section>
  );
}
