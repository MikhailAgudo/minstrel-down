import {
	Plugin,
	debounce,
	setIcon,
	Notice,
	WorkspaceLeaf,
	TAbstractFile,
	TFile,
	TFolder,
	Debouncer,
} from "obsidian";
import Observable from "src/Utils/Observable";
import { ReactView, SOUNDSCAPES_REACT_VIEW } from "./Views/ReactView";
import getVaultMusicFiles, {
	isMusicFile,
	isPathInFolder,
} from "src/Utils/getAllMusicFiles";
import MetadataCache from "src/Library/MetadataCache";
import {
	LocalMusicFile,
	LocalPlayerState,
	PlaybackTime,
} from "src/Types/Interfaces";
import { PLAYER_STATE, SOUNDSCAPE_TYPE } from "src/Types/Enums";
import SOUNDSCAPES from "src/Soundscapes";
import {
	DEFAULT_SETTINGS,
	SoundscapesPluginSettings,
	SoundscapesSettingsTab,
} from "src/Settings/Settings";

/**
 * This allows a "live-reload" of Obsidian when developing the plugin.
 * Any changes to the code will force reload Obsidian.
 */
if (process.env.NODE_ENV === "development") {
	new EventSource("http://127.0.0.1:8000/esbuild").addEventListener(
		"change",
		() => location.reload()
	);
}

/**
 * How many files are parsed for metadata at the same time while indexing.
 */
const INDEX_CONCURRENCY = 4;

/**
 * How many tracks in a row may fail to play before the player stops instead of skipping again.
 */
const MAX_CONSECUTIVE_PLAYBACK_ERRORS = 5;

export default class SoundscapesPlugin extends Plugin {
	settings: SoundscapesPluginSettings;
	settingsObservable: Observable;
	localPlayerStateObservable: Observable;
	localPlayer: HTMLAudioElement;
	statusBarItem: HTMLElement;
	playButton: HTMLButtonElement;
	pauseButton: HTMLButtonElement;
	nextButton: HTMLButtonElement;
	previousButton: HTMLButtonElement;
	changeSoundscapeSelect: HTMLSelectElement;
	nowPlayingRoot: HTMLDivElement;
	nowPlaying: HTMLDivElement;
	volumeMutedIcon: HTMLDivElement;
	volumeLowIcon: HTMLDivElement;
	volumeHighIcon: HTMLDivElement;
	volumeSlider: HTMLInputElement;
	ribbonButton: HTMLElement;
	debouncedSaveSettings: Function;
	soundscapeType: SOUNDSCAPE_TYPE;
	currentTrackIndex: number = 0;
	recentTracks: number[] = [];
	historyPosition: number = -1;
	metadataCache: MetadataCache;
	/**
	 * The current playback position. Kept apart from localPlayerStateObservable because it changes several
	 * times a second, and only the seek bar needs it.
	 */
	playbackTimeObservable: Observable;
	consecutivePlaybackErrors: number = 0;
	musicIndexPromise: Promise<void> | null = null;
	musicIndexNotify: boolean = false;
	debouncedRefreshActivePlaylist: Debouncer<[], Promise<void>>;

	async onload() {
		await this.loadSettings();
		// Read before anything saves settings: the playlist isn't loaded yet, so a save would clear it
		const savedTrackPath = this.settings.currentTrackPath;

		// Fall back to a playlist that exists if the saved one was removed (or is an old Soundscapes preset)
		if (!this.isValidSoundscape(this.settings.soundscape)) {
			this.settings.soundscape = this.getFallbackSoundscape();
		}

		// Persist the current track when closing and opening. Prefer the saved path, since the index position
		// changes whenever files are added or removed.
		this.currentTrackIndex = this.settings.currentTrackIndex;
		this.settingsObservable = new Observable(this.settings);
		this.localPlayerStateObservable = new Observable({});
		this.playbackTimeObservable = new Observable({});
		this.debouncedSaveSettings = debounce(
			() => this.saveSettings(),
			500,
			true
		);

		// Song metadata lives in its own cache file rather than in data.json, so saving settings stays cheap.
		// Older versions kept the playlist in data.json: use it to fill the cache the first time.
		this.metadataCache = new MetadataCache(
			this.app,
			`${
				this.manifest.dir ??
				`${this.app.vault.configDir}/plugins/${this.manifest.id}`
			}/metadata-cache.json`
		);
		if (!(await this.metadataCache.load())) {
			this.metadataCache.seed(this.settings.myMusicIndex);
		}
		// The playlist is rebuilt from the vault (and the cache) once the layout is ready
		this.settings.myMusicIndex = [];

		this.debouncedRefreshActivePlaylist = debounce(
			() => this.refreshActivePlaylist(),
			2000,
			true
		);

		this.statusBarItem = this.addStatusBarItem();
		this.statusBarItem.addClass("soundscapesroot");
		this.createPlayer();

		this.registerView(
			SOUNDSCAPES_REACT_VIEW,
			(leaf) =>
				new ReactView(
					this,
					this.settingsObservable,
					this.localPlayerStateObservable,
					leaf
				)
		);

		this.ribbonButton = this.addRibbonIcon(
			"music",
			"Soundscapes: My Music",
			() => {
				this.OpenMyMusicView();
			}
		);
		this.ribbonButton.hide();

		// This adds a settings tab so the user can configure various aspects of the plugin
		this.addSettingTab(new SoundscapesSettingsTab(this.app, this));

		if (this.settings.soundscape === SOUNDSCAPE_TYPE.MY_MUSIC) {
			this.ribbonButton.show();
		}

		// Wait for the vault to finish loading before reading it. Vault events registered earlier would also
		// fire once for every file in the vault during startup.
		this.app.workspace.onLayoutReady(async () => {
			this.registerVaultEvents();
			await this.refreshActivePlaylist();
			this.restoreCurrentTrack(savedTrackPath);
			this.onSoundscapeChange(this.settings.autoplay);
		});

		// Adding commands to be run from command palette or bind a hotkey to them
		this.addCommand({
			id: "go-to-next-track",
			name: "Go to next track",
			callback: () => {
				this.next();
			},
		});

		this.addCommand({
			id: "go-to-previous-track",
			name: "Go to previous track",
			callback: () => {
				this.previous();
			},
		});

		this.addCommand({
			id: "Play/Pause",
			name: "Play/Pause current track",
			callback: () => {
				if (
					this.localPlayerStateObservable.getValue().playerState ===
					PLAYER_STATE.PLAYING
				) {
					this.pause();
				} else {
					this.play();
				}
			},
		});
	}

