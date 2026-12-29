import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { catalogToSongs } from "../js/songs.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SONGS_PATH = join(ROOT, "data", "songs.json");
const CATALOG_URLS = [
  "https://jtuakalau12.github.io/taogint-song-lyrics/songs/lyrics.json",
  "https://raw.githubusercontent.com/jtuakalau12/taogint-song-lyrics/main/songs/lyrics.json",
];

async function loadCatalog() {
  const localPath = process.argv[2];
  if (localPath) {
    return JSON.parse(await readFile(localPath, "utf8"));
  }
  const errors = [];
  for (const url of CATALOG_URLS) {
    try {
      const response = await fetch(url);
      if (!response.ok) {
        errors.push(`${url} → ${response.status}`);
        continue;
      }
      return await response.json();
    } catch (error) {
      errors.push(`${url} → ${error.message}`);
    }
  }
  throw new Error(`Could not load the TAOG catalog:\n${errors.join("\n")}`);
}

const existing = JSON.parse(await readFile(SONGS_PATH, "utf8"));
const hymns = (existing.songs || []).filter((song) => song.source !== "taogint");
const catalog = await loadCatalog();
const imported = catalogToSongs(catalog);
const songs = [...hymns, ...imported];

await writeFile(
  SONGS_PATH,
  `${JSON.stringify(
    {
      note: "Public-domain hymns plus the Living Water TAOG catalog. Custom songs saved in the operator stay in that browser.",
      source: "https://github.com/jtuakalau12/taogint-song-lyrics/blob/main/songs/lyrics.json",
      songs,
    },
    null,
    2
  )}\n`
);

console.log(`Wrote ${imported.length} TAOG songs and ${hymns.length} hymns to data/songs.json`);
