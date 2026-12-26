# 8. Testing

## What we test

The tests drive the app through its API, with a real SQLite file. They don't care how a function is
written, only what the app does, so you can rewrite the insides and keep the tests.

```python
def test_marking_read_directly_invents_no_date(client, add):
    assert add(status="read")["reads"] == []
```

The name states a rule. When it fails, you know which promise broke before reading any code.

## Fixtures

`conftest.py` provides:

- `engine`: a new database in a temporary folder, built by running the real migrations.
- `client`: a pretend browser, connected to that database through `dependency_overrides`.
- `add`: creates a book in one line.

Every test starts empty, so order never matters. `client` also avoids running the app's startup
code, which would open your real library. **Tests must never be able to touch real data.**

## Fake the outside world

`test_lookup.py` replaces `openlibrary.search`. A test that calls the real site fails when your
Wi-Fi does, and tells you nothing about your code. The price is that it won't notice if Open Library
changes its format. You'll find that out by using the app.

## Where bugs hide

Ordinary cases usually work. Look here instead:

- **Edges:** 31 December, the last page, an empty file.
- **Twice:** import again, save again, migrate again.
- **Undo:** the misclick.
- **Awkward characters:** searching for `%`, which means "anything" in SQL.
- **Collateral damage:** did changing one field alter another?

## The routine for a bug

1. Write a test that fails because of it.
2. Fix the code until the test passes.
3. Keep the test.

Step 1 proves you understand the bug. Skip it and you may fix something else.

## What isn't covered

There are no automated frontend tests, only type checking. If a page breaks twice, add Playwright
and test that flow.

## Exercises

1. Delete `exclude_unset=True` in `update_book`. How many tests fail? Put it back.
2. Break one rule in `set_status` so that *no* test fails. Write the missing test.
