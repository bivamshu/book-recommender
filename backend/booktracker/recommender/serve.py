"""Turn the trained model and your library into suggestions."""

import json
import threading
from pathlib import Path

import numpy as np
from pydantic import BaseModel
from scipy import sparse

from .. import config
from ..matching import book_key, normalise
from .data import tokens
from .models import LIKED, Content, Factors, unit_rows

# With fewer liked books than this, a personal list would mostly be noise.
ENOUGH_LIKES = 5
PER_AUTHOR = 2


class Suggestion(BaseModel):
    goodreads_id: int
    title: str
    authors: list[str]
    series: str | None
    series_position: str | None
    published_year: int | None
    cover_url: str | None
    average_rating: float
    reason: str | None = None


class Recommendations(BaseModel):
    # "untrained", "popular" or "personal"
    basis: str
    liked: int = 0
    items: list[Suggestion] = []


class Engine:
    def __init__(self, folder: Path):
        saved = np.load(folder / "recommender.npz")
        catalogue = json.loads((folder / "catalogue.json").read_text(encoding="utf-8"))
        self.books: list[dict] = catalogue["books"]
        self.counts = saved["counts"]
        weight, ridge = (float(value) for value in saved["settings"])
        self.factors = Factors(size=saved["books"].shape[1], weight=weight, ridge=ridge)
        self.factors.books = saved["books"]
        self.directions = unit_rows(saved["books"])
        self.content = Content().fit_tokens(
            [tokens(book["tags"], book["authors"]) for book in self.books]
        )
        self.by_id: dict[int, int] = {}
        self.by_title: dict[tuple[str, str], int] = {}
        # Backwards, so that when two books share a key the more popular one stays.
        for index, book in reversed(list(enumerate(self.books))):
            self.by_id[book["best_id"]] = index
            self.by_id[book["goodreads_id"]] = index
            for title in (book["original_title"], book["title"]):
                self.by_title[book_key(title, book["authors"])] = index

    def find(self, book: dict) -> int | None:
        if (index := self.by_id.get(book["goodreads_id"])) is not None:
            return index
        title, author = book_key(book["title"], book["authors"])
        short = normalise(book["title"].split(":")[0])
        return self.by_title.get((title, author), self.by_title.get((short, author)))

    def describe(self, book: dict) -> sparse.csr_matrix:
        """Place a book the catalogue doesn't have by its tags and authors."""
        return self.content.vectorise([tokens(book["tags"], book["authors"])])

    def suggestion(self, index: int, reason: str | None = None) -> Suggestion:
        return Suggestion(**self.books[index], reason=reason)

    def pick(self, scores: np.ndarray, count: int, skip: set[int]) -> list[int]:
        """The best books, with no author filling the list."""
        chosen, authors = [], {}
        for index in np.argsort(-scores):
            author = normalise(self.books[index]["authors"][0])
            if index in skip or not scores[index] > 0 or authors.get(author, 0) >= PER_AUTHOR:
                continue
            authors[author] = authors.get(author, 0) + 1
            chosen.append(int(index))
            if len(chosen) == count:
                break
        return chosen


_cache: tuple[float, Engine] | None = None
_lock = threading.Lock()


def engine() -> Engine | None:
    """Load the model once, and again after retraining."""
    global _cache
    path = config.MODEL_DIR / "catalogue.json"
    if not path.is_file():
        return None
    with _lock:
        changed = path.stat().st_mtime
        if _cache is None or _cache[0] != changed:
            _cache = (changed, Engine(config.MODEL_DIR))
        return _cache[1]


def recommend(library: dict[str, dict], dismissed: set[int], count: int = 30) -> Recommendations:
    model = engine()
    if model is None:
        return Recommendations(basis="untrained")

    owned: set[int] = set()
    rated: dict[int, float] = {}
    outside: list[dict] = []  # liked, but not among the 10,000
    liked: list[tuple[int, dict]] = []
    for book in library.values():
        index = model.find(book)
        if index is not None:
            owned.add(index)
            if book["rating"]:
                rated[index] = book["rating"]
                if book["rating"] >= LIKED:
                    liked.append((index, book))
        elif (book["rating"] or 0) >= LIKED:
            outside.append(book)
    skip = owned | {model.by_id[id] for id in dismissed if id in model.by_id}

    total = len(liked) + len(outside)
    if total < ENOUGH_LIKES:
        items = [model.suggestion(index) for index in model.pick(model.counts, count, skip)]
        return Recommendations(basis="popular", liked=total, items=items)

    scores = np.zeros(len(model.books), dtype=np.float32)
    if liked:
        row = sparse.csr_matrix(
            (list(rated.values()), ([0] * len(rated), list(rated))),
            shape=(1, len(model.books)),
            dtype=np.float32,
        )
        personal = model.factors.score(row)[0]
        scores += len(liked) / total * personal / max(personal.max(), 1e-9)
    if outside:
        profile = sum(model.describe(book) for book in outside)
        similar_topics = (profile @ model.content.vectors.T).toarray()[0]
        scores += len(outside) / total * similar_topics / max(similar_topics.max(), 1e-9)

    items = []
    for index in model.pick(scores, count, skip):
        reason = None
        if liked:
            closeness = [float(model.directions[index] @ model.directions[i]) for i, _ in liked]
            _, source = liked[int(np.argmax(closeness))]
            reason = f"Because you liked {source['title']}"
        items.append(model.suggestion(index, reason))
    return Recommendations(basis="personal", liked=total, items=items)


def similar(book: dict, count: int = 8) -> Recommendations:
    model = engine()
    if model is None:
        return Recommendations(basis="untrained")
    index = model.find(book)
    if index is None:
        scores, skip = (model.describe(book) @ model.content.vectors.T).toarray()[0], set()
    else:
        scores, skip = model.directions @ model.directions[index], {index}
    items = [model.suggestion(found) for found in model.pick(scores, count, skip)]
    return Recommendations(basis="personal", items=items)
