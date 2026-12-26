# 10. Testing

Three layers, each catching what the others can't:

| Tests | Run with | Good at |
| --- | --- | --- |
| Server | `pytest backend` | Merging, imports, files, models |
| App logic | `npm test` | Rules, stats, finding quotes |
| End to end | `npm run e2e` | Whether it works in a real browser |

## Names are promises

```python
def test_reviews_edited_on_two_devices_are_both_kept
def test_a_note_deleted_here_does_not_come_back
```

When one fails, you know which promise broke before reading any code.

## Pretend devices

Sync needs two devices, so `conftest.py` has a `Device` class. It sends changes and keeps what it
receives. A test reads like a story:

```python
laptop.sync(laptop.edit("book", "b", 15, status="reading"))
phone.sync(phone.edit("book", "b", 20, rating=5))
```

The numbers are times. Choosing them by hand lets a test make a change arrive late, or twice, without
waiting for anything.

## End to end

`e2e/run.mjs` starts the server with a temporary library and drives two real browser windows. One is
phone-sized. It stops the server, edits both, starts it again, and checks they agree.

These are the slowest tests, and the only ones that found the bugs in chapters 7 and 8. Two halves run
side by side to save time.

## Never touch real data

Every test uses a temporary folder. Keep it that way: one careless test could delete your library.

## Where bugs hide

- **Edges:** 31 December, the last page, an empty file.
- **Twice:** import again, sync again.
- **Out of order:** the older change arrives last.
- **Undo:** the misclick.
- **Awkward text:** curly quotes, accents, Chinese.
- **Collateral damage:** did changing one field alter another?

## The routine for a bug

1. Write a test that fails because of it.
2. Fix the code until it passes.
3. Keep the test.

Step 1 proves you understand the bug. Skip it and you may fix something else.

## What isn't covered

- A real phone. The tests use a phone-sized Edge window with touch.
- Tailscale.
- Read aloud, the dictionary and Open Library, which depend on other people's software.

## Exercises

1. In `sync.py`, change `>=` to `>` where `wins` is decided. Does a test fail? Should one?
2. Break a rule in `rules.ts` so that *no* test fails. Write the missing test.
