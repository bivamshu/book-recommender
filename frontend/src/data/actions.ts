/** Everything a button can do to the library. */

import { all, get, put, remove } from "./store.ts";
import { changeProgress, changeStatus, localDay, type Edit } from "./rules.ts";
import { DEFAULTS, type Annotation, type Book, type Conflict, type Status, type WithId } from "./types.ts";

function make(edits: Edit[]) {
  for (const edit of edits) put(edit.kind, edit.id, edit.fields);
}

const readsOf = (bookId: string) => all("read").filter((read) => read.book_id === bookId);

/** Books from a catalogue get a predictable id, so adding one on both devices makes one book. */
function newBookId(details: Partial<Book>) {
  if (details.goodreads_id) return `gr-${details.goodreads_id}`;
  if (details.openlibrary_key) return `ol-${details.openlibrary_key.split("/").pop()}`;
  return crypto.randomUUID();
}

/** The library's copy of a catalogue book, if it's there. */
export function findOwned(books: WithId<Book>[], details: Partial<Book>) {
  return books.find(
    (book) =>
      (details.openlibrary_key && book.openlibrary_key === details.openlibrary_key) ||
      (details.goodreads_id && book.goodreads_id === details.goodreads_id),
  );
}

export function addBook(details: Partial<Book>, status: Status = "want"): string {
  const owned = findOwned(all("book"), details);
  if (owned) return owned.id;
  const id = newBookId(details);
  // Every field is written, so nothing returns from a deleted copy of the book.
  put("book", id, { ...DEFAULTS.book, ...details, added_at: new Date().toISOString() });
  setStatus(id, status);
  return id;
}

export function setStatus(bookId: string, status: Status) {
  const book = get("book", bookId);
  if (book) make(changeStatus(book, readsOf(bookId), status, localDay()));
}

export function logProgress(bookId: string, percent: number) {
  const book = get("book", bookId);
  if (!book) return;
  const today = localDay();
  make(changeProgress(book, readsOf(bookId), get("session", `${bookId}:${today}`), percent, today));
}

export function deleteBook(bookId: string) {
  for (const kind of ["read", "annotation", "file", "session"] as const) {
    for (const record of all(kind)) if (record.book_id === bookId) remove(kind, record.id);
  }
  remove("book", bookId);
}

export function addAnnotation(details: Partial<Annotation> & { book_id: string }): string {
  const id = crypto.randomUUID();
  put("annotation", id, {
    ...DEFAULTS.annotation,
    ...details,
    created_at: new Date().toISOString(),
  });
  return id;
}

export function settleConflict(conflict: WithId<Conflict>, useOther: boolean) {
  if (useOther && (conflict.kind === "book" || conflict.kind === "annotation")) {
    put(conflict.kind, conflict.record_id, { [conflict.field]: conflict.text });
  }
  remove("conflict", conflict.id);
}
