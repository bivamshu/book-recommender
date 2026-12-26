"""Hide some of the books people liked and see whether a model finds them."""

from dataclasses import dataclass

import numpy as np
from scipy import sparse

from .models import LIKED

K = 10


@dataclass
class Split:
    shown: sparse.csr_matrix
    hidden: sparse.csr_matrix


def hide_likes(ratings: sparse.csr_matrix, share: float = 0.2, seed: int = 0) -> Split:
    """Hide a random fifth of each person's liked books."""
    random = np.random.default_rng(seed)
    hide = (ratings.data >= LIKED) & (random.random(len(ratings.data)) < share)
    shown, hidden = ratings.copy(), ratings.copy()
    shown.data[hide] = 0
    hidden.data[~hide] = 0
    shown.eliminate_zeros()
    hidden.eliminate_zeros()
    usable = np.diff(hidden.indptr) > 0
    return Split(shown[usable], hidden[usable])


def measure(model, split: Split) -> tuple[float, float]:
    """Returns precision@10 and NDCG@10, averaged over people."""
    precisions, gains = [], []
    discount = 1 / np.log2(np.arange(2, K + 2))
    for start in range(0, split.shown.shape[0], 500):
        shown = split.shown[start : start + 500]
        hidden = split.hidden[start : start + 500].toarray() > 0
        scores = np.array(model.score(shown), dtype=np.float32)
        scores[shown.nonzero()] = -np.inf
        top = np.argsort(-scores, axis=1)[:, :K]
        hits = np.take_along_axis(hidden, top, axis=1)
        precisions.append(hits.mean(axis=1))
        best = np.cumsum(discount)[np.minimum(hidden.sum(axis=1), K) - 1]
        gains.append((hits * discount).sum(axis=1) / best)
    return float(np.concatenate(precisions).mean()), float(np.concatenate(gains).mean())
