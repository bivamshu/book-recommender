import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, NavLink, Route, Routes } from "react-router-dom";
import { AddPage } from "./pages/AddPage";
import { BookPage } from "./pages/BookPage";
import { LibraryPage } from "./pages/LibraryPage";
import { StatsPage } from "./pages/StatsPage";
import "./styles.css";

function App() {
  return (
    <BrowserRouter>
      <header className="topbar">
        <nav>
          <NavLink to="/" end>
            Library
          </NavLink>
          <NavLink to="/stats">Stats</NavLink>
          <NavLink to="/add">Add books</NavLink>
        </nav>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<LibraryPage />} />
          <Route path="/books/:id" element={<BookPage />} />
          <Route path="/stats" element={<StatsPage />} />
          <Route path="/add" element={<AddPage />} />
          <Route path="*" element={<p>That page doesn't exist.</p>} />
        </Routes>
      </main>
    </BrowserRouter>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
