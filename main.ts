import {
	Debouncer,
	Notice,
	Plugin,
	TAbstractFile,
	TFolder,
	WorkspaceLeaf,
	debounce,
} from "obsidian";
import { SONG_LIST_VIEW_TYPE, SongListView } from "src/SongList/SongListView";
import Library from "src/Library/Library";
import MetadataCache from "src/Library/MetadataCache";
import MediaSessionControls from "src/MediaSession/MediaSessionControls";
import Player from "src/Player/Player";
import StatusBarControls from "src/StatusBar/StatusBarControls";
import PlaylistSuggestModal from "src/PlaylistPicker/PlaylistSuggestModal";
import {
	clampVolume,
	findPlaylistByName,
	getPlayablePlaylists,
	getPlaylistVolumeFraction,
	isValidPlaylistId,
	renameFolderInPlaylists,
} from "src/Playlists";
import SceneButton from "src/Scenes/SceneButton";
import { Scene, sceneFromParams } from "src/Scenes/scene";
import {
	MinstrelSettings,
	migrateSettings,
} from "src/Settings/settingsData";
import { MinstrelSettingsTab } from "src/Settings/Settings";
import Store from "src/Utils/Store";

/**
 * This allows a "live-reload" of Obsidian when developing the plugin.
 * Any changes to the code will force reload Obsidian. Removed from production builds.
 */
if (process.env.NODE_ENV === "development") {
	new EventSource("http://127.0.0.1:8000/esbuild").addEventListener(
		"change",
		() => location.reload()
	);
}

/** How much the volume commands change the volume */
const VOLUME_STEP = 5;

/** Not part of the public API: used to drop the command of a removed playlist */
interface CommandRegistry {
	commands?: { removeCommand?(id: string): void };
}

/**
 * Wires the plugin together:
 * - `library` keeps the selected playlist's songs in sync with the vault, and `player` plays them,
 * - `ambienceLibrary` and `ambiencePlayer` do the same for the ambience playing under the music,
 * - `statusBar` is the mini player,
 * - the song list view (React), the settings tab, note buttons and links read and change state through
 *   this class.
 */
export default class MinstrelPlugin extends Plugin {
	settings!: MinstrelSettings;
	/** Published copy of the settings, for the React view and note buttons */
	settingsStore!: Store<MinstrelSettings>;
	library!: Library;
	player!: Player;
	ambienceLibrary!: Library;
	ambiencePlayer!: Player;
	statusBar!: StatusBarControls;
	/** Mutes the music and the ambience until unmuted. Not saved: Obsidian always starts unmuted. */
	muted = false;
	private metadataCache!: MetadataCache;
	private saveSettingsSoon!: Debouncer<[], Promise<void>>;
	/** "Play playlist: ..." commands, by command id, with the name they were registered with */
	private playlistCommands = new Map<string, string>();

