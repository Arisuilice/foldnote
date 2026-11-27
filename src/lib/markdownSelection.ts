import { decodeString } from "micromark-util-decode-string";

interface TextRun {
  node: Text;
  offset: number;
  length: number;
  start: number;
  end: number;
}

type Point = { node: Text; offset: number };

function textRuns(node: Text, source: string, start: number, end: number): TextRun[] {
  const text = node.data;
  const raw = source.slice(start, end);
  if (text === raw) return [{ node, offset: 0, length: text.length, start, end }];

  const runs: TextRun[] = [];
  const code = node.parentElement?.closest("code");
  const blockCode = code?.parentElement?.tagName === "PRE";
  const fence = blockCode && /^(?:`{3,}|~{3,})[^\n]*\n/.exec(raw);
  const ticks = code && !blockCode && /^`+/.exec(raw);
  let rawOffset = fence ? fence[0].length : ticks ? ticks[0].length : 0;
  let textOffset = 0;
  let checkedLine = -1;
  // CommonMark strips one surrounding space from a padded inline code span.
  if (ticks && raw[rawOffset] === " " && /\S/.test(text) &&
      raw[raw.length - ticks[0].length - 1] === " ") {
    rawOffset++;
  }

  function add(rawLength: number, length: number) {
    const last = runs[runs.length - 1];
    if (last && last.end === start + rawOffset && last.end - last.start === last.length && rawLength === length) {
      last.end += rawLength;
      last.length += length;
    } else {
      runs.push({ node, offset: textOffset, length, start: start + rawOffset, end: start + rawOffset + rawLength });
    }
    rawOffset += rawLength;
    textOffset += length;
  }

  const escape = /\\[!-/:-@\[-`{-~]|&(?:#(?:[xX][\da-fA-F]+|\d+)|[a-zA-Z][a-zA-Z0-9]+);/y;
  while (rawOffset < raw.length && textOffset < text.length) {
    // Container prefixes (quotes, lists, indented code) disappear from each
    // rendered line. Match the line suffix before matching individual glyphs.
    const startsLine = textOffset === 0 ? blockCode : text[textOffset - 1] === "\n";
    if (startsLine && checkedLine !== textOffset && text[textOffset] !== "\n") {
      checkedLine = textOffset;
      const newline = text.indexOf("\n", textOffset);
      const line = text.slice(textOffset, newline === -1 ? text.length : newline);
      const rawNewline = raw.indexOf("\n", rawOffset);
      const lineEnd = rawNewline === -1 ? raw.length : rawNewline;
      const prefixEnd = lineEnd - line.length;
      if (prefixEnd >= rawOffset && raw.endsWith(line, lineEnd) && /^[\t >]*$/.test(raw.slice(rawOffset, prefixEnd))) {
        rawOffset = prefixEnd;
        add(line.length, line.length);
        continue;
      }
    }
    if (!code && (raw[rawOffset] === "&" || raw[rawOffset] === "\\")) {
      escape.lastIndex = rawOffset;
      const token = escape.exec(raw)?.[0];
      if (token) {
        const decoded = decodeString(token);
        if (decoded !== token && text.startsWith(decoded, textOffset)) {
          add(token.length, decoded.length);
          continue;
        }
      }
    }
    if (raw[rawOffset] === text[textOffset] || (ticks && raw[rawOffset] === "\n" && text[textOffset] === " ")) {
      add(1, 1);
    } else {
      rawOffset++;
    }
  }
  return runs;
}

export function indexMarkdownText(preview: HTMLElement, source: string) {
  const runs: TextRun[] = [];
  const byNode = new Map<Node, TextRun[]>();
  const walker = document.createTreeWalker(preview, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const data = node.parentElement?.dataset;
    if (data?.mdStart === undefined || data.mdEnd === undefined) continue;
    const parts = textRuns(node as Text, source, Number(data.mdStart), Number(data.mdEnd));
    for (const part of parts) runs.push(part);
    byNode.set(node, parts);
  }
  // Footnotes can appear in a different order in the source and the preview.
  const bySource = [...runs].sort((a, b) => a.start - b.start);

  function pointInRun(run: TextRun, pos: number): Point {
    const fraction = Math.max(0, Math.min(1, (pos - run.start) / (run.end - run.start)));
    return { node: run.node, offset: run.offset + Math.round(run.length * fraction) };
  }

  function nearestPoint(pos: number): Point | undefined {
    const index = bySource.findIndex(run => run.end >= pos);
    let run = bySource[index] ?? bySource[bySource.length - 1];
    if (!run) return;
    if (pos < run.start && index > 0) {
      const previous = bySource[index - 1];
      if (pos - previous.end < run.start - pos) run = previous;
    }
    return pointInRun(run, pos);
  }

  function previewRanges(start: number, end: number) {
    const ranges: Range[] = [];
    if (start < end) {
      let active: Range | undefined;
      for (const run of runs) {
        if (run.end <= start || run.start >= end) {
          active = undefined;
          continue;
        }
        if (!active) {
          const first = pointInRun(run, start);
          active = new Range();
          active.setStart(first.node, first.offset);
          ranges.push(active);
        }
        const last = pointInRun(run, end);
        active.setEnd(last.node, last.offset);
      }
    }
    if (!ranges.length) {
      const nearest = nearestPoint(start);
      if (nearest) {
        const caret = new Range();
        caret.setStart(nearest.node, nearest.offset);
        caret.collapse(true);
        ranges.push(caret);
      }
    }
    return ranges;
  }

  function sourcePoint(node: Node, offset: number, edge: "start" | "end"): number | undefined {
    const local = byNode.get(node);
    if (local?.length) {
      const run = local.find(part => {
        const end = part.offset + part.length;
        return edge === "start" ? end > offset : end >= offset;
      }) ?? local[local.length - 1];
      const fraction = Math.max(0, Math.min(1, (offset - run.offset) / run.length));
      return run.start + Math.round((run.end - run.start) * fraction);
    }
    // Native selections can end on an element boundary or a generated newline.
    const boundary = new Range();
    boundary.setStart(node, offset);
    boundary.collapse(true);
    const next = runs.findIndex(run => boundary.comparePoint(run.node, run.offset) >= 0);
    if (next === -1) return runs[runs.length - 1]?.end;
    return edge === "end" && next > 0 ? runs[next - 1].end : runs[next].start;
  }

  return { previewRanges, sourcePoint };
}
