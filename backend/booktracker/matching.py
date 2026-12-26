"""Deciding whether two books are the same one."""

import re
import unicodedata


def normalise(text: str | None) -> str:
    """Lower case, no accents, no punctuation: 'Les Misérables!' -> 'les miserables'"""
    decomposed = unicodedata.normalize("NFKD", (text or "").casefold())
    plain = "".join(char for char in decomposed if unicodedata.category(char) != "Mn")
    return " ".join(re.sub(r"[^\w]|_", " ", plain).split())


def book_key(title: str, authors: list[str]) -> tuple[str, str]:
    return normalise(title), normalise(authors[0] if authors else "")


def match_label(label: str, books: dict[str, dict]) -> str | None:
    """Find the one book that a name like 'Dune - Frank Herbert.epub' refers to.

    Returns None unless exactly one book fits: attaching notes to the wrong
    book is worse than asking.
    """
    label = re.sub(r"\.(epub|pdf|mobi|azw3?|fb2|txt|docx?|cbz|zip)$", "", label, flags=re.I)
    whole = normalise(label)
    parts = [normalise(part) for part in re.split(r"\s+-\s+|_-_|[()\[\]]", label)]
    found = set()
    for id, book in books.items():
        title = normalise(book["title"])
        short = normalise(book["title"].split(":")[0])
        authors = {normalise(name) for name in book["authors"]}
        if title and title == whole:
            found.add(id)
        elif authors & set(parts) and (title in parts or (short and short in parts)):
            found.add(id)
    return found.pop() if len(found) == 1 else None
