# 4. Migrations

## The problem

You add a `language` column to `Book`. Your code now expects it, but your existing `library.db`
doesn't have it, and deleting the file would delete your library.

A **migration** is a small script that moves a database from one shape to the next. Alembic keeps
them in `backend/migrations/versions/` and records the database's current version in a table called
`alembic_version`.

## How ours run

`main.py` calls `db.migrate` whenever the server starts. If the database is new, every migration
runs. If it is up to date, nothing does. You never need to remember a separate step.

## Changing the schema

1. Back up `data/`.
2. Edit `models.py`.
3. Start the app once first, so your database is at the latest version, then stop it.
4. Generate the script, from the `backend` folder:

   ```powershell
   ..\.venv\Scripts\python -m alembic revision --autogenerate -m "add language"
   ```

5. **Read it.** Alembic compares tables; it can't know what you meant. Rename a column and it sees
   one dropped and one added, which would destroy the contents.
6. Run the tests. `test_migrations_match_models` fails if models and migrations disagree.
7. Restart the app.

## Two habits

**Never edit a migration that has already run on real data.** Alembic remembers that it ran and
won't run it again, so your edit would apply to new databases only. Write another one.

**Add required columns with a default.** Existing rows need a value from somewhere:

```python
sa.Column("language", sa.String(), nullable=False, server_default="en")
```

SQLite can't alter most things in place. The setting `render_as_batch=True` in `migrations/env.py`
handles that by building a new table, copying the rows across and swapping it in.

## Exercises

1. Add a nullable `language` column end to end: model, migration, schemas, edit form.
2. Rename it to `original_language`. Compare the generated script with
   `batch_op.alter_column(..., new_column_name=...)`, and test both on a *copy* of your data.