	onunload() {
		this.debouncedRefreshActivePlaylist?.cancel();

		// Explicitly destroy the audio element to release all audio buffers
		// and prevent memory leaks after the plugin is disabled/reloaded.
		if (this.localPlayer) {
			this.releaseAudioSource();
		}
		this.metadataCache?.flush();
	}

	/**
	 * Because we only have the id of the current soundscape, we need a helper function to get the soundscape itself when it's a custom one
	 * @returns
	 */
	getCurrentCustomSoundscape() {
		return this.settings.customSoundscapes.find(
			(soundscape) =>
				soundscape.id ===
				this.settings.soundscape.split(`${SOUNDSCAPE_TYPE.CUSTOM}_`)[1]
		);
	}

	isCustomSoundscape(soundscape: string) {
		return soundscape.startsWith(`${SOUNDSCAPE_TYPE.CUSTOM}_`);
	}

	/**
	 * Whether a soundscape id still points at something the player can play:
	 * My Music, or a custom playlist that exists and has a folder.
	 */
	isValidSoundscape(soundscape: string) {
		if (soundscape === SOUNDSCAPE_TYPE.MY_MUSIC) {
			return true;
		}
		return this.settings.customSoundscapes.some(
			(customSoundscape) =>
				customSoundscape.folder &&
				soundscape === `${SOUNDSCAPE_TYPE.CUSTOM}_${customSoundscape.id}`
		);
	}

	/**
	 * The soundscape to switch to when the current one is gone: the first custom playlist, otherwise My Music.
	 */
	getFallbackSoundscape() {
		const firstCustomSoundscape = this.settings.customSoundscapes.find(
			(customSoundscape) => customSoundscape.folder
		);
		return firstCustomSoundscape
			? `${SOUNDSCAPE_TYPE.CUSTOM}_${firstCustomSoundscape.id}`
			: SOUNDSCAPE_TYPE.MY_MUSIC;
	}

	/**
	 * Points currentTrackIndex at the track with the given path, if it's in the current index.
	 * Otherwise keeps the current index, or resets it to 0 when it's out of range.
	 */
	restoreCurrentTrack(trackPath: string | undefined) {
		const index = trackPath
			? this.settings.myMusicIndex.findIndex(
					(song) => song.fullPath === trackPath
			  )
			: -1;

		if (index !== -1) {
			this.currentTrackIndex = index;
		} else if (!this.settings.myMusicIndex[this.currentTrackIndex]) {
			this.currentTrackIndex = 0;
		}
	}

	/**
	 * Replaces the playing index with a freshly built one while keeping the current track selected.
	 * Shuffle history stores positions in the index, so it's reset when the order of songs changed.
	 */
	replaceTrackIndex(songs: LocalMusicFile[]) {
		const currentTrackPath =
			this.settings.myMusicIndex[this.currentTrackIndex]?.fullPath;
		const oldIndex = this.settings.myMusicIndex;
		const orderChanged =
			oldIndex.length !== songs.length ||
			oldIndex.some((song, index) => song.fullPath !== songs[index].fullPath);

		this.settings.myMusicIndex = songs;
		this.restoreCurrentTrack(currentTrackPath);

		if (orderChanged) {
			this.recentTracks = [];
			this.historyPosition = -1;
		}
	}

