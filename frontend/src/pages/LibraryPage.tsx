import { useDeferredValue, useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { BookCard } from "../components/BookCard.tsx";
import { useAll } from "../data/store.ts";
import { STATUS_LABELS, type Book, type WithId } from "../data/types.ts";

const SHELVES: [string, string][] = [["", "All"], ...Object.entries(STATUS_LABELS)];

const SORTS: Record<string, [string, (a: WithId<Book>, b: WithId<Book>) => number]> = {
  added: ["Recently added", (a, b) => b.added_at.localeCompare(a.added_at)],
  title: ["Title", (a, b) => a.title.localeCompare(b.title)],
  author: ["Author", (a, b) => (a.authors[0] ?? "~").localeCompare(b.authors[0] ?? "~")],
  series: [
    "Series",
    (a, b) =>
      (a.series ?? "\uffff").localeCompare(b.series ?? "\uffff") ||
      Number.parseFloat(a.series_position ?? "0") - Number.parseFloat(b.series_position ?? "0"),
  ],
  rating: ["Highest rated", (a, b) => (b.rating ?? 0) - (a.rating ?? 0)],
};

const plain = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function LibraryPage() {
  // Filters live in the URL, so Back and bookmarks work.
  const [params, setParams] = useSearchParams();
  const status = params.get("status") ?? "";
  const tag = params.get("tag") ?? "";
  const q = params.get("q") ?? "";
  const sort = params.get("sort") ?? "added";
  const books = useAll("book");
  const query = useDeferredValue(q);

  const tags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const name of books.flatMap((book) => book.tags)) {
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return [...counts].sort(([a], [b]) => a.localeCompare(b));
  }, [books]);

  const shown = useMemo(() => {
    const words = plain(query).split(/\s+/).filter(Boolean);
    return books
      .filter((book) => {
        if (status && book.status !== status) return false;
        if (tag && !book.tags.includes(tag)) return false;
        const text = plain([book.title, book.series ?? "", ...book.authors].join(" "));
        return words.every((word) => text.includes(word));
      })
      .sort((SORTS[sort] ?? SORTS.added!)[1]);
  }, [books, status, tag, query, sort]);

  function setFilter(name: string, value: string) {
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (value) next.set(name, value);
        else next.delete(name);
        return next;
      },
      { replace: name === "q" },
    );
  }

  return (
    <>
      <div className="page-head">
        <h1>Library</h1>
        <Link className="button primary" to="/add">
          Add books
        </Link>
      </div>
      <div className="shelf-tabs" role="group" aria-label="Shelf">
        {SHELVES.map(([value, label]) => (
          <button
            key={value}
            aria-pressed={status === value}
            onClick={() => setFilter("status", value)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="filters">
        <input
          type="search"
          aria-label="Search your library"
          placeholder="Title, author or series"
          value={q}
          onChange={(event) => setFilter("q", event.target.value)}
        />
        <select
          aria-label="Tag"
          value={tag}
          onChange={(event) => setFilter("tag", event.target.value)}
        >
          <option value="">Any tag</option>
          {tags.map(([name, count]) => (
            <option key={name} value={name}>
              {name} ({count})
            </option>
          ))}
        </select>
        <select
          aria-label="Sort by"
          value={sort}
          onChange={(event) => setFilter("sort", event.target.value)}
        >
          {Object.entries(SORTS).map(([value, [label]]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {books.length === 0 && <p>Your library is empty.</p>}
      {books.length > 0 && shown.length === 0 && <p>No books match these filters.</p>}
      <div className="book-grid">
        {shown.map((book) => (
          <BookCard key={book.id} book={book} />
        ))}
      </div>
    </>
  );
}
