# Minstrel

Minstrel is an [Obsidian](https://obsidian.md) plugin that plays music files stored in your vault. Each playlist is made of folders, single songs, or both, and you can switch playlists from the status bar, a hotkey or a button in a note while you write. It was made to set the mood during tabletop RPG sessions: switch from tavern music to battle music without leaving your notes, with rain and market noise playing underneath.

Minstrel is a fork of [Soundscapes](https://github.com/andrewmcgivery/obsidian-soundscapes) by Andrew McGivery. Instead of streaming from YouTube, it plays local files from your vault.

## Features

- **Playlists from folders and songs.** Each playlist plays the music files in one or more folders, with or without their subfolders, single songs, or a mix of both, at its own volume. A playlist of one song plays it on repeat. Supported formats are MP3, FLAC, OGG, Opus, M4A, AAC, WAV and WebM.
- **Categories that play together.** Next to the music, make categories such as Weather, Surroundings or Creatures. Each plays one of its playlists at a time, in random order and with its own volume, and all of them play at once: tavern music, with light rain and a busy street under it. A background playlist of a single file loops without a gap.
- **Note buttons and links.** A `minstrel` code block in a note becomes a button that starts a scene, or a playlist in one or more categories. `obsidian://minstrel` links do the same from anywhere, such as a Stream Deck or a launcher.
- **Crossfades.** When you skip, switch playlists or change scenes, the old sound fades out while the new one fades in, without a dip in between. Pausing and playing fade too. The length is a setting; 0 turns it off.
- **Media keys.** Keyboard media keys, headset buttons and the system's media overlay control the music and show what's playing.
- **Shuffle.** Every song in a playlist plays once before any song repeats, a song never comes back within 10 songs (or half the playlist, for playlists under 20 songs), and a playlist doesn't always start with the same song. Previous and next move back and forth through what was played.
- **Scenes.** Save what's playing as a scene, such as Tavern at night, and get every category back with one click: playlists, volumes and what's off. Adjust anything while it plays, then click the scene again to reset it, or update it to keep the change.
- **Mixer.** One panel with your scenes and every category, its playlists as buttons and its volume: a click on Windy starts the wind. Open it from the status bar while you need it, or pin it in the sidebar.
- **Status bar player.** Play, pause and skip the music, open the mixer, see what's playing, change the volume and mute from the status bar. A compact mode shows only the buttons.
- **Song list.** Every song of the selected music playlist, with search and a seek bar. Open it from the music ribbon icon or the "Open song list" command.
- **Stays in sync.** Playlists update by themselves when you add, remove, rename or move music files and folders in the vault.
- **Commands.** Every action can be bound to a hotkey: play/pause, next and previous track, switch playlist, toggle shuffle, open song list, open mixer, volume up and down, and mute. Each category has commands for its volume, and the ones under the music also to switch playlist, play/pause and turn off. Each playlist has a "Play playlist: <name>" command, and each scene a "Play scene: <name>" command.

## Installing

Minstrel isn't in the community plugin list yet. To install it by hand:

1. Download `main.js`, `manifest.json` and `styles.css` from the latest release, or build them yourself with `npm run deploy` (see below).
2. Put them in a folder (for example `minstrel-down`) inside your vault's `.obsidian/plugins/` folder.
3. In Obsidian, open **Settings → Community plugins** and turn on Minstrel.

Minstrel needs Obsidian 1.4.10 or later. It's built mainly for desktop. It should also load on mobile, where it's controlled through commands, note buttons and the song list (mobile has no status bar), but it hasn't been tested there yet.

## Using Minstrel

In **Settings → Minstrel**:

- **Categories** lists each category with its volume and its playlists. You start with Music and Ambience; **Add category** makes another one, and the pencil and trash icons next to a category rename and remove it. Music can be renamed but not removed. Removing a category removes its playlists, but never the music files.
- **Add playlist** creates a playlist in a category. Start typing the name of a folder or song and pick it from the suggestions, where folders come first; **Add another folder or song** combines several into one playlist. A new playlist of one song is named after the song, unless you name it yourself. **Include subfolders** and **Volume** (relative to its category's volume, to even out loud playlists) are per playlist. The editor tells you how many music files the playlist has. When a folder or song of a playlist is deleted from the vault, the settings show a warning next to it.
- **Add from folder** fills a category in one go: pick a folder such as `Audio/Weather`, and every subfolder with music in it (`Rain`, `Wind`...) becomes a playlist. **Add category** can do the same right away.
- Each playlist has buttons to play, edit, move to another category and remove it.
- **Scenes** lists your scenes, to play, edit, add or remove them.
- **Shuffle**, **Autoplay** (when Obsidian opens, go on with what was playing) and **Fade** are under Playback, with **Re-index playlist** for when a playlist ever looks out of date (it reads every song's tags again).
- **Compact** and **Scroll song title** change how the status bar looks.

The status bar has the playback buttons and the volume of everything together; click the volume icon to mute and unmute. Play, pause, skip and the media keys control the music only.

### The mixer

Click the sliders icon in the status bar to open the mixer. Below your scenes, it shows every category with its playlists in alphabetical order:

- Click a playlist to play it in its category. Click it again, or click **Off**, to turn that category off. For the music, that's the same as pausing.
- The slider next to a category's name is its volume, and the one at the top is the volume of everything.
- An outlined playlist is selected but paused. Click it to go on.
- The pin moves the mixer to the sidebar, where it stays open. The status bar icon then shows and hides it there. The pin with a line through it moves it back.

The "Open mixer" command and the sliders icon in the ribbon open it in the sidebar directly, also on mobile. The "Switch playlist" command, and the "Switch" command of each category, search the playlists by name instead.

### Coming from version 0.1.0

Your playlists stay in Music, except the one that was selected as ambience, which moves to the Ambience category. Use the folder icon next to a playlist in the settings to move the others to where they belong. The volume slider in the status bar used to change only the music, and now changes everything; both sound as loud as before. Note buttons, links and hotkeys keep working. A button that starts a background playlist that's still in Music says so, until you move that playlist.

### Scenes

Play what you want to hear, click **Save as scene** in the mixer and give it a name. Click a scene to play it:

- Every category moves to the playlist and volume it has in the scene, or turns off. A playlist that's playing already goes on without a break, only at the scene's volume.
- When you change something, the scene shows that it's adjusted. Click it again to go back to how you saved it, or click **Update scene** to save the change.
- Right-click a scene to edit or remove it. In the editor, a category can also be set to **Leave as it is**: an Ambush scene can switch the music and keep the weather. **Listen** plays the scene without saving it.

The status bar shows the scene's name. A category you make later is off in scenes you saved before.

### Buttons in notes

Put a `minstrel` code block in a session note:

````markdown
```minstrel
scene: Tavern at night
```
````

In reading view and live preview it becomes a button that plays the scene. It's highlighted while the scene plays, and outlined when something was changed since.

A button can also play a playlist in one or more categories, without a scene:

````markdown
```minstrel
music: Tavern
weather: Light rain
surroundings: Market
label: Enter the tavern
```
````

This button plays those three playlists together, and is highlighted while they're all selected. Each line is the name of a category and the name of one of its playlists (not case sensitive):

- `weather: Light rain` plays the playlist Light rain in the category Weather, and `weather: off` turns the category off. Categories without a line stay as they are.
- `music:` always means the music, even if you renamed that category.
- With a `scene:` line, the other lines replace what the scene does with those categories.
- `label:` the button text. Without it, the button shows the names.

Two lines work without naming the category, and keep buttons working from before there were categories: `playlist:` plays a playlist in whichever category it's in, and `ambience:` does so for every category except Music. `ambience: off` turns off everything but the music.

### Links

`obsidian://minstrel` links work the same way, from a note, a browser, a launcher or a Stream Deck:

- `obsidian://minstrel?scene=Tavern%20at%20night`
- `obsidian://minstrel?music=Tavern&weather=Light%20rain`
- `obsidian://minstrel?weather=off`
- `obsidian://minstrel?control=next` (also `play`, `pause`, `toggle`, `previous`, `mute` and `unmute`)
- `obsidian://minstrel?volume=30` sets the volume of everything (0 to 100).

Spaces in names are written `%20`, as in `music=Battle%20music`.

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
| `src/Library/` | Indexes the songs of playlists and caches song metadata in `metadata-cache.json`. |
| `src/Player/` | The audio player, its decks (one per sound while two overlap), the shuffle queue and volume fades. |
| `src/Mixer/` | Plays all categories together. Each has a channel: one library and one player. |
| `src/MediaSession/` | Media keys and the system media overlay. |
| `src/Commands/` | The command palette commands, including those of each category, playlist and scene. |
| `src/Scenes/` | Saved scenes (`scenes.ts`), note buttons (`minstrel` code blocks) and `obsidian://minstrel` links. |
| `src/StatusBar/` | The status bar mini player. |
| `src/MixerPanel/` | The mixer panel (React), in the sidebar or above the status bar. |
| `src/PlaylistPicker/` | The search that the "Switch" commands open. |
| `src/Settings/` | The settings tab, what its buttons change (`edits.ts`), settings defaults and migrations from older versions. |
| `src/CategoryModal/`, `src/EditPlaylistModal/`, `src/EditSceneModal/` | The windows to add or edit categories, playlists and scenes. |
| `src/Categories.ts`, `src/Playlists.ts` | Helpers for finding categories, playlists and what they play. |
| `src/SongList/` | The song list view (React). |
| `src/React/` | What the React views share: access to the plugin and its stores, and icons. |
| `src/Utils/` | Shared helpers: music file lookup, the folders and songs of playlists (`sources.ts`), paths, the `Store` that shares state with the views, setting controls, and the few private Obsidian APIs the plugin uses (`obsidianInternals.ts`). |
| `test/` | Unit tests. |

When the shape of the saved settings changes, bump `SETTINGS_VERSION` in `src/Settings/settingsData.ts` and add a step to `migrateSettings()`, with a test.

## Credits

Based on [Soundscapes](https://github.com/andrewmcgivery/obsidian-soundscapes) by Andrew McGivery, released under the MIT license.
