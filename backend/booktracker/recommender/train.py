"""python -m booktracker.recommender.train

Downloads the data if needed, compares the models, and saves what the app uses.
"""

import argparse
import json
import time

import numpy as np

from .. import config
from .data import download, load, tokens
from .evaluate import hide_likes, measure
from .models import Content, Factors, ItemToItem, Popular

HELD_OUT = 2000


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--no-compare", action="store_true", help="only train the final model")
    options = parser.parse_args()

    began = time.perf_counter()

    def say(text: str) -> None:
        print(f"[{time.perf_counter() - began:4.0f}s] {text}", flush=True)

    download(config.GOODBOOKS_DIR)
    data = load(config.GOODBOOKS_DIR)
    say(f"{data.ratings.nnz:,} ratings by {data.ratings.shape[0]:,} people")
    documents = [tokens(book["tags"], book["authors"]) for book in data.books]
    content = Content().fit_tokens(documents)

    results = {}
    if not options.no_compare:
        # The people we test on are never trained on, just as you aren't.
        order = np.random.default_rng(0).permutation(data.ratings.shape[0])
        test = hide_likes(data.ratings[order[:HELD_OUT]])
        training = data.ratings[order[HELD_OUT:]]
        for model in (Popular(), content, ItemToItem(), Factors()):
            if hasattr(model, "fit"):
                model.fit(training)
            precision, ndcg = measure(model, test)
            results[model.name] = {"precision": precision, "ndcg": ndcg}
            say(f"{model.name:<22} precision@10 {precision:.3f}   NDCG@10 {ndcg:.3f}")

    say("Training on everyone...")
    factors = Factors().fit(data.ratings)
    popular = Popular().fit(data.ratings)

    config.MODEL_DIR.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(
        config.MODEL_DIR / "recommender.npz",
        books=factors.books,
        counts=popular.counts,
        settings=np.array([factors.weight, factors.ridge], dtype=np.float32),
    )
    catalogue = [
        {**book, "tags": [tag for tag in book["tags"] if tokens([tag], [])][:40]}
        for book in data.books
    ]
    (config.MODEL_DIR / "catalogue.json").write_text(
        json.dumps({"books": catalogue, "results": results}), encoding="utf-8"
    )
    say(f"Saved to {config.MODEL_DIR}")


if __name__ == "__main__":
    main()
