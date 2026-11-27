import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

interface MarkdownViewProps {
  content: string;
  autoPaste: boolean;
  onToggleTask: (taskIndex: number) => void;
  onDoubleClick?: () => void;
  className?: string;
}

export function MarkdownView({
  content,
  autoPaste,
  onToggleTask,
  onDoubleClick,
  className = "",
}: MarkdownViewProps) {
  if (!content.trim()) {
    return (
      <div
        onDoubleClick={onDoubleClick}
        className={`h-full w-full flex flex-col items-center justify-center text-center px-6 select-none ${className}`}
      >
        <div
          className="text-[13px] font-medium mb-1.5"
          style={{ color: "var(--text-secondary)" }}
        >
          Empty Card
        </div>
        <p
          className="text-[12px] leading-relaxed max-w-[230px]"
          style={{ color: "var(--text-muted)" }}
        >
          {autoPaste
            ? "Copy any Markdown text to auto-paste here, or double-click to write."
            : "Manual mode is active. Click Paste above or double-click to write."}
        </p>
      </div>
    );
  }

  // Fresh counter per render pass maps each GFM checkbox to its markdown source order.
  const taskCounter = { current: 0 };

  return (
    <div
      onDoubleClick={onDoubleClick}
      className={`md-prose ${className}`}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          input(props) {
            if (props.type === "checkbox") {
              const index = taskCounter.current;
              taskCounter.current += 1;
              const checked = Boolean(props.checked);
              return (
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleTask(index);
                  }}
                  onDoubleClick={(e) => e.stopPropagation()}
                  className="mt-[4px] w-[15px] h-[15px] rounded-[3.5px] shrink-0 inline-flex items-center justify-center transition-colors cursor-pointer"
                  style={{
                    backgroundColor: checked
                      ? "var(--checkbox-checked-bg)"
                      : "transparent",
                    border: `1.25px solid ${
                      checked
                        ? "var(--checkbox-checked-border)"
                        : "var(--checkbox-border)"
                    }`,
                  }}
                >
                  {checked && (
                    <svg
                      width="10"
                      height="10"
                      viewBox="0 0 12 12"
                      fill="none"
                      stroke="var(--checkbox-checked-tick)"
                      strokeWidth="1.9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M2.2 6.3L4.8 8.9L9.8 3.3" />
                    </svg>
                  )}
                </button>
              );
            }
            return <input {...props} />;
          },
          a(props) {
            return (
              <a
                {...props}
                target="_blank"
                rel="noopener noreferrer"
                onDoubleClick={(e) => e.stopPropagation()}
              />
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
