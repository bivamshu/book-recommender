/** Finding words in a document despite differences in spacing, quotes and dashes. */

const REPLACEMENTS: [RegExp, string][] = [
  [/[\u2018\u2019\u201a\u201b\u2032`]/, "'"],
  [/[\u201c\u201d\u201e\u201f\u2033\u00ab\u00bb]/, '"'],
  [/[\u2010-\u2015\u2212]/, "-"],
];

function simplify(char: string): string {
  if (char === "\u00ad" || char === "\u200b" || char === "\ufeff") return ""; // invisible
  for (const [pattern, plain] of REPLACEMENTS) if (pattern.test(char)) return plain;
  return char.normalize("NFKC").toLowerCase();
}

export interface Simplified {
  text: string;
  /** For each character of `text`, where it came from in the original. */
  from: number[];
}

/** With spaces "drop", quotes match even where line breaks were added or lost. */
export function simplifyText(original: string, spaces: "keep" | "drop"): Simplified {
  let text = "";
  const from: number[] = [];
  for (let index = 0; index < original.length; index += 1) {
    const char = original[index]!;
    let plain = simplify(char);
    if (/\s/.test(char)) plain = spaces === "drop" || text.endsWith(" ") ? "" : " ";
    for (const unit of plain) {
      for (let part = 0; part < unit.length; part += 1) from.push(index);
      text += unit;
    }
  }
  return { text, from };
}

export interface Match {
  start: number;
  end: number;
}

export function findAll(
  original: string,
  wanted: string,
  spaces: "keep" | "drop",
  limit = Infinity,
): Match[] {
  const needle = simplifyText(wanted.trim(), spaces).text.trim();
  if (!needle) return [];
  const { text, from } = simplifyText(original, spaces);
  const matches: Match[] = [];
  let at = text.indexOf(needle);
  while (at !== -1 && matches.length < limit) {
    matches.push({ start: from[at]!, end: from[at + needle.length - 1]! + 1 });
    at = text.indexOf(needle, at + needle.length);
  }
  return matches;
}

export function excerpt(original: string, match: Match, around = 45): string {
  const start = Math.max(0, match.start - around);
  const end = Math.min(original.length, match.end + around);
  const text = original.slice(start, end).replace(/\s+/g, " ").trim();
  return `${start ? "…" : ""}${text}${end < original.length ? "…" : ""}`;
}

/** The text of part of a page, and a way back from text positions to the page. */
export class DocumentText {
  readonly text: string;
  private nodes: Text[] = [];
  private starts: number[] = [];

  constructor(root: Node) {
    const document = root.ownerDocument ?? (root as Document);
    const walker = document.createTreeWalker(root, 4 /* text nodes */, (node) =>
      /^(script|style|title)$/i.test(node.parentElement?.localName ?? "") ? 2 : 1,
    );
    const pieces: string[] = [];
    let length = 0;
    let previous: Element | null = null;
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      const block = node.parentElement?.closest("p,div,li,td,th,h1,h2,h3,h4,h5,h6,blockquote,dd,dt") ?? null;
      if (previous && block !== previous) {
        // Paragraphs touch in the source, but their words shouldn't join up.
        pieces.push("\n");
        length += 1;
      }
      previous = block;
      this.nodes.push(node);
      this.starts.push(length);
      pieces.push(node.data);
      length += node.data.length;
    }
    this.text = pieces.join("");
  }

  private locate(position: number): [Text, number] {
    let low = 0;
    let high = this.starts.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (this.starts[middle]! <= position) low = middle;
      else high = middle - 1;
    }
    const node = this.nodes[low]!;
    return [node, Math.min(position - this.starts[low]!, node.data.length)];
  }

  range(match: Match): Range {
    const [startNode, startOffset] = this.locate(match.start);
    const [endNode, endOffset] = this.locate(match.end - 1);
    const range = startNode.ownerDocument.createRange();
    range.setStart(startNode, startOffset);
    range.setEnd(endNode, Math.min(endOffset + 1, endNode.data.length));
    return range;
  }
}

/**
 * Split text for reading aloud. Browsers cut long speeches off, but a pause at
 * every full stop would break up "Mrs. Bennet", so short sentences are joined.
 */
export function speechParts(text: string, enough = 160): string[] {
  const parts: string[] = [];
  let part = "";
  for (const sentence of text.match(/[^.!?。！？\n]*[.!?。！？\n]*["'”’)]*\s*/g) ?? []) {
    part += sentence;
    if (part.length >= enough) {
      parts.push(part.trim());
      part = "";
    }
  }
  if (part.trim()) parts.push(part.trim());
  return parts.filter(Boolean);
}
