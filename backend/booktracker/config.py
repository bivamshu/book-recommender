"""Paths and settings. Override the data folder with BOOKTRACKER_DATA."""

import os
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = REPO_ROOT / "backend"
FRONTEND_DIST = REPO_ROOT / "frontend" / "dist"

DATA_DIR = Path(os.environ.get("BOOKTRACKER_DATA", REPO_ROOT / "data"))
DATABASE_PATH = DATA_DIR / "library.db"
