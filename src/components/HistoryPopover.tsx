import { BookmarkPlus, Trash2, X } from "lucide-react";
import type { HistoryItem } from "../types";
import { formatRelativeTime } from "../lib/markdown";

interface HistoryPopoverProps {
  items: HistoryItem[];
  onSelect: (id: string) => void;
  onArchive: (id: string) => void;
  onClear: () => void;
  onClose: () => void;
}

const SOURCE_LABELS: Record<HistoryItem["source"], string> = {
  auto: "auto",
  manual: "paste",
  edit: "edit",
  cut: "cut",
  clear: "clear",
  cli: "cli",
};

export function HistoryPopover({
  items,
  onSelect,
  onArchive,
  onClear,
  onClose,
}: HistoryPopoverProps) {
  return (
    <div
      className="absolute bottom-[50px] left-[16px] z-30 w-[264px] rounded-[10px] overflow-hidden"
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
          History ({items.length})
        </span>
        <div className="flex items-center gap-1">
          {items.length > 0 && (
            <button
              type="button"
              onClick={onClear}
              title="清空历史记录"
              className="w-6 h-6 rounded-md inline-flex items-center justify-center transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
              style={{ color: "var(--text-muted)" }}
            >
              <Trash2 size={12.5} strokeWidth={1.6} />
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

      <div className="max-h-[220px] overflow-y-auto fn-scroll p-1.5 space-y-0.5">
        {items.length === 0 ? (
          <div
            className="py-7 text-center text-[11.5px]"
            style={{ color: "var(--text-muted)" }}
          >
            No recent snapshots
          </div>
        ) : (
          items.map((item) => (
            <div
              key={item.id}
              role="button"
              tabIndex={0}
              onClick={() => onSelect(item.id)}
              onKeyDown={(e) => {
                if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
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
                  className="mt-0.5 flex items-center justify-between text-[10.5px] fn-mono"
                  style={{ color: "var(--text-muted)" }}
                >
                  <span>{SOURCE_LABELS[item.source]}</span>
                  <span>{formatRelativeTime(item.createdAt)}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onArchive(item.id);
                }}
                title="转存到归档"
                className="w-6 h-6 rounded-md inline-flex items-center justify-center shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity cursor-pointer hover:bg-[var(--bg-active)]"
                style={{ color: "var(--text-secondary)" }}
              >
                <BookmarkPlus size={12.5} strokeWidth={1.6} />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
