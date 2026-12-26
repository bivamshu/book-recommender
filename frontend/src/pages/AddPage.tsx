import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, STATUS_LABELS, type ImportReport, type LookupResult, type Status } from "../api";
import { Cover } from "../components/Cover";
import { useAction } from "../hooks";

function Result({ result }: { result: LookupResult }) {
  const [bookId, setBookId] = useState(result.book_id);
  const { busy, error, run } = useAction();

  const add = (status: Status) =>
    run(async () => {
      const { book_id: _, ...details } = result;
      setBookId((await api.createBook({ ...details, status })).id);
    });

  return (
    <li className="result">
      <Cover url={result.cover_url} title={result.title} />
      <div>
        <strong>{result.title}</strong>
        <div className="muted">
          {[result.authors.join(", "), result.published_year].filter(Boolean).join(" · ")}
        </div>
        {bookId ? (
          <Link to={`/books/${bookId}`}>In your library</Link>
        ) : (
          <div className="button-row">
            {(["want", "reading", "read"] as const).map((status) => (
              <button key={status} disabled={busy} onClick={() => add(status)}>
                {STATUS_LABELS[status]}
              </button>
            ))}
          </div>
        )}
        {error && <p className="error">{error}</p>}
      </div>
    </li>
  );
}

function Search() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<LookupResult[]>();
  const { busy, error, run } = useAction();

  function submit(event: FormEvent) {
    event.preventDefault();
    run(async () => setResults(await api.lookup(query)));
  }

  return (
    <section>
      <h2>Search Open Library</h2>
      <form className="inline-form" onSubmit={submit}>
        <input
          type="search"
          aria-label="Title, author or ISBN"
          placeholder="Title, author or ISBN"
          required
          minLength={2}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <button className="primary" disabled={busy}>
          {busy ? "Searching…" : "Search"}
        </button>
      </form>
      {error && <p className="error">{error}</p>}
      {results?.length === 0 && <p>Nothing found. You can add it by hand below.</p>}
      <ul className="results">
        {results?.map((result) => <Result key={result.openlibrary_key} result={result} />)}
      </ul>
    </section>
  );
}

function ManualAdd() {
  const navigate = useNavigate();
  const { busy, error, run } = useAction();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const authors = String(form.get("authors")).split(",");
    run(async () => {
      const book = await api.createBook({
        title: String(form.get("title")),
        authors: authors.map((name) => name.trim()).filter(Boolean),
        pages: Number(form.get("pages")) || null,
      });
      navigate(`/books/${book.id}`);
    });
  }

  return (
    <section>
      <h2>Add by hand</h2>
      <form className="stack" onSubmit={submit}>
        <label>
          Title <input name="title" required />
        </label>
        <label>
          Authors, separated by commas <input name="authors" />
        </label>
        <label>
          Pages <input name="pages" type="number" min={1} />
        </label>
        <button className="primary" disabled={busy}>
          Add book
        </button>
      </form>
      {error && <p className="error">{error}</p>}
    </section>
  );
}

function GoodreadsImport() {
  const [report, setReport] = useState<ImportReport>();
  const { busy, error, run } = useAction();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const file = new FormData(event.currentTarget).get("file") as File;
    run(async () => setReport(await api.importGoodreads(file)));
  }

  return (
    <section>
      <h2>Import from Goodreads</h2>
      <p>
        On the Goodreads website, open My Books, then Import and export, and export your library.
        Importing again later is safe: it adds new books and never overwrites your edits.
      </p>
      <form className="inline-form" onSubmit={submit}>
        <input type="file" name="file" accept=".csv" required aria-label="Goodreads CSV file" />
        <button className="primary" disabled={busy}>
          {busy ? "Importing…" : "Import"}
        </button>
      </form>
      {error && <p className="error">{error}</p>}
      {report && (
        <div role="status">
          <p>
            {report.added} added, {report.updated} filled in, {report.unchanged} already up to date.
          </p>
          {report.skipped.length > 0 && (
            <>
              <p>{report.skipped.length} skipped:</p>
              <ul>
                {report.skipped.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </section>
  );
}

export function AddPage() {
  return (
    <>
      <h1>Add books</h1>
      <Search />
      <ManualAdd />
      <GoodreadsImport />
    </>
  );
}
