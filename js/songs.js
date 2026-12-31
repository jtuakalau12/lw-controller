const STORAGE_KEY = "lw-presentation-songs";
const TONGAN_MARK = /[āēīōūĀĒĪŌŪʻ]/;
const HYMN_IDS = new Set(["amazing-grace", "holy-holy-holy", "doxology"]);
const ENGLISH_TITLE_EXCEPTIONS = new Set(["o be careful little eyes"]);
const TONGAN_TITLE_WORDS = new Set([
  "atonai",
  "eiki",
  "eku",
  "emalata",
  "faitokonia",
  "fakaofo",
  "fakafetai",
  "fakahevani",
  "fakalaumalie",
  "fakamalo",
  "fakamaa",
  "fanongo",
  "feilaulau",
  "fekumi",
  "fiefia",
  "fiemau",
  "fili",
  "finangalo",
  "foaki",
  "foki",
  "fotu",
  "fuka",
  "hahau",
  "hange",
  "hau",
  "heamoni",
  "himi",
  "hinehina",
  "hola",
  "hounga",
  "huafa",
  "ikai",
  "ikuna",
  "inasi",
  "kalevale",
  "kapasa",
  "katoa",
  "kiate",
  "kinautolu",
  "koe",
  "koloa",
  "kolosi",
  "koula",
  "laumalie",
  "liliu",
  "lotu",
  "luva",
  "malae",
  "malava",
  "manonga",
  "maonioni",
  "mau",
  "monuia",
  "mooni",
  "moui",
  "ngaohi",
  "ngaue",
  "nonga",
  "ofa",
  "oku",
  "omai",
  "omi",
  "otua",
  "pehe",
  "pekia",
  "pilikimi",
  "safaia",
  "siasi",
  "sihova",
  "siliva",
  "sinou",
  "sisu",
  "taataa",
  "taemanonga",
  "talanoa",
  "tamai",
  "tataki",
  "tatau",
  "tauhi",
  "teu",
  "tohitapu",
  "tulou",
  "ufiufi",
  "vaiola",
]);
const SONG_RECORD_KEYS = ["id", "title", "folder", "firstLine", "slides"];
const PPT_JUNK_LINE =
  /^(edit master text styles|click to edit(?: the text)?|second level|third level|fourth level|fifth level)$/i;
const TITLE_CANON = {
  "all thee earth": "ALL THE EARTH",
  "annoint me": "ANOINT ME",
  "eiki oku ou hao pe hoo ofa": "'EIKI OKU OU HAO PE HO'O 'OFA",
  "eiki oku ou hao pe hoo ofaa": "'EIKI OKU OU HAO PE HO'O 'OFA",
  "gloroy glory lord we give you glory lord": "GLORY GLORY LORD",
  "i am a c": "I AM A C",
  "i am c": "I AM A C",
  "i dont know why": "I DON'T KNOW WHY",
  "im gonna walk on water with jesus": "I'M GONNA WALK ON WATER WITH JESUS",
  majesty: "MAJESTY WORSHIP HIS MAJESTY",
  "sweet sweet annointing": "SWEET, SWEET ANOINTING",
  "theres a race": "THERE'S A RACE THAT I MUST RUN",
  "this is the air i breathe": "BREATHE",
  "without you where would i be now unfinished": "WITHOUT YOU WHERE WOULD I BE NOW",
  yaweh: "YAHWEH",
  yawehh: "YAHWEH",
};

export const SONGS_SCHEMA = "lwchurch.songs.v1";
export const SONGS_SOURCE =
  "https://github.com/jtuakalau12/lw-data/blob/main/songs/lyrics.json";

export function sectionsFromSlides(slides) {
  return (slides || []).map((slide) => ({
    label: "",
    lines: String(slide)
      .split(/\n/)
      .map((line) => line.trim())
      .filter(Boolean),
  }));
}

export function catalogToSongs(catalog) {
  const used = new Set();
  const songs = [];
  for (const folder of catalog.folders || []) {
    for (const raw of folder.songs || []) {
      const song = normalizeSongRecord(raw, {
        folder: folder.name,
        used,
      });
      if (song) {
        songs.push(song);
      }
    }
  }
  return dedupeSongs(songs);
}

