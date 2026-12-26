/** Types and calls for the backend. Mirrors backend/booktracker/schemas.py. */

export type Status = "want" | "reading" | "read" | "dnf";

export const STATUS_LABELS: Record<Status, string> = {
  want: "Want to read",
  reading: "Reading",
  read: "Read",
  dnf: "Did not finish",
};

export interface Read {
  id: number;
  started_on: string | null;
  finished_on: string | null;
  abandoned: boolean;
}

export interface Book {
  id: number;
  title: string;
  authors: string[];
  series: string | null;
  series_position: string | null;
  isbn13: string | null;
  cover_url: string | null;
  publisher: string | null;
  published_year: number | null;
  pages: number | null;
  status: Status;
  current_page: number;
  rating: number | null;
  review: string | null;
  private_notes: string | null;
  tags: string[];
  reads: Read[];
}

export type BookInput = Partial<Omit<Book, "id" | "reads" | "current_page">> & {
  openlibrary_key?: string;
};

export interface Annotation {
  id: number;
  book_id: number;
  source: string;
  quote: string | null;
  note: string | null;
  chapter: string | null;
  page: number | null;
}

export interface LookupResult {
  openlibrary_key: string;
  title: string;
  authors: string[];
  published_year: number | null;
  pages: number | null;
  cover_url: string | null;
  book_id: number | null;
}

export interface YearStats {
  year: number;
  goal: number | null;
  books_finished: number;
  pages_read: number;
  average_rating: number | null;
  by_month: number[];
}

export interface ImportReport {
  added: number;
  updated: number;
  unchanged: number;
  skipped: string[];
}

/** FastAPI sends a string for our own errors and a list for validation errors. */
function errorMessage(body: unknown, status: number): string {
  const detail = (body as { detail?: unknown } | null)?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail.map((item) => String(item.msg).replace(/^Value error, /, "")).join(". ");
  }
  return `The server returned an error (${status}).`;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const isForm = body instanceof FormData;
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body && !isForm ? { "Content-Type": "application/json" } : undefined,
      body: isForm ? body : body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error("Can't reach the server. Is the backend running?");
  }
  if (!response.ok) {
    throw new Error(errorMessage(await response.json().catch(() => null), response.status));
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

type ReadInput = Omit<Read, "id">;

export const api = {
  books: (filters: Record<string, string>) => {
    const used = Object.entries(filters).filter(([, value]) => value);
    return request<Book[]>("GET", `/books?${new URLSearchParams(used)}`);
  },
  book: (id: number) => request<Book>("GET", `/books/${id}`),
  createBook: (data: BookInput) => request<Book>("POST", "/books", data),
  updateBook: (id: number, data: BookInput) => request<Book>("PATCH", `/books/${id}`, data),
  deleteBook: (id: number) => request<void>("DELETE", `/books/${id}`),
  logProgress: (id: number, page: number) =>
    request<Book>("POST", `/books/${id}/progress`, { page }),
  addRead: (id: number, data: ReadInput) => request<Book>("POST", `/books/${id}/reads`, data),
  updateRead: (id: number, readId: number, data: ReadInput) =>
    request<Book>("PUT", `/books/${id}/reads/${readId}`, data),
  deleteRead: (id: number, readId: number) =>
    request<Book>("DELETE", `/books/${id}/reads/${readId}`),
  annotations: (id: number) => request<Annotation[]>("GET", `/books/${id}/annotations`),
  addAnnotation: (id: number, data: { quote?: string; note?: string; page?: number }) =>
    request<Annotation>("POST", `/books/${id}/annotations`, data),
  deleteAnnotation: (id: number) => request<void>("DELETE", `/annotations/${id}`),
  tags: () => request<{ name: string; books: number }[]>("GET", "/tags"),
  lookup: (q: string) => request<LookupResult[]>("GET", `/lookup?${new URLSearchParams({ q })}`),
  stats: (year: number) => request<YearStats>("GET", `/stats/${year}`),
  setGoal: (year: number, target: number) =>
    request<YearStats>("PUT", `/goals/${year}`, { target }),
  importGoodreads: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<ImportReport>("POST", "/import/goodreads", form);
  },
};
