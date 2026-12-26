"""Paths and settings. Override the data folder with BOOKTRACKER_DATA."""

import os
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
FRONTEND_DIST = REPO_ROOT / "frontend" / "dist"

DATA_DIR = Path(os.environ.get("BOOKTRACKER_DATA", REPO_ROOT / "data"))
GOODBOOKS_DIR = REPO_ROOT / "data" / "goodbooks"
MODEL_DIR = Path(os.environ.get("BOOKTRACKER_MODELS", REPO_ROOT / "models"))

PORT = int(os.environ.get("BOOKTRACKER_PORT", "8000"))

# Names this server answers to. Anything else is refused, which stops a hostile
# web page from reaching it through a domain that points at 127.0.0.1.
ALLOWED_HOSTS = ["localhost", "127.0.0.1", "testserver", "*.ts.net"] + [
    host for host in os.environ.get("BOOKTRACKER_HOSTS", "").split(",") if host
]
