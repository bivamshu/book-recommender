import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from booktracker import db
from booktracker.main import app


@pytest.fixture
def engine(tmp_path):
    engine = db.make_engine(tmp_path / "test.db")
    db.migrate(engine)
    yield engine
    engine.dispose()


@pytest.fixture
def client(engine):
    make_session = sessionmaker(engine, expire_on_commit=False)

    def session():
        with make_session() as open_session:
            yield open_session

    app.dependency_overrides[db.get_session] = session
    # Not used as a context manager, so startup never touches the real library.
    yield TestClient(app)
    app.dependency_overrides.clear()


@pytest.fixture
def add(client):
    def add_book(title="Dune", **fields):
        response = client.post("/api/books", json={"title": title, **fields})
        assert response.status_code == 201, response.text
        return response.json()

    return add_book
