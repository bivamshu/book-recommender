"""python -m booktracker"""

import sys

import uvicorn

from . import config


def main() -> None:
    if sys.stdout is None:
        # Started by pythonw at login: there's no window to print to.
        config.DATA_DIR.mkdir(parents=True, exist_ok=True)
        log = open(config.DATA_DIR / "server.log", "w", encoding="utf-8", buffering=1)
        sys.stdout = sys.stderr = log
    # Only this computer can connect. Tailscale passes phone requests on to it.
    uvicorn.run("booktracker.main:app", host="127.0.0.1", port=config.PORT, access_log=False)


if __name__ == "__main__":
    main()