	/**
	 * The folder the selected playlist plays from, or null when there is none.
	 */
	getActiveFolder(): string | null {
		if (this.settings.soundscape === SOUNDSCAPE_TYPE.MY_MUSIC) {
			return this.settings.myMusicFolderPath.trim() || null;
		}
		return this.getCurrentCustomSoundscape()?.folder || null;
	}

	/**
	 * Re-index the selected playlist's folder without interrupting the track that's playing.
	 * Only new or changed files are parsed; the rest come from the metadata cache.
	 */
	async refreshActivePlaylist() {
		if (this.settings.soundscape === SOUNDSCAPE_TYPE.MY_MUSIC) {
			await this.indexMusicLibrary({ notify: false });
			return;
		}

		const soundscape = this.settings.soundscape;
		const customSoundscape = this.getCurrentCustomSoundscape();
		if (!customSoundscape || !customSoundscape.folder) {
			return;
		}

		const songs = await this.indexCustomSoundscape(customSoundscape.folder);

		// The user may have switched playlists while indexing
		if (this.settings.soundscape !== soundscape) {
			return;
		}

		this.replaceTrackIndex(songs);
		this.debouncedSaveSettings();
	}

	/**
	 * Re-index the selected playlist because the user asked to, with progress notices.
	 */
	async reindexNow() {
		if (this.settings.soundscape === SOUNDSCAPE_TYPE.MY_MUSIC) {
			await this.indexMusicLibrary({ notify: true });
			return;
		}

		await this.refreshActivePlaylist();
		new Notice(
			`Soundscapes: Indexing complete. ${this.settings.myMusicIndex.length} songs were indexed.`
		);
	}

	/**
	 * Keep the playlist in sync with the vault: music files added, removed, changed or moved in the playing
	 * folder update the playlist a moment later, instead of re-scanning the whole folder on a timer.
	 */
	registerVaultEvents() {
		const { vault } = this.app;

		this.registerEvent(
			vault.on("create", (file) => this.onVaultChange(file, file.path))
		);
		this.registerEvent(
			vault.on("modify", (file) => this.onVaultChange(file, file.path))
		);
		this.registerEvent(
			vault.on("delete", (file) => {
				this.metadataCache.delete(file.path);
				this.onVaultChange(file, file.path);
			})
		);
		this.registerEvent(
			vault.on("rename", (file, oldPath) => {
				this.metadataCache.rename(oldPath, file.path);
				if (file instanceof TFolder) {
					this.updateFoldersAfterRename(oldPath, file.path);
				}
				this.onVaultChange(file, file.path, oldPath);
			})
		);
	}

	/**
	 * Schedules a playlist refresh when a music file or folder changed in (or around) the playing folder.
	 */
	onVaultChange(file: TAbstractFile, ...paths: string[]) {
		if (!(file instanceof TFolder) && !isMusicFile(file)) {
			return;
		}

		const activeFolder = this.getActiveFolder();
		if (activeFolder === null) {
			return;
		}

		const affectsPlaylist = paths.some(
			(path) =>
				isPathInFolder(path, activeFolder) ||
				// A folder containing the playlist folder was moved or deleted
				(file instanceof TFolder && isPathInFolder(activeFolder, path))
		);

		if (affectsPlaylist) {
			this.debouncedRefreshActivePlaylist();
		}
	}

	/**
	 * Playlists store their folder as a path. When a folder is renamed or moved, point every playlist
	 * (and the My Music path) that used it, or a folder inside it, at the new location.
	 */
	updateFoldersAfterRename(oldPath: string, newPath: string) {
		const moveFolder = (folder: string) =>
			folder === oldPath || folder.startsWith(`${oldPath}/`)
				? newPath + folder.slice(oldPath.length)
				: folder;

		let changed = false;

		this.settings.customSoundscapes.forEach((customSoundscape) => {
			const folder = moveFolder(customSoundscape.folder);
			if (folder !== customSoundscape.folder) {
				customSoundscape.folder = folder;
				changed = true;
			}
		});

		const myMusicFolderPath = moveFolder(this.settings.myMusicFolderPath);
		if (myMusicFolderPath !== this.settings.myMusicFolderPath) {
			this.settings.myMusicFolderPath = myMusicFolderPath;
			changed = true;
		}

		if (changed) {
			this.saveSettings();
		}
	}

	/******************************************************************************************************************/
	//#region Startup
	/******************************************************************************************************************/

