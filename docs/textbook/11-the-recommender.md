# 11. The recommender (planned)

**Goal:** answer "what should I read next?" and "what's like this one?", and be able to show that the
answers are better than a bestseller list.

## One user is the hard part

Collaborative filtering learns from many people: readers who agreed with you before may do so again.
You are one person. So we train on Goodbooks-10k (about 6 million ratings of 10,000 popular books)
and then place you among those readers.

Its books carry Goodreads ids, so an imported library can be matched to it by id, then by title and
author. Books outside its 10,000 can't get collaborative recommendations. They need the
content-based model. Check the dataset's licence before using it for anything beyond personal use.

## Four models, simplest first

**1. Popularity.** Highly rated by many, minus what you've read. A plain average would put a book
with one 5-star rating on top, so pull small samples towards the overall mean:

```
score = (n * book_mean + m * global_mean) / (n + m)
```

`m` is how many ratings a book needs before we trust its own average.

**2. Content.** Turn each book's author and tags into a TF-IDF vector, where rare words count for
more, and compare vectors by cosine similarity. It works for any book and explains itself ("also
tagged *first contact*"), but tends to suggest more of the same.

**3. Item to item.** Two books are similar if the same people liked both. Subtract each user's mean
rating first, because one person's 3 is another's 5. Your score for a new book combines your ratings
of the books most similar to it.

**4. Matrix factorisation.** Learn a short vector for every user and book so that their dot product
predicts the rating. You weren't in training, so keep the book vectors `V` fixed and solve for
yours. With your centred ratings `r`:

```
u = (VᵀV + λI)⁻¹ Vᵀ r        using only the books you rated
```

That is ridge regression, takes milliseconds, and can run again after every new rating. `λ` stops a
handful of ratings producing an extreme vector.

## Measuring

Hide some of each user's liked books, recommend from the rest, and see whether the hidden ones
appear.

- **Precision@10:** what share of the ten were hidden favourites?
- **NDCG@10:** the same, with more credit for ranking them higher.

Three ways to fool yourself:

- **Leakage.** Statistics computed before splitting have already seen the answers. Split first.
- **Tuning on the test set.** Choose `λ` and `m` on a validation set and use the test set once.
- **No baseline.** 0.12 means nothing until you know popularity scored 0.10.

Low scores are normal: a book you'd love but never rated counts as a miss.

If a fancier model doesn't beat a simpler one, ship the simpler one.

## Your notes as a signal

Many highlights suggest interest, but not always enjoyment, and books read on paper have none. Test
it as an extra feature. Don't assume it helps.

## In the app

- Train in a separate command that writes to `/models`. The server only loads the result.
- Skip books already read or abandoned. Show ones on your want list separately.
- Give a reason with each: "because you rated *Dune* 5".
- Limit each author to two of the ten, or a favourite author fills the list.
- Add a "not interested" button. It's the best training data you can get.
- With fewer than about ten ratings, fall back to popularity and say so.

## Done when

- One command prints a table comparing all four models with popularity.
- No recommendation is a book you've finished.
- You'd actually read three of your top ten. That's the test that counts.
