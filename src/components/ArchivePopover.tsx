import { useMemo, useState } from "react";
import { BookmarkPlus, Copy, Search, Trash2, X } from "lucide-react";
import type { ArchiveItem } from "../types";
import { formatRelativeTime } from "../lib/markdown";

interface ArchivePopoverProps {
  items: ArchiveItem[];
  canArchiveCurrent: boolean;
  onArchiveCurrent: () => void;
  onSelect: (id: string) => void;
  onCopy: (id: string) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

export function ArchivePopover({
  items,
  canArchiveCurrent,
  onArchiveCurrent,
  onSelect,
  onCopy,
  onDelete,
  onClose,
}: ArchivePopoverProps) {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.preview.toLowerCase().includes(q) ||
        item.content.toLowerCase().includes(q)
    );
  }, [items, query]);

  return (
    <div
      className="absolute bottom-[50px] left-[16px] z-30 w-[280px] rounded-[10px] overflow-hidden"
      style={{
        backgroundColor: "var(--bg-solid)",
        border: "1px solid var(--border-strong)",
        boxShadow: "var(--card-shadow)",
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className="h-[34px] px-3 flex items-center justify-between"
        style={{ borderBottom: "1px solid var(--border-hairline)" }}
      >
        <span
          className="text-[11.5px] font-medium tracking-tight"
          style={{ color: "var(--text-secondary)" }}
        >
          Archive ({items.length})
        </span>
        <div className="flex items-center gap-1">
          {canArchiveCurrent && (
            <button
              type="button"
              onClick={onArchiveCurrent}
              title="归档当前内容 (Ctrl+S)"
              className="w-6 h-6 rounded-md inline-flex items-center justify-center transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
              style={{ color: "var(--text-secondary)" }}
            >
              <BookmarkPlus size={13} strokeWidth={1.6} />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            title="关闭"
            className="w-6 h-6 rounded-md inline-flex items-center justify-center transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
            style={{ color: "var(--text-muted)" }}
          >
            <X size={13} strokeWidth={1.6} />
          </button>
        </div>
      </div>

      {items.length >= 4 && (
        <div
          className="px-2.5 py-1.5 flex items-center gap-1.5"
          style={{ borderBottom: "1px solid var(--border-hairline)" }}
        >
          <Search
            size={12}
            strokeWidth={1.6}
            className="shrink-0"
            style={{ color: "var(--text-muted)" }}
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter archives..."
            className="w-full bg-transparent outline-none text-[11.5px]"
            style={{ color: "var(--text-primary)" }}
          />
        </div>
      )}

      <div className="max-h-[230px] overflow-y-auto fn-scroll p-1.5 space-y-0.5">
        {filtered.length === 0 ? (
          <div
            className="py-7 px-3 text-center text-[11.5px]"
            style={{ color: "var(--text-muted)" }}
          >
            {items.length === 0
              ? "No archived notes yet"
              : "No matching archives"}
          </div>
        ) : (
          filtered.map((item) => (
            <div
              key={item.id}
              role="button"
              tabIndex={0}
              onClick={() => onSelect(item.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelect(item.id);
                }
              }}
              className="group w-full text-left px-2.5 py-2 rounded-[7px] transition-colors cursor-pointer hover:bg-[var(--bg-hover)] flex items-center justify-between gap-2"
            >
              <div className="min-w-0 flex-1">
                <div
                  className="text-[12px] font-medium truncate"
                  style={{ color: "var(--text-primary)" }}
                >
                  {item.preview || "Empty"}
                </div>
                <div
                  className="mt-0.5 flex items-center gap-2 text-[10.5px] fn-mono"
                  style={{ color: "var(--text-muted)" }}
                >
                  <span>{item.content.length} chars</span>
                  <span>·</span>
                  <span>{formatRelativeTime(item.createdAt)}</span>
                </div>
              </div>

              <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCopy(item.id);
                  }}
                  title="复制此归档"
                  className="w-6 h-6 rounded-md inline-flex items-center justify-center transition-colors cursor-pointer hover:bg-[var(--bg-active)]"
                  style={{ color: "var(--text-secondary)" }}
                >
                  <Copy size={12} strokeWidth={1.6} />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDelete(item.id);
                  }}
                  title="删除归档"
                  className="w-6 h-6 rounded-md inline-flex items-center justify-center transition-colors cursor-pointer hover:bg-[var(--bg-active)]"
                  style={{ color: "var(--text-muted)" }}
                >
                  <Trash2 size={12} strokeWidth={1.6} />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