	/**
	 * Builds the metadata index for every music file in a folder.
	 *
	 * Files whose size and modified time haven't changed since they were last parsed come from the cache,
	 * so only new or changed files are read, a few at a time.
	 */
	async indexVaultFolder(folderPath: string): Promise<LocalMusicFile[]> {
		const files = getVaultMusicFiles(this.app, folderPath);
		const songs: LocalMusicFile[] = new Array(files.length);
		let nextFile = 0;

		const worker = async () => {
			while (nextFile < files.length) {
				const index = nextFile++;
				songs[index] = await this.metadataCache.get(files[index]);
			}
		};

		await Promise.all(
			Array.from(
				{ length: Math.min(INDEX_CONCURRENCY, files.length) },
				worker
			)
		);

		return songs;
	}

	async indexCustomSoundscape(folderPath: string) {
		// Just a wrapper to use our generic indexVaultFolder
		return this.indexVaultFolder(folderPath);
	}

	/**
	 * Given a file path in settings, get all the music files in that folder.
	 * Convert those music files to a index of their music metadata.
	 *
	 * @param notify show progress notices. Used when the user asked for the index; background refreshes are quiet.
	 */
	indexMusicLibrary({ notify = true } = {}): Promise<void> {
		this.musicIndexNotify = this.musicIndexNotify || notify;

		// If an index is already running, wait for that one instead of reading the library twice
		if (!this.musicIndexPromise) {
			this.musicIndexPromise = this.runMusicLibraryIndex().finally(
				() => {
					this.musicIndexPromise = null;
					this.musicIndexNotify = false;
				}
			);
		}
		return this.musicIndexPromise;
	}

	async runMusicLibraryIndex() {
		const filePath = this.settings.myMusicFolderPath;

		if (filePath.trim() === "") {
			if (this.musicIndexNotify) {
				new Notice(
					"Please set music file path in settings to use My Music feature of Soundscapes."
				);
			}
			return;
		}

		if (this.musicIndexNotify) {
			new Notice("Soundscapes: Indexing local music files...");
		}

		const songs = await this.indexVaultFolder(filePath);

		// The user may have switched to a custom playlist while indexing. Don't overwrite that playlist.
		if (this.settings.soundscape !== SOUNDSCAPE_TYPE.MY_MUSIC) {
			return;
		}

		this.replaceTrackIndex(songs);

		if (this.musicIndexNotify) {
			new Notice(
				`Soundscapes: Indexing complete. ${songs.length} songs were indexed.`
			);

			if (songs.length === 0) {
				new Notice(
					`Warning: Soundscapes found no songs at the configured file path.`
				);
			}
		}

		this.debouncedSaveSettings();
	}

	/******************************************************************************************************************/
	//#endregion Startup
	/******************************************************************************************************************/

	/******************************************************************************************************************/
	//#region Create UI Elements
	/******************************************************************************************************************/

	/**
	 * Opens react view of MyMusic
	 */
	async OpenMyMusicView() {
		const { workspace } = this.app;

		let leaf: WorkspaceLeaf | null = null;
		const leaves = workspace.getLeavesOfType(SOUNDSCAPES_REACT_VIEW);

		if (leaves.length > 0) {
			// A leaf with our view already exists, use that
			leaf = leaves[0];
		} else {
			// Our view could not be found in the workspace, create a new leaf for it
			leaf = workspace.getLeaf(true);
			await leaf.setViewState({
				type: SOUNDSCAPES_REACT_VIEW,
				active: true,
			});
		}

		// "Reveal" the leaf in case it is in a collapsed sidebar
		workspace.revealLeaf(leaf);
	}

	/**
	 * Create the local player
	 */
	createPlayer() {
		// Create div to insert the video into
		this.statusBarItem.createEl("div", {
			attr: { id: "player" },
			cls: "soundscapesroot-player",
		});

		// Create local media player and listen to events
		this.localPlayer = new Audio();
		this.localPlayer.volume = this.settings.volume / 100;
		this.registerDomEvent(this.localPlayer, "play", () => {
			this.onStateChange({ data: PLAYER_STATE.PLAYING });
		});
		this.registerDomEvent(this.localPlayer, "pause", () => {
			this.onStateChange({ data: PLAYER_STATE.PAUSED });
		});
		this.registerDomEvent(this.localPlayer, "ended", () => {
			this.onStateChange({ data: PLAYER_STATE.ENDED });
		});

		this.registerDomEvent(this.localPlayer, "timeupdate", () => {
			const playbackTime: PlaybackTime = {
				currentTime: this.localPlayer.currentTime,
			};
			this.playbackTimeObservable.setValue(playbackTime);
		});

		// The tag duration can be missing or wrong, so publish the real one once the file is loaded
		this.registerDomEvent(this.localPlayer, "durationchange", () => {
			const duration = this.localPlayer.duration;
			this.updateLocalPlayerState({
				duration: Number.isFinite(duration) ? duration : undefined,
			});
		});

		this.registerDomEvent(this.localPlayer, "playing", () => {
			this.consecutivePlaybackErrors = 0;
		});

		this.registerDomEvent(this.localPlayer, "error", () =>
			this.onPlaybackError()
		);

		this.onPlayerReady();
	}

