"""Import a Goodreads library export (My Books > Import and export)."""

import csv
import html
import io
import re
from datetime import date, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Book, Read, Status
from ..schemas import ImportReport
from .library import find_by_title, set_authors, set_tags

SHELVES = {
    "to-read": Status.WANT,
    "currently-reading": Status.READING,
    "read": Status.READ,
    "dnf": Status.DNF,
    "did-not-finish": Status.DNF,
    "abandoned": Status.DNF,
}
SERIES = re.compile(r"^(?P<title>.+?)\s+\((?P<series>[^()]+?),?\s+#(?P<position>[^()]+)\)$")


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
    return datetime.strptime(value.strip(), "%Y/%m/%d").date() if value.strip() else None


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
        "authors": [" ".join(name.split()) for name in authors if name.strip()],
        # The exclusive shelf becomes the status. Keep it as a tag only if it's custom.
        "tags": [
            tag for tag in {*tags, exclusive} if tag and tag not in SHELVES
        ],
        "status": SHELVES.get(exclusive, Status.WANT),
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


def _find_existing(session: Session, parsed: dict) -> Book | None:
    fields = parsed["fields"]
    book = session.scalar(select(Book).where(Book.goodreads_id == fields["goodreads_id"]))
    if book:
        return book
    if fields["isbn13"]:
        book = session.scalar(select(Book).where(Book.isbn13 == fields["isbn13"]))
    if not book:
        book = find_by_title(session, fields["title"], next(iter(parsed["authors"]), None))
    # A different Goodreads id means a different edition, which is its own entry.
    return book if book and book.goodreads_id is None else None


def import_csv(session: Session, content: bytes) -> ImportReport:
    """Add new books and fill gaps in existing ones. Local edits always win."""
    try:
        reader = csv.DictReader(io.StringIO(content.decode("utf-8-sig"), newline=""))
        headers = set(reader.fieldnames or [])
    except (UnicodeDecodeError, csv.Error) as error:
        raise NotAGoodreadsExport("That file isn't a readable CSV.") from error
    if not {"Book Id", "Title", "Author", "Exclusive Shelf"} <= headers:
        raise NotAGoodreadsExport("That CSV doesn't have Goodreads' columns.")

    report = ImportReport(added=0, updated=0, unchanged=0, skipped=[])
    for number, row in enumerate(reader, start=1):
        try:
            parsed = parse_row({key: value or "" for key, value in row.items() if key})
        except ValueError as error:
            report.skipped.append(f"Row {number} ({row.get('Title') or 'untitled'}): {error}")
            continue

        book = _find_existing(session, parsed)
        if book is None:
            book = Book(**parsed["fields"], status=parsed["status"])
            if parsed["added_on"]:
                book.added_at = datetime.combine(parsed["added_on"], datetime.min.time())
            session.add(book)
            set_authors(session, book, parsed["authors"])
            set_tags(session, book, parsed["tags"])
            if parsed["status"] == Status.READING:
                book.reads.append(Read())
            elif parsed["finished_on"]:
                book.reads.append(
                    Read(
                        finished_on=parsed["finished_on"],
                        abandoned=parsed["status"] == Status.DNF,
                    )
                )
            report.added += 1
        else:
            gaps = {
                name: value
                for name, value in parsed["fields"].items()
                if value is not None and getattr(book, name) is None
            }
            for name, value in gaps.items():
                setattr(book, name, value)
            if gaps:
                report.updated += 1
            else:
                report.unchanged += 1
        session.flush()
    session.commit()
    return report
