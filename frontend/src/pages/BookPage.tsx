import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, STATUS_LABELS, type Book, type BookInput, type Read, type Status } from "../api";
import { Cover } from "../components/Cover";
import { RatingSelect } from "../components/Stars";
import { useAction, useLoad } from "../hooks";

type Section = { book: Book; onChange: (book: Book) => void };

const splitList = (value: FormDataEntryValue | null) =>
  String(value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

function Progress({ book, onChange }: Section) {
  const { busy, error, run } = useAction();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const page = Number(new FormData(event.currentTarget).get("page"));
    run(async () => onChange(await api.logProgress(book.id, page)));
  }

  return (
    <section>
      <h2>Progress</h2>
      {book.pages && (
        <progress value={book.current_page} max={book.pages} aria-label="Reading progress" />
      )}
      <form className="inline-form" onSubmit={submit}>
        <label>
          Page{" "}
          <input
            key={book.current_page}
            name="page"
            type="number"
            min={0}
            max={book.pages ?? undefined}
            required
            defaultValue={book.current_page}
          />
          {book.pages && ` of ${book.pages}`}
        </label>
        <button disabled={busy}>Update</button>
      </form>
      {error && <p className="error">{error}</p>}
    </section>
  );
}

function Review({ book, onChange }: Section) {
  const [text, setText] = useState(book.review ?? "");
  const { busy, error, run } = useAction();
  const saved = text === (book.review ?? "");

  return (
    <section>
      <h2>Review</h2>
      <textarea
        aria-label="Review"
        rows={7}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <button
        disabled={busy || saved}
        onClick={() =>
          run(async () => {
            onChange(await api.updateBook(book.id, { review: text || null }));
          })
        }
      >
        {saved ? "Saved" : "Save review"}
      </button>
      {error && <p className="error">{error}</p>}
    </section>
  );
}

function ReadRow({ book, read, onChange }: Section & { read: Read }) {
  const { busy, error, run } = useAction();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    run(async () =>
      onChange(
        await api.updateRead(book.id, read.id, {
          started_on: String(form.get("started")) || null,
          finished_on: String(form.get("finished")) || null,
          abandoned: read.abandoned,
        }),
      ),
    );
  }

  return (
    <li>
      <form
        className="inline-form"
        key={`${read.started_on} ${read.finished_on}`}
        onSubmit={submit}
      >
        <label>
          Started <input type="date" name="started" defaultValue={read.started_on ?? ""} />
        </label>
        <label>
          {read.abandoned ? "Stopped" : "Finished"}{" "}
          <input type="date" name="finished" defaultValue={read.finished_on ?? ""} />
        </label>
        <button disabled={busy}>Save dates</button>
        <button
          type="button"
          disabled={busy}
          onClick={() => run(async () => onChange(await api.deleteRead(book.id, read.id)))}
        >
          Remove
        </button>
      </form>
      {error && <p className="error">{error}</p>}
    </li>
  );
}

function Reads({ book, onChange }: Section) {
  const { busy, error, run } = useAction();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const finished_on = String(new FormData(form).get("finished"));
    run(async () => {
      onChange(await api.addRead(book.id, { started_on: null, finished_on, abandoned: false }));
      form.reset();
    });
  }

  return (
    <section>
      <h2>Reading dates</h2>
      <ul className="plain-list">
        {book.reads.map((read) => (
          <ReadRow key={read.id} book={book} read={read} onChange={onChange} />
        ))}
      </ul>
      <form className="inline-form" onSubmit={submit}>
        <label>
          Add a past read, finished <input type="date" name="finished" required />
        </label>
        <button disabled={busy}>Add</button>
      </form>
      {error && <p className="error">{error}</p>}
    </section>
  );
}

