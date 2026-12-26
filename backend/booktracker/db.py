"""Database engine, sessions and migrations."""

from collections.abc import Iterator
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import Engine, create_engine, event
from sqlalchemy.orm import Session, sessionmaker

from . import config


def make_engine(path: Path) -> Engine:
    path.parent.mkdir(parents=True, exist_ok=True)
    engine = create_engine(f"sqlite:///{path.as_posix()}")

    @event.listens_for(engine, "connect")
    def set_pragmas(connection, _record):
        # SQLite ignores foreign keys unless each connection turns them on.
        connection.execute("PRAGMA foreign_keys = ON")
        # WAL lets reads continue while a write is in progress.
        connection.execute("PRAGMA journal_mode = WAL")

    return engine


engine = make_engine(config.DATABASE_PATH)
SessionLocal = sessionmaker(engine, expire_on_commit=False)


def migrate(target: Engine) -> None:
    """Bring a database up to the newest schema."""
    alembic_config = Config()
    alembic_config.set_main_option(
        "script_location", (config.BACKEND_DIR / "migrations").as_posix()
    )
    with target.begin() as connection:
        alembic_config.attributes["connection"] = connection
        command.upgrade(alembic_config, "head")


def get_session() -> Iterator[Session]:
    with SessionLocal() as session:
        yield session
