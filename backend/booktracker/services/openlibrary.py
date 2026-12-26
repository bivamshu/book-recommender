"""Book search through Open Library's public API."""

import re

import httpx
from pydantic import BaseModel

SEARCH_URL = "https://openlibrary.org/search.json"
FIELDS = "key,title,author_name,first_publish_year,number_of_pages_median,cover_i"


HEADERS = {"User-Agent": "booktracker/0.2"}


class LookupResult(BaseModel):
    openlibrary_key: str
    title: str
    authors: list[str]
    published_year: int | None
    pages: int | None
    cover_url: str | None


def parse_result(doc: dict) -> LookupResult:
    cover = doc.get("cover_i")
    return LookupResult(
        openlibrary_key=doc["key"],
        title=doc["title"],
        authors=doc.get("author_name", []),
        published_year=doc.get("first_publish_year"),
        pages=doc.get("number_of_pages_median") or None,
        cover_url=f"https://covers.openlibrary.org/b/id/{cover}-M.jpg" if cover else None,
    )


def search(query: str, limit: int = 12) -> list[LookupResult]:
    response = httpx.get(
        SEARCH_URL,
        params={"q": query, "limit": limit, "fields": FIELDS},
        headers=HEADERS,
        timeout=15,
    )
    response.raise_for_status()
    return [parse_result(doc) for doc in response.json()["docs"] if doc.get("title")]


def description(key: str) -> str | None:
    """The blurb for a work such as /works/OL893415W."""
    if not re.fullmatch(r"/works/OL\d+W", key):
        return None
    response = httpx.get(
        f"https://openlibrary.org{key}.json", headers=HEADERS, timeout=15, follow_redirects=True
    )
    response.raise_for_status()
    value = response.json().get("description")
    text = value.get("value") if isinstance(value, dict) else value
    # Some entries end with a rule followed by links to other editions.
    return re.split(r"\r?\n-{4,}", text)[0].strip() or None if text else None
