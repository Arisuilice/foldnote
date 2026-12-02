import { type ReactNode, useEffect } from "react";
import {
  Blocks,
  ClipboardPaste,
  Minimize2,
  Minus,
  Palette,
  Play,
  Settings,
} from "lucide-react";
import type { ExpandedLayout } from "../types";
import type { RegisteredToolbarButton } from "../lib/pluginRuntime";
import { MarkdownView } from "./MarkdownView";
import { useSplitScroll } from "../lib/useSplitScroll";
import { useSplitSelection } from "../lib/useSplitSelection";

interface ExpandedWorkbenchProps {
  content: string;
  autoPaste: boolean;
  layout: ExpandedLayout;
  settingsOpen: boolean;
  skinsOpen: boolean;
  pluginsOpen: boolean;
  pluginButtons: RegisteredToolbarButton[];
  archiveStrip: ReactNode;
  overlays: ReactNode;
  dock: ReactNode;
  flashCapture: boolean;
  onChangeContent: (value: string) => void;
  onToggleTask: (taskIndex: number) => void;
  onChangeLayout: (layout: ExpandedLayout) => void;
  onToggleAutoPaste: () => void;
  onManualPaste: () => void;
  onToggleSkins: () => void;
  onTogglePlugins: () => void;
  onRunPluginCommand: (pluginId: string, commandId: string) => void;
  onToggleSettings: () => void;
  onShrinkToCompact: () => void;
  onCollapse: () => void;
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
  layout,
  settingsOpen,
  skinsOpen,
  pluginsOpen,
  pluginButtons,
  archiveStrip,
  overlays,
  dock,
  flashCapture,
  onChangeContent,
  onToggleTask,
  onChangeLayout,
  onToggleAutoPaste,
  onManualPaste,
  onToggleSkins,
  onTogglePlugins,
  onRunPluginCommand,
  onToggleSettings,
  onShrinkToCompact,
  onCollapse,
  onStartDrag,
}: ExpandedWorkbenchProps) {
  const { textareaRef, previewRef, scrollFollower } = useSplitScroll(layout, content);
  useSplitSelection(layout, content, textareaRef, previewRef, scrollFollower);

  useEffect(() => {
    if (layout !== "preview") {
      textareaRef.current?.focus({ preventScroll: true });
    }
  }, [layout, textareaRef]);

  const handleHeaderMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest("button")) return;
    onStartDrag();
  };

  const wrapSelection = (ta: HTMLTextAreaElement, before: string, after: string) => {
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const selected = content.slice(start, end);
    const next = `${content.slice(0, start)}${before}${selected}${after}${content.slice(end)}`;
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
    <div className="w-full h-full p-[8px] box-border">
      <div
        className={`fn-card-shell relative w-full h-full flex flex-col overflow-hidden ${
          flashCapture ? "fn-flash" : ""
        }`}
      >
        {/* Minimal 42px Top Header */}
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
                color: autoPaste ? "var(--text-primary)" : "var(--text-muted)",
              }}
            >
              <span
                className="w-[7px] h-[7px] rounded-full"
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
                    color: active ? "var(--text-primary)" : "var(--text-muted)",
                  }}
                >
                  <span>{tab.label}</span>
                  {active && (
                    <span
                      className="absolute left-0 right-0 bottom-0 h-[1.75px]"
                      style={{ backgroundColor: "var(--accent, var(--text-primary))" }}
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* Right: Skins, Plugins, Settings, Shrink to Mini Card, Collapse */}
          <div className="flex items-center justify-end gap-1">
            <button
              type="button"
              data-popover-trigger
              aria-expanded={skinsOpen}
              aria-label="Skin Studio"
              onClick={onToggleSkins}
              title="Skin Studio / 皮肤中心"
              className="w-[28px] h-[28px] rounded-[7px] inline-flex items-center justify-center transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
              style={{ color: skinsOpen ? "var(--accent)" : "var(--text-secondary)" }}
            >
              <Palette size={14} strokeWidth={1.6} />
            </button>

            <button
              type="button"
              data-popover-trigger
              aria-expanded={pluginsOpen}
              aria-label="Plugin Market"
              onClick={onTogglePlugins}
              title="Plugin Market & Dev Studio / 插件市场"
              className="w-[28px] h-[28px] rounded-[7px] inline-flex items-center justify-center transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
              style={{ color: pluginsOpen ? "var(--accent)" : "var(--text-secondary)" }}
            >
              <Blocks size={14} strokeWidth={1.6} />
            </button>

            <button
              type="button"
              data-popover-trigger
              aria-expanded={settingsOpen}
              aria-label="Settings"
              onClick={onToggleSettings}
              title="Settings / 设置"
              className="w-[28px] h-[28px] rounded-[7px] inline-flex items-center justify-center transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
              style={{ color: "var(--text-secondary)" }}
            >
              <Settings size={14} strokeWidth={1.6} />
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

        {/* Optional Plugin Toolbar Strip when enabled plugins contribute toolbar buttons */}
        {pluginButtons.length > 0 && (
          <div className="fn-plugin-bar fn-scroll" aria-label="Plugin toolbar">
            <span className="text-[10px] text-[var(--text-muted)] shrink-0 mr-1">Plugins</span>
            {pluginButtons.map((item) => (
              <button
                key={`${item.pluginId}:${item.button.id}`}
                type="button"
                className="fn-small-button !min-h-[21px] !text-[10.5px]"
                title={`${item.pluginName} · ${item.button.title}`}
                onClick={() => onRunPluginCommand(item.pluginId, item.button.commandId)}
              >
                <Play size={9.5} />
                {item.button.title}
              </button>
            ))}
          </div>
        )}

        {archiveStrip}
        {overlays}

        {/* Main Workspace */}
        <div className="flex-1 min-h-0 flex">
          {layout !== "preview" && (
            <div
              className={`${
                layout === "split" ? "w-1/2" : "w-full max-w-[700px] mx-auto"
              } relative h-full flex flex-col`}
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
              ref={previewRef}
              className={`${
                layout === "split" ? "w-1/2" : "w-full max-w-[700px] mx-auto"
              } relative h-full overflow-y-auto fn-scroll px-7 py-6`}
            >
              <MarkdownView
                trackSourcePositions={layout === "split"}
                content={content}
                autoPaste={autoPaste}
                onToggleTask={onToggleTask}
              />
            </div>
          )}
        </div>

        {dock}
      </div>
    </div>
  );
}
