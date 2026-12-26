import { useState } from "react";
import { Link } from "react-router-dom";
import { put, remove } from "../data/store.ts";
import type { Annotation, WithId } from "../data/types.ts";

/** One highlight or note, which can be edited, deleted, or opened in the book. */
export function NoteItem({ item, bookTitle }: { item: WithId<Annotation>; bookTitle?: string }) {
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState("");
  const where = [
    item.chapter,
    item.page !== null && `page ${item.page}`,
    item.source === "moon+" && "from Moon+",
  ].filter(Boolean);

  return (
    <li className="annotation">
      {bookTitle && (
        <Link to={`/books/${encodeURIComponent(item.book_id)}`} className="annotation-book">
          {bookTitle}
        </Link>
      )}
      {item.quote && (
        <blockquote>
          <mark style={item.color ? { background: `${item.color}66` } : undefined}>
            {item.quote}
          </mark>
        </blockquote>
      )}
      {editing ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const text = note.trim() || null;
            // A note with neither quote nor text would be nothing at all.
            if (text || item.quote) put("annotation", item.id, { note: text });
            setEditing(false);
          }}
        >
          <textarea
            aria-label="Note"
            rows={3}
            autoFocus
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
          <button className="primary">Save note</button>
        </form>
      ) : (
        item.note && <p className="prewrap">{item.note}</p>
      )}
      <div className="annotation-foot">
        <span className="muted">{where.join(" · ")}</span>
        {item.file_id && item.locator && (
          <Link to={`/read/${item.file_id}?${new URLSearchParams({ at: item.locator })}`}>
            Go to page
          </Link>
        )}
        {!editing && (
          <button
            className="link"
            onClick={() => {
              setNote(item.note ?? "");
              setEditing(true);
            }}
          >
            {item.note ? "Edit" : "Add note"}
          </button>
        )}
        <button
          className="link danger"
          onClick={() => confirm("Delete this note?") && remove("annotation", item.id)}
        >
          Delete
        </button>
      </div>
    </li>
  );
}
