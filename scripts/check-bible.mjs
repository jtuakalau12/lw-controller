import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  clampVerseRange,
  formatBookName,
  formatRef,
  parseRef,
  passageSlides,
  rangeFromEditedField,
  searchBooks,
  shouldCommitEditedField,
} from "../js/bible.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const bible = JSON.parse(await readFile(join(ROOT, "data", "bible.json"), "utf8"));
const errors = [];

function fail(message) {
  errors.push(message);
}

const john = bible.books.find((book) => book.id === "JHN");
if (!john) {
  fail("John (JHN) is missing");
} else {
  const name = formatBookName(john);
  if (name !== "John / Sione") {
    fail(`John label is ${JSON.stringify(name)}, expected "John / Sione"`);
  }
}

const matthew = bible.books.find((book) => book.id === "MAT");
if (matthew && formatBookName(matthew) !== "Matthew / Mātiu") {
  fail(`Matthew label is ${JSON.stringify(formatBookName(matthew))}`);
}

if (searchBooks(bible, "").length !== bible.books.length) {
  fail(`empty search returned ${searchBooks(bible, "").length}, expected ${bible.books.length}`);
}

const johnHits = searchBooks(bible, "Sione");
if (!johnHits.some((book) => book.id === "JHN")) {
  fail("searching Sione did not find John");
}

const parsed = parseRef(bible, "John 3:16-18");
if (!parsed || parsed.start !== 16 || parsed.end !== 18 || parsed.chapter !== 3) {
  fail(`parseRef John 3:16-18 => ${JSON.stringify(parsed && { start: parsed.start, end: parsed.end, chapter: parsed.chapter })}`);
}

const labels = parsed
  ? formatRef(parsed.book, parsed.chapter, parsed.start, parsed.end)
  : null;
if (labels?.bilingual !== "John / Sione 3:16-18") {
  fail(`bilingual label is ${JSON.stringify(labels?.bilingual)}`);
}

const range = clampVerseRange(18, 16, 36);
if (range.start !== 16 || range.end !== 18) {
  fail(`clampVerseRange did not order 18-16 as 16-18`);
}

const typedFrom = rangeFromEditedField(9, 1, "start", 34);
if (typedFrom.start !== 9 || typedFrom.end !== 9) {
  fail(`typing From=9 with To=1 should be 9-9, got ${typedFrom.start}-${typedFrom.end}`);
}
const typedTo = rangeFromEditedField(9, 13, "end", 34);
if (typedTo.start !== 9 || typedTo.end !== 13) {
  fail(`typing To=13 after From=9 should be 9-13, got ${typedTo.start}-${typedTo.end}`);
}
const typedToFirst = rangeFromEditedField(1, 13, "end", 34);
if (typedToFirst.start !== 1 || typedToFirst.end !== 13) {
  fail(`typing To=13 with From=1 should be 1-13, got ${typedToFirst.start}-${typedToFirst.end}`);
}
const typedFromAfter = rangeFromEditedField(9, 13, "start", 34);
if (typedFromAfter.start !== 9 || typedFromAfter.end !== 13) {
  fail(`typing From=9 with To=13 should be 9-13, got ${typedFromAfter.start}-${typedFromAfter.end}`);
}
if (shouldCommitEditedField(9, 1, "end", 34)) {
  fail("To=1 with From=9 should wait; 1 may be the first digit of 13");
}
if (!shouldCommitEditedField(9, 13, "end", 34)) {
  fail("To=13 with From=9 should commit");
}

const slides = passageSlides(bible, "John 3:16-18");
if (!slides || slides.slides.length < 3) {
  fail(`John 3:16-18 should make at least 3 slides, got ${slides?.slides.length}`);
}

if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}

console.log(
  `bible ok: ${bible.books.length} books, John / Sione, range John 3:16-18 → ${slides.slides.length} slides`
);
