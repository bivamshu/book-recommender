"""The database schema. Chapter 3 of the textbook explains each choice."""

from datetime import UTC, date, datetime
from enum import StrEnum

from sqlalchemy import CheckConstraint, Column, ForeignKey, MetaData, String, Table, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def utcnow() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)


class Base(DeclarativeBase):
    # Named constraints can be changed by later migrations; anonymous ones can't.
    metadata = MetaData(
        naming_convention={
            "ix": "ix_%(column_0_label)s",
            "uq": "uq_%(table_name)s_%(column_0_name)s",
            "ck": "ck_%(table_name)s_%(constraint_name)s",
            "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
            "pk": "pk_%(table_name)s",
        }
    )


class Status(StrEnum):
    WANT = "want"
    READING = "reading"
    READ = "read"
    DNF = "dnf"


class BookAuthor(Base):
    __tablename__ = "book_authors"

    book_id: Mapped[int] = mapped_column(
        ForeignKey("books.id", ondelete="CASCADE"), primary_key=True
    )
    author_id: Mapped[int] = mapped_column(
        ForeignKey("authors.id", ondelete="CASCADE"), primary_key=True
    )
    position: Mapped[int]
    author: Mapped["Author"] = relationship()


book_tags = Table(
    "book_tags",
    Base.metadata,
    Column("book_id", ForeignKey("books.id", ondelete="CASCADE"), primary_key=True),
    Column("tag_id", ForeignKey("tags.id", ondelete="CASCADE"), primary_key=True),
)


class Author(Base):
    __tablename__ = "authors"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String, unique=True)


class Tag(Base):
    __tablename__ = "tags"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String, unique=True)


class Book(Base):
    __tablename__ = "books"
    __table_args__ = (
        CheckConstraint("rating IS NULL OR (rating >= 0.5 AND rating <= 5)", name="rating"),
        CheckConstraint("status IN ('want', 'reading', 'read', 'dnf')", name="status"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str]
    series: Mapped[str | None]
    series_position: Mapped[str | None]
    isbn13: Mapped[str | None] = mapped_column(index=True)
    openlibrary_key: Mapped[str | None] = mapped_column(unique=True)
    goodreads_id: Mapped[int | None] = mapped_column(unique=True)
    cover_url: Mapped[str | None]
    publisher: Mapped[str | None]
    published_year: Mapped[int | None]
    pages: Mapped[int | None]

    status: Mapped[str] = mapped_column(default=Status.WANT, index=True)
    current_page: Mapped[int] = mapped_column(default=0)
    rating: Mapped[float | None]
    review: Mapped[str | None] = mapped_column(Text)
    private_notes: Mapped[str | None] = mapped_column(Text)
    added_at: Mapped[datetime] = mapped_column(default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(default=utcnow, onupdate=utcnow)

    author_links: Mapped[list[BookAuthor]] = relationship(
        order_by=BookAuthor.position, cascade="all, delete-orphan", lazy="selectin"
    )
    tag_rows: Mapped[list[Tag]] = relationship(
        secondary=book_tags, order_by=Tag.name, lazy="selectin"
    )
    reads: Mapped[list["Read"]] = relationship(
        order_by="Read.id", cascade="all, delete-orphan", lazy="selectin"
    )
    progress_events: Mapped[list["ProgressEvent"]] = relationship(cascade="all, delete-orphan")
    annotations: Mapped[list["Annotation"]] = relationship(cascade="all, delete-orphan")
    files: Mapped[list["BookFile"]] = relationship(cascade="all, delete-orphan")

    @property
    def authors(self) -> list[str]:
        return [link.author.name for link in self.author_links]

    @property
    def tags(self) -> list[str]:
        return [tag.name for tag in self.tag_rows]


class Read(Base):
    """One pass through a book. Rereading adds another row."""

    __tablename__ = "reads"

    id: Mapped[int] = mapped_column(primary_key=True)
    book_id: Mapped[int] = mapped_column(ForeignKey("books.id", ondelete="CASCADE"), index=True)
    started_on: Mapped[date | None]
    # Empty while the read is still in progress.
    finished_on: Mapped[date | None] = mapped_column(index=True)
    abandoned: Mapped[bool] = mapped_column(default=False)


class ProgressEvent(Base):
    __tablename__ = "progress_events"

    id: Mapped[int] = mapped_column(primary_key=True)
    book_id: Mapped[int] = mapped_column(ForeignKey("books.id", ondelete="CASCADE"), index=True)
    page: Mapped[int]
    at: Mapped[datetime] = mapped_column(default=utcnow)


class Annotation(Base):
    """A highlight, a note, or both, from any source."""

    __tablename__ = "annotations"

    id: Mapped[int] = mapped_column(primary_key=True)
    book_id: Mapped[int] = mapped_column(ForeignKey("books.id", ondelete="CASCADE"), index=True)
    source: Mapped[str] = mapped_column(default="manual")
    # Stable identity within an external source, so re-imports skip duplicates.
    source_key: Mapped[str | None] = mapped_column(unique=True)
    quote: Mapped[str | None] = mapped_column(Text)
    note: Mapped[str | None] = mapped_column(Text)
    chapter: Mapped[str | None]
    page: Mapped[int | None]
    # Position in a file: an EPUB CFI, or PDF page and rectangles as JSON.
    locator: Mapped[str | None] = mapped_column(Text)
    color: Mapped[str | None]
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class BookFile(Base):
    """An EPUB or PDF stored under the data folder. Used from step 3."""

    __tablename__ = "book_files"

    id: Mapped[int] = mapped_column(primary_key=True)
    book_id: Mapped[int] = mapped_column(ForeignKey("books.id", ondelete="CASCADE"), index=True)
    format: Mapped[str]
    path: Mapped[str]
    sha256: Mapped[str] = mapped_column(unique=True)
    last_locator: Mapped[str | None] = mapped_column(Text)
    added_at: Mapped[datetime] = mapped_column(default=utcnow)


class Goal(Base):
    __tablename__ = "goals"

    year: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    target: Mapped[int]
