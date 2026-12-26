import ePub, { type Contents, type Location, type NavItem } from "epubjs";
import type Section from "epubjs/types/section";
import { getMeta, setMeta } from "../data/idb.ts";
import {
  MAX_HITS,
  QuoteCounter,
  tapZone,
  THEMES,
  type Engine,
  type Events,
  type Hit,
  type Mark,
  type Settings,
  type TocItem,
} from "./engine.ts";
import { DocumentText, excerpt, findAll } from "./text.ts";

const FONTS = { book: "", serif: "Georgia, 'Noto Serif', serif", sans: "system-ui, sans-serif" };
const CHARACTERS_PER_LOCATION = 1200;

function styleFor(settings: Settings) {
  const { background, text, link } = THEMES[settings.theme];
  const font = FONTS[settings.font];
  return `
    html, body { background: ${background} !important; color: ${text} !important; }
    body { font-size: ${settings.size}% !important; -webkit-text-size-adjust: none; }
    body * { color: inherit !important; background-color: transparent !important; }
    a, a * { color: ${link} !important; }
    p, li, blockquote, dd { line-height: ${settings.spacing} !important; }
    ${font ? `body, body *:not(code):not(pre) { font-family: ${font} !important; }` : ""}
    img, svg { max-width: 100%; }
    ::selection { background: rgba(255, 212, 59, 0.5); }
  `;
}

