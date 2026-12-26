import { lazy, StrictMode, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, NavLink, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { Icon, type IconName } from "./components/Icon.tsx";
import { loadStore, useAll } from "./data/store.ts";
import { startSync, useSyncState } from "./data/sync.ts";
import { AddPage } from "./pages/AddPage.tsx";
import { BookPage } from "./pages/BookPage.tsx";
import { DiscoverPage } from "./pages/DiscoverPage.tsx";
import { HomePage } from "./pages/HomePage.tsx";
import { LibraryPage } from "./pages/LibraryPage.tsx";
import { NotesPage } from "./pages/NotesPage.tsx";
import { SettingsPage } from "./pages/SettingsPage.tsx";
import { StatsPage } from "./pages/StatsPage.tsx";
import "./styles.css";

// The reader is large, so it loads when a book is first opened.
const ReaderPage = lazy(() => import("./reader/ReaderPage.tsx"));

const TABS: [string, string, IconName][] = [
  ["/", "Home", "home"],
  ["/library", "Library", "library"],
  ["/notes", "Notes", "note"],
  ["/discover", "Discover", "discover"],
  ["/stats", "Stats", "stats"],
];

function SyncLink() {
  const sync = useSyncState();
  const conflicts = useAll("conflict").length;
  const text =
    sync.state === "error" || sync.message
      ? "Sync problem"
      : conflicts
        ? `${conflicts} to review`
        : sync.waiting
          ? `${sync.waiting} waiting`
          : sync.state === "offline"
            ? "Offline"
            : "Synced";
  return (
    <Link to="/settings" className="sync-link" aria-label={`${text}. Settings`}>
      <span>{text}</span>
      <Icon name="settings" />
    </Link>
  );
}

function Layout() {
  const { pathname } = useLocation();
  useEffect(() => {
    // In braces: some browsers return a promise here, which React would try to call.
    scrollTo(0, 0);
  }, [pathname]);
  return (
    <>
      <header className="topbar">
        <nav className="tabs" aria-label="Main">
          {TABS.map(([to, label, icon]) => (
            <NavLink key={to} to={to} end={to === "/"}>
              <Icon name={icon} />
              {label}
            </NavLink>
          ))}
        </nav>
        <SyncLink />
      </header>
      <main>
        <Outlet />
      </main>
    </>
  );
}

function UpdateNotice() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);

  useEffect(() => {
    if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
    const hadOne = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener("controllerchange", () => hadOne && location.reload());
    void navigator.serviceWorker.register("/sw.js").then((registration) => {
      const check = () => {
        if (registration.waiting && navigator.serviceWorker.controller) {
          setWaiting(registration.waiting);
        }
      };
      check();
      registration.addEventListener("updatefound", () =>
        registration.installing?.addEventListener("statechange", check),
      );
    }, console.error);
  }, []);

  if (!waiting) return null;
  return (
    <p className="toast" role="status">
      A new version is ready. <button onClick={() => waiting.postMessage("update")}>Update</button>
    </p>
  );
}

function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<p className="loading">Opening…</p>}>
        <Routes>
          <Route path="/read/:id" element={<ReaderPage />} />
          <Route element={<Layout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/library" element={<LibraryPage />} />
            <Route path="/books/:id" element={<BookPage />} />
            <Route path="/notes" element={<NotesPage />} />
            <Route path="/discover" element={<DiscoverPage />} />
            <Route path="/stats" element={<StatsPage />} />
            <Route path="/add" element={<AddPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<p>That page doesn't exist.</p>} />
          </Route>
        </Routes>
      </Suspense>
      <UpdateNotice />
    </BrowserRouter>
  );
}

const root = createRoot(document.getElementById("root")!);
loadStore().then(
  () => {
    startSync();
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  },
  (error) =>
    root.render(
      <p className="loading">
        This browser wouldn't open its storage, which the app needs: {String(error)}
      </p>,
    ),
);
