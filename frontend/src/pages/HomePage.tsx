import { Link } from "react-router-dom";
import { BookCard } from "../components/BookCard.tsx";
import { BookCover } from "../components/Cover.tsx";
import { SuggestionCard } from "../components/SuggestionCard.tsx";
import { remote } from "../data/remote.ts";
import { yearStats } from "../data/stats.ts";
import { useAll } from "../data/store.ts";
import { useLoad } from "../hooks.ts";

function Suggestions() {
  const { data } = useLoad(remote.recommendations, "");
  const dismissed = new Set(useAll("dismissal").map((item) => item.id));
  const items = data?.items.filter((item) => !dismissed.has(String(item.goodreads_id))).slice(0, 5);
  if (!items?.length) return null;
  return (
    <section>
      <h2>
        {data!.basis === "personal" ? "You might like" : "Popular books"}{" "}
        <Link to="/discover">See more</Link>
      </h2>
      <div className="book-row">
        {items.map((item) => (
          <SuggestionCard key={item.goodreads_id} item={item} />
        ))}
      </div>
    </section>
  );
}

export function HomePage() {
  const books = useAll("book");
  const files = useAll("file");
  const reads = useAll("read");
  const sessions = useAll("session");
  const goals = useAll("goal");
  const year = new Date().getFullYear();
  const target = goals.find((goal) => goal.id === String(year))?.target;
  const finished = yearStats(books, reads, year).finished;

  const lastRead = new Map<string, string>();
  for (const { book_id, day } of sessions) {
    if (day && day > (lastRead.get(book_id) ?? "")) lastRead.set(book_id, day);
  }
  const reading = books
    .filter((book) => book.status === "reading")
    .sort((a, b) => (lastRead.get(b.id) ?? "").localeCompare(lastRead.get(a.id) ?? ""));
  const next = books
    .filter((book) => book.status === "want")
    .sort((a, b) => b.added_at.localeCompare(a.added_at))
    .slice(0, 6);

  if (!books.length) {
    return (
      <>
        <h1>Welcome</h1>
        <p>Your library is empty. Start with whichever suits you:</p>
        <ul className="start-list">
          <li>
            <Link to="/add">Add an EPUB or PDF, or search for a book</Link>
          </li>
          <li>
            <Link to="/settings">Import from Goodreads or Moon+ Reader</Link>
          </li>
        </ul>
      </>
    );
  }

  return (
    <>
      <h1>Reading now</h1>
      {reading.length === 0 && <p>Nothing yet. Pick something from your library.</p>}
      <div className="now-list">
        {reading.map((book) => {
          const file = files.find((item) => item.book_id === book.id);
          const page = `/books/${encodeURIComponent(book.id)}`;
          return (
            <article key={book.id} className="now">
              <Link to={page} aria-label={book.title}>
                <BookCover book={book} />
              </Link>
              <div>
                <Link to={page} className="now-title">
                  {book.title}
                </Link>
                <div className="muted">{book.authors[0]}</div>
                <progress value={book.progress} max={100} aria-label="Reading progress" />
                <div className="muted">{Math.floor(book.progress)}%</div>
                <Link className="button primary" to={file ? `/read/${file.id}` : page}>
                  {file ? "Continue" : "Update progress"}
                </Link>
              </div>
            </article>
          );
        })}
      </div>
      <section>
        <h2>
          {year}: {finished}
          {target ? ` of ${target}` : ""} books finished <Link to="/stats">Stats</Link>
        </h2>
        {target && <progress value={finished} max={target} aria-label="Yearly goal" />}
      </section>
      {next.length > 0 && (
        <section>
          <h2>
            Next up <Link to="/library?status=want">See all</Link>
          </h2>
          <div className="book-row">
            {next.map((book) => (
              <BookCard key={book.id} book={book} />
            ))}
          </div>
        </section>
      )}
      <Suggestions />
    </>
  );
}