	/**
	 * Create all the UI elements
	 */
	createControls() {
		// Previous Button
		this.previousButton = this.statusBarItem.createEl("button", {
			cls: "soundscapesroot-previousbutton",
		});
		setIcon(this.previousButton, "skip-back");
		this.previousButton.onclick = () => this.previous();

		// Play Button
		this.playButton = this.statusBarItem.createEl("button", {});
		setIcon(this.playButton, "play");
		this.playButton.onclick = () => this.play();

		// Pause Button
		this.pauseButton = this.statusBarItem.createEl("button", {});
		setIcon(this.pauseButton, "pause");
		this.pauseButton.onclick = () => this.pause();

		// Next Button
		this.nextButton = this.statusBarItem.createEl("button", {
			cls: "soundscapesroot-nextbutton",
		});
		setIcon(this.nextButton, "skip-forward");
		this.nextButton.onclick = () => this.next();

		// Change Soundscape Button
		const changeSoundscapeButton = this.statusBarItem.createEl("button", {
			cls: "soundscapesroot-changesoundscapebutton",
		});
		setIcon(changeSoundscapeButton, "list-music");
		this.changeSoundscapeSelect = changeSoundscapeButton.createEl(
			"select",
			{
				cls: "soundscapesroot-changesoundscapeselect",
				attr: {
					id: "soundscapesroot-changesoundscapeselect",
				},
			}
		);
		this.populateChangeSoundscapeButton();

		// Now Playing
		this.nowPlayingRoot = this.statusBarItem.createEl("div", {
			cls: "soundscapesroot-nowplaying",
		});
		this.nowPlaying = this.nowPlayingRoot.createEl("div", {
			cls: "soundscapesroot-nowplaying-text",
		});
		this.toggleNowPlayingScroll();

		// Volume control
		const volumeIcons = this.statusBarItem.createEl("div", {
			cls: "soundscapesroot-volumeIcons",
		});

		this.volumeMutedIcon = volumeIcons.createEl("div", {
			cls: "soundscapesroot-volumeIcons-iconmuted",
		});
		setIcon(this.volumeMutedIcon, "volume-x");

		this.volumeLowIcon = volumeIcons.createEl("div", {
			cls: "soundscapesroot-volumeIcons-iconlow",
		});
		setIcon(this.volumeLowIcon, "volume-1");

		this.volumeHighIcon = volumeIcons.createEl("div", {
			cls: "soundscapesroot-volumeIcons-iconhigh",
		});
		setIcon(this.volumeHighIcon, "volume-2");

		this.volumeSlider = this.statusBarItem.createEl("input", {
			attr: {
				type: "range",
				min: 0,
				max: 100,
				value: this.settings.volume,
			},
		});
		// Create a virtual event object
		this.onVolumeChange({ target: { value: this.settings.volume } });

		this.registerDomEvent(
			this.volumeSlider,
			"input",
			this.onVolumeChange.bind(this)
		);
	}

	/**
	 * Populates the dropdown on the miniplayer with all available soundscapes
	 */
	populateChangeSoundscapeButton() {
		this.changeSoundscapeSelect.replaceChildren();

		Object.values(SOUNDSCAPES).forEach((soundscape) => {
			this.changeSoundscapeSelect.createEl("option", {
				text: soundscape.name,
				value: soundscape.id,
			});
		});

		this.settings.customSoundscapes.forEach((customSoundscape) => {
			if (customSoundscape.folder) {
				this.changeSoundscapeSelect.createEl("option", {
					text: customSoundscape.name,
					value: `${SOUNDSCAPE_TYPE.CUSTOM}_${customSoundscape.id}`,
				});
			}
		});

		this.changeSoundscapeSelect.createEl("option", {
			text: "My Music",
			value: SOUNDSCAPE_TYPE.MY_MUSIC,
		});

		this.changeSoundscapeSelect.value = this.settings.soundscape;

		this.changeSoundscapeSelect.onchange = (event: Event) => {
			this.changeSoundscape(
				(event?.target as HTMLSelectElement).value
			);
		};
	}

	/******************************************************************************************************************/
	//#endregion Create UI Elements
	/******************************************************************************************************************/

	/******************************************************************************************************************/
	//#region Control Player
	/******************************************************************************************************************/

	/**
	 * Plays the current track. When it's a live video, attempt to jump to the "live" portion.
	 */
	play() {
		// If we don't currently have an audio source because we recently changed folders but now we do have an index, play the first song
		if (
			!this.localPlayer.getAttribute("src") &&
			this.settings.myMusicIndex.length > 0
		) {
			if (!this.settings.myMusicIndex[this.currentTrackIndex]) {
				this.currentTrackIndex = 0;
			}
			this.onSoundscapeChange(true);
		} else if (this.localPlayer.error) {
			// The loaded track failed to load while paused
			this.skipUnplayableTrack();
		} else {
			this.playAudio();
		}
	}

