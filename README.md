# Book Tracker

A private, self-hosted book tracker that will grow into a reader and recommender.

| Step | What | State |
| --- | --- | --- |
| 1 | Shelves, progress, ratings, reviews, tags, notes, goals, stats, Goodreads import | Built |
| 2 | Moon+ Reader highlights and notes import | Planned |
| 3 | EPUB and PDF reader with highlighting | Planned |
| 4 | Recommendations | Planned |

The [textbook](docs/textbook/README.md) explains how it works and how the next steps will be built.

## Set up

Needs Python 3.11+ and Node 22.12+. In PowerShell, from the repo root:

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -e "backend[dev]"
npm --prefix frontend install
npm --prefix frontend run build
```

## Run

```powershell
.venv\Scripts\python -m uvicorn booktracker.main:app
```

Open http://127.0.0.1:8000. API docs are at http://127.0.0.1:8000/docs.

While changing the frontend, also run `npm --prefix frontend run dev` and open
http://localhost:5173, which updates as you save.

## Test

```powershell
.venv\Scripts\python -m pytest backend
npm --prefix frontend run typecheck
```

## Your data

Everything is in `data/library.db`, which git ignores. To back it up, stop the app and copy
the `data` folder. Set `BOOKTRACKER_DATA` to keep it somewhere else.

There is no login. The app only accepts connections from this computer by default. Adding
`--host 0.0.0.0` opens it to your phone, and to everyone else on the same network, so only do
that on a network you trust.
