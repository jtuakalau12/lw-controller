import { passageSlides, searchBooks } from "./bible.js";
import { filesToMediaSlides, MEDIA_ACCEPT, titleFromFilename } from "./media.js";
import {
  firstLyricLines,
  isTonganHymn,
  loadCustomSongs,
  matchingLyricLine,
  mergeSongs,
  parseSongBody,
  saveCustomSongs,
  slugify,
  songBodyFromSections,
  songSearchRank,
  songSlides,
} from "./songs.js";
import { createSync, IDLE_STATE } from "./sync.js";

const SERVICE_KEY = "lw-presentation-service";
const sync = createSync("operator");

const els = {
  serviceList: document.querySelector("#service-list"),
  songList: document.querySelector("#song-list"),
  songSearch: document.querySelector("#song-search"),
  songCount: document.querySelector("#song-count"),
  hymnList: document.querySelector("#hymn-list"),
  hymnSearch: document.querySelector("#hymn-search"),
  hymnCount: document.querySelector("#hymn-count"),
  bookList: document.querySelector("#book-list"),
  bibleRef: document.querySelector("#bible-ref"),
  bibleStatus: document.querySelector("#bible-status"),
  preview: document.querySelector("#preview"),
  nextPreview: document.querySelector("#next-preview"),
  liveLabel: document.querySelector("#live-label"),
  lyricsLabel: document.querySelector("#lyrics-label"),
  lyricsList: document.querySelector("#lyrics-list"),
  phoneStatus: document.querySelector("#phone-status"),
  songTitle: document.querySelector("#song-title"),
  songLanguage: document.querySelector("#song-language"),
  songBody: document.querySelector("#song-body"),
  songStatus: document.querySelector("#song-status"),
  mediaTitle: document.querySelector("#media-title"),
  mediaDrop: document.querySelector("#media-drop"),
  mediaInput: document.querySelector("#media-input"),
  mediaThumbs: document.querySelector("#media-thumbs"),
  mediaStatus: document.querySelector("#media-status"),
  addMedia: document.querySelector("#add-media"),
};

let bible = null;
let songs = [];
let customSongs = loadCustomSongs();
let service = loadService();
let currentItem = 0;
let currentSlide = 0;
let liveSlides = [];
let mode = "logo";
let editingId = null;
let pendingMedia = [];

