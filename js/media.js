const TEXT_DECODER = new TextDecoder();
const RASTER_EXT = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  jpe: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  bmp: "image/bmp",
};
const IMAGE_FILE_RE = /\.(png|jpe?g|webp)$/i;
const PPTX_FILE_RE = /\.pptx$/i;
const KEY_FILE_RE = /\.key$/i;
const KEYNOTE_MIME = new Set([
  "application/vnd.apple.keynote",
  "application/x-iwork-keynote-sffkey",
  "application/x-iwork-keynote",
]);
const SKIP_KEYNOTE_NAME = /(preview-micro|preview-web|preview-tiny|-small)(\.|$)|\/quicklook\//i;
const MIN_KEYNOTE_BYTES = 1024;
const MAX_EDGE = 1920;
const MAX_DATA_URL = 160000;
const EXPORT_NOTE =
  "For text-only PowerPoint slides, use File → Export (or Save As) and export slides as PNG or JPG, then drop those images here.";
const KEYNOTE_EXPORT_NOTE =
  "For a whole Keynote deck, use File → Export To → Images (PNG or JPEG), then drop those files here.";

export const MEDIA_ACCEPT =
  ".png,.jpg,.jpeg,.webp,.pptx,.key,image/png,image/jpeg,image/webp,application/vnd.apple.keynote";

export function mimeFromName(name) {
  const ext = String(name || "")
    .split(".")
    .pop()
    .toLowerCase();
  return RASTER_EXT[ext] || "";
}

export function isImageFile(file) {
  const name = file?.name || "";
  const type = String(file?.type || "");
  return IMAGE_FILE_RE.test(name) || type === "image/png" || type === "image/jpeg" || type === "image/webp";
}

export function isPptxFile(file) {
  const name = file?.name || "";
  const type = String(file?.type || "");
  return (
    PPTX_FILE_RE.test(name) ||
    type === "application/vnd.openxmlformats-officedocument.presentationml.presentation"
  );
}

export function isKeynoteFile(file) {
  const name = file?.name || "";
  const type = String(file?.type || "");
  return KEY_FILE_RE.test(name) || KEYNOTE_MIME.has(type);
}

export function titleFromFilename(name) {
  return String(name || "")
    .replace(/^.*[/\\]/, "")
    .replace(/\.(png|jpe?g|webp|pptx|key)$/i, "")
    .replace(/[_-]+/g, " ")
    .trim();
}

function u16(view, offset) {
  return view.getUint16(offset, true);
}

function u32(view, offset) {
  return view.getUint32(offset, true);
}

