import { useState, type FormEvent } from "react";
import { api } from "../api";
import { useAction, useLoad } from "../hooks";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function StatsPage() {
  const [year, setYear] = useState(new Date().getFullYear());
  const { data: stats, setData, error } = useLoad(() => api.stats(year), String(year));
  const goal = useAction();

  function saveGoal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = Number(new FormData(event.currentTarget).get("target"));
    goal.run(async () => setData(await api.setGoal(year, target)));
  }

  const busiest = Math.max(1, ...(stats?.by_month ?? []));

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
      {error && <p className="error">{error}</p>}
      {stats?.year === year && (
        <>
          <section>
            <p className="big-number">
              {stats.books_finished}
              {stats.goal ? ` of ${stats.goal}` : ""} books finished
            </p>
            {stats.goal && (
              <progress value={stats.books_finished} max={stats.goal} aria-label="Yearly goal" />
            )}
            <form className="inline-form" key={year} onSubmit={saveGoal}>
              <label>
                Goal for {year}{" "}
                <input
                  name="target"
                  type="number"
                  min={1}
                  max={10000}
                  required
                  defaultValue={stats.goal ?? ""}
                />
              </label>
              <button disabled={goal.busy}>Save goal</button>
            </form>
            {goal.error && <p className="error">{goal.error}</p>}
          </section>
          <section>
            <h2>By month</h2>
            <ol className="months">
              {stats.by_month.map((count, index) => (
                <li key={MONTHS[index]}>
                  <span>{count || ""}</span>
                  <div className="bar" style={{ height: `${(count / busiest) * 8}rem` }} />
                  <span className="muted">{MONTHS[index]}</span>
                </li>
              ))}
            </ol>
          </section>
          <p>
            {stats.pages_read.toLocaleString()} pages
            {stats.average_rating !== null && `, average rating ${stats.average_rating}`}
          </p>
          <p className="muted">Only books with a finish date are counted.</p>
        </>
      )}
    </>
  );
}
