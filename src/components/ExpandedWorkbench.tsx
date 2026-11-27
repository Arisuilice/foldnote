import { useEffect, useRef } from "react";
import {
  Check,
  ClipboardPaste,
  History,
  Minimize2,
  Minus,
  Moon,
  Sun,
} from "lucide-react";
import type { ExpandedLayout, HistoryItem, ThemeMode } from "../types";
import { MarkdownView } from "./MarkdownView";
import { HistoryPopover } from "./HistoryPopover";
import { ToastBar } from "./ToastBar";

interface ExpandedWorkbenchProps {
  content: string;
  autoPaste: boolean;
  theme: ThemeMode;
  layout: ExpandedLayout;
  history: HistoryItem[];
  showHistory: boolean;
  flashCapture: boolean;
  feedbackAction: "copy" | "cut" | null;
  toast: { message: string; undoable?: boolean } | null;
  onChangeContent: (value: string) => void;
  onToggleTask: (taskIndex: number) => void;
  onChangeLayout: (layout: ExpandedLayout) => void;
  onToggleAutoPaste: () => void;
  onManualPaste: () => void;
  onToggleTheme: () => void;
  onShrinkToCompact: () => void;
  onCollapse: () => void;
  onCopy: () => void;
  onCut: () => void;
  onToggleHistory: () => void;
  onSelectHistory: (id: string) => void;
  onClearHistory: () => void;
  onCloseHistory: () => void;
  onUndo: () => void;
  onStartDrag: () => void;
}

const LAYOUT_TABS: { id: ExpandedLayout; label: string }[] = [
  { id: "edit", label: "Edit" },
  { id: "split", label: "Split" },
  { id: "preview", label: "Preview" },
];

