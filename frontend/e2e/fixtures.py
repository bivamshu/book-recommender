"""Make small test books and exports: python fixtures.py <folder>"""

import random
import sys
import zipfile
from pathlib import Path

WORDS = (
    "the sand moved under a pale moon while riders crossed long ridges and counted water "
    "in silence before morning came again to every valley"
).split()
HOSTILE = (
    '<script>parent.document.title="HACKED"</script>'
    "<img src=\"nope.png\" onerror=\"parent.document.title='HACKED'\"/>"
)
CHAPTERS = 5


def chapter(number: int, rng: random.Random) -> str:
    paragraphs = [
        "<p>" + " ".join(rng.choice(WORDS) for _ in range(70)).capitalize() + ".</p>"
        for _ in range(25)
    ]
    if number == 1:
        paragraphs[1] = "<p>I must not fear. <i>Fear is the mind-killer.</i> Let it pass.</p>"
    if number == 4:
        # A second chapter in the same file, as many real books have.
        paragraphs[15] = '<h1 id="late">Chapter 4b</h1>'
    if number == 3:
        paragraphs[12] = "<p>He said, “Don’t stop at the garden gate.”</p><p>Nobody answered.</p>"
    return (
        '<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml">'
        f"<head><title>c</title></head><body><h1>Chapter {number}</h1>{HOSTILE}"
        f"{''.join(paragraphs)}</body></html>"
    )


def make_epub(path: Path) -> None:
    rng = random.Random(1)
    numbers = range(1, CHAPTERS + 1)
    items = "".join(
        f'<item id="c{n}" href="text/c{n}.xhtml" media-type="application/xhtml+xml"/>'
        for n in numbers
    )
    spine = "".join(f'<itemref idref="c{n}"/>' for n in numbers)
    links = "".join(f'<li><a href="../text/c{n}.xhtml">Chapter {n}</a></li>' for n in numbers)
    links = links.replace(
        '<li><a href="../text/c5', '<li><a href="../text/c4.xhtml#late">Chapter 4b</a></li><li><a href="../text/c5'
    )
    with zipfile.ZipFile(path, "w") as book:
        book.writestr("mimetype", "application/epub+zip")
        book.writestr(
            "META-INF/container.xml",
            '<?xml version="1.0"?><container version="1.0" '
            'xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile '
            'full-path="OPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles>'
            "</container>",
        )
        book.writestr(
            "OPS/book.opf",
            '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" '
            'unique-identifier="u"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">'
            '<dc:identifier id="u">x</dc:identifier><dc:title>Desert</dc:title>'
            "<dc:creator>Ann Author</dc:creator><dc:language>en</dc:language></metadata>"
            '<manifest><item id="nav" href="nav/nav.xhtml" media-type="application/xhtml+xml" '
            f'properties="nav"/>{items}</manifest><spine>{spine}</spine></package>',
        )
        book.writestr(
            "OPS/nav/nav.xhtml",
            '<html xmlns="http://www.w3.org/1999/xhtml" '
            'xmlns:epub="http://www.idpf.org/2007/ops"><head><title>n</title></head><body>'
            f'<nav epub:type="toc"><ol>{links}</ol></nav></body></html>',
        )
        for n in numbers:
            book.writestr(f"OPS/text/c{n}.xhtml", chapter(n, rng))


def make_pdf(path: Path) -> None:
    objects = ["<< /Type /Catalog /Pages 2 0 R >>", "",
               "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]  # fmt: skip
    pages = []
    for number in range(1, 4):
        lines = [f"Page number {number} of the test document"]
        lines += [f"Line {n}: the quick brown fox jumps over dog {number * 100 + n}" for n in range(12)]
        text = "BT /F1 14 Tf 72 720 Td 22 TL " + " ".join(f"({x}) Tj T*" for x in lines) + " ET"
        objects.append(f"<< /Length {len(text)} >>\nstream\n{text}\nendstream")
        objects.append(
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources "
            f"<< /Font << /F1 3 0 R >> >> /Contents {len(objects)} 0 R >>"
        )
        pages.append(f"{len(objects)} 0 R")
    objects[1] = f"<< /Type /Pages /Count {len(pages)} /Kids [{' '.join(pages)}] >>"
    output, offsets = b"%PDF-1.4\n", []
    for number, item in enumerate(objects, 1):
        offsets.append(len(output))
        output += f"{number} 0 obj\n{item}\nendobj\n".encode()
    table = "".join(f"{offset:010} 00000 n \n" for offset in offsets)
    size = len(objects) + 1
    output += (
        f"xref\n0 {size}\n0000000000 65535 f \n{table}trailer << /Size {size} /Root 1 0 R >>\n"
        f"startxref\n{len(output)}\n%%EOF"
    ).encode()
    path.write_bytes(output)


def make_moon_export(path: Path) -> None:
    file = "/sdcard/Books/Desert - Ann Author.epub"
    lines = ["5146143", "indent:true", "trim:false"]
    notes = [("Don't stop at the garden gate.", "lovely"), ("sand", "too common to place")]
    for place, (quote, note) in enumerate(notes):
        lines += ["#", "7", "Desert", file, file.lower(), "2", "0", str(place), str(len(quote)),
                  "-256", "1619089943456", "", note, quote, "0", "0", "0"]  # fmt: skip
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def make_goodreads_export(path: Path) -> None:
    books = [
        (234225, "Dune (Dune, #1)", "Frank Herbert"),
        (29579, "Foundation (Foundation, #1)", "Isaac Asimov"),
        (77566, "Hyperion (Hyperion Cantos, #1)", "Dan Simmons"),
        (22328, "Neuromancer (Sprawl, #1)", "William Gibson"),
        (375802, "Ender's Game (Ender's Saga, #1)", "Orson Scott Card"),
    ]
    rows = ["Book Id,Title,Author,Exclusive Shelf,My Rating,Date Read,Number of Pages"]
    rows += [f'{id},"{title}",{author},read,5,2024/01/10,400' for id, title, author in books]
    path.write_text("\n".join(rows), encoding="utf-8")


if __name__ == "__main__":
    folder = Path(sys.argv[1])
    make_epub(folder / "Desert - Ann Author.epub")
    make_pdf(folder / "Test Paper.pdf")
    make_moon_export(folder / "desert.mrexpt")
    make_goodreads_export(folder / "goodreads.csv")
