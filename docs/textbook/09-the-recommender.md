# 9. The recommender

Two questions: "what should I read next?" and "what's like this one?" And a third, usually skipped:
how do we know the answers are any good?

## You are only one person

Collaborative filtering learns from many people. If readers who shared your taste loved a book, you
might too. You can't provide that crowd, so we use Goodbooks-10k: 6 million ratings of 10,000
popular books by 53,000 people. Then we place you among them.

Its books carry Goodreads ids, so an imported library matches directly. Other books match by title
and author.

## Four models

All are in `models.py`. "Liked" means 4 stars or more.

**Popular.** The books most people liked. The same list for everyone.

**Tags and authors.** Describe each book by its tags and authors, giving rare words more weight
(TF-IDF). Then compare descriptions by the angle between them (cosine similarity). It works for any
book, even one nobody rated, but it tends to suggest more of the same.

**Item to item.** Two books are similar if the same people liked both. Your list is whatever is most
similar to the books you liked.

**Matrix factorisation.** Give every book and person a list of 64 numbers, chosen so that a person's
list lines up with the books they like. Nobody says what the numbers mean. They settle into things
like "epic fantasy" or "short and sad" by themselves.

## Learning the numbers

Start with random book vectors `V`. For one person, the best vector `u` has an exact solution:

```
u = (VᵀV + w·SᵀS + λI)⁻¹ · (1 + w)·(sum of the vectors of books they liked)
```

- `VᵀV` says: by default, assume people aren't interested in a book. Most aren't.
- `S` holds the books they liked or disliked. `w` (10) makes those count more than silence.
- `λ` (50) keeps the numbers small, so three ratings can't produce an extreme taste.

Solve for every person, then swap roles and solve for every book. Repeat six times. This is
**alternating least squares**.

You weren't in the training data, and that's fine. The app takes your ratings and solves that one
equation, which takes milliseconds. Your list updates as soon as you rate something.

## Measuring

Take 2,000 people out of the training data. Hide a fifth of each one's liked books, show the model
the rest, and see whether it finds the hidden ones.

- **Precision@10:** what share of the ten were hidden favourites?
- **NDCG@10:** the same, but ranking them higher earns more. 1 is perfect.

| Model | Precision@10 | NDCG@10 |
| --- | --- | --- |
| Popular | 0.073 | 0.092 |
| Tags and authors | 0.159 | 0.191 |
| Item to item | 0.231 | 0.280 |
| Matrix factorisation | 0.242 | 0.282 |

Learning from other readers is about three times better than a bestseller list. The last two are
nearly tied, and we use factorisation. It also needs less space: 64 numbers per book.

Low-looking scores are normal. A book you'd love but never rated counts as a miss.

## Fooling yourself

- **Testing on people you trained on.** The model has seen the answers. We hold out whole people,
  because that's your situation too.
- **Tuning on the test.** Try 50 settings, keep the best, and part of its score is luck. Ours were
  chosen once and not tuned. To tune them, split off a second group first.
- **No baseline.** 0.24 means nothing until you know that popularity gets 0.07.

## From scores to a list

`serve.py` adds the parts a formula doesn't know about:

- Nothing you already own or dismissed.
- At most two books per author, or Asimov fills the page.
- A reason: the book you liked that's closest to the suggestion.
- Fewer than 5 liked books? Show popular ones, and say so.
- Books outside the 10,000 count through their tags and authors, so tag them.

## Limits

The data was collected around 2017, so newer books are never suggested. It covers popular books,
mostly in English.

## Exercises

1. Rate five books you love and look at the reasons. Which make sense?
2. Split off a validation group and try `size` 32 and 128. Does it matter?
3. **Keep:** do your highlights say anything? Compare highlights per book with your ratings before
   using them.
