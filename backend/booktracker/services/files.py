"""Storing EPUB and PDF files."""

import hashlib
import posixpath
import tempfile
import zipfile
from pathlib import Path
from typing import BinaryIO
from urllib.parse import unquote
from xml.etree import ElementTree

MAX_SIZE = 500_000_000
MAX_XML = 5_000_000
MAX_COVER = 20_000_000
MEDIA_TYPES = {"epub": "application/epub+zip", "pdf": "application/pdf"}
IMAGE_TYPES = {
    b"\xff\xd8\xff": "image/jpeg",
    b"\x89PNG": "image/png",
    b"GIF8": "image/gif",
    b"RIFF": "image/webp",
}


class BadFile(ValueError):
    pass


def image_type(content: bytes) -> str | None:
    """Trust the bytes, not the name or a server's claim."""
    for start, media_type in IMAGE_TYPES.items():
        if content.startswith(start):
            return media_type
    return None


def detect_format(path: Path) -> str:
    with path.open("rb") as file:
        start = file.read(1024)
    if b"%PDF-" in start:
        return "pdf"
    try:
        with zipfile.ZipFile(path) as book:
            if book.read("mimetype").strip() == b"application/epub+zip":
                return "epub"
    except (zipfile.BadZipFile, KeyError, RuntimeError):
        pass
    raise BadFile("That isn't an EPUB or PDF file.")


def store(source: BinaryIO, folder: Path) -> tuple[str, str, int]:
    """Save an upload. Returns its id, format and size.

    The name on disk is a hash of the content. The same file is stored once,
    and an uploaded name is never used as a path.
    """
    digest, size = hashlib.sha256(), 0
    with tempfile.NamedTemporaryFile(dir=folder, suffix=".part", delete=False) as target:
        temporary = Path(target.name)
        try:
            while chunk := source.read(1 << 20):
                size += len(chunk)
                if size > MAX_SIZE:
                    raise BadFile("That file is larger than 500 MB.")
                digest.update(chunk)
                target.write(chunk)
        except BaseException:
            target.close()
            temporary.unlink()
            raise
    try:
        format = detect_format(temporary)
        id = digest.hexdigest()[:32]
        temporary.replace(folder / f"{id}.{format}")
    except BaseException:
        temporary.unlink(missing_ok=True)
        raise
    return id, format, size


def _read_limited(book: zipfile.ZipFile, name: str, limit: int) -> bytes:
    if book.getinfo(name).file_size > limit:
        raise BadFile("Part of that EPUB is too large.")
    return book.read(name)


def epub_details(path: Path) -> dict:
    """Title, authors, description and cover, or whatever of those can be found."""
    dc = "{http://purl.org/dc/elements/1.1/}"
    details = {"title": None, "authors": [], "description": None, "cover": None}
    try:
        with zipfile.ZipFile(path) as book:
            container = ElementTree.fromstring(
                _read_limited(book, "META-INF/container.xml", MAX_XML)
            )
            package_path = container.find(".//{*}rootfile").attrib["full-path"]
            package = ElementTree.fromstring(_read_limited(book, package_path, MAX_XML))
            details["title"] = " ".join((package.findtext(f".//{dc}title") or "").split()) or None
            details["authors"] = [
                " ".join(node.text.split())
                for node in package.iter(f"{dc}creator")
                if node.text and node.text.strip()
            ]
            items = {node.get("id"): node for node in package.iter() if node.tag.endswith("}item")}
            cover = next(
                (n for n in items.values() if "cover-image" in (n.get("properties") or "")), None
            )
            if cover is None:
                for meta in package.iter():
                    if meta.tag.endswith("}meta") and meta.get("name") == "cover":
                        cover = items.get(meta.get("content"))
            if cover is not None:
                folder = posixpath.dirname(package_path)
                name = posixpath.normpath(posixpath.join(folder, unquote(cover.get("href", ""))))
                content = _read_limited(book, name, MAX_COVER)
                details["cover"] = content if image_type(content) else None
    except (zipfile.BadZipFile, ElementTree.ParseError, KeyError, AttributeError, BadFile):
        # Odd metadata shouldn't stop someone reading the book.
        pass
    return details