function loadService() {
  try {
    const raw = localStorage.getItem(SERVICE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (Array.isArray(parsed) && parsed.length) {
      return parsed;
    }
  } catch {
    /* use default */
  }
  return [
    { id: "item-doxology", type: "song", songId: "doxology" },
    { id: "item-grace", type: "song", songId: "amazing-grace" },
    { id: "item-john", type: "bible", ref: "John 3:16" },
  ];
}

function saveService() {
  localStorage.setItem(SERVICE_KEY, JSON.stringify(service));
}

function songById(id) {
  return songs.find((song) => song.id === id) || null;
}

function slidesForItem(item) {
  if (!item) {
    return [];
  }
  if (item.type === "song") {
    const song = songById(item.songId);
    return song ? songSlides(song) : [];
  }
  if (item.type === "media") {
    const slides = (item.slides || []).filter((slide) => slide?.image);
    return slides.map((slide, index) => ({
      kind: "image",
      kicker: item.title || "Image",
      title: "",
      lines: [],
      footer: "",
      image: slide.image,
      name: slide.name || `Image ${index + 1}`,
    }));
  }
  const passage = bible ? passageSlides(bible, item.ref) : null;
  return passage ? passage.slides : [];
}

function itemLabel(item) {
  if (item.type === "song") {
    return songById(item.songId)?.title || "Missing song";
  }
  if (item.type === "media") {
    return item.title || "Image";
  }
  const passage = bible ? passageSlides(bible, item.ref) : null;
  return passage ? passage.label.tongan : item.ref;
}

function currentState() {
  if (mode !== "live") {
    return {
      ...IDLE_STATE,
      mode,
      title: mode === "logo" ? "Welcome" : "",
      kicker: mode === "logo" ? "Living Water Church" : "",
    };
  }
  const slide = liveSlides[currentSlide] || IDLE_STATE;
  return {
    mode: "live",
    kind: slide.kind,
    kicker: slide.kicker,
    title: slide.title,
    lines: slide.lines,
    footer: slide.footer,
    image: slide.image || "",
    slideIndex: currentSlide,
    slideCount: liveSlides.length,
  };
}

function slideSummary(slide) {
  const lines = (slide.lines || []).map((line) => line.trim()).filter(Boolean);
  if (lines.length) {
    return lines.join(" ");
  }
  return slide.name || slide.title || slide.kicker || "Slide";
}

function firstLyricIndex(slides) {
  const index = (slides || []).findIndex((slide) =>
    (slide.lines || []).some((line) => String(line).trim())
  );
  return index >= 0 ? index : 0;
}

function renderLyricsList() {
  if (!els.lyricsList || !els.lyricsLabel) {
    return;
  }
  els.lyricsList.replaceChildren();
  const item = service[currentItem];
  if (!item || !liveSlides.length) {
    els.lyricsLabel.textContent = "Slides";
    const empty = document.createElement("li");
    empty.className = "muted";
    empty.textContent = item
      ? "This item has no slides."
      : "Select an item in the service order to see its slides.";
    els.lyricsList.append(empty);
    return;
  }
  const song = item.type === "song" ? songById(item.songId) : null;
  els.lyricsLabel.textContent = song
    ? `${song.title} · ${liveSlides.length} slides`
    : `${itemLabel(item)} · ${liveSlides.length} slides`;
  liveSlides.forEach((slide, index) => {
    const li = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = `lyrics-slide${
      mode === "live" && index === currentSlide ? " is-active" : ""
    }`;
    const kicker = document.createElement("small");
    kicker.textContent = slide.image
      ? slide.kicker || "Image"
      : slide.lines?.length && slide.title
        ? slide.title
        : slide.kicker || `Slide ${index + 1}`;
    const body = document.createElement("span");
    const previewLines = (slide.lines || [])
      .map((line) => String(line).trim())
      .filter(Boolean)
      .slice(0, 2);
    body.textContent = previewLines.join(" · ") || slideSummary(slide);
    if (slide.image) {
      button.classList.add("has-thumb");
      const thumb = document.createElement("img");
      thumb.className = "lyrics-thumb";
      thumb.src = slide.image;
      thumb.alt = "";
      button.append(thumb, kicker, body);
    } else {
      button.append(kicker, body);
    }
    button.addEventListener("click", () => {
      currentSlide = index;
      mode = "live";
      renderService();
      publish();
    });
    li.append(button);
    els.lyricsList.append(li);
    if (mode === "live" && index === currentSlide) {
      queueMicrotask(() => {
        button.scrollIntoView({ block: "nearest", inline: "nearest" });
      });
    }
  });
}

function publish() {
  const state = currentState();
  sync.publish(state);
  renderLyricsList();
  renderPreview(els.preview, state, true);
  const nextSlide =
    mode === "live"
      ? liveSlides[currentSlide + 1]
      : liveSlides[firstLyricIndex(liveSlides)] || liveSlides[0];
  if (nextSlide) {
    renderPreview(
      els.nextPreview,
      { mode: "live", ...nextSlide },
      false
    );
  } else {
    els.nextPreview.replaceChildren();
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = service[currentItem + 1]
      ? `Next item: ${itemLabel(service[currentItem + 1])}`
      : "End of service order";
    els.nextPreview.append(p);
  }
  els.liveLabel.textContent =
    mode === "live"
      ? `Live: ${itemLabel(service[currentItem] || {})} · slide ${currentSlide + 1} of ${liveSlides.length}`
      : mode === "logo"
        ? "Projector is showing the logo"
        : mode === "black"
          ? "Projector is black"
          : "Projector is blank";
}

function renderPreview(target, state, large) {
  const lines = state.lines || [];
  const textLength = lines.join(" ").length;
  target.classList.toggle("has-image", Boolean(state.image));
  target.dataset.size =
    lines.length > 6 || textLength > 220
      ? "long"
      : lines.length > 4 || textLength > 120
        ? "medium"
        : "short";
  target.replaceChildren();
  if (state.mode !== "live" && state.mode !== "logo") {
    const p = document.createElement("p");
    p.textContent = state.mode === "black" ? "Black" : "Blank";
    target.append(p);
    return;
  }
  if (state.image) {
    const img = document.createElement("img");
    img.className = "preview-image";
    img.src = state.image;
    img.alt = state.name || state.kicker || "Slide";
    target.append(img);
    return;
  }
  const wrap = document.createElement("div");
  if (state.kicker) {
    const kicker = document.createElement("p");
    kicker.className = "kicker";
    kicker.textContent = state.kicker;
    wrap.append(kicker);
  }
  if (state.title) {
    const heading = document.createElement("h2");
    heading.textContent = state.title;
    wrap.append(heading);
  }
  for (const line of lines) {
    const p = document.createElement("p");
    p.textContent = line;
    wrap.append(p);
  }
  target.append(wrap);
}

function setMode(nextMode) {
  mode = nextMode;
  publish();
}

function loadItem(index, slideIndex = 0) {
  if (!service.length) {
    liveSlides = [];
    currentItem = 0;
    currentSlide = 0;
    setMode("logo");
    renderService();
    return;
  }
  currentItem = Math.min(Math.max(index, 0), service.length - 1);
  liveSlides = slidesForItem(service[currentItem]);
  const preferred =
    slideIndex === 0 && liveSlides[0] && !(liveSlides[0].lines || []).some((line) => String(line).trim())
      ? firstLyricIndex(liveSlides)
      : slideIndex;
  currentSlide = Math.min(Math.max(preferred, 0), Math.max(liveSlides.length - 1, 0));
  mode = liveSlides.length ? "live" : "logo";
  renderService();
  publish();
}

function step(direction) {
  if (mode !== "live") {
    if (!liveSlides.length) {
      loadItem(currentItem, 0);
      return;
    }
    if (direction >= 0) {
      currentSlide = firstLyricIndex(liveSlides);
    }
    setMode("live");
    return;
  }
  const next = currentSlide + direction;
  if (next >= 0 && next < liveSlides.length) {
    currentSlide = next;
    publish();
    return;
  }
  const nextItem = currentItem + direction;
  if (nextItem >= 0 && nextItem < service.length) {
    const slides = slidesForItem(service[nextItem]);
    loadItem(nextItem, direction > 0 ? 0 : Math.max(slides.length - 1, 0));
  }
}

function renderService() {
  els.serviceList.replaceChildren();
  service.forEach((item, index) => {
    const li = document.createElement("li");
    li.className = `service-item${index === currentItem ? " is-active" : ""}`;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = itemLabel(item);
    const small = document.createElement("small");
    small.textContent = itemKindLabel(item);
    button.append(small);
    button.addEventListener("click", () => loadItem(index, 0));
    const actions = document.createElement("div");
    actions.className = "row-actions";
    actions.append(
      iconButton("↑", () => moveItem(index, -1)),
      iconButton("↓", () => moveItem(index, 1)),
      iconButton("✕", () => removeItem(index))
    );
    li.append(button, actions);
    els.serviceList.append(li);
  });
}

function iconButton(label, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "icon-btn";
  button.textContent = label;
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    onClick();
  });
  return button;
}

