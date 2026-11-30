interface ToastBarProps {
  message: string;
  undoable?: boolean;
  onUndo?: () => void;
}

export function ToastBar({ message, undoable, onUndo }: ToastBarProps) {
  return (
    <div role="status" className="fn-toast relative self-center max-w-[95%] my-1 shrink-0 z-40">
      <div
        className="flex items-center gap-2.5 px-3 py-1.5 rounded-full text-[11.5px] whitespace-nowrap"
        style={{
          backgroundColor: "var(--bg-solid)",
          border: "1px solid var(--border-strong)",
          color: "var(--text-primary)",
          boxShadow: "var(--pill-shadow)",
        }}
      >
        <span className="truncate" title={message}>{message}</span>
        {undoable && onUndo && (
          <button
            type="button"
            onClick={onUndo}
            className="font-semibold underline underline-offset-2 cursor-pointer hover:opacity-80"
            style={{ color: "var(--text-primary)" }}
          >
            Undo
          </button>
        )}
      </div>
    </div>
  );
}
