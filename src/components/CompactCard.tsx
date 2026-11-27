import { useEffect, useRef } from "react";
import {
  Archive,
  BookmarkCheck,
  Check,
  ClipboardPaste,
  Eye,
  History,
  Maximize2,
  Minus,
  Moon,
  Pencil,
  Pin,
  Sun,
} from "lucide-react";
import type { ArchiveItem, HistoryItem, ThemeMode } from "../types";
import { MarkdownView } from "./MarkdownView";
import { HistoryPopover } from "./HistoryPopover";
import { ArchivePopover } from "./ArchivePopover";
import { ToastBar } from "./ToastBar";

interface CompactCardProps {
  content: string;
  autoPaste: boolean;
  alwaysOnTop: boolean;
  theme: ThemeMode;
  subMode: "preview" | "edit";
  history: HistoryItem[];
  archives: ArchiveItem[];
  showHistory: boolean;
  showArchive: boolean;
  isCurrentArchived: boolean;
  flashCapture: boolean;
  feedbackAction: "copy" | "cut" | "archive" | null;
  toast: { message: string; undoable?: boolean } | null;
  onChangeContent: (value: string) => void;
  onToggleTask: (taskIndex: number) => void;
  onToggleAutoPaste: () => void;
  onManualPaste: () => void;
  onToggleSubMode: () => void;
  onEnterEdit: () => void;
  onToggleTheme: () => void;
  onToggleAlwaysOnTop: () => void;
  onExpand: () => void;
  onCollapse: () => void;
  onArchiveCurrent: () => void;
  onArchiveText: (content: string) => void;
  onCopy: () => void;
  onCut: () => void;
  onToggleHistory: () => void;
  onSelectHistory: (id: string) => void;
  onClearHistory: () => void;
  onCloseHistory: () => void;
  onToggleArchive: () => void;
  onSelectArchive: (id: string) => void;
  onCopyArchive: (id: string) => void;
  onDeleteArchive: (id: string) => void;
  onCloseArchive: () => void;
  onUndo: () => void;
  onStartDrag: () => void;
}