function moveItem(index, direction) {
  const next = index + direction;
  if (next < 0 || next >= service.length) {
    return;
  }
  const copy = [...service];
  [copy[index], copy[next]] = [copy[next], copy[index]];
  service = copy;
  if (currentItem === index) {
    currentItem = next;
  } else if (currentItem === next) {
    currentItem = index;
  }
  saveService();
  renderService();
  publish();
}

function removeItem(index) {
  service = service.filter((_, itemIndex) => itemIndex !== index);
  saveService();
  loadItem(Math.min(currentItem, Math.max(service.length - 1, 0)), 0);
}

function addSong(songId) {
  service.push({ id: `item-${Date.now()}`, type: "song", songId });
  saveService();
  renderService();
}

function itemKindLabel(item) {
  if (item.type === "song") {
    return isTonganHymn(songById(item.songId)) ? "Himi" : "Song";
  }
  if (item.type === "media") {
    const count = item.slides?.length || 0;
    return count === 1 ? "Image" : `Image · ${count} slides`;
  }
  return bible && passageSlides(bible, item.ref)
    ? passageSlides(bible, item.ref).label.english
    : item.ref;
}

function addPassage(ref) {
  const passage = passageSlides(bible, ref);
  if (!passage) {
    els.bibleStatus.textContent = "That reference was not found.";
    return;
  }
  els.bibleStatus.textContent = `${passage.label.tongan} · ${passage.slides.length} slides`;
  service.push({ id: `item-${Date.now()}`, type: "bible", ref: passage.label.english });
  saveService();
  renderService();
}

