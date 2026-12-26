import { useState, type FormEvent } from "react";
import { BookCard } from "../components/BookCard.tsx";
import { streak, yearStats } from "../data/stats.ts";
import { put, useAll } from "../data/store.ts";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function StatsPage() {
  const [year, setYear] = useState(new Date().getFullYear());
  const stats = yearStats(useAll("book"), useAll("read"), year);
  const target = useAll("goal").find((goal) => goal.id === String(year))?.target ?? null;
  const days = streak(useAll("session"), new Date());
  const busiest = Math.max(1, ...stats.byMonth);

  function saveGoal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    put("goal", String(year), {
      target: Number(new FormData(event.currentTarget).get("target")) || null,
    });
  }

  return (
    <>
      <div className="year-picker">
        <button aria-label="Previous year" onClick={() => setYear(year - 1)}>
          ←
        </button>
        <h1>{year}</h1>
        <button aria-label="Next year" onClick={() => setYear(year + 1)}>
          →
        </button>
      </div>
      <section>
        <p className="big-number">
          {stats.finished}
          {target ? ` of ${target}` : ""} books finished
        </p>
        {target && <progress value={stats.finished} max={target} aria-label="Yearly goal" />}
        <p>
          {stats.pages.toLocaleString()} pages
          {stats.averageRating !== null && `, average rating ${stats.averageRating.toFixed(1)}`}
          {days > 1 && `, reading ${days} days in a row`}
        </p>
        <form className="inline-form" key={`${year} ${target}`} onSubmit={saveGoal}>
          <label>
            Goal for {year}{" "}
            <input name="target" type="number" min={1} max={10000} defaultValue={target ?? ""} />
          </label>
          <button>Save goal</button>
        </form>
      </section>
      <section>
        <h2>By month</h2>
        <ol className="months">
          {stats.byMonth.map((count, index) => (
            <li key={MONTHS[index]}>
              <span>{count || ""}</span>
              <div className="bar" style={{ height: `${(count / busiest) * 8}rem` }} />
              <span className="muted">{MONTHS[index]}</span>
            </li>
          ))}
        </ol>
        <p className="muted">Only books with a finish date are counted.</p>
      </section>
      {stats.books.length > 0 && (
        <section>
          <h2>Finished in {year}</h2>
          <div className="book-grid">
            {stats.books.map((book) => (
              <BookCard key={book.id} book={book} />
            ))}
          </div>
        </section>
      )}
    </>
  );
}