export function hymnToRecord(song) {
  const slides = Array.isArray(song.slides) && song.slides.length
    ? cleanSlides(song.slides)
    : sectionsToSlides(song.sections);
  const title = cleanLine(song.title);
  if (!title || !slides.length) {
    return null;
  }
  return storedSong({
    id: song.id || slugify(title),
    title,
    folder: "Hymns",
    firstLine: firstLineFromSlides(slides),
    slides,
  });
}

export function isHymnRecord(song) {
  return song?.folder === "Hymns" || HYMN_IDS.has(song?.id);
}

export function isHimiTitle(title) {
  return /^(himi)\b/.test(foldSearchText(title));
}

export function isTonganHymn(song) {
  return Boolean(song && isHimiTitle(song.title));
}

export function buildSongsFile(existingSongs, catalog) {
  const hymns = (existingSongs || []).filter(isHymnRecord).map(hymnToRecord).filter(Boolean);
  const imported = catalogToSongs(catalog);
  return {
    schema: SONGS_SCHEMA,
    note: "Public-domain hymns plus the Living Water TAOG catalog. Custom songs saved in the operator stay in that browser.",
    source: SONGS_SOURCE,
    songs: [...hymns, ...imported],
  };
}

export function storedSong(song) {
  const record = {};
  for (const key of SONG_RECORD_KEYS) {
    record[key] = song[key];
  }
  return record;
}

export function songSlides(song) {
  const slides = [
    {
      kind: "song",
      kicker: isTonganHymn(song) ? "Himi" : song.language === "to" ? "Hiva" : "Song",
      title: song.title,
      lines: [],
      footer: song.copyright || "",
    },
  ];
  if (Array.isArray(song.slides) && song.slides.length) {
    for (const section of sectionsFromSlides(song.slides)) {
      if (!section.lines.length) {
        continue;
      }
      slides.push({
        kind: "song",
        kicker: song.title,
        title: "",
        lines: section.lines,
        footer: "",
      });
    }
    return slides;
  }
  for (const section of song.sections || []) {
    const lines = (section.lines || []).map((line) => line.trim()).filter(Boolean);
    const sectionTitle =
      section.label && section.label.toLowerCase() !== song.title.toLowerCase()
        ? section.label
        : "";
    for (let i = 0; i < lines.length; i += 2) {
      slides.push({
        kind: "song",
        kicker: song.title,
        title: sectionTitle,
        lines: lines.slice(i, i + 2),
        footer: "",
      });
    }
  }
  return slides;
}

export function allLyricLines(song) {
  const fromSlides = sectionsFromSlides(song.slides).flatMap((section) => section.lines);
  if (fromSlides.length) {
    return fromSlides;
  }
  return (song.sections || [])
    .flatMap((section) => section.lines || [])
    .map((line) => String(line).trim())
    .filter(Boolean);
}

export function firstLyricLines(song, count = 2) {
  return allLyricLines(song).slice(0, count);
}