function renderPendingMedia() {
  if (!els.mediaThumbs) {
    return;
  }
  els.mediaThumbs.replaceChildren();
  pendingMedia.forEach((slide, index) => {
    const figure = document.createElement("figure");
    const img = document.createElement("img");
    img.src = slide.image;
    img.alt = slide.name || `Image ${index + 1}`;
    const caption = document.createElement("figcaption");
    caption.textContent = slide.name || `Image ${index + 1}`;
    figure.append(img, caption);
    els.mediaThumbs.append(figure);
  });
  if (els.addMedia) {
    els.addMedia.disabled = !pendingMedia.length;
  }
}

async function queueMediaFiles(fileList) {
  if (!els.mediaStatus) {
    return;
  }
  const files = [...(fileList || [])];
  if (!files.length) {
    return;
  }
  els.mediaStatus.textContent = files.length === 1 ? "Reading file…" : `Reading ${files.length} files…`;
  const result = await filesToMediaSlides(files);
  pendingMedia = pendingMedia.concat(result.slides);
  if (!els.mediaTitle.value.trim() && result.slides.length) {
    const firstName = files[0]?.name || result.slides[0].name;
    els.mediaTitle.value = titleFromFilename(firstName) || "Image";
  }
  renderPendingMedia();
  if (!result.slides.length) {
    els.mediaStatus.textContent = result.warning || "No images found.";
    return;
  }
  const added =
    result.slides.length === 1 ? "1 slide ready." : `${result.slides.length} slides ready.`;
  els.mediaStatus.textContent = result.warning ? `${added} ${result.warning}` : added;
}

function addMediaToService() {
  if (!pendingMedia.length) {
    if (els.mediaStatus) {
      els.mediaStatus.textContent = "Drop a PNG, JPG, WEBP, or PowerPoint file first.";
    }
    return;
  }
  const title =
    els.mediaTitle.value.trim() || titleFromFilename(pendingMedia[0].name) || "Image";
  const item = {
    id: `item-${Date.now()}`,
    type: "media",
    title,
    slides: pendingMedia.map((slide) => ({ name: slide.name, image: slide.image })),
  };
  service.push(item);
  try {
    saveService();
  } catch {
    service.pop();
    els.mediaStatus.textContent =
      "This browser is out of space. Remove an image from the service order, or export a smaller PNG or JPG.";
    return;
  }
  const count = item.slides.length;
  pendingMedia = [];
  renderPendingMedia();
  els.mediaStatus.textContent = `Added ${title} · ${count} slide${count === 1 ? "" : "s"}`;
  renderService();
}

function songsForTab(tab) {
  return songs.filter((song) =>
    tab === "hymns" ? isTonganHymn(song) : !isTonganHymn(song)
  );
}

function renderSongs() {
  renderSongTab("songs");
  renderSongTab("hymns");
}

function renderSongTab(tab) {
  const isHymns = tab === "hymns";
  const input = isHymns ? els.hymnSearch : els.songSearch;
  const list = isHymns ? els.hymnList : els.songList;
  const count = isHymns ? els.hymnCount : els.songCount;
  if (!input || !list) {
    return;
  }
  const needle = input.value;
  const pool = songsForTab(tab);
  const matches = pool
    .map((song) => ({ song, rank: songSearchRank(song, needle) }))
    .filter((item) => !foldSearchNeedle(needle) || item.rank > 0)
    .sort(
      (a, b) => a.rank - b.rank || a.song.title.localeCompare(b.song.title)
    );
  list.replaceChildren();
  if (count) {
    if (foldSearchNeedle(needle)) {
      const noun = isHymns
        ? matches.length === 1
          ? "hymn"
          : "hymns"
        : matches.length === 1
          ? "song"
          : "songs";
      count.textContent = `${matches.length} matching ${noun}`;
    } else {
      count.textContent = isHymns
        ? `${pool.length} Tongan hymns`
        : `${pool.length} songs`;
    }
  }
  matches.forEach(({ song }) => {
    const li = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "song-item";
    button.textContent = song.title;
    const small = document.createElement("small");
    small.textContent = songLibraryLabel(song);
    const preview = document.createElement("span");
    preview.className = "lyric-preview";
    const hit = matchingLyricLine(song, needle);
    const firstLines = firstLyricLines(song);
    preview.textContent = hit || firstLines.join(" · ");
    button.append(small);
    if (hit || firstLines.length) {
      button.append(preview);
    }
    button.addEventListener("click", () => addSong(song.id));
    button.addEventListener("dblclick", () => fillEditor(song));
    li.append(button);
    list.append(li);
  });
}

