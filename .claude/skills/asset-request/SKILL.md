---
name: asset-request
description: Get game pictures (terrain tiles, buildings, units, icons) from the asset factory (MCP tools asset_*, or HTTP) by trial and error. Use whenever the game needs a new or replaced picture.
---

# Getting a usable picture from the asset factory

The factory is a tool, not an artist: expect 1-3 tries. Its inspector misses things, so **you** decide what is good, by looking. Read the factory guide first for the request format: call `asset_kinds`, or without MCP `curl -sS -H "Authorization: Bearer $ASSET_FACTORY_TOKEN" "$ASSET_FACTORY_URL/v1/guide"`. The factory is on another computer; you have no access to its files.

## Steps

1. **List what the game needs.** One request per picture. Measure the real display size in **screen pixels in a screenshot at the default zoom** (not in SVG units) and put it in `size_px`. Look at what it will stand on: background color, text, other marks.
2. **Shape first (free, 2 seconds).** Write `shape` with 3-14 big parts, call preview, and look at the picture. Could someone name it from the blocks alone? Fix it here until yes. Skip the shape for soft or natural single objects (sheaf, crystal) and icons: blocks make them boxy. Use it for several things, a fixed layout, a special figure, or when the object must face a certain way (an anvil seen from the side).
   For anything shown below 50 px: 4-6 plain areas, light colors, a nearly square outline, one oversized feature. A unit: two heads tall, big head, big shield or weapon, no cloak.
3. **Submit** with `candidates: 2`. Submit all pictures you need at once, then wait for all of them in one call (45 seconds at most per call, so repeat), and write game code meanwhile.
4. **Fetch with `tile_rgb` = the real color of the tile, and look at `sheet.png` and `on_tile.png`, even when accepted.** Look at the real size, not only the large one. Ask: Is it the right thing? Right number? Nothing extra? Readable at real size, and different from the neighbors it will stand next to?
   **If it is good enough, stop here.** If another candidate on the sheet is better than the best one, take it with `candidate`. A rejected picture that looks right to you (for example a wrong count of a bundle) is usable with `allow_rejected`. Both are faster than a new job.
5. **Fix by cause** with `revise` (table below). Change one thing at a time.
6. **Stop after 5 tries or 15 minutes per picture.** Use the best one, or keep the old picture, and say so in your report. Never ship a rejected picture without looking at it and saying why it is fine.
7. **Put it in the game**: scale `image.png` to 3-4 times the display size, place it by `anchor`, or by its box where the tile is full of text. If the old mark is tiny, first make room on the tile. Colors of sides: fetch the same job once per side with `civ_rgb` and look for skin that got colored or cloth that stayed red. Also tell sides apart without color, with a base shape drawn in code. Save the files with `curl` from the download URLs (valid for 10 minutes), keep them all in the game's repository with `manifest.json` next to each picture, and never put a download URL or the token into the game. Then look at the running game, not only at the file.

## What to change

| what you see | change |
|---|---|
| wrong number of things | separate them clearly in `shape`; put `count` in `must_have` |
| not recognizable | one huge typical feature first; remove small parts; name the subject in the first words of `description` |
| form is good, one detail is wrong | `edit` with one sentence |
| form is ignored | description and shape disagree; make them say the same |
| blurry mush at real size | fewer and thicker parts, stronger light/dark contrast, or a larger `size_px` |
| text, smoke, odd colors, broken background | only change `seed` |
| background color inside the subject or on thin edges | other `background` |
| inspector counts the parts of a bundle or pile | remove `count` |
| boxy, looks like blocks | `"shape": null` |
| looks like another tile | change the outline or the main color, not details |
| same color as the tile it stands on | ask for another main color in `description` (orange wheat on a yellow tile) |
| dark outline melts into the art around it | add a thin light outline in code |
| after `civ_rgb`: skin is colored, or a piece of roof stays red | the mask is wrong there; fix those pixels of `civ_mask.png` and recolor with the formula in the guide |
| `error` | not your fault: submit again once, then report it |
| two different pictures should match | same `size_px`, same camera, same wording for common parts |
