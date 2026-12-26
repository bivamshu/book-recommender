# 6. Importing messy data

Goodreads and Moon+ both follow four steps: **parse, match, merge, report**.

## Parse: translate at the border

Goodreads' CSV has its own habits:

| In the file | We store |
| --- | --- |
| `="9780441172719"` | `9780441172719` |
| `Dune (Dune, #1)` | title, series and position |
| `0` rating | `null` |
| `Great.<br/>Sand &amp; worms` | plain text |
| shelf `on-hold` | shelf `want`, tag `on-hold` |

`parse_row` deals with all of it. Nothing beyond that function knows what the file looks like.

## A format nobody documented

Moon+'s format isn't published. Here's how it was worked out, because you'll meet this again:

1. **Read what others found.** Several open-source readers parse these files.
2. **Check it against a real file.** One project's comments said a "1" near the end marked a plain
   highlight and "0" marked one with a note. In a real export with 87 highlights and no notes, every
   value was "0". So we ignore that field and read the note and the quote by position.
3. **Refuse what doesn't fit.** An entry that breaks the pattern is reported, never guessed at.

Moon+'s sync folder holds two kinds of file:

- `.an`: the same text as an export, compressed with zlib.
- `.po`: your position, such as `1761402987558*25@0#2018:41.1%`. The first number is a time and the
  last is how far you've read.

The `.po` layout comes from another project's code and hasn't been tested here with a real file.

## Match: which book is this?

Goodreads: same Goodreads id, then same ISBN, then same title and first author.

Moon+ only knows a file name such as `Dune - Frank Herbert.epub`. `matching.py` compares the parts
with your books and answers only if **exactly one** fits. Otherwise the notes wait, and Settings asks
you. Your answer is remembered.

Why not take the closest match? A wrong guess hides your notes on another book, and you may never
notice. A question takes a second.

## Merge: local edits win

- **Goodreads** only fills empty fields. If you changed a rating here, it stays.
- **Moon+** updates a note edited on the phone, unless you also edited it here. To tell the
  difference, each note remembers what Moon+ last said (`imported_note`).
- **Deleted here stays deleted,** even if the file still has it.

Importing twice changes nothing the second time. That takes the fear out of the button.

## Report: never skip silently

One bad date shouldn't sink 800 good rows, so a bad row is skipped and *named*. An importer that says
"done" after dropping 12 books is worse than one that crashes, because you find out years later.

## Exercises

1. Import your real Goodreads export. Is every skipped row explained clearly?
2. Goodreads fills empty fields, so a review you *cleared* comes back. How could `times` tell
   "cleared" from "never filled"?
3. **Keep:** import Kindle's `My Clippings.txt`. Which of the four steps can you reuse?
