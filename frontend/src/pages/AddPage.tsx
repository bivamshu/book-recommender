import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Cover } from "../components/Cover.tsx";
import { Problem } from "../components/Problem.tsx";
import { addBook, findOwned } from "../data/actions.ts";
import { remote, type LookupResult } from "../data/remote.ts";
import { put, useAll } from "../data/store.ts";
import { STATUS_LABELS, type Status } from "../data/types.ts";
import { useAction } from "../hooks.ts";

function Result({ result }: { result: LookupResult }) {
  const owned = findOwned(useAll("book"), result);

  function add(status: Status) {
    const id = addBook(result, status);
    // Nice to have, so a failure here isn't worth interrupting anyone.
    remote.description(result.openlibrary_key).then(
      ({ description }) => description && put("book", id, { description }),
      () => {},
    );
  }

  return (
    <li className="result">
      <Cover urls={[result.cover_url]} title={result.title} />
      <div>
        <strong>{result.title}</strong>
        <div className="muted">
          {[result.authors.join(", "), result.published_year].filter(Boolean).join(" · ")}
        </div>
        {owned ? (
          <Link to={`/books/${encodeURIComponent(owned.id)}`}>In your library</Link>
        ) : (
          <div className="button-row">
            {(["want", "reading", "read"] as const).map((status) => (
              <button key={status} onClick={() => add(status)}>
                {STATUS_LABELS[status]}
              </button>
            ))}
          </div>
        )}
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
    run(async () => setResults(await remote.lookup(query)));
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
      <Problem message={error} />
      {results?.length === 0 && <p>Nothing found. You can add it by hand below.</p>}
      <ul className="results">
        {results?.map((result) => <Result key={result.openlibrary_key} result={result} />)}
      </ul>
    </section>
  );
}

function Upload() {
  const navigate = useNavigate();
  const [done, setDone] = useState(0);
  const { busy, error, run } = useAction();

  function choose(files: File[]) {
    if (!files.length) return;
    run(async () => {
      let last = "";
      const failed: string[] = [];
      setDone(0);
      for (const file of files) {
        try {
          last = (await remote.upload(file)).book_id;
        } catch (reason) {
          failed.push(`${file.name}: ${(reason as Error).message}`);
        }
        setDone((count) => count + 1);
      }
      if (failed.length) throw new Error(failed.join("\n"));
      navigate(files.length === 1 ? `/books/${encodeURIComponent(last)}` : "/library");
    });
  }

  return (
    <section>
      <h2>Add an EPUB or PDF</h2>
      <p>You can choose several at once. Titles, authors and covers come from the files.</p>
      <input
        type="file"
        multiple
        accept=".epub,.pdf,application/epub+zip,application/pdf"
        aria-label="EPUB or PDF files"
        disabled={busy}
        onChange={(event) => {
          choose([...(event.target.files ?? [])]);
          event.target.value = "";
        }}
      />
      {busy && <p role="status">Adding… {done} done</p>}
      <Problem message={error} />
    </section>
  );
}

function ManualAdd() {
  const navigate = useNavigate();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const authors = String(form.get("authors")).split(",");
    const id = addBook({
      title: String(form.get("title")).trim(),
      authors: authors.map((name) => name.trim()).filter(Boolean),
      pages: Number(form.get("pages")) || null,
    });
    navigate(`/books/${id}`);
  }

  return (
    <section>
      <h2>Add by hand</h2>
      <form className="stack" onSubmit={submit}>
        <label>
          Title <input name="title" required pattern=".*\S.*" />
        </label>
        <label>
          Authors, separated by commas <input name="authors" />
        </label>
        <label>
          Pages <input name="pages" type="number" min={1} />
        </label>
        <button className="primary">Add book</button>
      </form>
    </section>
  );
}

export function AddPage() {
  return (
    <>
      <h1>Add books</h1>
      <Search />
      <Upload />
      <ManualAdd />
      <section>
        <h2>Moving from another app?</h2>
        <p>
          <Link to="/settings">Import from Goodreads or Moon+ Reader</Link> in Settings.
        </p>
      </section>
    </>
  );
}
