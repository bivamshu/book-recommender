import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Icon } from "../components/Icon.tsx";
import { addAnnotation, logProgress, setStatus } from "../data/actions.ts";
import { openFile } from "../data/remote.ts";
import { get, put, remove, useAll } from "../data/store.ts";
import { syncNow } from "../data/sync.ts";
import type { Annotation, WithId } from "../data/types.ts";
import { messageOf } from "../hooks.ts";
import { Definition } from "./Definition.tsx";
import {
  DEFAULT_SETTINGS,
  tapZone,
  THEMES,
  type Engine,
  type Hit,
  type Place,
  type Selected,
  type Settings,
} from "./engine.ts";
import { speechParts } from "./text.ts";
import "pdfjs-dist/web/pdf_viewer.css";
import "./reader.css";

const COLORS = [
  { name: "Yellow", value: "#ffd43b" },
  { name: "Green", value: "#69db7c" },
  { name: "Blue", value: "#74c0fc" },
  { name: "Pink", value: "#faa2c1" },
];

function loadSettings(): Settings {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem("reader") ?? "{}") };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

type Panel = "contents" | "search" | "notes" | "settings" | null;

function SettingsPanel(props: {
  settings: Settings;
  format: string;
  onChange: (settings: Settings) => void;
}) {
  const { settings, onChange } = props;
  const step = (name: "size" | "spacing" | "margin" | "zoom", label: string, by: number, min: number, max: number, unit = "%") => (
    <div className="stepper">
      <span>{label}</span>
      <button
        aria-label={`${label}: less`}
        disabled={settings[name] <= min}
        onClick={() => onChange({ ...settings, [name]: Math.round((settings[name] - by) * 10) / 10 })}
      >
        −
      </button>
      <output>
        {settings[name]}
        {unit}
      </output>
      <button
        aria-label={`${label}: more`}
        disabled={settings[name] >= max}
        onClick={() => onChange({ ...settings, [name]: Math.round((settings[name] + by) * 10) / 10 })}
      >
        +
      </button>
    </div>
  );
  return (
    <>
      <h2>Display</h2>
      <div className="button-row" role="group" aria-label="Theme">
        {(["light", "sepia", "dark"] as const).map((theme) => (
          <button
            key={theme}
            aria-pressed={settings.theme === theme}
            onClick={() => onChange({ ...settings, theme })}
          >
            {{ light: "Day", sepia: "Sepia", dark: "Night" }[theme]}
          </button>
        ))}
      </div>
      {props.format === "pdf" ? (
        step("zoom", "Zoom", 25, 50, 400)
      ) : (
        <>
          {step("size", "Text size", 10, 60, 250)}
          {step("spacing", "Line spacing", 0.1, 1, 2.5, "")}
          {step("margin", "Margins", 2.5, 0, 25)}
          <label className="stepper">
            <span>Font</span>
            <select
              value={settings.font}
              onChange={(event) =>
                onChange({ ...settings, font: event.target.value as Settings["font"] })
              }
            >
              <option value="book">As in the book</option>
              <option value="serif">Serif</option>
              <option value="sans">Sans serif</option>
            </select>
          </label>
        </>
      )}
    </>
  );
}

function SearchPanel({ engine, onPick }: { engine: Engine; onPick: (target: string) => void }) {
  const [hits, setHits] = useState<Hit[]>();
  const [busy, setBusy] = useState(false);
  const latest = useRef(0);
  useEffect(() => () => void (latest.current += 1), []);

  async function run(query: string) {
    const turn = ++latest.current;
    setBusy(true);
    const found = await engine.search(query, () => turn !== latest.current);
    if (turn !== latest.current) return;
    setHits(found);
    setBusy(false);
  }

  return (
    <>
      <h2>Search this book</h2>
      <form
        className="inline-form"
        onSubmit={(event) => {
          event.preventDefault();
          void run(String(new FormData(event.currentTarget).get("q")));
        }}
      >
        <input name="q" type="search" required aria-label="Search for" autoFocus />
        <button className="primary">{busy ? "Searching…" : "Search"}</button>
      </form>
      {hits?.length === 0 && !busy && <p>Not found in this book.</p>}
      <ul className="panel-list">
        {hits?.map((hit, index) => (
          <li key={index}>
            <button onClick={() => onPick(hit.target)}>{hit.text}</button>
          </li>
        ))}
      </ul>
    </>
  );
}

