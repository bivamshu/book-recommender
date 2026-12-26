# 2. Records: storing the library

Code is easy to change later. Data isn't: a fact you didn't record is gone.

## One table

Everything that syncs is a row in `records` (`db.py`):

| Column | Example |
| --- | --- |
| `kind`, `id` | `book`, `gr-234225` |
| `data` | `{"title": "Dune", "rating": 4.5, ...}` |
| `times` | `{"title": 1719…, "rating": 1720…}` |
| `deleted` | `false` |
| `rev` | `812` |

A textbook database would have a table each for books, authors, tags and notes, with links between
them. This project began that way. Sync changed the balance: it treats every kind of thing alike, so
one table means one merging function instead of eight. The device's own database has the same shape.

What we gave up:

- **The database no longer checks our data.** `kinds.py` does, with a Pydantic model per kind.
- **No joins.** The app loads the library into memory and loops. Fine for thousands of books. Not
  fine for millions.

## The kinds

- **book**: details, shelf, progress, rating, review.
- **read**: one pass through a book. Rereading adds another, so the first date isn't overwritten.
- **annotation**: a highlight, note or bookmark, from this app or Moon+.
- **file**: an EPUB or PDF, with your place in it.
- **session**: how far you got in one book on one day. This drives streaks.
- **goal**, **dismissal**, **conflict**: a yearly target, a "not interested", and chapter 4's
  leftovers.

## Unknown isn't zero

`rating` can be `null`, meaning "not rated". Goodreads exports 0 for that. Storing the 0 would drag
down every average, so the importer converts it.

## Ids are a design decision

Counting 1, 2, 3 fails here: phone and laptop would both create book 7. Random ids solve that, and
most records use them. Some do better by *meaning* something:

| Record | Id | So that |
| --- | --- | --- |
| Goodreads book | `gr-234225` | Importing twice finds the same book |
| Open Library book | `ol-OL893415W` | Adding it on both devices makes one book |
| Read | book id and start day | Starting on both devices makes one read |
| Moon+ highlight | hash of place and quote | Re-importing finds the same highlight |

If two devices can discover the same fact independently, give it the same id. Duplicates then can't
happen, and there's no clean-up code to write.

## Adding a field

Every field has a default, so old records read correctly without being converted. To add one:

1. Add it to `kinds.py` and to `types.ts`, in both the interface and `DEFAULTS`.
2. Restart the server and rebuild the app.

Never rename or reuse a field. Old records and offline phones still hold the old name.

## Exercises

1. Open `data/library.db` with DB Browser for SQLite. Find a book and read its `times`.
2. **Keep:** add a `language` field and show it on the book page.
3. A read's id is the book and the start day. When would that go wrong? Is it worth fixing?
