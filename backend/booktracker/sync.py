"""Merging changes from several devices. Chapter 4 explains the rules."""

import time
from datetime import UTC, datetime

from pydantic import BaseModel, ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import Record, get_setting, set_setting
from .kinds import KINDS, TEXT_FIELDS

PAGE_SIZE = 2000


class Change(BaseModel):
    """Some fields of one record, edited on one device."""

    op: str
    kind: str
    id: str
    fields: dict = {}
    # When each field changed. "deleted" may appear here, with no matching field.
    times: dict[str, int]
    # What text fields said before the edit, to detect edits on two devices.
    base: dict[str, str | None] = {}


class Rejection(BaseModel):
    op: str
    reason: str


class SyncRequest(BaseModel):
    server_id: str | None = None
    since: int = 0
    changes: list[Change] = []


class RecordOut(BaseModel):
    kind: str
    id: str
    data: dict
    times: dict[str, int]
    deleted: bool


class SyncResponse(BaseModel):
    server_id: str
    rev: int
    more: bool
    # The device's history doesn't fit this library: it must send everything again.
    reset: bool = False
    records: list[RecordOut]
    rejected: list[Rejection]


def now_ms() -> int:
    return int(time.time() * 1000)


def now_iso() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


class Writer:
    """Applies changes in one transaction, giving them all one new revision."""

    def __init__(self, session: Session):
        self.session = session
        self.rev = get_setting(session, "rev") + 1
        self.used = False

    def get(self, kind: str, id: str) -> Record | None:
        return self.session.get(Record, (kind, id))

    def all(self, kind: str, *, deleted: bool = False) -> list[Record]:
        query = select(Record).where(Record.kind == kind)
        if not deleted:
            query = query.where(Record.deleted.is_(False))
        return list(self.session.scalars(query))

    def put(self, kind: str, id: str, /, **fields) -> Record:
        """A change made by the server itself, such as an import."""
        now = now_ms()
        return self.apply(
            Change(op="", kind=kind, id=id, fields=fields, times=dict.fromkeys(fields, now))
        )

    def apply(self, change: Change) -> Record:
        model = KINDS.get(change.kind)
        if model is None:
            raise ValueError(f"unknown kind {change.kind!r}")
        if set(change.fields) != set(change.times) - {"deleted"}:
            raise ValueError("every changed field needs a time")
        # Validates and normalises only the fields that were sent.
        fields = model(**change.fields).model_dump(include=set(change.fields))
        now = now_ms()
        # A device whose clock runs fast must not win every future clash.
        times = {name: min(at, now) for name, at in change.times.items()}

        record = self.get(change.kind, change.id)
        if record is None:
            record = Record(kind=change.kind, id=change.id, data=model().model_dump(), times={})
            self.session.add(record)
        data, known = dict(record.data), dict(record.times)

        for name, value in fields.items():
            wins = times[name] >= known.get(name, 0)
            current = data.get(name)
            if (
                (change.kind, name) in TEXT_FIELDS
                and name in change.base
                and current not in (change.base[name], value)
            ):
                self._keep_both(change, name, current if wins else value)
            if wins:
                data[name], known[name] = value, times[name]
        if "deleted" in times:
            known["deleted"] = max(times["deleted"], known.get("deleted", 0))

        self._save(record, data, known)
        self._revive_book(data.get("book_id"), max(times.values(), default=0), record)
        return record

    def _save(self, record: Record, data: dict, times: dict) -> None:
        edited = max((at for name, at in times.items() if name != "deleted"), default=0)
        deleted = "deleted" in times and times["deleted"] >= edited
        if (data, times, deleted) == (record.data, record.times, record.deleted):
            return
        record.data, record.times, record.deleted = data, times, deleted
        record.rev = self.rev
        self.used = True
        self.session.flush()

    def _keep_both(self, change: Change, name: str, text: str | None) -> None:
        if not text:
            return
        # The id comes from the change, so receiving it twice makes one conflict.
        id = f"{change.op}:{name}"
        if self.get("conflict", id) is None:
            self.put(
                "conflict",
                id,
                kind=change.kind,
                record_id=change.id,
                field=name,
                text=text,
                created_at=now_iso(),
            )

    def _revive_book(self, book_id: str | None, at: int, child: Record) -> None:
        """Highlighting a book after another device deleted it brings it back."""
        if not book_id or child.deleted:
            return
        book = self.get("book", book_id)
        if book and book.deleted and at > book.times["deleted"]:
            times = {name: when for name, when in book.times.items() if name != "deleted"}
            self._save(book, book.data, times)

    def finish(self) -> None:
        if self.used:
            set_setting(self.session, "rev", self.rev)


def synchronise(session: Session, request: SyncRequest) -> SyncResponse:
    """Take a device's changes and return everything it hasn't seen."""
    server_id = get_setting(session, "server_id")
    known_device = request.server_id in (None, server_id)
    if not known_device or request.since > get_setting(session, "rev"):
        # A new or restored library. Nothing is applied until the device resends.
        return SyncResponse(
            server_id=server_id, rev=0, more=False, reset=True, records=[], rejected=[]
        )

    writer = Writer(session)
    rejected = []
    for change in request.changes:
        try:
            writer.apply(change)
        except (ValidationError, ValueError) as error:
            rejected.append(Rejection(op=change.op, reason=str(error)))
    writer.finish()
    session.flush()

    rows = session.scalars(
        select(Record)
        .where(Record.rev > request.since)
        .order_by(Record.rev, Record.kind, Record.id)
        .limit(PAGE_SIZE + 1)
    ).all()
    more = len(rows) > PAGE_SIZE
    if more:
        # Never stop in the middle of a revision, or its other half would be missed.
        last = rows[PAGE_SIZE].rev
        page = [row for row in rows if row.rev < last]
        if page:
            rev = page[-1].rev
        else:
            page = session.scalars(select(Record).where(Record.rev == last)).all()
            rev = last
    else:
        page, rev = rows, get_setting(session, "rev")
    return SyncResponse(
        server_id=server_id,
        rev=rev,
        more=more,
        records=[RecordOut.model_validate(row, from_attributes=True) for row in page],
        rejected=rejected,
    )
