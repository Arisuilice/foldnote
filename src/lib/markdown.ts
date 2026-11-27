export function getPreviewLine(markdown: string): string {
  if (!markdown || !markdown.trim()) {
    return "FoldNote · Empty";
  }
  const firstLine =
    markdown
      .replace(/\r\n/g, "\n")
      .split("\n")
      .find((line) => line.trim().length > 0) ?? "";

  const cleaned = firstLine
    .replace(/^\s*#{1,6}\s+/, "")
    .replace(/^\s*>\s+/, "")
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/, "")
    .replace(/^\s*[-*+]\s+/, "")
    .replace(/^\s*\d+\.\s+/, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .trim();

  if (!cleaned) {
    return "Markdown Note";
  }
  return cleaned.length > 48 ? `${cleaned.slice(0, 48)}…` : cleaned;
}

export function toggleTaskCheckbox(markdown: string, targetTaskIndex: number): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  let taskCounter = 0;
  let inCodeBlock = false;

  const updated = lines.map((line) => {
    if (line.trim().startsWith("```")) {
      inCodeBlock = !inCodeBlock;
      return line;
    }
    if (inCodeBlock) return line;

    const match = line.match(/^(\s*[-*+]\s+\[)([ xX])(\]\s+.*)$/);
    if (match) {
      if (taskCounter === targetTaskIndex) {
        taskCounter += 1;
        const nextCheck = match[2] === " " ? "x" : " ";
        return `${match[1]}${nextCheck}${match[3]}`;
      }
      taskCounter += 1;
    }
    return line;
  });

  return updated.join("\n");
}

export function formatRelativeTime(timestampMs: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 10) return "刚刚";
  if (diffSec < 60) return `${diffSec} 秒前`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} 小时前`;
  const date = new Date(timestampMs);
  return `${date.getMonth() + 1}/${date.getDate()} ${String(date.getHours()).padStart(2, "0")}:${String(
    date.getMinutes()
  ).padStart(2, "0")}`;
}