	async onload() {
		const { settings, legacyIndex, legacyTrackIndex, changed } =
			migrateSettings(await this.loadData());
		this.settings = settings;
		this.settingsStore = new Store({ ...settings });
		this.saveSettingsSoon = debounce(() => this.saveSettings(), 500, true);

		// Song metadata lives in its own cache file rather than in data.json, so saving settings stays cheap.
		// The first time, it's filled from the index older versions kept in data.json.
		this.metadataCache = new MetadataCache(
			this.app,
			`${
				this.manifest.dir ??
				`${this.app.vault.configDir}/plugins/${this.manifest.id}`
			}/metadata-cache.json`
		);
		if (!(await this.metadataCache.load())) {
			this.metadataCache.seed(legacyIndex);
		}
		this.register(() => this.metadataCache.flush());

		this.library = this.addChild(
			new Library({
				app: this.app,
				settings: () => this.settings,
				metadataCache: this.metadataCache,
				getPlaylistId: () => this.settings.playlist,
				label: "playlist",
			})
		);
		this.player = this.addChild(
			new Player({
				app: this.app,
				library: this.library,
				isShuffled: () => this.settings.shuffle,
				getVolume: () => this.getMusicVolume(),
				getFadeDuration: () => this.settings.fadeDuration,
				onTrackChanged: () => this.onTrackChanged(),
			})
		);
		this.addChild(new MediaSessionControls(this.player));

		this.ambienceLibrary = this.addChild(
			new Library({
				app: this.app,
				settings: () => this.settings,
				metadataCache: this.metadataCache,
				getPlaylistId: () => this.settings.ambiencePlaylist,
				label: "ambience",
			})
		);
		this.ambiencePlayer = this.addChild(
			new Player({
				app: this.app,
				library: this.ambienceLibrary,
				// Ambience always plays in random order, so long sessions don't hear the same sequence
				isShuffled: () => true,
				getVolume: () => this.getAmbienceVolume(),
				getFadeDuration: () => this.settings.fadeDuration,
				loopSingleTrack: true,
				noticeSuffix: " (ambience)",
			})
		);

		this.statusBar = this.addChild(
			new StatusBarControls(this, this.addStatusBarItem())
		);

		if (changed) {
			await this.saveSettings();
		}

		this.registerView(
			SONG_LIST_VIEW_TYPE,
			(leaf) => new SongListView(this, leaf)
		);
		this.addRibbonIcon("music", "Minstrel: Open song list", () =>
			this.openSongListView()
		);

		this.addSettingTab(new MinstrelSettingsTab(this.app, this));
		this.addCommands();
		this.syncPlaylistCommands();

		// ```minstrel code blocks become buttons that start a playlist and ambience
		this.registerMarkdownCodeBlockProcessor("minstrel", (source, el, ctx) => {
			ctx.addChild(new SceneButton(this, el, source));
		});
		// obsidian://minstrel?playlist=Tavern&ambience=Market, for links, launchers and Stream Deck buttons
		this.registerObsidianProtocolHandler("minstrel", (params) =>
			this.handleLink(params)
		);

		// Wait for the vault to finish loading before reading it
		this.app.workspace.onLayoutReady(async () => {
			this.registerVaultEvents();
			await Promise.all([
				this.library.refresh("background"),
				this.ambienceLibrary.refresh("background"),
			]);

			const tracks = this.library.tracks.get();
			const savedTrackPath =
				this.settings.currentTrackPath ??
				(legacyTrackIndex !== undefined
					? tracks[legacyTrackIndex]?.fullPath
					: undefined);
			this.player.restore(savedTrackPath, this.settings.autoplay);
			if (this.settings.ambiencePlaylist) {
				this.ambiencePlayer.startPlaylist(
					this.settings.autoplay && this.settings.ambiencePlaying
				);
			}
		});
	}

	onunload() {
		// Write any pending change (such as the current track) before unloading
		this.saveSettingsSoon.run();
	}

	private addCommands() {
		// These ids are kept from earlier versions so existing hotkeys keep working
		this.addCommand({
			id: "go-to-next-track",
			name: "Go to next track",
			callback: () => this.player.next(),
		});

		this.addCommand({
			id: "go-to-previous-track",
			name: "Go to previous track",
			callback: () => this.player.previous(),
		});

		this.addCommand({
			id: "Play/Pause",
			name: "Play/Pause current track",
			callback: () => this.player.togglePlay(),
		});

		this.addCommand({
			id: "switch-playlist",
			name: "Switch playlist",
			callback: () => new PlaylistSuggestModal(this).open(),
		});

		this.addCommand({
			id: "toggle-shuffle",
			name: "Toggle shuffle",
			callback: () => {
				this.setShuffle(!this.settings.shuffle);
				new Notice(
					`Minstrel: Shuffle ${this.settings.shuffle ? "on" : "off"}`
				);
			},
		});

		this.addCommand({
			id: "open-song-list",
			name: "Open song list",
			callback: () => this.openSongListView(),
		});

		this.addCommand({
			id: "volume-up",
			name: "Volume up",
			callback: () => this.changeVolume(VOLUME_STEP),
		});

		this.addCommand({
			id: "volume-down",
			name: "Volume down",
			callback: () => this.changeVolume(-VOLUME_STEP),
		});

		this.addCommand({
			id: "toggle-mute",
			name: "Mute/Unmute music and ambience",
			callback: () => {
				this.setMuted(!this.muted);
				new Notice(this.muted ? "Minstrel: Muted" : "Minstrel: Unmuted");
			},
		});

		this.addCommand({
			id: "switch-ambience",
			name: "Switch ambience",
			callback: () => new PlaylistSuggestModal(this, "ambience").open(),
		});

		this.addCommand({
			id: "toggle-ambience",
			name: "Play/Pause ambience",
			callback: () => this.toggleAmbience(),
		});

		this.addCommand({
			id: "stop-ambience",
			name: "Turn off ambience",
			callback: () => this.changeAmbience(""),
		});

		this.addCommand({
			id: "ambience-volume-up",
			name: "Ambience volume up",
			callback: () =>
				this.setAmbienceVolume(this.settings.ambienceVolume + VOLUME_STEP, true),
		});

		this.addCommand({
			id: "ambience-volume-down",
			name: "Ambience volume down",
			callback: () =>
				this.setAmbienceVolume(this.settings.ambienceVolume - VOLUME_STEP, true),
		});
	}

