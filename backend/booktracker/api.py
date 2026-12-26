"""HTTP endpoints. Everyday edits go through /api/sync; the rest are jobs only
the computer can do."""

from pathlib import PurePath
from typing import Annotated

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy import select

from .db import Library, Record, get_setting, set_setting
from .recommender import serve
from .services import covers, files, goodreads, moonreader, openlibrary
from .sync import SyncRequest, SyncResponse, Writer, now_iso, synchronise

router = APIRouter(prefix="/api")


def get_library(request: Request) -> Library:
    return request.app.state.library


Lib = Annotated[Library, Depends(get_library)]


@router.post("/sync")
def sync(data: SyncRequest, library: Lib) -> SyncResponse:
    with library.write() as session:
        return synchronise(session, data)


@router.get("/lookup")
def lookup(q: Annotated[str, Query(min_length=2)]) -> list[openlibrary.LookupResult]:
    try:
        return openlibrary.search(q)
    except httpx.HTTPError as error:
        raise HTTPException(502, "Open Library isn't responding. Try again shortly.") from error


@router.get("/description")
def description(key: str) -> dict[str, str | None]:
    try:
        return {"description": openlibrary.description(key)}
    except httpx.HTTPError as error:
        raise HTTPException(502, "Open Library isn't responding. Try again shortly.") from error


@router.post("/import/goodreads")
def import_goodreads(
    file: UploadFile, library: Lib, restore_deleted: bool = False
) -> goodreads.ImportReport:
    content = file.file.read()
    try:
        with library.write() as session:
            writer = Writer(session)
            report = goodreads.import_csv(writer, content, restore_deleted)
            writer.finish()
            return report
    except goodreads.NotAGoodreadsExport as error:
        raise HTTPException(422, str(error)) from error


class MoonState(BaseModel):
    folder: str | None
    checked: str | None
    unmatched: list[moonreader.Unmatched]


class MoonFolder(BaseModel):
    folder: str | None


class MoonAssignment(BaseModel):
    source: str
    book_id: str | None


@router.get("/moon")
def moon_state(library: Lib) -> MoonState:
    with library.read() as session:
        return MoonState(
            folder=get_setting(session, "moon_folder"),
            checked=get_setting(session, "moon_checked"),
            unmatched=moonreader.waiting_books(session),
        )


def _moon(library: Library, action) -> moonreader.MoonReport:
    try:
        with library.write() as session:
            writer = Writer(session)
            report = action(writer)
            writer.finish()
            return report or moonreader.MoonReport()
    except moonreader.MoonError as error:
        raise HTTPException(422, str(error)) from error


@router.post("/moon/import")
def moon_import(uploads: list[UploadFile], library: Lib) -> moonreader.MoonReport:
    contents = [(PurePath(file.filename or "").name, file.file.read()) for file in uploads]
    return _moon(library, lambda writer: moonreader.import_files(writer, contents))


@router.put("/moon/folder")
def moon_folder(data: MoonFolder, library: Lib) -> moonreader.MoonReport:
    def save(writer: Writer):
        if data.folder:
            moonreader.find_cache(data.folder)
        set_setting(writer.session, "moon_folder", data.folder or None)
        set_setting(writer.session, "moon_digest", None)
        return moonreader.sync_folder(writer)

    return _moon(library, save)


@router.post("/moon/sync")
def moon_sync(library: Lib) -> moonreader.MoonReport:
    return _moon(library, moonreader.sync_folder)


@router.post("/moon/assign")
def moon_assign(data: MoonAssignment, library: Lib) -> moonreader.MoonReport:
    return _moon(library, lambda writer: moonreader.assign(writer, data.source, data.book_id))


class Uploaded(BaseModel):
    file_id: str
    book_id: str


