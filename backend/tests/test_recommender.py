import json

import numpy as np
import pytest
from scipy import sparse

from booktracker import config
from booktracker.recommender.data import tokens
from booktracker.recommender.evaluate import Split, hide_likes, measure
from booktracker.recommender.models import Content, Factors, ItemToItem, Popular

BOOKS = 40


@pytest.fixture(scope="module")
def ratings():
    """Two groups of readers: one likes books 0-19 and dislikes 20-39, one the reverse."""
    random = np.random.default_rng(1)
    table = np.zeros((300, BOOKS), dtype=np.float32)
    for person in range(300):
        first = person % 2 == 0
        for book in random.choice(BOOKS, 16, replace=False):
            table[person, book] = 5 if (book < 20) == first else 1
    return sparse.csr_matrix(table)


@pytest.mark.parametrize("model", [ItemToItem(neighbours=10), Factors(size=8, ridge=1)])
def test_models_find_the_right_group_for_a_new_reader(model, ratings):
    row = np.zeros((1, BOOKS), dtype=np.float32)
    row[0, [1, 2, 3]] = 5
    scores = model.fit(ratings).score(sparse.csr_matrix(row))[0]
    scores[[1, 2, 3]] = -np.inf
    assert all(book < 20 for book in np.argsort(-scores)[:10])


def test_personal_models_beat_popularity_here(ratings):
    split = hide_likes(ratings)
    popular = measure(Popular().fit(ratings), split)[1]
    assert measure(Factors(size=8, ridge=1).fit(ratings), split)[1] > popular * 1.3


def test_measure_scores_a_perfect_model_as_one():
    shown = sparse.csr_matrix(np.array([[5, 0, 0, 0] + [0] * 12], dtype=np.float32))
    hidden = sparse.csr_matrix(np.array([[0, 5, 5, 0] + [0] * 12], dtype=np.float32))

    class Oracle:
        def score(self, rows):
            return hidden.toarray() + rows.toarray() * 9  # already shown books don't count

    precision, ndcg = measure(Oracle(), Split(shown, hidden))
    assert (precision, ndcg) == (pytest.approx(0.2), pytest.approx(1))


def test_content_matches_by_tag_and_author():
    documents = [["space", "author:a"], ["space", "author:b"], ["love", "author:c"], ["love"]]
    model = Content().fit_tokens(documents, min_books=2)
    row = sparse.csr_matrix(np.array([[5, 0, 0, 0]], dtype=np.float32))
    scores = model.score(row)[0]
    assert scores[1] > 0 and scores[2] == 0


def test_tokens_drop_shelves_that_are_not_topics():
    assert tokens(["Science Fiction", "to-read", "owned", "favourites"], ["Frank Herbert"]) == [
        "science-fiction",
        "author:frank herbert",
    ]


@pytest.fixture
def trained(client, ratings):
    folder = config.MODEL_DIR
    folder.mkdir()
    model = Factors(size=8, ridge=1).fit(ratings)
    counts = Popular().fit(ratings).counts
    np.savez(folder / "recommender.npz", books=model.books, counts=counts, settings=[10.0, 1.0])
    books = [
        {
            "goodreads_id": 1000 + n, "best_id": 2000 + n, "title": f"Book {n}", "series": None,
            "series_position": None, "original_title": "", "authors": [f"Author {n // 4}"],
            "published_year": 2000, "cover_url": None, "average_rating": 4.0,
            "tags": ["space" if n < 20 else "love"],
        }
        for n in range(BOOKS)
    ]  # fmt: skip
    (folder / "catalogue.json").write_text(json.dumps({"books": books}))


def liked(add, numbers):
    for n in numbers:
        add(f"x{n}", title=f"Book {n}", authors=[f"Author {n // 4}"], rating=5, status="read")


def test_untrained_says_so(client):
    assert client.get("/api/recommendations").json()["basis"] == "untrained"


def test_few_ratings_give_popular_books(client, trained, add):
    liked(add, [1])
    reply = client.get("/api/recommendations").json()
    assert (reply["basis"], reply["liked"]) == ("popular", 1)
    assert "Book 1" not in [item["title"] for item in reply["items"]]


def test_personal_list_follows_the_rules(client, trained, laptop, add):
    liked(add, [0, 4, 8, 12, 16])
    laptop.sync(laptop.edit("dismissal", "1005", 10, title="Book 5"))
    reply = client.get("/api/recommendations").json()
    assert reply["basis"] == "personal"
    items = reply["items"]
    ids = [item["goodreads_id"] - 1000 for item in items]
    assert not {0, 4, 8, 12, 16, 5} & set(ids)
    assert all(book < 20 for book in ids[:6])
    assert items[0]["reason"].startswith("Because you liked Book ")
    authors = [item["authors"][0] for item in items]
    assert max(authors.count(name) for name in authors) <= 2


def test_books_outside_the_catalogue_still_count(client, trained, add):
    for n in range(5):
        add(f"own{n}", title=f"Unknown {n}", authors=["Nobody"], tags=["love"], rating=5)
    reply = client.get("/api/recommendations").json()
    assert reply["basis"] == "personal"
    assert all(item["goodreads_id"] >= 1020 for item in reply["items"])


def test_similar_books(client, trained, add):
    liked(add, [3])
    add("own", title="Unknown", authors=["Nobody"], tags=["love"])
    ids = [i["goodreads_id"] for i in client.get("/api/similar/x3").json()["items"]]
    assert ids and all(id < 1020 for id in ids[:4]) and 1003 not in ids
    own = client.get("/api/similar/own").json()["items"]
    assert own and all(item["goodreads_id"] >= 1020 for item in own)
    assert client.get("/api/similar/missing").status_code == 404
