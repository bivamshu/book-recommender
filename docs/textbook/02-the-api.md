# 2. The API

## URLs are things, methods are actions

| Request | Meaning |
| --- | --- |
| `GET /api/books?status=read&q=dune` | List, with filters |
| `POST /api/books` | Create |
| `GET /api/books/3` | Fetch one |
| `PATCH /api/books/3` | Change some fields |
| `DELETE /api/books/3` | Delete |
| `POST /api/books/3/progress` | Log an event belonging to a book |

`GET` never changes anything, so browsers can repeat it freely. `PUT` replaces a whole thing and is
safe to repeat: setting this year's goal to 20 twice leaves it at 20. `POST` may not be safe to
repeat: two identical `POST /books` calls can create two books.

## Schemas guard the door

`schemas.py` describes JSON; `models.py` describes tables. They look alike but answer different
questions. `BookCreate` has no `id`, because a client may not choose one. `BookOut` has `authors` as
a list of names, although the database stores them in two other tables.

Types can carry rules:

```python
Rating = Annotated[float, Field(ge=0.5, le=5), AfterValidator(_half_star)]
```

Every field declared as `Rating` is now limited to half stars from 0.5 to 5, and no route needs to
check it again.

## The PATCH problem

These two requests mean different things:

```json
{"review": "Great"}
{"review": "Great", "rating": null}
```

The first leaves the rating alone. The second removes it. Once parsed, `data.rating` is `None` in
both cases, so we ask Pydantic which fields were actually sent:

```python
changes = data.model_dump(exclude_unset=True)
```

Forget `exclude_unset` and saving a review silently wipes your rating.
`test_patch_leaves_other_fields_alone` exists to catch that.

## Dependencies

```python
CurrentBook = Annotated[Book, Depends(get_book)]

def read_book(book: CurrentBook):
    return book
```

FastAPI sees the annotation, runs `get_book` first, and passes in the result. `get_book` raises the
404, so every route using `CurrentBook` handles missing books correctly for free. Sessions work the
same way through `Db`. Because they are injected, tests can swap in a different database.

## Errors people can use

- **404**: that book doesn't exist.
- **409**: valid request, but it conflicts with what's there (the book is already in your library).
- **422**: the input is wrong.
- **502**: we're fine, but Open Library isn't.

The last one is worth separating. "Open Library isn't responding" tells you to wait. A plain 500
tells you to go and debug your own code.

## Exercises

1. Add a `min_rating` filter to `list_books`, with a test.
2. Why does `POST /books/{id}/progress` exist when `PATCH` could change `current_page`? Compare what
   each one records.
3. **Keep:** add `PATCH /api/annotations/{id}` so a note can be edited. It must not be possible to
   edit one until it has neither a quote nor a note.
