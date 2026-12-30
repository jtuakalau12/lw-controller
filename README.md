# Living Water Presentation

Live song and Bible presentation app for Living Water Church.

The operator screen builds the service order and advances slides. The projector screen shows lyrics, Tongan Bible verses, or uploaded pictures in a second window.

## Live

- Operator: https://jtuakalau12.github.io/lwchurch/
- Projector / phones: https://jtuakalau12.github.io/lwchurch/present.html

The operator screen publishes each slide to a live channel. Phones that open `present.html` subscribe to that channel and show the same lyrics or Bible verse. A projector window on the operator computer still follows through this browser as well.

## Open locally

```bash
python3 -m http.server 8080
```

Then visit:

- Operator: http://localhost:8080/
- Projector: http://localhost:8080/present.html

Click **Open projector**, move that window to the display, and press `F` for fullscreen.

## Use in a service

The operator reads left to right: **Songs → Service order → Live show**. On a phone, those are the three steps at the top.

1. **Songs** — search and tap a song or Tongan hymn to add it. Bible and **Image** are in the same column.
2. **Service order** — reorder with ↑ ↓, remove with ✕. Tap an item to load its slides without sending them yet.
3. **Live show** — press **Show live** or **Next** (or tap a slide row) to send the current slide to the projector. Click **Open projector** for `present.html`.
4. Use **Logo**, **Blank**, or **Black** between items. Arrow keys still work on a laptop.

**Image** accepts PNG, JPG, or WEBP (drop several files for a multi-slide item). Pictures stay in this browser and show full-screen on the projector. For PowerPoint, export slides as images (**File → Export** or **Save As**, PNG or JPG) and drop those files. For Keynote, use **File → Export To → Images**. A `.pptx` or `.key` upload uses the pictures stored in the file (or the first picture if the slides are text-only).

Bible books are listed as **English / Tongan**, for example `John / Sione`. Search still accepts either name: `John 3:16`, `Sione 3.16`, and `Mātiu 6:16-18`. Pick a book, then a chapter, then verses. Tap one verse, or select a range in one action: drag across verse numbers, hold a verse then tap the last one, Shift-click, Ctrl/Cmd-click to extend, or use the From–To fields. A range such as John 3:16-18 is one service item; the projector still shows each verse as its own slide.

**Songs** is the Living Water TAOG catalog from [taogint-song-lyrics](https://github.com/jtuakalau12/taogint-song-lyrics) (`songs/lyrics.json`), plus the three English public-domain hymns and Tongan songs whose titles are not `Himi` / `HIMI …`. **Tongan hymns** lists only titles that start with Himi or HIMI (for example HIMI 360). Search either tab by title, first line, HIMI number, or any lyric. Every built-in song is `{ id, title, folder, firstLine, slides }`. Slides are the projector pages. Custom songs saved in the editor stay in that browser.

To refresh and clean the TAOG catalog after songs are added there:

```bash
node scripts/import-taog-songs.mjs
node scripts/check-songs.mjs
```

## Bible text

The Tongan Bible is **Ko e Tohi Tapu Kātoa**, Revised West Version, translated by James Baxley and published by [eBible.org](https://ebible.org/ton/). It is public domain.

The source text lives in `data/bible.json`, copied from the Living Water ministry Bible reader.