export function ExpandedWorkbench({
  content,
  autoPaste,
  theme,
  layout,
  history,
  showHistory,
  flashCapture,
  feedbackAction,
  toast,
  onChangeContent,
  onToggleTask,
  onChangeLayout,
  onToggleAutoPaste,
  onManualPaste,
  onToggleTheme,
  onShrinkToCompact,
  onCollapse,
  onCopy,
  onCut,
  onToggleHistory,
  onSelectHistory,
  onClearHistory,
  onCloseHistory,
  onUndo,
  onStartDrag,
}: ExpandedWorkbenchProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (layout !== "preview") {
      textareaRef.current?.focus();
    }
  }, [layout]);

  const handleHeaderMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest("button")) return;
    onStartDrag();
  };

  const wrapSelection = (
    ta: HTMLTextAreaElement,
    before: string,
    after: string
  ) => {
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const selected = content.slice(start, end);
    const next = `${content.slice(0, start)}${before}${selected}${after}${content.slice(
      end
    )}`;
    onChangeContent(next);
    requestAnimationFrame(() => {
      ta.setSelectionRange(start + before.length, end + before.length);
    });
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const ta = e.currentTarget;
    if (e.key === "Tab") {
      e.preventDefault();
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const next = `${content.slice(0, start)}  ${content.slice(end)}`;
      onChangeContent(next);
      requestAnimationFrame(() => {
        ta.setSelectionRange(start + 2, start + 2);
      });
      return;
    }

    if ((e.ctrlKey || e.metaKey) && !e.shiftKey) {
      if (e.key.toLowerCase() === "b") {
        e.preventDefault();
        wrapSelection(ta, "**", "**");
      } else if (e.key.toLowerCase() === "i") {
        e.preventDefault();
        wrapSelection(ta, "*", "*");
      } else if (e.key.toLowerCase() === "k") {
        e.preventDefault();
        wrapSelection(ta, "`", "`");
      }
    }
  };

  return (
    <div
      className="w-full h-full p-[8px] box-border"
      onClick={() => {
        if (showHistory) onCloseHistory();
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
        {/* Minimal 42px Top Header — 1:1 with Dark Expanded Mockup */}
        <div
          onMouseDown={handleHeaderMouseDown}
          className="h-[42px] px-4 grid grid-cols-3 items-center shrink-0 cursor-grab active:cursor-grabbing"
          style={{ borderBottom: "1px solid var(--border-hairline)" }}
        >
          {/* Left: Auto dot + Manual Paste */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleAutoPaste}
              title={
                autoPaste
                  ? "自动粘贴已开启（点击切换手动）"
                  : "手动粘贴模式（点击开启自动粘贴）"
              }
              className="h-[26px] px-2 -ml-1 rounded-full inline-flex items-center gap-2 text-[12px] font-medium transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
              style={{
                color: autoPaste
                  ? "var(--text-primary)"
                  : "var(--text-muted)",
              }}
            >
              <span
                className="w-[7px] h-[7px] rounded-full"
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
              className="w-[28px] h-[28px] rounded-[7px] inline-flex items-center justify-center transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
              style={{ color: "var(--text-secondary)" }}
            >
              <ClipboardPaste size={14.5} strokeWidth={1.6} />
            </button>
          </div>

          {/* Center: Minimalist Edit / Split / Preview underline tabs */}
          <div className="flex items-center justify-center h-full gap-5">
            {LAYOUT_TABS.map((tab) => {
              const active = layout === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onChangeLayout(tab.id)}
                  className="relative h-full px-1.5 inline-flex items-center text-[12.5px] font-medium transition-colors cursor-pointer"
                  style={{
                    color: active
                      ? "var(--text-primary)"
                      : "var(--text-muted)",
                  }}
                >
                  <span>{tab.label}</span>
                  {active && (
                    <span
                      className="absolute left-0 right-0 bottom-0 h-[1.75px]"
                      style={{ backgroundColor: "var(--text-primary)" }}
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* Right: Theme, Shrink to Mini Card, Collapse */}
          <div className="flex items-center justify-end gap-1">
            <button
              type="button"
              onClick={onToggleTheme}
              title={theme === "dark" ? "切换极简浅色" : "切换极简深色"}
              className="w-[28px] h-[28px] rounded-[7px] inline-flex items-center justify-center transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
              style={{ color: "var(--text-secondary)" }}
            >
              {theme === "dark" ? (
                <Sun size={14} strokeWidth={1.6} />
              ) : (
                <Moon size={14} strokeWidth={1.6} />
              )}
            </button>

            <button
              type="button"
              onClick={onShrinkToCompact}
              title="收回为小卡片 (Ctrl+E)"
              className="w-[28px] h-[28px] rounded-[7px] inline-flex items-center justify-center transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
              style={{ color: "var(--text-secondary)" }}
            >
              <Minimize2 size={14} strokeWidth={1.6} />
            </button>

            <button
              type="button"
              onClick={onCollapse}
              title="折叠为胶囊 (Esc)"
              className="w-[28px] h-[28px] rounded-[7px] inline-flex items-center justify-center transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
              style={{ color: "var(--text-secondary)" }}
            >
              <Minus size={15} strokeWidth={1.6} />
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

        {/* Main Workspace */}
        <div className="flex-1 min-h-0 flex">
          {layout !== "preview" && (
            <div
              className={`${
                layout === "split" ? "w-1/2" : "w-full max-w-[700px] mx-auto"
              } h-full flex flex-col`}
              style={
                layout === "split"
                  ? { borderRight: "1px solid var(--border-hairline)" }
                  : undefined
              }
            >
              <textarea
                ref={textareaRef}
                value={content}
                onChange={(e) => onChangeContent(e.target.value)}
                onKeyDown={handleEditorKeyDown}
                placeholder="Write or edit Markdown..."
                spellCheck={false}
                className="w-full h-full resize-none bg-transparent outline-none px-7 py-6 fn-mono text-[13px] leading-[1.72] fn-scroll select-text"
                style={{ color: "var(--text-primary)" }}
              />
            </div>
          )}

          {layout !== "edit" && (
            <div
              className={`${
                layout === "split" ? "w-1/2" : "w-full max-w-[700px] mx-auto"
              } h-full overflow-y-auto fn-scroll px-7 py-6`}
            >
              <MarkdownView
                content={content}
                autoPaste={autoPaste}
                onToggleTask={onToggleTask}
              />
            </div>
          )}
        </div>

        {/* History Popover */}
        {showHistory && (
          <HistoryPopover
            items={history}
            onSelect={onSelectHistory}
            onClear={onClearHistory}
            onClose={onCloseHistory}
          />
        )}

        {/* Minimal 46px Bottom Bar — 1:1 with Dark Expanded Mockup */}
        <div
          className="h-[46px] px-4 flex items-center justify-between shrink-0"
          style={{ borderTop: "1px solid var(--border-hairline)" }}
        >
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleHistory();
              }}
              title="历史快照"
              className="w-[26px] h-[26px] rounded-[6px] inline-flex items-center justify-center transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
              style={{
                color: showHistory
                  ? "var(--text-primary)"
                  : "var(--text-muted)",
              }}
            >
              <History size={15} strokeWidth={1.6} />
            </button>

            <span
              className="h-[14px] w-[1px]"
              style={{ backgroundColor: "var(--border-hairline)" }}
            />

            <span
              className="fn-mono text-[12px] tabular-nums"
              style={{ color: "var(--text-muted)" }}
            >
              {content.length} chars
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onShrinkToCompact}
              className="h-[30px] px-2.5 rounded-full text-[12.5px] font-medium transition-colors cursor-pointer hover:text-[var(--text-primary)]"
              style={{ color: "var(--text-muted)" }}
            >
              Back
            </button>

            <button
              type="button"
              onClick={onCut}
              disabled={!content}
              title="一键剪切并清空 (Ctrl+Shift+X)"
              className="h-[30px] px-3.5 rounded-full text-[12.5px] font-medium inline-flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed hover:bg-[var(--bg-hover)]"
              style={{
                color: "var(--text-primary)",
                border: "1px solid var(--border-strong)",
              }}
            >
              {feedbackAction === "cut" ? (
                <>
                  <Check size={12.5} strokeWidth={2} />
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
              className="h-[30px] px-4 rounded-full text-[12.5px] font-medium inline-flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed hover:opacity-90"
              style={{
                backgroundColor: "var(--btn-primary-bg)",
                color: "var(--btn-primary-text)",
              }}
            >
              {feedbackAction === "copy" ? (
                <>
                  <Check size={12.5} strokeWidth={2.2} />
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
