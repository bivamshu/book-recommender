# 10. The EPUB and PDF reader (planned)

**Goal:** open a book in the browser, return to where you stopped, and highlight into the same
`annotations` table.

## Two very different formats

An **EPUB** is a zip of web pages. Text reflows to fit the screen, so "page 50" has no fixed meaning.
A **PDF** is a set of drawing instructions for fixed pages. It has real page numbers, but its text is
positioned fragments, and a scan has no text at all.

So the two need different ways to say *where*:

| Format | Library | `locator` |
| --- | --- | --- |
| EPUB | epub.js | A CFI, a path into the document that survives font changes |
| PDF | PDF.js | Page number and rectangles, relative to the page size |

Relative rectangles (0 to 1) stay right at any zoom level. Pixels don't.

## Storing files

Save uploads as `data/files/<sha256>.epub` and record them in `book_files`. Naming by content hash
means:

- uploading a file twice stores it once
- a file name such as `../../library.db` can't escape the folder, because we never use it

Check what a file *is* from its contents, not its extension, and limit its size.

## An EPUB is untrusted code

EPUB pages can contain scripts. Run inside our page, a script could call our API and read or delete
your library. Render books in a sandboxed frame with scripts disabled, and test it with an EPUB that
tries to run one.

## Highlights

1. The user selects text, and the library gives us a locator.
2. Save the locator **and the quoted text**.
3. On opening the book, draw each saved highlight at its locator.

The quote is the insurance. If you replace the file with a better edition, locators may break, but
the text can be searched for again.

Moon+ imports rely on this. Their positions won't match epub.js, so look for the quote:

1. Normalise spaces, quotation marks and hyphens on both sides.
2. Search the right chapter first, then the whole book.
3. One match: save its locator. None or several: leave the note listed but unplaced.

Don't guess between several matches. An unplaced note is honest; a misplaced one is confusing.

## Build order

1. Upload and download, with hashing.
2. EPUB reading and remembered position.
3. EPUB highlights.
4. PDF reading and remembered position.
5. PDF highlights.
6. Placing Moon+ quotes.

Each is useful alone, so you can stop anywhere. Position updates should wait for a pause in reading,
not save on every page turn.

## Done when

- Closing and reopening a book returns to the same paragraph, even with a new font size.
- A highlight stays on its words when the font size or zoom changes.
- The hostile test EPUB does nothing.
