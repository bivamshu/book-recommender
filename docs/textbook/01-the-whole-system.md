# 1. The whole system

## Three parts

```
Browser (React)  --HTTP/JSON-->  Server (FastAPI)  --SQL-->  data/library.db (SQLite)
                                       |
                                       +--HTTP-->  Open Library
```

- **The browser** draws pages and holds temporary state, such as text you haven't saved.
- **The server** owns the rules. Nothing reaches the database without passing through it.
- **The database** is the only permanent state. Delete everything else and your library survives.

Whenever you wonder where code belongs, ask which of those jobs it is.

## Why these tools

| Choice | Reason | What we give up |
| --- | --- | --- |
| SQLite | One file, no server to run, easy to copy | Many simultaneous writers, which one person never needs |
| FastAPI | Checks input from type hints and writes API docs for you | Django's ready-made admin site and login |
| React | The reader in step 3 needs a lot of interactive UI | Simpler server-rendered pages |
| Python on the server | The recommender can share the code and database | One language across the stack |

## Follow one click

You change a book's rating to 4.5:

1. `RatingSelect` in `BookPage.tsx` calls `update({ rating: 4.5 })`.
2. `api.updateBook` sends `PATCH /api/books/1` with the body `{"rating": 4.5}`.
3. FastAPI finds `update_book` in `routers/books.py` and checks the body against `BookUpdate`.
   A rating of 7 stops here with status 422.
4. The function changes the `Book` object. SQLAlchemy turns that into an `UPDATE` on commit.
5. The server returns the whole updated book, and React redraws from it.

Step 5 matters. The page shows what the server *stored*, not what it hoped was stored.

## A map of the code

```
backend/booktracker/
  main.py        creates the app, runs migrations, serves the built frontend
  config.py      where files live
  db.py          connections and sessions
  models.py      database tables
  schemas.py     JSON shapes
  routers/       HTTP: URLs, status codes
  services/      rules and outside data: no knowledge of URLs
backend/migrations/   history of the database's shape
frontend/src/
  api.ts         every call to the server
  hooks.ts       loading data, running actions
  pages/         one file per screen
```

Dependencies point one way: routers use services, and services use models. A service that raised
an `HTTPException` would be awkward to reuse from a command-line script, so services raise
ordinary errors and routers translate them.

## Exercises

1. Open the Network tab in your browser's developer tools, change a rating, and find the request,
   its body and its response.
2. Open `/docs` on the running server and create a book from there.
3. Stop the server, then change a rating. Which line of `api.ts` produces the message you see?
