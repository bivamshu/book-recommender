"""Import a Goodreads library export (My Books > Import and export)."""

import csv
import html
import io
import re
from datetime import date, datetime

from pydantic import BaseModel

from ..matching import book_key
from ..sync import Writer

SHELVES = {
    "to-read": "want",
    "currently-reading": "reading",
    "read": "read",
    "dnf": "dnf",
    "did-not-finish": "dnf",
    "abandoned": "dnf",
}
SERIES = re.compile(r"^(?P<title>.+?)\s+\((?P<series>[^()]+?),?\s+#(?P<position>[^()]+)\)$")


class ImportReport(BaseModel):
    added: int = 0
    updated: int = 0
    unchanged: int = 0
    # In the file, but deleted from this library earlier.
    deleted: int = 0
    skipped: list[str] = []


class NotAGoodreadsExport(ValueError):
    pass


def split_series(title: str) -> tuple[str, str | None, str | None]:
    """'Dune (Dune, #1)' -> ('Dune', 'Dune', '1')"""
    match = SERIES.match(title)
    if not match:
        return title, None, None
    return match["title"], match["series"], match["position"]


def clean_isbn(value: str) -> str | None:
    # Goodreads writes ="9780441172719" so spreadsheets keep it as text.
    return re.sub(r"[^0-9Xx]", "", value) or None


def clean_review(value: str) -> str | None:
    text = re.sub(r"<br\s*/?>", "\n", value)
    text = re.sub(r"</?[a-zA-Z][^>]*>", "", text)
    return html.unescape(text).strip() or None


def parse_date(value: str) -> date | None:
    if not value.strip():
        return None
    try:
        return datetime.strptime(value.strip(), "%Y/%m/%d").date()
    except ValueError:
        raise ValueError(f"{value.strip()!r} isn't a date like 2024/03/09") from None


def parse_int(value: str) -> int | None:
    return int(value) if value.strip() else None


def parse_row(row: dict[str, str]) -> dict:
    title, series, position = split_series(row["Title"].strip())
    if not title:
        raise ValueError("no title")
    exclusive = row["Exclusive Shelf"].strip()
    authors = [row["Author"], *row.get("Additional Authors", "").split(",")]
    tags = [tag.strip() for tag in row.get("Bookshelves", "").split(",")]
    isbn13 = clean_isbn(row.get("ISBN13", ""))
    return {
        "authors": list(dict.fromkeys(" ".join(name.split()) for name in authors if name.strip())),
        # The exclusive shelf becomes the status. Keep it as a tag only if it's custom.
        "tags": sorted({tag.lower() for tag in (*tags, exclusive) if tag and tag not in SHELVES}),
        "status": SHELVES.get(exclusive, "want"),
        "finished_on": parse_date(row.get("Date Read", "")),
        "added_on": parse_date(row.get("Date Added", "")),
        "fields": {
            "title": title,
            "series": series,
            "series_position": position,
            "goodreads_id": int(row["Book Id"]),
            "isbn13": isbn13,
            "cover_url": (
                f"https://covers.openlibrary.org/b/isbn/{isbn13}-M.jpg?default=false"
                if isbn13
                else None
            ),
            "publisher": row.get("Publisher", "").strip() or None,
            "published_year": parse_int(row.get("Original Publication Year", ""))
            or parse_int(row.get("Year Published", "")),
            "pages": parse_int(row.get("Number of Pages", "")) or None,
            # Goodreads uses 0 for "not rated".
            "rating": parse_int(row.get("My Rating", "")) or None,
            "review": clean_review(row.get("My Review", "")),
            "private_notes": clean_review(row.get("Private Notes", "")),
        },
    }


def _add(writer: Writer, id: str, parsed: dict) -> None:
    added_on = parsed["added_on"] or date.today()
    writer.put(
        "book",
        id,
        **parsed["fields"],
        authors=parsed["authors"],
        tags=parsed["tags"],
        status=parsed["status"],
        progress=100 if parsed["status"] == "read" else 0,
        added_at=f"{added_on.isoformat()}T00:00:00Z",
    )
    finished = parsed["finished_on"]
    if parsed["status"] == "reading":
        writer.put("read", f"{id}:import", book_id=id)
    elif finished:
        writer.put(
            "read",
            f"{id}:import",
            book_id=id,
            finished_on=finished.isoformat(),
            abandoned=parsed["status"] == "dnf",
        )


def import_csv(writer: Writer, content: bytes, restore_deleted: bool = False) -> ImportReport:
    """Add new books and fill gaps in existing ones. Local edits always win."""
    try:
        reader = csv.DictReader(io.StringIO(content.decode("utf-8-sig"), newline=""))
        headers = set(reader.fieldnames or [])
    except (UnicodeDecodeError, csv.Error) as error:
        raise NotAGoodreadsExport("That file isn't a readable CSV.") from error
    if not {"Book Id", "Title", "Author", "Exclusive Shelf"} <= headers:
        raise NotAGoodreadsExport("That CSV doesn't have Goodreads' columns.")

    by_goodreads, by_isbn, by_title = {}, {}, {}
    for book in writer.all("book"):
        by_goodreads[book.data["goodreads_id"]] = book
        by_isbn[book.data["isbn13"]] = book
        by_title[book_key(book.data["title"], book.data["authors"])] = book

    report = ImportReport()
    for number, row in enumerate(reader, start=1):
        try:
            parsed = parse_row({key: value or "" for key, value in row.items() if key})
        except ValueError as error:
            report.skipped.append(f"Row {number} ({row.get('Title') or 'untitled'}): {error}")
            continue

        fields = parsed["fields"]
        book = by_goodreads.get(fields["goodreads_id"])
        if book is None:
            book = (fields["isbn13"] and by_isbn.get(fields["isbn13"])) or by_title.get(
                book_key(fields["title"], parsed["authors"])
            )
            # A different Goodreads id means a different edition, which is its own entry.
            if book and book.data["goodreads_id"] is not None:
                book = None

        id = f"gr-{fields['goodreads_id']}"
        if book is None:
            if writer.get("book", id) and not restore_deleted:
                report.deleted += 1
                continue
            _add(writer, id, parsed)
            by_goodreads[fields["goodreads_id"]] = writer.get("book", id)
            report.added += 1
            continue
        gaps = {
            name: value
            for name, value in fields.items()
            if value is not None and book.data[name] is None
        }
        if gaps:
            writer.put("book", book.id, **gaps)
            report.updated += 1
        else:
            report.unchanged += 1
    return report
