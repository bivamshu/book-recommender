import { Link } from "react-router-dom";
import type { Book, WithId } from "../data/types.ts";
import { BookCover } from "./Cover.tsx";
import { starText } from "./Stars.tsx";

export function BookCard({ book }: { book: WithId<Book> }) {
  return (
    <Link className="book-card" to={`/books/${encodeURIComponent(book.id)}`}>
      <BookCover book={book} />
      <span className="book-title">{book.title}</span>
      <span className="muted">{book.authors[0]}</span>
      {book.status === "reading" ? (
        <progress value={book.progress} max={100} aria-label="Reading progress" />
      ) : (
        book.rating && <span className="stars">{starText(book.rating)}</span>
      )}
    </Link>
  );
}
