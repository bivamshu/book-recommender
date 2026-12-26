import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { BookCover } from "../components/Cover.tsx";
import { NoteItem } from "../components/NoteItem.tsx";
import { Problem } from "../components/Problem.tsx";
import { RatingSelect } from "../components/Stars.tsx";
import { SuggestionCard } from "../components/SuggestionCard.tsx";
import { addAnnotation, deleteBook, logProgress, setStatus } from "../data/actions.ts";
import { dropFile, keptFiles, openFile, remote } from "../data/remote.ts";
import { pageOf, sortReads } from "../data/rules.ts";
import { put, remove, useAll } from "../data/store.ts";
import { useSyncState } from "../data/sync.ts";
import {
  DEFAULTS,
  STATUS_LABELS,
  type Book,
  type BookFile,
  type Read,
  type Status,
  type WithId,
} from "../data/types.ts";
import { useAction, useLoad } from "../hooks.ts";

type Props = { book: WithId<Book> };

const splitList = (value: FormDataEntryValue | null) => [
  ...new Set(
    String(value ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean),
  ),
];

function FileRow({ file, kept, onChange }: {
  file: WithId<BookFile>;
  kept: boolean;
  onChange: () => Promise<void>;
}) {
  const { busy, error, run } = useAction();
  return (
    <li>
      <div className="button-row">
        <Link className="button primary" to={`/read/${file.id}`}>
          {file.locator ? "Continue reading" : "Read"}
        </Link>
        <span className="muted">
          {file.format.toUpperCase()}, {(file.size / 1_000_000).toFixed(1)} MB
        </span>
        <button
          className="link"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await (kept ? dropFile(file.id) : openFile(file.id));
              await onChange();
            })
          }
        >
          {busy ? "Downloading…" : kept ? "Remove from this device" : "Keep on this device"}
        </button>
        <button
          className="link danger"
          onClick={() => {
            if (confirm(`Remove ${file.name} from your library? Your notes will stay.`)) {
              remove("file", file.id);
              void dropFile(file.id);
            }
          }}
        >
          Delete file
        </button>
      </div>
      <Problem message={error} />
    </li>
  );
}

function Files({ book }: Props) {
  const files = useAll("file").filter((file) => file.book_id === book.id);
  const kept = useLoad(keptFiles, files.map((file) => file.id).join());
  const { busy, error, run } = useAction();
  const refresh = async () => kept.setData(await keptFiles());

  return (
    <div>
      <ul className="plain-list">
        {files.map((file) => (
          <FileRow
            key={file.id}
            file={file}
            kept={kept.data?.includes(file.id) ?? false}
            onChange={refresh}
          />
        ))}
      </ul>
      <label className={files.length ? "link file-pick" : "button file-pick"}>
        {busy ? "Adding…" : files.length ? "Add another file" : "Add an EPUB or PDF to read"}
        <input
          type="file"
          accept=".epub,.pdf,application/epub+zip,application/pdf"
          disabled={busy}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) run(async () => void (await remote.upload(file, book.id)));
            event.target.value = "";
          }}
        />
      </label>
      <Problem message={error} />
    </div>
  );
}

function Progress({ book }: Props) {
  const page = pageOf(book);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = Number(new FormData(event.currentTarget).get("at"));
    logProgress(book.id, book.pages ? (value / book.pages) * 100 : value);
  }
  return (
    <section>
      <h2>Progress: {Math.floor(book.progress)}%</h2>
      <progress value={book.progress} max={100} aria-label="Reading progress" />
      <form className="inline-form" key={book.progress} onSubmit={submit}>
        <label>
          {book.pages ? "Page " : "Percent "}
          <input
            name="at"
            type="number"
            min={0}
            max={book.pages ?? 100}
            required
            defaultValue={page ?? Math.floor(book.progress)}
          />
          {book.pages && ` of ${book.pages}`}
        </label>
        <button>Update</button>
      </form>
    </section>
  );
}

function Review({ book }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? book.review ?? "";
  const saved = text === (book.review ?? "");
  return (
    <section>
      <h2>Review</h2>
      <textarea
        aria-label="Review"
        rows={6}
        value={text}
        onChange={(event) => setDraft(event.target.value)}
        // Leaving the box saves it, so a review can't be lost by moving on.
        onBlur={() => {
          if (!saved) put("book", book.id, { review: text || null });
          setDraft(null);
        }}
      />
      <span className="muted">{saved ? (book.review ? "Saved" : "") : "Not saved yet"}</span>
    </section>
  );
}

