import {
  clampVerseRange,
  formatBookName,
  formatRef,
  passageSlides,
  parseRef,
  rangeFromEditedField,
  searchBooks,
  shouldCommitEditedField,
  verseCount,
} from "./bible.js";
import {
  deleteMediaSlides,
  getMediaSlides,
  loadCatalogJson,
  putMediaSlides,
} from "./cache.js";
import { filesToMediaSlides, MEDIA_ACCEPT, titleFromFilename } from "./media.js";
import {
  buildSongIndex,
  buildSongsFile,
  firstLyricLines,
  foldSearchText,
  isHymnRecord,
  isTonganHymn,
  loadCustomSongs,
  mergeSongs,
  parseSongBody,
  saveCustomSongs,
  searchSongIndex,
  slugify,
  songBodyFromSections,
  songSlides,
} from "./songs.js";
import { createSync, IDLE_STATE } from "./sync.js";

const SERVICE_KEY = "lw-presentation-service";
const CATALOG_EDIT_URL =
  location.hostname === "localhost" || location.hostname === "127.0.0.1"
    ? `${location.protocol}//${location.hostname}:8081/songs/edit.html`
    : "https://jtuakalau12.github.io/lw-data/songs/edit.html";
const CATALOG_URLS = [
  "https://jtuakalau12.github.io/lw-data/songs/lyrics.json",
  "https://raw.githubusercontent.com/jtuakalau12/lw-data/main/songs/lyrics.json",
];
const SONG_WINDOW = 40;
const SONG_ROW_PX = 74;
const DEFAULT_SERVICE = [
  { id: "item-doxology", type: "song", songId: "doxology" },
  { id: "item-grace", type: "song", songId: "amazing-grace" },
  { id: "item-john", type: "bible", ref: "John 3:16" },
];
const sync = createSync("operator");

const els = {
  serviceList: document.querySelector("#service-list"),
  serviceSongSearch: document.querySelector("#service-song-search"),
  serviceSongResults: document.querySelector("#service-song-results"),
  serviceVerses: document.querySelector("#service-verses"),
  serviceVerseLabel: document.querySelector("#service-verse-label"),
  serviceVerseDeck: document.querySelector("#service-verse-deck"),
  songList: document.querySelector("#song-list"),
  songSearch: document.querySelector("#song-search"),
  songCount: document.querySelector("#song-count"),
  hymnList: document.querySelector("#hymn-list"),
  hymnSearch: document.querySelector("#hymn-search"),
  hymnCount: document.querySelector("#hymn-count"),
  bookList: document.querySelector("#book-list"),
  bookLabel: document.querySelector("#book-label"),
  bibleRef: document.querySelector("#bible-ref"),
  bibleStatus: document.querySelector("#bible-status"),
  bibleBookHeading: document.querySelector("#bible-book-heading"),
  bibleRange: document.querySelector("#bible-range"),
  bibleFrom: document.querySelector("#bible-from"),
  bibleTo: document.querySelector("#bible-to"),
  chapterLabel: document.querySelector("#chapter-label"),
  chapterList: document.querySelector("#chapter-list"),
  verseLabel: document.querySelector("#verse-label"),
  verseList: document.querySelector("#verse-list"),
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
  editSongSearch: document.querySelector("#edit-song-search"),
  editSongResults: document.querySelector("#edit-song-results"),
  newSong: document.querySelector("#new-song"),
  openCatalogEditor: document.querySelector("#open-catalog-editor"),
  catalogEditPanel: document.querySelector("#catalog-edit-panel"),
  catalogEditStatus: document.querySelector("#catalog-edit-status"),
  localEditPanel: document.querySelector("#local-edit-panel"),
  deleteSong: document.querySelector("#delete-song"),
  mediaTitle: document.querySelector("#media-title"),
  mediaDrop: document.querySelector("#media-drop"),
  mediaInput: document.querySelector("#media-input"),
  mediaThumbs: document.querySelector("#media-thumbs"),
  mediaStatus: document.querySelector("#media-status"),
  addMedia: document.querySelector("#add-media"),
  orderCount: document.querySelector("#order-count"),
};

let bible = null;
let songs = [];
let songIndex = [];
let builtinSongs = [];
let snapshotSongs = [];
let liveCatalog = null;
let customSongs = loadCustomSongs();
let service = [];
let persistChain = Promise.resolve();
const songTabState = {
  songs: { hits: [], bound: false },
  hymns: { hits: [], bound: false },
};
let currentItem = 0;
let currentSlide = 0;
let liveSlides = [];
let mode = "logo";
let editingId = null;
let pendingMedia = [];
const biblePick = {
  book: null,
  chapter: 1,
  start: 1,
  end: 1,
  anchor: 1,
  rangeArmed: false,
};
let verseGesture = null;