export function CompactCard({
  content,
  autoPaste,
  alwaysOnTop,
  theme,
  subMode,
  history,
  archives,
  showHistory,
  showArchive,
  isCurrentArchived,
  flashCapture,
  feedbackAction,
  toast,
  onChangeContent,
  onToggleTask,
  onToggleAutoPaste,
  onManualPaste,
  onToggleSubMode,
  onEnterEdit,
  onToggleTheme,
  onToggleAlwaysOnTop,
  onExpand,
  onCollapse,
  onArchiveCurrent,
  onArchiveText,
  onCopy,
  onCut,
  onToggleHistory,
  onSelectHistory,
  onClearHistory,
  onCloseHistory,
  onToggleArchive,
  onSelectArchive,
  onCopyArchive,
  onDeleteArchive,
  onCloseArchive,
  onUndo,
  onStartDrag,
}: CompactCardProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (subMode === "edit") {
      textareaRef.current?.focus();
    }
  }, [subMode]);

  const handleHeaderMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest("button")) return;
    onStartDrag();
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Tab") {
      e.preventDefault();
      const ta = e.currentTarget;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const next = `${content.slice(0, start)}  ${content.slice(end)}`;
      onChangeContent(next);
      requestAnimationFrame(() => {
        ta.setSelectionRange(start + 2, start + 2);
      });
    }
  };

  return (
    <div
      className="w-full h-full p-[8px] box-border"
      onClick={() => {
        if (showHistory) onCloseHistory();
        if (showArchive) onCloseArchive();
      }}
    >
      <div
        className={`relative w-full h-full rounded-[14px] flex flex-col overflow-hidden ${
          flashCapture ? "fn-flash" : ""
        }`}
        style={{
          backgroundColor: "var(--bg-surface)",
          border: "1px solid var(--border-hairline)",
          boxShadow: "var(--card-shadow)",
          backdropFilter: "blur(24px)",
        }}
      >
        {/* Minimal 38px Header */}
        <div
          onMouseDown={handleHeaderMouseDown}
          className="h-[38px] px-3 flex items-center justify-between shrink-0 cursor-grab active:cursor-grabbing"
          style={{ borderBottom: "1px solid var(--border-hairline)" }}
        >
          {/* Left: Auto toggle + Paste */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleAutoPaste}
              title={
                autoPaste
                  ? "自动粘贴已开启（点击切换为手动）"
                  : "手动模式（点击开启复制自动粘贴）"
              }
              className="h-[24px] px-2 rounded-full inline-flex items-center gap-1.5 text-[11.5px] font-medium transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
              style={{
                color: autoPaste
                  ? "var(--text-primary)"
                  : "var(--text-muted)",
              }}
            >
              <span
                className="w-[7px] h-[7px] rounded-full transition-colors"
                style={{
                  backgroundColor: autoPaste
                    ? "var(--live-dot)"
                    : "var(--idle-dot)",
                }}
              />
              <span>{autoPaste ? "Auto" : "Manual"}</span>
            </button>

            <button
              type="button"
              onClick={onManualPaste}
              title="从剪贴板手动粘贴"
              className="w-[26px] h-[26px] rounded-[7px] inline-flex items-center justify-center transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
              style={{ color: "var(--text-secondary)" }}
            >
              <ClipboardPaste size={14} strokeWidth={1.6} />
            </button>
          </div>

          {/* Right: Preview/Edit, Pin, Theme, Expand, Collapse */}
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={onToggleSubMode}
              title={
                subMode === "preview"
                  ? "切换到原地编辑"
                  : "切换到 Markdown 渲染预览"
              }
              className="w-[26px] h-[26px] rounded-[7px] inline-flex items-center justify-center transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
              style={{
                color:
                  subMode === "edit"
                    ? "var(--text-primary)"
                    : "var(--text-secondary)",
                backgroundColor:
                  subMode === "edit" ? "var(--bg-active)" : "transparent",
              }}
            >
              {subMode === "preview" ? (
                <Pencil size={13.5} strokeWidth={1.6} />
              ) : (
                <Eye size={14} strokeWidth={1.6} />
              )}
            </button>

            <button
              type="button"
              onClick={onToggleAlwaysOnTop}
              title={alwaysOnTop ? "取消窗口置顶" : "窗口置顶"}
              className="w-[26px] h-[26px] rounded-[7px] inline-flex items-center justify-center transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
              style={{
                color: alwaysOnTop
                  ? "var(--text-primary)"
                  : "var(--text-muted)",
              }}
            >
              <Pin
                size={13.5}
                strokeWidth={1.6}
                className={alwaysOnTop ? "rotate-0" : "opacity-55"}
              />
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              title={theme === "dark" ? "切换极简浅色" : "切换极简深色"}
              className="w-[26px] h-[26px] rounded-[7px] inline-flex items-center justify-center transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
              style={{ color: "var(--text-secondary)" }}
            >
              {theme === "dark" ? (
                <Sun size={13.5} strokeWidth={1.6} />
              ) : (
                <Moon size={13.5} strokeWidth={1.6} />
              )}
            </button>

            <button
              type="button"
              onClick={onExpand}
              title="放大分屏编辑 (Ctrl+E)"
              className="w-[26px] h-[26px] rounded-[7px] inline-flex items-center justify-center transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
              style={{ color: "var(--text-secondary)" }}
            >
              <Maximize2 size={13.5} strokeWidth={1.6} />
            </button>

            <button
              type="button"
              onClick={onCollapse}
              title="折叠为胶囊 (Esc)"
              className="w-[26px] h-[26px] rounded-[7px] inline-flex items-center justify-center transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
              style={{ color: "var(--text-secondary)" }}
            >
              <Minus size={14.5} strokeWidth={1.6} />
            </button>
          </div>
        </div>

        {/* Ephemeral Toast */}
        {toast && (
          <ToastBar
            message={toast.message}
            undoable={toast.undoable}
            onUndo={onUndo}
          />
        )}

        {/* Body: Preview or Inline Edit */}
        <div className="flex-1 min-h-0 overflow-y-auto fn-scroll">
          {subMode === "preview" ? (
            <div className="min-h-full px-5 py-4">
              <MarkdownView
                content={content}
                autoPaste={autoPaste}
                onToggleTask={onToggleTask}
                onDoubleClick={onEnterEdit}
              />
            </div>
          ) : (
            <textarea
              ref={textareaRef}
              value={content}
              onChange={(e) => onChangeContent(e.target.value)}
              onKeyDown={handleEditorKeyDown}
              placeholder="Write or paste Markdown..."
              spellCheck={false}
              className="w-full h-full resize-none bg-transparent outline-none px-5 py-4 fn-mono text-[12.5px] leading-[1.68] select-text"
              style={{ color: "var(--text-primary)" }}
            />
          )}
        </div>

        {/* History Popover */}
        {showHistory && (
          <HistoryPopover
            items={history}
            onSelect={onSelectHistory}
            onArchive={onArchiveText}
            onClear={onClearHistory}
            onClose={onCloseHistory}
          />
        )}

        {/* Archive Popover */}
        {showArchive && (
          <ArchivePopover
            items={archives}
            canArchiveCurrent={Boolean(content.trim())}
            onArchiveCurrent={onArchiveCurrent}
            onSelect={onSelectArchive}
            onCopy={onCopyArchive}
            onDelete={onDeleteArchive}
            onClose={onCloseArchive}
          />
        )}

        {/* Minimal 42px Bottom Action Dock */}
        <div
          className="h-[42px] px-3 flex items-center justify-between gap-2 shrink-0"
          style={{ borderTop: "1px solid var(--border-hairline)" }}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleHistory();
              }}
              title="历史快照"
              className="w-[24px] h-[24px] rounded-[6px] inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
              style={{
                color: showHistory
                  ? "var(--text-primary)"
                  : "var(--text-muted)",
              }}
            >
              <History size={14} strokeWidth={1.6} />
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleArchive();
              }}
              title={`归档箱 (${archives.length})`}
              className="relative w-[24px] h-[24px] rounded-[6px] inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
              style={{
                color: showArchive
                  ? "var(--text-primary)"
                  : "var(--text-muted)",
              }}
            >
              <Archive size={13.5} strokeWidth={1.6} />
              {archives.length > 0 && (
                <span
                  className="absolute top-[3px] right-[3px] w-[4.5px] h-[4.5px] rounded-full"
                  style={{ backgroundColor: "var(--text-secondary)" }}
                />
              )}
            </button>

            <span
              className="h-[12px] w-[1px] mx-0.5 shrink-0"
              style={{ backgroundColor: "var(--border-hairline)" }}
            />

            <span
              className="fn-mono text-[11px] tabular-nums truncate"
              style={{ color: "var(--text-muted)" }}
            >
              {content.length} chars
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onArchiveCurrent}
              disabled={!content.trim()}
              title="归档当前内容 (Ctrl+S)"
              className="h-[28px] px-2.5 rounded-full text-[11.5px] font-medium inline-flex items-center gap-1 transition-all cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed hover:bg-[var(--bg-hover)]"
              style={{
                color:
                  feedbackAction === "archive" || isCurrentArchived
                    ? "var(--text-primary)"
                    : "var(--text-secondary)",
                border: "1px solid var(--border-hairline)",
              }}
            >
              {feedbackAction === "archive" ? (
                <>
                  <Check size={11.5} strokeWidth={2} />
                  <span>Saved</span>
                </>
              ) : isCurrentArchived ? (
                <>
                  <BookmarkCheck size={12} strokeWidth={1.7} />
                  <span>Archive</span>
                </>
              ) : (
                <span>Archive</span>
              )}
            </button>

            <button
              type="button"
              onClick={onCut}
              disabled={!content}
              title="一键剪切并清空 (Ctrl+Shift+X)"
              className="h-[28px] px-2.5 rounded-full text-[11.5px] font-medium inline-flex items-center gap-1 transition-all cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed hover:bg-[var(--bg-hover)]"
              style={{
                color: "var(--text-primary)",
                border: "1px solid var(--border-strong)",
              }}
            >
              {feedbackAction === "cut" ? (
                <>
                  <Check size={12} strokeWidth={2} />
                  <span>Cut</span>
                </>
              ) : (
                <span>Cut</span>
              )}
            </button>

            <button
              type="button"
              onClick={onCopy}
              disabled={!content}
              title="一键复制 (Ctrl+Shift+C)"
              className="h-[28px] px-3 rounded-full text-[11.5px] font-medium inline-flex items-center gap-1 transition-all cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed hover:opacity-90"
              style={{
                backgroundColor: "var(--btn-primary-bg)",
                color: "var(--btn-primary-text)",
              }}
            >
              {feedbackAction === "copy" ? (
                <>
                  <Check size={12} strokeWidth={2.2} />
                  <span>Copied</span>
                </>
              ) : (
                <span>Copy</span>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
