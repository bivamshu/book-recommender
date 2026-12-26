import { useState } from "react";
import type { Book, WithId } from "../data/types.ts";

/** The first image that loads, or the title on a plain card when none does. */
export function Cover({ urls, title }: { urls: (string | null)[]; title: string }) {
  const [failed, setFailed] = useState<string[]>([]);
  const url = urls.find((item) => item && !failed.includes(item));
  if (!url) {
    return (
      <div className="cover cover-blank" aria-hidden="true">
        <span>{title}</span>
      </div>
    );
  }
  return (
    <img
      className="cover"
      src={url}
      alt=""
      loading="lazy"
      onError={() => setFailed((before) => [...before, url])}
    />
  );
}

/** Covers of your own books come from the computer's copy, which also works offline. */
export function BookCover({ book }: { book: WithId<Book> }) {
  if (!book.cover_url) return <Cover urls={[]} title={book.title} />;
  const version = encodeURIComponent(book.cover_url.slice(-40));
  const copy = `/api/covers/${encodeURIComponent(book.id)}?v=${version}`;
  // A book added a moment ago hasn't reached the computer, so fall back to the source.
  const source = book.cover_url.startsWith("https://") ? book.cover_url : null;
  return <Cover urls={[copy, source]} title={book.title} />;
}
