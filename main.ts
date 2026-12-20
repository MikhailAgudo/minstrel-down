import { Debouncer, Notice, Plugin, WorkspaceLeaf, debounce } from "obsidian";
import { SONG_LIST_VIEW_TYPE, SongListView } from "./Views/ReactView";
import Library from "src/Library/Library";
import Player from "src/Player/Player";
import StatusBarControls from "src/StatusBar/StatusBarControls";
import PlaylistSuggestModal from "src/PlaylistPicker/PlaylistSuggestModal";
import { renameFolderInPlaylists } from "src/Playlists";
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

/**
 * Wires the plugin together:
 * - `library` keeps the selected playlist's songs in sync with the vault,
 * - `player` plays them,
 * - `statusBar` is the mini player,
 * - the song list view (React) and the settings tab read and change state through this class.
 */
export default class MinstrelPlugin extends Plugin {
	settings!: MinstrelSettings;
	/** Published copy of the settings, for the React view */
	settingsStore!: Store<MinstrelSettings>;
	library!: Library;
	player!: Player;
	statusBar!: StatusBarControls;
	private saveSettingsSoon!: Debouncer<[], Promise<void>>;

	async onload() {
		const { settings, legacyIndex, legacyTrackIndex, changed } =
			migrateSettings(await this.loadData());
		this.settings = settings;
		this.settingsStore = new Store({ ...settings });
		this.saveSettingsSoon = debounce(() => this.saveSettings(), 500, true);

		this.library = this.addChild(new Library(this));
		await this.library.loadCache(legacyIndex);
		this.player = this.addChild(new Player(this));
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

		// Wait for the vault to finish loading before reading it
		this.app.workspace.onLayoutReady(async () => {
			this.library.registerVaultEvents();
			await this.library.refresh("background");

			const tracks = this.library.tracks.get();
			const savedTrackPath =
				this.settings.currentTrackPath ??
				(legacyTrackIndex !== undefined
					? tracks[legacyTrackIndex]?.fullPath
					: undefined);
			this.player.restore(savedTrackPath, this.settings.autoplay);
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
	 * Re-index the selected playlist because the user asked to, with progress notices.
	 */
	reindexNow() {
		return this.library.refresh("manual");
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
	 * @param volume 0 to 100
	 */
	setVolume(volume: number) {
		this.settings.volume = volume;
		this.player.setVolume(volume);
		this.statusBar.showVolume(volume);
		this.publishSettings();
		// Dragging the slider changes the volume many times a second: don't write each one to disk
		this.saveSettingsSoon();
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
		await this.saveData(this.settings);
	}
}
