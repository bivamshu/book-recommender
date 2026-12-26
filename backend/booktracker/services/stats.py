from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Book, Goal, Read
from ..schemas import YearStats


def year_stats(session: Session, year: int) -> YearStats:
    rows = session.execute(
        select(Read.finished_on, Book.id, Book.pages, Book.rating)
        .join(Book, Book.id == Read.book_id)
        .where(
            Read.finished_on.between(date(year, 1, 1), date(year, 12, 31)),
            Read.abandoned.is_(False),
        )
    ).all()
    by_month = [0] * 12
    for row in rows:
        by_month[row.finished_on.month - 1] += 1
    # A reread counts as another finished book, but its rating counts once.
    ratings = {row.id: row.rating for row in rows if row.rating is not None}
    goal = session.get(Goal, year)
    return YearStats(
        year=year,
        goal=goal.target if goal else None,
        books_finished=len(rows),
        pages_read=sum(row.pages or 0 for row in rows),
        average_rating=round(sum(ratings.values()) / len(ratings), 2) if ratings else None,
        by_month=by_month,
    )
