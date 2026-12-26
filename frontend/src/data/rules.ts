/** Decisions about reading history. Pure functions: they return edits to make. */

import { DEFAULTS, type Book, type Kind, type Kinds, type Read, type Status, type WithId } from "./types.ts";

export type Edit = { [K in Kind]: { kind: K; id: string; fields: Partial<Kinds[K]> } }[Kind];

export function localDay(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Oldest first, with a read in progress last. */
export const sortReads = (reads: WithId<Read>[]) =>
  [...reads].sort((a, b) =>
    (a.finished_on ?? "9999").localeCompare(b.finished_on ?? "9999") || a.id.localeCompare(b.id),
  );

function startRead(book: WithId<Book>, day: string): Edit {
  // The day is part of the id, so starting on two devices makes one read.
  return {
    kind: "read",
    id: `${book.id}:${day}`,
    fields: { ...DEFAULTS.read, book_id: book.id, started_on: day },
  };
}

/**
 * Change status and keep the history in step.
 *
 * Dates are only recorded when we saw the event happen. Marking a book "read"
 * without having been "reading" it adds no date, because it may have been
 * finished years ago and would wrongly count towards this year's goal.
 */
export function changeStatus(
  book: WithId<Book>,
  bookReads: WithId<Read>[],
  status: Status,
  today: string,
): Edit[] {
  if (status === book.status) return [];
  const reads = sortReads(bookReads);
  const open = reads.find((read) => read.finished_on === null);
  const fields: Partial<Book> = { status };
  const edits: Edit[] = [{ kind: "book", id: book.id, fields }];

  if (status === "reading" && !open) {
    const last = reads.at(-1);
    if (last?.finished_on === today) {
      // Finished and restarted on one day: almost certainly a misclick.
      edits.push({ kind: "read", id: last.id, fields: { finished_on: null, abandoned: false } });
    } else {
      edits.push(startRead(book, today));
      if (book.status === "read") fields.progress = 0;
    }
  } else if ((status === "read" || status === "dnf") && open) {
    const abandoned = status === "dnf";
    edits.push({ kind: "read", id: open.id, fields: { finished_on: today, abandoned } });
  }
  if (status === "read") fields.progress = 100;
  return edits;
}

/** Record how far you've got. Finished books stay finished. */
export function changeProgress(
  book: WithId<Book>,
  bookReads: WithId<Read>[],
  session: WithId<Kinds["session"]> | undefined,
  percent: number,
  today: string,
): Edit[] {
  if (book.status !== "want" && book.status !== "reading") return [];
  const progress = Math.round(Math.min(100, Math.max(0, percent)) * 100) / 100;
  const edits: Edit[] = [];
  if (book.status === "want") edits.push(...changeStatus(book, bookReads, "reading", today));
  if (progress === book.progress) return edits;
  edits.push({ kind: "book", id: book.id, fields: { progress } });
  edits.push({
    kind: "session",
    id: `${book.id}:${today}`,
    fields: session
      ? { to_percent: progress }
      : { book_id: book.id, day: today, from_percent: book.progress, to_percent: progress },
  });
  return edits;
}

export const pageOf = (book: Book) =>
  book.pages ? Math.round((book.progress / 100) * book.pages) : null;
