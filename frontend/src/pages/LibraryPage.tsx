import { useDeferredValue } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, STATUS_LABELS, type Book, type Status } from "../api";
import { Cover } from "../components/Cover";
import { starText } from "../components/Stars";
import { useLoad } from "../hooks";

const SHELVES: [string, string][] = [["", "All"], ...Object.entries(STATUS_LABELS)];

function BookCard({ book }: { book: Book }) {
  const showProgress = book.status === "reading" && book.pages;
  return (
    <Link className="book-card" to={`/books/${book.id}`}>
      <Cover url={book.cover_url} title={book.title} />
      <span className="book-title">{book.title}</span>
      <span className="muted">{book.authors[0]}</span>
      {showProgress ? (
        <progress value={book.current_page} max={book.pages!} aria-label="Reading progress" />
      ) : (
        book.rating && <span className="stars">{starText(book.rating)}</span>
      )}
    </Link>
  );
}

export function LibraryPage() {
  // Filters live in the URL, so Back and bookmarks work.
  const [params, setParams] = useSearchParams();
  const filters = {
    status: params.get("status") ?? "",
    tag: params.get("tag") ?? "",
    q: params.get("q") ?? "",
    sort: params.get("sort") ?? "added",
  };
  const query = useDeferredValue(JSON.stringify(filters));
  const { data: books, error } = useLoad(() => api.books(JSON.parse(query)), query);
  const { data: tags } = useLoad(api.tags, "");

  function setFilter(name: keyof typeof filters, value: string) {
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

  const filtered = filters.status || filters.tag || filters.q;

  return (
    <>
      <h1>Library</h1>
      <div className="shelf-tabs" role="group" aria-label="Shelf">
        {SHELVES.map(([value, label]) => (
          <button
            key={value}
            aria-pressed={filters.status === value}
            onClick={() => setFilter("status", value as Status)}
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
          value={filters.q}
          onChange={(event) => setFilter("q", event.target.value)}
        />
        <select
          aria-label="Tag"
          value={filters.tag}
          onChange={(event) => setFilter("tag", event.target.value)}
        >
          <option value="">Any tag</option>
          {tags?.map((tag) => (
            <option key={tag.name} value={tag.name}>
              {tag.name} ({tag.books})
            </option>
          ))}
        </select>
        <select
          aria-label="Sort by"
          value={filters.sort}
          onChange={(event) => setFilter("sort", event.target.value)}
        >
          <option value="added">Recently added</option>
          <option value="title">Title</option>
          <option value="rating">Highest rated</option>
        </select>
      </div>
      {error && <p className="error">{error}</p>}
      {books?.length === 0 &&
        (filtered ? (
          <p>No books match these filters.</p>
        ) : (
          <p>
            Your library is empty. <Link to="/add">Add a book or import from Goodreads</Link>.
          </p>
        ))}
      <div className="book-grid">
        {books?.map((book) => (
          <BookCard key={book.id} book={book} />
        ))}
      </div>
    </>
  );
}
