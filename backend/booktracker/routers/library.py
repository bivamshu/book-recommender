"""Lookup, imports, goals and stats."""

from typing import Annotated

import httpx
from fastapi import APIRouter, HTTPException, Query, UploadFile
from sqlalchemy import select

from ..models import Book, Goal
from ..schemas import GoalIn, ImportReport, LookupResult, Year, YearStats
from ..services import goodreads, openlibrary
from ..services.stats import year_stats
from .books import Db

router = APIRouter(prefix="/api", tags=["library"])


@router.get("/lookup", response_model=list[LookupResult])
def lookup(session: Db, q: Annotated[str, Query(min_length=2)]):
    try:
        results = openlibrary.search(q)
    except httpx.HTTPError as error:
        raise HTTPException(502, "Open Library isn't responding. Try again shortly.") from error
    keys = [result.openlibrary_key for result in results]
    owned = dict(
        session.execute(
            select(Book.openlibrary_key, Book.id).where(Book.openlibrary_key.in_(keys))
        ).all()
    )
    for result in results:
        result.book_id = owned.get(result.openlibrary_key)
    return results


@router.post("/import/goodreads", response_model=ImportReport)
def import_goodreads(file: UploadFile, session: Db):
    try:
        return goodreads.import_csv(session, file.file.read())
    except goodreads.NotAGoodreadsExport as error:
        raise HTTPException(422, str(error)) from error


@router.get("/stats/{year}", response_model=YearStats)
def get_stats(year: Year, session: Db):
    return year_stats(session, year)


@router.put("/goals/{year}", response_model=YearStats)
def set_goal(year: Year, data: GoalIn, session: Db):
    session.merge(Goal(year=year, target=data.target))
    session.commit()
    return year_stats(session, year)