export async function openEpub(
  container: HTMLElement,
  data: ArrayBuffer,
  fileId: string,
  start: string | null,
  settings: Settings,
  events: Events,
): Promise<Engine> {
  const book = ePub(data);
  let current = settings;
  let place: Location | undefined;
  let destroyed = false;
  let markTapped = 0;
  const drawn = new Map<string, Mark>();

  await book.ready;
  container.style.padding = `0 ${settings.margin}%`;
  const rendition = book.renderTo(container, {
    width: "100%",
    height: "100%",
    flow: "paginated",
    spread: "auto",
    minSpreadWidth: 1000,
    // Scripts inside books never run. The server's content policy blocks them too.
    allowScriptedContent: false,
  });

  const sections: Section[] = [];
  book.spine.each((section: Section) => sections.push(section));

  // Contents links are relative to the contents page, which isn't always where
  // the chapters are. Fall back to matching on the file's own name.
  function resolve(href: string): string {
    const [path = "", fragment] = href.split("#");
    if (book.spine.get(path)) return href;
    const name = path.split("/").pop();
    const section = sections.find((item) => item.href.split("/").pop() === name);
    return section ? section.href + (fragment ? `#${fragment}` : "") : href;
  }

  const toc: TocItem[] = [];
  (function add(items: NavItem[], depth: number) {
    for (const item of items) {
      toc.push({ label: item.label.trim(), target: resolve(item.href), depth });
      add(item.subitems ?? [], depth + 1);
    }
  })((await book.loaded.navigation).toc, 0);

  const tocSections = toc.map((item) => book.spine.get(item.target.split("#")[0])?.index ?? -1);

  /** The last contents entry that begins on or before the page on screen. */
  function chapterAt(index: number): string | null {
    const shown = (rendition.getContents() as unknown as Contents[]).find(
      (contents) => contents.sectionIndex === index,
    );
    const edge = container.getBoundingClientRect().right;
    let label: string | null = null;
    toc.forEach((item, position) => {
      const section = tocSections[position]!;
      if (section < 0 || section > index) return;
      const fragment = item.target.split("#")[1];
      if (section === index && fragment && shown) {
        // Many books keep several chapters in one file, so look at where each starts.
        const heading = shown.document.getElementById(decodeURIComponent(fragment));
        const frame = shown.document.defaultView?.frameElement?.getBoundingClientRect();
        if (heading && frame && heading.getBoundingClientRect().left + frame.left >= edge) return;
      }
      label = item.label;
    });
    return label;
  }

  function percentOf(cfi: string): number | null {
    if (!book.locations.length()) return null;
    return book.locations.percentageFromCfi(cfi) * 100;
  }

  function report() {
    if (!place || destroyed) return;
    events.onMove({
      locator: place.start.cfi,
      percent: place.atEnd ? 100 : percentOf(place.start.cfi),
      chapter: chapterAt(place.start.index),
      page: null,
    });
  }

  // epub.js draws highlights once and doesn't notice when the text moves under
  // them, as it does when an image or font finishes loading.
  let redrawing = 0;
  function redrawMarks() {
    cancelAnimationFrame(redrawing);
    redrawing = requestAnimationFrame(() => {
      if (destroyed) return;
      const views = rendition.views() as unknown as { _views: { pane?: { render(): void } }[] };
      for (const view of views._views) view.pane?.render();
    });
  }

  rendition.hooks.content.register((contents: Contents) => {
    const style = contents.document.createElement("style");
    style.textContent = styleFor(current);
    contents.document.head.append(style);
    // Load and error events don't bubble, so catch them on the way down.
    contents.document.addEventListener("load", redrawMarks, true);
    contents.document.addEventListener("error", redrawMarks, true);
    void contents.document.fonts.ready.then(redrawMarks);
  });
  rendition.on("relocated", (location: Location) => {
    place = location;
    redrawMarks();
    report();
  });
  rendition.on("selected", (locator: string, contents: Contents) => {
    const quote = contents.window.getSelection()?.toString().trim();
    if (quote) events.onSelect({ quote, locator });
  });

  // Touches inside the book's frame don't reach the page, so handle them here.
  let touch: { x: number; y: number } | null = null;
  let swiped = 0;
  rendition.on("touchstart", (event: TouchEvent) => {
    const [first] = event.touches;
    touch = event.touches.length === 1 && first ? { x: first.screenX, y: first.screenY } : null;
  });
  const hasSelection = () =>
    (rendition.getContents() as unknown as Contents[]).some(
      (contents) => contents.window.getSelection()?.isCollapsed === false,
    );
  rendition.on("touchend", (event: TouchEvent) => {
    const [last] = event.changedTouches;
    if (!touch || !last || hasSelection()) return;
    const across = last.screenX - touch.x;
    if (Math.abs(across) < 50 || Math.abs(across) < 2 * Math.abs(last.screenY - touch.y)) return;
    swiped = Date.now();
    void (across < 0 ? rendition.next() : rendition.prev());
  });
  rendition.on("click", (event: MouseEvent) => {
    if ((event.target as Element).closest?.("a[href]") || Date.now() - swiped < 400) return;
    if (hasSelection()) return;
    events.onSelect(null);
    const frame = event.view?.frameElement?.getBoundingClientRect();
    const box = container.getBoundingClientRect();
    const x = event.clientX + (frame?.left ?? 0) - box.left;
    // A tap on a highlight is reported separately, just before or after this.
    setTimeout(() => {
      const onMark = Date.now() - markTapped < 300;
      markTapped = 0; // it explains this tap only, not the next one
      if (!onMark) events.onTap(tapZone(x, box.width));
    }, 20);
  });
  rendition.on("keydown", (event: KeyboardEvent) => {
    // Pass keys on, so shortcuts work whether or not the book has focus.
    window.dispatchEvent(new KeyboardEvent("keydown", { key: event.key }));
  });

  try {
    await rendition.display(start ?? undefined);
  } catch {
    // A position from a different edition of the file. Begin at the beginning.
    await rendition.display();
  }

  const resize = new ResizeObserver(() => {
    if (!destroyed && container.clientWidth) rendition.resize("100%" as never, "100%" as never);
  });
  resize.observe(container);

  // Percentages need the whole book measured. That's slow, so it's done once.
  void (async () => {
    const key = `locations:${fileId}`;
    const saved = await getMeta<string>(key);
    if (destroyed) return;
    if (saved) book.locations.load(saved);
    else {
      await book.locations.generate(CHARACTERS_PER_LOCATION);
      if (destroyed) return;
      await setMeta(key, book.locations.save());
    }
    report();
  })().catch((error) => console.error("Couldn't measure the book", error));

  /** Visit each section's text in turn, without disturbing the page on screen. */
  async function eachSection(
    visit: (text: DocumentText, section: Section) => void,
    stop: () => boolean,
  ) {
    for (const section of sections) {
      if (stop() || destroyed) return;
      const root = (await section.load(book.load.bind(book))) as unknown as Element;
      visit(new DocumentText(root.querySelector("body") ?? root), section);
    }
  }

  return {
    toc,
    next: () => rendition.next(),
    previous: () => rendition.prev(),
    goTo: (target) => rendition.display(target),
    goToPercent: async (percent) => {
      if (!book.locations.length()) return;
      await rendition.display(book.locations.cfiFromPercentage(Math.min(percent, 99.99) / 100));
    },
    async search(query, cancelled) {
      const hits: Hit[] = [];
      await eachSection(
        (text, section) => {
          for (const match of findAll(text.text, query, "keep", MAX_HITS - hits.length)) {
            hits.push({
              target: section.cfiFromRange(text.range(match)),
              text: excerpt(text.text, match),
            });
          }
        },
        () => cancelled() || hits.length >= MAX_HITS,
      );
      return hits;
    },
    setMarks(marks) {
      const wanted = new Map(marks.filter((mark) => mark.locator).map((mark) => [mark.id, mark]));
      for (const [id, mark] of drawn) {
        const next = wanted.get(id);
        if (next?.locator === mark.locator && next?.color === mark.color) continue;
        rendition.annotations.remove(mark.locator!, "highlight");
        drawn.delete(id);
      }
      for (const [id, mark] of wanted) {
        if (drawn.has(id)) continue;
        const tapped = (event: Event) => {
          // Also called as a touch begins, which may turn out to be a swipe.
          if (event.type !== "click") return;
          markTapped = Date.now();
          events.onMark(id);
        };
        const style = { fill: mark.color, "fill-opacity": "0.4", "mix-blend-mode": "normal" };
        rendition.annotations.highlight(mark.locator!, {}, tapped, "mark", style);
        drawn.set(id, mark);
      }
      redrawMarks();
    },
    async applySettings(next) {
      current = next;
      container.style.padding = `0 ${next.margin}%`;
      const cfi = place?.start.cfi;
      // Draw the section again, so its pages are cut to fit the new text size.
      rendition.clear();
      await rendition.display(cfi);
    },
    clearSelection() {
      for (const contents of rendition.getContents() as unknown as Contents[]) {
        contents.window.getSelection()?.removeAllRanges();
      }
    },
    async visibleText() {
      if (!place) return "";
      const [first, last] = await Promise.all([
        book.getRange(place.start.cfi),
        book.getRange(place.end.cfi),
      ]);
      if (!first || !last) return "";
      const range = first.cloneRange();
      if (first.startContainer.ownerDocument !== last.endContainer.ownerDocument) {
        range.setEndAfter(first.startContainer.ownerDocument!.body.lastChild!);
      } else {
        range.setEnd(last.endContainer, last.endOffset);
      }
      return new DocumentText(range.cloneContents()).text;
    },
    async locate(quotes) {
      const counter = new QuoteCounter();
      await eachSection(
        (text, section) => {
          for (const [id, quote] of quotes) {
            const matches = findAll(text.text, quote, "drop", 2);
            if (matches.length) {
              const range = () => section.cfiFromRange(text.range(matches[0]!));
              counter.add(id, matches.length, range);
            }
          }
        },
        () => false,
      );
      return counter.unique();
    },
    destroy() {
      destroyed = true;
      resize.disconnect();
      book.destroy();
    },
  };
}
