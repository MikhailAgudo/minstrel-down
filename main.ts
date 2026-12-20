import {
	Plugin,
	debounce,
	setIcon,
	requestUrl,
	Notice,
	WorkspaceLeaf,
	TFile,
} from "obsidian";
import fs from "fs";
import path from "path";
import { parseBuffer } from "music-metadata";
import Observable from "src/Utils/Observable";
import { ReactView, SOUNDSCAPES_REACT_VIEW } from "./Views/ReactView";
import getVaultMusicFiles, {
	getMusicFileMimeType,
} from "src/Utils/getAllMusicFiles";
import { LocalMusicFile, LocalPlayerState } from "src/Types/Interfaces";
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
 * How many files are read and parsed for metadata at the same time while indexing.
 * Each file is loaded fully into memory to be parsed, so this caps peak memory use.
 */
const INDEX_CONCURRENCY = 4;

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
	reindexTimer: NodeJS.Timeout | null = null;
	recentTracks: number[] = [];
	historyPosition: number = -1;
	/**
	 * Metadata of every music file parsed this session, keyed by vault path.
	 * Lets re-indexes skip files that haven't changed instead of reading the whole library again.
	 */
	metadataCache: Map<string, LocalMusicFile> = new Map();
	musicIndexPromise: Promise<void> | null = null;

	async onload() {
		await this.loadSettings();

		this.currentTrackIndex = this.settings.currentTrackIndex; // Persist the current track when closing and opening
		this.settingsObservable = new Observable(this.settings);
		this.localPlayerStateObservable = new Observable({});
		this.debouncedSaveSettings = debounce(
			() => this.saveSettings(),
			500,
			true
		);

		// Seed the metadata cache with the persisted index so unchanged files aren't parsed again
		this.settings.myMusicIndex.forEach((song) => {
			if (song.mtime !== undefined && song.size !== undefined) {
				this.metadataCache.set(song.fullPath, song);
			}
		});
		this.registerEvent(
			this.app.vault.on("delete", (file) =>
				this.metadataCache.delete(file.path)
			)
		);
		this.registerEvent(
			this.app.vault.on("rename", (_file, oldPath) =>
				this.metadataCache.delete(oldPath)
			)
		);

		this.versionCheck();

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

			// Delay this so startup isn't impacted
			setTimeout(() => {
				this.indexMusicLibrary();
			}, 1000);
		}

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
		// Clear any timers if they exist
		if (this.reindexTimer) {
			clearTimeout(this.reindexTimer);
		}

		// Explicitly destroy the audio element to release all audio buffers
		// and prevent memory leaks after the plugin is disabled/reloaded.
		if (this.localPlayer) {
			this.releaseAudioSource();
		}
		this.metadataCache.clear();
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

	/******************************************************************************************************************/
	//#region Startup
	/******************************************************************************************************************/

	/**
	 * Check the local plugin version against github. If there is a new version, notify the user.
	 */
	async versionCheck() {
		const localVersion = process.env.PLUGIN_VERSION;
		const stableVersion = await requestUrl(
			"https://raw.githubusercontent.com/andrewmcgivery/obsidian-soundscapes/main/package.json"
		).then(async (res) => {
			if (res.status === 200) {
				const response = await res.json;
				return response.version;
			}
		});
		const betaVersion = await requestUrl(
			"https://raw.githubusercontent.com/andrewmcgivery/obsidian-soundscapes/beta/package.json"
		).then(async (res) => {
			if (res.status === 200) {
				const response = await res.json;
				return response.version;
			}
		});

		if (localVersion?.indexOf("beta") !== -1) {
			if (localVersion !== betaVersion) {
				new Notice(
					"There is a beta update available for the Soundscapes plugin. Please update to to the latest version to get the latest features!",
					0
				);
			}
		} else if (localVersion !== stableVersion) {
			new Notice(
				"There is an update available for the Soundscapes plugin. Please update to to the latest version to get the latest features!",
				0
			);
		}
	}

	/**
	 * Builds the metadata index for every music file in a folder.
	 *
	 * Files whose size and modified time haven't changed since they were last parsed come from the cache,
	 * so only new or changed files are read. Those are read a few at a time rather than all at once,
	 * because each one is loaded fully into memory to be parsed.
	 */
	async indexVaultFolder(folderPath: string): Promise<LocalMusicFile[]> {
		const files = getVaultMusicFiles(this.app, folderPath);
		const songs: LocalMusicFile[] = new Array(files.length);
		let nextFile = 0;

		const worker = async () => {
			while (nextFile < files.length) {
				const index = nextFile++;
				songs[index] = await this.getTrackMetadata(files[index]);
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

	/**
	 * Returns the metadata of one music file, from the cache when the file hasn't changed.
	 * A file that can't be parsed still gets an entry so one bad file doesn't break the whole index.
	 */
	async getTrackMetadata(file: TFile): Promise<LocalMusicFile> {
		const cached = this.metadataCache.get(file.path);
		if (
			cached &&
			cached.mtime === file.stat.mtime &&
			cached.size === file.stat.size
		) {
			return cached;
		}

		let song: LocalMusicFile = {
			fileName: file.name,
			fullPath: file.path,
			title: file.basename,
			artist: undefined,
			album: undefined,
			duration: undefined,
			mtime: file.stat.mtime,
			size: file.stat.size,
		};

		try {
			const arrayBuffer = await this.app.vault.readBinary(file);
			const mimeType =
				getMusicFileMimeType(file.extension) ?? "audio/mpeg";
			const metadata = await parseBuffer(
				new Uint8Array(arrayBuffer),
				mimeType,
				{ skipCovers: true }
			);

			song = {
				...song,
				title: metadata.common.title || file.basename,
				artist: metadata.common.artist,
				album: metadata.common.album,
				duration: metadata.format.duration,
			};
		} catch (error) {
			console.warn(
				`Soundscapes: Could not read metadata for ${file.path}`,
				error
			);
		}

		this.metadataCache.set(file.path, song);
		return song;
	}

	async indexCustomSoundscape(folderPath: string) {
		// Just a wrapper to use our generic indexVaultFolder
		return this.indexVaultFolder(folderPath);
	}

	/**
	 * Given a file path in settings, get all the music files in that folder.
	 * Convert those music files to a index of their music metadata.
	 * Finally, reschedule the next reindex based on settings.
	 */
	indexMusicLibrary(): Promise<void> {
		// If an index is already running, wait for that one instead of reading the library twice
		if (!this.musicIndexPromise) {
			this.musicIndexPromise = this.runMusicLibraryIndex().finally(
				() => {
					this.musicIndexPromise = null;
				}
			);
		}
		return this.musicIndexPromise;
	}

	async runMusicLibraryIndex() {
		const filePath = this.settings.myMusicFolderPath;

		// Clear any timers if they exist
		if (this.reindexTimer) {
			clearTimeout(this.reindexTimer);
		}

		if (filePath.trim() === "") {
			new Notice(
				"Please set music file path in settings to use My Music feature of Soundscapes.",
				0
			);
			return;
		}

		new Notice("Soundscapes: Indexing local music files...");

		const songs = await this.indexVaultFolder(filePath);

		// The user may have switched to a custom playlist while indexing.
		// Don't overwrite that playlist, and stop re-indexing My Music in the background.
		if (this.settings.soundscape !== SOUNDSCAPE_TYPE.MY_MUSIC) {
			return;
		}

		this.settings.myMusicIndex = songs;

		new Notice(
			`Soundscapes: Indexing complete. ${songs.length} songs were indexed.`
		);

		if (songs.length === 0) {
			new Notice(
				`Warning: Soundscapes found no songs at the configured file path.`
			);
		}

		this.saveSettings();

		// Reschedule index based on settings
		if (this.settings.reindexFrequency !== "never") {
			this.reindexTimer = setTimeout(
				() => this.indexMusicLibrary(),
				60000 * parseInt(this.settings.reindexFrequency)
			);
		}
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
		this.localPlayer.addEventListener("play", () => {
			this.onStateChange({ data: PLAYER_STATE.PLAYING });
		});
		this.localPlayer.addEventListener("pause", () => {
			this.onStateChange({ data: PLAYER_STATE.PAUSED });
		});
		this.localPlayer.addEventListener("ended", () => {
			this.onStateChange({ data: PLAYER_STATE.ENDED });
		});

		this.localPlayer.addEventListener("timeupdate", () => {
			this.updateLocalPlayerState({
				currentTime: this.localPlayer.currentTime,
			});
		});

		// Call onPlayerReady immediately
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

		this.volumeSlider.addEventListener(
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
	 * Changes the currently playing song when in My Music mode
	 * @param fileName
	 */
	changeMyMusicTrack(fileName: string) {
		this.currentTrackIndex = this.settings.myMusicIndex.findIndex(
			(song) => song.fileName === fileName
		);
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
	 */
	async changeSoundscape(soundscape: string) {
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
			await this.indexMusicLibrary();
			this.ribbonButton.show();
			// Pick a random starting track when shuffle is on, otherwise start at 0.
			this.currentTrackIndex = this.settings.myMusicShuffle
				? this.pickRandomTrackIndex()
				: 0;
		} else {
			this.ribbonButton.hide();
			// Periodic re-indexing only applies to My Music
			if (this.reindexTimer) {
				clearTimeout(this.reindexTimer);
				this.reindexTimer = null;
			}
		}

		this.onSoundscapeChange();
		this.saveSettings();
	}

	/******************************************************************************************************************/
	//#endregion Control Player
	/******************************************************************************************************************/

	/******************************************************************************************************************/
	//#region Events
	/******************************************************************************************************************/

	/**
	 * Once the player is ready, create the controls and play some music! (or not if autoplay is disabled)
	 */
	onPlayerReady() {
		this.createControls();
		this.onSoundscapeChange(this.settings.autoplay);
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

			if (tfile && tfile instanceof TFile) {
				this.localPlayer.src = this.app.vault.getResourcePath(tfile);
			}

			const artist = track.artist ? `- ${track.artist}` : "";
			this.nowPlaying.setText(`${track.title} ${artist}`);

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
	}

	/**
	 * Save data to disk, stored in data.json in plugin folder
	 */
	async saveSettings() {
		// Persist the current track index
		this.settings.currentTrackIndex = this.currentTrackIndex;

		this.settingsObservable.setValue(this.settings);
		await this.saveData(this.settings);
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