async function inflateRaw(bytes) {
  if (typeof process !== "undefined" && process.versions?.node) {
    const { inflateRawSync } = await import("node:zlib");
    return inflateRawSync(bytes);
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function yieldPaint() {
  if (typeof requestAnimationFrame === "function") {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function keepPptxEntry(name) {
  return (
    /^ppt\/slides\/_rels\/slide\d+\.xml\.rels$/i.test(name) ||
    (/^ppt\/media\//i.test(name) && Boolean(mimeFromName(name)))
  );
}

function keepKeynoteEntry(name) {
  if (/^data\//i.test(name) && mimeFromName(name) && !SKIP_KEYNOTE_NAME.test(name)) {
    return true;
  }
  return /^(preview|quicklook\/thumbnail)\.(jpe?g|png|webp)$/i.test(name);
}

export async function unzip(buffer, { include } = {}) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  const min = Math.max(0, bytes.length - 22 - 65535);
  for (let i = bytes.length - 22; i >= min; i -= 1) {
    if (u32(view, i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) {
    throw new Error("That presentation file could not be read.");
  }
  const count = u16(view, eocd + 10);
  let offset = u32(view, eocd + 16);
  const files = new Map();
  for (let i = 0; i < count; i += 1) {
    if (offset + 46 > bytes.length || u32(view, offset) !== 0x02014b50) {
      break;
    }
    const method = u16(view, offset + 10);
    const compressedSize = u32(view, offset + 20);
    const nameLen = u16(view, offset + 28);
    const extraLen = u16(view, offset + 30);
    const commentLen = u16(view, offset + 32);
    const localOffset = u32(view, offset + 42);
    const name = TEXT_DECODER.decode(bytes.subarray(offset + 46, offset + 46 + nameLen)).replace(/\\/g, "/");
    const nextOffset = offset + 46 + nameLen + extraLen + commentLen;
    if (include && !include(name)) {
      offset = nextOffset;
      continue;
    }
    if (localOffset + 30 > bytes.length) {
      offset = nextOffset;
      continue;
    }
    const localNameLen = u16(view, localOffset + 26);
    const localExtraLen = u16(view, localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const compressed = bytes.subarray(dataStart, dataStart + compressedSize);
    let data = compressed;
    if (method === 8) {
      data = await inflateRaw(compressed);
    } else if (method !== 0) {
      offset = nextOffset;
      continue;
    }
    files.set(name, data);
    offset = nextOffset;
  }
  return files;
}

function readZipText(files, path) {
  const data = files.get(path);
  return data ? TEXT_DECODER.decode(data) : "";
}

function resolveZipPath(fromDir, target) {
  const raw = String(target || "").replace(/\\/g, "/");
  if (!raw || /^https?:/i.test(raw)) {
    return "";
  }
  if (raw.startsWith("/")) {
    return raw.replace(/^\/+/, "");
  }
  const parts = String(fromDir || "")
    .replace(/\\/g, "/")
    .split("/")
    .filter(Boolean);
  for (const segment of raw.split("/")) {
    if (!segment || segment === ".") {
      continue;
    }
    if (segment === "..") {
      parts.pop();
    } else {
      parts.push(segment);
    }
  }
  return parts.join("/");
}

function imageTargetsFromRels(xml) {
  const targets = [];
  const tag = /<Relationship\b([^>]*)\/?>/gi;
  let match = tag.exec(xml);
  while (match) {
    const attrs = match[1];
    const type = /(?:^|\s)Type="([^"]+)"/.exec(attrs)?.[1] || "";
    const target = /(?:^|\s)Target="([^"]+)"/.exec(attrs)?.[1] || "";
    const mode = /(?:^|\s)TargetMode="([^"]+)"/.exec(attrs)?.[1] || "";
    if (/\/image$/i.test(type) && target && mode.toLowerCase() !== "external") {
      targets.push(target);
    }
    match = tag.exec(xml);
  }
  return targets;
}

function pickLargestRaster(files, paths) {
  let best = null;
  for (const path of paths) {
    const mime = mimeFromName(path);
    const bytes = files.get(path);
    if (!mime || !bytes?.length) {
      continue;
    }
    if (!best || bytes.length > best.bytes.length) {
      best = {
        name: path.replace(/^.*\//, ""),
        mime,
        bytes,
      };
    }
  }
  return best;
}

export async function pptxSlideImages(buffer) {
  const files = await unzip(buffer, { include: keepPptxEntry });
  const rels = [];
  for (const name of files.keys()) {
    const match = /^ppt\/slides\/_rels\/slide(\d+)\.xml\.rels$/i.exec(name);
    if (match) {
      rels.push({ name, number: Number(match[1]) });
    }
  }
  rels.sort((a, b) => a.number - b.number);
  const slides = [];
  for (const rel of rels) {
    const xml = readZipText(files, rel.name);
    const paths = imageTargetsFromRels(xml)
      .map((target) => resolveZipPath("ppt/slides", target))
      .filter(Boolean);
    const image = pickLargestRaster(files, paths);
    if (image) {
      slides.push({
        name: `Slide ${rel.number}`,
        mime: image.mime,
        bytes: image.bytes,
      });
    }
  }
  if (slides.length) {
    return { slides, warning: "" };
  }
  const media = [...files.keys()]
    .filter((name) => /^ppt\/media\//i.test(name) && mimeFromName(name))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const first = pickLargestRaster(files, media.slice(0, 1));
  if (first) {
    return {
      slides: [{ name: "Slide 1", mime: first.mime, bytes: first.bytes }],
      warning: EXPORT_NOTE,
    };
  }
  return { slides: [], warning: EXPORT_NOTE };
}

export async function keynoteSlideImages(buffer) {
  const files = await unzip(buffer, { include: keepKeynoteEntry });
  const dataPaths = [...files.keys()]
    .filter((name) => {
      if (!/^data\//i.test(name) || !mimeFromName(name) || SKIP_KEYNOTE_NAME.test(name)) {
        return false;
      }
      const bytes = files.get(name);
      return Boolean(bytes && bytes.length >= MIN_KEYNOTE_BYTES);
    })
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (dataPaths.length) {
    return {
      slides: dataPaths.map((path, index) => ({
        name: `Slide ${index + 1}`,
        mime: mimeFromName(path),
        bytes: files.get(path),
      })),
      warning: "",
    };
  }
  const previewPaths = [...files.keys()].filter((name) =>
    /^(preview|quicklook\/thumbnail)\.(jpe?g|png|webp)$/i.test(name)
  );
  const preview = pickLargestRaster(files, previewPaths);
  if (preview) {
    return {
      slides: [{ name: "Slide 1", mime: preview.mime, bytes: preview.bytes }],
      warning: KEYNOTE_EXPORT_NOTE,
    };
  }
  return { slides: [], warning: KEYNOTE_EXPORT_NOTE };
}

function dataUrlLengthOk(url) {
  return typeof url === "string" && url.startsWith("data:image/") && url.length <= MAX_DATA_URL;
}

async function bitmapFromBlob(blob) {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(blob);
    } catch {
      /* fall through */
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const image = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Could not read that image."));
      img.src = url;
    });
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function drawToCanvas(source, width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, width);
  canvas.height = Math.max(1, height);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export async function compressImageBlob(blob) {
  const source = await bitmapFromBlob(blob);
  let width = source.width || 1;
  let height = source.height || 1;
  const scale = Math.min(1, MAX_EDGE / Math.max(width, height));
  width = Math.max(1, Math.round(width * scale));
  height = Math.max(1, Math.round(height * scale));
  let canvas = drawToCanvas(source, width, height);
  source.close?.();
  let quality = 0.82;
  let dataUrl = canvas.toDataURL("image/jpeg", quality);
  while (!dataUrlLengthOk(dataUrl) && quality > 0.42) {
    quality -= 0.12;
    dataUrl = canvas.toDataURL("image/jpeg", quality);
  }
  while (!dataUrlLengthOk(dataUrl) && Math.max(canvas.width, canvas.height) > 640) {
    canvas = drawToCanvas(canvas, Math.round(canvas.width * 0.75), Math.round(canvas.height * 0.75));
    quality = 0.7;
    dataUrl = canvas.toDataURL("image/jpeg", quality);
  }
  if (!dataUrlLengthOk(dataUrl)) {
    throw new Error("That image is still too large for the live screen. Export a smaller PNG or JPG.");
  }
  return dataUrl;
}

async function slideFromBlob(blob, name) {
  const image = await compressImageBlob(blob);
  return {
    name: String(name || "Image").replace(/^.*[/\\]/, ""),
    image,
  };
}

async function slidesFromDeck(file, extract, source, emptyNote, options = {}) {
  const extracted = await extract(await file.arrayBuffer());
  const slides = [];
  const notes = [];
  if (!extracted.slides.length) {
    notes.push(`No pictures in ${file.name}. ${emptyNote}`);
    return { slides, notes };
  }
  const total = extracted.slides.length;
  for (let index = 0; index < total; index += 1) {
    const slide = extracted.slides[index];
    const blob = new Blob([slide.bytes], { type: slide.mime });
    const next = { ...(await slideFromBlob(blob, slide.name)), source };
    slides.push(next);
    options.onSlide?.(next, { file: file.name, done: index + 1, total, stage: "slides" });
    options.onProgress?.({ file: file.name, done: index + 1, total, stage: "slides" });
    await yieldPaint();
  }
  if (extracted.warning) {
    notes.push(extracted.warning);
  }
  return { slides, notes };
}

export async function filesToMediaSlides(fileList, options = {}) {
  const files = [...(fileList || [])];
  const slides = [];
  const notes = [];
  if (!files.length) {
    return { slides, warning: "Drop a PNG, JPG, WEBP, PowerPoint, or Keynote file." };
  }
  for (const file of files) {
    if (isImageFile(file)) {
      try {
        const slide = await slideFromBlob(file, file.name);
        slides.push(slide);
        options.onSlide?.(slide, { file: file.name, done: slides.length, total: files.length, stage: "files" });
        options.onProgress?.({ file: file.name, done: slides.length, total: files.length, stage: "files" });
        await yieldPaint();
      } catch (error) {
        notes.push(error.message || `Could not read ${file.name}.`);
      }
      continue;
    }
    if (isPptxFile(file) || isKeynoteFile(file)) {
      try {
        const extracted = isPptxFile(file)
          ? await slidesFromDeck(file, pptxSlideImages, "pptx", EXPORT_NOTE, options)
          : await slidesFromDeck(file, keynoteSlideImages, "keynote", KEYNOTE_EXPORT_NOTE, options);
        slides.push(...extracted.slides);
        notes.push(...extracted.notes);
      } catch (error) {
        notes.push(error.message || `Could not read ${file.name}.`);
      }
      continue;
    }
    notes.push(`${file.name} is not a PNG, JPG, WEBP, PowerPoint (.pptx), or Keynote (.key) file.`);
  }
  return {
    slides,
    warning: notes.join(" "),
  };
}
