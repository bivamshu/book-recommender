"""Load Goodbooks-10k: 6 million ratings of 10,000 popular books."""

import csv
import re
from dataclasses import dataclass
from pathlib import Path

import httpx
import numpy as np
from scipy import sparse

from ..matching import normalise
from ..services.goodreads import split_series

SOURCE = "https://raw.githubusercontent.com/zygmuntz/goodbooks-10k/master"
FILES = ["books.csv", "tags.csv", "book_tags.csv", "ratings.csv"]
# Shelves that say something about the reader, not the book.
NOT_TOPICS = re.compile(
    r"read|own|shelf|library|kindle|ebook|e-book|audio|wish|buy|bought|favou?rite|default|"
    r"book-?club|borrow|abandon|finish|dnf|star|^my-|books?-i|to-|^\d|calibre|currently|^books?$|"
    r"^all-time|have|paperback|hardcover|reviewed|maybe|^i-|series"
)


def download(folder: Path) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    for name in FILES:
        path = folder / name
        if path.exists():
            continue
        print(f"Downloading {name}...")
        temporary = path.with_suffix(".part")
        with httpx.stream("GET", f"{SOURCE}/{name}", timeout=60, follow_redirects=True) as reply:
            reply.raise_for_status()
            with temporary.open("wb") as file:
                for chunk in reply.iter_bytes():
                    file.write(chunk)
        temporary.replace(path)


@dataclass
class Dataset:
    books: list[dict]
    ratings: sparse.csr_matrix  # users x books, 1 to 5, 0 = not rated


def tokens(tags: list[str], authors: list[str]) -> list[str]:
    """The words describing a book. Used for the catalogue and for your own books."""
    topics = [tag.strip().lower().replace(" ", "-") for tag in tags]
    return [t for t in topics if t and not NOT_TOPICS.search(t)] + [
        f"author:{normalise(name)}" for name in authors
    ]


def load(folder: Path) -> Dataset:
    def rows(name: str):
        with (folder / name).open(encoding="utf-8", newline="") as file:
            yield from csv.DictReader(file)

    tag_names = {row["tag_id"]: row["tag_name"] for row in rows("tags.csv")}
    book_tags: dict[str, list[tuple[int, str]]] = {}
    for row in rows("book_tags.csv"):
        entry = (int(row["count"]), tag_names[row["tag_id"]])
        book_tags.setdefault(row["goodreads_book_id"], []).append(entry)

    books = []
    for row in rows("books.csv"):
        title, series, position = split_series(row["title"])
        tags = sorted(book_tags.get(row["goodreads_book_id"], []), reverse=True)
        year = row["original_publication_year"]
        cover = row["image_url"]
        books.append(
            {
                "goodreads_id": int(row["goodreads_book_id"]),
                "best_id": int(row["best_book_id"]),
                "title": title,
                "series": series,
                "series_position": position,
                "original_title": row["original_title"],
                "authors": [name.strip() for name in row["authors"].split(",") if name.strip()],
                "published_year": int(float(year)) if year else None,
                "cover_url": None if "nophoto" in cover else cover,
                "average_rating": float(row["average_rating"]),
                "tags": [name for count, name in tags if count > 0],
            }
        )
    table = np.loadtxt(folder / "ratings.csv", delimiter=",", skiprows=1, dtype=np.int32)
    ratings = sparse.csr_matrix(
        (table[:, 2].astype(np.float32), (table[:, 0] - 1, table[:, 1] - 1)),
        shape=(table[:, 0].max(), len(books)),
    )
    return Dataset(books, ratings)
