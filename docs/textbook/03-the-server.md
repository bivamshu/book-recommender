# 3. The server

## Small on purpose

Everyday edits all go through one URL, `POST /api/sync`. The rest of `api.py` is jobs a phone can't
do alone: look up a book, import a file, store an EPUB, recommend something. Browse them at
http://localhost:8000/docs.

## Layers point one way

`api.py` knows about HTTP. `services/` doesn't. A service raises an ordinary error such as
`MoonError`, and the route turns it into a status code:

- **404**: that doesn't exist.
- **409**: valid, but it clashes with what's there.
- **422**: the input is wrong.
- **502**: we're fine, but Open Library isn't.

The last is worth separating. "Open Library isn't responding" says wait. A plain 500 says go and
debug.

## One writer at a time

Each change gets the next revision number. If two requests both read "812" and wrote "813", a device
could miss one of them for ever. `Library.write()` holds a lock, so writers take turns. Reading
needs no lock.

Slow work, such as downloading a cover, happens *outside* the lock.

## Never trust a file

`services/files.py` accepts uploads. Its rules apply to any app that does:

- **The name is only a label.** Files are saved under a hash of their content, so a name like
  `../../library.db` can't point anywhere. The same file is also only stored once.
- **Look at the bytes, not the extension.** A PDF starts with `%PDF-`.
- **Limit sizes,** including sizes *inside* a zip.
- **Finish, then rename.** Content goes to a temporary file first, so a failed upload never leaves
  half a book behind.

## Safe without a login

The server listens on `127.0.0.1`, so only programs on this computer can reach it. Tailscale passes
on requests from your own devices.

A quieter danger remains: any website you visit can make *your browser* send requests to
`localhost`. Two checks in `main.py` stop that:

- **Origin.** Browsers say which site a request comes from. If it isn't us, it's refused.
- **Host.** A hostile domain can be pointed at `127.0.0.1`. We only answer to names we know.

A third header, the **content policy**, tells the browser to run only scripts from this server. If a
book contains a script, it doesn't run.

## Exercises

1. In `/docs`, call `/api/export`. What would you need to rebuild your library elsewhere?
2. Remove the Origin check. Which test fails? Put it back.
3. **Keep:** delete stored files whose record was deleted more than 30 days ago. Why wait?
