import * as pdfjs from "pdfjs-dist";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import worker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  MAX_HITS,
  QuoteCounter,
  tapZone,
  type Engine,
  type Events,
  type Hit,
  type Mark,
  type Settings,
  type TocItem,
} from "./engine.ts";
import { DocumentText, excerpt, findAll } from "./text.ts";

pdfjs.GlobalWorkerOptions.workerSrc = worker;

/** Rectangles are fractions of the page, so they stay right at any zoom. */
interface PdfLocator {
  page: number;
  rects?: [number, number, number, number][];
}

function parse(locator: string | null): PdfLocator | null {
  try {
    const value = JSON.parse(locator ?? "null");
    return typeof value?.page === "number" ? value : null;
  } catch {
    return null;
  }
}

async function readOutline(document: PDFDocumentProxy): Promise<TocItem[]> {
  const items: TocItem[] = [];
  type Outline = Awaited<ReturnType<PDFDocumentProxy["getOutline"]>>;
  async function add(outline: Outline, depth: number) {
    for (const item of outline ?? []) {
      try {
        const place =
          typeof item.dest === "string" ? await document.getDestination(item.dest) : item.dest;
        const first = place?.[0];
        const index = typeof first === "number" ? first : await document.getPageIndex(first);
        items.push({ label: item.title, target: JSON.stringify({ page: index + 1 }), depth });
      } catch {
        // A contents entry that points nowhere.
      }
      await add(item.items, depth + 1);
    }
  }
  await add(await document.getOutline(), 0);
  return items;
}

