# 5. Rules and reading history

Most of this app saves and loads fields. `set_status` in `services/library.py` is different: it
makes decisions. That is why it is a plain function away from any URL.

## The rules

| Change | Effect on reading history |
| --- | --- |
| anything to **reading** | Starts a read today, unless one is already open |
| **reading** to **read** | Finishes the open read today |
| **reading** to **did not finish** | Ends the open read today, marked abandoned |
| **want** to **read** | No date recorded |
| **reading** to **want** | Leaves the read open, so returning resumes it |
| **read** to **reading**, same day as finishing | Reopens that read |
| **read** to **reading**, later | A reread: new read, progress back to page 0 |

## Don't invent facts

The fourth rule is the important one. Marking a book as read does not mean you finished it today.
You may be adding something you read at school. Guessing "today" would add dozens of old books to
this year's goal, and later you couldn't tell guesses from real dates.

So the app records a date only when it saw the event. Otherwise it leaves the date blank and lets
you add one. A visible gap is better than a wrong value that looks right.

## Design for the misclick

Dropdowns get misclicked. Without the sixth rule, "read" followed at once by "reading" would create
a second read and a phantom finished book. The rule is a guess about intent, but it only applies on
the same day, where a real reread is very unlikely.

## Pass the date in

```python
def set_status(book: Book, status: Status, today: date) -> None:
```

The function never asks what day it is; the caller tells it. A test can pass any date and get the
same answer every time.

## Exercises

1. Write a direct test for `set_status` with fixed dates: finish on 1 March, restart on 2 March, and
   check that there are two reads.
2. Logging the last page doesn't mark a book as read. Should it? Think about books with 40 pages of
   endnotes, then decide.
3. **Keep:** add an "on hold" status. List every file you must touch *before* you start, then see
   what you missed. (There is a database constraint.)