@router.post("/files", status_code=201)
def upload_file(upload: UploadFile, library: Lib, book_id: str | None = None) -> Uploaded:
    """Attach a file to a book, or make a new book from it."""
    try:
        id, format, size = files.store(upload.file, library.files_dir)
    except files.BadFile as error:
        raise HTTPException(422, str(error)) from error
    name = PurePath((upload.filename or f"book.{format}").replace("\\", "/")).name
    path = library.files_dir / f"{id}.{format}"
    details = files.epub_details(path) if format == "epub" else {}
    cover = details.get("cover")

    with library.write() as session:
        writer = Writer(session)
        existing = writer.get("file", id)
        if existing and not existing.deleted:
            owner = writer.get("book", existing.data["book_id"])
            if owner and not owner.deleted:
                if book_id in (None, owner.id):
                    return Uploaded(file_id=id, book_id=owner.id)
                raise HTTPException(409, f"That file already belongs to “{owner.data['title']}”.")
        if book_id is None:
            book_id = f"file-{id}"
            writer.put(
                "book",
                book_id,
                title=details.get("title") or PurePath(name).stem,
                authors=details.get("authors") or [],
                status="want",
                cover_url=covers.save_cover(library.covers_dir, cover) if cover else None,
                added_at=now_iso(),
            )
        else:
            book = writer.get("book", book_id)
            if book is None or book.deleted:
                raise HTTPException(404, "That book hasn't synced to this computer yet.")
            if cover and not book.data["cover_url"]:
                url = covers.save_cover(library.covers_dir, cover)
                writer.put("book", book_id, cover_url=url)
        writer.put("file", id, book_id=book_id, format=format, name=name, size=size)
        writer.finish()
    return Uploaded(file_id=id, book_id=book_id)


@router.get("/files/{file_id}/content")
def file_content(file_id: str, library: Lib):
    with library.read() as session:
        record = session.get(Record, ("file", file_id))
    path = library.files_dir / f"{file_id}.{record.data['format']}" if record else None
    if path is None or record.deleted or not path.is_file():
        raise HTTPException(404, "That file isn't in the library.")
    return FileResponse(
        path,
        media_type=files.MEDIA_TYPES[record.data["format"]],
        # The id is a hash of the content, so what's behind it can never change.
        headers={"Cache-Control": "private, max-age=31536000, immutable"},
    )


@router.get("/covers/{book_id}")
def cover(book_id: str, library: Lib):
    with library.read() as session:
        record = session.get(Record, ("book", book_id))
    url = record.data["cover_url"] if record else None
    try:
        path = covers.fetch_cover(library.covers_dir, url) if url else None
    except (httpx.HTTPError, httpx.InvalidURL):
        path = None
    if path is None:
        raise HTTPException(404, "No cover")
    with path.open("rb") as file:
        media_type = files.image_type(file.read(16))
    return FileResponse(
        path, media_type=media_type, headers={"Cache-Control": "private, max-age=31536000"}
    )


@router.get("/recommendations")
def recommendations(library: Lib) -> serve.Recommendations:
    with library.read() as session:
        records = session.scalars(
            select(Record).where(
                Record.kind.in_(["book", "dismissal"]), Record.deleted.is_(False)
            )
        ).all()
    library_books = {row.id: row.data for row in records if row.kind == "book"}
    dismissed = {int(row.id) for row in records if row.kind == "dismissal" and row.id.isdigit()}
    return serve.recommend(library_books, dismissed)


@router.get("/similar/{book_id}")
def similar(book_id: str, library: Lib) -> serve.Recommendations:
    with library.read() as session:
        record = session.get(Record, ("book", book_id))
    if record is None or record.deleted:
        raise HTTPException(404, "That book hasn't synced to this computer yet.")
    return serve.similar(record.data)


@router.get("/export")
def export(library: Lib):
    """Everything you've written or recorded, as plain JSON."""
    with library.read() as session:
        rows = session.scalars(select(Record).where(Record.deleted.is_(False))).all()
    result: dict[str, list] = {}
    for row in rows:
        result.setdefault(row.kind, []).append({"id": row.id, **row.data})
    return result
