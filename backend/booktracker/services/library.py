"""Rules about books that don't depend on HTTP."""

from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Author, Book, BookAuthor, Read, Status, Tag


def _unique(names: list[str]) -> list[str]:
    return list(dict.fromkeys(cleaned for name in names if (cleaned := " ".join(name.split()))))


def _get_or_create(session: Session, model: type[Author] | type[Tag], name: str):
    row = session.scalar(select(model).where(model.name == name))
    if row is None:
        row = model(name=name)
        session.add(row)
        session.flush()
    return row


def set_authors(session: Session, book: Book, names: list[str]) -> None:
    wanted = [_get_or_create(session, Author, name) for name in _unique(names)]
    existing = {link.author.id: link for link in book.author_links}
    links = []
    for position, author in enumerate(wanted):
        link = existing.get(author.id) or BookAuthor(author=author)
        link.position = position
        links.append(link)
    book.author_links = links


def set_tags(session: Session, book: Book, names: list[str]) -> None:
    lowered = _unique([name.lower() for name in names])
    book.tag_rows = [_get_or_create(session, Tag, name) for name in lowered]


def set_status(book: Book, status: Status, today: date) -> None:
    """Change status and keep the reading history in step.

    Dates are only recorded when we saw the event happen. Marking a book "read"
    without having been "reading" it adds no date, because it may have been
    finished years ago and would wrongly count towards this year's goal.
    """
    previous = book.status
    if status == previous:
        return
    book.status = status
    open_read = next((read for read in book.reads if read.finished_on is None), None)

    if status == Status.READING and open_read is None:
        last = book.reads[-1] if book.reads else None
        if last and last.finished_on == today:
            # Finished and restarted on one day: almost certainly a misclick.
            last.finished_on = None
            last.abandoned = False
        else:
            book.reads.append(Read(started_on=today))
            if previous == Status.READ:
                book.current_page = 0
    elif status in (Status.READ, Status.DNF) and open_read is not None:
        open_read.finished_on = today
        open_read.abandoned = status == Status.DNF


def find_by_title(session: Session, title: str, author: str | None) -> Book | None:
    """Match on title and first author, ignoring (ASCII) case."""
    candidates = session.scalars(select(Book).where(func.lower(Book.title) == func.lower(title)))
    for book in candidates:
        first = book.authors[0] if book.authors else None
        if (first or "").casefold() == (author or "").casefold():
            return book
    return None
