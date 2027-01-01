import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildSongIndex,
  foldSearchText,
  isTonganHymn,
  mergeSongs,
  searchSongIndex,
  songSearchRank,
  SONGS_SCHEMA,
} from "../js/songs.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const data = JSON.parse(await readFile(join(ROOT, "data", "songs.json"), "utf8"));
const songs = data.songs || [];
const errors = [];

function fail(message) {
  errors.push(message);
}

if (data.schema !== SONGS_SCHEMA) {
  fail(`schema is ${JSON.stringify(data.schema)}, expected ${SONGS_SCHEMA}`);
}

const ids = new Set();
const folders = new Map();
let emptySlides = 0;
let ppt = 0;
let curly = 0;

for (const song of songs) {
  const keys = Object.keys(song);
  if (keys.join(",") !== "id,title,folder,firstLine,slides") {
    fail(`${song.id || "?"} keys ${keys.join(",")}`);
  }
  if (!song.id || ids.has(song.id)) {
    fail(`bad or duplicate id ${song.id}`);
  }
  ids.add(song.id);
  if (!song.title || !song.folder || !Array.isArray(song.slides) || !song.slides.length) {
    fail(`${song.id} missing title/folder/slides`);
  }
  folders.set(song.folder, (folders.get(song.folder) || 0) + 1);
  const first = String(song.slides[0] || "")
    .split("\n")
    .map((line) => line.trim())
    .find(Boolean);
  if (song.firstLine !== first) {
    fail(`${song.id} firstLine mismatch ${JSON.stringify(song.firstLine)} vs ${JSON.stringify(first)}`);
  }
  for (const slide of song.slides) {
    if (!String(slide).trim()) {
      emptySlides += 1;
    }
    if (/edit master text styles/i.test(slide)) {
      ppt += 1;
    }
    if (/[‘’“”]/.test(slide) || /[‘’]/.test(song.title)) {
      curly += 1;
    }
  }
}

if (emptySlides) {
  fail(`${emptySlides} empty slides`);
}
if (ppt) {
  fail(`${ppt} PowerPoint leftover slides`);
}
if (curly) {
  fail(`${curly} slides/titles still use curly quotes`);
}
if (folders.has("zHIMI")) {
  fail("folder zHIMI should be HIMI");
}
if ((folders.get("Hymns") || 0) !== 3) {
  fail(`expected 3 hymns, got ${folders.get("Hymns") || 0}`);
}
if ((folders.get("HIMI") || 0) !== 2) {
  fail(`expected 2 HIMI songs, got ${folders.get("HIMI") || 0}`);
}
const titles = new Set(songs.map((song) => song.title));
for (const title of ["Amazing Grace", "AMAZING GRACE", "NOTHING BUT THE BLOOD OF JESUS", "TA'ATA'A PE 'O SISU", "BREATHE"]) {
  if (!titles.has(title)) {
    fail(`missing title ${title}`);
  }
}

const hydrated = mergeSongs(songs, []);
const tonganHymns = hydrated.filter(isTonganHymn);
const songTab = hydrated.filter((song) => !isTonganHymn(song));
if (tonganHymns.length + songTab.length !== hydrated.length) {
  fail("Tongan hymn split does not cover every song");
}
for (const song of hydrated.filter((item) => item.folder === "HIMI")) {
  if (!isTonganHymn(song)) {
    fail(`${song.title} in HIMI is missing from the Tongan hymns tab`);
  }
}
for (const song of hydrated.filter((item) => item.folder === "Hymns")) {
  if (isTonganHymn(song)) {
    fail(`${song.title} English hymn should stay in Songs`);
  }
}
for (const title of ["HIMI 360", "HIMI 563 - KO E VAI KOLOA"]) {
  const song = hydrated.find((item) => item.title === title);
  if (!song) {
    fail(`missing Tongan hymn ${title}`);
  } else if (!isTonganHymn(song)) {
    fail(`${title} should be in the Tongan hymns tab`);
  }
}
if (tonganHymns.length !== 2) {
  fail(`expected 2 Himi-titled hymns, got ${tonganHymns.length}`);
}
for (const title of [
  "ABOVE ALL",
  "Amazing Grace",
  "O BE CAREFUL LITTLE EYES",
  "TA'ATA'A PE 'O SISU",
  "FAKAFETA'I SISU",
  "'EIKI KE MAU TAHA",
]) {
  const song = hydrated.find((item) => item.title === title);
  if (!song) {
    fail(`missing song ${title}`);
  } else if (isTonganHymn(song)) {
    fail(`${title} should stay in Songs`);
  }
}

const searches = [
  ["ABOVE ALL", 1, "ABOVE ALL"],
  ["crucified laid behind", 3, "ABOVE ALL"],
  ["taataa pe o sisu", 1, "TA'ATA'A PE 'O SISU"],
  ["ko e fie inu", 2, "HIMI 360"],
  ["amazing grace", 1, "Amazing Grace"],
  ["this is the air i breathe", 2, "BREATHE"],
  ["yahweh", 1, "YAHWEH"],
  ["anoint me", 1, "ANOINT ME"],
];

const songIndex = buildSongIndex(hydrated);
for (const [needle, rank, titlePrefix] of searches) {
  const hits = hydrated
    .map((song) => ({ song, rank: songSearchRank(song, needle) }))
    .filter((item) => item.rank > 0)
    .sort((a, b) => a.rank - b.rank || a.song.title.localeCompare(b.song.title));
  const indexed = searchSongIndex(songIndex, needle);
  if (!indexed.length || indexed[0].entry.song.title !== hits[0]?.song.title || indexed[0].rank !== hits[0]?.rank) {
    fail(`indexed search ${JSON.stringify(needle)} drifted from songSearchRank`);
  }
  if (!hits.length) {
    fail(`search ${JSON.stringify(needle)} missed`);
    continue;
  }
  const top = hits[0];
  if (top.rank !== rank) {
    fail(`search ${JSON.stringify(needle)} rank ${top.rank}, expected ${rank} (${top.song.title})`);
  }
  if (!foldSearchText(top.song.title).includes(foldSearchText(titlePrefix)) &&
      !top.song.title.startsWith(titlePrefix)) {
    fail(`search ${JSON.stringify(needle)} top hit ${top.song.title}, expected ${titlePrefix}`);
  }
}

console.log(`songs ${songs.length}`);
console.log(`tongan hymns tab ${tonganHymns.length}`);
console.log(`songs tab ${songTab.length}`);
console.log("folders", Object.fromEntries([...folders].sort((a, b) => a[0].localeCompare(b[0]))));
if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log("ok");