function Notes({ book }: { book: Book }) {
  const { data: notes, setData, error } = useLoad(() => api.annotations(book.id), String(book.id));
  const action = useAction();
  const reload = async () => setData(await api.annotations(book.id));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const page = String(values.get("page"));
    action.run(async () => {
      await api.addAnnotation(book.id, {
        quote: String(values.get("quote")).trim() || undefined,
        note: String(values.get("note")).trim() || undefined,
        page: page ? Number(page) : undefined,
      });
      form.reset();
      await reload();
    });
  }

  return (
    <section>
      <h2>Highlights and notes</h2>
      <ul className="plain-list">
        {notes?.map((item) => (
          <li key={item.id} className="annotation">
            {item.quote && (
              <blockquote>
                <mark>{item.quote}</mark>
              </blockquote>
            )}
            {item.note && <p>{item.note}</p>}
            <div className="annotation-foot">
              <span className="muted">
                {[item.chapter, item.page !== null && `Page ${item.page}`]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              <button
                disabled={action.busy}
                onClick={() => {
                  if (!confirm("Delete this note?")) return;
                  action.run(async () => {
                    await api.deleteAnnotation(item.id);
                    await reload();
                  });
                }}
              >
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>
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
        <button disabled={action.busy}>Add note</button>
      </form>
      {(error || action.error) && <p className="error">{error || action.error}</p>}
    </section>
  );
}

function Details({ book, onChange }: Section) {
  const { busy, error, run } = useAction();
  const navigate = useNavigate();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name)).trim() || null;
    const changes: BookInput = {
      title: text("title") ?? "",
      authors: splitList(form.get("authors")),
      tags: splitList(form.get("tags")),
      series: text("series"),
      series_position: text("series_position"),
      pages: Number(form.get("pages")) || null,
      published_year: Number(form.get("published_year")) || null,
      isbn13: text("isbn13"),
      cover_url: text("cover_url"),
    };
    run(async () => onChange(await api.updateBook(book.id, changes)));
  }

  function remove() {
    if (!confirm(`Delete "${book.title}" with its review, dates and notes?`)) return;
    run(async () => {
      await api.deleteBook(book.id);
      navigate("/");
    });
  }

  const field = (label: string, name: keyof Book, value: string | number | null, type = "text") => (
    <label>
      {label} <input name={name} type={type} defaultValue={value ?? ""} />
    </label>
  );

  return (
    <details>
      <summary>Edit details</summary>
      <form className="stack" onSubmit={submit}>
        {field("Title", "title", book.title)}
        {field("Authors, separated by commas", "authors", book.authors.join(", "))}
        {field("Tags, separated by commas", "tags", book.tags.join(", "))}
        {field("Series", "series", book.series)}
        {field("Number in series", "series_position", book.series_position)}
        {field("Pages", "pages", book.pages, "number")}
        {field("First published", "published_year", book.published_year, "number")}
        {field("ISBN-13", "isbn13", book.isbn13)}
        {field("Cover image address", "cover_url", book.cover_url, "url")}
        <div className="button-row">
          <button className="primary" disabled={busy}>
            Save details
          </button>
          <button type="button" className="danger" disabled={busy} onClick={remove}>
            Delete book
          </button>
        </div>
      </form>
      {error && <p className="error">{error}</p>}
    </details>
  );
}

export function BookPage() {
  const id = Number(useParams().id);
  const { data: book, setData: onChange, error } = useLoad(() => api.book(id), String(id));
  const action = useAction();

  if (error) return <p className="error">{error}</p>;
  if (!book || book.id !== id) return <p>Loading…</p>;

  const update = (changes: BookInput) =>
    action.run(async () => onChange(await api.updateBook(id, changes)));

  return (
    <article className="book-page" key={id}>
      <aside>
        <Cover url={book.cover_url} title={book.title} />
        <label>
          Shelf
          <select
            value={book.status}
            disabled={action.busy}
            onChange={(event) => update({ status: event.target.value as Status })}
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
          <RatingSelect
            value={book.rating}
            disabled={action.busy}
            onChange={(rating) => update({ rating })}
          />
        </label>
        {action.error && <p className="error">{action.error}</p>}
      </aside>
      <div>
        <h1>{book.title}</h1>
        <p>
          {book.authors.join(", ")}
          {book.series && (
            <span className="muted">
              {" "}
              · {book.series}
              {book.series_position && ` #${book.series_position}`}
            </span>
          )}
        </p>
        {book.tags.length > 0 && (
          <p className="tags">
            {book.tags.map((tag) => (
              <Link key={tag} to={`/?${new URLSearchParams({ tag })}`}>
                {tag}
              </Link>
            ))}
          </p>
        )}
        {book.status === "reading" && <Progress book={book} onChange={onChange} />}
        <Review book={book} onChange={onChange} />
        <Notes book={book} />
        <Reads book={book} onChange={onChange} />
        {book.private_notes && (
          <section>
            <h2>Private notes</h2>
            <p className="prewrap">{book.private_notes}</p>
          </section>
        )}
        <Details book={book} onChange={onChange} />
      </div>
    </article>
  );
}
