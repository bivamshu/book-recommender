"""Import highlights and reading positions from Moon+ Reader.

Two kinds of file hold highlights, with the same text inside:

- .mrexpt: made by exporting a book's notes in Moon+
- .an: written by Moon+'s Dropbox/WebDAV sync, compressed with zlib

Sync also writes a .po file per book holding the reading position. None of this
is officially documented. The layout was checked against a real export.
"""

import hashlib
import json
import re
import zlib
from dataclasses import asdict, dataclass
from datetime import UTC, date, datetime
from pathlib import Path, PurePosixPath

from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..db import get_setting, set_setting
from ..matching import match_label
from ..progress import record_progress
from ..sync import Writer, now_iso

MAX_TEXT = 50_000_000
POSITION = re.compile(r"^(\d+)\*(\d+)@(\d+)#(\d+):(\d+(?:\.\d+)?)%$")


class MoonError(ValueError):
    pass


@dataclass
class Entry:
    source: str  # the book file's name on the phone, lower case
    title: str
    place: str
    quote: str
    note: str
    color: str
    created_at: str

    @property
    def id(self) -> str:
        """The same highlight always gets the same id. The note isn't part of
        it, so editing a note on the phone updates it instead of adding another."""
        identity = f"{self.source}|{self.place}|{self.quote}"
        return "moon-" + hashlib.sha256(identity.encode()).hexdigest()[:32]


class Unmatched(BaseModel):
    source: str
    title: str
    notes: int


class MoonReport(BaseModel):
    added: int = 0
    updated: int = 0
    unchanged: int = 0
    skipped: list[str] = []
    unmatched: list[Unmatched] = []


def _color(value: str) -> str:
    # Android colours are signed 32-bit ARGB. The alpha part isn't useful here.
    return f"#{int(value) & 0xFFFFFF:06x}"


def _time(value: str) -> str:
    moment = datetime.fromtimestamp(int(value) / 1000, UTC)
    return moment.isoformat(timespec="seconds").replace("+00:00", "Z")


def _text(value: str) -> str:
    return value.replace("<BR>", "\n").strip()


def parse_notes(name: str, content: bytes) -> tuple[list[Entry], list[str]]:
    """Returns the highlights, and a reason for each block that isn't one."""
    if name.lower().endswith(".an"):
        try:
            unzip = zlib.decompressobj()
            content = unzip.decompress(content, MAX_TEXT)
        except zlib.error as error:
            raise MoonError(f"{name} isn't a Moon+ sync file.") from error
        if unzip.unconsumed_tail:
            raise MoonError(f"{name} is too large.")
    try:
        text = content.decode("utf-8-sig").replace("\r\n", "\n")
    except UnicodeDecodeError as error:
        raise MoonError(f"{name} isn't a Moon+ export.") from error

    header, *blocks = re.split(r"(?:^|\n)#(?=\n)", text)
    if not re.match(r"\s*\d+\nindent:", header):
        raise MoonError(f"{name} isn't a Moon+ export.")

    entries, skipped = [], []
    for number, block in enumerate(blocks, start=1):
        lines = block.removeprefix("\n").split("\n")
        try:
            title, path, chapter, high, offset = (lines[index] for index in (1, 2, 4, 5, 6))
            length, color, created = lines[7:10]
            bookmark, note, quote = (_text(line) for line in lines[10:13])
            entry = Entry(
                source=PurePosixPath(path.replace("\\", "/")).name.lower(),
                title=title.strip(),
                place=f"{int(chapter)}/{int(high)}/{int(offset)}/{int(length)}",
                quote=quote,
                note=note,
                color=_color(color),
                created_at=_time(created),
            )
        except (ValueError, IndexError, OverflowError, OSError):
            skipped.append(f"{name}, entry {number}: not in the expected layout")
            continue
        if not quote and not note:
            reason = f"bookmark {bookmark!r}" if bookmark else "empty"
            skipped.append(f"{name}, entry {number}: {reason}")
            continue
        entries.append(entry)
    return entries, skipped


def parse_position(content: bytes) -> tuple[float, date] | None:
    match = POSITION.match(content.decode("utf-8", "replace").strip())
    if not match:
        return None
    try:
        day = datetime.fromtimestamp(int(match[1]) / 1000).date()
    except (ValueError, OverflowError, OSError):
        return None
    return min(float(match[5]), 100), day


def _find_book(writer: Writer, source: str, title: str, books: dict[str, dict]) -> str | None:
    chosen = get_setting(writer.session, "moon_books", {}).get(source)
    if chosen in books:
        return chosen
    for file in writer.all("file"):
        if file.data["name"].lower() == source and file.data["book_id"] in books:
            return file.data["book_id"]
    return match_label(title, books) or match_label(source, books)


