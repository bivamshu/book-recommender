# 6. Importing messy data

The Goodreads importer is in `services/goodreads.py`. The same shape will serve for Moon+ notes:
**parse, match, merge, report**.

## Parse: translate at the border

Goodreads' CSV has its own habits:

| In the file | Meaning | We store |
| --- | --- | --- |
| `="9780441172719"` | ISBN, protected from spreadsheets | `9780441172719` |
| `Dune (Dune, #1)` | Title with series | title, series and position |
| `0` rating | Not rated | `NULL` |
| `Great.<br/>Sand &amp; worms` | HTML | Plain text |
| Exclusive shelf `on-hold` | A custom shelf | status `want`, tag `on-hold` |

`parse_row` deals with all of it and returns clean values. Nothing beyond that function knows what
Goodreads' files look like.

## Match: is this book already here?

From strongest evidence to weakest:

1. Same Goodreads id.
2. Same ISBN-13.
3. Same title and first author, ignoring case.

The last two are ignored if the book found already has a *different* Goodreads id. That is another
edition, and you may have reviewed both.

## Merge: local edits win

For a book that already exists, the importer only fills empty fields. If you changed a rating here,
next month's import won't change it back.

The cost: a field you deliberately *cleared* is filled again, because empty looks the same as never
filled. Fixing that means recording which fields you've edited. For now the simple rule is easier to
predict.

Running the import twice changes nothing the second time. That property is called **idempotence**,
and it removes the fear from the Import button. If something fails halfway, run it again.

## Report: never skip silently

One bad date shouldn't sink 800 good rows, so a bad row is skipped. But it is also *named* in the
report. An importer that says "done" after dropping 12 books is worse than one that crashes, because
you find out years later.

A file that isn't a Goodreads export at all is refused outright, before anything is written.

## Calling Open Library

`services/openlibrary.py` applies the same border rule to a web API:

- It asks for only the fields it needs. A full result for *Dune* lists hundreds of ISBNs.
- It sets a timeout, so a stalled service can't hang your request forever.
- It doesn't save an ISBN. Search results cover a whole work, with ISBNs from every edition, and
  picking one would be a guess.

Covers for imported books are loaded by ISBN, and Open Library limits how quickly those can be
fetched. Right after a large import some covers may be missing until you come back later.

## Exercises

1. Export your real library and import it. Read the skipped rows. Is each reason clear?
2. **Keep:** make the date error friendlier than `time data 'nope' does not match format`.
3. **Keep:** add `GET /api/export`, returning everything as JSON. You should always be able to leave
   your own app.
