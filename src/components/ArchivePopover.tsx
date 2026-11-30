import { useEffect, useState } from "react";
import { ArrowLeft, Copy, GitCommitHorizontal, Plus, Search, Trash2, X } from "lucide-react";
import { getArchiveDiff, getArchiveHistory, getRuntimeInfo } from "../lib/ipc";
import { formatRelativeTime } from "../lib/markdown";
import type { ArchiveDiff, ArchiveItem, ArchiveRevision, RuntimeInfoSummary } from "../types";

interface ArchivePopoverProps {
  items: ArchiveItem[];
  activeArchiveId: string | null;
  initialHistoryArchiveId: string | null;
  onHistoryArchiveChange: (id: string | null) => void;
  canArchiveCurrent: boolean;
  onSaveNew: () => void;
  onSelect: (id: string) => void;
  onCopy: (id: string) => void;
  onDelete: (id: string) => void;
  onLoadRevision: (id: string, hash: string) => Promise<void>;
  onRollback: (id: string, hash: string) => Promise<void>;
  onClose: () => void;
}

function RevisionDetail({
  item,
  rev,
  onLoadRevision,
  onRollback,
}: {
  item: ArchiveItem;
  rev: ArchiveRevision;
} & Pick<ArchivePopoverProps, "onLoadRevision" | "onRollback">) {
  const [diff, setDiff] = useState<ArchiveDiff | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    getArchiveDiff(item.id, rev.hash).then(
      (value) => {
        if (active) setDiff(value);
      },
      () => {
        if (active) setError(true);
      }
    );
    return () => {
      active = false;
    };
  }, [item.id, rev.hash]);

  async function act(action: typeof onRollback) {
    setBusy(true);
    try {
      await action(item.id, rev.hash);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div
        className="fn-diff fn-mono fn-scroll"
        role="region"
        aria-label={`Diff for ${rev.shortHash}`}
        tabIndex={0}
      >
        {diff ? (
          diff.lines.map((line, index) => (
            <div key={index} className="fn-diff-line" data-kind={line.kind}>
              <span>{line.oldLine}</span>
              <span>{line.newLine}</span>
              <span>{line.kind === "added" ? "+" : line.kind === "removed" ? "−" : " "}</span>
              <code>{line.text || " "}</code>
            </div>
          ))
        ) : (
          <p className="fn-empty">{error ? "Diff unavailable" : "Loading diff…"}</p>
        )}
      </div>
      <footer className="fn-revision-actions">
        <code className="mr-auto fn-mono">{rev.shortHash}</code>
        <button className="fn-small-button" disabled={busy} onClick={() => act(onLoadRevision)}>
          Load in Editor
        </button>
        <button
          className="fn-small-button"
          disabled={busy}
          title="Create a revert commit"
          onClick={() => act(onRollback)}
        >
          Rollback
        </button>
      </footer>
    </>
  );
}

