# Book Tracker

Your library, reader and notes in one private app: Goodreads and Moon+ Reader combined, without
the social network. It runs on your computer, installs on your phone, and works on either one
while the other is off.

- **Read** EPUBs and PDFs: themes, fonts, highlights, notes, bookmarks, search, dictionary, read
  aloud.
- **Track** shelves, progress, ratings, reviews, tags, series, rereads, yearly goals and streaks.
- **Import** from Goodreads and Moon+ Reader, as often as you like.
- **Discover** books chosen from your own ratings.
- **Sync** between devices whenever both are on.

The [textbook](docs/textbook/README.md) explains how it all works.

## Set up the computer

Needs Python 3.11+ and Node 22.12+. In PowerShell, from this folder:

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -e "backend[dev]"
npm --prefix frontend install
npm --prefix frontend run build
.venv\Scripts\python -m booktracker.recommender.train
```

The last line downloads about 90 MB of public ratings and trains the recommender. It takes a few
minutes, needs doing once, and can be skipped.

Start the app and open http://localhost:8000:

```powershell
.venv\Scripts\python -m booktracker
```

To have it start quietly when you log in (add `-Remove` to undo):

```powershell
powershell -ExecutionPolicy Bypass -File scripts\autostart.ps1
```

## Set up the phone

The phone needs a secure (https) address to keep the app offline. Tailscale provides one, visible
only to your own devices.

1. Install [Tailscale](https://tailscale.com/download) on the computer and the phone, and sign in
   to the same account on both.
2. On the computer, with the app running, run `tailscale serve --bg 8000`. The first time, it may
   give you a link to turn on HTTPS. It then prints an address ending in `.ts.net`.
3. Open that address in Chrome on the phone. From the menu, choose **Add to Home screen**, then
   **Install**.
4. Open the app once while the computer is on, so it can copy your library.

Books are kept on the phone after you open them there, or tap **Keep on this device**.

Use `tailscale serve`, never `tailscale funnel`. Funnel puts the app on the public internet, and it
has no login.

## Bring your books and notes

Everything is in **Settings** in the app.

- **Goodreads:** My Books > Import and export > Export library, then choose the CSV file.
- **Moon+ Reader:** export a book's notes and choose the `.mrexpt` file. If Moon+ syncs to Dropbox
  and Dropbox is on this computer, give the app that folder and it checks every 10 minutes.

Add the books first. Notes that don't match a book wait until you choose one.

## Your data

Everything is in the `data` folder, which git ignores. **Copy that folder somewhere safe now and
then.** Each device also holds a full copy of your library and notes, and will refill an empty
library, but book files come back only from a backup.

Changes made on the phone while the computer is off exist only on the phone until they sync. The
top of the app says how many are waiting. Don't clear Chrome's data for the app before they've gone.

## After changing the code

```powershell
.venv\Scripts\python -m pytest backend
npm --prefix frontend test
npm --prefix frontend run build
npm --prefix frontend run e2e
```

The last one runs the built app in Edge with a temporary library. While working on the frontend,
run `npm --prefix frontend run dev` next to the app and open http://localhost:5173.

| Variable | Changes |
| --- | --- |
| `BOOKTRACKER_DATA` | Where the library is kept |
| `BOOKTRACKER_PORT` | The port, normally 8000 |
| `BOOKTRACKER_HOSTS` | Extra host names to answer to, separated by commas |
