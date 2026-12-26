"""The shape of each kind of synced record. Mirrored in frontend/src/data/types.ts.

Every field has a default, so a field added later needs no migration: older
records simply read as the default.
"""

from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field


def _half_star(value: float) -> float:
    if value * 2 != int(value * 2):
        raise ValueError("ratings go in half-star steps")
    return value


Rating = Annotated[float, Field(ge=0.5, le=5), AfterValidator(_half_star)]
Percent = Annotated[float, Field(ge=0, le=100)]
Day = Annotated[str, Field(pattern=r"^\d{4}-\d{2}-\d{2}$")]
Status = Literal["want", "reading", "read", "dnf"]


class Kind(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Book(Kind):
    title: str = ""
    authors: list[str] = []
    tags: list[str] = []
    series: str | None = None
    series_position: str | None = None
    isbn13: str | None = None
    openlibrary_key: str | None = None
    goodreads_id: int | None = None
    cover_url: str | None = None
    description: str | None = None
    publisher: str | None = None
    published_year: int | None = None
    pages: int | None = None
    status: Status = "want"
    progress: Percent = 0
    rating: Rating | None = None
    review: str | None = None
    private_notes: str | None = None
    added_at: str = ""


class Read(Kind):
    """One pass through a book. No finished_on means it's still in progress."""

    book_id: str = ""
    started_on: Day | None = None
    finished_on: Day | None = None
    abandoned: bool = False


class Annotation(Kind):
    book_id: str = ""
    file_id: str | None = None
    type: Literal["highlight", "note", "bookmark"] = "note"
    source: str = "app"
    quote: str | None = None
    note: str | None = None
    # The note as Moon+ last sent it, so edits made here can be told apart.
    imported_note: str | None = None
    chapter: str | None = None
    page: int | None = None
    percent: Percent | None = None
    # Where it is in the file: an EPUB CFI, or JSON with a PDF page and rectangles.
    locator: str | None = None
    color: str | None = None
    created_at: str = ""


class File(Kind):
    """An EPUB or PDF, and the reading position in it."""

    book_id: str = ""
    format: Literal["epub", "pdf"] = "epub"
    name: str = ""
    size: int = 0
    locator: str | None = None
    percent: Percent = 0


class Session(Kind):
    """Progress through one book on one day. The id is book id + ':' + day."""

    book_id: str = ""
    day: Day | None = None
    from_percent: Percent = 0
    to_percent: Percent = 0


class Goal(Kind):
    """The id is the year."""

    target: Annotated[int, Field(ge=1, le=10_000)] | None = None


class Dismissal(Kind):
    """A recommendation marked "not interested". The id is its Goodreads id."""

    title: str = ""


class Conflict(Kind):
    """The losing version of text that was edited on two devices."""

    kind: str = ""
    record_id: str = ""
    field: str = ""
    text: str | None = None
    created_at: str = ""


KINDS: dict[str, type[Kind]] = {
    "book": Book,
    "read": Read,
    "annotation": Annotation,
    "file": File,
    "session": Session,
    "goal": Goal,
    "dismissal": Dismissal,
    "conflict": Conflict,
}

# Losing a version of these would lose writing, so clashes keep both.
TEXT_FIELDS = {("book", "review"), ("book", "private_notes"), ("annotation", "note")}
