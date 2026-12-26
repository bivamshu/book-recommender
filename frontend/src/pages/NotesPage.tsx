import { useDeferredValue, useMemo, useState } from "react";
import { NoteItem } from "../components/NoteItem.tsx";
import { useAll } from "../data/store.ts";
import { findAll } from "../reader/text.ts";

const PAGE = 100;

export function NotesPage() {
  const annotations = useAll("annotation");
  const books = useAll("book");
  const [query, setQuery] = useState("");
  const [bookId, setBookId] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const wanted = useDeferredValue(query);

  const titles = useMemo(() => new Map(books.map((book) => [book.id, book.title])), [books]);
  const notes = useMemo(
    () =>
      annotations
        .filter((item) => item.type !== "bookmark" && titles.has(item.book_id))
        .sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [annotations, titles],
  );
  const shown = useMemo(
    () =>
      notes.filter(
        (item) =>
          (!bookId || item.book_id === bookId) &&
          (!wanted.trim() ||
            findAll(`${item.quote ?? ""}\n${item.note ?? ""}`, wanted, "keep", 1).length > 0),
      ),
    [notes, bookId, wanted],
  );
  const withNotes = books
    .filter((book) => notes.some((item) => item.book_id === book.id))
    .sort((a, b) => a.title.localeCompare(b.title));

  return (
    <>
      <h1>Notes</h1>
      <div className="filters">
        <input
          type="search"
          aria-label="Search notes"
          placeholder="Search every highlight and note"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <select aria-label="Book" value={bookId} onChange={(event) => setBookId(event.target.value)}>
          <option value="">Every book</option>
          {withNotes.map((book) => (
            <option key={book.id} value={book.id}>
              {book.title}
            </option>
          ))}
        </select>
      </div>
      {notes.length === 0 && (
        <p>Highlight something while reading, or import your notes from Moon+ in Settings.</p>
      )}
      {notes.length > 0 && <p className="muted">{shown.length} notes</p>}
      <ul className="plain-list">
        {shown.slice(0, limit).map((item) => (
          <NoteItem key={item.id} item={item} bookTitle={titles.get(item.book_id)} />
        ))}
      </ul>
      {shown.length > limit && (
        <button onClick={() => setLimit(limit + PAGE)}>Show more</button>
      )}
    </>
  );
}
