import { useLayoutEffect, type RefObject } from "react";
import type { ExpandedLayout } from "../types";
import { indexMarkdownText } from "./markdownSelection";

type Pane = "editor" | "preview";
const highlightName = "foldnote-selection";

function makeLayer(parent: HTMLElement) {
  const layer = document.createElement("div");
  layer.className = "fn-selection-layer";
  layer.setAttribute("aria-hidden", "true");
  parent.append(layer);
  return layer;
}

function paintRect(layer: HTMLElement, rect: DOMRect, caret: boolean) {
  if (!rect.height) return;
  const origin = layer.getBoundingClientRect();
  const mark = document.createElement("i");
  mark.className = caret ? "fn-linked-caret" : "fn-linked-selection";
  Object.assign(mark.style, {
    left: `${rect.left - origin.left}px`,
    top: `${rect.top - origin.top}px`,
    width: caret ? "2px" : `${rect.width}px`,
    height: `${rect.height}px`,
  });
  layer.append(mark);
}

export function useSplitSelection(
  layout: ExpandedLayout,
  content: string,
  editorRef: RefObject<HTMLTextAreaElement | null>,
  previewRef: RefObject<HTMLDivElement | null>,
  scrollFollower: RefObject<((pane: Pane, top: number) => void) | null>,
) {
  useLayoutEffect(() => {
    const editor = editorRef.current;
    const preview = previewRef.current;
    const prose = preview?.querySelector<HTMLElement>(".md-prose");
    if (layout !== "split" || !editor || !preview || !prose) return;

    // Browsers only paint a textarea's native selection while it has focus.
    // This identical, non-interactive text layer keeps the preview selectable.
    const mirror = document.createElement("div");
    mirror.className = `${editor.className} fn-selection-mirror`;
    mirror.setAttribute("aria-hidden", "true");
    const text = document.createTextNode(editor.value + "\u200b");
    mirror.append(text);
    editor.after(mirror);
    const editorLayer = makeLayer(mirror);
    const previewLayer = makeLayer(preview);
    let index: ReturnType<typeof indexMarkdownText> | undefined;
    let frame = 0;
    let reveal = false;

    const alignMirror = () => {
      mirror.style.width = `${editor.clientWidth}px`;
      mirror.scrollTop = editor.scrollTop;
      mirror.scrollLeft = editor.scrollLeft;
    };
    const clear = () => {
      CSS.highlights?.delete(highlightName);
      editorLayer.replaceChildren();
      previewLayer.replaceChildren();
    };

    function paint(ranges: Range[], layer: HTMLElement) {
      const range = ranges[0];
      if (ranges.length === 1 && range.collapsed) {
        const rect = range.getBoundingClientRect();
        const code = range.startContainer.parentElement?.closest("pre");
        const clip = code?.getBoundingClientRect();
        if (!clip || (rect.left >= clip.left && rect.left < clip.right)) {
          paintRect(layer, rect, true);
        }
      } else if (CSS.highlights) {
        const highlight = new Highlight();
        for (const part of ranges) highlight.add(part);
        CSS.highlights.set(highlightName, highlight);
      } else {
        for (const part of ranges) {
          for (const rect of part.getClientRects()) paintRect(layer, rect, false);
        }
      }
    }

    const update = () => {
      frame = 0;
      const shouldReveal = reveal;
      reveal = false;
      clear();
      const fromEditor = document.activeElement === editor;
      const selection = window.getSelection();
      if (!fromEditor && (!selection?.rangeCount || !prose.contains(selection.anchorNode))) return;

      index ??= indexMarkdownText(prose, editor.value);
      alignMirror();
      let ranges: Range[];
      let backwards = false;
      if (fromEditor) {
        ranges = index.previewRanges(editor.selectionStart, editor.selectionEnd);
        if (!ranges.length) return;
        backwards = editor.selectionDirection === "backward";
      } else {
        if (!selection?.rangeCount) return;
        const native = selection.getRangeAt(0);
        const start = index.sourcePoint(native.startContainer, native.startOffset, "start");
        const end = native.collapsed ? start : index.sourcePoint(native.endContainer, native.endOffset, "end");
        if (start === undefined || end === undefined) return;
        backwards = !native.collapsed &&
          selection.focusNode === native.startContainer && selection.focusOffset === native.startOffset;
        const low = Math.min(start, end);
        const high = Math.max(start, end);
        const direction = backwards ? "backward" : "forward";
        if (editor.selectionStart !== low || editor.selectionEnd !== high ||
            (low !== high && editor.selectionDirection !== direction)) {
          editor.setSelectionRange(low, high, direction);
        }
        const mapped = new Range();
        mapped.setStart(text, low);
        mapped.setEnd(text, high);
        ranges = [mapped];
        if (native.collapsed) paint([native], previewLayer);
      }
      const target = fromEditor ? preview : editor;
      if (shouldReveal) {
        const focus = ranges[backwards ? 0 : ranges.length - 1].cloneRange();
        focus.collapse(backwards);
        const rect = focus.getBoundingClientRect();
        const code = focus.startContainer.parentElement?.closest("pre");
        if (fromEditor && code && code.scrollWidth > code.clientWidth) {
          const clip = code.getBoundingClientRect();
          if (rect.left < clip.left) code.scrollLeft += rect.left - clip.left - 4;
          if (rect.right > clip.right) code.scrollLeft += rect.right - clip.right + 4;
        }
        const view = target.getBoundingClientRect();
        if (rect.height && (rect.top < view.top || rect.bottom > view.bottom)) {
          const delta = rect.top < view.top ? rect.top - view.top - 4 : rect.bottom - view.bottom + 4;
          scrollFollower.current?.(fromEditor ? "preview" : "editor", target.scrollTop + delta);
          alignMirror();
        }
      }
      paint(ranges, fromEditor ? previewLayer : editorLayer);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const selectionChanged = () => {
      reveal = true;
      schedule();
    };

    const abort = new AbortController();
    const options = { signal: abort.signal };
    document.addEventListener("selectionchange", selectionChanged, options);
    editor.addEventListener("selectionchange", selectionChanged, options);
    editor.addEventListener("select", selectionChanged, options);
    editor.addEventListener("focus", selectionChanged, options);
    editor.addEventListener("blur", schedule, options);
    preview.addEventListener("pointerup", selectionChanged, options);
    editor.addEventListener("scroll", alignMirror, options);
    // A code block can scroll horizontally inside the preview.
    preview.addEventListener("scroll", schedule, { ...options, capture: true });
    const resize = new ResizeObserver(schedule);
    resize.observe(editor);
    resize.observe(prose);
    const mutations = new MutationObserver(() => {
      index = undefined;
      schedule();
    });
    mutations.observe(prose, { childList: true, subtree: true, characterData: true });
    schedule();

    return () => {
      abort.abort();
      resize.disconnect();
      mutations.disconnect();
      cancelAnimationFrame(frame);
      clear();
      mirror.remove();
      previewLayer.remove();
    };
  }, [layout, content, editorRef, previewRef, scrollFollower]);
}