def _save_entries(writer: Writer, book_id: str, entries: list[Entry], report: MoonReport) -> None:
    for entry in entries:
        existing = writer.get("annotation", entry.id)
        note = entry.note or None
        if existing is None:
            writer.put(
                "annotation",
                entry.id,
                book_id=book_id,
                type="highlight" if entry.quote else "note",
                source="moon+",
                quote=entry.quote or None,
                note=note,
                imported_note=note,
                color=entry.color,
                created_at=entry.created_at,
            )
            report.added += 1
        elif existing.deleted or existing.data["imported_note"] == note:
            # Deleted here stays deleted, even though Moon+ still has it.
            report.unchanged += 1
        else:
            changes = {"imported_note": note}
            if existing.data["note"] == existing.data["imported_note"]:
                changes["note"] = note
            writer.put("annotation", entry.id, **changes)
            report.updated += 1


def import_files(writer: Writer, files: list[tuple[str, bytes]]) -> MoonReport:
    report = MoonReport()
    books = {book.id: book.data for book in writer.all("book")}
    waiting = dict(get_setting(writer.session, "moon_waiting", {}))
    ignored = get_setting(writer.session, "moon_ignored", [])

    groups: dict[str, list[Entry]] = {}
    for name, content in files:
        if name.lower().endswith(".po"):
            continue
        try:
            entries, skipped = parse_notes(name, content)
        except MoonError as error:
            report.skipped.append(str(error))
            continue
        report.skipped += skipped
        for entry in entries:
            groups.setdefault(entry.source, []).append(entry)

    for source, entries in groups.items():
        book_id = _find_book(writer, source, entries[0].title, books)
        if book_id:
            _save_entries(writer, book_id, entries, report)
            waiting.pop(source, None)
        elif source not in ignored:
            waiting[source] = [asdict(entry) for entry in entries]
    set_setting(writer.session, "moon_waiting", waiting)

    seen = dict(get_setting(writer.session, "moon_positions", {}))
    for name, content in files:
        if not name.lower().endswith(".po"):
            continue
        source = name[:-3].lower()
        position = parse_position(content)
        book_id = _find_book(writer, source, source, books)
        text = content.decode("utf-8", "replace").strip()
        # Only a position that changed since last time says anything new.
        if position and book_id and seen.get(source) != text:
            record_progress(writer, book_id, *position)
            seen[source] = text
    set_setting(writer.session, "moon_positions", seen)

    report.unmatched = waiting_books(writer.session)
    return report


def waiting_books(session: Session) -> list[Unmatched]:
    return [
        Unmatched(source=source, title=entries[0]["title"], notes=len(entries))
        for source, entries in get_setting(session, "moon_waiting", {}).items()
    ]


def assign(writer: Writer, source: str, book_id: str | None) -> MoonReport:
    """Say which book some waiting notes belong to, or ignore them with None."""
    session = writer.session
    waiting = dict(get_setting(session, "moon_waiting", {}))
    entries = [Entry(**entry) for entry in waiting.pop(source, [])]
    if not entries:
        raise MoonError("Those notes aren't waiting any more.")
    report = MoonReport()
    if book_id is None:
        set_setting(session, "moon_ignored", [*get_setting(session, "moon_ignored", []), source])
    else:
        book = writer.get("book", book_id)
        if book is None or book.deleted:
            raise MoonError("That book isn't in your library. Sync this device and try again.")
        chosen = get_setting(session, "moon_books", {})
        set_setting(session, "moon_books", {**chosen, source: book_id})
        _save_entries(writer, book_id, entries, report)
    set_setting(session, "moon_waiting", waiting)
    report.unmatched = waiting_books(session)
    return report


def find_cache(folder: str) -> Path:
    """Accept the Moon+ sync folder at whichever level the user picked."""
    root = Path(folder)
    if not root.is_absolute() or not root.is_dir():
        raise MoonError("That folder doesn't exist on the computer running the app.")
    for candidate in (root, root / "Cache", root / ".Moon+" / "Cache"):
        if any(candidate.glob("*.an")) or any(candidate.glob("*.po")):
            return candidate
    raise MoonError("No Moon+ sync files (.an or .po) were found in that folder.")


def sync_folder(writer: Writer) -> MoonReport | None:
    """Read (never write) the configured Moon+ sync folder."""
    folder = get_setting(writer.session, "moon_folder")
    if not folder:
        return None
    paths = [path for path in find_cache(folder).iterdir() if path.suffix in (".an", ".po")]
    fingerprint = json.dumps(sorted((p.name, p.stat().st_mtime, p.stat().st_size) for p in paths))
    digest = hashlib.sha256(fingerprint.encode()).hexdigest()
    set_setting(writer.session, "moon_checked", now_iso())
    if get_setting(writer.session, "moon_digest") == digest:
        return MoonReport(unmatched=waiting_books(writer.session))
    report = import_files(writer, [(path.name, path.read_bytes()) for path in paths])
    set_setting(writer.session, "moon_digest", digest)
    return report