function renderBooks() {
  els.bookList.replaceChildren();
  searchBooks(bible, els.bibleRef.value).forEach((book) => {
    const li = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = `${book.name} · ${book.english}`;
    button.addEventListener("click", () => {
      els.bibleRef.value = `${book.english} 1:1`;
      els.bibleStatus.textContent = `${book.name} has ${book.chapters.length} chapters.`;
    });
    li.append(button);
    els.bookList.append(li);
  });
}

function foldSearchNeedle(needle) {
  return String(needle || "").trim();
}

function songLibraryLabel(song) {
  if (isTonganHymn(song)) {
    if (song.folder === "HIMI") {
      return "HIMI · Tongan hymn";
    }
    if (song.folder) {
      return `${song.folder} · Tongan hymn`;
    }
    return song.builtin ? "Tongan hymn · Built-in" : "Tongan hymn · Custom";
  }
  if (song.folder === "Hymns") {
    return "Hymns · Built-in";
  }
  if (song.folder) {
    return `${song.folder} · TAOG`;
  }
  return `${song.language === "to" ? "Tongan" : "English"} · ${
    song.builtin ? "Built-in" : "Custom"
  }`;
}

function fillEditor(song) {
  editingId = song.builtin ? null : song.id;
  els.songTitle.value = song.title;
  els.songLanguage.value = song.language || "en";
  els.songBody.value = songBodyFromSections(song.sections);
  els.songStatus.textContent = song.builtin
    ? "Built-in songs can be copied into a new custom song."
    : "Editing a custom song.";
  showTab("edit");
}

function saveSong() {
  const title = els.songTitle.value.trim();
  const sections = parseSongBody(els.songBody.value);
  if (!title || !sections.length) {
    els.songStatus.textContent = "Add a title and at least one lyric line.";
    return;
  }
  const id = editingId || slugify(title);
  const song = {
    id,
    title,
    language: els.songLanguage.value,
    copyright: "Church song",
    sections,
  };
  customSongs = [...customSongs.filter((item) => item.id !== id), song];
  saveCustomSongs(customSongs);
  songs = mergeSongs(songs.filter((item) => item.builtin), customSongs);
  editingId = id;
  els.songStatus.textContent = `Saved ${title}.`;
  renderSongs();
  renderService();
}

function deleteSong() {
  if (!editingId) {
    els.songStatus.textContent = "Only custom songs can be deleted.";
    return;
  }
  customSongs = customSongs.filter((song) => song.id !== editingId);
  saveCustomSongs(customSongs);
  songs = mergeSongs(songs.filter((item) => item.builtin), customSongs);
  service = service.filter((item) => item.songId !== editingId);
  saveService();
  editingId = null;
  els.songTitle.value = "";
  els.songBody.value = "";
  els.songStatus.textContent = "Custom song deleted.";
  renderSongs();
  loadItem(0, 0);
}

function showTab(name) {
  document.querySelectorAll(".tabs button").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.tab === name);
  });
  document.querySelector("#tab-songs").hidden = name !== "songs";
  document.querySelector("#tab-hymns").hidden = name !== "hymns";
  document.querySelector("#tab-bible").hidden = name !== "bible";
  document.querySelector("#tab-media").hidden = name !== "media";
  document.querySelector("#tab-edit").hidden = name !== "edit";
}

async function start() {
  const [bibleResponse, songResponse] = await Promise.all([
    fetch("data/bible.json"),
    fetch("data/songs.json"),
  ]);
  bible = await bibleResponse.json();
  const songData = await songResponse.json();
  songs = mergeSongs(songData.songs || [], customSongs);
  renderSongs();
  renderBooks();
  renderPendingMedia();
  if (service.length) {
    currentItem = 0;
    liveSlides = slidesForItem(service[0]);
    currentSlide = firstLyricIndex(liveSlides);
  }
  renderService();
  setMode("logo");
}

