# 5. Rules and reading history

Most of the app saves and loads fields. `rules.ts` is different: it makes decisions.

| Change | Effect on reading history |
| --- | --- |
| anything to **reading** | Starts a read today, unless one is open |
| **reading** to **read** | Finishes the open read today, progress 100% |
| **reading** to **did not finish** | Ends the open read, marked abandoned |
| **want** to **read** | No date recorded |
| **reading** to **want** | Leaves the read open, so returning resumes it |
| **read** to **reading**, same day | Reopens the read that just ended |
| **read** to **reading**, later | A reread: a new read, from 0% |

## Don't invent facts

The fourth rule matters most. Marking a book as read doesn't mean you finished it today. You may be
adding something you read at school. Guessing "today" would put dozens of old books in this year's
goal, and later you couldn't tell guesses from real dates.

So the app records a date only when it saw the event. A visible gap is better than a wrong value
that looks right.

The reader follows the same idea. Opening a book isn't progress, but turning a page is. Opening a
*finished* book to check a quote changes nothing at all.

## Design for the misclick

Without the sixth rule, choosing "read" and then immediately "reading" would leave a phantom
finished book. The rule guesses at intent, but only on the same day, when a real reread is very
unlikely.

## Decide first, then act

```ts
changeStatus(book, reads, status, today): Edit[]
```

This function changes nothing. It returns a list of edits, and `actions.ts` carries them out. It
doesn't even ask what day it is. Given the same inputs it always gives the same answer, so its tests
need no database, browser or clock.

`progress.py` repeats a small part of these rules, because positions from Moon+ arrive on the
server. Duplicated rules drift apart, so each file mentions the other. If a third copy were ever
needed, it would be time to find a better way.

## Exercises

1. Finish a book on 1 March and restart it on 2 March. Predict every edit, then check with a test.
2. Reaching 100% in the reader offers "Mark as finished" but doesn't do it for you. Why not?
3. **Keep:** add an "on hold" shelf. List every file you'd touch *before* you start, then see what you
   missed.
