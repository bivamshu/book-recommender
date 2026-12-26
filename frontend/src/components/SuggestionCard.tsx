import { useNavigate } from "react-router-dom";
import { addBook, findOwned } from "../data/actions.ts";
import type { Suggestion } from "../data/remote.ts";
import { put, useAll } from "../data/store.ts";
import { Cover } from "./Cover.tsx";

export function SuggestionCard({ item, dismissable }: { item: Suggestion; dismissable?: boolean }) {
  const navigate = useNavigate();
  const owned = findOwned(useAll("book"), item);

  return (
    <article className="suggestion">
      <Cover urls={[item.cover_url]} title={item.title} />
      <strong className="book-title">{item.title}</strong>
      <span className="muted">
        {item.authors[0]}
        {item.published_year ? `, ${item.published_year}` : ""}
      </span>
      <span className="muted">Goodreads average {item.average_rating}</span>
      {item.reason && <span>{item.reason}</span>}
      <div className="button-row">
        {owned ? (
          <button onClick={() => navigate(`/books/${encodeURIComponent(owned.id)}`)}>
            Open
          </button>
        ) : (
          <>
            <button
              onClick={() => {
                const { average_rating: _, reason: __, ...details } = item;
                addBook(details);
              }}
            >
              Want to read
            </button>
            {dismissable && (
              <button
                onClick={() => put("dismissal", String(item.goodreads_id), { title: item.title })}
              >
                Not interested
              </button>
            )}
          </>
        )}
      </div>
    </article>
  );
}