function VersionHistory({
  item,
  onBack,
  onClose,
  onLoadRevision,
  onRollback,
}: {
  item: ArchiveItem;
  onBack: () => void;
} & Pick<ArchivePopoverProps, "onClose" | "onLoadRevision" | "onRollback">) {
  const [revisions, setRevisions] = useState<ArchiveRevision[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [backend, setBackend] = useState<RuntimeInfoSummary["gitBackend"] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    getRuntimeInfo()
      .then((info) => {
        if (active) setBackend(info.gitBackend);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    let active = true;
    setError(false);
    getArchiveHistory(item.id).then(
      (rows) => {
        if (!active) return;
        setRevisions(rows);
        setSelected(rows[0]?.hash ?? null);
      },
      () => {
        if (active) setError(true);
      }
    );
    return () => {
      active = false;
    };
  }, [item.id, item.versionCount, item.headCommit]);

  const rev = revisions?.find((row) => row.hash === selected);
  return (
    <>
      <header className="fn-popover-header gap-1.5">
        <button
          autoFocus
          className="fn-icon"
          onClick={onBack}
          title="Back to archives"
          aria-label="Back to archives"
        >
          <ArrowLeft size={14} />
        </button>
        <h2 className="flex-1 truncate" title={item.preview}>
          {item.preview || "Untitled"}
        </h2>
        <span className="fn-mono text-[10px]">v{item.versionCount}</span>
        {backend && <span className="fn-badge">{backend === "git" ? "git" : "local"}</span>}
        <button className="fn-icon" onClick={onClose} aria-label="Close archive">
          <X size={13} />
        </button>
      </header>
      {error ? (
        <p className="fn-empty">Could not load revisions</p>
      ) : (
        <>
          <ol className="fn-timeline fn-scroll" aria-label="Version history">
            {revisions?.map((row) => (
              <li key={row.hash}>
                <button aria-pressed={row.hash === selected} onClick={() => setSelected(row.hash)}>
                  <span className="fn-mono">{row.shortHash}</span>
                  <strong className="truncate" title={row.message}>
                    {row.message}
                  </strong>
                  <span className="fn-mono">
                    +{row.additions} / −{row.deletions}
                  </span>
                  <time dateTime={new Date(row.timestamp).toISOString()}>
                    {formatRelativeTime(row.timestamp)}
                  </time>
                </button>
              </li>
            ))}
            {!revisions?.length && (
              <li className="fn-empty">{revisions ? "No revisions yet" : "Loading revisions…"}</li>
            )}
          </ol>
          {rev && (
            <RevisionDetail
              key={rev.hash}
              item={item}
              rev={rev}
              onLoadRevision={onLoadRevision}
              onRollback={onRollback}
            />
          )}
        </>
      )}
    </>
  );
}

export function ArchivePopover({
  items,
  activeArchiveId,
  initialHistoryArchiveId,
  onHistoryArchiveChange,
  canArchiveCurrent,
  onSaveNew,
  onSelect,
  onCopy,
  onDelete,
  onClose,
  onLoadRevision,
  onRollback,
}: ArchivePopoverProps) {
  const [query, setQuery] = useState("");
  const item = items.find((a) => a.id === initialHistoryArchiveId);
  const filter = query.trim().toLowerCase();
  const rows = items.filter(
    (a) => a.content.toLowerCase().includes(filter) || a.preview.toLowerCase().includes(filter)
  );

  return (
    <section
      aria-label={item ? "Git version history" : "Archive"}
      className={`fn-popover fn-archive ${item ? "fn-versions" : ""}`}
    >
      {item ? (
        <VersionHistory
          key={item.id}
          item={item}
          onBack={() => onHistoryArchiveChange(null)}
          onClose={onClose}
          onLoadRevision={onLoadRevision}
          onRollback={onRollback}
        />
      ) : (
        <>
          <header className="fn-popover-header gap-1.5">
            <h2 className="mr-auto">Archive ({items.length})</h2>
            {canArchiveCurrent && (
              <button className="fn-small-button" onClick={onSaveNew}>
                <Plus size={12} />
                Save as New
              </button>
            )}
            <button className="fn-icon" onClick={onClose} aria-label="Close archive">
              <X size={13} />
            </button>
          </header>
          {(items.length >= 4 || query) && (
            <search className="fn-search">
              <Search size={13} />
              <input
                className="fn-input flex-1"
                type="search"
                aria-label="Filter archives"
                placeholder="Filter archives…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </search>
          )}
          <ul className="fn-archive-list fn-scroll">
            {rows.map((row) => (
              <li key={row.id} className="fn-archive-row">
                <button
                  className="min-w-0 flex-1 text-left"
                  onClick={() => onSelect(row.id)}
                  aria-current={row.id === activeArchiveId || undefined}
                >
                  <span className="flex items-center gap-1.5">
                    {row.id === activeArchiveId && (
                      <i className="fn-dot" data-live="true" aria-label="Active archive" />
                    )}
                    <strong className="truncate">{row.preview || "Untitled"}</strong>
                  </span>
                  <small className="fn-mono">
                    <span className="fn-badge">
                      v{row.versionCount}
                      {row.headCommit && ` · ${row.headCommit.slice(0, 7)}`}
                    </span>
                    <span>{Array.from(row.content).length} chars</span>
                    <span>{formatRelativeTime(row.updatedAt || row.createdAt)}</span>
                  </small>
                </button>
                <div className="fn-row-actions">
                  <button
                    className="fn-icon"
                    title="Git Versions"
                    onClick={() => onHistoryArchiveChange(row.id)}
                  >
                    <GitCommitHorizontal size={14} />
                  </button>
                  <button className="fn-icon" title="Copy archive" onClick={() => onCopy(row.id)}>
                    <Copy size={12} />
                  </button>
                  <button
                    className="fn-icon"
                    title="Delete archive"
                    onClick={() => onDelete(row.id)}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </li>
            ))}
            {!rows.length && (
              <li className="fn-empty">
                {items.length ? "No matching archives" : "No archived notes yet"}
              </li>
            )}
          </ul>
        </>
      )}
    </section>
  );
}
