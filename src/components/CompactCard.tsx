import { type ReactNode, useEffect, useRef } from "react";
import {
  ClipboardPaste,
  Eye,
  Maximize2,
  Minus,
  Palette,
  Pencil,
  Pin,
  Settings,
} from "lucide-react";

import { MarkdownView } from "./MarkdownView";

interface CompactCardProps {
  content: string;
  autoPaste: boolean;
  alwaysOnTop: boolean;
  subMode: "preview" | "edit";
  settingsOpen: boolean;
  skinsOpen: boolean;
  archiveStrip: ReactNode;
  overlays: ReactNode;
  dock: ReactNode;
  flashCapture: boolean;
  onChangeContent: (value: string) => void;
  onToggleTask: (taskIndex: number) => void;
  onToggleAutoPaste: () => void;
  onManualPaste: () => void;
  onToggleSubMode: () => void;
  onEnterEdit: () => void;
  onToggleSkins: () => void;
  onToggleSettings: () => void;
  onToggleAlwaysOnTop: () => void;
  onExpand: () => void;
  onCollapse: () => void;
  onStartDrag: () => void;
}

export function CompactCard({
  content,
  autoPaste,
  alwaysOnTop,
  subMode,
  settingsOpen,
  skinsOpen,
  archiveStrip,
  overlays,
  dock,
  flashCapture,
  onChangeContent,
  onToggleTask,
  onToggleAutoPaste,
  onManualPaste,
  onToggleSubMode,
  onEnterEdit,
  onToggleSkins,
  onToggleSettings,
  onToggleAlwaysOnTop,
  onExpand,
  onCollapse,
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
    <div className="w-full h-full p-[8px] box-border">
      <div
        className={`fn-card-shell relative w-full h-full flex flex-col overflow-hidden ${
          flashCapture ? "fn-flash" : ""
        }`}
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
                color: autoPaste ? "var(--text-primary)" : "var(--text-muted)",
              }}
            >
              <span
                className="w-[7px] h-[7px] rounded-full transition-colors"
                style={{
                  backgroundColor: autoPaste ? "var(--live-dot)" : "var(--idle-dot)",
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

          {/* Right: Preview/Edit, Pin, Skins, Settings, Expand, Collapse */}
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={onToggleSubMode}
              title={subMode === "preview" ? "切换到原地编辑" : "切换到 Markdown 渲染预览"}
              className="w-[26px] h-[26px] rounded-[7px] inline-flex items-center justify-center transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
              style={{
                color: subMode === "edit" ? "var(--text-primary)" : "var(--text-secondary)",
                backgroundColor: subMode === "edit" ? "var(--bg-active)" : "transparent",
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
                color: alwaysOnTop ? "var(--text-primary)" : "var(--text-muted)",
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
              data-popover-trigger
              aria-expanded={skinsOpen}
              aria-label="Skin Studio"
              onClick={onToggleSkins}
              title="Skin Studio / 皮肤中心"
              className="w-[26px] h-[26px] rounded-[7px] inline-flex items-center justify-center transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
              style={{ color: skinsOpen ? "var(--accent)" : "var(--text-secondary)" }}
            >
              <Palette size={13.5} strokeWidth={1.6} />
            </button>

            <button
              type="button"
              data-popover-trigger
              aria-expanded={settingsOpen}
              aria-label="Settings"
              onClick={onToggleSettings}
              title="Settings / 设置"
              className="w-[26px] h-[26px] rounded-[7px] inline-flex items-center justify-center transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
              style={{ color: "var(--text-secondary)" }}
            >
              <Settings size={14} strokeWidth={1.6} />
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

        {archiveStrip}
        {overlays}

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

        {dock}
      </div>
    </div>
  );
}
