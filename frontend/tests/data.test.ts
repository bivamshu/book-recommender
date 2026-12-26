import assert from "node:assert/strict";
import { test } from "node:test";
import { applyChange, asChange, makeChange, withPending, type Change } from "../src/data/merge.ts";
import { changeProgress, changeStatus, type Edit } from "../src/data/rules.ts";
import { streak, yearStats } from "../src/data/stats.ts";
import { DEFAULTS, type Book, type Read, type WithId } from "../src/data/types.ts";

const book = (fields: Partial<Book> = {}): WithId<Book> => ({ ...DEFAULTS.book, id: "b", ...fields });
const read = (id: string, fields: Partial<Read> = {}): WithId<Read> => ({
  ...DEFAULTS.read,
  id,
  book_id: "b",
  ...fields,
});
const fieldsOf = (edits: Edit[], kind: string) =>
  edits.filter((edit) => edit.kind === kind).map((edit) => edit.fields);
const DAY = "2024-03-02";

let count = 0;
const change = (fields: Record<string, unknown>, at: number): Change =>
  makeChange(undefined, "book", "b", fields, at, `op${count++}`);

test("newer values win field by field", () => {
  let record = applyChange(undefined, change({ title: "Dune", rating: 3 }, 10));
  record = applyChange(record, change({ rating: 5 }, 20));
  record = applyChange(record, change({ rating: 1, status: "read" }, 15));
  assert.equal(record.data.rating, 5);
  assert.equal(record.data.status, "read");
  assert.equal(record.data.title, "Dune");
});

test("an unsent edit survives an older copy from the server", () => {
  const server = applyChange(undefined, change({ title: "Dune", rating: 3 }, 10));
  assert.equal(withPending(server, [change({ rating: 4 }, 20)]).data.rating, 4);
  assert.equal(withPending(server, [change({ rating: 4 }, 5)]).data.rating, 3);
});

test("a delete holds until something newer is edited", () => {
  const record = applyChange(undefined, change({ title: "Dune" }, 10));
  const gone = applyChange(record, { ...change({}, 0), times: { deleted: 20 } });
  assert.equal(gone.deleted, true);
  assert.equal(applyChange(gone, change({ rating: 1 }, 15)).deleted, true);
  assert.equal(applyChange(gone, change({ rating: 1 }, 25)).deleted, false);
});

test("edits to a review carry what it said before", () => {
  const record = applyChange(undefined, change({ review: "One" }, 10));
  assert.deepEqual(makeChange(record, "book", "b", { review: "Two" }, 20, "x").base, { review: "One" });
  assert.deepEqual(makeChange(record, "book", "b", { rating: 2 }, 20, "x").base, {});
});

test("a whole record can be sent again", () => {
  const record = applyChange(undefined, change({ title: "Dune" }, 10));
  const copy = applyChange(undefined, asChange(record, "x"));
  assert.deepEqual(copy, record);
  assert.deepEqual(asChange(record, "x").fields, { title: "Dune" });
});

test("starting then finishing records both dates", () => {
  const start = changeStatus(book(), [], "reading", DAY);
  assert.deepEqual(fieldsOf(start, "read"), [
    { book_id: "b", started_on: DAY, finished_on: null, abandoned: false },
  ]);
  const open = [read("r", { started_on: "2024-02-01" })];
  const finish = changeStatus(book({ status: "reading" }), open, "read", DAY);
  assert.deepEqual(fieldsOf(finish, "read"), [{ finished_on: DAY, abandoned: false }]);
  assert.deepEqual(fieldsOf(finish, "book"), [{ status: "read", progress: 100 }]);
});

test("marking read directly invents no date", () => {
  assert.deepEqual(fieldsOf(changeStatus(book(), [], "read", DAY), "read"), []);
});

test("undoing a finish on the same day reopens the read", () => {
  const edits = changeStatus(book({ status: "read" }), [read("r", { finished_on: DAY })], "reading", DAY);
  assert.deepEqual(fieldsOf(edits, "read"), [{ finished_on: null, abandoned: false }]);
});

test("rereading later starts again from nothing", () => {
  const old = [read("r", { finished_on: "2024-03-01" })];
  const edits = changeStatus(book({ status: "read", progress: 100 }), old, "reading", DAY);
  assert.equal(edits.find((edit) => edit.kind === "read")!.id, `b:${DAY}`);
  assert.deepEqual(fieldsOf(edits, "book"), [{ status: "reading", progress: 0 }]);
});

test("giving up marks the read as abandoned", () => {
  const edits = changeStatus(book({ status: "reading" }), [read("r")], "dnf", DAY);
  assert.deepEqual(fieldsOf(edits, "read"), [{ finished_on: DAY, abandoned: true }]);
});

test("progress starts a book and logs the day", () => {
  const edits = changeProgress(book(), [], undefined, 12.3456, DAY);
  assert.deepEqual(fieldsOf(edits, "book"), [{ status: "reading" }, { progress: 12.35 }]);
  assert.deepEqual(fieldsOf(edits, "session"), [
    { book_id: "b", day: DAY, from_percent: 0, to_percent: 12.35 },
  ]);
});

test("later progress on one day keeps where the day began", () => {
  const session = { id: "s", book_id: "b", day: DAY, from_percent: 5, to_percent: 10 };
  const edits = changeProgress(book({ status: "reading", progress: 10 }), [], session, 20, DAY);
  assert.deepEqual(fieldsOf(edits, "session"), [{ to_percent: 20 }]);
});

test("looking something up in a finished book changes nothing", () => {
  assert.deepEqual(changeProgress(book({ status: "read", progress: 100 }), [], undefined, 5, DAY), []);
});

test("yearly stats count rereads but rate each book once", () => {
  const books = [
    book({ id: "a", pages: 600, rating: 5 }),
    book({ id: "b", pages: 400, rating: 4 }),
    book({ id: "c", pages: 900, rating: 1 }),
  ];
  const stats = yearStats(
    books,
    [
      { ...read("1"), book_id: "a", finished_on: "2024-01-10" },
      { ...read("2"), book_id: "a", finished_on: "2024-12-31" },
      { ...read("3"), book_id: "b", finished_on: "2024-01-20" },
      { ...read("4"), book_id: "b", finished_on: "2023-05-01" },
      { ...read("5"), book_id: "c", finished_on: "2024-02-01", abandoned: true },
      { ...read("6"), book_id: "gone", finished_on: "2024-02-01" },
    ],
    2024,
  );
  assert.equal(stats.finished, 3);
  assert.equal(stats.pages, 1600);
  assert.equal(stats.averageRating, 4.5);
  assert.deepEqual([stats.byMonth[0], stats.byMonth[1], stats.byMonth[11]], [2, 0, 1]);
  assert.deepEqual(stats.books.map((item) => item.id), ["a", "b"]);
});

test("a streak survives until the day is over", () => {
  const days = ["2024-02-28", "2024-02-29", "2024-03-01"].map((day) => ({ ...DEFAULTS.session, day }));
  assert.equal(streak(days, new Date(2024, 2, 1, 9)), 3);
  assert.equal(streak(days, new Date(2024, 2, 2, 9)), 3);
  assert.equal(streak(days, new Date(2024, 2, 3, 9)), 0);
});
