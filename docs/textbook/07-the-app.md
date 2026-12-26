# 7. The app on each device

## The store

`store.ts` holds the library in memory and saves it in IndexedDB, the browser's own database. A page
asks for a kind and redraws when it changes:

```tsx
const books = useAll("book");
```

There's no loading state, because there's nothing to wait for. Pages filter and sort with ordinary
array methods.

`put` updates memory, then saves the record and its outbox entry **in one transaction**. If they were
saved separately, a crash in between could leave a change that never syncs.

## Two kinds of request

Editing is instant and local. Jobs for the computer aren't, so they need care:

- `useLoad` loads something when a key changes. If you ask for A and then B, and A's reply arrives
  last, it's ignored.
- `useAction` runs a button's job. It keeps track of "busy" and any error, so no button forgets one.

`remote.ts` syncs before and after each job. An import has to see your latest edits, and you want to
see its results.

## Installing: the service worker

Offline data is no use if the app itself won't load. `sw.js` is a script the browser keeps running
between the page and the network:

| Request | Answer |
| --- | --- |
| The app's own files | From the saved copy |
| Covers | From the saved copy, or fetch and save |
| Everything else under `/api` | Always the network |

A new version downloads in the background, then waits. Swapping files under a running page can break
it, so the app shows "A new version is ready" and you choose when.

Browsers only allow this on a secure address. `localhost` counts as one, and Tailscale provides
another for the phone.

## State in the URL

Library filters live in the address: `/library?status=read&tag=sci-fi`. Back works, reload works, and
you can bookmark a view. Typing in the search box *replaces* the history entry. Otherwise you'd press
Back once per letter.

## A bug worth remembering

This crashed every page in newer browsers:

```tsx
useEffect(() => scrollTo(0, 0), [pathname]);
```

An arrow function without braces returns its value. React treats whatever an effect returns as a
clean-up function. `scrollTo` used to return nothing; now it returns a promise, and React tried to
call it. Use braces when you don't mean to return.

## Exercises

1. In developer tools, turn on Offline and reload. Then find the saved files under Cache Storage.
2. Open the app in two tabs and change a rating in one. How does the other find out?
3. **Keep:** show progress while keeping a large book on the device.
