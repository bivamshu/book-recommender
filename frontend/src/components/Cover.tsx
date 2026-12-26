import { useState } from "react";
import type { Book, WithId } from "../data/types.ts";

/** A cover image, or the title on a plain card when there's no image. */
export function Cover({ url, title }: { url: string | null; title: string }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (!url || url === failedUrl) {
    return (
      <div className="cover cover-blank" aria-hidden="true">
        <span>{title}</span>
      </div>
    );
  }
  return (
    <img className="cover" src={url} alt="" loading="lazy" onError={() => setFailedUrl(url)} />
  );
}

/** Covers of your own books come from the computer's copy, which also works offline. */
export function BookCover({ book }: { book: WithId<Book> }) {
  const version = book.cover_url?.slice(-40);
  const url = version
    ? `/api/covers/${encodeURIComponent(book.id)}?v=${encodeURIComponent(version)}`
    : null;
  return <Cover url={url} title={book.title} />;
}
