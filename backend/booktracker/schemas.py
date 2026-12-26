"""Shapes of the JSON the API accepts and returns."""

from datetime import date, datetime
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints, model_validator

from .models import Status


def _half_star(value: float) -> float:
    if value * 2 != int(value * 2):
        raise ValueError("ratings go in half-star steps")
    return value


Rating = Annotated[float, Field(ge=0.5, le=5), AfterValidator(_half_star)]
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
Page = Annotated[int, Field(ge=0, le=100_000)]
Year = Annotated[int, Field(ge=1, le=9999)]


class BookFields(BaseModel):
    series: str | None = None
    series_position: str | None = None
    isbn13: str | None = None
    cover_url: str | None = None
    publisher: str | None = None
    published_year: int | None = None
    pages: Annotated[int, Field(ge=1, le=100_000)] | None = None
    rating: Rating | None = None
    review: str | None = None
    private_notes: str | None = None


class BookCreate(BookFields):
    title: Text
    authors: list[Text] = []
    tags: list[Text] = []
    status: Status = Status.WANT
    openlibrary_key: str | None = None


class BookUpdate(BookFields):
    """Only the fields present in the request are changed."""

    title: Text = ""
    authors: list[Text] = []
    tags: list[Text] = []
    status: Status = Status.WANT


class ReadIn(BaseModel):
    started_on: date | None = None
    finished_on: date | None = None
    abandoned: bool = False

    @model_validator(mode="after")
    def in_order(self):
        if self.started_on and self.finished_on and self.finished_on < self.started_on:
            raise ValueError("a read can't finish before it starts")
        return self


class ReadOut(ReadIn):
    model_config = ConfigDict(from_attributes=True)
    id: int


class BookOut(BookFields):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    authors: list[str]
    tags: list[str]
    status: Status
    current_page: int
    openlibrary_key: str | None
    goodreads_id: int | None
    reads: list[ReadOut]
    added_at: datetime


class ProgressIn(BaseModel):
    page: Page


class AnnotationIn(BaseModel):
    quote: Text | None = None
    note: Text | None = None
    chapter: str | None = None
    page: Page | None = None

    @model_validator(mode="after")
    def not_empty(self):
        if not self.quote and not self.note:
            raise ValueError("an annotation needs a quote or a note")
        return self


class AnnotationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    book_id: int
    source: str
    quote: str | None
    note: str | None
    chapter: str | None
    page: int | None
    created_at: datetime


class LookupResult(BaseModel):
    openlibrary_key: str
    title: str
    authors: list[str]
    published_year: int | None
    pages: int | None
    cover_url: str | None
    # Set when this book is already in the library.
    book_id: int | None = None


class GoalIn(BaseModel):
    target: Annotated[int, Field(ge=1, le=10_000)]


class TagCount(BaseModel):
    name: str
    books: int


class YearStats(BaseModel):
    year: int
    goal: int | None
    books_finished: int
    pages_read: int
    average_rating: float | None
    by_month: list[int]


class ImportReport(BaseModel):
    added: int
    updated: int
    unchanged: int
    skipped: list[str]