function loadServiceMeta() {
  try {
    const raw = localStorage.getItem(SERVICE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (Array.isArray(parsed) && parsed.length) {
      return parsed;
    }
  } catch {
    /* use default */
  }
  return DEFAULT_SERVICE.map((item) => ({ ...item }));
}

function slimServiceItem(item) {
  if (!isMediaItem(item)) {
    return item;
  }
  return {
    id: item.id,
    type: item.type,
    kind: item.kind,
    title: item.title,
    slides: (item.slides || []).map((slide) => ({ name: slide.name })),
  };
}

async function hydrateService() {
  const items = loadServiceMeta();
  const next = [];
  for (const item of items) {
    if (!isMediaItem(item)) {
      next.push(item);
      continue;
    }
    const stored = await getMediaSlides(item.id);
    const slides = stored?.length
      ? stored
      : (item.slides || []).filter((slide) => slide?.image || slide?.src);
    next.push({ ...item, slides });
  }
  return next;
}

async function persistService() {
  try {
    localStorage.setItem(SERVICE_KEY, JSON.stringify(service.map(slimServiceItem)));
  } catch {
    /* quota: media lives in IndexedDB */
  }
  await Promise.all(
    service.filter(isMediaItem).map((item) => putMediaSlides(item.id, item.slides || []))
  );
}

function saveService() {
  persistChain = persistChain.then(persistService).catch((error) => {
    console.error(error);
  });
  return persistChain;
}

function songById(id) {
  return songs.find((song) => song.id === id) || null;
}

function isMediaItem(item) {
  return Boolean(
    item &&
      (item.type === "media" ||
        item.type === "image" ||
        item.type === "pptx" ||
        item.type === "powerpoint" ||
        item.type === "keynote" ||
        item.type === "key")
  );
}

function mediaKindLabel(item) {
  const kind = String(item?.kind || item?.type || "").toLowerCase();
  if (kind === "pptx" || kind === "powerpoint") {
    return "PowerPoint";
  }
  if (kind === "keynote" || kind === "key") {
    return "Keynote";
  }
  if (kind === "image" || kind === "media") {
    return "Image";
  }
  return "Media";
}

function mediaSlides(item) {
  const raw =
    Array.isArray(item.slides) && item.slides.length
      ? item.slides
      : item.src || item.image
        ? [{ image: item.src || item.image, name: item.title || "Image" }]
        : [];
  return raw
    .filter((slide) => slide?.image || slide?.src)
    .map((slide, index) => ({
      kind: slide.kind || item.kind || "image",
      kicker: item.title || mediaKindLabel(item),
      title: slide.title || "",
      lines: slide.lines || [],
      footer: slide.footer || "",
      image: slide.image || slide.src || "",
      name: slide.name || `Image ${index + 1}`,
    }));
}

function slidesForItem(item) {
  if (!item) {
    return [];
  }
  if (item.type === "song") {
    const song = songById(item.songId);
    return song ? songSlides(song) : [];
  }
  if (isMediaItem(item)) {
    return mediaSlides(item);
  }
  const passage = bible ? passageSlides(bible, item.ref) : null;
  return passage ? passage.slides : [];
}

function itemLabel(item) {
  if (item.type === "song") {
    return songById(item.songId)?.title || "Missing song";
  }
  if (isMediaItem(item)) {
    return item.title || mediaKindLabel(item);
  }
  const passage = bible ? passageSlides(bible, item.ref) : null;
  return passage ? passage.label.bilingual || passage.label.tongan : item.ref;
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
    image: slide.image || slide.src || "",
    hasImage: Boolean(slide.image || slide.src),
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

function slidePreviewText(slide) {
  const previewLines = (slide.lines || [])
    .map((line) => String(line).trim())
    .filter(Boolean);
  return previewLines.join("\n") || slideSummary(slide);
}

function selectSlide(index, { live = mode === "live" } = {}) {
  if (!liveSlides.length) {
    return;
  }
  currentSlide = Math.min(Math.max(index, 0), liveSlides.length - 1);
  if (live) {
    mode = "live";
  }
  renderService();
  publish();
}

function renderServiceVerses() {
  if (!els.serviceVerseDeck || !els.serviceVerseLabel) {
    return;
  }
  els.serviceVerseDeck.replaceChildren();
  const item = service[currentItem];
  if (!item || !liveSlides.length) {
    els.serviceVerseLabel.textContent = "Verses";
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = item
      ? "This item has no verses."
      : "Select a song in the service order to see its verses.";
    els.serviceVerseDeck.append(empty);
    return;
  }
  const song = item.type === "song" ? songById(item.songId) : null;
  const lyricCount = liveSlides.filter((slide) =>
    (slide.lines || []).some((line) => String(line).trim())
  ).length;
  els.serviceVerseLabel.textContent = song
    ? `${song.title} · ${lyricCount || liveSlides.length} verses`
    : `${itemLabel(item)} · ${liveSlides.length} slides`;
  let lyricNumber = 0;
  liveSlides.forEach((slide, index) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = `service-verse-card${index === currentSlide ? " is-active" : ""}`;
    card.dataset.slide = String(index);
    const kicker = document.createElement("small");
    const hasLyrics = (slide.lines || []).some((line) => String(line).trim());
    if (hasLyrics) {
      lyricNumber += 1;
    }
    kicker.textContent = slide.image
      ? slide.kicker || "Image"
      : hasLyrics
        ? `Verse ${lyricNumber}`
        : slide.title || slide.kicker || "Title";
    const body = document.createElement("span");
    body.textContent = slide.image ? slide.name || "Image" : slidePreviewText(slide);
    if (slide.image) {
      const thumb = document.createElement("img");
      thumb.className = "lyrics-thumb";
      thumb.src = slide.image;
      thumb.alt = "";
      card.append(thumb, kicker, body);
    } else {
      card.append(kicker, body);
    }
    card.addEventListener("click", () => {
      if (els.serviceVerseDeck?.dataset.flicked === "1") {
        return;
      }
      selectSlide(index);
    });
    els.serviceVerseDeck.append(card);
    if (index === currentSlide) {
      queueMicrotask(() => {
        els.serviceVerseDeck?.syncVerseScroll?.();
        card.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
      });
    }
  });
}

function renderServiceSongResults() {
  if (!els.serviceSongResults) {
    return;
  }
  const needle = els.serviceSongSearch?.value || "";
  els.serviceSongResults.replaceChildren();
  if (!foldSearchText(needle)) {
    return;
  }
  const hits = searchSongIndex(songIndex, needle).slice(0, 8);
  for (const hit of hits) {
    const song = hit.entry.song;
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = song.title;
    const small = document.createElement("small");
    small.textContent = songLibraryLabel(song);
    button.append(small);
    button.addEventListener("click", () => pickServiceSong(song.id));
    item.append(button);
    els.serviceSongResults.append(item);
  }
}

function pickServiceSong(songId) {
  const existing = service.findIndex((item) => item.type === "song" && item.songId === songId);
  if (els.serviceSongSearch) {
    els.serviceSongSearch.value = "";
  }
  renderServiceSongResults();
  if (existing >= 0) {
    selectItem(existing, 0);
    return;
  }
  addSong(songId);
  selectItem(service.length - 1, 0);
}

function bindServiceVerseFlick() {
  const deck = els.serviceVerseDeck;
  if (!deck || deck.dataset.flickBound) {
    return;
  }
  deck.dataset.flickBound = "1";
  let startX = 0;
  let startY = 0;
  let tracking = false;
  let scrollTimer = 0;
  let syncingScroll = false;
  deck.addEventListener(
    "pointerdown",
    (event) => {
      if (event.pointerType === "mouse" && event.button !== 0) {
        return;
      }
      tracking = true;
      deck.dataset.flicked = "0";
      startX = event.clientX;
      startY = event.clientY;
    },
    { passive: true }
  );
  deck.addEventListener(
    "pointerup",
    (event) => {
      if (!tracking) {
        return;
      }
      tracking = false;
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.2) {
        return;
      }
      deck.dataset.flicked = "1";
      selectSlide(currentSlide + (dx < 0 ? 1 : -1));
    },
    { passive: true }
  );
  deck.addEventListener("pointercancel", () => {
    tracking = false;
  });
  deck.addEventListener(
    "scroll",
    () => {
      if (syncingScroll) {
        return;
      }
      window.clearTimeout(scrollTimer);
      scrollTimer = window.setTimeout(() => {
        const cards = [...deck.querySelectorAll(".service-verse-card")];
        if (!cards.length) {
          return;
        }
        const top = deck.getBoundingClientRect().top;
        let best = 0;
        let bestDist = Infinity;
        cards.forEach((card, index) => {
          const dist = Math.abs(card.getBoundingClientRect().top - top);
          if (dist < bestDist) {
            bestDist = dist;
            best = index;
          }
        });
        if (best !== currentSlide) {
          selectSlide(best);
        }
      }, 90);
    },
    { passive: true }
  );
  deck.syncVerseScroll = () => {
    syncingScroll = true;
    window.setTimeout(() => {
      syncingScroll = false;
    }, 160);
  };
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
    button.className = `lyrics-slide${index === currentSlide ? " is-active" : ""}`;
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
      if (!liveSlides.length) {
        return;
      }
      currentSlide = index;
      mode = "live";
      showFlow("stage");
      renderService();
      publish();
    });
    li.append(button);
    els.lyricsList.append(li);
    if (index === currentSlide) {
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
  renderServiceVerses();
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
  const selected = service[currentItem];
  if (mode === "live") {
    els.liveLabel.textContent = `Live: ${itemLabel(selected || {})} · slide ${currentSlide + 1} of ${liveSlides.length}`;
  } else if (selected && liveSlides.length) {
    els.liveLabel.textContent = `Ready: ${itemLabel(selected)} · Show live to send to the projector`;
  } else if (mode === "logo") {
    els.liveLabel.textContent = "Projector is showing the logo";
  } else if (mode === "black") {
    els.liveLabel.textContent = "Projector is black";
  } else {
    els.liveLabel.textContent = "Projector is blank";
  }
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

function preferredSlideIndex(slides, slideIndex) {
  if (
    slideIndex === 0 &&
    slides[0] &&
    !(slides[0].lines || []).some((line) => String(line).trim())
  ) {
    return firstLyricIndex(slides);
  }
  return slideIndex;
}

function selectItem(index, slideIndex = 0) {
  if (!service.length) {
    liveSlides = [];
    currentItem = 0;
    currentSlide = 0;
    if (mode === "live") {
      mode = "logo";
    }
    renderService();
    publish();
    return;
  }
  currentItem = Math.min(Math.max(index, 0), service.length - 1);
  liveSlides = slidesForItem(service[currentItem]);
  const preferred = preferredSlideIndex(liveSlides, slideIndex);
  currentSlide = Math.min(Math.max(preferred, 0), Math.max(liveSlides.length - 1, 0));
  if (mode === "live" && !liveSlides.length) {
    mode = "logo";
  }
  renderService();
  publish();
}

function goLive(index = currentItem, slideIndex) {
  const nextSlide =
    typeof slideIndex === "number"
      ? slideIndex
      : currentItem === index
        ? currentSlide
        : 0;
  selectItem(index, nextSlide);
  if (!liveSlides.length) {
    mode = "logo";
    publish();
    return;
  }
  mode = "live";
  showFlow("stage");
  renderService();
  publish();
}

function loadItem(index, slideIndex = 0) {
  goLive(index, slideIndex);
}

function step(direction) {
  if (mode !== "live") {
    if (!liveSlides.length) {
      goLive(currentItem, 0);
      return;
    }
    if (direction >= 0) {
      currentSlide = firstLyricIndex(liveSlides);
    }
    mode = "live";
    showFlow("stage");
    renderService();
    publish();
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
  if (els.orderCount) {
    els.orderCount.textContent = service.length ? String(service.length) : "";
    els.orderCount.hidden = !service.length;
  }
  if (!service.length) {
    const empty = document.createElement("li");
    empty.className = "muted";
    empty.textContent =
      "Service order is empty. Pick songs, Tongan hymns, a Bible passage, or an image.";
    els.serviceList.append(empty);
    return;
  }
  service.forEach((item, index) => {
    const li = document.createElement("li");
    const selected = index === currentItem;
    const live = mode === "live" && selected;
    li.className = `service-item${selected ? " is-active" : ""}${live ? " is-live" : ""}`;
    const button = document.createElement("button");
    button.type = "button";
    const thumbSrc = isMediaItem(item)
      ? item.thumb ||
        item.src ||
        item.image ||
        item.slides?.[0]?.image ||
        item.slides?.[0]?.src ||
        ""
      : "";
    if (thumbSrc) {
      const thumb = document.createElement("img");
      thumb.className = "service-thumb";
      thumb.src = thumbSrc;
      thumb.alt = "";
      button.append(thumb);
    }
    const copy = document.createElement("span");
    copy.className = "service-copy";
    copy.append(document.createTextNode(itemLabel(item)));
    const small = document.createElement("small");
    small.textContent = itemKindLabel(item);
    copy.append(small);
    button.append(copy);
    button.addEventListener("click", () => {
      selectItem(index, 0);
    });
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
  const removingCurrent = index === currentItem;
  const removed = service[index];
  if (isMediaItem(removed)) {
    deleteMediaSlides(removed.id).catch(() => {});
  }
  service = service.filter((_, itemIndex) => itemIndex !== index);
  saveService();
  const nextIndex = Math.min(currentItem, Math.max(service.length - 1, 0));
  if (mode === "live" && (removingCurrent || service.length)) {
    if (service.length) {
      goLive(nextIndex, 0);
    } else {
      selectItem(0, 0);
    }
    return;
  }
  selectItem(nextIndex, 0);
}

function addSong(songId) {
  service.push({ id: `item-${Date.now()}`, type: "song", songId });
  saveService();
  if (mode === "live") {
    renderService();
    return;
  }
  selectItem(service.length - 1, 0);
}

function itemKindLabel(item) {
  if (item.type === "song") {
    return isTonganHymn(songById(item.songId)) ? "Himi" : "Song";
  }
  if (isMediaItem(item)) {
    const count = item.slides?.length || (item.src || item.image ? 1 : 0);
    const kind = mediaKindLabel(item);
    return count <= 1 ? kind : `${kind} · ${count} slides`;
  }
  return bible && passageSlides(bible, item.ref)
    ? passageSlides(bible, item.ref).label.english
    : item.ref;
}

function addPassage(ref) {
  if (!bible) {
    els.bibleStatus.textContent = "Loading Bible…";
    return;
  }
  const passage = passageSlides(bible, ref);
  if (!passage) {
    els.bibleStatus.textContent = "That reference was not found.";
    return;
  }
  els.bibleStatus.textContent = `${passage.label.bilingual} · ${passage.slides.length} slides`;
  service.push({ id: `item-${Date.now()}`, type: "bible", ref: passage.label.english });
  saveService();
  if (mode === "live") {
    renderService();
    return;
  }
  selectItem(service.length - 1, 0);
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
  const started = pendingMedia.length;
  const result = await filesToMediaSlides(files, {
    onSlide(slide, info) {
      pendingMedia.push(slide);
      renderPendingMedia();
      if (info?.total) {
        els.mediaStatus.textContent = `Reading ${info.done} of ${info.total}…`;
      }
    },
    onProgress(info) {
      if (info?.total) {
        els.mediaStatus.textContent = `Reading ${info.done} of ${info.total}…`;
      }
    },
  });
  if (pendingMedia.length === started) {
    pendingMedia = pendingMedia.concat(result.slides);
  }
  if (!els.mediaTitle.value.trim() && pendingMedia.length) {
    const firstName = files[0]?.name || pendingMedia[started]?.name;
    els.mediaTitle.value = titleFromFilename(firstName) || "Image";
  }
  renderPendingMedia();
  const addedCount = pendingMedia.length - started;
  if (!addedCount) {
    els.mediaStatus.textContent = result.warning || "No images found.";
    return;
  }
  const added = addedCount === 1 ? "1 slide ready." : `${addedCount} slides ready.`;
  els.mediaStatus.textContent = result.warning ? `${added} ${result.warning}` : added;
}

function addMediaToService() {
  if (!pendingMedia.length) {
    if (els.mediaStatus) {
      els.mediaStatus.textContent = "Drop a PNG, JPG, WEBP, PowerPoint, or Keynote file first.";
    }
    return;
  }
  const title =
    els.mediaTitle.value.trim() || titleFromFilename(pendingMedia[0].name) || "Image";
  const sources = new Set(pendingMedia.map((slide) => slide.source).filter(Boolean));
  const kind = sources.size === 1 ? [...sources][0] : "image";
  const item = {
    id: `item-${Date.now()}`,
    type: "media",
    kind,
    title,
    slides: pendingMedia.map((slide) => ({ name: slide.name, image: slide.image })),
  };
  service.push(item);
  saveService().catch(() => {
    service = service.filter((row) => row.id !== item.id);
    els.mediaStatus.textContent =
      "This browser is out of space. Remove an image from the service order, or export a smaller PNG or JPG.";
    renderService();
  });
  const count = item.slides.length;
  pendingMedia = [];
  renderPendingMedia();
  els.mediaStatus.textContent = `Added ${title} · ${count} slide${count === 1 ? "" : "s"}`;
  if (mode === "live") {
    renderService();
    return;
  }
  selectItem(service.length - 1, 0);
}

function songsForTabIndex(tab) {
  return songIndex.filter((entry) =>
    tab === "hymns" ? isTonganHymn(entry.song) : !isTonganHymn(entry.song)
  );
}

function renderSongs() {
  renderSongTab("songs");
  renderSongTab("hymns");
}

function songRow(hit) {
  const song = hit.entry.song;
  const li = document.createElement("li");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "song-item";
  button.textContent = song.title;
  const small = document.createElement("small");
  small.textContent = songLibraryLabel(song);
  const preview = document.createElement("span");
  preview.className = "lyric-preview";
  const firstLines = firstLyricLines(song);
  preview.textContent = hit.hit || firstLines.join(" · ");
  button.append(small);
  if (hit.hit || firstLines.length) {
    button.append(preview);
  }
  button.addEventListener("click", () => addSong(song.id));
  button.addEventListener("dblclick", () => fillEditor(song));
  li.append(button);
  return li;
}

function spacer(height) {
  const li = document.createElement("li");
  li.className = "song-spacer";
  li.style.height = `${Math.max(0, height)}px`;
  return li;
}

function songRowPitch(list) {
  const item = list.querySelector(".song-item");
  if (!item) {
    return SONG_ROW_PX;
  }
  const gap = Number.parseFloat(getComputedStyle(list).rowGap || getComputedStyle(list).gap) || 0;
  return item.getBoundingClientRect().height + gap;
}

function paintSongWindow(tab) {
  const isHymns = tab === "hymns";
  const list = isHymns ? els.hymnList : els.songList;
  const state = songTabState[tab];
  if (!list || !state) {
    return;
  }
  const hits = state.hits;
  const pitch = songRowPitch(list);
  const start = Math.max(0, Math.floor(list.scrollTop / pitch) - 4);
  const end = Math.min(hits.length, start + SONG_WINDOW);
  list.replaceChildren();
  const top = start * pitch;
  const bottom = (hits.length - end) * pitch;
  if (top) {
    list.append(spacer(top));
  }
  for (let index = start; index < end; index += 1) {
    list.append(songRow(hits[index]));
  }
  if (bottom) {
    list.append(spacer(bottom));
  }
}

function bindSongListScroll(tab) {
  const isHymns = tab === "hymns";
  const list = isHymns ? els.hymnList : els.songList;
  const state = songTabState[tab];
  if (!list || !state || state.bound) {
    return;
  }
  state.bound = true;
  let frame = 0;
  list.addEventListener(
    "scroll",
    () => {
      if (frame) {
        return;
      }
      frame = requestAnimationFrame(() => {
        frame = 0;
        paintSongWindow(tab);
      });
    },
    { passive: true }
  );
}

function renderSongTab(tab, { resetScroll = false } = {}) {
  const isHymns = tab === "hymns";
  const input = isHymns ? els.hymnSearch : els.songSearch;
  const list = isHymns ? els.hymnList : els.songList;
  const count = isHymns ? els.hymnCount : els.songCount;
  if (!input || !list) {
    return;
  }
  const needle = input.value;
  const pool = songsForTabIndex(tab);
  const hits = searchSongIndex(pool, needle);
  songTabState[tab].hits = hits;
  if (count) {
    if (foldSearchText(needle)) {
      const noun = isHymns
        ? hits.length === 1
          ? "hymn"
          : "hymns"
        : hits.length === 1
          ? "song"
          : "songs";
      count.textContent = `${hits.length} matching ${noun}`;
    } else {
      count.textContent = isHymns
        ? `${pool.length} Tongan hymns`
        : `${pool.length} songs`;
    }
  }
  bindSongListScroll(tab);
  if (resetScroll) {
    list.scrollTop = 0;
  }
  paintSongWindow(tab);
}

function selectedPassage() {
  if (!biblePick.book) {
    return bible ? passageSlides(bible, els.bibleRef.value) : null;
  }
  const labels = formatRef(
    biblePick.book,
    biblePick.chapter,
    biblePick.start,
    biblePick.end
  );
  return passageSlides(bible, labels.english);
}

function syncBibleRef() {
  if (!biblePick.book || !els.bibleRef) {
    return;
  }
  const labels = formatRef(
    biblePick.book,
    biblePick.chapter,
    biblePick.start,
    biblePick.end
  );
  if (els.bibleRef.value !== labels.english) {
    els.bibleRef.value = labels.english;
  }
}

function bibleStatusText() {
  const passage = selectedPassage();
  if (!passage) {
    return biblePick.rangeArmed
      ? "Tap the last verse to finish the range."
      : "";
  }
  const verseText =
    passage.parsed.start === passage.parsed.end
      ? "1 verse"
      : `${passage.parsed.end - passage.parsed.start + 1} verses`;
  if (biblePick.rangeArmed) {
    return `Range starts at ${passage.parsed.start}. Tap the last verse.`;
  }
  return `${passage.label.bilingual} · ${verseText} · ${passage.slides.length} slides`;
}

function setBibleRange(start, end, anchor = start, options = {}) {
  if (!biblePick.book) {
    return;
  }
  const count = verseCount(biblePick.book, biblePick.chapter);
  const range = clampVerseRange(start, end, count);
  biblePick.start = range.start;
  biblePick.end = range.end;
  biblePick.anchor = Math.min(Math.max(1, Number(anchor) || range.start), count);
  if (!options.keepArmed) {
    biblePick.rangeArmed = false;
  }
  syncBibleRef();
  if (options.rebuild) {
    renderBiblePicker();
    return;
  }
  updateVerseSelection();
  if (els.bibleStatus) {
    els.bibleStatus.textContent = bibleStatusText();
  }
}

function updateVerseSelection() {
  if (!els.verseList) {
    return;
  }
  els.verseList.querySelectorAll("[data-verse]").forEach((button) => {
    const verse = Number(button.dataset.verse);
    const inRange = verse >= biblePick.start && verse <= biblePick.end;
    button.classList.toggle("is-in-range", inRange);
    button.classList.toggle(
      "is-active",
      verse === biblePick.start || verse === biblePick.end
    );
    button.classList.toggle(
      "is-armed",
      biblePick.rangeArmed && verse === biblePick.anchor
    );
    button.setAttribute("aria-pressed", inRange ? "true" : "false");
  });
  if (els.bibleFrom && document.activeElement !== els.bibleFrom) {
    els.bibleFrom.value = String(biblePick.start);
  }
  if (els.bibleTo && document.activeElement !== els.bibleTo) {
    els.bibleTo.value = String(biblePick.end);
  }
}

function verseFromPoint(clientX, clientY) {
  const node = document.elementFromPoint(clientX, clientY);
  const button = node?.closest?.("[data-verse]");
  return button ? Number(button.dataset.verse) : 0;
}

function bindVerseChip(button, verse) {
  button.addEventListener("pointerdown", (event) => {
    if (event.button) {
      return;
    }
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    verseGesture = {
      pointerId: event.pointerId,
      start: verse,
      dragging: false,
      longPress: false,
      shift: event.shiftKey,
      meta: event.metaKey || event.ctrlKey,
      longTimer: setTimeout(() => {
        if (!verseGesture || verseGesture.pointerId !== event.pointerId) {
          return;
        }
        verseGesture.longPress = true;
        biblePick.anchor = verse;
        biblePick.rangeArmed = true;
        setBibleRange(verse, verse, verse, { keepArmed: true });
        if (els.bibleStatus) {
          els.bibleStatus.textContent = "Tap the last verse to finish the range.";
        }
      }, 450),
    };
  });
  button.addEventListener("pointermove", (event) => {
    if (!verseGesture || verseGesture.pointerId !== event.pointerId) {
      return;
    }
    const next = verseFromPoint(event.clientX, event.clientY);
    if (!next || next === verseGesture.start) {
      return;
    }
    verseGesture.dragging = true;
    clearTimeout(verseGesture.longTimer);
    setBibleRange(verseGesture.start, next, verseGesture.start);
  });
  const finishGesture = (event) => {
    if (!verseGesture || verseGesture.pointerId !== event.pointerId) {
      return;
    }
    clearTimeout(verseGesture.longTimer);
    const next = verseFromPoint(event.clientX, event.clientY) || verseGesture.start;
    const gesture = verseGesture;
    verseGesture = null;
    if (gesture.dragging) {
      setBibleRange(gesture.start, next, gesture.start);
      return;
    }
    if (gesture.longPress) {
      return;
    }
    if (gesture.shift || biblePick.rangeArmed) {
      setBibleRange(biblePick.anchor || biblePick.start, next, biblePick.anchor);
      return;
    }
    if (gesture.meta) {
      setBibleRange(
        Math.min(biblePick.start, next),
        Math.max(biblePick.end, next),
        biblePick.anchor
      );
      return;
    }
    setBibleRange(next, next, next);
  };
  button.addEventListener("pointerup", finishGesture);
  button.addEventListener("pointercancel", (event) => {
    if (!verseGesture || verseGesture.pointerId !== event.pointerId) {
      return;
    }
    clearTimeout(verseGesture.longTimer);
    verseGesture = null;
    biblePick.rangeArmed = false;
    updateVerseSelection();
  });
}

function renderChapters() {
  if (!els.chapterList || !els.chapterLabel) {
    return;
  }
  els.chapterList.replaceChildren();
  const book = biblePick.book;
  if (!book) {
    els.chapterList.hidden = true;
    els.chapterLabel.hidden = true;
    return;
  }
  els.chapterList.hidden = false;
  els.chapterLabel.hidden = false;
  els.chapterLabel.textContent = `Chapters · ${book.chapters.length}`;
  book.chapters.forEach((_, index) => {
    const chapter = index + 1;
    const button = document.createElement("button");
    button.type = "button";
    button.className = `bible-chip${chapter === biblePick.chapter ? " is-active" : ""}`;
    button.textContent = String(chapter);
    button.setAttribute("aria-pressed", chapter === biblePick.chapter ? "true" : "false");
    button.addEventListener("click", () => {
      biblePick.chapter = chapter;
      biblePick.rangeArmed = false;
      setBibleRange(1, 1, 1, { rebuild: true });
    });
    els.chapterList.append(button);
  });
}

function renderVerses() {
  if (!els.verseList || !els.verseLabel) {
    return;
  }
  els.verseList.replaceChildren();
  const book = biblePick.book;
  const count = book ? verseCount(book, biblePick.chapter) : 0;
  if (!book || !count) {
    els.verseList.hidden = true;
    els.verseLabel.hidden = true;
    return;
  }
  els.verseList.hidden = false;
  els.verseLabel.hidden = false;
  els.verseLabel.textContent = `Verses · ${formatBookName(book)} ${biblePick.chapter}`;
  for (let verse = 1; verse <= count; verse += 1) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.verse = String(verse);
    button.textContent = String(verse);
    button.className = "bible-chip";
    bindVerseChip(button, verse);
    els.verseList.append(button);
  }
  updateVerseSelection();
}

function renderBooks() {
  if (!els.bookList) {
    return;
  }
  els.bookList.replaceChildren();
  const matches = bible ? searchBooks(bible, els.bibleRef.value) : [];
  if (els.bookLabel) {
    els.bookLabel.textContent = matches.length === (bible?.books.length || 0)
      ? "Books"
      : `${matches.length} matching books`;
  }
  let lastTestament = null;
  matches.forEach((book) => {
    if (matches.length > 10 && book.testament !== lastTestament) {
      lastTestament = book.testament;
      const heading = document.createElement("li");
      heading.className = "bible-testament";
      heading.textContent =
        book.testament === "nt" ? "New Testament" : "Old Testament";
      els.bookList.append(heading);
    }
    const li = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = `book-item${
      biblePick.book?.id === book.id ? " is-active" : ""
    }`;
    button.textContent = formatBookName(book);
    const small = document.createElement("small");
    small.textContent = `${book.chapters.length} chapters`;
    button.append(small);
    button.addEventListener("click", () => {
      biblePick.book = book;
      biblePick.chapter = 1;
      biblePick.rangeArmed = false;
      setBibleRange(1, 1, 1, { rebuild: true });
      els.bibleBookHeading?.scrollIntoView({ block: "nearest" });
    });
    li.append(button);
    els.bookList.append(li);
  });
}

function renderBiblePicker() {
  const book = biblePick.book;
  if (els.bibleBookHeading) {
    els.bibleBookHeading.hidden = !book;
    els.bibleBookHeading.textContent = book ? formatBookName(book) : "";
  }
  if (els.bibleRange) {
    els.bibleRange.hidden = !book;
  }
  if (els.bibleFrom && book) {
    const count = verseCount(book, biblePick.chapter);
    els.bibleFrom.max = String(count);
    els.bibleFrom.value = String(biblePick.start);
  }
  if (els.bibleTo && book) {
    const count = verseCount(book, biblePick.chapter);
    els.bibleTo.max = String(count);
    els.bibleTo.value = String(biblePick.end);
  }
  renderChapters();
  renderVerses();
  renderBooks();
  if (els.bibleStatus) {
    els.bibleStatus.textContent = bibleStatusText();
  }
}

function applyBibleRefInput() {
  const parsed = bible ? parseRef(bible, els.bibleRef.value) : null;
  if (parsed) {
    biblePick.book = parsed.book;
    biblePick.chapter = parsed.chapter;
    biblePick.start = parsed.start;
    biblePick.end = parsed.end;
    biblePick.anchor = parsed.start;
    biblePick.rangeArmed = false;
  }
  renderBiblePicker();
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

function builtinSong(id) {
  return builtinSongs.find((song) => song.id === id) || null;
}

function customSong(id) {
  return customSongs.find((song) => song.id === id) || null;
}

function catalogFolder(song) {
  if (!song?.folder || song.folder === "Hymns") {
    return "";
  }
  return song.folder === "HIMI" ? "zHIMI" : song.folder;
}

function catalogEditUrl(song) {
  const url = new URL(CATALOG_EDIT_URL);
  if (!song) {
    return url.href;
  }
  const folder = catalogFolder(song);
  if (folder) {
    url.searchParams.set("folder", folder);
  }
  if (song.title) {
    url.searchParams.set("song", song.title);
  }
  return url.href;
}

function isCatalogSong(song) {
  return Boolean(song && !isHymnRecord(song) && song.folder !== "Hymns");
}

function openCatalogEditor(song) {
  const href = catalogEditUrl(song);
  window.open(href, "lw-data-edit");
  if (els.catalogEditStatus) {
    els.catalogEditStatus.textContent = song
      ? `Opened ${song.title} in lw-data.`
      : "Opened the lw-data song editor.";
  }
  showFlow("library");
  showTab("edit");
}

function keepLocalSong(song) {
  const builtin = builtinSong(song.id);
  return !builtin || isHymnRecord(builtin);
}

function dropCatalogOverrides() {
  const kept = customSongs.filter(keepLocalSong);
  if (kept.length !== customSongs.length) {
    customSongs = kept;
    saveCustomSongs(customSongs);
  }
}

function refreshSongs() {
  songs = mergeSongs(builtinSongs, customSongs);
  songIndex = buildSongIndex(songs);
}

function editorBody(song) {
  if (song.sections?.length) {
    return songBodyFromSections(song.sections);
  }
  return (song.slides || []).join("\n\n");
}

function syncDeleteButton() {
  if (!els.deleteSong) {
    return;
  }
  const saved = editingId ? customSong(editingId) : null;
  const catalog = editingId ? builtinSong(editingId) : null;
  if (saved && catalog) {
    els.deleteSong.textContent = "Restore original";
    els.deleteSong.disabled = false;
    return;
  }
  if (saved) {
    els.deleteSong.textContent = "Delete song";
    els.deleteSong.disabled = false;
    return;
  }
  els.deleteSong.textContent = catalog ? "Restore original" : "Delete song";
  els.deleteSong.disabled = true;
}

function showLocalEditor(show) {
  if (els.localEditPanel) {
    els.localEditPanel.hidden = !show;
  }
  if (els.catalogEditPanel) {
    els.catalogEditPanel.hidden = show;
  }
}

function clearEditor() {
  editingId = null;
  if (els.songTitle) {
    els.songTitle.value = "";
  }
  if (els.songLanguage) {
    els.songLanguage.value = "en";
  }
  if (els.songBody) {
    els.songBody.value = "";
  }
  if (els.songStatus) {
    els.songStatus.textContent = "New song.";
  }
  showLocalEditor(false);
  syncDeleteButton();
}

function fillEditor(song) {
  if (isCatalogSong(song) || !song) {
    openCatalogEditor(song);
    return;
  }
  editingId = song.id;
  els.songTitle.value = song.title;
  els.songLanguage.value = song.language || "en";
  els.songBody.value = editorBody(song);
  els.songStatus.textContent =
    customSong(song.id) && !builtinSong(song.id)
      ? "Editing a custom song."
      : "Editing a hymn. Save keeps the change in this browser.";
  showLocalEditor(true);
  syncDeleteButton();
  showFlow("library");
  showTab("edit");
}

function renderEditSongResults() {
  if (!els.editSongResults) {
    return;
  }
  const needle = els.editSongSearch?.value || "";
  els.editSongResults.replaceChildren();
  if (!foldSearchText(needle)) {
    return;
  }
  const hits = searchSongIndex(songIndex, needle).slice(0, 8);
  for (const hit of hits) {
    const song = hit.entry.song;
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = song.title;
    const small = document.createElement("small");
    small.textContent = songLibraryLabel(song);
    button.append(small);
    button.addEventListener("click", () => {
      if (isCatalogSong(song)) {
        openCatalogEditor(song);
        return;
      }
      fillEditor(song);
    });
    item.append(button);
    els.editSongResults.append(item);
  }
}

function uniqueSongId(title) {
  const taken = new Set([...builtinSongs, ...customSongs].map((song) => song.id));
  const base = slugify(title);
  let id = base;
  let n = 2;
  while (taken.has(id)) {
    id = `${base}-${n++}`;
  }
  return id;
}

function saveSong() {
  const title = els.songTitle.value.trim();
  const sections = parseSongBody(els.songBody.value);
  if (!title || !sections.length) {
    els.songStatus.textContent = "Add a title and at least one lyric line.";
    return;
  }
  const existing = editingId ? songs.find((song) => song.id === editingId) : null;
  const id = editingId || uniqueSongId(title);
  const song = {
    id,
    title,
    language: els.songLanguage.value,
    folder: existing?.folder || "Hymns",
    copyright: existing?.copyright || "Church song",
    sections,
  };
  customSongs = [...customSongs.filter((item) => item.id !== id), song];
  saveCustomSongs(customSongs);
  refreshSongs();
  editingId = id;
  els.songStatus.textContent = `Saved ${title}.`;
  syncDeleteButton();
  renderSongs();
  renderEditSongResults();
  selectItem(currentItem, currentSlide);
}

function deleteSong() {
  if (!editingId || !customSong(editingId)) {
    els.songStatus.textContent = builtinSong(editingId)
      ? "This catalog song has no saved changes."
      : "Choose a saved song to delete.";
    return;
  }
  const catalog = builtinSong(editingId);
  customSongs = customSongs.filter((song) => song.id !== editingId);
  saveCustomSongs(customSongs);
  refreshSongs();
  if (catalog) {
    const restored = songs.find((song) => song.id === editingId);
    if (restored) {
      fillEditor(restored);
    }
    els.songStatus.textContent = "Restored the original song.";
  } else {
    service = service.filter((item) => item.songId !== editingId);
    saveService();
    clearEditor();
    els.songStatus.textContent = "Custom song deleted.";
    selectItem(0, 0);
  }
  renderSongs();
  renderEditSongResults();
  selectItem(currentItem, 0);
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
  if (name === "songs" || name === "hymns") {
    requestAnimationFrame(() => paintSongWindow(name));
  }
  if (name === "edit") {
    renderEditSongResults();
    syncDeleteButton();
  }
  if (name === "bible" && !bible && els.bibleStatus && !els.bibleStatus.textContent) {
    els.bibleStatus.textContent = "Loading Bible…";
  }
}

function showFlow(name) {
  const flow = name === "service" || name === "stage" ? name : "library";
  document.body.dataset.flow = flow;
  document.querySelectorAll(".flow-nav button").forEach((button) => {
    const active = button.dataset.flow === flow;
    button.classList.toggle("is-active", active);
    if (active) {
      button.setAttribute("aria-current", "step");
    } else {
      button.removeAttribute("aria-current");
    }
  });
}

function applySnapshot(songData) {
  snapshotSongs = songData?.songs || [];
  if (liveCatalog) {
    applySongs(buildSongsFile(snapshotSongs, liveCatalog));
    return;
  }
  applySongs(songData);
}

function applySongs(songData) {
  builtinSongs = songData?.songs || [];
  dropCatalogOverrides();
  refreshSongs();
  renderSongs();
  const item = service[currentItem];
  if (item?.type === "song") {
    liveSlides = slidesForItem(item);
    currentSlide = firstLyricIndex(liveSlides);
  }
  renderService();
  publish();
}

async function loadLiveCatalog() {
  for (const url of CATALOG_URLS) {
    try {
      const catalog = await loadCatalogJson(url, {
        key: `taog-catalog:${url}`,
        onUpdate: (data) => {
          liveCatalog = data;
          applySongs(buildSongsFile(snapshotSongs, data));
        },
      });
      liveCatalog = catalog;
      applySongs(buildSongsFile(snapshotSongs, catalog));
      return;
    } catch (error) {
      console.error(error);
    }
  }
}

function applyBible(data) {
  bible = data;
  renderBiblePicker();
  const item = service[currentItem];
  if (item?.type === "bible") {
    liveSlides = slidesForItem(item);
    currentSlide = firstLyricIndex(liveSlides);
  }
  renderService();
}

async function start() {
  if (els.openCatalogEditor) {
    els.openCatalogEditor.href = CATALOG_EDIT_URL;
  }
  if (els.songCount) {
    els.songCount.textContent = "Loading songs…";
  }
  renderPendingMedia();
  service = await hydrateService();
  if (service.length) {
    currentItem = 0;
    liveSlides = slidesForItem(service[0]);
    currentSlide = firstLyricIndex(liveSlides);
  }
  renderService();
  setMode("logo");
  const songData = await loadCatalogJson("data/songs.json", {
    key: "songs",
    onUpdate: applySnapshot,
  });
  applySnapshot(songData);
  loadLiveCatalog().catch((error) => {
    console.error(error);
  });
  loadCatalogJson("data/bible.json", {
    key: "bible",
    onUpdate: applyBible,
  })
    .then(applyBible)
    .catch((error) => {
      if (els.bibleStatus) {
        els.bibleStatus.textContent = "Could not load the Bible.";
      }
      console.error(error);
    });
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
function sendLive() {
  if (!liveSlides.length) {
    goLive(currentItem, 0);
    return;
  }
  mode = "live";
  showFlow("stage");
  renderService();
  publish();
}
document.querySelector("#show-live").addEventListener("click", sendLive);
document.querySelector("#send-live").addEventListener("click", sendLive);
document.querySelector("#prev-slide").addEventListener("click", () => step(-1));
document.querySelector("#next-slide").addEventListener("click", () => step(1));
document.querySelector("#clear-service").addEventListener("click", () => {
  const mediaIds = service.filter(isMediaItem).map((item) => item.id);
  service = [];
  saveService();
  mediaIds.forEach((id) => deleteMediaSlides(id).catch(() => {}));
  selectItem(0, 0);
});
document.querySelector("#add-passage").addEventListener("click", () =>
  addPassage(els.bibleRef.value)
);
document.querySelector("#preview-passage").addEventListener("click", () => {
  const passage = selectedPassage();
  els.bibleStatus.textContent = passage
    ? `${passage.label.bilingual} · ${passage.slides.length} slides`
    : "That reference was not found.";
});
document.querySelector("#save-song")?.addEventListener("click", saveSong);
document.querySelector("#delete-song")?.addEventListener("click", deleteSong);
els.newSong?.addEventListener("click", () => {
  if (els.editSongSearch) {
    els.editSongSearch.value = "";
  }
  renderEditSongResults();
  openCatalogEditor(null);
});
els.openCatalogEditor?.addEventListener("click", (event) => {
  event.preventDefault();
  openCatalogEditor(null);
});
els.editSongSearch?.addEventListener("input", renderEditSongResults);
els.serviceSongSearch?.addEventListener("input", renderServiceSongResults);
bindServiceVerseFlick();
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
els.songSearch.addEventListener("input", () => renderSongTab("songs", { resetScroll: true }));
els.hymnSearch.addEventListener("input", () => renderSongTab("hymns", { resetScroll: true }));
els.bibleRef.addEventListener("input", applyBibleRefInput);
els.bibleRef.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    addPassage(els.bibleRef.value);
  }
});
let fromToTimer = null;

function applyFromToField(edited, { allowIncomplete = false } = {}) {
  if (!biblePick.book) {
    return;
  }
  const start = Number(els.bibleFrom?.value);
  const end = Number(els.bibleTo?.value);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 1 || end < 1) {
    return;
  }
  const count = verseCount(biblePick.book, biblePick.chapter);
  if (
    !allowIncomplete &&
    !shouldCommitEditedField(start, end, edited, count)
  ) {
    return;
  }
  const range = rangeFromEditedField(start, end, edited, count);
  setBibleRange(range.start, range.end, range.start);
}

function scheduleFromTo(edited) {
  clearTimeout(fromToTimer);
  fromToTimer = setTimeout(() => applyFromToField(edited), 450);
}

els.bibleFrom?.addEventListener("input", () => scheduleFromTo("start"));
els.bibleFrom?.addEventListener("change", () => {
  clearTimeout(fromToTimer);
  applyFromToField("start", { allowIncomplete: true });
});
els.bibleTo?.addEventListener("input", () => scheduleFromTo("end"));
els.bibleTo?.addEventListener("change", () => {
  clearTimeout(fromToTimer);
  applyFromToField("end", { allowIncomplete: true });
});

document.querySelectorAll(".tabs button").forEach((button) => {
  button.addEventListener("click", () => showTab(button.dataset.tab));
});
document.querySelectorAll(".flow-nav button").forEach((button) => {
  button.addEventListener("click", () => showFlow(button.dataset.flow));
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
  els.liveLabel.textContent = "Could not load the song library.";
  console.error(error);
});
