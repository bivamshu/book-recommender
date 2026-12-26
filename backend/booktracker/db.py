"""The database: one table of synced records, plus a little server-only state."""

import threading
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

from sqlalchemy import JSON, Engine, Index, String, create_engine, event
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column


class Base(DeclarativeBase):
    pass


class Record(Base):
    """Anything that syncs: a book, a highlight, a goal. See kinds.py for the shapes."""

    __tablename__ = "records"
    __table_args__ = (Index("ix_records_rev", "rev"),)

    kind: Mapped[str] = mapped_column(String, primary_key=True)
    id: Mapped[str] = mapped_column(String, primary_key=True)
    data: Mapped[dict] = mapped_column(JSON)
    # Milliseconds since 1970 when each field last changed. "deleted" is one of them.
    times: Mapped[dict] = mapped_column(JSON)
    deleted: Mapped[bool] = mapped_column(default=False)
    # The library's revision number when this record last changed.
    rev: Mapped[int]


class Setting(Base):
    __tablename__ = "settings"

    key: Mapped[str] = mapped_column(String, primary_key=True)
    value: Mapped[dict | list | str | int | None] = mapped_column(JSON)


class Library:
    def __init__(self, data_dir: Path):
        self.data_dir = data_dir
        self.files_dir = data_dir / "files"
        self.covers_dir = data_dir / "covers"
        self.files_dir.mkdir(parents=True, exist_ok=True)
        self.covers_dir.mkdir(exist_ok=True)
        self.engine = _make_engine(data_dir / "library.db")
        self._write_lock = threading.Lock()
        Base.metadata.create_all(self.engine)
        with self.write() as session:
            if session.get(Setting, "server_id") is None:
                session.add(Setting(key="server_id", value=uuid.uuid4().hex))
                session.add(Setting(key="rev", value=0))

    @contextmanager
    def read(self) -> Iterator[Session]:
        with Session(self.engine, expire_on_commit=False) as session:
            yield session

    @contextmanager
    def write(self) -> Iterator[Session]:
        """One writer at a time, so revision numbers never collide."""
        with self._write_lock, Session(self.engine, expire_on_commit=False) as session:
            yield session
            session.commit()

    def close(self) -> None:
        self.engine.dispose()


def _make_engine(path: Path) -> Engine:
    engine = create_engine(f"sqlite:///{path.as_posix()}")

    @event.listens_for(engine, "connect")
    def set_pragmas(connection, _record):
        # WAL lets reads continue while a write is in progress.
        connection.execute("PRAGMA journal_mode = WAL")

    return engine


def get_setting(session: Session, key: str, default=None):
    row = session.get(Setting, key)
    return default if row is None else row.value


def set_setting(session: Session, key: str, value) -> None:
    session.merge(Setting(key=key, value=value))
