import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSongsFile } from "../js/songs.js";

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
const catalog = await loadCatalog();
const payload = buildSongsFile(existing.songs || [], catalog);

await writeFile(SONGS_PATH, `${JSON.stringify(payload, null, 2)}\n`);

const hymns = payload.songs.filter((song) => song.folder === "Hymns").length;
const imported = payload.songs.length - hymns;
console.log(
  `Wrote ${imported} TAOG songs and ${hymns} hymns (${payload.songs.length} total) to data/songs.json`
);
