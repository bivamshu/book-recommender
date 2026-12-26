import { Problem } from "../components/Problem.tsx";
import { SuggestionCard } from "../components/SuggestionCard.tsx";
import { remote } from "../data/remote.ts";
import { useAll } from "../data/store.ts";
import { useLoad } from "../hooks.ts";

export function DiscoverPage() {
  const { data, error } = useLoad(remote.recommendations, "");
  const dismissed = new Set(useAll("dismissal").map((item) => item.id));

  return (
    <>
      <h1>Discover</h1>
      <Problem message={error} />
      {!data && !error && <p>Finding books…</p>}
      {data?.basis === "untrained" && (
        <p>
          Recommendations aren't set up yet. On your computer, run{" "}
          <code>.venv\Scripts\python -m booktracker.recommender.train</code> once.
        </p>
      )}
      {data?.basis === "popular" && (
        <p>
          These are popular with everyone. Give at least 5 books 4 stars or more to get your own
          list. You have {data.liked} so far.
        </p>
      )}
      {data?.basis === "personal" && <p>Based on {data.liked} books you rated 4 stars or more.</p>}
      <div className="suggestion-grid">
        {data?.items
          .filter((item) => !dismissed.has(String(item.goodreads_id)))
          .map((item) => <SuggestionCard key={item.goodreads_id} item={item} dismissable />)}
      </div>
    </>
  );
}