export async function openPdf(
  container: HTMLElement,
  data: ArrayBuffer,
  start: string | null,
  settings: Settings,
  events: Events,
): Promise<Engine> {
  const loading = pdfjs.getDocument({
    data,
    cMapUrl: "/pdfjs/cmaps/",
    cMapPacked: true,
    standardFontDataUrl: "/pdfjs/standard_fonts/",
    wasmUrl: "/pdfjs/wasm/",
    iccUrl: "/pdfjs/iccs/",
  });
  const pdf = await loading.promise;
  const toc = await readOutline(pdf);

  const scroller = document.createElement("div");
  scroller.className = "pdf-scroller";
  const sheet = document.createElement("div");
  sheet.className = "pdf-page";
  scroller.append(sheet);
  container.append(scroller);

  let current = settings;
  let marks: Mark[] = [];
  let page = Math.min(Math.max(parse(start)?.page ?? 1, 1), pdf.numPages);
  let drawing = 0;
  let task: RenderTask | undefined;
  let textLayer: HTMLElement | undefined;
  let destroyed = false;

  function drawMarks() {
    sheet.querySelector(".pdf-marks")?.remove();
    if (!textLayer) return;
    const layer = document.createElement("div");
    layer.className = "pdf-marks";
    const box = sheet.getBoundingClientRect();
    for (const mark of marks) {
      const locator = parse(mark.locator);
      if (locator?.page !== page) continue;
      let rects = locator.rects;
      if (!rects && mark.quote) {
        // Imported notes know their page and words, but not the exact spot.
        const text = new DocumentText(textLayer);
        const [match] = findAll(text.text, mark.quote, "drop", 1);
        rects = match && fractions(text.range(match), box);
      }
      for (const [x, y, width, height] of rects ?? []) {
        const element = document.createElement("div");
        Object.assign(element.style, {
          left: `${x * 100}%`,
          top: `${y * 100}%`,
          width: `${width * 100}%`,
          height: `${height * 100}%`,
          background: mark.color,
        });
        element.dataset.id = mark.id;
        layer.append(element);
      }
    }
    sheet.append(layer);
  }

  function fractions(range: Range, box: DOMRect) {
    return [...range.getClientRects()]
      .filter((rect) => rect.width > 1 && rect.height > 1)
      .map((rect): [number, number, number, number] => [
        (rect.left - box.left) / box.width,
        (rect.top - box.top) / box.height,
        rect.width / box.width,
        rect.height / box.height,
      ]);
  }

  async function draw() {
    const turn = ++drawing;
    task?.cancel();
    const proxy = await pdf.getPage(page);
    if (turn !== drawing || destroyed) return;
    const natural = proxy.getViewport({ scale: 1 });
    const fit = Math.min(
      (container.clientWidth - 16) / natural.width,
      // On a wide screen, show a whole page instead of filling the width.
      container.clientWidth > container.clientHeight
        ? (container.clientHeight - 16) / natural.height
        : Infinity,
    );
    const viewport = proxy.getViewport({ scale: fit * (current.zoom / 100) });
    const density = Math.min(window.devicePixelRatio || 1, 3);

    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(viewport.width * density);
    canvas.height = Math.floor(viewport.height * density);
    const layer = document.createElement("div");
    layer.className = "textLayer";
    task = proxy.render({ canvas, viewport, transform: [density, 0, 0, density, 0, 0] });
    try {
      await task.promise;
    } catch (error) {
      if ((error as Error).name === "RenderingCancelledException") return;
      throw error;
    }
    if (turn !== drawing || destroyed) return;

    sheet.style.width = `${viewport.width}px`;
    sheet.style.height = `${viewport.height}px`;
    sheet.style.setProperty("--total-scale-factor", String(viewport.scale));
    sheet.style.setProperty("--scale-factor", String(viewport.scale));
    sheet.classList.toggle("pdf-dark", current.theme === "dark");
    sheet.replaceChildren(canvas, layer);
    const text = new pdfjs.TextLayer({
      textContentSource: proxy.streamTextContent(),
      container: layer,
      viewport,
    });
    await text.render();
    if (turn !== drawing || destroyed) return;
    textLayer = layer;
    drawMarks();
  }

  function report() {
    const index = toc.findLastIndex((item) => parse(item.target)!.page <= page);
    events.onMove({
      locator: JSON.stringify({ page }),
      percent: (page / pdf.numPages) * 100,
      chapter: toc[index]?.label ?? null,
      page,
    });
  }

  async function show(number: number) {
    const next = Math.min(Math.max(Math.round(number), 1), pdf.numPages);
    if (next === page) return;
    page = next;
    textLayer = undefined;
    await draw();
    scroller.scrollTop = 0;
    report();
  }

  let selecting: ReturnType<typeof setTimeout>;
  function onSelection() {
    clearTimeout(selecting);
    selecting = setTimeout(() => {
      const selection = document.getSelection();
      if (!selection || selection.isCollapsed || !selection.rangeCount || !textLayer) return;
      const range = selection.getRangeAt(0);
      if (!textLayer.contains(range.commonAncestorContainer)) return;
      const quote = selection.toString().replace(/\s+/g, " ").trim();
      const rects = fractions(range, sheet.getBoundingClientRect());
      if (quote && rects.length) {
        events.onSelect({ quote, locator: JSON.stringify({ page, rects }) });
      }
    }, 250);
  }
  document.addEventListener("selectionchange", onSelection);

  let touch: { x: number; y: number } | null = null;
  let swiped = 0;
  scroller.addEventListener(
    "touchstart",
    (event) => {
      const [first] = event.touches;
      const zoomed = scroller.scrollWidth > scroller.clientWidth + 2;
      touch = event.touches.length === 1 && first && !zoomed ? { x: first.screenX, y: first.screenY } : null;
    },
    { passive: true },
  );
  scroller.addEventListener("touchend", (event) => {
    const [last] = event.changedTouches;
    if (!touch || !last || document.getSelection()?.isCollapsed === false) return;
    const across = last.screenX - touch.x;
    if (Math.abs(across) < 50 || Math.abs(across) < 2 * Math.abs(last.screenY - touch.y)) return;
    swiped = Date.now();
    void show(page + (across < 0 ? 1 : -1));
  });
  scroller.addEventListener("click", (event) => {
    if (document.getSelection()?.isCollapsed === false || Date.now() - swiped < 400) return;
    events.onSelect(null);
    // Highlights sit under the text, so look for one by position.
    const box = sheet.getBoundingClientRect();
    const hit = [...sheet.querySelectorAll<HTMLElement>(".pdf-marks > div")].find((element) => {
      const rect = element.getBoundingClientRect();
      return (
        event.clientX >= rect.left &&
        event.clientX <= rect.right &&
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom
      );
    });
    if (hit && box.width) events.onMark(hit.dataset.id!);
    else {
      const frame = container.getBoundingClientRect();
      events.onTap(tapZone(event.clientX - frame.left, frame.width));
    }
  });

  await draw();
  report();
  let width = container.clientWidth;
  let height = container.clientHeight;
  const resize = new ResizeObserver(() => {
    if (container.clientWidth === width && container.clientHeight === height) return;
    width = container.clientWidth;
    height = container.clientHeight;
    if (width) void draw();
  });
  resize.observe(container);

  const pageTexts = new Map<number, string>();
  async function textOf(number: number): Promise<string> {
    let text = pageTexts.get(number);
    if (text === undefined) {
      const content = await (await pdf.getPage(number)).getTextContent();
      text = content.items
        .map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : "") : ""))
        .join("");
      pageTexts.set(number, text);
    }
    return text;
  }

  return {
    toc,
    next: () => show(page + 1),
    previous: () => show(page - 1),
    goTo: (target) => show(parse(target)?.page ?? page),
    goToPercent: (percent) => show(Math.ceil((percent / 100) * pdf.numPages)),
    async search(query, cancelled) {
      const hits: Hit[] = [];
      for (let number = 1; number <= pdf.numPages; number += 1) {
        if (cancelled() || destroyed || hits.length >= MAX_HITS) break;
        const text = await textOf(number);
        for (const match of findAll(text, query, "keep", MAX_HITS - hits.length)) {
          const target = JSON.stringify({ page: number });
          hits.push({ target, text: `Page ${number}: ${excerpt(text, match)}` });
        }
      }
      return hits;
    },
    setMarks(next) {
      marks = next;
      drawMarks();
    },
    async applySettings(next) {
      const redraw = next.zoom !== current.zoom || next.theme !== current.theme;
      current = next;
      if (redraw) await draw();
    },
    clearSelection: () => document.getSelection()?.removeAllRanges(),
    visibleText: () => textOf(page),
    async locate(quotes) {
      const counter = new QuoteCounter();
      for (let number = 1; number <= pdf.numPages && !destroyed; number += 1) {
        const text = await textOf(number);
        for (const [id, quote] of quotes) {
          const count = findAll(text, quote, "drop", 2).length;
          if (count) counter.add(id, count, () => JSON.stringify({ page: number }));
        }
      }
      return counter.unique();
    },
    destroy() {
      destroyed = true;
      task?.cancel();
      resize.disconnect();
      clearTimeout(selecting);
      document.removeEventListener("selectionchange", onSelection);
      scroller.remove();
      void loading.destroy();
    },
  };
}
