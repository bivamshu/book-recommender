# 8. The reader

## Two very different formats

An **EPUB** is a zip of web pages. Its text reflows to fit the screen, so "page 50" means nothing. A
**PDF** is drawing instructions for fixed pages. It has real page numbers, but its text is scattered
fragments, and a scan has no text at all.

`engine.ts` describes what the reader page needs: next, previous, go to, search, show highlights.
`epub.ts` and `pdf.ts` each provide it, using epub.js and PDF.js. The menus are written once and
don't know which they're talking to.

## Saying where

| Format | A place looks like | Survives |
| --- | --- | --- |
| EPUB | `epubcfi(/6/8!/4/26/1:3)`, a path into the document | Any font or screen size |
| PDF | page number, with rectangles from 0 to 1 | Any zoom |

Neither uses pixels, which change with every screen. That's why a highlight made on the laptop
appears in the right place on the phone.

## Finding an imported quote

Moon+ and epub.js describe places differently, so for imported notes we search for the words.
Exact matching fails quickly: the book has `“Don’t”` and the note has `"Don't"`.

`text.ts` simplifies both sides, ignoring case, spaces, and styles of quote and dash. It also
remembers where each simplified character came from, so a match leads back to the exact place.

If a quote appears twice, it's left unplaced. You'll still see it in your notes.

## A book is someone else's code

An EPUB can contain scripts. Run inside our page, one could read or delete your library. Two
separate walls stop that: the book is shown in a sandboxed frame with scripts off, and the server's
content policy forbids them. The test book tries two different attacks.

## Three bugs from real use

- **Highlights on the wrong words.** epub.js draws them once. When an image or font finished
  loading, the text moved but the highlight didn't. Now they're redrawn whenever the page settles.
  The first test missed this: it checked that a highlight *existed*, not that it covered the right
  words.
- **The wrong chapter name.** One novel keeps ten chapters in one file, and we showed the last. The
  answer had to come from where each heading sits on screen.
- **A message that ate taps.** A notice at the bottom sat on top of the page, so taps there did
  nothing.

Two came from a made-up book and one from a real one. Test with both.

## Exercises

1. Open the same book on two devices with different text sizes. Compare the text at the top of the
   page.
2. **Keep:** if a quote appears twice, use the chapter number in Moon+'s file to choose. Which file
   already reads it?
3. **Keep:** two PDF pages side by side on a wide screen.