	/**
	 * Pause the current track.
	 */
	pause() {
		this.localPlayer.pause();
	}

	/**
	 * Skip to the previous track.
	 */
	previous() {
		// Are we in shuffle mode?
		if (this.settings.myMusicShuffle) {
			if (this.historyPosition > 0) {
				this.historyPosition--;
				this.currentTrackIndex = this.recentTracks[this.historyPosition];
			} else {
				// If no history, just pick a random track
				this.next();
				return;
			}
		} else {
			// Not in shuffle mode, go to previous song
			if (this.currentTrackIndex === 0) {
				this.currentTrackIndex =
					this.settings.myMusicIndex.length - 1;
			} else {
				this.currentTrackIndex--;
			}
		}
		this.onSoundscapeChange();
	}

	/**
	 * Skip to the next track.
	 */
	next() {
		// Are we in shuffle mode?
		if (this.settings.myMusicShuffle) {
			// If we are navigating history and not at the end
			if (this.historyPosition >= 0 && this.historyPosition < this.recentTracks.length - 1) {
				this.historyPosition++;
				this.currentTrackIndex = this.recentTracks[this.historyPosition];
			} else {
				// Generate a true random song using the shared helper
				if (this.settings.myMusicIndex.length > 0) {
					this.currentTrackIndex = this.pickRandomTrackIndex();
				}
			}
		} else {
			// Not in shuffle mode, go to next song
			if (this.settings.myMusicIndex[this.currentTrackIndex + 1]) {
				this.currentTrackIndex++;
			} else {
				this.currentTrackIndex = 0;
			}
		}
		this.onSoundscapeChange();
	}

	/**
	 * Picks a random track index that has not been played in the last 10 songs.
	 * This is the single source of truth for shuffle randomization — used by
	 * both next() and changeSoundscape() so the logic only lives in one place.
	 * Returns 0 if the index is empty.
	 */
	pickRandomTrackIndex(): number {
		const totalSongs = this.settings.myMusicIndex.length;
		if (totalSongs === 0) return 0;

		// We don't want to repeat a song within the last 10 songs (or totalSongs - 1 if smaller)
		const recentLimit = Math.min(10, totalSongs - 1);
		const recentSet = new Set(this.recentTracks.slice(-recentLimit));

		let newIndex = Math.floor(Math.random() * totalSongs);
		// Fallback counter to prevent infinite loops in edge cases (e.g. tiny playlists)
		let attempts = 0;
		while (recentSet.has(newIndex) && attempts < 50) {
			newIndex = Math.floor(Math.random() * totalSongs);
			attempts++;
		}

		this.recentTracks.push(newIndex);
		// Cap history at 50 entries to prevent memory growth over long sessions
		if (this.recentTracks.length > 50) {
			this.recentTracks.shift();
		}
		this.historyPosition = this.recentTracks.length - 1;

		return newIndex;
	}

	/**
	 * Seek to a specific spot in the song
	 * @param time
	 */
	seek(time: number) {
		this.localPlayer.currentTime = time;
	}

	/**
	 * Seek to a fraction (0 to 1) of the current track.
	 * Uses the duration reported by the audio element, falling back to the duration from the file's tags.
	 */
	seekToFraction(fraction: number) {
		const duration = Number.isFinite(this.localPlayer.duration)
			? this.localPlayer.duration
			: this.settings.myMusicIndex[this.currentTrackIndex]?.duration;
		if (!duration) {
			return;
		}
		this.seek(Math.min(Math.max(fraction, 0), 1) * duration);
	}

	/**
	 * The audio element failed to load or decode the current track (for example a corrupt or unsupported file).
	 */
	onPlaybackError() {
		// Errors from releasing the source (no src attribute) aren't real failures.
		// If the track was only loaded and not playing (for example at startup without autoplay),
		// leave it: play() skips it once the user presses play.
		if (!this.localPlayer.getAttribute("src") || this.localPlayer.paused) {
			return;
		}
		this.skipUnplayableTrack();
	}

	/**
	 * Skip a track that can't be played (missing, moved, or unsupported file),
	 * unless several tracks in a row have failed, which would otherwise loop forever.
	 */
	skipUnplayableTrack() {
		const track = this.settings.myMusicIndex[this.currentTrackIndex];
		console.warn(
			`Soundscapes: Could not play ${track?.fullPath}`,
			this.localPlayer.error
		);

		this.consecutivePlaybackErrors++;
		const maxErrors = Math.min(
			this.settings.myMusicIndex.length,
			MAX_CONSECUTIVE_PLAYBACK_ERRORS
		);

		if (this.consecutivePlaybackErrors >= maxErrors) {
			this.consecutivePlaybackErrors = 0;
			new Notice(
				"Soundscapes: Stopped playback because several tracks in a row could not be played."
			);
			this.releaseAudioSource();
			this.onStateChange({ data: PLAYER_STATE.PAUSED });
			return;
		}

		new Notice(
			`Soundscapes: Skipped "${track?.title ?? track?.fileName}" because it could not be played.`
		);
		this.next();
	}

