import { useState } from "react";
import { Check, GitBranch, GitCommitHorizontal, X } from "lucide-react";
import type { ArchiveItem } from "../types";

interface Props {
  item: ArchiveItem;
  modified: boolean;
  canCommit: boolean;
  onCommit: (message?: string) => Promise<boolean>;
  onHistory: () => void;
  onDetach: () => void;
}

export function ActiveArchiveStrip({
  item,
  modified,
  canCommit,
  onCommit,
  onHistory,
  onDetach,
}: Props) {
  const [message, setMessage] = useState<string | null>(null);
  const editing = modified && message !== null;
  return (
    <div className="fn-archive-strip" aria-label="Linked archive">
      <GitBranch size={13} aria-hidden="true" />
      {editing ? (
        <form
          className="flex min-w-0 flex-1 items-center gap-1"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await onCommit(message)) setMessage(null);
          }}
        >
          <input
            autoFocus
            aria-label="Commit message"
            placeholder="Commit message (optional)"
            className="fn-input flex-1"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                setMessage(null);
              }
              if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") setMessage(null);
            }}
          />
          <button className="fn-icon" type="submit" title="Commit" disabled={!canCommit}>
            <Check size={14} />
          </button>
        </form>
      ) : (
        <>
          <span className="min-w-0 truncate font-medium" title={item.preview}>
            {item.preview || "Untitled"}
          </span>
          <span className="fn-badge fn-mono">
            v{item.versionCount}
            {item.headCommit && <span> · {item.headCommit.slice(0, 7)}</span>}
          </span>
          {modified && <span className="fn-modified">Modified</span>}
          <span className="flex-1" />
          {modified && (
            <button
              className="fn-small-button"
              disabled={!canCommit}
              onClick={() => setMessage("")}
            >
              Commit
            </button>
          )}
        </>
      )}
      <button
        className="fn-icon"
        data-popover-trigger
        title="Git version history"
        aria-label="Git version history"
        onClick={onHistory}
      >
        <GitCommitHorizontal size={15} />
      </button>
      <button
        className="fn-icon"
        title="Detach archive · keep text"
        aria-label="Detach archive"
        onClick={onDetach}
      >
        <X size={13} />
      </button>
    </div>
  );
}
