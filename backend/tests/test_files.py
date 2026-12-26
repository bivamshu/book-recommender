import io
import zipfile

import httpx
import pytest

from booktracker.services import covers, openlibrary

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 20
PDF = b"%PDF-1.7\nhello"


def epub(title="Dune", cover=True):
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w") as book:
        book.writestr("mimetype", "application/epub+zip")
        book.writestr(
            "META-INF/container.xml",
            '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles>'
            '<rootfile full-path="OPS/book.opf"/></rootfiles></container>',
        )
        image = '<item id="c" href="my%20cover.png" properties="cover-image"/>' if cover else ""
        book.writestr(
            "OPS/book.opf",
            '<package xmlns="http://www.idpf.org/2007/opf" '
            'xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata>'
            f"<dc:title>{title}</dc:title><dc:creator>Frank Herbert</dc:creator></metadata>"
            f"<manifest>{image}</manifest></package>",
        )
        book.writestr("OPS/my cover.png", PNG)
    return output.getvalue()


def upload(client, content, name="book.epub", **params):
    return client.post("/api/files", files={"upload": (name, content)}, params=params)


def test_uploading_an_epub_makes_a_book_with_a_cover(client, laptop):
    reply = upload(client, epub())
    assert reply.status_code == 201, reply.text
    ids = reply.json()
    laptop.sync()
    book = laptop.data("book", ids["book_id"])
    assert (book["title"], book["authors"]) == ("Dune", ["Frank Herbert"])
    assert laptop.data("file", ids["file_id"])["format"] == "epub"
    content = client.get(f"/api/files/{ids['file_id']}/content")
    assert content.content == epub()
    cover = client.get(f"/api/covers/{ids['book_id']}")
    assert (cover.content, cover.headers["content-type"]) == (PNG, "image/png")


def test_uploading_the_same_file_twice_stores_it_once(client, library):
    assert upload(client, PDF).json() == upload(client, PDF).json()
    assert len(list(library.files_dir.iterdir())) == 1


def test_attaching_to_a_book(client, laptop, add):
    add()
    ids = upload(client, PDF, "../../evil.pdf", book_id="b").json()
    laptop.sync()
    assert laptop.data("file", ids["file_id"])["name"] == "evil.pdf"
    add("other", title="Emma")
    assert upload(client, PDF, book_id="other").status_code == 409
    assert upload(client, epub(), book_id="missing").status_code == 404


@pytest.mark.parametrize("content", [b"", b"<html>", b"PK\x03\x04junk"])
def test_other_files_are_refused_and_not_kept(client, library, content):
    assert upload(client, content).status_code == 422
    assert list(library.files_dir.iterdir()) == []


def test_broken_metadata_does_not_stop_an_upload(client, laptop):
    ids = upload(client, epub(title="<oops"), "Fine Book.epub").json()
    laptop.sync()
    assert laptop.data("book", ids["book_id"])["title"] == "Fine Book"


def test_covers_are_fetched_once_and_checked(client, add, monkeypatch):
    calls = []

    def answer(request):
        calls.append(str(request.url))
        return httpx.Response(200, content=PNG if "good" in str(request.url) else b"<html>")

    transport = httpx.MockTransport(answer)
    monkeypatch.setattr(
        covers.httpx, "stream", lambda *a, **k: httpx.Client(transport=transport).stream(a[0], a[1])
    )
    add("good", cover_url="https://x.example/good.png")
    add("bad", cover_url="https://x.example/bad.png")
    add("local", cover_url="file:///c:/secret")
    assert client.get("/api/covers/good").content == PNG
    assert client.get("/api/covers/good").status_code == 200
    assert client.get("/api/covers/bad").status_code == 404
    assert client.get("/api/covers/local").status_code == 404
    assert client.get("/api/covers/none").status_code == 404
    assert len(calls) == 2


def test_lookup(client, monkeypatch):
    doc = {"key": "/works/OL1W", "title": "Dune", "author_name": ["Frank Herbert"], "cover_i": 7}
    monkeypatch.setattr(openlibrary, "search", lambda _query: [openlibrary.parse_result(doc)])
    [found] = client.get("/api/lookup", params={"q": "dune"}).json()
    assert found["cover_url"] == "https://covers.openlibrary.org/b/id/7-M.jpg"

    def fail(_query):
        raise httpx.ConnectTimeout("timed out")

    monkeypatch.setattr(openlibrary, "search", fail)
    assert client.get("/api/lookup", params={"q": "dune"}).status_code == 502


def test_export_leaves_out_deleted_things(client, laptop, add):
    add("a", title="Kept")
    add("b", title="Gone")
    laptop.sync(laptop.delete("book", "b", 10))
    assert [book["title"] for book in client.get("/api/export").json()["book"]] == ["Kept"]
