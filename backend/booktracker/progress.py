"""Recording progress that arrives from outside the app, such as from Moon+."""

from datetime import date

from .sync import Writer


def record_progress(writer: Writer, book_id: str, percent: float, day: date) -> None:
    """Move a book forward. Mirrors logProgress in frontend/src/data/actions.ts."""
    book = writer.get("book", book_id)
    if book is None or book.deleted or book.data["status"] not in ("want", "reading"):
        # Opening a finished book to look something up isn't a reread.
        return
    before = book.data["progress"]
    if book.data["status"] == "want":
        writer.put("book", book_id, status="reading")
    reads = [read for read in writer.all("read") if read.data["book_id"] == book_id]
    if not any(read.data["finished_on"] is None for read in reads):
        writer.put("read", f"{book_id}:{day}", book_id=book_id, started_on=day.isoformat())
    if percent == before:
        return
    writer.put("book", book_id, progress=percent)
    session_id = f"{book_id}:{day}"
    if writer.get("session", session_id):
        writer.put("session", session_id, to_percent=percent)
    else:
        writer.put(
            "session",
            session_id,
            book_id=book_id,
            day=day.isoformat(),
            from_percent=before,
            to_percent=percent,
        )
