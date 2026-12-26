from datetime import date, timedelta

import pytest

TODAY = date.today().isoformat()


def patch(client, book, **changes):
    response = client.patch(f"/api/books/{book['id']}", json=changes)
    assert response.status_code == 200, response.text
    return response.json()


def test_create_and_fetch(client, add):
    book = add(authors=["Frank Herbert"], tags=["Sci-Fi", "sci-fi "], pages=600)
    fetched = client.get(f"/api/books/{book['id']}").json()
    assert fetched == book
    assert fetched["authors"] == ["Frank Herbert"]
    assert fetched["tags"] == ["sci-fi"]
    assert fetched["status"] == "want"


def test_author_order_is_kept_and_editable(client, add):
    book = add(authors=["Terry Pratchett", "Neil Gaiman"])
    book = patch(client, book, authors=["Neil Gaiman", "Terry Pratchett"])
    assert book["authors"] == ["Neil Gaiman", "Terry Pratchett"]
    assert client.get(f"/api/books/{book['id']}").json()["authors"] == book["authors"]


def test_same_openlibrary_book_is_refused(client, add):
    add(openlibrary_key="/works/OL1W")
    again = client.post("/api/books", json={"title": "Dune", "openlibrary_key": "/works/OL1W"})
    assert again.status_code == 409


def test_patch_leaves_other_fields_alone(client, add):
    book = add(rating=4.5, review="Loved it", tags=["sci-fi"])
    book = patch(client, book, rating=None)
    assert book["rating"] is None
    assert book["review"] == "Loved it"
    assert book["tags"] == ["sci-fi"]


@pytest.mark.parametrize("rating", [0, 5.5, 3.3])
def test_bad_ratings_are_refused(client, rating):
    assert client.post("/api/books", json={"title": "X", "rating": rating}).status_code == 422


def test_filters_and_search(client, add):
    add("Dune", authors=["Frank Herbert"], status="read", tags=["sci-fi"])
    add("100% Wolf", authors=["Jayne Lyons"])

    def titles(**params):
        return [book["title"] for book in client.get("/api/books", params=params).json()]

    assert titles(status="read") == ["Dune"]
    assert titles(tag="sci-fi") == ["Dune"]
    assert titles(q="HERBERT") == ["Dune"]
    assert titles(q="%") == ["100% Wolf"]
    assert titles(sort="title") == ["100% Wolf", "Dune"]


def test_tag_counts(client, add):
    add("A", tags=["x", "y"])
    add("B", tags=["x"])
    assert client.get("/api/tags").json() == [
        {"name": "x", "books": 2},
        {"name": "y", "books": 1},
    ]


def test_reading_then_finishing_records_dates(client, add):
    book = patch(client, add(), status="reading")
    assert book["reads"][0]["started_on"] == TODAY
    assert book["reads"][0]["finished_on"] is None
    book = patch(client, book, status="read")
    assert len(book["reads"]) == 1
    assert book["reads"][0]["finished_on"] == TODAY


def test_marking_read_directly_invents_no_date(client, add):
    assert add(status="read")["reads"] == []


def test_misclicked_finish_is_undone(client, add):
    book = add(status="reading")
    patch(client, book, status="read")
    book = patch(client, book, status="reading")
    assert len(book["reads"]) == 1
    assert book["reads"][0]["finished_on"] is None


def test_reread_starts_a_new_read(client, add):
    book = add(status="read")
    client.post(f"/api/books/{book['id']}/reads", json={"finished_on": "2020-01-05"})
    book = patch(client, book, status="reading")
    assert [read["finished_on"] for read in book["reads"]] == ["2020-01-05", None]
    assert book["current_page"] == 0


def test_abandoning_marks_the_read(client, add):
    book = patch(client, add(status="reading"), status="dnf")
    assert book["reads"][0]["abandoned"] is True


def test_progress_starts_the_book_and_checks_length(client, add):
    book = add(pages=300)
    url = f"/api/books/{book['id']}/progress"
    book = client.post(url, json={"page": 50}).json()
    assert (book["status"], book["current_page"]) == ("reading", 50)
    assert client.post(url, json={"page": 301}).status_code == 422


def test_reads_can_be_corrected_and_removed(client, add):
    book = add(status="reading")
    url = f"/api/books/{book['id']}/reads/{book['reads'][0]['id']}"
    yesterday = (date.today() - timedelta(days=1)).isoformat()
    book = client.put(url, json={"started_on": yesterday, "finished_on": TODAY}).json()
    assert book["reads"][0]["started_on"] == yesterday
    backwards = client.put(url, json={"started_on": TODAY, "finished_on": yesterday})
    assert backwards.status_code == 422
    assert client.delete(url).json()["reads"] == []


def test_annotations(client, add):
    book = add()
    url = f"/api/books/{book['id']}/annotations"
    assert client.post(url, json={"note": "  "}).status_code == 422
    client.post(url, json={"note": "no page"})
    client.post(url, json={"quote": "Fear is the mind-killer", "page": 8})
    assert [item["page"] for item in client.get(url).json()] == [8, None]
    found = client.get("/api/annotations", params={"q": "mind"}).json()
    assert len(found) == 1
    assert client.delete(f"/api/annotations/{found[0]['id']}").status_code == 204
    assert len(client.get(url).json()) == 1


def test_delete_book_removes_everything_attached(client, add, engine):
    book = add(authors=["A"], tags=["t"], status="reading")
    client.post(f"/api/books/{book['id']}/progress", json={"page": 3})
    client.post(f"/api/books/{book['id']}/annotations", json={"note": "n"})
    assert client.delete(f"/api/books/{book['id']}").status_code == 204
    assert client.get(f"/api/books/{book['id']}").status_code == 404
    with engine.connect() as connection:
        for table in ("reads", "progress_events", "annotations", "book_authors", "book_tags"):
            assert connection.exec_driver_sql(f"SELECT count(*) FROM {table}").scalar() == 0


def test_yearly_stats(client, add):
    dune = add("Dune", pages=600, rating=5, status="read")
    emma = add("Emma", pages=400, rating=4, status="read")
    quit_book = add("Quit", pages=900, rating=1, status="dnf")
    for book, finished in [(dune, "2024-01-10"), (dune, "2024-12-31"), (emma, "2024-01-20")]:
        client.post(f"/api/books/{book['id']}/reads", json={"finished_on": finished})
    client.post(f"/api/books/{emma['id']}/reads", json={"finished_on": "2023-05-01"})
    client.post(
        f"/api/books/{quit_book['id']}/reads",
        json={"finished_on": "2024-02-01", "abandoned": True},
    )
    client.put("/api/goals/2024", json={"target": 12})
    stats = client.put("/api/goals/2024", json={"target": 20}).json()
    assert stats == client.get("/api/stats/2024").json()
    assert stats["goal"] == 20
    assert stats["books_finished"] == 3
    assert stats["pages_read"] == 1600
    assert stats["average_rating"] == 4.5
    assert (stats["by_month"][0], stats["by_month"][11], sum(stats["by_month"])) == (2, 1, 3)