	/**
	 * Keeps one "Play playlist: <name>" command per playlist, so each can have its own hotkey.
	 * Called whenever settings are saved, since playlists may have been added, renamed or removed.
	 */
	private syncPlaylistCommands() {
		const wanted = new Map(
			getPlayablePlaylists(this.settings).map((playlist) => [
				`play-playlist-${playlist.id}`,
				playlist,
			])
		);
		const registry = (this.app as unknown as CommandRegistry).commands;

		this.playlistCommands.forEach((name, id) => {
			const playlist = wanted.get(id);
			if (!playlist || playlist.name !== name) {
				registry?.removeCommand?.(`${this.manifest.id}:${id}`);
				this.playlistCommands.delete(id);
			}
		});

		wanted.forEach((playlist, id) => {
			if (this.playlistCommands.has(id)) {
				return;
			}
			this.addCommand({
				id,
				name: `Play playlist: ${playlist.name}`,
				callback: () => this.selectPlaylist(playlist.id),
			});
			this.playlistCommands.set(id, playlist.name);
		});
	}

	/**
	 * Keep the playlists in sync with the vault: music files added, removed, changed or moved in a playing
	 * folder update the playlist a moment later, instead of re-scanning folders on a timer.
	 *
	 * Called once the layout is ready: before that, the vault fires a create event for every file.
	 */
	private registerVaultEvents() {
		const { vault } = this.app;
		const notify = (file: TAbstractFile, ...paths: string[]) => {
			this.library.onVaultChange(file, ...paths);
			this.ambienceLibrary.onVaultChange(file, ...paths);
		};

		this.registerEvent(vault.on("create", (file) => notify(file, file.path)));
		this.registerEvent(vault.on("modify", (file) => notify(file, file.path)));
		this.registerEvent(
			vault.on("delete", (file) => {
				this.metadataCache.delete(file.path);
				notify(file, file.path);
			})
		);
		this.registerEvent(
			vault.on("rename", (file, oldPath) => {
				this.metadataCache.rename(oldPath, file.path);
				if (file instanceof TFolder) {
					this.onFolderRenamed(oldPath, file.path);
				}
				notify(file, file.path, oldPath);
			})
		);
	}

	/**
	 * Switch to another playlist, index it, and start it from a random track (or the first, without shuffle).
	 * @param playlistId a playlist's id, or "" for none
	 * @param autoplay whether to start playing right away
	 */
	async changePlaylist(playlistId: string, autoplay = true) {
		this.settings.playlist = playlistId;
		this.saveSettings();

		await this.library.refresh("switch");

		// The user may have picked yet another playlist while this one was indexing
		if (this.settings.playlist === playlistId) {
			this.player.startPlaylist(autoplay);
		}
	}

	/**
	 * Play a playlist picked from the status bar menu or the "Switch playlist" command.
	 * Picking the playlist that's already selected resumes it instead of starting over.
	 */
	selectPlaylist(playlistId: string) {
		if (playlistId === this.settings.playlist) {
			this.player.play();
			return;
		}
		this.changePlaylist(playlistId);
	}

	/**
	 * Play a playlist as ambience under the music, or turn the ambience off.
	 * @param playlistId a playlist's id, or "" for no ambience
	 * @param autoplay whether to start playing right away
	 */
	async changeAmbience(playlistId: string, autoplay = true) {
		this.settings.ambiencePlaylist = playlistId;
		this.settings.ambiencePlaying = Boolean(playlistId) && autoplay;
		this.saveSettings();

		if (!playlistId) {
			await this.ambiencePlayer.stop();
			// Only clear the list if no other ambience was picked during the fade
			if (!this.settings.ambiencePlaylist) {
				await this.ambienceLibrary.refresh("switch");
			}
			return;
		}

		await this.ambienceLibrary.refresh("switch");
		if (this.settings.ambiencePlaylist === playlistId) {
			this.ambiencePlayer.updateVolume();
			this.ambiencePlayer.startPlaylist(autoplay);
		}
	}

