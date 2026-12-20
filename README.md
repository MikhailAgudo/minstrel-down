# Minstrel

Minstrel is an [Obsidian](https://obsidian.md) plugin that plays music files stored in your vault. Each playlist is a folder, and you can switch playlists from the status bar while you write. It was made to set the mood during tabletop RPG sessions: switch from tavern music to battle music without leaving your notes.

Minstrel is a fork of [Soundscapes](https://github.com/andrewmcgivery/obsidian-soundscapes) by Andrew McGivery. Instead of streaming from YouTube, it plays local files from your vault.

## Features

- **Playlists from folders.** Each playlist plays the music files in a folder, including its subfolders. Supported formats are MP3, FLAC and OGG.
- **Shuffle.** Every song in a playlist plays once before any song repeats, a song never comes back within 10 songs, and a playlist doesn't always start with the same song. Previous and next move back and forth through what was played.
- **Status bar player.** Play, pause, skip, switch playlists, see what's playing and change the volume from the status bar.
- **My Music view.** A full song list with search, a seek bar and shuffle toggle for your My Music folder. Open it from the ribbon icon while My Music is selected.
- **Stays in sync.** Playlists update by themselves when you add, remove, rename or move music files and folders in the vault.
- **Commands.** "Play/Pause current track", "Go to next track" and "Go to previous track" can be bound to hotkeys.

Planned: an ambience layer that plays alongside the music (for example market chatter under bard music).

## Installing

Minstrel isn't in the community plugin list yet. To install it by hand:

1. Download `main.js`, `manifest.json` and `styles.css` from the latest release, or build them yourself (see below).
2. Put them in a folder named `minstrel` inside your vault's `.obsidian/plugins/` folder.
3. In Obsidian, open **Settings → Community plugins** and turn on Minstrel.

Minstrel needs Obsidian 1.4.10 or later on desktop.

## Using Minstrel

In **Settings → Minstrel**:

- **Playlist** chooses what to play. **Autoplay** starts it when Obsidian opens.
- **Playlists → Add playlist** creates a playlist from a folder. Start typing the folder name and pick it from the suggestions.
- **My Music → Music folder** sets the folder for the My Music view.
- **Re-index playlist** re-reads the playing folder if a playlist ever looks out of date.

Song titles, artists and albums come from the files' tags, and fall back to the file name.

## Development

```bash
npm install
npm run dev     # builds into obsidian-minstrel/ and rebuilds on changes
npm run build   # type checks and builds into dist/
npm test        # unit tests (Vitest)
npm run lint    # ESLint
```

To try a development build, point `outdir` in `esbuild.config.mjs` at `<your vault>/.obsidian/plugins/minstrel/`, or copy the files from `obsidian-minstrel/` there.

How the code is organized:

| Path | What it does |
| --- | --- |
| `main.ts` | Plugin entry point. Loads settings and wires the parts together. |
| `src/Library/` | Indexes playlist folders, caches song metadata in `metadata-cache.json` and follows vault changes. |
| `src/Player/` | The audio player and the shuffle queue. |
| `src/StatusBar/` | The status bar mini player. |
| `src/Settings/` | The settings tab, settings defaults and migrations from older versions. |
| `src/Playlists.ts` | Helpers for playlist ids and folders. |
| `React/`, `Views/` | The My Music view. |
| `test/` | Unit tests. |

When the shape of the saved settings changes, bump `SETTINGS_VERSION` in `src/Settings/settingsData.ts` and add a step to `migrateSettings()`, with a test.

## Credits

Based on [Soundscapes](https://github.com/andrewmcgivery/obsidian-soundscapes) by Andrew McGivery, released under the MIT license.