function MarkEditor(props: { mark: WithId<Annotation>; onClose: () => void }) {
  const { mark, onClose } = props;
  const [note, setNote] = useState(mark.note ?? "");
  return (
    <div className="reader-sheet" role="dialog" aria-label="Highlight">
      {mark.quote && <blockquote className="clamp">{mark.quote}</blockquote>}
      <textarea
        aria-label="Note"
        placeholder="Add a note"
        rows={3}
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
      <div className="button-row">
        <Colors
          value={mark.color}
          onPick={(color) => put("annotation", mark.id, { color })}
        />
        <button
          className="danger"
          onClick={() => {
            remove("annotation", mark.id);
            onClose();
          }}
        >
          Delete
        </button>
        <button
          className="primary"
          onClick={() => {
            const text = note.trim() || null;
            if (text !== mark.note) put("annotation", mark.id, { note: text });
            onClose();
          }}
        >
          Done
        </button>
      </div>
    </div>
  );
}

function Colors({ value, onPick }: { value?: string | null; onPick: (color: string) => void }) {
  return (
    <span className="colors">
      {COLORS.map((color) => (
        <button
          key={color.value}
          className="color"
          style={{ background: color.value }}
          aria-label={value === undefined ? `Highlight ${color.name.toLowerCase()}` : color.name}
          aria-pressed={value === undefined ? undefined : value === color.value}
          onClick={() => onPick(color.value)}
        />
      ))}
    </span>
  );
}

