import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Problem } from "../components/Problem.tsx";
import { settleConflict } from "../data/actions.ts";
import { remote, type GoodreadsReport, type MoonReport, type Unmatched } from "../data/remote.ts";
import { get, useAll } from "../data/store.ts";
import { syncNow, useSyncState } from "../data/sync.ts";
import type { Conflict, WithId } from "../data/types.ts";
import { useAction, useLoad } from "../hooks.ts";

function SyncSection() {
  const sync = useSyncState();
  const text = {
    syncing: "Syncing…",
    synced: "Everything is synced with your computer.",
    offline: "Your computer can't be reached. The app keeps working, and will sync later.",
    error: "Sync stopped because of a problem.",
  }[sync.state];
  return (
    <section>
      <h2>Sync</h2>
      <p>{text}</p>
      <Problem message={sync.message} />
      {sync.waiting > 0 && (
        <p>
          {sync.waiting} changes exist only on this device. Don't clear this browser's data until
          they have synced.
        </p>
      )}
      <p className="muted">
        {sync.lastSync
          ? `Last synced ${new Date(sync.lastSync).toLocaleString()}`
          : "Not synced since the app was opened"}
      </p>
      <button onClick={() => void syncNow()} disabled={sync.state === "syncing"}>
        Sync now
      </button>
    </section>
  );
}

function ConflictItem({ conflict }: { conflict: WithId<Conflict> }) {
  const note = conflict.kind === "annotation" ? get("annotation", conflict.record_id) : undefined;
  const book = get("book", note?.book_id ?? conflict.record_id);
  const label = { review: "review", private_notes: "private notes", note: "note" }[conflict.field];
  const current = note ? note.note : conflict.field === "review" ? book?.review : book?.private_notes;
  return (
    <li className="annotation">
      <strong>
        {book?.title ?? "Deleted book"}, {label}
      </strong>
      <div className="versions">
        <div>
          <p className="prewrap">{current || "(empty)"}</p>
          <button onClick={() => settleConflict(conflict, false)}>Keep this one</button>
        </div>
        <div>
          <p className="prewrap">{conflict.text}</p>
          <button onClick={() => settleConflict(conflict, true)}>Use this one</button>
        </div>
      </div>
    </li>
  );
}

function Conflicts() {
  const conflicts = useAll("conflict");
  if (!conflicts.length) return null;
  return (
    <section>
      <h2>Edited on two devices</h2>
      <p>The newer version is in use. Choose which to keep.</p>
      <ul className="plain-list">
        {conflicts.map((conflict) => (
          <ConflictItem key={conflict.id} conflict={conflict} />
        ))}
      </ul>
    </section>
  );
}

function Skipped({ reasons }: { reasons: string[] }) {
  if (!reasons.length) return null;
  return (
    <details open={reasons.length <= 5}>
      <summary>{reasons.length} not imported</summary>
      <ul>
        {reasons.map((reason, index) => (
          <li key={index}>{reason}</li>
        ))}
      </ul>
    </details>
  );
}

function Goodreads() {
  const [report, setReport] = useState<GoodreadsReport>();
  const { busy, error, run } = useAction();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    run(async () => {
      const restore = form.get("restore") === "on";
      setReport(await remote.importGoodreads(form.get("file") as File, restore));
    });
  }
  return (
    <section>
      <h2>Import from Goodreads</h2>
      <p>
        On the Goodreads website, open My Books, then Import and export, and export your library.
        Importing again later is safe: it adds new books and never overwrites your edits.
      </p>
      <form className="stack" onSubmit={submit}>
        <input type="file" name="file" accept=".csv" required aria-label="Goodreads CSV file" />
        <label>
          <input type="checkbox" name="restore" /> Also bring back books I deleted here
        </label>
        <button className="primary" disabled={busy}>
          {busy ? "Importing…" : "Import books"}
        </button>
      </form>
      <Problem message={error} />
      {report && (
        <div role="status">
          <p>
            {report.added} added, {report.updated} filled in, {report.unchanged} already up to date
            {report.deleted > 0 && `, ${report.deleted} left out because you deleted them`}.
          </p>
          <Skipped reasons={report.skipped} />
        </div>
      )}
    </section>
  );
}