	/**
	 * Changes the currently playing song when in My Music mode
	 * @param fullPath the track's vault path. File names alone aren't unique across subfolders.
	 */
	changeMyMusicTrack(fullPath: string) {
		const index = this.settings.myMusicIndex.findIndex(
			(song) => song.fullPath === fullPath
		);
		if (index === -1) {
			return;
		}
		this.currentTrackIndex = index;
		this.onSoundscapeChange();
	}

	/**
	 * Turn on shuffle mode. When we toggle it on, reset the history.
	 */
	toggleShuffle() {
		this.settings.myMusicShuffle = !this.settings.myMusicShuffle;
		this.saveSettings();

		if (this.settings.myMusicShuffle) {
			this.recentTracks = [];
			this.historyPosition = -1;
		}
	}

	/**
	 * Either enables or disables song title scrolling on the mini player depending on the user's settings
	 */
	toggleNowPlayingScroll() {
		if (this.settings.scrollSongTitle) {
			this.nowPlayingRoot.removeClass(
				"soundscapesroot-nowplaying--noscroll"
			);
		} else {
			this.nowPlayingRoot.addClass(
				"soundscapesroot-nowplaying--noscroll"
			);
		}
	}

	/**
	 * Changes the currently playing soundscape and triggers other downstream side effects
	 * @param soundscape
	 * @param autoplay whether to start playing the new soundscape right away
	 */
	async changeSoundscape(soundscape: string, autoplay = true) {
		this.settings.soundscape = soundscape;
		this.recentTracks = [];
		this.historyPosition = -1;

		if (this.settings.soundscape.startsWith(`${SOUNDSCAPE_TYPE.CUSTOM}_`)) {
			const customSoundscape = this.getCurrentCustomSoundscape();
			if (customSoundscape && customSoundscape.folder) {
				const songs = await this.indexCustomSoundscape(
					customSoundscape.folder
				);
				this.settings.myMusicIndex = songs;
			}
			// Pick a random starting track when shuffle is on, otherwise start at 0.
			// This ensures the first song on playlist load is not always the same.
			this.currentTrackIndex = this.settings.myMusicShuffle
				? this.pickRandomTrackIndex()
				: 0;
		}

		if (this.settings.soundscape === SOUNDSCAPE_TYPE.MY_MUSIC) {
			await this.indexMusicLibrary({ notify: true });
			this.ribbonButton.show();
			// Pick a random starting track when shuffle is on, otherwise start at 0.
			this.currentTrackIndex = this.settings.myMusicShuffle
				? this.pickRandomTrackIndex()
				: 0;
		} else {
			this.ribbonButton.hide();
		}

		this.onSoundscapeChange(autoplay);
		this.saveSettings();
	}

	/******************************************************************************************************************/
	//#endregion Control Player
	/******************************************************************************************************************/

	/******************************************************************************************************************/
	//#region Events
	/******************************************************************************************************************/

	/**
	 * Once the player is ready, create the controls. The first track is loaded once the vault is ready
	 * and the playlist has been indexed (see onload).
	 */
	onPlayerReady() {
		this.createControls();
		this.onStateChange({ data: PLAYER_STATE.PAUSED });
	}

	/**
	 * Update the UI when the state of the video changes
	 */
	onStateChange({ data: state }: { data: PLAYER_STATE }) {
		this.previousButton.show();
		this.nextButton.show();

		switch (state) {
			case PLAYER_STATE.UNSTARTED:
				this.playButton.show();
				this.pauseButton.hide();
				break;
			case PLAYER_STATE.PLAYING:
				this.playButton.hide();
				this.pauseButton.show();
				this.updateLocalPlayerState({
					currentTrack:
						this.settings.myMusicIndex[this.currentTrackIndex],
					playerState: PLAYER_STATE.PLAYING,
				});
				break;
			case PLAYER_STATE.PAUSED:
				this.playButton.show();
				this.pauseButton.hide();
				this.updateLocalPlayerState({
					currentTrack:
						this.settings.myMusicIndex[this.currentTrackIndex],
					playerState: PLAYER_STATE.PAUSED,
				});
				break;
			case PLAYER_STATE.ENDED:
				this.next();
		}
	}

