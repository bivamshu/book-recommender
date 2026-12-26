from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..db import get_session
from ..models import (
    Annotation,
    Author,
    Book,
    BookAuthor,
    ProgressEvent,
    Read,
    Status,
    Tag,
    book_tags,
)
from ..schemas import (
    AnnotationIn,
    AnnotationOut,
    BookCreate,
    BookOut,
    BookUpdate,
    ProgressIn,
    ReadIn,
    TagCount,
)
from ..services.library import set_authors, set_status, set_tags

router = APIRouter(prefix="/api", tags=["books"])
Db = Annotated[Session, Depends(get_session)]


def get_book(book_id: int, session: Db) -> Book:
    book = session.get(Book, book_id)
    if book is None:
        raise HTTPException(404, "Book not found")
    return book


CurrentBook = Annotated[Book, Depends(get_book)]

SORTS = {
    "added": (Book.added_at.desc(), Book.id.desc()),
    "title": (func.lower(Book.title), Book.id),
    "rating": (Book.rating.desc().nulls_last(), func.lower(Book.title)),
}


@router.get("/books", response_model=list[BookOut])
def list_books(
    session: Db,
    status: Status | None = None,
    tag: str | None = None,
    q: str | None = None,
    sort: Literal["added", "title", "rating"] = "added",
):
    query = select(Book).order_by(*SORTS[sort])
    if status:
        query = query.where(Book.status == status)
    if tag:
        query = query.where(Book.tag_rows.any(Tag.name == tag))
    if q:
        query = query.where(
            or_(
                Book.title.icontains(q, autoescape=True),
                Book.series.icontains(q, autoescape=True),
                Book.author_links.any(
                    BookAuthor.author.has(Author.name.icontains(q, autoescape=True))
                ),
            )
        )
    return session.scalars(query).all()


@router.post("/books", response_model=BookOut, status_code=201)
def create_book(data: BookCreate, session: Db):
    if data.openlibrary_key and session.scalar(
        select(Book.id).where(Book.openlibrary_key == data.openlibrary_key)
    ):
        raise HTTPException(409, "That book is already in your library")
    book = Book(**data.model_dump(exclude={"authors", "tags", "status"}), status=Status.WANT)
    session.add(book)
    set_authors(session, book, data.authors)
    set_tags(session, book, data.tags)
    set_status(book, data.status, date.today())
    session.commit()
    return book


@router.get("/books/{book_id}", response_model=BookOut)
def read_book(book: CurrentBook):
    return book


@router.patch("/books/{book_id}", response_model=BookOut)
def update_book(book: CurrentBook, data: BookUpdate, session: Db):
    changes = data.model_dump(exclude_unset=True)
    if "authors" in changes:
        set_authors(session, book, changes.pop("authors"))
    if "tags" in changes:
        set_tags(session, book, changes.pop("tags"))
    if "status" in changes:
        set_status(book, changes.pop("status"), date.today())
    for name, value in changes.items():
        setattr(book, name, value)
    session.commit()
    return book


@router.delete("/books/{book_id}", status_code=204)
def delete_book(book: CurrentBook, session: Db):
    session.delete(book)
    session.commit()


@router.post("/books/{book_id}/progress", response_model=BookOut)
def log_progress(book: CurrentBook, data: ProgressIn, session: Db):
    if book.pages and data.page > book.pages:
        raise HTTPException(422, f"This book has {book.pages} pages")
    if book.status != Status.READING:
        set_status(book, Status.READING, date.today())
    book.current_page = data.page
    book.progress_events.append(ProgressEvent(page=data.page))
    session.commit()
    return book


@router.post("/books/{book_id}/reads", response_model=BookOut, status_code=201)
def add_read(book: CurrentBook, data: ReadIn, session: Db):
    book.reads.append(Read(**data.model_dump()))
    session.commit()
    return book


def _get_read(book: Book, read_id: int) -> Read:
    for read in book.reads:
        if read.id == read_id:
            return read
    raise HTTPException(404, "Read not found")


@router.put("/books/{book_id}/reads/{read_id}", response_model=BookOut)
def update_read(book: CurrentBook, read_id: int, data: ReadIn, session: Db):
    read = _get_read(book, read_id)
    for name, value in data.model_dump().items():
        setattr(read, name, value)
    session.commit()
    return book


@router.delete("/books/{book_id}/reads/{read_id}", response_model=BookOut)
def delete_read(book: CurrentBook, read_id: int, session: Db):
    book.reads.remove(_get_read(book, read_id))
    session.commit()
    return book


@router.get("/books/{book_id}/annotations", response_model=list[AnnotationOut])
def list_annotations(book: CurrentBook, session: Db):
    return session.scalars(
        select(Annotation)
        .where(Annotation.book_id == book.id)
        .order_by(Annotation.page.nulls_last(), Annotation.id)
    ).all()


@router.post("/books/{book_id}/annotations", response_model=AnnotationOut, status_code=201)
def add_annotation(book: CurrentBook, data: AnnotationIn, session: Db):
    annotation = Annotation(book_id=book.id, **data.model_dump())
    session.add(annotation)
    session.commit()
    return annotation


@router.delete("/annotations/{annotation_id}", status_code=204)
def delete_annotation(annotation_id: int, session: Db):
    annotation = session.get(Annotation, annotation_id)
    if annotation is None:
        raise HTTPException(404, "Annotation not found")
    session.delete(annotation)
    session.commit()


@router.get("/tags", response_model=list[TagCount])
def list_tags(session: Db):
    rows = session.execute(
        select(Tag.name, func.count())
        .join(book_tags, book_tags.c.tag_id == Tag.id)
        .group_by(Tag.id)
        .order_by(Tag.name)
    )
    return [TagCount(name=name, books=books) for name, books in rows]


@router.get("/annotations", response_model=list[AnnotationOut])
def search_annotations(session: Db, q: Annotated[str, Query(min_length=1)]):
    return session.scalars(
        select(Annotation)
        .where(
            or_(
                Annotation.quote.icontains(q, autoescape=True),
                Annotation.note.icontains(q, autoescape=True),
            )
        )
        .order_by(Annotation.id.desc())
        .limit(200)
    ).all()