function ReadRow({ read }: { read: WithId<Read> }) {
  const [error, setError] = useState("");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const started_on = String(form.get("started")) || null;
    const finished_on = String(form.get("finished")) || null;
    if (started_on && finished_on && finished_on < started_on) {
      setError("The end date is before the start date.");
      return;
    }
    setError("");
    put("read", read.id, { started_on, finished_on });
  }
  return (
    <li>
      <form className="inline-form" key={`${read.started_on} ${read.finished_on}`} onSubmit={submit}>
        <label>
          Started <input type="date" name="started" defaultValue={read.started_on ?? ""} />
        </label>
        <label>
          {read.abandoned ? "Stopped" : "Finished"}{" "}
          <input type="date" name="finished" defaultValue={read.finished_on ?? ""} />
        </label>
        <button>Save dates</button>
        <button type="button" className="link danger" onClick={() => remove("read", read.id)}>
          Remove
        </button>
      </form>
      <Problem message={error} />
    </li>
  );
}

function Reads({ book }: Props) {
  const reads = sortReads(useAll("read").filter((read) => read.book_id === book.id));
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const finished_on = String(new FormData(form).get("finished"));
    put("read", crypto.randomUUID(), { ...DEFAULTS.read, book_id: book.id, finished_on });
    form.reset();
  }
  return (
    <section>
      <h2>Reading dates</h2>
      <ul className="plain-list">
        {reads.map((read) => (
          <ReadRow key={read.id} read={read} />
        ))}
      </ul>
      <form className="inline-form" onSubmit={submit}>
        <label>
          Add a past read, finished <input type="date" name="finished" required />
        </label>
        <button>Add</button>
      </form>
    </section>
  );
}

function Notes({ book }: Props) {
  const notes = useAll("annotation")
    .filter((item) => item.book_id === book.id && item.type !== "bookmark")
    .sort(
      (a, b) =>
        (a.percent ?? a.page ?? Infinity) - (b.percent ?? b.page ?? Infinity) ||
        a.created_at.localeCompare(b.created_at),
    );
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const quote = String(values.get("quote")).trim() || null;
    const note = String(values.get("note")).trim() || null;
    const page = Number(values.get("page")) || null;
    if (!quote && !note) return;
    addAnnotation({ book_id: book.id, type: quote ? "highlight" : "note", quote, note, page });
    form.reset();
  }
  return (
    <section>
      <h2>Highlights and notes</h2>
      <ul className="plain-list">
        {notes.map((item) => (
          <NoteItem key={item.id} item={item} />
        ))}
      </ul>
      <details>
        <summary>Add a note by hand</summary>
        <form className="stack" onSubmit={submit}>
          <label>
            Quote <textarea name="quote" rows={2} />
          </label>
          <label>
            Your note <textarea name="note" rows={2} />
          </label>
          <label>
            Page <input name="page" type="number" min={0} />
          </label>
          <button>Add note</button>
        </form>
      </details>
    </section>
  );
}

