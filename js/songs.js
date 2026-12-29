const STORAGE_KEY = "lw-presentation-songs";
const TONGAN_MARK = /[āēīōūĀĒĪŌŪʻ]/;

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
    const folderName = String(folder.name || "");
    for (const raw of folder.songs || []) {
      const title = String(raw.title || "").trim();
      if (!title) {
        continue;
      }
      const slides = Array.isArray(raw.slides) ? raw.slides : [];
      const sections = sectionsFromSlides(slides);
      if (!sections.some((section) => section.lines.length)) {
        continue;
      }
      const language =
        folderName === "zHIMI" ||
        TONGAN_MARK.test(title) ||
        TONGAN_MARK.test(slides.join("\n"))
          ? "to"
          : "en";
      songs.push({
        id: uniqueCatalogId(title, used),
        title,
        language,
        copyright: "Living Water TAOG",
        folder: folderName,
        source: "taogint",
        firstLine: sections.flatMap((section) => section.lines)[0] || "",
        slides,
      });
    }
  }
  return songs;
}

export function songSlides(song) {
  const slides = [
    {
      kind: "song",
      kicker: song.language === "to" ? "Hiva" : "Song",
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
  const sections = song.sections?.length
    ? song.sections
    : sectionsFromSlides(song.slides);
  const firstLine =
    song.firstLine || allLyricLines({ ...song, sections })[0] || "";
  return { ...song, sections, firstLine };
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
  return String(title || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
}
