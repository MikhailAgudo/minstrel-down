# Minstrel

Minstrel is an [Obsidian](https://obsidian.md) plugin that plays music files stored in your vault. Each playlist is one or more folders, and you can switch playlists from the status bar, a hotkey or a button in a note while you write. It was made to set the mood during tabletop RPG sessions: switch from tavern music to battle music without leaving your notes, with rain or market noise playing underneath.

Minstrel is a fork of [Soundscapes](https://github.com/andrewmcgivery/obsidian-soundscapes) by Andrew McGivery. Instead of streaming from YouTube, it plays local files from your vault.

## Features

- **Playlists from folders.** Each playlist plays the music files in one or more folders, with or without their subfolders, at its own volume. Supported formats are MP3, FLAC, OGG, Opus, M4A, AAC, WAV and WebM.
- **Ambience.** A second playlist can play under the music, such as rain, wind or a busy market, looping in random order with its own volume. A playlist of a single file loops without a gap.
- **Note buttons and links.** A `minstrel` code block in a note becomes a button that starts a playlist, an ambience, or both. `obsidian://minstrel` links do the same from anywhere, such as a Stream Deck or a launcher.
- **Fades.** The music and ambience fade out and in when you skip, switch playlists, pause or play. The length is a setting; 0 turns it off.
- **Media keys.** Keyboard media keys, headset buttons and the system's media overlay control the music and show what's playing.
- **Shuffle.** Every song in a playlist plays once before any song repeats, a song never comes back within 10 songs (or half the playlist, for playlists under 20 songs), and a playlist doesn't always start with the same song. Previous and next move back and forth through what was played.
- **Status bar player.** Play, pause, skip, pick a playlist or ambience, see what's playing, change the volume and mute from the status bar. A compact mode shows only the buttons.
- **Song list.** Every song of the playing playlist, with search and a seek bar. Open it from the music ribbon icon or the "Open song list" command.
- **Stays in sync.** Playlists update by themselves when you add, remove, rename or move music files and folders in the vault.
- **Commands.** Every action can be bound to a hotkey: play/pause, next and previous track, switch playlist, toggle shuffle, open song list, volume up and down, mute, switch ambience, play/pause ambience, turn off ambience, ambience volume up and down, and one "Play playlist: <name>" command per playlist.

## Installing

Minstrel isn't in the community plugin list yet. To install it by hand:

1. Download `main.js`, `manifest.json` and `styles.css` from the latest release, or build them yourself with `npm run deploy` (see below).
2. Put them in a folder (for example `minstrel-down`) inside your vault's `.obsidian/plugins/` folder.
3. In Obsidian, open **Settings → Community plugins** and turn on Minstrel.

Minstrel needs Obsidian 1.4.10 or later. It's built mainly for desktop. It should also load on mobile, where it's controlled through commands, note buttons and the song list (mobile has no status bar), but it hasn't been tested there yet.

## Using Minstrel

In **Settings → Minstrel**:

- **Add playlist** creates a playlist. Start typing a folder name and pick it from the suggestions; **Add another folder** combines several folders into one playlist. **Include subfolders** and **Volume** (relative to the music or ambience volume, to even out loud playlists) are per playlist. The editor tells you how many music files the folders have. Each playlist has **Play**, **Edit** and **Remove** buttons.
- **Ambience** picks the playlist that plays under the music, and its volume.
- **Shuffle**, **Autoplay** (start playing when Obsidian opens, including the ambience if it was playing) and **Fade** are under Playback, with **Re-index playlist** for when a playlist ever looks out of date (it reads every song's tags again).
- **Compact** and **Scroll song title** change how the status bar looks.

Switch playlists by clicking the playlist icon in the status bar, which lists them alphabetically, or with the "Switch playlist" command. The wind icon next to it does the same for the ambience. Click the volume icon to mute and unmute everything.

### Buttons in notes

Put a `minstrel` code block in a session note:

````markdown
```minstrel
playlist: Tavern
ambience: Market
label: Enter the tavern
```
````

In reading view and live preview it becomes a button that plays the Tavern playlist with the Market playlist as ambience. The button is highlighted while that combination is selected. Every line is optional, but a button needs a playlist or an ambience:

- `playlist:` the name of the playlist to play (not case sensitive).
- `ambience:` the name of the playlist to play as ambience, or `off` to stop the ambience.
- `label:` the button text. Without it, the button shows the names.

### Links

`obsidian://minstrel` links work the same way, from a note, a browser, a launcher or a Stream Deck:

- `obsidian://minstrel?playlist=Tavern&ambience=Market`
- `obsidian://minstrel?ambience=off`
- `obsidian://minstrel?control=next` (also `play`, `pause`, `toggle`, `previous`, `mute` and `unmute`)
- `obsidian://minstrel?volume=30` sets the music volume (0 to 100).

Spaces in names are written `%20`, as in `playlist=Battle%20music`.

Song titles, artists and albums come from the files' tags, and fall back to the file name.

## Development

```bash
npm install
npm run dev     # builds into obsidian-minstrel/ and rebuilds on changes
npm run build   # type checks and builds main.js, manifest.json and styles.css into dist/
npm run deploy  # builds, then puts the complete plugin in dist/minstrel-down/ (npm run reploy does the same)
npm test        # unit tests (Vitest)
npm run lint    # ESLint
```

To install your build, copy `dist/minstrel-down/` into `<your vault>/.obsidian/plugins/` and reload Obsidian. To try a development build, point `outdir` in `esbuild.config.mjs` at `<your vault>/.obsidian/plugins/minstrel/`, or copy the files from `obsidian-minstrel/` there.

How the code is organized:

| Path | What it does |
| --- | --- |
| `main.ts` | Plugin entry point. Loads settings and wires the parts together. |
| `src/Library/` | Indexes playlist folders and caches song metadata in `metadata-cache.json`. The plugin has one library for the music and one for the ambience. |
| `src/Player/` | The audio player (one for the music, one for the ambience), the shuffle queue and volume fades. |
| `src/MediaSession/` | Media keys and the system media overlay. |
| `src/Commands/` | The command palette commands, including one "Play playlist" command per playlist. |
| `src/Scenes/` | Note buttons (`minstrel` code blocks) and `obsidian://minstrel` links. |
| `src/StatusBar/` | The status bar mini player. |
| `src/PlaylistPicker/` | The "Switch playlist" and "Switch ambience" search. |
| `src/Settings/` | The settings tab, settings defaults and migrations from older versions. |
| `src/Playlists.ts` | Helpers for playlist ids and folders. |
| `src/SongList/` | The song list view (React). |
| `src/Utils/` | Shared helpers: music file lookup, paths, the `Store` that shares state with the views, setting controls, and the few private Obsidian APIs the plugin uses (`obsidianInternals.ts`). |
| `test/` | Unit tests. |

When the shape of the saved settings changes, bump `SETTINGS_VERSION` in `src/Settings/settingsData.ts` and add a step to `migrateSettings()`, with a test.

## Credits

Based on [Soundscapes](https://github.com/andrewmcgivery/obsidian-soundscapes) by Andrew McGivery, released under the MIT license.