/** Reads the screen aloud, then turns the page and carries on. */
function useReadAloud(engine: Engine | undefined) {
  const [speaking, setSpeaking] = useState(false);
  const active = useRef(0);

  const stop = useCallback(() => {
    active.current += 1;
    window.speechSynthesis?.cancel();
    setSpeaking(false);
  }, []);
  useEffect(() => stop, [stop, engine]);

  async function start() {
    if (!engine) return;
    const turn = ++active.current;
    setSpeaking(true);
    let previous = "";
    while (turn === active.current) {
      const text = (await engine.visibleText()).trim();
      if (text && text === previous) break; // the last page
      previous = text;
      for (const part of speechParts(text)) {
        if (turn !== active.current) return;
        const finished = await new Promise<boolean>((resolve) => {
          const speech = new SpeechSynthesisUtterance(part);
          speech.onend = () => resolve(true);
          speech.onerror = () => resolve(false);
          window.speechSynthesis.speak(speech);
        });
        if (!finished) return turn === active.current ? stop() : undefined;
      }
      if (turn !== active.current) return;
      await engine.next();
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    if (turn === active.current) stop();
  }

  return { speaking, start, stop };
}

export default function ReaderPage() {
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const files = useAll("file");
  const books = useAll("book");
  const annotations = useAll("annotation");
  const file = files.find((item) => item.id === id);
  const book = books.find((item) => item.id === file?.book_id);

  const stage = useRef<HTMLDivElement>(null);
  const tap = useRef<(zone: "left" | "middle" | "right") => void>(undefined);
  const [engine, setEngine] = useState<Engine>();
  const [error, setError] = useState("");
  const [place, setPlace] = useState<Place>();
  const [menus, setMenus] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [selected, setSelected] = useState<Selected | null>(null);
  const [word, setWord] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [settings, setSettings] = useState(loadSettings);
  const [slider, setSlider] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const aloud = useReadAloud(engine);
  const known = Boolean(file);

  // Marks in this file, and imported quotes that haven't been placed in it yet.
  const marks = useMemo(
    () =>
      annotations.filter(
        (item) =>
          item.book_id === file?.book_id &&
          (item.file_id === id || (item.file_id === null && item.quote !== null)),
      ),
    [annotations, file?.book_id, id],
  );
  const bookmarks = marks.filter((mark) => mark.type === "bookmark");
  const here = bookmarks.find((mark) => mark.locator === place?.locator);

  // Open the book.
  useEffect(() => {
    if (!known || !stage.current) return;
    const container = stage.current;
    let closed = false;
    let opened: Engine | undefined;
    let openedAt: string | undefined; // where the book opened, until a page is turned
    let moved = false;
    let unsaved: Place | undefined;
    let timer: ReturnType<typeof setTimeout>;

    function save() {
      clearTimeout(timer);
      const current = get("file", id);
      if (!unsaved || !current) return;
      const { locator, percent } = unsaved;
      unsaved = undefined;
      put("file", id, percent === null ? { locator } : { locator, percent });
      if (percent !== null) logProgress(current.book_id, percent);
    }
    function onHide() {
      if (document.visibilityState === "hidden") save();
    }
    document.addEventListener("visibilitychange", onHide, { capture: true });

    let direction: Promise<void> = Promise.resolve();
    const turn = (forward: boolean) => {
      direction = direction.then(() => (forward ? opened?.next() : opened?.previous()));
    };
    const onKey = (event: KeyboardEvent) => {
      if ((event.target as Element | null)?.closest?.("input, textarea, select")) return;
      if (event.key === "ArrowRight" || event.key === "PageDown" || event.key === " ") turn(true);
      else if (event.key === "ArrowLeft" || event.key === "PageUp") turn(false);
      else if (event.key === "Escape") setMenus((shown) => !shown);
    };
    window.addEventListener("keydown", onKey);

    (async () => {
      // The other device may have read further. Give it a moment to say so.
      const [blob] = await Promise.all([
        openFile(id),
        Promise.race([syncNow(), new Promise((resolve) => setTimeout(resolve, 1500))]),
      ]);
      const data = await blob.arrayBuffer();
      const record = get("file", id);
      if (closed || !record) return;
      const start = params.get("at") ?? record.locator;
      const events = {
        onMove(next: Place) {
          setPlace(next);
          setSlider(null);
          // Opening a book isn't progress; turning a page is.
          openedAt ??= next.locator;
          moved ||= next.locator !== openedAt;
          if (!moved) return;
          unsaved = next;
          clearTimeout(timer);
          timer = setTimeout(save, 1500);
        },
        onSelect(next: Selected | null) {
          setSelected(next);
          if (!next) setWord(null);
        },
        onMark: (markId: string) => setEditing(markId),
        onTap(zone: "left" | "middle" | "right") {
          if (zone === "middle") setMenus((shown) => !shown);
          else turn(zone === "right");
        },
      };
      tap.current = events.onTap;
      const current = loadSettings();
      if (record.format === "epub") {
        const { openEpub } = await import("./epub.ts");
        opened = await openEpub(container, data, id, start, current, events);
      } else {
        const { openPdf } = await import("./pdf.ts");
        opened = await openPdf(container, data, start, current, events);
      }
      if (closed) opened.destroy();
      else setEngine(opened);
    })().catch((reason) => {
      if (!closed) setError(messageOf(reason));
    });

    return () => {
      closed = true;
      save();
      document.removeEventListener("visibilitychange", onHide, { capture: true });
      window.removeEventListener("keydown", onKey);
      opened?.destroy();
      container.replaceChildren();
      setEngine(undefined);
    };
    // `params` only matters when the book is first opened.
  }, [id, known]);

  // Keep the screen on while reading.
  useEffect(() => {
    let lock: WakeLockSentinel | undefined;
    const ask = () => {
      if (document.visibilityState !== "visible") return;
      navigator.wakeLock?.request("screen").then((granted) => (lock = granted), () => {});
    };
    ask();
    document.addEventListener("visibilitychange", ask);
    return () => {
      document.removeEventListener("visibilitychange", ask);
      void lock?.release();
    };
  }, []);

  useEffect(() => {
    engine?.setMarks(
      marks
        .filter((mark) => mark.type !== "bookmark")
        .map(({ id, locator, quote, color }) => ({
          id,
          locator,
          quote,
          color: color ?? COLORS[0]!.value,
        })),
    );
  }, [engine, marks]);

  // Look for imported highlights once per opening.
  const placed = useRef<Engine>(undefined);
  useEffect(() => {
    if (!engine || placed.current === engine) return;
    placed.current = engine;
    const quotes = new Map(
      marks.filter((mark) => !mark.locator && mark.quote).map((mark) => [mark.id, mark.quote!]),
    );
    if (!quotes.size) return;
    engine.locate(quotes).then(
      (found) => {
        for (const [markId, locator] of found) put("annotation", markId, { locator, file_id: id });
        if (found.size) setMessage(`Placed ${found.size} of ${quotes.size} imported highlights.`);
      },
      (reason) => console.error("Couldn't place imported highlights", reason),
    );
  }, [engine, marks, id]);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(""), 4000);
    return () => clearTimeout(timer);
  }, [message]);

  function changeSettings(next: Settings) {
    setSettings(next);
    localStorage.setItem("reader", JSON.stringify(next));
    void engine?.applySettings(next);
  }

  function pick(target: string) {
    void engine?.goTo(target);
    setPanel(null);
    setMenus(false);
  }

  function highlight(color: string, edit = false) {
    if (!selected || !file) return;
    const markId = addAnnotation({
      book_id: file.book_id,
      file_id: id,
      type: "highlight",
      quote: selected.quote,
      locator: selected.locator,
      chapter: place?.chapter ?? null,
      page: place?.page ?? null,
      percent: place?.percent ?? null,
      color,
    });
    engine?.clearSelection();
    setSelected(null);
    if (edit) setEditing(markId);
  }

  function toggleBookmark() {
    if (here) remove("annotation", here.id);
    else if (place && file) {
      addAnnotation({
        book_id: file.book_id,
        file_id: id,
        type: "bookmark",
        locator: place.locator,
        chapter: place.chapter,
        page: place.page,
        percent: place.percent,
      });
    }
  }

  const edited = marks.find((mark) => mark.id === editing);
  const percent = slider ?? place?.percent ?? file?.percent ?? 0;
  const colors = THEMES[settings.theme];
  const close = () => navigate(file ? `/books/${file.book_id}` : "/", { replace: true });
  const listed = marks
    .filter((mark) => mark.locator)
    .sort((a, b) => (a.percent ?? 0) - (b.percent ?? 0) || a.created_at.localeCompare(b.created_at));

  if (!file) {
    return (
      <div className="reader-message">
        <p>That file isn't in your library.</p>
        <button onClick={close}>Back</button>
      </div>
    );
  }

  return (
    <div
      className="reader"
      style={{
        background: colors.background,
        color: colors.text,
        // The menus follow the page, so night reading has no bright bars.
        colorScheme: settings.theme === "dark" ? "dark" : "light",
      }}
      onClick={(event) => {
        // The margins are outside the book's own frame, but tapping them counts too.
        if (event.target !== event.currentTarget && event.target !== stage.current) return;
        setSelected(null);
        tap.current?.(tapZone(event.clientX, event.currentTarget.clientWidth));
      }}
    >
      <div className="reader-stage" ref={stage} />
      {!engine && !error && <p className="reader-message">Opening…</p>}
      {error && (
        <div className="reader-message">
          <p className="error">{error}</p>
          <button onClick={close}>Back to the book</button>
        </div>
      )}
      {!menus && place && (
        <div className="reader-foot">
          <span>{place.chapter}</span>
          <span>{place.percent === null ? "" : `${Math.floor(place.percent)}%`}</span>
        </div>
      )}

      {(menus || error) && (
        <>
          <header className="reader-bar reader-top">
            <button className="icon-button" aria-label="Close book" onClick={close}>
              <Icon name="back" />
            </button>
            <strong className="reader-title">{book?.title}</strong>
            <button
              className="icon-button"
              aria-label={here ? "Remove bookmark" : "Bookmark this page"}
              aria-pressed={Boolean(here)}
              onClick={toggleBookmark}
            >
              <Icon name="bookmark" />
            </button>
          </header>
          <footer className="reader-bar reader-bottom">
            <label className="reader-slider">
              <span className="muted">{place?.chapter ?? "Position"}</span>
              <input
                type="range"
                min={0}
                max={100}
                step={0.1}
                value={percent}
                disabled={!place || place.percent === null}
                aria-label="Position in book"
                onChange={(event) => setSlider(Number(event.target.value))}
                onPointerUp={() => slider !== null && engine?.goToPercent(slider)}
                onKeyUp={() => slider !== null && engine?.goToPercent(slider)}
              />
              <span>
                {place?.percent === null ? "Measuring…" : `${percent.toFixed(1)}%`}
                {place?.page ? `, page ${place.page}` : ""}
              </span>
            </label>
            {percent >= 97 && book && book.status === "reading" && (
              <button
                className="primary"
                onClick={() => {
                  setStatus(book.id, "read");
                  close();
                }}
              >
                Mark as finished
              </button>
            )}
            <nav className="reader-tools">
              {(
                [
                  ["contents", "Contents", "list"],
                  ["search", "Search", "search"],
                  ["notes", "Notes", "note"],
                  ["settings", "Display", "text"],
                ] as const
              ).map(([name, label, icon]) => (
                <button
                  key={name}
                  className="tool"
                  onClick={() => setPanel(panel === name ? null : name)}
                >
                  <Icon name={icon} />
                  {label}
                </button>
              ))}
              {"speechSynthesis" in window && (
                <button className="tool" onClick={aloud.speaking ? aloud.stop : aloud.start}>
                  <Icon name="speaker" />
                  {aloud.speaking ? "Stop" : "Listen"}
                </button>
              )}
            </nav>
          </footer>
        </>
      )}

      {panel && engine && (
        <aside className="reader-panel" aria-label={panel}>
          <button className="icon-button panel-close" aria-label="Close panel" onClick={() => setPanel(null)}>
            <Icon name="close" />
          </button>
          {panel === "contents" && (
            <>
              <h2>Contents</h2>
              {engine.toc.length === 0 && <p>This book has no contents list.</p>}
              <ul className="panel-list">
                {engine.toc.map((item, index) => (
                  <li key={index} style={{ paddingLeft: `${item.depth}rem` }}>
                    <button
                      aria-current={item.label === place?.chapter}
                      onClick={() => pick(item.target)}
                    >
                      {item.label}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {panel === "search" && <SearchPanel engine={engine} onPick={pick} />}
          {panel === "settings" && (
            <SettingsPanel settings={settings} format={file.format} onChange={changeSettings} />
          )}
          {panel === "notes" && (
            <>
              <h2>Bookmarks and highlights</h2>
              {listed.length === 0 && <p>Select some text to highlight it.</p>}
              <ul className="panel-list">
                {listed.map((mark) => (
                  <li key={mark.id}>
                    <button onClick={() => pick(mark.locator!)}>
                      {mark.type === "bookmark" ? (
                        `Bookmark: ${mark.chapter ?? "page"} (${Math.floor(mark.percent ?? 0)}%)`
                      ) : (
                        <span className="clamp">
                          <mark style={{ background: `${mark.color ?? COLORS[0]!.value}66` }}>
                            {mark.quote}
                          </mark>
                        </span>
                      )}
                      {mark.note && <span className="muted">{mark.note}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </aside>
      )}

      {selected && !edited && (
        <div className="reader-sheet" role="dialog" aria-label="Selected text">
          {word && <Definition word={word} />}
          <div className="button-row">
            <Colors onPick={(color) => highlight(color)} />
            <button onClick={() => highlight(COLORS[0]!.value, true)}>Note</button>
            {!/\s/.test(selected.quote) && !word && (
              <button onClick={() => setWord(selected.quote)}>Define</button>
            )}
            <button
              onClick={() => {
                void navigator.clipboard.writeText(selected.quote).then(
                  () => setMessage("Copied"),
                  () => setMessage("Couldn't copy"),
                );
                engine?.clearSelection();
                setSelected(null);
              }}
            >
              Copy
            </button>
          </div>
        </div>
      )}
      {edited && <MarkEditor key={edited.id} mark={edited} onClose={() => setEditing(null)} />}
      {message && (
        <p className="toast reader-toast" role="status">
          {message}
        </p>
      )}
    </div>
  );
}
