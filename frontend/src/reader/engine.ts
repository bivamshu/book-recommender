/** What the reader page needs from a book, whatever its format. */

export interface TocItem {
  label: string;
  target: string;
  depth: number;
}

export interface Hit {
  target: string;
  text: string;
}

export interface Mark {
  id: string;
  /** null when the note was imported and hasn't been found in the book yet. */
  locator: string | null;
  quote: string | null;
  color: string;
}

export interface Place {
  locator: string;
  /** null until the length of the book is known. */
  percent: number | null;
  chapter: string | null;
  page: number | null;
}

export interface Selected {
  quote: string;
  locator: string;
}

export interface Settings {
  theme: "light" | "sepia" | "dark";
  font: "book" | "serif" | "sans";
  size: number;
  spacing: number;
  margin: number;
  zoom: number;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: "light",
  font: "book",
  size: 100,
  spacing: 1.5,
  margin: 5,
  zoom: 100,
};

export const THEMES = {
  light: { background: "#ffffff", text: "#1b2026", link: "#17594a" },
  sepia: { background: "#f4ecd8", text: "#4a3b28", link: "#7a4a12" },
  dark: { background: "#15181c", text: "#c9ced4", link: "#7fd1b9" },
};

export interface Events {
  onMove(place: Place): void;
  onSelect(selected: Selected | null): void;
  onMark(id: string): void;
  onTap(zone: "left" | "middle" | "right"): void;
}

export interface Engine {
  toc: TocItem[];
  next(): Promise<void>;
  previous(): Promise<void>;
  goTo(target: string): Promise<void>;
  goToPercent(percent: number): Promise<void>;
  search(query: string, cancelled: () => boolean): Promise<Hit[]>;
  setMarks(marks: Mark[]): void;
  applySettings(settings: Settings): Promise<void>;
  clearSelection(): void;
  /** Text on the screen now, for reading aloud. */
  visibleText(): Promise<string>;
  /** Find imported quotes. Only includes those that appear exactly once. */
  locate(quotes: Map<string, string>): Promise<Map<string, string>>;
  destroy(): void;
}

export const MAX_HITS = 200;

/** A tap near an edge turns the page; one in the middle shows the menus. */
export function tapZone(x: number, width: number): "left" | "middle" | "right" {
  if (x < width * 0.3) return "left";
  return x > width * 0.7 ? "right" : "middle";
}

/** Quotes found once across every section, given each section's matches. */
export class QuoteCounter {
  private found = new Map<string, { count: number; locator: string }>();

  add(id: string, count: number, locator: () => string) {
    const before = this.found.get(id);
    if (before) before.count += count;
    else this.found.set(id, { count, locator: locator() });
  }

  unique(): Map<string, string> {
    const once = [...this.found].filter(([, { count }]) => count === 1);
    return new Map(once.map(([id, { locator }]) => [id, locator]));
  }
}
