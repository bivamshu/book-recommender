"""Alembic environment. The app passes a connection; the CLI opens its own."""

from alembic import context

from booktracker import db
from booktracker.models import Base


def run(connection) -> None:
    context.configure(
        connection=connection,
        target_metadata=Base.metadata,
        render_as_batch=True,  # SQLite can't alter most things in place.
    )
    with context.begin_transaction():
        context.run_migrations()


supplied = context.config.attributes.get("connection")
if supplied is not None:
    run(supplied)
else:
    with db.engine.begin() as connection:
        run(connection)