document.querySelector("#open-projector").addEventListener("click", () => {
  const touchLayout = window.matchMedia("(max-width: 1100px)").matches;
  if (touchLayout) {
    window.open("present.html", "_blank");
    return;
  }
  window.open("present.html", "lw-projector", "popup=yes,width=1280,height=720");
});
document.querySelector("#show-logo").addEventListener("click", () => setMode("logo"));
document.querySelector("#show-blank").addEventListener("click", () => setMode("blank"));
document.querySelector("#show-black").addEventListener("click", () => setMode("black"));
document.querySelector("#show-live").addEventListener("click", () => {
  if (!liveSlides.length) {
    loadItem(currentItem, currentSlide);
  } else {
    setMode("live");
  }
});
document.querySelector("#prev-slide").addEventListener("click", () => step(-1));
document.querySelector("#next-slide").addEventListener("click", () => step(1));
document.querySelector("#clear-service").addEventListener("click", () => {
  service = [];
  saveService();
  loadItem(0, 0);
});
document.querySelector("#add-passage").addEventListener("click", () => addPassage(els.bibleRef.value));
document.querySelector("#preview-passage").addEventListener("click", () => {
  const passage = passageSlides(bible, els.bibleRef.value);
  els.bibleStatus.textContent = passage
    ? `${passage.label.tongan} · ${passage.slides.length} slides`
    : "That reference was not found.";
});
document.querySelector("#save-song").addEventListener("click", saveSong);
document.querySelector("#delete-song").addEventListener("click", deleteSong);
if (els.mediaInput) {
  els.mediaInput.setAttribute("accept", MEDIA_ACCEPT);
  els.mediaInput.addEventListener("change", async (event) => {
    await queueMediaFiles(event.target.files);
    event.target.value = "";
  });
}
if (els.mediaDrop) {
  els.mediaDrop.addEventListener("click", () => els.mediaInput?.click());
  els.mediaDrop.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      els.mediaInput?.click();
    }
  });
  ["dragenter", "dragover"].forEach((type) => {
    els.mediaDrop.addEventListener(type, (event) => {
      event.preventDefault();
      els.mediaDrop.classList.add("is-drag");
    });
  });
  ["dragleave", "drop"].forEach((type) => {
    els.mediaDrop.addEventListener(type, (event) => {
      event.preventDefault();
      els.mediaDrop.classList.remove("is-drag");
    });
  });
  els.mediaDrop.addEventListener("drop", (event) => {
    queueMediaFiles(event.dataTransfer?.files);
  });
}
els.addMedia?.addEventListener("click", addMediaToService);
document.addEventListener("paste", (event) => {
  if (document.querySelector("#tab-media")?.hidden) {
    return;
  }
  const files = [...(event.clipboardData?.files || [])];
  if (!files.length) {
    return;
  }
  event.preventDefault();
  queueMediaFiles(files);
});
els.songSearch.addEventListener("input", () => renderSongTab("songs"));
els.hymnSearch.addEventListener("input", () => renderSongTab("hymns"));
els.bibleRef.addEventListener("input", renderBooks);
els.bibleRef.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    addPassage(els.bibleRef.value);
  }
});

document.querySelectorAll(".tabs button").forEach((button) => {
  button.addEventListener("click", () => showTab(button.dataset.tab));
});

sync.onMessage((message) => {
  if (message?.type === "hello") {
    sync.publish(currentState());
  }
});

sync.onStatus((status) => {
  if (!els.phoneStatus) {
    return;
  }
  els.phoneStatus.textContent =
    status === "online"
      ? "Phones will follow this screen"
      : "Connecting phones…";
});

document.addEventListener("keydown", (event) => {
  if (event.target.matches("input, select, textarea")) {
    return;
  }
  if (event.key === "ArrowRight" || event.key === " ") {
    event.preventDefault();
    step(1);
  } else if (event.key === "ArrowLeft") {
    event.preventDefault();
    step(-1);
  } else if (event.key === "b" || event.key === "B") {
    setMode("blank");
  } else if (event.key === "l" || event.key === "L") {
    setMode("logo");
  } else if (event.key === "k" || event.key === "K") {
    setMode("black");
  }
});

start().catch((error) => {
  els.liveLabel.textContent = "Could not load the Bible or song library.";
  console.error(error);
});
