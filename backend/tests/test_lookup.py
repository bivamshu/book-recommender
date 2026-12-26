import httpx

from booktracker.services import openlibrary

DOC = {"key": "/works/OL1W", "title": "Dune", "author_name": ["Frank Herbert"], "cover_i": 7}


def test_marks_books_already_owned(client, add, monkeypatch):
    book = add(openlibrary_key="/works/OL1W")
    results = [openlibrary.parse_result(DOC), openlibrary.parse_result({**DOC, "key": "/works/OL2W"})]
    monkeypatch.setattr(openlibrary, "search", lambda _query: results)
    found = client.get("/api/lookup", params={"q": "dune"}).json()
    assert [item["book_id"] for item in found] == [book["id"], None]
    assert found[0]["cover_url"] == "https://covers.openlibrary.org/b/id/7-M.jpg"


def test_outage_gives_a_clear_error(client, monkeypatch):
    def fail(_query):
        raise httpx.ConnectTimeout("timed out")

    monkeypatch.setattr(openlibrary, "search", fail)
    response = client.get("/api/lookup", params={"q": "dune"})
    assert response.status_code == 502
    assert "Open Library" in response.json()["detail"]
