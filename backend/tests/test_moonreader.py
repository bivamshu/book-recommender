import zlib
from datetime import date

import pytest

from booktracker.matching import match_label

PATH = "/sdcard/Books/Dune - Frank Herbert.epub"
SOURCE = "dune - frank herbert.epub"


def block(quote="Fear is the mind-killer", note="", offset=100, title="Dune", path=PATH, bookmark=""):
    return "\n".join(
        ["#", "7", title, path, path.lower(), "3", "0", str(offset), str(len(quote)),
         "-256", "1619089943456", bookmark, note, quote, "0", "0", "0"]
    )  # fmt: skip


def export(*blocks):
    return "\n".join(["5146143", "indent:true", "trim:false", *blocks, ""]).encode()


def send(client, *files):
    reply = client.post("/api/moon/import", files=[("uploads", file) for file in files])
    assert reply.status_code == 200, reply.text
    return reply.json()


def test_imports_highlights_and_notes(client, laptop, add):
    add()
    content = export(block(note="Yes<BR>indeed"), block("Second", offset=200))
    assert send(client, ("dune.mrexpt", content))["added"] == 2
    laptop.sync()
    first, second = sorted(laptop.live("annotation").values(), key=lambda a: a["quote"])
    assert (first["quote"], first["note"]) == ("Fear is the mind-killer", "Yes\nindeed")
    assert (first["book_id"], first["type"], first["source"]) == ("b", "highlight", "moon+")
    assert (first["color"], first["created_at"]) == ("#ffff00", "2021-04-22T11:12:23Z")
    assert second["note"] is None


def test_sync_files_hold_the_same_notes_as_exports(client, add):
    add()
    content = export(block())
    assert send(client, ("dune.mrexpt", content))["added"] == 1
    again = send(client, (f"{SOURCE}.an", zlib.compress(content)))
    assert (again["added"], again["unchanged"]) == (0, 1)


def test_a_note_edited_on_the_phone_updates(client, laptop, add):
    add()
    send(client, ("a.mrexpt", export(block(note="old"))))
    assert send(client, ("a.mrexpt", export(block(note="new"))))["updated"] == 1
    laptop.sync()
    [note] = laptop.live("annotation").values()
    assert note["note"] == "new"


def test_a_note_edited_here_is_not_overwritten(client, laptop, add):
    add()
    send(client, ("a.mrexpt", export(block(note="old"))))
    laptop.sync()
    [id] = laptop.live("annotation")
    laptop.sync(laptop.edit("annotation", id, 10**15, note="mine"))
    send(client, ("a.mrexpt", export(block(note="new"))))
    laptop.sync()
    assert laptop.data("annotation", id)["note"] == "mine"


def test_a_note_deleted_here_does_not_come_back(client, laptop, add):
    add()
    content = export(block())
    send(client, ("a.mrexpt", content))
    laptop.sync()
    [id] = laptop.live("annotation")
    laptop.sync(laptop.delete("annotation", id, 10**15))
    send(client, ("a.mrexpt", content))
    laptop.sync()
    assert laptop.live("annotation") == {}


def test_unmatched_notes_wait_for_a_choice_and_it_is_remembered(client, laptop, add):
    add(title="Something else")
    report = send(client, ("a.mrexpt", export(block())))
    assert report["unmatched"] == [{"source": SOURCE, "title": "Dune", "notes": 1}]
    assert client.get("/api/moon").json()["unmatched"] == report["unmatched"]
    assigned = client.post("/api/moon/assign", json={"source": SOURCE, "book_id": "b"}).json()
    assert (assigned["added"], assigned["unmatched"]) == (1, [])
    later = send(client, ("a.mrexpt", export(block(), block("More", offset=9))))
    assert (later["added"], later["unmatched"]) == (1, [])


def test_ignored_notes_stop_asking(client):
    send(client, ("a.mrexpt", export(block())))
    client.post("/api/moon/assign", json={"source": SOURCE, "book_id": None})
    assert send(client, ("a.mrexpt", export(block())))["unmatched"] == []


def test_what_cannot_be_imported_is_named(client, add):
    add()
    content = export(block(), block("", bookmark="Chapter 2"), "#\nbroken")
    report = send(client, ("a.mrexpt", content), ("b.an", b"junk"), ("c.mrexpt", b"hello"))
    assert report["added"] == 1
    assert report["skipped"] == [
        "a.mrexpt, entry 2: bookmark 'Chapter 2'",
        "a.mrexpt, entry 3: not in the expected layout",
        "b.an isn't a Moon+ sync file.",
        "c.mrexpt isn't a Moon+ export.",
    ]


def test_sync_folder_brings_notes_and_position(client, laptop, add, tmp_path):
    add()
    cache = tmp_path / "Books" / ".Moon+" / "Cache"
    cache.mkdir(parents=True)
    (cache / f"{SOURCE}.an").write_bytes(zlib.compress(export(block())))
    (cache / f"{SOURCE}.po").write_text("1761402987558*25@0#2018:41.1%")
    folder = str(tmp_path / "Books")
    assert client.put("/api/moon/folder", json={"folder": folder}).json()["added"] == 1
    laptop.sync()
    book = laptop.data("book", "b")
    assert (book["status"], book["progress"]) == ("reading", 41.1)
    [read] = laptop.live("read").values()
    day = date.fromtimestamp(1761402987.558).isoformat()
    assert (read["started_on"], read["finished_on"]) == (day, None)
    [session] = laptop.live("session").values()
    assert (session["day"], session["from_percent"], session["to_percent"]) == (day, 0, 41.1)

    # Moon+ still says 41%, so progress made here since must survive another sync.
    laptop.sync(laptop.edit("book", "b", 10**15, progress=60))
    (cache / f"{SOURCE}.an").write_bytes(zlib.compress(export(block(), block("x", offset=1))))
    assert client.post("/api/moon/sync").json()["added"] == 1
    laptop.sync()
    assert laptop.data("book", "b")["progress"] == 60


def test_position_in_a_finished_book_is_ignored(client, laptop, add):
    add(status="read", progress=100)
    send(client, (f"{SOURCE}.po", b"1761402987558*25@0#2018:41.1%"))
    laptop.sync()
    assert laptop.data("book", "b")["progress"] == 100
    assert laptop.live("read") == {}


def test_wrong_folder_is_refused(client, tmp_path):
    for folder in (str(tmp_path), str(tmp_path / "nope"), "relative"):
        assert client.put("/api/moon/folder", json={"folder": folder}).status_code == 422


@pytest.mark.parametrize(
    ("label", "expected"),
    [
        ("Dune.epub", "dune"),
        ("Dune - Frank Herbert.epub", "dune"),
        ("Frank Herbert - Dune.epub", "dune"),
        ("Les Miserables.epub", "mis"),
        ("Sapiens (Yuval Noah Harari).epub", "sap"),
        ("Dune - Someone Else.epub", None),
        ("Emma.epub", None),  # two editions, so ask
        ("王小波全集.epub", "wang"),
        (".epub", None),
    ],
)
def test_matching_file_names(label, expected):
    def book(title, author):
        return {"title": title, "authors": [author]}

    books = {
        "dune": book("Dune", "Frank Herbert"),
        "mis": book("Les Misérables", "Victor Hugo"),
        "sap": book("Sapiens: A Brief History of Humankind", "Yuval Noah Harari"),
        "emma1": book("Emma", "Jane Austen"),
        "emma2": book("Emma", "Jane Austen"),
        "wang": book("王小波全集", "王小波"),
    }
    assert match_label(label, books) == expected
