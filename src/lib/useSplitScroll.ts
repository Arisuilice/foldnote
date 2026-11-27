import { useLayoutEffect, useRef } from "react";
import type { ExpandedLayout } from "../types";

type Pane = "editor" | "preview";
type Anchor = Record<Pane, number>;

function measureAnchors(editor: HTMLTextAreaElement, preview: HTMLElement, end: Anchor) {
  const anchors: Anchor[] = [{ editor: 0, preview: 0 }];
  // A textarea doesn't expose its wrapped line boxes. Measure the same text at
  // its actual inner width, including padding but excluding the scrollbar.
  const mirror = document.createElement("div");
  mirror.className = editor.className;
  mirror.setAttribute("aria-hidden", "true");
  Object.assign(mirror.style, {
    position: "fixed",
    visibility: "hidden",
    overflow: "hidden",
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
    width: `${editor.clientWidth}px`,
    height: "0",
  });
  for (const line of editor.value.split("\n")) {
    const row = document.createElement("div");
    row.textContent = line || "\u200b";
    mirror.append(row);
  }
  editor.after(mirror);
  try {
    const previewOrigin = preview.getBoundingClientRect().top - preview.scrollTop;
    for (const block of preview.querySelectorAll<HTMLElement>("[data-source-line]")) {
      const row = mirror.children[Number(block.dataset.sourceLine) - 1] as HTMLElement | undefined;
      if (!row) continue;
      const editorY = row.offsetTop;
      const previewY = block.getBoundingClientRect().top - previewOrigin;
      const previous = anchors[anchors.length - 1];
      if (
        editorY > previous.editor && previewY > previous.preview &&
        editorY < end.editor && previewY < end.preview
      ) {
        anchors.push({ editor: editorY, preview: previewY });
      }
    }
  } finally {
    mirror.remove();
  }
  anchors.push(end);
  return anchors;
}

function correspondingOffset(anchors: Anchor[], from: Pane, to: Pane, top: number) {
  let low = 0;
  let high = anchors.length - 1;
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (anchors[mid][from] <= top) low = mid;
    else high = mid;
  }
  const start = anchors[low];
  const end = anchors[high];
  const fraction = (top - start[from]) / (end[from] - start[from]);
  return start[to] + fraction * (end[to] - start[to]);
}

export function useSplitScroll(layout: ExpandedLayout, content: string) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const driver = useRef<Pane>("editor");
  const invalidate = useRef<(() => void) | null>(null);
  const scrollFollower = useRef<((pane: Pane, top: number) => void) | null>(null);

  useLayoutEffect(() => {
    if (layout !== "split") {
      driver.current = layout === "edit" ? "editor" : "preview";
      return;
    }
    const editor = textareaRef.current;
    const preview = previewRef.current;
    if (!editor || !preview) return;

    const panes = { editor, preview };
    const expectedTop: Partial<Anchor> = {};
    let anchors: Anchor[] | undefined;
    let frame = 0;

    function setFollowerTop(to: Pane, next: number) {
      if (Math.abs(panes[to].scrollTop - next) < 0.5) return;
      panes[to].scrollTop = next;
      expectedTop[to] = panes[to].scrollTop;
    }
    scrollFollower.current = setFollowerTop;

    function sync() {
      const from = driver.current;
      const to = from === "editor" ? "preview" : "editor";
      const end = {
        editor: panes.editor.scrollHeight - panes.editor.clientHeight,
        preview: panes.preview.scrollHeight - panes.preview.clientHeight,
      };
      if (end.editor <= 0 || end.preview <= 0) return;

      const top = panes[from].scrollTop;
      let next = 0;
      if (top >= end[from] - 0.5) {
        next = end[to];
      } else if (top > 0) {
        anchors ??= measureAnchors(panes.editor, panes.preview, end);
        next = correspondingOffset(anchors, from, to, top);
      }
      setFollowerTop(to, next);
    }

    function onScroll(from: Pane) {
      // Ignore the event from our own write, but let a user take over either
      // pane immediately, even if its previous scroll event is still queued.
      const expected = expectedTop[from];
      delete expectedTop[from];
      if (panes[from].scrollTop === expected) return;
      driver.current = from;
      sync();
    }
    function refresh() {
      anchors = undefined;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(sync);
    }
    const onEditorScroll = () => onScroll("editor");
    const onPreviewScroll = () => onScroll("preview");
    editor.addEventListener("scroll", onEditorScroll);
    preview.addEventListener("scroll", onPreviewScroll);
    const observer = new ResizeObserver(refresh);
    observer.observe(editor);
    observer.observe(preview);
    if (preview.firstElementChild) observer.observe(preview.firstElementChild);
    invalidate.current = refresh;
    refresh();

    return () => {
      editor.removeEventListener("scroll", onEditorScroll);
      preview.removeEventListener("scroll", onPreviewScroll);
      observer.disconnect();
      cancelAnimationFrame(frame);
      invalidate.current = null;
      scrollFollower.current = null;
    };
  }, [layout]);

  useLayoutEffect(() => invalidate.current?.(), [content]);
  return { textareaRef, previewRef, scrollFollower };
}
