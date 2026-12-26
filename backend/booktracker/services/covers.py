"""Keep a local copy of each cover, so pages are quick and work offline."""

import hashlib
from pathlib import Path

import httpx

from .files import MAX_COVER, image_type


def cover_path(folder: Path, url: str) -> Path:
    return folder / hashlib.sha256(url.encode()).hexdigest()


def fetch_cover(folder: Path, url: str) -> Path | None:
    path = cover_path(folder, url)
    if path.exists():
        return path
    if not url.startswith("https://"):
        return None
    content = b""
    with httpx.stream("GET", url, timeout=20, follow_redirects=True) as response:
        if response.status_code != 200:
            return None
        for chunk in response.iter_bytes():
            content += chunk
            if len(content) > MAX_COVER:
                return None
    if not image_type(content):
        return None
    temporary = path.with_suffix(".part")
    temporary.write_bytes(content)
    temporary.replace(path)
    return path


def save_cover(folder: Path, content: bytes) -> str:
    """Store a cover taken from an EPUB. Returns the address that finds it again."""
    url = f"epub:{hashlib.sha256(content).hexdigest()}"
    cover_path(folder, url).write_bytes(content)
    return url