function UnmatchedItem(props: { item: Unmatched; onReport: (report: MoonReport) => void }) {
  const { item, onReport } = props;
  const books = [...useAll("book")].sort((a, b) => a.title.localeCompare(b.title));
  const [bookId, setBookId] = useState("");
  const { busy, error, run } = useAction();
  const assign = (id: string | null) =>
    run(async () => onReport(await remote.assignMoon(item.source, id)));
  return (
    <li className="annotation">
      <strong>{item.title || item.source}</strong>
      <div className="muted">
        {item.notes} notes, from {item.source}
      </div>
      <div className="button-row">
        <select aria-label="Belongs to" value={bookId} onChange={(event) => setBookId(event.target.value)}>
          <option value="">Choose a book…</option>
          {books.map((book) => (
            <option key={book.id} value={book.id}>
              {book.title}
            </option>
          ))}
        </select>
        <button disabled={!bookId || busy} onClick={() => assign(bookId)}>
          Attach
        </button>
        <button className="link" disabled={busy} onClick={() => assign(null)}>
          Ignore
        </button>
      </div>
      <Problem message={error} />
    </li>
  );
}

function MoonReader() {
  const state = useLoad(remote.moon, "");
  const [report, setReport] = useState<MoonReport>();
  const { busy, error, run } = useAction();
  const unmatched = report?.unmatched ?? state.data?.unmatched ?? [];

  return (
    <section>
      <h2>Import from Moon+ Reader</h2>
      <p>
        In Moon+, open a book's bookmarks and notes, export them, and choose the .mrexpt files here.
        If you use Moon+'s Dropbox sync, .an files work too. Importing again only adds what's new.
      </p>
      <input
        type="file"
        multiple
        aria-label="Moon+ files"
        disabled={busy}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          if (files.length) run(async () => setReport(await remote.importMoon(files)));
        }}
      />
      {state.data && (
        <details>
          <summary>
            Automatic import{state.data.folder ? `: watching ${state.data.folder}` : " (off)"}
          </summary>
          <p>
            If Moon+ syncs to Dropbox and Dropbox is on your computer, give the folder here, usually
            <code> Dropbox\Apps\Books</code>. It's checked every 10 minutes and never changed.
          </p>
          <form
            className="inline-form"
            onSubmit={(event) => {
              event.preventDefault();
              const folder = String(new FormData(event.currentTarget).get("folder")).trim() || null;
              run(async () => {
                setReport(await remote.setMoonFolder(folder));
                state.setData(await remote.moon());
              });
            }}
          >
            <input
              name="folder"
              aria-label="Moon+ sync folder on your computer"
              defaultValue={state.data.folder ?? ""}
            />
            <button disabled={busy}>Save folder</button>
            {state.data.folder && (
              <button
                type="button"
                disabled={busy}
                onClick={() => run(async () => setReport(await remote.syncMoon()))}
              >
                Check now
              </button>
            )}
          </form>
        </details>
      )}
      {busy && <p>Working…</p>}
      <Problem message={error} />
      {report && (
        <div role="status">
          <p>
            {report.added} added, {report.updated} updated, {report.unchanged} already here.
          </p>
          <Skipped reasons={report.skipped} />
        </div>
      )}
      {unmatched.length > 0 && (
        <>
          <h3>Which books are these?</h3>
          <p>
            These notes are waiting because no single book in your library matches.{" "}
            <Link to="/add">Add the book</Link> first if it's missing.
          </p>
          <ul className="plain-list">
            {unmatched.map((item) => (
              <UnmatchedItem key={item.source} item={item} onReport={setReport} />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export function SettingsPage() {
  return (
    <>
      <h1>Settings</h1>
      <Conflicts />
      <SyncSection />
      <MoonReader />
      <Goodreads />
      <section>
        <h2>Your data</h2>
        <p>
          <a href="/api/export" download="book-tracker.json">
            Download everything as JSON
          </a>
          . Book files stay in the data folder on your computer.
        </p>
      </section>
    </>
  );
}
