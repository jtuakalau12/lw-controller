# Worship

Live song and Bible presentation app for Living Water Church.

The operator screen builds the service order and advances slides. The projector screen shows lyrics, Tongan Bible verses, or uploaded pictures in a second window.

## Live

- Operator: https://jtuakalau12.github.io/lw-controller/
- Projector / phones: https://jtuakalau12.github.io/lw-controller/present.html

GitHub Pages follows the repo name. After the rename from `lwchurch` to `lw-controller`, `https://jtuakalau12.github.io/lwchurch/` is a 404. Use the URLs above.

The operator screen publishes each slide to a live channel. Phones that open `present.html` subscribe to that channel and show the same lyrics or Bible verse. A projector window on the operator computer still follows through this browser as well. Pictures stay on that local projector (BroadcastChannel + IndexedDB); phones get a text stub instead of the image.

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

**Image** accepts PNG, JPG, or WEBP (drop several files for a multi-slide item). Pictures stay in this browser and show full-screen on the projector window opened from this computer. Phones following the live channel still get songs and Bible slides; they will not receive the picture unless it is hosted separately. For PowerPoint, export slides as images (**File → Export** or **Save As**, PNG or JPG) and drop those files. For Keynote, use **File → Export To → Images**. A `.pptx` or `.key` upload uses the pictures stored in the file (or the first picture if the slides are text-only).

Bible books are listed as **English / Tongan**, for example `John / Sione`. Search still accepts either name: `John 3:16`, `Sione 3.16`, and `Mātiu 6:16-18`. Pick a book, then a chapter, then verses. Tap one verse, or select a range in one action: drag across verse numbers, hold a verse then tap the last one, Shift-click, Ctrl/Cmd-click to extend, or use the From–To fields. A range such as John 3:16-18 is one service item; the projector still shows each verse as its own slide.

**Songs** is the Living Water TAOG catalog from [lw-data](https://github.com/jtuakalau12/lw-data) (`songs/lyrics.json`), plus the three English public-domain hymns and Tongan songs whose titles are not `Himi` / `HIMI …`. **Tongan hymns** lists only titles that start with Himi or HIMI (for example HIMI 360). Search either tab by title, first line, HIMI number, or any lyric. Every built-in song is `{ id, title, folder, firstLine, slides }`. Slides are the projector pages. Custom songs saved in the editor stay in that browser.

## Keep the catalog in sync

`data/songs.json` is a cleaned copy of that TAOG catalog. Hymns stay; imported TAOG songs are rewritten as `{ id, title, folder, firstLine, slides }` by `js/songs.js` (`buildSongsFile`).

The **Sync TAOG songs** GitHub Action runs `node scripts/import-taog-songs.mjs` then `node scripts/check-songs.mjs`. It never pushes catalog changes to `main`. If `data/songs.json` changed, it opens or updates one pull request on the `sync/taog-songs` branch. If nothing changed, the run succeeds and no PR is opened.

### Manual

1. Open the **Actions** tab.
2. Choose **Sync TAOG songs**.
3. Click **Run workflow**.

### Automatic

The same workflow runs daily at **16:00 UTC** (2:00 AM Australia/Brisbane; Brisbane is UTC+10 year-round).

### Optional: instant sync from song-lyrics

Daily and manual runs are enough. To refresh as soon as `songs/lyrics.json` is pushed in [lw-data](https://github.com/jtuakalau12/lw-data), add a small workflow there that calls `workflow_dispatch` on this repo.

1. Create a fine-grained personal access token with **Actions: Read and write** (`actions:write`) on `jtuakalau12/lw-controller` only. Do not paste that token into chat.
2. In **lw-data** → Settings → Secrets and variables → Actions, create a secret named `LWCHURCH_SYNC_TOKEN` and store the token there.
3. Add `.github/workflows/trigger-lwchurch-sync.yml` in song-lyrics (companion PR, or the example below). Without the secret, that workflow skips and this repo still syncs on the daily schedule.

```yaml
name: Trigger lw-controller song sync

on:
  push:
    branches: [main]
    paths:
      - songs/lyrics.json
  workflow_dispatch:

jobs:
  trigger:
    runs-on: ubuntu-latest
    steps:
      - name: Dispatch Sync TAOG songs on lw-controller
        env:
          GH_TOKEN: ${{ secrets.LWCHURCH_SYNC_TOKEN }}
        run: |
          set -euo pipefail
          if [ -z "$GH_TOKEN" ]; then
            echo "LWCHURCH_SYNC_TOKEN is not set; skipping instant sync."
            exit 0
          fi
          gh workflow run sync-taog-songs.yml --repo jtuakalau12/lw-controller
```

### Local

```bash
node scripts/import-taog-songs.mjs
node scripts/check-songs.mjs
```

## Bible text

The Tongan Bible is **Ko e Tohi Tapu Kātoa**, Revised West Version, translated by James Baxley and published by [eBible.org](https://ebible.org/ton/). It is public domain.

The source text lives in `data/bible.json`, copied from the Living Water ministry Bible reader.
