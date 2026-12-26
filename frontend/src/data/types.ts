/** The shape of each synced record. Mirrors backend/booktracker/kinds.py. */

export type Status = "want" | "reading" | "read" | "dnf";

export const STATUS_LABELS: Record<Status, string> = {
  want: "Want to read",
  reading: "Reading",
  read: "Read",
  dnf: "Did not finish",
};

export interface Book {
  title: string;
  authors: string[];
  tags: string[];
  series: string | null;
  series_position: string | null;
  isbn13: string | null;
  openlibrary_key: string | null;
  goodreads_id: number | null;
  cover_url: string | null;
  description: string | null;
  publisher: string | null;
  published_year: number | null;
  pages: number | null;
  status: Status;
  /** 0 to 100 */
  progress: number;
  rating: number | null;
  review: string | null;
  private_notes: string | null;
  added_at: string;
}

export interface Read {
  book_id: string;
  started_on: string | null;
  finished_on: string | null;
  abandoned: boolean;
}

export interface Annotation {
  book_id: string;
  file_id: string | null;
  type: "highlight" | "note" | "bookmark";
  source: string;
  quote: string | null;
  note: string | null;
  imported_note: string | null;
  chapter: string | null;
  page: number | null;
  percent: number | null;
  locator: string | null;
  color: string | null;
  created_at: string;
}

export interface BookFile {
  book_id: string;
  format: "epub" | "pdf";
  name: string;
  size: number;
  locator: string | null;
  percent: number;
}

export interface Session {
  book_id: string;
  day: string | null;
  from_percent: number;
  to_percent: number;
}

export interface Goal {
  target: number | null;
}

export interface Dismissal {
  title: string;
}

export interface Conflict {
  kind: string;
  record_id: string;
  field: string;
  text: string | null;
  created_at: string;
}

export interface Kinds {
  book: Book;
  read: Read;
  annotation: Annotation;
  file: BookFile;
  session: Session;
  goal: Goal;
  dismissal: Dismissal;
  conflict: Conflict;
}

export type Kind = keyof Kinds;
export type WithId<T> = T & { id: string };

export const DEFAULTS: Kinds = {
  book: {
    title: "",
    authors: [],
    tags: [],
    series: null,
    series_position: null,
    isbn13: null,
    openlibrary_key: null,
    goodreads_id: null,
    cover_url: null,
    description: null,
    publisher: null,
    published_year: null,
    pages: null,
    status: "want",
    progress: 0,
    rating: null,
    review: null,
    private_notes: null,
    added_at: "",
  },
  read: { book_id: "", started_on: null, finished_on: null, abandoned: false },
  annotation: {
    book_id: "",
    file_id: null,
    type: "note",
    source: "app",
    quote: null,
    note: null,
    imported_note: null,
    chapter: null,
    page: null,
    percent: null,
    locator: null,
    color: null,
    created_at: "",
  },
  file: { book_id: "", format: "epub", name: "", size: 0, locator: null, percent: 0 },
  session: { book_id: "", day: null, from_percent: 0, to_percent: 0 },
  goal: { target: null },
  dismissal: { title: "" },
  conflict: { kind: "", record_id: "", field: "", text: null, created_at: "" },
};
