# 7. The frontend

## Two kinds of state

**Server state** is a copy of something in the database, such as the book on screen. **UI state**
exists only in the page, such as half-typed text. Many React bugs come from confusing them: the copy
drifts away from the original.

Our rule: after any change, replace the copy with what the server returned.

```tsx
run(async () => onChange(await api.updateBook(book.id, { review: text || null })));
```

## Loading: `useLoad`

Type "dune" quickly and four searches go out. If the reply for "d" arrives last, a naive page shows
the results for "d" under a box that says "dune".

```tsx
useEffect(() => {
  let current = true;
  load().then((result) => current && setData(result), ...);
  return () => { current = false; };
}, [key]);
```

When `key` changes, React runs the cleanup function first. The old request can still finish, but its
answer is ignored.

## Changing: `useAction`

Every button that talks to the server needs the same three things: disable itself while working, show
an error, and recover afterwards. `useAction` returns `busy`, `error` and `run`, so no button
forgets one.

## State in the URL

Library filters live in the address: `/?status=read&tag=sci-fi`. Back works, reload works, and you
can bookmark a view. Typing in the search box *replaces* the history entry instead of adding one.
Otherwise you'd press Back once per letter.

## Controlled and uncontrolled inputs

- The review box is **controlled**: React holds its text, because the button needs to know whether
  it differs from the saved version.
- The details form is **uncontrolled**: the browser holds nine fields, and we read them once on
  submit with `FormData`. That avoids nine pieces of state nobody looks at in between.

Uncontrolled inputs only read `defaultValue` when first drawn. To refresh one after a save, change
its `key`, as the progress box does with `key={book.current_page}`.

## Types at the boundary

`api.ts` mirrors `schemas.py` by hand. TypeScript trusts those types and can't check what the server
really sends, so change both files together.

## Development and everyday use

In development, Vite serves the pages on port 5173 and forwards `/api` to port 8000. For everyday
use, `npm run build` writes plain files to `frontend/dist` and FastAPI serves them. Any address that
isn't an API call gets `index.html`, which is why reloading `/books/3` works. The server checks for
that folder when it starts, so restart it after your first build.

## Exercises

1. Remove the `current` check from `useLoad`, slow the network in developer tools, and make the bug
   happen. Put it back.
2. The API can search every note (`GET /api/annotations?q=`) but no page uses it. **Keep:** build
   one, linking each result to its book.
3. **Keep:** warn before leaving a page with an unsaved review.
