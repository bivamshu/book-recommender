"""Four recommenders, simplest first. Chapter 9 explains the maths.

Each has score(ratings), taking a users x books matrix of ratings from people it
may never have seen and returning a score for every book. That is the situation
in the app: you aren't in the training data.
"""

import math
from collections import Counter

import numpy as np
from scipy import sparse

LIKED = 4.0
DISLIKED = 2.0


def likes(ratings: sparse.csr_matrix) -> sparse.csr_matrix:
    result = ratings.copy()
    result.data = (result.data >= LIKED).astype(np.float32)
    result.eliminate_zeros()
    return result


def unit_rows(matrix):
    """Scale rows to length 1, so that a dot product is a cosine similarity."""
    if sparse.issparse(matrix):
        lengths = np.sqrt(matrix.multiply(matrix).sum(axis=1)).A1
        return sparse.diags_array(1 / np.maximum(lengths, 1e-9)).astype(np.float32) @ matrix
    return matrix / np.maximum(np.linalg.norm(matrix, axis=1, keepdims=True), 1e-9)


class Popular:
    """The same list for everyone: the books most people liked."""

    name = "Popular"

    def fit(self, ratings: sparse.csr_matrix) -> "Popular":
        self.counts = np.asarray(likes(ratings).sum(axis=0), dtype=np.float32).ravel()
        return self

    def score(self, ratings) -> np.ndarray:
        return np.tile(self.counts, (ratings.shape[0], 1))


class Content:
    """Books with the same tags and authors as the ones you liked."""

    name = "Tags and authors"

    def fit_tokens(self, documents: list[list[str]], min_books: int = 3) -> "Content":
        found = Counter(token for document in documents for token in set(document))
        words = sorted(
            token
            for token, count in found.items()
            if count >= (1 if token.startswith("author:") else min_books)
        )
        self.vocabulary = {word: index for index, word in enumerate(words)}
        self.idf = np.array(
            [math.log(len(documents) / found[word]) for word in words], dtype=np.float32
        )
        self.vectors = self.vectorise(documents)
        return self

    def vectorise(self, documents: list[list[str]]) -> sparse.csr_matrix:
        rows, columns, values = [], [], []
        for row, document in enumerate(documents):
            known = [self.vocabulary[t] for t in dict.fromkeys(document) if t in self.vocabulary]
            for rank, column in enumerate(known):
                rows.append(row)
                columns.append(column)
                # Tags come most used first, so later ones describe the book less.
                values.append(self.idf[column] / math.log2(rank + 2))
        shape = (len(documents), len(self.vocabulary))
        return sparse.csr_matrix(
            unit_rows(sparse.csr_matrix((values, (rows, columns)), shape, dtype=np.float32))
        )

    def score(self, ratings) -> np.ndarray:
        return ((likes(ratings) @ self.vectors) @ self.vectors.T).toarray()


class ItemToItem:
    """People who liked this also liked..."""

    name = "Item to item"

    def __init__(self, neighbours: int = 100):
        self.neighbours = neighbours

    def fit(self, ratings: sparse.csr_matrix) -> "ItemToItem":
        by_book = sparse.csr_matrix(unit_rows(sparse.csr_matrix(likes(ratings).T)))
        rows, columns, values = [], [], []
        for start in range(0, by_book.shape[0], 1000):
            block = (by_book[start : start + 1000] @ by_book.T).toarray()
            block[np.arange(len(block)), np.arange(start, start + len(block))] = 0
            best = np.argpartition(-block, self.neighbours, axis=1)[:, : self.neighbours]
            rows.append(np.repeat(np.arange(start, start + len(block)), self.neighbours))
            columns.append(best.ravel())
            values.append(np.take_along_axis(block, best, axis=1).ravel())
        count = by_book.shape[0]
        self.similarity = sparse.csr_matrix(
            (np.concatenate(values), (np.concatenate(rows), np.concatenate(columns))),
            shape=(count, count),
        )
        return self

    def score(self, ratings) -> np.ndarray:
        return (likes(ratings) @ self.similarity).toarray()


class Factors:
    """Matrix factorisation: describe books and people with short lists of numbers.

    Every pair starts as a weak "not interested". Liking a book is strong evidence
    for it and disliking one is strong evidence against, each counted `weight`
    times. Fixing the books makes the best user vector a small ridge regression,
    and the other way round, so we alternate.
    """

    name = "Matrix factorisation"

    def __init__(self, size: int = 64, weight: float = 10, ridge: float = 50, rounds: int = 6):
        self.size, self.weight, self.ridge, self.rounds = size, weight, ridge, rounds

    def _solve(self, fixed: np.ndarray, ratings: sparse.csr_matrix) -> np.ndarray:
        shared = fixed.T @ fixed + self.ridge * np.eye(self.size, dtype=np.float32)
        result = np.zeros((ratings.shape[0], self.size), dtype=np.float32)
        for row in range(ratings.shape[0]):
            span = slice(ratings.indptr[row], ratings.indptr[row + 1])
            values = ratings.data[span]
            strong = (values >= LIKED) | (values <= DISLIKED)
            if not strong.any():
                continue
            seen = fixed[ratings.indices[span][strong]]
            liked = values[strong] >= LIKED
            left = shared + self.weight * (seen.T @ seen)
            right = (1 + self.weight) * seen[liked].sum(axis=0)
            result[row] = np.linalg.solve(left, right)
        return result

    def fit(self, ratings: sparse.csr_matrix) -> "Factors":
        by_book = sparse.csr_matrix(ratings.T)
        random = np.random.default_rng(0)
        self.books = random.normal(0, 0.1, (ratings.shape[1], self.size)).astype(np.float32)
        for _ in range(self.rounds):
            people = self._solve(self.books, ratings)
            self.books = self._solve(people, by_book)
        return self

    def score(self, ratings) -> np.ndarray:
        return self._solve(self.books, ratings) @ self.books.T
