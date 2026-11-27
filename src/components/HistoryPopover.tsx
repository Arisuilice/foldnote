import { Trash2, X } from "lucide-react";
import type { HistoryItem } from "../types";
import { formatRelativeTime } from "../lib/markdown";

interface HistoryPopoverProps {
  items: HistoryItem[];
  onSelect: (id: string) => void;
  onClear: () => void;
  onClose: () => void;
}

const SOURCE_LABELS: Record<HistoryItem["source"], string> = {
  auto: "auto",
  manual: "paste",
  edit: "edit",
  cut: "cut",
};

export function HistoryPopover({
  items,
  onSelect,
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
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              className="w-full text-left px-2.5 py-2 rounded-[7px] transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
            >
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
            </button>
          ))
        )}
      </div>
    </div>
  );
}
