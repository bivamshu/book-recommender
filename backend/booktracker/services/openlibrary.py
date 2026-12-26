"""Book search through Open Library's public API."""

import httpx

from ..schemas import LookupResult

SEARCH_URL = "https://openlibrary.org/search.json"
FIELDS = "key,title,author_name,first_publish_year,number_of_pages_median,cover_i"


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
        headers={"User-Agent": "booktracker/0.1"},
        timeout=15,
    )
    response.raise_for_status()
    return [parse_result(doc) for doc in response.json()["docs"] if doc.get("title")]
