import { localDay } from "./rules.ts";
import type { Book, Read, Session, WithId } from "./types.ts";

export interface YearStats {
  finished: number;
  pages: number;
  averageRating: number | null;
  byMonth: number[];
  books: WithId<Book>[];
}

export function yearStats(books: WithId<Book>[], reads: Read[], year: number): YearStats {
  const byId = new Map(books.map((book) => [book.id, book]));
  const stats: YearStats = {
    finished: 0,
    pages: 0,
    averageRating: null,
    byMonth: Array(12).fill(0),
    books: [],
  };
  // Newest first, for the list of covers.
  const finished = reads
    .filter((read) => read.finished_on?.startsWith(`${year}-`) && !read.abandoned)
    .sort((a, b) => b.finished_on!.localeCompare(a.finished_on!));
  for (const read of finished) {
    const book = byId.get(read.book_id);
    if (!book) continue;
    stats.finished += 1;
    stats.pages += book.pages ?? 0;
    stats.byMonth[Number(read.finished_on!.slice(5, 7)) - 1]! += 1;
    // A reread counts as another finished book, but is listed and rated once.
    if (!stats.books.includes(book)) stats.books.push(book);
  }
  const ratings = stats.books.map((book) => book.rating).filter((rating) => rating !== null);
  if (ratings.length) {
    stats.averageRating = ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length;
  }
  return stats;
}

/** Days read in a row. Not having read yet today doesn't break it. */
export function streak(sessions: Session[], today: Date): number {
  const days = new Set(sessions.map((session) => session.day));
  const day = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12);
  if (!days.has(localDay(day))) day.setDate(day.getDate() - 1);
  let count = 0;
  while (days.has(localDay(day))) {
    count += 1;
    day.setDate(day.getDate() - 1);
  }
  return count;
}
