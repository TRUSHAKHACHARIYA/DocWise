"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { Loader2, Minus, Plus } from "lucide-react";
import "pdfjs-dist/legacy/web/pdf_viewer.css";
import { citationPattern } from "@/lib/citationSearch";

pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();

const PADDING = 32;
const ZOOM_STEP = 1.25;

type TextItems = Awaited<ReturnType<PDFPageProxy["getTextContent"]>>["items"];
const joinText = (items: TextItems) => items.map((item) => ("str" in item ? item.str : "")).join("");

/** Wraps the first match in <mark>, even when it runs over several lines. Returns the first mark. */
function markPassage(layer: HTMLElement, pattern: RegExp): HTMLElement | null {
  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  const match = new RegExp(pattern.source, "i").exec(nodes.map((n) => n.data).join(""));
  if (!match) return null;

  let first: HTMLElement | null = null;
  let offset = 0;
  for (const node of nodes) {
    const start = Math.max(match.index - offset, 0);
    const end = Math.min(match.index + match[0].length - offset, node.length);
    offset += node.length;
    if (start >= end) continue;
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, end);
    const mark = document.createElement("mark");
    mark.dataset.citation = "";
    mark.style.cssText = "background:rgba(238,226,70,.55);color:transparent;border-radius:2px";
    range.surroundContents(mark);
    first ??= mark;
  }
  return first;
}

interface PageProps {
  pdf: PDFDocumentProxy;
  number: number;
  scale: number;
  /** Page 1's size, used until this page is read. */
  size: { width: number; height: number };
  highlight: RegExp | null;
}

function PdfPage({ pdf, number, scale, size, highlight }: PageProps) {
  const holder = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [ownSize, setOwnSize] = useState(size);
  const scrolled = useRef(false);

  // Only pages near the visible part are drawn, so long files stay light.
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: "800px 0px" });
    observer.observe(holder.current!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!near) return;
    let cancelled = false;
    let stop = () => {};
    (async () => {
      const page = await pdf.getPage(number);
      if (cancelled || !canvas.current || !layer.current) return;
      const base = page.getViewport({ scale: 1 });
      setOwnSize({ width: base.width, height: base.height });

      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const sharp = page.getViewport({ scale: scale * ratio });
      canvas.current.width = Math.floor(sharp.width);
      canvas.current.height = Math.floor(sharp.height);
      const drawing = page.render({ canvas: canvas.current, viewport: sharp });
      const container = layer.current;
      container.replaceChildren();
      const text = new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container, viewport: page.getViewport({ scale }) });
      stop = () => { drawing.cancel(); text.cancel(); };
      await Promise.all([drawing.promise, text.render()]);
      if (cancelled || !highlight) return;
      const mark = markPassage(container, highlight);
      if (mark && !scrolled.current) {
        scrolled.current = true;
        mark.scrollIntoView({ block: "center" });
      }
    })().catch((error) => {
      if (!cancelled) console.warn(`Page ${number} could not be drawn`, error);
    });
    return () => { cancelled = true; stop(); };
  }, [near, pdf, number, scale, highlight]);

  return (
    <div
      ref={holder}
      data-page={number}
      className="relative mx-auto mb-4 bg-white shadow"
      style={{ width: ownSize.width * scale, height: ownSize.height * scale, "--total-scale-factor": scale, "--scale-factor": scale } as React.CSSProperties}
    >
      {near && (
        <>
          <canvas ref={canvas} className="absolute inset-0 h-full w-full" />
          <div ref={layer} className="textLayer" />
        </>
      )}
    </div>
  );
}

interface PdfPagesProps {
  url: string;
  initialPage?: number;
  /** The cited passage to highlight. */
  passage?: string;
  onError: () => void;
}

