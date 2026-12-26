# 3. The data model

Code is easy to change later. Data is not: a fact you didn't record is gone. This is the chapter to
be slow and careful about.

## The tables

```
authors --< book_authors >-- books --< reads
tags    --< book_tags    >--   |  \--< progress_events
                               |  \--< annotations
goals (one row per year)       \----< book_files
```

`--<` means "one to many". A book has many reads; each read belongs to one book.

## Many-to-many

A book can have several authors and an author several books. Neither table can hold that alone, so
`book_authors` holds pairs. It also has a `position`, because "Pratchett and Gaiman" and "Gaiman and
Pratchett" are different credits. `book_tags` has no order to keep, so it is a bare pair of ids.

The tempting shortcut is one text column: `"Terry Pratchett, Neil Gaiman"`. It works until you want
every book by one author, or meet a name containing a comma.

## Reads are separate from books

A `finished_on` column on `books` would be simpler, and wrong the first time you reread something:
the new date would erase the old one. A `reads` row per pass keeps both, and yearly stats simply
count rows.

An empty `finished_on` means the read is still in progress. An abandoned read has an end date too,
with `abandoned` set, so it can be left out of your total.

## Events and current state

`books.current_page` is where you are now. `progress_events` is every update you ever logged. The
first is quick to show; the second could later draw a pages-per-day chart. Nothing displays it yet,
but it costs almost nothing to store and could never be recovered afterwards.

## Unknown is not zero

`rating` can be `NULL`, meaning "not rated". Goodreads exports 0 for that. Storing the 0 would drag
down every average, so the importer converts it.

## Let the database refuse bad data

```python
CheckConstraint("rating IS NULL OR (rating >= 0.5 AND rating <= 5)", name="rating")
```

The API already checks this. The constraint covers everything that doesn't use the API: importers,
scripts, and you at a SQL prompt at midnight. Unique constraints do the same for identity, so two
rows can't share a `goodreads_id`.

SQLite has a trap here: it ignores foreign keys unless each connection runs
`PRAGMA foreign_keys = ON`. `db.py` does that whenever a connection opens.

## Annotations are ready for step 2 and 3

One table holds typed notes, Moon+ imports and future reader highlights. `source` says where a note
came from, `source_key` prevents importing it twice, and `locator` will hold its position in a file.
Separate tables would mean searching three places for one sentence.

## Exercises

1. Open the database with `sqlite3` or DB Browser for SQLite. Write a query for your five most-read
   authors.
2. Try inserting a rating of 9 by hand. What stops you?
3. Design (on paper) a table for quotes you like *from* reviews. Then argue that it shouldn't exist.
