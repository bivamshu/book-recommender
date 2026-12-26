/** Jobs only the computer can do: search, imports, uploads and recommendations. */

import { getMeta, setMeta, transact, wait } from "./idb.ts";
import { syncNow } from "./sync.ts";

export const OFFLINE = "This needs your computer, which can't be reached right now.";

export interface LookupResult {
  openlibrary_key: string;
  title: string;
  authors: string[];
  published_year: number | null;
  pages: number | null;
  cover_url: string | null;
}

export interface Suggestion {
  goodreads_id: number;
  title: string;
  authors: string[];
  series: string | null;
  series_position: string | null;
  published_year: number | null;
  cover_url: string | null;
  average_rating: number;
  reason: string | null;
}

export interface Recommendations {
  basis: "untrained" | "popular" | "personal";
  liked: number;
  items: Suggestion[];
}

export interface GoodreadsReport {
  added: number;
  updated: number;
  unchanged: number;
  deleted: number;
  skipped: string[];
}

export interface Unmatched {
  source: string;
  title: string;
  notes: number;
}

export interface MoonReport {
  added: number;
  updated: number;
  unchanged: number;
  skipped: string[];
  unmatched: Unmatched[];
}

export interface MoonState {
  folder: string | null;
  checked: string | null;
  unmatched: Unmatched[];
}

/** FastAPI sends a string for our own errors and a list for validation errors. */
function errorMessage(body: unknown, status: number): string {
  const detail = (body as { detail?: unknown } | null)?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail.map((item) => String(item.msg).replace(/^Value error, /, "")).join(". ");
  }
  return `Your computer returned an error (${status}).`;
}

async function request(path: string, options: RequestInit = {}): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, options);
  } catch {
    throw new Error(OFFLINE);
  }
  if (response.ok) return response;
  const body = await response.json().catch(() => null);
  if (response.status >= 502 && !body?.detail) throw new Error(OFFLINE);
  throw new Error(errorMessage(body, response.status));
}

const getJson = async <T>(path: string): Promise<T> => (await request(path)).json();

const sendJson = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
  const headers = { "Content-Type": "application/json" };
  return (await request(path, { method, headers, body: JSON.stringify(body ?? {}) })).json();
};

/** Our edits must arrive before a job that depends on them, and its results come back after. */
async function around<T>(job: () => Promise<T>): Promise<T> {
  await syncNow();
  try {
    return await job();
  } finally {
    await syncNow();
  }
}

/** The latest answer, or the last one we saved if the computer is away. */
export async function cached<T>(path: string): Promise<T> {
  try {
    const value = await getJson<T>(path);
    await setMeta(`cache:${path}`, value);
    return value;
  } catch (error) {
    const saved = await getMeta<T>(`cache:${path}`);
    if (saved === undefined) throw error;
    return saved;
  }
}

function form(name: string, files: File[]) {
  const data = new FormData();
  for (const file of files) data.append(name, file);
  return data;
}

export const remote = {
  lookup: (q: string) => getJson<LookupResult[]>(`/lookup?${new URLSearchParams({ q })}`),
  description: (key: string) =>
    getJson<{ description: string | null }>(`/description?${new URLSearchParams({ key })}`),
  recommendations: async () => {
    await syncNow();
    return cached<Recommendations>("/recommendations");
  },
  similar: (bookId: string) => cached<Recommendations>(`/similar/${encodeURIComponent(bookId)}`),
  importGoodreads: (file: File, restore: boolean) =>
    around(async () => {
      const path = `/import/goodreads?restore_deleted=${restore}`;
      const reply = await request(path, { method: "POST", body: form("file", [file]) });
      return (await reply.json()) as GoodreadsReport;
    }),
  moon: () => getJson<MoonState>("/moon"),
  importMoon: (files: File[]) =>
    around(async () => {
      const body = form("uploads", files);
      return (await (await request("/moon/import", { method: "POST", body })).json()) as MoonReport;
    }),
  setMoonFolder: (folder: string | null) =>
    around(() => sendJson<MoonReport>("PUT", "/moon/folder", { folder })),
  syncMoon: () => around(() => sendJson<MoonReport>("POST", "/moon/sync")),
  assignMoon: (source: string, book_id: string | null) =>
    around(() => sendJson<MoonReport>("POST", "/moon/assign", { source, book_id })),
  upload: (file: File, bookId?: string) =>
    around(async () => {
      const query = bookId ? `?${new URLSearchParams({ book_id: bookId })}` : "";
      const body = form("upload", [file]);
      const reply = await request(`/files${query}`, { method: "POST", body });
      const ids = (await reply.json()) as { file_id: string; book_id: string };
      await keepFile(ids.file_id, file);
      return ids;
    }),
};

// Book files kept on this device for reading offline.

const keepFile = (id: string, blob: Blob) =>
  // A plain copy: a File from a file picker can stop working when the original moves.
  blob.arrayBuffer().then((buffer) =>
    transact(["blobs"], "readwrite", (store) => void store("blobs").put(new Blob([buffer]), id)),
  );

export const keptFiles = () =>
  transact(["blobs"], "readonly", (store) => wait(store("blobs").getAllKeys())) as Promise<string[]>;

export const dropFile = (id: string) =>
  transact(["blobs"], "readwrite", (store) => void store("blobs").delete(id));

export async function openFile(id: string): Promise<Blob> {
  const kept = await transact(["blobs"], "readonly", (store) =>
    wait<Blob | undefined>(store("blobs").get(id)),
  );
  if (kept) return kept;
  const blob = await (await request(`/files/${id}/content`)).blob();
  await keepFile(id, blob);
  return blob;
}
