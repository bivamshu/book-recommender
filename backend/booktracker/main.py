"""Application entry point: uvicorn booktracker.main:app"""

from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from . import config, db
from .routers import books, library


@asynccontextmanager
async def lifespan(_app: FastAPI):
    db.migrate(db.engine)
    yield


app = FastAPI(title="Book Tracker", lifespan=lifespan)
app.include_router(books.router)
app.include_router(library.router)

if config.FRONTEND_DIST.is_dir():
    app.mount("/assets", StaticFiles(directory=config.FRONTEND_DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def frontend(path: str):
        # Page URLs such as /books/3 are handled by React, so all get index.html.
        if path.startswith("api/"):
            raise HTTPException(404, "Not found")
        return FileResponse(config.FRONTEND_DIST / "index.html")