	/**
	 * Play an ambience picked from the status bar menu or the "Switch ambience" command.
	 * Picking the ambience that's already selected resumes it.
	 */
	selectAmbience(playlistId: string) {
		if (playlistId && playlistId === this.settings.ambiencePlaylist) {
			this.setAmbiencePlaying(true);
			return;
		}
		this.changeAmbience(playlistId);
	}

	/**
	 * Pause or resume the ambience. Without one, asks which playlist to play as ambience.
	 */
	toggleAmbience() {
		if (!this.settings.ambiencePlaylist) {
			new PlaylistSuggestModal(this, "ambience").open();
			return;
		}
		this.setAmbiencePlaying(!this.ambiencePlayer.isPlaying);
	}

	setAmbiencePlaying(playing: boolean) {
		if (playing) {
			this.ambiencePlayer.play();
		} else {
			this.ambiencePlayer.pause();
		}
		this.settings.ambiencePlaying = playing;
		this.saveSettingsSoon();
	}

	/**
	 * Start what a note button or link asks for: a playlist, an ambience, or both.
	 * Names that don't match a playlist are reported in a notice.
	 */
	playScene(scene: Scene) {
		const missing: string[] = [];

		if (scene.playlist) {
			const playlist = findPlaylistByName(this.settings, scene.playlist);
			if (playlist && isValidPlaylistId(this.settings, playlist.id)) {
				this.selectPlaylist(playlist.id);
			} else {
				missing.push(scene.playlist);
			}
		}

		if (scene.ambience === null) {
			this.changeAmbience("");
		} else if (scene.ambience) {
			const ambience = findPlaylistByName(this.settings, scene.ambience);
			if (ambience && isValidPlaylistId(this.settings, ambience.id)) {
				this.selectAmbience(ambience.id);
			} else {
				missing.push(scene.ambience);
			}
		}

		if (missing.length > 0) {
			new Notice(
				`Minstrel: No playlist named ${missing
					.map((name) => `"${name}"`)
					.join(" or ")}.`
			);
		}
	}

	/**
	 * Handles obsidian://minstrel links. Besides playlist and ambience, `control` can be
	 * play, pause, toggle, next, previous, mute or unmute, and `volume` sets the music volume (0 to 100).
	 * (Obsidian uses the `action` parameter itself: it's always "minstrel" here.)
	 */
	private handleLink(params: Record<string, string>) {
		const scene = sceneFromParams(params);
		if (scene.playlist !== undefined || scene.ambience !== undefined) {
			this.playScene(scene);
		}

		if (params.volume !== undefined && params.volume.trim() !== "") {
			this.setVolume(clampVolume(Number(params.volume), this.settings.volume));
		}

		switch (params.control?.trim().toLowerCase()) {
			case "play":
				this.player.play();
				break;
			case "pause":
				this.player.pause();
				break;
			case "toggle":
				this.player.togglePlay();
				break;
			case "next":
				this.player.next();
				break;
			case "previous":
				this.player.previous();
				break;
			case "mute":
				this.setMuted(true);
				break;
			case "unmute":
				this.setMuted(false);
				break;
			case undefined:
			case "":
				break;
			default:
				new Notice(
					`Minstrel: Unknown control "${params.control}" in link. Use play, pause, toggle, next, previous, mute or unmute.`
				);
		}
	}

	/**
	 * Re-index the selected playlist because the user asked to, with progress notices.
	 */
	reindexNow() {
		return Promise.all([
			this.library.refresh("manual"),
			this.ambienceLibrary.refresh("background"),
		]);
	}

	/**
	 * A playlist's folders, subfolder option or volume were edited: update whichever player plays it.
	 */
	onPlaylistEdited(playlistId: string, foldersChanged: boolean) {
		if (playlistId === this.settings.playlist) {
			this.player.updateVolume();
			if (foldersChanged) {
				this.library.refresh("switch");
			}
		}
		if (playlistId === this.settings.ambiencePlaylist) {
			this.ambiencePlayer.updateVolume();
			if (foldersChanged) {
				this.ambienceLibrary.refresh("switch");
			}
		}
	}