export function foldSearchText(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['‘’ʻʼ`]/g, "")
    .replace(/[^a-z0-9\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function songSearchFields(song) {
  const lines = allLyricLines(song);
  return {
    title: foldSearchText(song.title),
    firstLine: foldSearchText(song.firstLine || lines[0] || ""),
    lyrics: foldSearchText(lines.join(" ")),
  };
}

export function songSearchRank(song, needle) {
  const query = foldSearchText(needle);
  if (!query) {
    return 0;
  }
  const fields = songSearchFields(song);
  if (fields.title.includes(query)) {
    return 1;
  }
  if (fields.firstLine.includes(query)) {
    return 2;
  }
  if (fields.lyrics.includes(query)) {
    return 3;
  }
  return 0;
}

export function songMatchesQuery(song, needle) {
  return !foldSearchText(needle) || songSearchRank(song, needle) > 0;
}

export function matchingLyricLine(song, needle) {
  const query = foldSearchText(needle);
  if (!query) {
    return "";
  }
  for (const line of allLyricLines(song)) {
    if (foldSearchText(line).includes(query)) {
      return line;
    }
  }
  return "";
}

export function buildSongIndex(songs) {
  return (songs || []).map((song) => {
    const lines = allLyricLines(song).map((line) => ({
      raw: line,
      fold: foldSearchText(line),
    }));
    return {
      song,
      title: foldSearchText(song.title),
      firstLine: foldSearchText(song.firstLine || lines[0]?.raw || ""),
      lyrics: foldSearchText(lines.map((line) => line.raw).join(" ")),
      lines,
    };
  });
}

export function indexedSearchRank(entry, needle) {
  const query = typeof needle === "string" ? foldSearchText(needle) : String(needle || "");
  if (!query) {
    return 0;
  }
  if (entry.title.includes(query)) {
    return 1;
  }
  if (entry.firstLine.includes(query)) {
    return 2;
  }
  if (entry.lyrics.includes(query)) {
    return 3;
  }
  return 0;
}

export function indexedMatchingLine(entry, needle) {
  const query = typeof needle === "string" ? foldSearchText(needle) : String(needle || "");
  if (!query) {
    return "";
  }
  for (const line of entry.lines || []) {
    if (line.fold.includes(query)) {
      return line.raw;
    }
  }
  return "";
}

export function searchSongIndex(index, needle) {
  const query = foldSearchText(needle);
  if (!query) {
    return (index || [])
      .map((entry) => ({ entry, rank: 0, hit: "" }))
      .sort((a, b) => a.entry.song.title.localeCompare(b.entry.song.title));
  }
  const hits = [];
  for (const entry of index || []) {
    const rank = indexedSearchRank(entry, query);
    if (!rank) {
      continue;
    }
    hits.push({
      entry,
      rank,
      hit: rank === 3 ? indexedMatchingLine(entry, query) : "",
    });
  }
  hits.sort(
    (a, b) => a.rank - b.rank || a.entry.song.title.localeCompare(b.entry.song.title)
  );
  return hits;
}

export function parseSongBody(text) {
  const blocks = String(text || "")
    .replace(/\r\n/g, "\n")
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean);
  return blocks.map((block, index) => {
    const lines = block.split("\n").map((line) => line.trim()).filter(Boolean);
    const first = lines[0] || "";
    const looksLikeLabel =
      lines.length > 1 &&
      /^(verse|chorus|bridge|tag|intro|ending|v|c)\b/i.test(first);
    if (looksLikeLabel) {
      return { label: first, lines: lines.slice(1) };
    }
    return { label: `Verse ${index + 1}`, lines };
  });
}

export function songBodyFromSections(sections) {
  return (sections || [])
    .map((section) => [section.label, ...(section.lines || [])].filter(Boolean).join("\n"))
    .join("\n\n");
}

export function loadCustomSongs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomSongs(songs) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(songs));
}

function hydrateSong(song) {
  const folder = normalizeFolder(song.folder);
  const slides = Array.isArray(song.slides) ? song.slides : [];
  const sections = song.sections?.length ? song.sections : sectionsFromSlides(slides);
  const firstLine =
    song.firstLine || allLyricLines({ ...song, sections, slides })[0] || "";
  const source =
    song.source ||
    (folder && folder !== "Hymns" ? "taogint" : undefined);
  const language = song.language || inferLanguage({ ...song, folder, slides });
  const copyright =
    song.copyright ||
    (source === "taogint"
      ? "Living Water TAOG"
      : folder === "Hymns"
        ? "Public domain"
        : "");
  return {
    ...song,
    folder,
    slides,
    sections,
    firstLine,
    source,
    language,
    copyright,
  };
}

export function mergeSongs(builtin, custom) {
  const byId = new Map();
  for (const song of builtin) {
    byId.set(song.id, { ...hydrateSong(song), builtin: true });
  }
  for (const song of custom) {
    byId.set(song.id, { ...hydrateSong(song), builtin: false });
  }
  return [...byId.values()].sort((a, b) => a.title.localeCompare(b.title));
}

export function slugify(title) {
  const slug = foldTitle(title);
  return slug || `song-${Date.now()}`;
}

function normalizeSongRecord(raw, { folder, used }) {
  const slides = cleanSlides(raw.slides);
  const title = canonicalTitle(raw.title, folder);
  if (!title || !slides.length) {
    return null;
  }
  return storedSong({
    id: uniqueCatalogId(title, used),
    title,
    folder: normalizeFolder(folder),
    firstLine: firstLineFromSlides(slides),
    slides,
  });
}

function cleanSlides(slides) {
  return (Array.isArray(slides) ? slides : [])
    .map(cleanSlide)
    .filter(Boolean);
}

function cleanSlide(slide) {
  return String(slide || "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map(cleanLine)
    .filter((line) => line && !isJunkLine(line))
    .join("\n");
}

function cleanLine(text) {
  return normalizeMarks(String(text || ""))
    .replace(/^\s*[–—-]{2,}\s*/, "")
    .replace(/[ \t]+/g, " ")
    .trim();
}

function normalizeMarks(text) {
  return String(text || "")
    .replace(/\u00a0/g, " ")
    .replace(/[\u200b\u200c\u200d]/g, "")
    .replace(/[‘’ʻʼ`]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[áÁ]/g, (ch) => (ch === "á" ? "'a" : "'A"))
    .replace(/[éÉ]/g, (ch) => (ch === "é" ? "'e" : "'E"))
    .replace(/[íÍ]/g, (ch) => (ch === "í" ? "'i" : "'I"))
    .replace(/[óÓ]/g, (ch) => (ch === "ó" ? "'o" : "'O"))
    .replace(/[úÚ]/g, (ch) => (ch === "ú" ? "'u" : "'U"))
    .replace(/\bAngle's hovering/gi, "Angels hovering")
    .replace(/\bdrighteousness/gi, "righteousness")
    .replace(/\bANNOINT/g, "ANOINT")
    .replace(/\bAnnoint/g, "Anoint")
    .replace(/\bannoint/g, "anoint")
    .replace(/\bRain Jesus rain\b/gi, "Reign Jesus reign")
    .replace(/\bLion of Juda\b/g, "Lion of Judah")
    .replace(/ +([,.;:!?])/g, "$1")
    .replace(/,(?=\S)/g, ", ");
}

function isJunkLine(line) {
  const text = cleanLine(line);
  return !text || PPT_JUNK_LINE.test(text) || /^[.…]+$/.test(text);
}

function canonicalTitle(title, folder) {
  let text = cleanLine(title)
    .replace(/\s*\(unfinished\)\s*/gi, " ")
    .replace(/[_,]\s*new$/i, "")
    .replace(/\s+new$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  text = text.replace(/[.]+$/, "").trim();
  if (!text) {
    return "";
  }
  const folded = foldSearchText(text);
  if (TITLE_CANON[folded]) {
    return TITLE_CANON[folded];
  }
  if (normalizeFolder(folder) === "Hymns") {
    return text;
  }
  return text.toUpperCase();
}

function normalizeFolder(folder) {
  const name = String(folder || "").trim();
  if (!name) {
    return "";
  }
  if (name === "zHIMI") {
    return "HIMI";
  }
  return name;
}

function firstLineFromSlides(slides) {
  return sectionsFromSlides(slides).flatMap((section) => section.lines)[0] || "";
}

function sectionsToSlides(sections) {
  return (sections || [])
    .map((section) =>
      (section.lines || []).map(cleanLine).filter((line) => line && !isJunkLine(line)).join("\n")
    )
    .filter(Boolean);
}

function uniqueCatalogId(title, used) {
  const slug = foldTitle(title);
  const base = slug ? `taog-${slug}` : "taog-song";
  let id = base;
  let n = 2;
  while (used.has(id)) {
    id = `${base}-${n++}`;
  }
  used.add(id);
  return id;
}

function foldTitle(title) {
  return foldSearchText(title).replace(/\s+/g, "-").slice(0, 48);
}

function lyricKey(song) {
  return foldSearchText((song.slides || []).join("\n"));
}

function titleKey(song) {
  return foldSearchText(song.title);
}

function scoreSong(song) {
  const lyrics = lyricKey(song);
  let score = song.slides.length * 20 + lyrics.length;
  const letter = (song.title.replace(/^['"]+/, "")[0] || "").toUpperCase();
  if (song.folder === letter || (song.folder === "UV" && "UVWXYZ".includes(letter))) {
    score += 15;
  }
  if (song.folder === "HIMI") {
    score += 10;
  }
  if (/\b(tongan|new|unfinished)\b/i.test(song.title)) {
    score -= 40;
  }
  return score;
}

function titleQuality(title) {
  let score = String(title || "").length;
  if (/\b(tongan|new|unfinished)\b/i.test(title)) {
    score -= 80;
  }
  return score;
}

function titlesRelated(a, b) {
  const left = titleKey(a);
  const right = titleKey(b);
  if (!left || !right) {
    return false;
  }
  if (left === right) {
    return true;
  }
  const stripJunk = (value) =>
    value
      .replace(/\b(tongan|new|unfinished)\b/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  return Boolean(stripJunk(left)) && stripJunk(left) === stripJunk(right);
}

function lyricsContained(shortKey, longKey) {
  if (!shortKey || !longKey || shortKey.length > longKey.length) {
    return false;
  }
  if (longKey.includes(shortKey)) {
    return true;
  }
  if (longKey.length > shortKey.length * 1.25) {
    return false;
  }
  const shortWords = shortKey.split(" ").filter(Boolean);
  if (shortWords.length < 8) {
    return false;
  }
  const longWords = new Set(longKey.split(" "));
  const hits = shortWords.filter((word) => longWords.has(word)).length;
  return hits / shortWords.length >= 0.92;
}

function pickBetter(a, b) {
  return scoreSong(a) >= scoreSong(b) ? a : b;
}

function mergeSongPair(a, b) {
  const winner = pickBetter(a, b);
  const title = titleQuality(a.title) >= titleQuality(b.title) ? a.title : b.title;
  return { ...winner, title };
}

function shouldMerge(a, b) {
  if (!titlesRelated(a, b)) {
    return false;
  }
  const left = lyricKey(a);
  const right = lyricKey(b);
  if (left === right || lyricsContained(left, right) || lyricsContained(right, left)) {
    return true;
  }
  return titleKey(a) === titleKey(b) && lyricsLooselyOverlap(left, right);
}

function lyricsLooselyOverlap(left, right) {
  const [shortKey, longKey] = left.length <= right.length ? [left, right] : [right, left];
  const shortWords = shortKey.split(" ").filter((word) => word.length > 2);
  if (shortWords.length < 8) {
    return false;
  }
  const longWords = new Set(longKey.split(" "));
  const hits = shortWords.filter((word) => longWords.has(word)).length;
  return hits / shortWords.length >= 0.86;
}

function dedupeSongs(songs) {
  const kept = [];
  for (const song of songs) {
    const index = kept.findIndex((other) => shouldMerge(song, other));
    if (index >= 0) {
      kept[index] = mergeSongPair(kept[index], song);
    } else {
      kept.push(song);
    }
  }

  const used = new Set();
  return kept.map((song) => storedSong({ ...song, id: uniqueCatalogId(song.title, used) }));
}

function looksLikeTonganTitle(title) {
  const folded = foldSearchText(title);
  if (!folded || ENGLISH_TITLE_EXCEPTIONS.has(folded)) {
    return false;
  }
  const tokens = folded.split(" ").filter(Boolean);
  if (tokens.some((token) => TONGAN_TITLE_WORDS.has(token))) {
    return true;
  }
  const text = String(title || "").trim();
  return /^(?:['\u02bb\u2018\u2019])[aeiou]/i.test(text) || /[aeiou]['\u02bb\u2018\u2019][aeiou]/i.test(text);
}

function inferLanguage(song) {
  if (song.folder === "HIMI") {
    return "to";
  }
  if (song.folder === "Hymns") {
    return "en";
  }
  const title = song.title || "";
  if (looksLikeTonganTitle(title)) {
    return "to";
  }
  const text = `${title}\n${(song.slides || []).join("\n")}`;
  if (TONGAN_MARK.test(text)) {
    return "to";
  }
  return "en";
}
