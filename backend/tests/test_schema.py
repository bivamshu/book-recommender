from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext

from booktracker import db
from booktracker.models import Base


def test_migrations_match_models(engine):
    with engine.connect() as connection:
        context = MigrationContext.configure(connection)
        assert compare_metadata(context, Base.metadata) == []


def test_migrating_twice_is_harmless(engine):
    db.migrate(engine)
