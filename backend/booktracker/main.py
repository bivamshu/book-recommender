"""Application entry point."""

import asyncio
import logging
import mimetypes
from contextlib import asynccontextmanager
from urllib.parse import urlsplit

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import config
from .api import router
from .db import Library
from .services import moonreader
from .sync import Writer

log = logging.getLogger("booktracker")
MOON_INTERVAL = 600

# Windows takes file types from the registry, where other programs can change them.
# Browsers refuse to run a script with the wrong type.
for extension, media_type in {
    ".js": "text/javascript",
    ".mjs": "text/javascript",
    ".css": "text/css",
    ".wasm": "application/wasm",
    ".webmanifest": "application/manifest+json",
}.items():
    mimetypes.add_type(media_type, extension)

# Scripts may only come from this server, so a script hidden in an EPUB can't run.
CONTENT_POLICY = "; ".join(
    [
        "default-src 'self'",
        "script-src 'self' 'wasm-unsafe-eval'",
        "style-src 'self' 'unsafe-inline' blob:",
        "img-src 'self' https: data: blob:",
        "font-src 'self' data: blob:",
        "media-src 'self' blob:",
        "connect-src 'self' blob: data: https://api.dictionaryapi.dev",
        "worker-src 'self' blob:",
        "frame-src 'self' blob:",
        "object-src 'none'",
        "base-uri 'self' blob:",
        "frame-ancestors 'self'",
    ]
)


def _read_moon_folder(library: Library) -> None:
    try:
        with library.write() as session:
            writer = Writer(session)
            moonreader.sync_folder(writer)
            writer.finish()
    except Exception:
        log.exception("Couldn't read the Moon+ folder")


async def _watch_moon_folder(library: Library) -> None:
    while True:
        await asyncio.to_thread(_read_moon_folder, library)
        await asyncio.sleep(MOON_INTERVAL)


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.library = Library(config.DATA_DIR)
    watcher = asyncio.create_task(_watch_moon_folder(app.state.library))
    yield
    watcher.cancel()
    app.state.library.close()


app = FastAPI(title="Book Tracker", lifespan=lifespan)


@app.middleware("http")
async def protect(request: Request, call_next):
    # Browsers name the page a request comes from. Other sites have no business here.
    origin = request.headers.get("origin")
    if origin and urlsplit(origin).netloc != request.headers.get("host"):
        return JSONResponse({"detail": "Requests from other sites aren't allowed."}, 403)
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    if not request.url.path.startswith(("/docs", "/openapi")):
        response.headers["Content-Security-Policy"] = CONTENT_POLICY
    return response


app.add_middleware(TrustedHostMiddleware, allowed_hosts=config.ALLOWED_HOSTS)
app.include_router(router)


@app.get("/{path:path}", include_in_schema=False)
def frontend(path: str):
    if path.startswith("api/"):
        raise HTTPException(404, "Not found")
    root = config.FRONTEND_DIST.resolve()
    file = (root / path).resolve()
    if path and file.is_file() and file.is_relative_to(root):
        # Built files carry a hash in their name. Everything else must be rechecked.
        hashed = path.startswith("assets/")
        cache = "public, max-age=31536000, immutable" if hashed else "no-cache"
        return FileResponse(file, headers={"Cache-Control": cache})
    if not (root / "index.html").is_file():
        raise HTTPException(503, "Build the frontend first: npm --prefix frontend run build")
    if path.startswith("assets/"):
        raise HTTPException(404, "Not found")
    # Pages such as /books/3 are drawn by React.
    return FileResponse(root / "index.html", headers={"Cache-Control": "no-cache"})
