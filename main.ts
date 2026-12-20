import {
	Debouncer,
	Notice,
	Plugin,
	TAbstractFile,
	TFolder,
	WorkspaceLeaf,
	debounce,
} from "obsidian";
import { PlaylistCommands, registerCommands } from "src/Commands/commands";
import { SONG_LIST_VIEW_TYPE, SongListView } from "src/SongList/SongListView";
import Library from "src/Library/Library";
import MetadataCache from "src/Library/MetadataCache";
import MediaSessionControls from "src/MediaSession/MediaSessionControls";
import Player from "src/Player/Player";
import StatusBarControls from "src/StatusBar/StatusBarControls";
import PlaylistSuggestModal from "src/PlaylistPicker/PlaylistSuggestModal";
import {
	clampVolume,
	findPlayablePlaylistByName,
	getPlaylistVolumeFraction,
	renameFolderInPlaylists,
} from "src/Playlists";
import { handleMinstrelLink } from "src/Scenes/links";
import SceneButton from "src/Scenes/SceneButton";
import { Scene, describeMissingPlaylists } from "src/Scenes/scene";
import {
	MinstrelSettings,
	migrateSettings,
} from "src/Settings/settingsData";
import { MinstrelSettingsTab } from "src/Settings/Settings";
import { openPluginSettings } from "src/Utils/obsidianInternals";
import { LocalMusicFile } from "src/Types/Interfaces";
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
	/** One "Play playlist: ..." command per playlist */
	private playlistCommands = new PlaylistCommands(this);

	async onload() {
		const { settings, legacyIndex, legacyTrackIndex, changed } =
			migrateSettings(await this.loadData());
		this.settings = settings;
		this.settingsStore = new Store({ ...settings });
		this.saveSettingsSoon = debounce(() => this.saveSettings(), 500, true);

		await this.loadMetadataCache(legacyIndex);
		this.createMusicPlayer();
		this.createAmbiencePlayer();
		this.statusBar = this.addChild(
			new StatusBarControls(this, this.addStatusBarItem())
		);

		if (changed) {
			await this.saveSettings();
		}

		this.registerUi();

		// Wait for the vault to finish loading before reading it
		this.app.workspace.onLayoutReady(async () => {
			this.registerVaultEvents();
			await this.restorePlayback(legacyTrackIndex);
		});
	}

	/**
	 * Song metadata lives in its own cache file rather than in data.json, so saving settings stays cheap.
	 * The first time, it's filled from the index older versions kept in data.json.
	 */
	private async loadMetadataCache(legacyIndex: LocalMusicFile[]) {
		const pluginDir =
			this.manifest.dir ??
			`${this.app.vault.configDir}/plugins/${this.manifest.id}`;
		this.metadataCache = new MetadataCache(
			this.app,
			`${pluginDir}/metadata-cache.json`
		);
		if (!(await this.metadataCache.load())) {
			this.metadataCache.seed(legacyIndex);
		}
		this.register(() => this.metadataCache.flush());
	}

	private createMusicPlayer() {
		this.library = this.addChild(
			new Library({
				app: this.app,
				settings: () => this.settings,
				metadataCache: this.metadataCache,
				getPlaylistId: () => this.settings.playlist,
				role: "music",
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
		// Media keys and the system media overlay control the music, not the ambience
		this.addChild(new MediaSessionControls(this.player));
	}

	private createAmbiencePlayer() {
		this.ambienceLibrary = this.addChild(
			new Library({
				app: this.app,
				settings: () => this.settings,
				metadataCache: this.metadataCache,
				getPlaylistId: () => this.settings.ambiencePlaylist,
				role: "ambience",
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
	}

	/**
	 * The song list view, ribbon icon, settings tab, commands, note buttons and links.
	 */
	private registerUi() {
		this.registerView(
			SONG_LIST_VIEW_TYPE,
			(leaf) => new SongListView(this, leaf)
		);
		this.addRibbonIcon("music", "Minstrel: Open song list", () =>
			this.openSongListView()
		);

		this.addSettingTab(new MinstrelSettingsTab(this.app, this));
		registerCommands(this);
		this.playlistCommands.sync();

		// ```minstrel code blocks become buttons that start a playlist and ambience
		this.registerMarkdownCodeBlockProcessor("minstrel", (source, el, ctx) => {
			ctx.addChild(new SceneButton(this, el, source));
		});
		// obsidian://minstrel?playlist=Tavern&ambience=Market, for links, launchers and Stream Deck buttons
		this.registerObsidianProtocolHandler("minstrel", (params) =>
			handleMinstrelLink(this, params)
		);
	}

	/**
	 * Index both playlists, then load the track that was playing last time, and play if autoplay is on.
	 * @param legacyTrackIndex the saved track's position, from versions that didn't save its path
	 */
	private async restorePlayback(legacyTrackIndex: number | undefined) {
		await Promise.all([
			this.library.refresh("background"),
			this.ambienceLibrary.refresh("background"),
		]);

		const savedTrackPath =
			this.settings.currentTrackPath ??
			(legacyTrackIndex !== undefined
				? this.library.tracks.get()[legacyTrackIndex]?.fullPath
				: undefined);
		this.player.restore(savedTrackPath, this.settings.autoplay);
		if (this.settings.ambiencePlaylist) {
			this.ambiencePlayer.startPlaylist(
				this.settings.autoplay && this.settings.ambiencePlaying
			);
		}
	}

	onunload() {
		// Write any pending change (such as the current track) before unloading
		this.saveSettingsSoon.run();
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
			const playlist = findPlayablePlaylistByName(
				this.settings,
				scene.playlist
			);
			if (playlist) {
				this.selectPlaylist(playlist.id);
			} else {
				missing.push(scene.playlist);
			}
		}

		if (scene.ambience === null) {
			this.changeAmbience("");
		} else if (scene.ambience) {
			const ambience = findPlayablePlaylistByName(
				this.settings,
				scene.ambience
			);
			if (ambience) {
				this.selectAmbience(ambience.id);
			} else {
				missing.push(scene.ambience);
			}
		}

		if (missing.length > 0) {
			new Notice(`Minstrel: ${describeMissingPlaylists(missing)}`);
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
		openPluginSettings(this.app, this.manifest.id);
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
	 * Save settings a moment later, for changes that come many at a time, such as dragging a slider.
	 */
	requestSaveSettings() {
		this.saveSettingsSoon();
	}

	/**
	 * Save settings to data.json in the plugin folder.
	 */
	async saveSettings() {
		this.publishSettings();
		// Playlists may have been added, renamed or removed
		this.playlistCommands.sync();
		await this.saveData(this.settings);
	}
}
