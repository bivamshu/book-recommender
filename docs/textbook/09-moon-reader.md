# 9. Moon+ Reader notes (planned)

**Goal:** highlights and notes made on your phone appear on the right book, and importing again adds
only what's new.

## Start from a real file

Moon+ can export or share a book's notes, but the format isn't publicly documented. **Everything
about the file's layout is unknown until we open one.** Put an export in `data/samples/`, which git
ignores. A good sample book has:

- a highlight without a note, and one with a note
- two highlight colours
- a highlight across a paragraph break
- a character outside English, such as `é` or Devanagari

Write down what each field seems to mean, and check it against what the phone shows. Then make a
small invented file with the same structure for the tests, so private notes never enter git.

## The same four steps

**Parse.** One function turns the file into a list of plain records: quote, note, colour, chapter,
time, position. It should refuse a file it doesn't recognise.

**Match.** Moon+ knows a file name and perhaps a title. Try an exact title and author match, then
offer the closest titles and let *you* choose. A wrong automatic match hides notes on another book.
Remember the choice so it's asked once.

**Merge.** Each note needs a `source_key` that stays the same between exports. If the file has ids,
use them. If not, hash facts that don't change:

```python
key = sha256(f"{book_file}|{position}|{quote}".encode()).hexdigest()
```

Leave the note text out of the hash. Otherwise editing a note on the phone creates a second copy
instead of updating the first.

**Report.** Added, updated, unchanged, skipped and why.

## Decisions to make first

- **Deleted on the phone:** keep it here. An export may be partial, so absence isn't proof.
- **Edited in both places:** keep the local edit. We'd need to store the last imported text to know
  that both sides changed.

## Automatic sync, later

Moon+ can sync through Dropbox or WebDAV. If those files prove readable, the app could check the
folder and run the same importer. Only the way files arrive changes, which is why parsing must not
care where its bytes came from. Read those files only; writing to them could damage Moon+'s data.

## Done when

- Importing one file twice adds nothing the second time.
- Editing a note on the phone and importing again updates it.
- Every highlight in the sample is either imported or listed as skipped.