	/**
	 * Open the Minstrel tab of Obsidian's settings.
	 */
	openSettings() {
		// Not part of the public API, but widely used by plugins to open their own settings tab
		const setting = (
			this.app as unknown as {
				setting?: { open(): void; openTabById(id: string): void };
			}
		).setting;
		setting?.open();
		setting?.openTabById(this.manifest.id);
	}

	/**
	 * A vault folder was renamed or moved: keep playlists that used it pointing at it.
	 */
	onFolderRenamed(oldPath: string, newPath: string) {
		if (renameFolderInPlaylists(this.settings, oldPath, newPath)) {
			this.saveSettings();
		}
	}

	/**
	 * Called by the player whenever a different track is loaded.
	 */
	onTrackChanged() {
		// The playlist is empty while it's still being indexed at startup: keep the saved track then
		if (this.library.tracks.get().length > 0) {
			this.settings.currentTrackPath = this.player.currentTrackPath;
			// Debounced so skipping through tracks doesn't write data.json every time
			this.saveSettingsSoon();
		}
	}

	/**
	 * The music's volume (0 to 1): the master volume times the playlist's own volume.
	 */
	getMusicVolume(): number {
		if (this.muted) {
			return 0;
		}
		return (
			(this.settings.volume / 100) *
			getPlaylistVolumeFraction(this.settings, this.settings.playlist)
		);
	}

	/**
	 * The ambience's volume (0 to 1): the ambience volume times the playlist's own volume.
	 */
	getAmbienceVolume(): number {
		if (this.muted) {
			return 0;
		}
		return (
			(this.settings.ambienceVolume / 100) *
			getPlaylistVolumeFraction(this.settings, this.settings.ambiencePlaylist)
		);
	}

	/**
	 * @param volume 0 to 100
	 */
	setVolume(volume: number) {
		this.settings.volume = clampVolume(volume, this.settings.volume);
		// Turning the volume up unmutes, like on any media player
		if (this.muted && this.settings.volume > 0) {
			this.muted = false;
			this.ambiencePlayer.updateVolume();
		}
		this.player.updateVolume();
		this.statusBar.showVolume();
		this.publishSettings();
		// Dragging the slider changes the volume many times a second: don't write each one to disk
		this.saveSettingsSoon();
	}

	changeVolume(delta: number) {
		this.setVolume(this.settings.volume + delta);
		new Notice(`Minstrel: Volume ${this.settings.volume}%`, 1000);
	}

	/**
	 * @param volume 0 to 100
	 * @param notify whether to show the new volume in a notice, for commands
	 */
	setAmbienceVolume(volume: number, notify = false) {
		this.settings.ambienceVolume = clampVolume(
			volume,
			this.settings.ambienceVolume
		);
		this.ambiencePlayer.updateVolume();
		this.publishSettings();
		this.saveSettingsSoon();
		if (notify) {
			new Notice(
				`Minstrel: Ambience volume ${this.settings.ambienceVolume}%`,
				1000
			);
		}
	}

	setMuted(muted: boolean) {
		this.muted = muted;
		this.player.updateVolume();
		this.ambiencePlayer.updateVolume();
		this.statusBar.showVolume();
	}

	setShuffle(shuffle: boolean) {
		this.settings.shuffle = shuffle;
		this.player.resetShuffle();
		this.saveSettings();
	}

	async openSongListView() {
		const { workspace } = this.app;

		let leaf: WorkspaceLeaf | null = null;
		const leaves = workspace.getLeavesOfType(SONG_LIST_VIEW_TYPE);

		if (leaves.length > 0) {
			leaf = leaves[0];
		} else {
			leaf = workspace.getLeaf(true);
			await leaf.setViewState({
				type: SONG_LIST_VIEW_TYPE,
				active: true,
			});
		}

		// Reveal the leaf in case it is in a collapsed sidebar
		workspace.revealLeaf(leaf);
	}

	/**
	 * Share the current settings with the React view.
	 */
	publishSettings() {
		this.settingsStore.set({ ...this.settings });
	}

	/**
	 * Save settings to data.json in the plugin folder.
	 */
	async saveSettings() {
		this.publishSettings();
		this.syncPlaylistCommands();
		await this.saveData(this.settings);
	}
}
