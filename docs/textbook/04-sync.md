# 4. Sync

Two copies of a library change separately, then meet. The rules, in order of importance:

1. Never lose writing.
2. Both devices end up the same.
3. Repeating a message does no harm.

The code is `sync.py` on the server, and `merge.ts`, `store.ts` and `sync.ts` on the device.

## The exchange

```
device -> server   "I've seen up to revision 812. Here are my 3 changes."
server             merges them, as revision 813
server -> device   "Here's everything since 812. You're now at 813."
```

One round trip does both directions. The device deletes the 3 changes from its outbox only when the
reply arrives.

## Merging field by field

Suppose the laptop changed a book's shelf while the phone changed its rating. If the newest *record*
won, one edit would vanish. So each *field* carries the time it changed, and the newest value of
each wins:

```
laptop:  status = reading (10:05)
phone:   rating = 5       (10:07)
result:  status = reading, rating = 5
```

The order in which changes arrive doesn't matter, because only the times are compared.

This relies on clocks. Phones and laptops set theirs from the network, so they agree to within a
second or so. If one runs fast, the server treats future times as "now". Otherwise that device would
win every clash until the date caught up.

## Text is different

"Newest wins" is fine for a rating. For a review it destroys an hour of writing. So a change to a
text field also says what the text was *before* (`base`):

| Server has | Change says it was | Meaning |
| --- | --- | --- |
| "Good" | "Good" | An ordinary edit |
| "Laptop" | "Good" | Someone else edited it too |

In the second case the newest version goes in the review, the other is saved as a **conflict**, and
Settings asks which to keep.

## Deleting

If deleting removed the row, a device that missed the news would still have it, and would bring it
back. So the row stays, marked as deleted, with a time. This marker is called a **tombstone**.

It follows the same rule: newest wins. An edit made *after* the deletion brings the record back.
Highlighting a book that was deleted on the other device also brings back the book, because a
highlight without a book would be lost.

## Lost messages

The server merges your changes, then the Wi-Fi drops before the reply. The device can't know, so it
sends them again. That has to be harmless:

- Setting a rating to 5 at 10:07 twice gives the same result.
- A conflict's id comes from the change that caused it, so a repeat finds the existing one.

An operation you can safely repeat is **idempotent**. When a network is involved, aim for this
before anything else.

## Editing during a sync

A request leaves, you change a rating, and the reply arrives carrying the old one. `withPending`
lays unsent changes back over whatever the server sends. Without it, your edit would flicker away
and return a moment later.

## When the computer loses its library

Every library has a random `server_id`. If a device meets a new id, or a revision number lower than
one it has already seen (an old backup), it stops trusting its place and sends *everything* it has.
The same rules then merge it. So your phone can restore your library, though not the book files.

## What this doesn't do

- **Merge text.** It keeps both versions instead. Merging words automatically is possible, but the
  machinery is large and the result can read as nonsense.
- **Sync two phones directly.** Everything goes through the computer.
- **Sync in the background.** Android won't let a web app do it reliably.

## Exercises

1. On paper: a book has rating 3, set at 10:00. The phone sets 4 at 10:10, offline. The laptop sets 2
   at 10:20 and syncs. The phone syncs. What does each show?
2. Write that as a test in `test_sync.py`.
3. Two devices add the same book *by hand*. What happens? Sketch a "merge these books" feature. What
   must happen to notes that point at the losing id?
