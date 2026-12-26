import assert from "node:assert/strict";
import { test } from "node:test";
import { excerpt, findAll, speechParts } from "../src/reader/text.ts";

const found = (text: string, quote: string, spaces: "keep" | "drop" = "drop") =>
  findAll(text, quote, spaces).map(({ start, end }) => text.slice(start, end));

test("finds quotes despite different quotation marks, dashes and case", () => {
  assert.deepEqual(found("He said, “Don’t—stop.” Then", '"don\'t-stop."'), ["“Don’t—stop.”"]);
});

test("finds quotes across line breaks and soft hyphens", () => {
  assert.deepEqual(found("one two\n   three", "two three"), ["two\n   three"]);
  assert.deepEqual(found("end.Start here", "end.\nStart"), ["end.Start"]);
  assert.deepEqual(found("re\u00admem\u00adber me", "remember"), ["re\u00admem\u00adber"]);
});

test("keeps positions right after characters that expand", () => {
  assert.deepEqual(found("oﬃce İstanbul fear", "fear"), ["fear"]);
  assert.deepEqual(found("我很喜欢这本书。真的", "这本书"), ["这本书"]);
});

test("reports every match, up to a limit", () => {
  assert.equal(found("a cat, a cat, a cat", "cat").length, 3);
  assert.equal(findAll("a cat, a cat, a cat", "cat", "drop", 2).length, 2);
  assert.deepEqual(found("anything", "  "), []);
});

test("searching respects spaces", () => {
  assert.deepEqual(found("therapist", "the rapist", "keep"), []);
  assert.deepEqual(found("the  big\ncat", "big cat", "keep"), ["big\ncat"]);
});

test("excerpts show where they were cut", () => {
  const text = `${"x ".repeat(60)}needle${" y".repeat(60)}`;
  const [match] = findAll(text, "needle", "keep");
  assert.match(excerpt(text, match!), /^….*needle.*…$/);
  assert.equal(excerpt("a needle", findAll("a needle", "needle", "keep")[0]!), "a needle");
});

test("speech keeps all the words, in pieces of a sensible length", () => {
  const text = "“My dear,” said Mrs. Bennet. “Is it let?” ".repeat(20);
  const parts = speechParts(text);
  assert.equal(parts.join(" ").replace(/\s+/g, " "), text.trim());
  assert.ok(parts.length > 3 && parts.every((part) => part.length < 260));
  assert.deepEqual(speechParts("no full stop"), ["no full stop"]);
  assert.deepEqual(speechParts(" \n "), []);
});
