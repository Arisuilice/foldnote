import { Archive, Blocks, BookmarkCheck, Check, Eraser, History } from "lucide-react";

export type FeedbackAction = "copy" | "cut" | "archive" | "clear";
export type Panel =
  | "archive"
  | "history"
  | "settings"
  | "skins"
  | "plugins"
  | "pluginActions"
  | null;

interface Props {
  content: string;
  archiveCount: number;
  pluginCommandCount: number;
  linked: boolean;
  modified: boolean;
  expanded: boolean;
  panel: Panel;
  feedback: FeedbackAction | null;
  onPanel: (panel: Exclude<Panel, null>) => void;
  onArchive: () => void;
  onCopy: () => void;
  onCut: () => void;
  onClear: () => void;
  onBack: () => void;
}

export function NoteDock({
  content,
  archiveCount,
  pluginCommandCount,
  linked,
  modified,
  expanded,
  panel,
  feedback,
  onPanel,
  onArchive,
  onCopy,
  onCut,
  onClear,
  onBack,
}: Props) {
  const saved = feedback === "archive" && linked && !modified;
  return (
    <footer className="fn-dock">
      <div className="flex items-center gap-1 min-w-0">
        <button
          className="fn-icon"
          data-popover-trigger
          aria-label="History"
          title="历史快照"
          aria-expanded={panel === "history"}
          onClick={() => onPanel("history")}
        >
          <History size={14} />
        </button>
        <button
          className="fn-icon relative"
          data-popover-trigger
          aria-label="Archive list"
          title={`归档箱 (${archiveCount})`}
          aria-expanded={panel === "archive"}
          onClick={() => onPanel("archive")}
        >
          <Archive size={14} />
          {archiveCount > 0 && <i className="fn-archive-mark" />}
        </button>
        <button
          className="fn-icon relative"
          data-popover-trigger
          aria-label="Plugins"
          title={
            pluginCommandCount > 0
              ? `插件动作 (${pluginCommandCount})`
              : "插件市场与开发"
          }
          aria-expanded={panel === "pluginActions" || panel === "plugins"}
          onClick={() => onPanel(pluginCommandCount > 0 ? "pluginActions" : "plugins")}
        >
          <Blocks size={13.5} />
          {pluginCommandCount > 0 && <i className="fn-archive-mark" />}
        </button>
        <span className="fn-count fn-mono truncate" title={`${content.length} chars`}>
          {content.length} chars
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {expanded && (
          <button className="fn-dock-back" onClick={onBack}>
            Back
          </button>
        )}
        <button
          className="fn-icon"
          disabled={!content}
          title="一键清除 (Ctrl+Shift+Backspace)"
          aria-label="Clear"
          onClick={onClear}
        >
          {feedback === "clear" ? <Check size={14} /> : <Eraser size={14} />}
        </button>
        <button
          className="fn-dock-button"
          onClick={onArchive}
          disabled={!content.trim()}
          title={linked ? "Commit (Ctrl+S)" : "Archive (Ctrl+S)"}
        >
          {saved ? <Check size={12} /> : linked && !modified && <BookmarkCheck size={12} />}
          {saved ? "Saved" : linked ? (modified ? "Commit" : "Synced") : "Archive"}
        </button>
        <button
          className="fn-dock-button"
          onClick={onCut}
          disabled={!content}
          title="一键剪切并清空 (Ctrl+Shift+X)"
        >
          {feedback === "cut" && <Check size={12} />}Cut
        </button>
        <button
          className="fn-dock-button fn-primary"
          onClick={onCopy}
          disabled={!content}
          title="一键复制 (Ctrl+Shift+C)"
        >
          {feedback === "copy" ? "Copied" : "Copy"}
        </button>
      </div>
    </footer>
  );
}
