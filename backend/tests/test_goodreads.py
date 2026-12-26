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
    "Bookshelves": "Sci-Fi, favorites",
    "Exclusive Shelf": "read",
    "My Review": "Great.<br/><br/>Sand &amp; <i>worms</i>, 5 < 6",
}
ID = "gr-44767458"


def send(client, content, **params):
    files = {"file": ("export.csv", content)}
    return client.post("/api/import/goodreads", files=files, params=params)


def upload(client, *rows, **params):
    output = io.StringIO()
    writer = csv.DictWriter(output, COLUMNS, restval="")
    writer.writeheader()
    writer.writerows(rows)
    return send(client, output.getvalue().encode(), **params)


def test_imports_every_field(client, laptop):
    assert upload(client, DUNE).json()["added"] == 1
    laptop.sync()
    book = laptop.data("book", ID)
    assert book["title"] == "Dune"
    assert (book["series"], book["series_position"]) == ("Dune", "1")
    assert book["authors"] == ["Frank Herbert"]
    assert book["tags"] == ["favorites", "sci-fi"]
    assert book["isbn13"] == "9780441172719"
    assert (book["rating"], book["pages"], book["published_year"]) == (5, 658, 1965)
    assert (book["status"], book["progress"]) == ("read", 100)
    assert book["review"] == "Great.\n\nSand & worms, 5 < 6"
    assert book["added_at"] == "2023-11-01T00:00:00Z"
    [read] = laptop.live("read").values()
    assert (read["book_id"], read["finished_on"]) == (ID, "2024-03-09")


def test_reimport_changes_nothing_and_keeps_local_edits(client, laptop):
    upload(client, DUNE)
    laptop.sync()
    laptop.sync(laptop.edit("book", ID, 10**15, rating=3.5))
    rev = laptop.since
    assert upload(client, DUNE).json()["unchanged"] == 1
    laptop.sync()
    assert (laptop.since, laptop.data("book", ID)["rating"]) == (rev, 3.5)


def test_fills_gaps_in_a_book_added_by_hand(client, laptop, add):
    add(title="DUNE", rating=4)
    assert upload(client, DUNE).json()["updated"] == 1
    laptop.sync()
    [book] = laptop.live("book").values()
    assert (book["title"], book["rating"], book["pages"]) == ("DUNE", 4, 658)


def test_deleted_books_stay_deleted_unless_asked(client, laptop):
    upload(client, DUNE)
    laptop.sync()
    laptop.sync(laptop.delete("book", ID, 10**15))
    assert upload(client, DUNE).json()["deleted"] == 1
    laptop.sync()
    assert laptop.live("book") == {}


def test_deleted_books_can_be_restored(client, laptop):
    upload(client, DUNE)
    laptop.sync()
    now = max(laptop.records["book", ID]["times"].values())
    laptop.sync(laptop.delete("book", ID, now))
    assert upload(client, DUNE, restore_deleted=True).json()["added"] == 1
    laptop.sync()
    assert list(laptop.live("book")) == [ID]


def test_editions_with_different_ids_stay_separate(client, laptop):
    upload(client, DUNE, {**DUNE, "Book Id": "2"})
    laptop.sync()
    assert len(laptop.live("book")) == 2


@pytest.mark.parametrize(
    ("shelf", "status", "tags"),
    [
        ("to-read", "want", []),
        ("currently-reading", "reading", []),
        ("did-not-finish", "dnf", []),
        ("on-hold", "want", ["on-hold"]),
    ],
)
def test_shelves_become_statuses(client, laptop, shelf, status, tags):
    row = {"Book Id": "1", "Title": "X", "Author": "Y", "Exclusive Shelf": shelf, "My Rating": "0"}
    upload(client, row)
    laptop.sync()
    book = laptop.data("book", "gr-1")
    assert (book["status"], book["tags"], book["rating"]) == (status, tags, None)


def test_bad_rows_are_reported_and_the_rest_imported(client):
    report = upload(client, {**DUNE, "Date Read": "last week"}, {**DUNE, "Book Id": "2"}).json()
    assert report["added"] == 1
    assert report["skipped"] == ["Row 1 (Dune (Dune, #1)): 'last week' isn't a date like 2024/03/09"]


@pytest.mark.parametrize("content", [b"", b"a,b\n1,2\n", b"\xff\xfe\x00"])
def test_other_files_are_refused(client, content):
    assert send(client, content).status_code == 422


def test_split_series():
    assert split_series("Emma") == ("Emma", None, None)
    assert split_series("Emma (Penguin Classics)") == ("Emma (Penguin Classics)", None, None)
    assert split_series("Edgedancer (The Stormlight Archive, #2.5)") == (
        "Edgedancer", "The Stormlight Archive", "2.5",
    )  # fmt: skip
