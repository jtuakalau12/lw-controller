# Living Water Presentation

Live song and Bible presentation app for Living Water Church.

The operator screen builds the service order and advances slides. The projector screen shows lyrics or Tongan Bible verses in a second window.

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

1. Add songs or a Bible reference to the service order.
2. Click an item. Lyrics for that song appear in the operator slide list; the live preview shows the first verse.
3. Use **Next** / **Previous** or the arrow keys. Tap a lyric row to jump to that slide.
4. Use **Logo**, **Blank**, or **Black** between items.

Bible search accepts English or Tongan references, for example `John 3:16`, `Sione 3.16`, and `Mātiu 6:16-18`.

Built-in hymns are public domain. The Songs tab also includes the Living Water TAOG catalog from [taogint-song-lyrics](https://github.com/jtuakalau12/taogint-song-lyrics) (`songs/lyrics.json`). Every built-in song is `{ id, title, folder, firstLine, slides }`. Search by title, first line, or any lyric. Slides are the projector pages. Custom songs saved in the editor stay in that browser.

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

Daily and manual runs are enough. To refresh as soon as `songs/lyrics.json` is pushed in [taogint-song-lyrics](https://github.com/jtuakalau12/taogint-song-lyrics), add a small workflow there that calls `workflow_dispatch` on this repo.

1. Create a fine-grained personal access token with **Actions: Read and write** (`actions:write`) on `jtuakalau12/lwchurch` only. Do not paste that token into chat.
2. In **taogint-song-lyrics** → Settings → Secrets and variables → Actions, create a secret named `LWCHURCH_SYNC_TOKEN` and store the token there.
3. Add `.github/workflows/trigger-lwchurch-sync.yml` in song-lyrics (companion PR, or the example below). Without the secret, that workflow skips and this repo still syncs on the daily schedule.

```yaml
name: Trigger lwchurch song sync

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
      - name: Dispatch Sync TAOG songs on lwchurch
        env:
          GH_TOKEN: ${{ secrets.LWCHURCH_SYNC_TOKEN }}
        run: |
          set -euo pipefail
          if [ -z "$GH_TOKEN" ]; then
            echo "LWCHURCH_SYNC_TOKEN is not set; skipping instant sync."
            exit 0
          fi
          gh workflow run sync-taog-songs.yml --repo jtuakalau12/lwchurch
```

### Local

```bash
node scripts/import-taog-songs.mjs
node scripts/check-songs.mjs
```

## Bible text

The Tongan Bible is **Ko e Tohi Tapu Kātoa**, Revised West Version, translated by James Baxley and published by [eBible.org](https://ebible.org/ton/). It is public domain.

The source text lives in `data/bible.json`, copied from the Living Water ministry Bible reader.
