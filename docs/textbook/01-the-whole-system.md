# 1. The whole system

## Every device has the whole library

Most web apps are a window onto a server. When the server is unreachable, there's nothing to see.
This one is different:

```
Phone                                 Computer
+-----------------------+             +--------------------------------+
| React app             |             | React app (same code)          |
| IndexedDB: full copy  |             | IndexedDB: full copy           |
+----------+------------+             +---------------+----------------+
           |        /api/sync, when both are on       |
           +-------------------->  FastAPI  <---------+
                                      |
                          data/library.db, files, covers
```

Pages read and write the copy on their own device. They never wait for the network. In the
background, each device exchanges changes with the server on the computer.

This is called **local-first**. We chose it because you wanted the phone to work with the laptop
off, without renting a server. It costs one hard problem: two copies can disagree. Chapter 4 is
about that.

## Who does what

| Job | Where | Why |
| --- | --- | --- |
| Showing, editing, searching, stats | Each device | Must work offline |
| Merging changes | Server | One referee is simpler than two |
| Imports, uploads, book lookup | Server | Needs files, or other websites |
| Recommendations | Server | Needs a 10,000-book model |

The last two rows need the computer. The app saves the latest recommendations so that they can
still be read without it.

## Follow one tap

You rate a book 4.5 on the phone, on a bus, with the laptop off.

1. `BookPage.tsx` calls `put("book", id, { rating: 4.5 })`.
2. `store.ts` updates memory, and the page redraws at once.
3. In one transaction, it saves the record and adds the change to the **outbox**.
4. `sync.ts` tries to send it, fails, and shows "1 waiting".
5. At home, the app is opened again. The change is sent, and the server merges it.
6. The laptop's browser asks for news, receives the record, and shows 4.5.

Nothing in steps 1 to 3 knows whether you're online. That's the point.

## A map of the code

```
backend/booktracker/
  kinds.py        what a book, read, highlight... looks like
  db.py           the database
  sync.py         merging
  api.py          URLs
  main.py         start-up and security
  services/       Goodreads, Moon+, Open Library, files, covers
  recommender/    data, models, evaluation, training, serving
frontend/src/
  data/           the device's copy: store, sync, rules, stats
  reader/         EPUB and PDF
  pages/          one file per screen
  components/     pieces shared by pages
  sw.js           keeps the app itself available offline
```

## Exercises

1. Open the app, stop the server, and use the app for a minute. Watch the top corner. Start the
   server again.
2. In your browser's developer tools, find IndexedDB > booktracker. Find a book in `records`. Rate
   it with the server off, then look in `outbox`.
3. Which features stop working with the server off? Check your list against the table.