export default function PdfPages({ url, initialPage = 1, passage, onError }: PdfPagesProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [target, setTarget] = useState<{ page: number; pattern: RegExp | null } | null>(null);
  const [current, setCurrent] = useState(initialPage);
  const [fit, setFit] = useState(0); // 0 = not measured yet
  const [zoom, setZoom] = useState(1);
  const reportError = useRef(onError);
  reportError.current = onError;

  useEffect(() => {
    let cancelled = false;
    const task = pdfjs.getDocument({
      url,
      cMapUrl: "/pdfjs/cmaps/",
      standardFontDataUrl: "/pdfjs/standard_fonts/",
      wasmUrl: "/pdfjs/wasm/",
    });
    (async () => {
      const doc = await task.promise;
      const viewport = (await doc.getPage(1)).getViewport({ scale: 1 });
      const start = Math.min(Math.max(initialPage, 1), doc.numPages);

      // The passage is nearly always on the page the citation names.
      const pattern = citationPattern(passage);
      let found = { page: start, pattern: null as RegExp | null };
      if (pattern) {
        const others = Array.from({ length: doc.numPages }, (_, i) => i + 1).filter((n) => n !== start);
        for (const n of [start, ...others]) {
          if (cancelled) return;
          const { items } = await (await doc.getPage(n)).getTextContent();
          if (new RegExp(pattern.source, "i").test(joinText(items))) {
            found = { page: n, pattern };
            break;
          }
        }
      }
      if (cancelled) return;
      setSize({ width: viewport.width, height: viewport.height });
      setTarget(found);
      setPdf(doc);
    })().catch((error) => {
      if (cancelled) return;
      console.warn("PDF could not be opened", error);
      reportError.current();
    });
    return () => { cancelled = true; task.destroy(); };
  }, [url, initialPage, passage]);

  // Fit the page to the panel, also when the panel is resized.
  useEffect(() => {
    if (!size || !scroller.current) return;
    const element = scroller.current;
    const measure = () => setFit(Math.max((element.clientWidth - PADDING) / size.width, 0.1));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [size]);

  const measured = fit > 0;
  useEffect(() => {
    if (pdf && target && measured) scroller.current?.querySelector(`[data-page="${target.page}"]`)?.scrollIntoView();
  }, [pdf, target, measured]);

  // Zooming or resizing keeps the same place in view.
  const scale = fit * zoom;
  const lastScale = useRef(0);
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element && lastScale.current) {
      const middle = element.clientHeight / 2;
      element.scrollTop = ((element.scrollTop + middle) * scale) / lastScale.current - middle;
    }
    lastScale.current = scale;
  }, [scale]);

  const onScroll = () => {
    const middle = scroller.current!.getBoundingClientRect().top + scroller.current!.clientHeight / 2;
    const pages = [...scroller.current!.querySelectorAll<HTMLElement>("[data-page]")];
    const visible = pages.find((p) => p.getBoundingClientRect().bottom >= middle);
    if (visible) setCurrent(Number(visible.dataset.page));
  };

  const button = "rounded-md p-1.5 text-[var(--slate)] hover:bg-slate-100 disabled:opacity-40";
  return (
    <div className="absolute inset-0 flex flex-col">
      <div className="flex items-center justify-between border-b border-slate-200 bg-white px-3 py-1 text-xs text-[var(--slate)]">
        <span className="tabular-nums">{pdf ? `Page ${current} of ${pdf.numPages}` : "Opening…"}</span>
        <div className="flex items-center gap-1">
          <button type="button" aria-label="Zoom out" className={button} disabled={zoom <= 0.5} onClick={() => setZoom((z) => z / ZOOM_STEP)}>
            <Minus size={14} />
          </button>
          <button type="button" className="rounded-md px-1.5 py-1 hover:bg-slate-100" onClick={() => setZoom(1)}>Fit</button>
          <button type="button" aria-label="Zoom in" className={button} disabled={zoom >= 4} onClick={() => setZoom((z) => z * ZOOM_STEP)}>
            <Plus size={14} />
          </button>
        </div>
      </div>
      <div ref={scroller} onScroll={onScroll} tabIndex={0} aria-label="Document pages" className="min-h-0 flex-1 overflow-auto bg-slate-100 p-4">
        {pdf && size && target && measured ? (
          Array.from({ length: pdf.numPages }, (_, i) => (
            <PdfPage key={i} pdf={pdf} number={i + 1} scale={scale} size={size} highlight={target.page === i + 1 ? target.pattern : null} />
          ))
        ) : (
          <div className="flex h-full items-center justify-center"><Loader2 className="animate-spin text-[var(--cite)]" /></div>
        )}
      </div>
    </div>
  );
}