function Details({ book }: Props) {
  const navigate = useNavigate();
  const [message, setMessage] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name)).trim() || null;
    const next: Partial<Book> = {
      title: text("title") ?? book.title,
      authors: splitList(form.get("authors")),
      tags: splitList(form.get("tags")).map((tag) => tag.toLowerCase()),
      series: text("series"),
      series_position: text("series_position"),
      pages: Number(form.get("pages")) || null,
      published_year: Number(form.get("published_year")) || null,
      isbn13: text("isbn13"),
      cover_url: text("cover_url"),
      description: text("description"),
      private_notes: text("private_notes"),
    };
    // Send only what changed, so an edit on the other device to the rest survives.
    const changed = Object.fromEntries(
      Object.entries(next).filter(
        ([name, value]) => JSON.stringify(value) !== JSON.stringify(book[name as keyof Book]),
      ),
    );
    if (Object.keys(changed).length) put("book", book.id, changed);
    setMessage("Saved");
  }

  const field = (label: string, name: keyof Book, value: string | number | null, type = "text") => (
    <label>
      {label} <input name={name} type={type} defaultValue={value ?? ""} />
    </label>
  );

  return (
    <details>
      <summary>Edit details</summary>
      <form className="stack" onSubmit={submit} onChange={() => setMessage("")}>
        {field("Title", "title", book.title)}
        {field("Authors, separated by commas", "authors", book.authors.join(", "))}
        {field("Tags, separated by commas", "tags", book.tags.join(", "))}
        {field("Series", "series", book.series)}
        {field("Number in series", "series_position", book.series_position)}
        {field("Pages", "pages", book.pages, "number")}
        {field("First published", "published_year", book.published_year, "number")}
        {field("ISBN-13", "isbn13", book.isbn13)}
        {field("Cover image address", "cover_url", book.cover_url)}
        <label>
          Description
          <textarea name="description" rows={4} defaultValue={book.description ?? ""} />
        </label>
        <label>
          Private notes
          <textarea name="private_notes" rows={3} defaultValue={book.private_notes ?? ""} />
        </label>
        <div className="button-row">
          <button className="primary">Save details</button>
          <button
            type="button"
            className="danger"
            onClick={() => {
              if (!confirm(`Delete "${book.title}" with its review, dates and notes?`)) return;
              deleteBook(book.id);
              navigate("/library");
            }}
          >
            Delete book
          </button>
          <span role="status">{message}</span>
        </div>
      </form>
    </details>
  );
}

function Similar({ book }: Props) {
  // The computer may only learn about a new book at the next sync, so ask again after it.
  const sent = useSyncState().waiting === 0;
  const { data } = useLoad(() => remote.similar(book.id), `${book.id} ${sent}`);
  if (!data?.items.length) return null;
  return (
    <section>
      <h2>Similar books</h2>
      <div className="book-row">
        {data.items.map((item) => (
          <SuggestionCard key={item.goodreads_id} item={item} />
        ))}
      </div>
    </section>
  );
}

export function BookPage() {
  const { id = "" } = useParams();
  const books = useAll("book");
  const book = books.find((item) => item.id === id);
  if (!book) return <p>That book isn't in your library.</p>;

  const series = book.series
    ? books
        .filter((item) => item.series === book.series && item.id !== book.id)
        .sort((a, b) => Number.parseFloat(a.series_position ?? "0") - Number.parseFloat(b.series_position ?? "0"))
    : [];

  return (
    <article className="book-page" key={id}>
      <aside>
        <BookCover book={book} />
        <div className="book-controls">
          <label>
            Shelf
            <select
              value={book.status}
              onChange={(event) => setStatus(id, event.target.value as Status)}
            >
              {Object.entries(STATUS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Rating
            <RatingSelect value={book.rating} onChange={(rating) => put("book", id, { rating })} />
          </label>
        </div>
      </aside>
      <div>
        <h1>{book.title}</h1>
        <p>
          {book.authors.map((name, index) => (
            <span key={name}>
              {index > 0 && ", "}
              <Link to={`/library?${new URLSearchParams({ q: name })}`}>{name}</Link>
            </span>
          ))}
          <span className="muted">
            {book.series &&
              ` · ${book.series}${book.series_position ? ` #${book.series_position}` : ""}`}
            {book.published_year && ` · ${book.published_year}`}
            {book.pages && ` · ${book.pages} pages`}
          </span>
        </p>
        {book.tags.length > 0 && (
          <p className="tags">
            {book.tags.map((tag) => (
              <Link key={tag} to={`/library?${new URLSearchParams({ tag })}`}>
                {tag}
              </Link>
            ))}
          </p>
        )}
        <Files book={book} />
        {book.description && (
          <details className="description">
            <summary>About this book</summary>
            <p className="prewrap">{book.description}</p>
          </details>
        )}
        {book.status === "reading" && <Progress book={book} />}
        <Review book={book} />
        <Notes book={book} />
        <Reads book={book} />
        {series.length > 0 && (
          <section>
            <h2>Also in {book.series}</h2>
            <ul>
              {series.map((item) => (
                <li key={item.id}>
                  <Link to={`/books/${encodeURIComponent(item.id)}`}>{item.title}</Link>
                  {item.series_position && ` #${item.series_position}`}
                </li>
              ))}
            </ul>
          </section>
        )}
        <Details book={book} />
        <Similar book={book} />
      </div>
    </article>
  );
}
