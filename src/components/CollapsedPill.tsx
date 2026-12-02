import { useRef } from "react";
import { Maximize2 } from "lucide-react";
import { getPreviewLine } from "../lib/markdown";

interface CollapsedPillProps {
  content: string;
  autoPaste: boolean;
  miniCapsule: boolean;
  flashCapture: boolean;
  onExpand: () => void;
  onToggleAutoPaste: () => void;
  onStartDrag: () => void;
}

export function CollapsedPill({
  content,
  autoPaste,
  miniCapsule,
  flashCapture,
  onExpand,
  onToggleAutoPaste,
  onStartDrag,
}: CollapsedPillProps) {
  const pointerOriginRef = useRef<{ x: number; y: number } | null>(null);
  const didDragRef = useRef(false);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if (miniCapsule) e.currentTarget.setPointerCapture(e.pointerId);
    pointerOriginRef.current = { x: e.clientX, y: e.clientY };
    didDragRef.current = false;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointerOriginRef.current || didDragRef.current) return;
    if ((e.buttons & 1) === 0) {
      pointerOriginRef.current = null;
      return;
    }
    const dx = Math.abs(e.clientX - pointerOriginRef.current.x);
    const dy = Math.abs(e.clientY - pointerOriginRef.current.y);
    if (Math.hypot(dx, dy) >= 4) {
      didDragRef.current = true;
      pointerOriginRef.current = null;
      onStartDrag();
    }
  };

  const handlePointerUp = () => {
    const shouldExpand = !didDragRef.current && pointerOriginRef.current !== null;
    pointerOriginRef.current = null;
    didDragRef.current = false;
    if (shouldExpand) {
      onExpand();
    }
  };

  const summary = getPreviewLine(content);

  return (
    <div className="w-full h-full p-[8px] box-border">
      <div
        role="button"
        tabIndex={0}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => { pointerOriginRef.current = null; }}
        onContextMenu={miniCapsule ? e => { e.preventDefault(); onToggleAutoPaste(); } : undefined}
        aria-label={miniCapsule ? `${summary} · ${autoPaste ? "Auto" : "Manual"} · Expand` : undefined}
        onKeyDown={(e) => {
          if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            onExpand();
          }
        }}
        title={miniCapsule ? `${summary}\n点击圆点切换自动/手动 · 单击展开 · 拖动吸边` : "单击展开 · 拖动移动位置"}
        className={`w-full h-full rounded-full flex items-center ${miniCapsule ? "px-1.5 justify-center gap-1.5" : "px-2.5 justify-between gap-2"} cursor-pointer transition-colors ${
          flashCapture ? "fn-flash" : ""
        }`}
        style={{
          backgroundColor: "var(--bg-surface)",
          border: "1px solid var(--border-hairline)",
          boxShadow: "var(--pill-shadow)",
          backdropFilter: "blur(var(--card-blur, 20px))",
        }}
      >
        {miniCapsule ? <>
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onToggleAutoPaste();
            }}
            aria-label={
              autoPaste
                ? "Auto-paste enabled, click to switch to manual"
                : "Manual paste mode, click to enable auto-paste"
            }
            aria-pressed={autoPaste}
            title={
              autoPaste
                ? "自动粘贴已开启（点击切换手动）"
                : "手动模式（点击开启自动粘贴）"
            }
            className="w-[20px] h-[20px] rounded-full inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
          >
            <span className="fn-dot relative" data-live={autoPaste}>
              {autoPaste && <i className="fn-live-ring absolute inset-0 rounded-full bg-[var(--live-dot)]"/>}
            </span>
          </button>
          <span className="h-2.5 w-px bg-[var(--border-strong)] shrink-0"/>
          <Maximize2 size={11.5} strokeWidth={1.65} className="text-[var(--text-secondary)] shrink-0"/>
        </> : <>
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onToggleAutoPaste();
            }}
            title={
              autoPaste
                ? "自动粘贴已开启（点击切换为手动）"
                : "手动模式（点击开启自动粘贴）"
            }
            className="h-[24px] px-1.5 rounded-full inline-flex items-center gap-1.5 shrink-0 text-[11px] font-medium transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
            style={{
              color: autoPaste ? "var(--text-primary)" : "var(--text-muted)",
            }}
          >
            <span className="relative flex h-[7px] w-[7px] shrink-0">
              {autoPaste && (
                <span
                  className="fn-live-ring absolute inline-flex h-full w-full rounded-full"
                  style={{ backgroundColor: "var(--live-dot)" }}
                />
              )}
              <span
                className="relative inline-flex rounded-full h-[7px] w-[7px]"
                style={{
                  backgroundColor: autoPaste
                    ? "var(--live-dot)"
                    : "var(--idle-dot)",
                }}
              />
            </span>
            <span>{autoPaste ? "Auto" : "Manual"}</span>
          </button>

          <span
            className="h-[12px] w-[1px] shrink-0"
            style={{ backgroundColor: "var(--border-hairline)" }}
          />

          <span
            className="text-[12px] font-medium truncate tracking-[-0.01em]"
            style={{ color: "var(--text-primary)" }}
          >
            {summary}
          </span>
        </div>

        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onExpand();
          }}
          title="一键展开"
          className="w-6 h-6 rounded-full inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
          style={{ color: "var(--text-secondary)" }}
        >
          <Maximize2 size={12.5} strokeWidth={1.65} />
        </button>
        </>}
      </div>
    </div>
  );
}
