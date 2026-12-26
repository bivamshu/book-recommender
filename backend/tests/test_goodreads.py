import csv
import io

import pytest

from booktracker.services.goodreads import split_series

COLUMNS = [
    "Book Id", "Title", "Author", "Author l-f", "Additional Authors", "ISBN", "ISBN13",
    "My Rating", "Average Rating", "Publisher", "Binding", "Number of Pages", "Year Published",
    "Original Publication Year", "Date Read", "Date Added", "Bookshelves",
    "Bookshelves with positions", "Exclusive Shelf", "My Review", "Spoiler", "Private Notes",
    "Read Count", "Owned Copies",
]  # fmt: skip

DUNE = {
    "Book Id": "44767458",
    "Title": "Dune (Dune, #1)",
    "Author": "Frank  Herbert",
    "ISBN13": '="9780441172719"',
    "My Rating": "5",
    "Number of Pages": "658",
    "Year Published": "2019",
    "Original Publication Year": "1965",
    "Date Read": "2024/03/09",
    "Date Added": "2023/11/01",
    "Bookshelves": "sci-fi, favorites",
    "Exclusive Shelf": "read",
    "My Review": "Great.<br/><br/>Sand &amp; <i>worms</i>, 5 < 6",
}


def upload(client, *rows):
    output = io.StringIO()
    writer = csv.DictWriter(output, COLUMNS, restval="")
    writer.writeheader()
    writer.writerows(rows)
    return send(client, output.getvalue().encode())


def send(client, content):
    return client.post("/api/import/goodreads", files={"file": ("export.csv", content)})


def books(client):
    return client.get("/api/books").json()


def test_imports_every_field(client):
    report = upload(client, DUNE).json()
    assert report == {"added": 1, "updated": 0, "unchanged": 0, "skipped": []}
    [book] = books(client)
    assert book["title"] == "Dune"
    assert (book["series"], book["series_position"]) == ("Dune", "1")
    assert book["authors"] == ["Frank Herbert"]
    assert book["tags"] == ["favorites", "sci-fi"]
    assert book["isbn13"] == "9780441172719"
    assert (book["rating"], book["pages"], book["published_year"]) == (5, 658, 1965)
    assert book["review"] == "Great.\n\nSand & worms, 5 < 6"
    assert book["added_at"].startswith("2023-11-01")
    assert book["reads"][0]["finished_on"] == "2024-03-09"


def test_reimport_changes_nothing_and_keeps_local_edits(client):
    upload(client, DUNE)
    [book] = books(client)
    client.patch(f"/api/books/{book['id']}", json={"rating": 3.5})
    before = books(client)
    assert upload(client, DUNE).json()["unchanged"] == 1
    assert books(client) == before


def test_fills_gaps_in_a_book_added_by_hand(client, add):
    add("dune", authors=["Frank Herbert"], rating=4)
    assert upload(client, DUNE).json()["updated"] == 1
    [book] = books(client)
    assert (book["title"], book["rating"], book["pages"]) == ("dune", 4, 658)


def test_editions_with_different_ids_stay_separate(client):
    upload(client, DUNE, {**DUNE, "Book Id": "2"})
    assert len(books(client)) == 2


@pytest.mark.parametrize(
    ("shelf", "status", "tags"),
    [
        ("to-read", "want", []),
        ("currently-reading", "reading", []),
        ("did-not-finish", "dnf", []),
        ("on-hold", "want", ["on-hold"]),
    ],
)
def test_shelves_become_statuses(client, shelf, status, tags):
    upload(client, {"Book Id": "1", "Title": "X", "Author": "Y", "Exclusive Shelf": shelf, "My Rating": "0"})
    [book] = books(client)
    assert (book["status"], book["tags"], book["rating"]) == (status, tags, None)


def test_bad_rows_are_reported_and_the_rest_imported(client):
    report = upload(client, {**DUNE, "Date Read": "last week"}, {**DUNE, "Book Id": "2"}).json()
    assert report["added"] == 1
    assert len(report["skipped"]) == 1
    assert "Row 1" in report["skipped"][0]


@pytest.mark.parametrize("content", [b"", b"a,b\n1,2\n", b"\xff\xfe\x00"])
def test_other_files_are_refused(client, content):
    assert send(client, content).status_code == 422


def test_split_series():
    assert split_series("Emma") == ("Emma", None, None)
    assert split_series("Emma (Penguin Classics)") == ("Emma (Penguin Classics)", None, None)
    assert split_series("Edgedancer (The Stormlight Archive, #2.5)") == (
        "Edgedancer", "The Stormlight Archive", "2.5",
    )  # fmt: skip
