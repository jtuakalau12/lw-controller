import { deflateRawSync } from "node:zlib";
import {
  isImageFile,
  isKeynoteFile,
  isPptxFile,
  keynoteSlideImages,
  mimeFromName,
  pptxSlideImages,
  titleFromFilename,
  unzip,
} from "../js/media.js";

const errors = [];

function fail(message) {
  errors.push(message);
}

function assert(condition, message) {
  if (!condition) {
    fail(message);
  }
}

function crc32(bytes) {
  let crc = ~0;
  for (let i = 0; i < bytes.length; i += 1) {
    crc ^= bytes[i];
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return ~crc >>> 0;
}

function concat(parts) {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function zipEntries(entries, { deflate = false } = {}) {
  const encoder = new TextEncoder();
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const raw = entry.data instanceof Uint8Array ? entry.data : new Uint8Array(entry.data);
    const body = deflate ? deflateRawSync(raw) : raw;
    const method = deflate ? 8 : 0;
    const crc = crc32(raw);
    const local = new Uint8Array(30 + nameBytes.length + body.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(8, method, true);
    localView.setUint32(14, crc, true);
    localView.setUint32(18, body.length, true);
    localView.setUint32(22, raw.length, true);
    localView.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(body, 30 + nameBytes.length);
    locals.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(10, method, true);
    centralView.setUint32(16, crc, true);
    centralView.setUint32(20, body.length, true);
    centralView.setUint32(24, raw.length, true);
    centralView.setUint16(28, nameBytes.length, true);
    centralView.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centrals.push(central);
    offset += local.length;
  }
  const cdSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(8, entries.length, true);
  eocdView.setUint16(10, entries.length, true);
  eocdView.setUint32(12, cdSize, true);
  eocdView.setUint32(16, offset, true);
  return concat([...locals, ...centrals, eocd]);
}

function relsXml(targets) {
  const relationships = targets
    .map(
      (target, index) =>
        `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${target}"/>`
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relationships}</Relationships>`;
}

assert(mimeFromName("Slide 1.PNG") === "image/png", "png mime");
assert(mimeFromName("photo.JPEG") === "image/jpeg", "jpeg mime");
assert(mimeFromName("card.webp") === "image/webp", "webp mime");
assert(!mimeFromName("slide.emf"), "skip emf");
assert(isImageFile({ name: "welcome.JPG", type: "" }), "jpg file");
assert(isImageFile({ name: "a.webp", type: "image/webp" }), "webp file");
assert(!isImageFile({ name: "notes.pdf", type: "application/pdf" }), "reject pdf");
assert(isPptxFile({ name: "Sunday.pptx", type: "" }), "pptx name");
assert(isKeynoteFile({ name: "Sunday.key", type: "" }), "keynote name");
assert(isKeynoteFile({ name: "deck", type: "application/vnd.apple.keynote" }), "keynote mime");
assert(!isKeynoteFile({ name: "Sunday.pptx", type: "" }), "pptx is not keynote");
assert(titleFromFilename("Welcome_slides.PNG") === "Welcome slides", "title from png");
assert(titleFromFilename("announcements.pptx") === "announcements", "title from pptx");
assert(titleFromFilename("welcome.key") === "welcome", "title from keynote");

const hello = new TextEncoder().encode("hello zip");
const unzipped = await unzip(zipEntries([{ name: "ppt/media/image1.png", data: hello }]));
assert(TEXT_EQ(unzipped.get("ppt/media/image1.png"), hello), "unzip stored");

const deflated = await unzip(
  zipEntries([{ name: "ppt/media/image1.png", data: hello }], { deflate: true })
);
assert(TEXT_EQ(deflated.get("ppt/media/image1.png"), hello), "unzip deflate");

const bulky = new Uint8Array(40000).fill(9);
const filtered = await unzip(
  zipEntries(
    [
      { name: "Index/Document.iwa", data: bulky },
      { name: "Data/photo1.png", data: hello },
      { name: "ppt/theme/theme1.xml", data: encode("<theme/>") },
    ],
    { deflate: true }
  ),
  { include: (name) => /^data\//i.test(name) || /^ppt\/media\//i.test(name) }
);
assert(!filtered.has("Index/Document.iwa"), "unzip skips non-image zip entries");
assert(!filtered.has("ppt/theme/theme1.xml"), "unzip skips theme xml");
assert(TEXT_EQ(filtered.get("Data/photo1.png"), hello), "unzip keeps image zip entries");

const small = new Uint8Array(80).fill(1);
const large = new Uint8Array(240).fill(2);
const twoSlides = await pptxSlideImages(
  zipEntries([
    { name: "ppt/slides/_rels/slide2.xml.rels", data: encode(relsXml(["../media/image2.png"])) },
    { name: "ppt/slides/_rels/slide1.xml.rels", data: encode(relsXml(["../media/image1.png"])) },
    { name: "ppt/slides/_rels/slide10.xml.rels", data: encode(relsXml(["../media/image10.jpg"])) },
    { name: "ppt/media/image1.png", data: small },
    { name: "ppt/media/image2.png", data: large },
    { name: "ppt/media/image10.jpg", data: new Uint8Array(120).fill(3) },
  ])
);
assert(twoSlides.slides.length === 3, `expected 3 slides, got ${twoSlides.slides.length}`);
assert(twoSlides.slides[0].name === "Slide 1", "slide 1 first");
assert(twoSlides.slides[1].name === "Slide 2", "slide 2 second");
assert(twoSlides.slides[2].name === "Slide 10", "slide 10 after slide 2");
assert(twoSlides.slides[1].bytes.length === 240, "slide 2 uses its image");

const largestOnSlide = await pptxSlideImages(
  zipEntries([
    {
      name: "ppt/slides/_rels/slide1.xml.rels",
      data: encode(relsXml(["../media/image1.png", "../media/image2.png"])),
    },
    { name: "ppt/media/image1.png", data: small },
    { name: "ppt/media/image2.png", data: large },
  ])
);
assert(largestOnSlide.slides.length === 1, "one slide with two pictures");
assert(largestOnSlide.slides[0].bytes.length === 240, "pick largest picture on the slide");

const firstMedia = await pptxSlideImages(
  zipEntries([{ name: "ppt/media/image1.png", data: large }])
);
assert(firstMedia.slides.length === 1, "first media fallback");
assert(firstMedia.slides[0].name === "Slide 1", "fallback slide name");
assert(firstMedia.warning.includes("Export"), "export note on media-only pptx");

const empty = await pptxSlideImages(
  zipEntries([
    { name: "ppt/slides/_rels/slide1.xml.rels", data: encode(relsXml([])) },
    { name: "ppt/slides/slide1.xml", data: encode("<p/>") },
  ])
);
assert(empty.slides.length === 0, "text-only pptx has no pictures");
assert(empty.warning.includes("Export"), "export note on text-only pptx");

const skipEmf = await pptxSlideImages(
  zipEntries([
    {
      name: "ppt/slides/_rels/slide1.xml.rels",
      data: encode(relsXml(["../media/image1.emf"])),
    },
    { name: "ppt/media/image1.emf", data: large },
  ])
);
assert(skipEmf.slides.length === 0, "skip emf pictures");

const photoA = new Uint8Array(5000).fill(4);
const photoB = new Uint8Array(6000).fill(5);
const keynoteTwo = await keynoteSlideImages(
  zipEntries([
    { name: "Index/Document.iwa", data: encode("iwa") },
    { name: "Data/photo1.png", data: photoA },
    { name: "Data/photo1-small.png", data: small },
    { name: "Data/photo2.jpg", data: photoB },
    { name: "preview-micro.jpg", data: small },
  ])
);
assert(keynoteTwo.slides.length === 2, `keynote expected 2 slides, got ${keynoteTwo.slides.length}`);
assert(keynoteTwo.slides[0].name === "Slide 1", "keynote slide 1");
assert(keynoteTwo.slides[1].name === "Slide 2", "keynote slide 2");
assert(keynoteTwo.slides[0].bytes.length === 5000, "skip -small keynote image");

const keynotePreview = await keynoteSlideImages(
  zipEntries([
    { name: "Index/Document.iwa", data: encode("iwa") },
    { name: "preview.jpg", data: large },
  ])
);
assert(keynotePreview.slides.length === 1, "keynote preview fallback");
assert(keynotePreview.warning.includes("Export To"), "keynote export note on preview-only");

const keynoteEmpty = await keynoteSlideImages(
  zipEntries([{ name: "Index/Document.iwa", data: encode("iwa") }])
);
assert(keynoteEmpty.slides.length === 0, "text-only keynote has no pictures");
assert(keynoteEmpty.warning.includes("Export To"), "keynote export note on empty");

function encode(text) {
  return new TextEncoder().encode(text);
}

function TEXT_EQ(bytes, expected) {
  return bytes && new TextDecoder().decode(bytes) === new TextDecoder().decode(expected);
}

if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}

console.log("media checks passed");
