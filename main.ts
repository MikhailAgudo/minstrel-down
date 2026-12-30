import {
	Debouncer,
	Notice,
	Plugin,
	TAbstractFile,
	TFile,
	WorkspaceLeaf,
	debounce,
} from "obsidian";
import {
	MUSIC_CATEGORY_ID,
	findCategory,
	getBackgroundCategories,
} from "src/Categories";
import { DynamicCommands, registerCommands } from "src/Commands/commands";
import { MIXER_VIEW_TYPE, MixerView } from "src/MixerPanel/MixerView";
import { SONG_LIST_VIEW_TYPE, SongListView } from "src/SongList/SongListView";
import type Library from "src/Library/Library";
import MetadataCache from "src/Library/MetadataCache";
import MediaSessionControls from "src/MediaSession/MediaSessionControls";
import Mixer from "src/Mixer/Mixer";
import type Player from "src/Player/Player";
import StatusBarControls from "src/StatusBar/StatusBarControls";
import PlaylistSuggestModal from "src/PlaylistPicker/PlaylistSuggestModal";
import {
	clampVolume,
	findPlaylist,
	renamePathInPlaylists,
} from "src/Playlists";
import { handleMinstrelLink } from "src/Scenes/links";
import SceneButton from "src/Scenes/SceneButton";
import { PlayRequest, resolveRequest } from "src/Scenes/playRequest";
import { findScene, getSceneCategory } from "src/Scenes/scenes";
import {
	MinstrelSettings,
	migrateSettings,
} from "src/Settings/settingsData";
import { MinstrelSettingsTab } from "src/Settings/Settings";
import { openPluginSettings } from "src/Utils/obsidianInternals";
import { Category, LocalMusicFile, Scene } from "src/Types/Interfaces";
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
 * - `mixer` plays all categories together: each has a library (the selected playlist's songs) and a player,
 * - `library` and `player` are the music's, which the playback commands, media keys and song list control,
 * - `statusBar` is the mini player,
 * - the mixer panel and song list view (React), the settings tab, note buttons and links read and change
 *   state through this class.
 */
export default class MinstrelPlugin extends Plugin {
	settings!: MinstrelSettings;
	/** Published copy of the settings, for the React views, status bar and note buttons */
	settingsStore!: Store<MinstrelSettings>;
	mixer!: Mixer;
	statusBar!: StatusBarControls;
	/** Mutes everything until unmuted. Not saved: Obsidian always starts unmuted. */
	muted = new Store(false);
	private metadataCache!: MetadataCache;
	private saveSettingsSoon!: Debouncer<[], Promise<void>>;
	/** The commands of each category, playlist and scene */
	private dynamicCommands = new DynamicCommands(this);

	get library(): Library {
		return this.mixer.music.library;
	}

	get player(): Player {
		return this.mixer.music.player;
	}

	/** The music's category, which always exists */
	get music(): Category {
		// eslint-disable-next-line @typescript-eslint/no-non-null-assertion
		return findCategory(this.settings, MUSIC_CATEGORY_ID)!;
	}

	async onload() {
		const { settings, legacyIndex, changed } = migrateSettings(
			await this.loadData()
		);
		this.settings = settings;
		this.settingsStore = new Store({ ...settings });
		this.saveSettingsSoon = debounce(() => this.saveSettings(), 500, true);

		await this.loadMetadataCache(legacyIndex);
		this.createMixer();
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
			await this.mixer.restore();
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

	private createMixer() {
		this.mixer = this.addChild(
			new Mixer({
				app: this.app,
				settings: () => this.settings,
				metadataCache: this.metadataCache,
				getMasterVolume: () =>
					this.muted.get() ? 0 : this.settings.volume / 100,
				requestSaveSettings: () => this.requestSaveSettings(),
				onMusicTrackChanged: () => this.onMusicTrackChanged(),
			})
		);
		// Media keys and the system media overlay control the music only
		this.addChild(new MediaSessionControls(this.player));
	}

	/**
	 * The mixer and song list views, ribbon icons, settings tab, commands, note buttons and links.
	 */
	private registerUi() {
		this.registerView(
			SONG_LIST_VIEW_TYPE,
			(leaf) => new SongListView(this, leaf)
		);
		this.registerView(MIXER_VIEW_TYPE, (leaf) => new MixerView(this, leaf));
		this.addRibbonIcon("music", "Minstrel: Open song list", () =>
			this.openSongListView()
		);
		this.addRibbonIcon("sliders-horizontal", "Minstrel: Open mixer", () =>
			this.openMixer()
		);

		this.addSettingTab(new MinstrelSettingsTab(this.app, this));
		registerCommands(this);
		this.dynamicCommands.sync();

		// ```minstrel code blocks become buttons that start scenes and playlists
		this.registerMarkdownCodeBlockProcessor("minstrel", (source, el, ctx) => {
			ctx.addChild(new SceneButton(this, el, source));
		});
		// obsidian://minstrel?scene=Tavern or ?music=Tavern&weather=Windy, for links, launchers and Stream Deck buttons
		this.registerObsidianProtocolHandler("minstrel", (params) =>
			handleMinstrelLink(this, params)
		);
	}

	onunload() {
		// Write any pending change (such as the current track) before unloading
		this.saveSettingsSoon.run();
	}

	/**
	 * Keep the playlists in sync with the vault: music files added, removed, changed or moved in a selected
	 * playlist's folders update it a moment later, instead of re-scanning folders on a timer.
	 *
	 * Called once the layout is ready: before that, the vault fires a create event for every file.
	 */
	private registerVaultEvents() {
		const { vault } = this.app;
		const notify = (file: TAbstractFile, ...paths: string[]) => {
			this.mixer.onVaultChange(file, ...paths);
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
				this.onPathRenamed(oldPath, file.path);
				notify(file, file.path, oldPath);
			})
		);
	}

	/**
	 * Play a playlist in its category. The one that's already selected resumes instead of starting over.
	 * @param playlistId a playlist of that category, or "" to turn the category off
	 */
	selectPlaylist(categoryId: string, playlistId: string) {
		return this.mixer.get(categoryId)?.select(playlistId);
	}

	/**
	 * Play a playlist, in whichever category it belongs to.
	 */
	playPlaylist(playlistId: string) {
		const playlist = findPlaylist(this.settings, playlistId);
		return playlist && this.selectPlaylist(playlist.category, playlistId);
	}

	/**
	 * Pause or resume a category. When it's off, asks which playlist to play.
	 */
	toggleCategory(categoryId: string) {
		const category = findCategory(this.settings, categoryId);
		if (category?.playlist) {
			this.mixer.get(categoryId)?.player.togglePlay();
		} else if (category) {
			new PlaylistSuggestModal(this, category).open();
		}
	}

	/**
	 * Play a scene: every category moves to the playlist and volume it has there. Playing the scene that's
	 * already playing undoes any changes made since.
	 * @param selection playlists to play instead of the scene's, by category id. "" turns the category off.
	 */
	playScene(sceneId: string, selection = new Map<string, string>()) {
		const scene = findScene(this.settings, sceneId);
		if (!scene) {
			return;
		}
		this.settings.activeScene = sceneId;
		const categories: Scene["categories"] = {};
		this.settings.categories.forEach((category) => {
			const entry = getSceneCategory(scene, category);
			categories[category.id] = {
				...entry,
				playlist: selection.get(category.id) ?? entry.playlist,
			};
		});
		this.playCategories(categories);
	}

	/**
	 * Move several categories to a playlist and volume at once.
	 */
	playCategories(categories: Scene["categories"]) {
		Object.entries(categories).forEach(([categoryId, entry]) =>
			this.mixer.get(categoryId)?.playScene(entry)
		);
		this.requestSaveSettings();
	}

	/**
	 * Start what a note button or link asks for: a scene, or a playlist in one or more categories.
	 * Names that don't match are reported in a notice.
	 */
	playRequest(request: PlayRequest) {
		const { scene, selection, problems } = resolveRequest(
			this.settings,
			request
		);
		if (scene) {
			this.playScene(scene.id, selection);
		} else {
			selection.forEach((playlistId, categoryId) =>
				this.selectPlaylist(categoryId, playlistId)
			);
		}
		if (problems.length > 0) {
			new Notice(`Minstrel: ${problems.join(" ")}`);
		}
	}

	/**
	 * Re-index the selected playlists because the user asked to. Progress is reported for the music.
	 */
	reindexNow() {
		this.library.refresh("manual");
		getBackgroundCategories(this.settings).forEach(({ id }) =>
			this.mixer.get(id)?.library.refresh("background")
		);
	}

	/**
	 * A song's title from its tags, or its file name when it has none.
	 */
	async getSongTitle(file: TFile): Promise<string> {
		const { title } = await this.metadataCache.get(file);
		return title || file.basename;
	}

	/**
	 * Open the Minstrel tab of Obsidian's settings.
	 */
	openSettings() {
		openPluginSettings(this.app, this.manifest.id);
	}

	/**
	 * A file or folder was renamed or moved: keep everything that used it pointing at it, so the current song
	 * keeps its place in the playlist.
	 */
	private onPathRenamed(oldPath: string, newPath: string) {
		this.metadataCache.rename(oldPath, newPath);
		if (renamePathInPlaylists(this.settings, oldPath, newPath)) {
			this.saveSettings();
		}
		this.mixer.renamePath(oldPath, newPath);
	}

	/**
	 * Called whenever a different song of the music is loaded, or the loaded one is renamed.
	 */
	private onMusicTrackChanged() {
		// The playlist is empty while it's still being indexed at startup: keep the saved track then
		if (this.library.tracks.get().length > 0) {
			this.settings.currentTrackPath = this.player.currentTrackPath;
			// Debounced so skipping through tracks doesn't write data.json every time
			this.saveSettingsSoon();
		}
	}

	/**
	 * Set the volume of everything.
	 * @param volume 0 to 100
	 */
	setVolume(volume: number) {
		this.settings.volume = clampVolume(volume, this.settings.volume);
		// Turning the volume up unmutes, like on any media player
		if (this.settings.volume > 0) {
			this.muted.set(false);
		}
		this.onVolumeChanged();
	}

	changeVolume(delta: number) {
		this.setVolume(this.settings.volume + delta);
		new Notice(`Minstrel: Volume ${this.settings.volume}%`, 1000);
	}

	/**
	 * Set the volume of one category, relative to the volume of everything.
	 * @param volume 0 to 100
	 */
	setCategoryVolume(categoryId: string, volume: number) {
		const category = findCategory(this.settings, categoryId);
		if (category) {
			category.volume = clampVolume(volume, category.volume);
			this.onVolumeChanged();
		}
	}

	changeCategoryVolume(categoryId: string, delta: number) {
		const category = findCategory(this.settings, categoryId);
		if (category) {
			this.setCategoryVolume(categoryId, category.volume + delta);
			new Notice(
				`Minstrel: ${category.name} volume ${category.volume}%`,
				1000
			);
		}
	}

	private onVolumeChanged() {
		this.mixer.updateVolume();
		this.requestSaveSettings();
	}

	setMuted(muted: boolean) {
		this.muted.set(muted);
		this.mixer.updateVolume();
	}

	setShuffle(shuffle: boolean) {
		this.settings.shuffle = shuffle;
		this.player.resetShuffle();
		this.saveSettings();
	}

	openSongListView() {
		return this.openView(SONG_LIST_VIEW_TYPE, () =>
			this.app.workspace.getLeaf(true)
		);
	}

	/**
	 * Open the mixer panel in the sidebar.
	 */
	openMixer() {
		return this.openView(MIXER_VIEW_TYPE, () =>
			this.app.workspace.getRightLeaf(false)
		);
	}

	/**
	 * Show the view that's already open, or open it in a new place.
	 */
	private async openView(
		type: string,
		createLeaf: () => WorkspaceLeaf | null
	) {
		const { workspace } = this.app;
		let leaf = this.findLeaf(type);
		if (!leaf) {
			leaf = createLeaf();
			await leaf?.setViewState({ type, active: true });
		}
		if (leaf) {
			// Reveal the leaf in case it is in a collapsed sidebar
			workspace.revealLeaf(leaf);
		}
	}

	private findLeaf(type: string): WorkspaceLeaf | null {
		return this.app.workspace.getLeavesOfType(type)[0] ?? null;
	}

	/**
	 * Show or hide the mixer panel, when it's open in a sidebar or tab.
	 * @returns whether it is. If not, the status bar shows the panel itself.
	 */
	toggleMixerView(): boolean {
		const { workspace } = this.app;
		const leaf = this.findLeaf(MIXER_VIEW_TYPE);
		if (!leaf) {
			return false;
		}
		const sidebar = [workspace.rightSplit, workspace.leftSplit].find(
			(split) => split === leaf.getRoot()
		);
		if (sidebar && leaf.view.containerEl.isShown()) {
			sidebar.collapse();
		} else {
			workspace.revealLeaf(leaf);
		}
		return true;
	}

	/**
	 * Take the mixer panel out of the sidebar. It then opens above the status bar.
	 */
	unpinMixer() {
		this.app.workspace.detachLeavesOfType(MIXER_VIEW_TYPE);
		this.statusBar.openMixer();
	}

	/**
	 * Share the current settings with everything that shows them.
	 */
	publishSettings() {
		this.settingsStore.set({ ...this.settings });
	}

	/**
	 * Show changed settings everywhere at once, but save them a moment later. For changes that come many at a
	 * time, such as dragging a slider, or a scene that switches every category.
	 */
	requestSaveSettings() {
		this.publishSettings();
		this.saveSettingsSoon();
	}

	/**
	 * Save settings to data.json in the plugin folder.
	 */
	async saveSettings() {
		this.publishSettings();
		// Categories, playlists and scenes may have been added, renamed or removed
		this.dynamicCommands.sync();
		await this.saveData(this.settings);
	}
}
