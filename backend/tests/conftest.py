import pytest
from fastapi.testclient import TestClient

from booktracker import config
from booktracker.db import Library
from booktracker.main import app


@pytest.fixture
def library(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "MODEL_DIR", tmp_path / "models")
    library = Library(tmp_path / "data")
    yield library
    library.close()


@pytest.fixture
def client(library):
    # Not used as a context manager, so startup never opens the real library.
    app.state.library = library
    return TestClient(app)


class Device:
    """A phone or browser: sends changes, and keeps what it receives."""

    def __init__(self, client, name):
        self.client, self.name = client, name
        self.server_id, self.since, self.records, self.count = None, 0, {}, 0

    def sync(self, *changes):
        reply = self.client.post(
            "/api/sync",
            json={"server_id": self.server_id, "since": self.since, "changes": list(changes)},
        )
        assert reply.status_code == 200, reply.text
        reply = reply.json()
        if not reply["reset"]:
            self.server_id, self.since = reply["server_id"], reply["rev"]
        for record in reply["records"]:
            self.records[record["kind"], record["id"]] = record
        return reply

    def edit(self, kind, id, at, base=None, **fields):
        self.count += 1
        return {
            "op": f"{self.name}-{self.count}",
            "kind": kind,
            "id": id,
            "fields": fields,
            "times": dict.fromkeys(fields, at),
            "base": base or {},
        }

    def delete(self, kind, id, at):
        change = self.edit(kind, id, at)
        return {**change, "times": {"deleted": at}}

    def data(self, kind, id):
        return self.records[kind, id]["data"]

    def live(self, kind):
        return {
            id: record["data"]
            for (its_kind, id), record in self.records.items()
            if its_kind == kind and not record["deleted"]
        }


@pytest.fixture
def phone(client):
    return Device(client, "phone")


@pytest.fixture
def laptop(client):
    return Device(client, "laptop")


@pytest.fixture
def add(laptop):
    def add_book(id="b", title="Dune", authors=("Frank Herbert",), **fields):
        change = laptop.edit("book", id, 1, title=title, authors=list(authors), **fields)
        assert laptop.sync(change)["rejected"] == []
        return id

    return add_book