	/**
	 * When we change the volume (usually via the slider), update the player volume, the UI, and save the current volume to settings
	 */
	onVolumeChange(e: any) {
		const volume = parseInt(e.target.value);
		this.volumeSlider.value = e.target.value;
		this.localPlayer.volume = volume / 100; // Audio object expects 0-1

		if (volume === 0) {
			this.volumeMutedIcon.show();
			this.volumeLowIcon.hide();
			this.volumeHighIcon.hide();
		} else if (volume <= 50) {
			this.volumeMutedIcon.hide();
			this.volumeLowIcon.show();
			this.volumeHighIcon.hide();
		} else {
			this.volumeMutedIcon.hide();
			this.volumeLowIcon.hide();
			this.volumeHighIcon.show();
		}

		this.settings.volume = volume;
		// Debounce saves of volume change so we don't hammer the users hard drive
		// However, update the observable immediately to keep UI up to date
		this.settingsObservable.setValue(this.settings);
		this.debouncedSaveSettings();
	}

	/**
	 * Play the selected soundscape!
	 *
	 * When in My Music mode, the song content is read from the file and base64ed. This is because electron blocks
	 * local file paths from being used in the Audio element.
	 */
	onSoundscapeChange(autoplay = true) {
		if (this.settings.soundscape.startsWith(`${SOUNDSCAPE_TYPE.CUSTOM}_`)) {
			this.soundscapeType = SOUNDSCAPE_TYPE.CUSTOM;
		} else {
			this.soundscapeType = SOUNDSCAPE_TYPE.MY_MUSIC;
		}

		const track = this.settings.myMusicIndex[this.currentTrackIndex];

		if (track) {
			const tfile = this.app.vault.getAbstractFileByPath(track.fullPath);

			// Release the previous track's media resources before loading the next one
			this.releaseAudioSource();

			const artist = track.artist ? `- ${track.artist}` : "";
			this.nowPlaying.setText(`${track.title} ${artist}`);

			if (tfile && tfile instanceof TFile) {
				this.localPlayer.src = this.app.vault.getResourcePath(tfile);
			} else if (autoplay) {
				// The file was moved or deleted since the playlist was indexed
				this.skipUnplayableTrack();
				return;
			}

			if (autoplay) {
				this.playAudio();
			} else {
				// Need to manually send this cause the state won't be set otherwise
				this.onStateChange({ data: PLAYER_STATE.PAUSED });
			}
		} else {
			// We don't have a track (still indexing or empty index)
			// Reset the player
			this.releaseAudioSource();
			this.nowPlaying.setText("");
			this.onStateChange({ data: PLAYER_STATE.PAUSED });
		}

		this.statusBarItem.addClass("soundscapesroot--hideyoutube");

		// Keep miniplayer's soundscape selection button up to date
		this.changeSoundscapeSelect.value = this.settings.soundscape;

		// Debounced so skipping through tracks doesn't rewrite data.json (which holds the whole index) every time
		this.debouncedSaveSettings();
	}

	/**
	 * Stops the player and drops its current source so Chromium frees the decoder and buffered audio.
	 * Setting src to "" doesn't do this: it points the player at the page URL instead.
	 */
	releaseAudioSource() {
		this.localPlayer.pause();
		this.localPlayer.removeAttribute("src");
		this.localPlayer.load();
	}

	/**
	 * play() returns a promise that rejects when playback is interrupted (for example by skipping tracks quickly).
	 * Those rejections are expected, so don't let them pile up as unhandled errors.
	 */
	playAudio() {
		this.localPlayer.play().catch((error: DOMException) => {
			if (error?.name !== "AbortError") {
				console.warn("Soundscapes: Could not play track", error);
			}
		});
	}

	/******************************************************************************************************************/
	//#endregion Events
	/******************************************************************************************************************/

	/******************************************************************************************************************/
	//#region Settings and State
	/******************************************************************************************************************/

	/**
	 * Load data from disk, stored in data.json in plugin folder
	 */
	async loadSettings() {
		const data = (await this.loadData()) || {};
		this.settings = Object.assign({}, DEFAULT_SETTINGS, data);
		// Replaced by vault events in this version
		delete (this.settings as unknown as Record<string, unknown>)
			.reindexFrequency;
	}

	/**
	 * Save data to disk, stored in data.json in plugin folder
	 */
	async saveSettings() {
		// Persist the current track index
		this.settings.currentTrackIndex = this.currentTrackIndex;
		// The playlist is empty while it is still being indexed at startup: keep the saved track then
		if (this.settings.myMusicIndex.length > 0) {
			this.settings.currentTrackPath =
				this.settings.myMusicIndex[this.currentTrackIndex]?.fullPath;
		}

		this.settingsObservable.setValue(this.settings);

		// The playlist is rebuilt from the vault and the metadata cache, so it isn't written to data.json
		const { myMusicIndex, ...persistedSettings } = this.settings;
		await this.saveData(persistedSettings);
	}

	/**
	 * Merges the update object with the existing local player state
	 * @param updateObject
	 */
	updateLocalPlayerState(updateObject: LocalPlayerState) {
		this.localPlayerStateObservable.setValue({
			...this.localPlayerStateObservable.getValue(),
			...updateObject,
		});
	}

	/******************************************************************************************************************/
	//#endregion Settings and State
	/******************************************************************************************************************/
}
