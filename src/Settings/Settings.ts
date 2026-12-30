import {
	App,
	ButtonComponent,
	ExtraButtonComponent,
	Menu,
	PluginSettingTab,
	Setting,
} from "obsidian";
import { v4 as uuidv4 } from "uuid";
import type MinstrelPlugin from "main";
import { getCategoryNameProblem, isMusicCategory } from "src/Categories";
import CategoryModal, {
	CategoryModalResult,
} from "src/CategoryModal/CategoryModal";
import ConfirmModal from "src/ConfirmModal/ConfirmModal";
import EditPlaylistModal from "src/EditPlaylistModal/EditPlaylistModal";
import EditSceneModal from "src/EditSceneModal/EditSceneModal";
import { cleanPaths, createPlaylist, hasSources } from "src/Playlists";
import { captureCategories, describeSceneCategories } from "src/Scenes/scenes";
import {
	addCategory,
	addPlaylists,
	removeCategory,
	removePlaylist,
	removeScene,
	renameCategory,
	savePlaylist,
} from "src/Settings/edits";
import { MAX_FADE_DURATION } from "src/Settings/settingsData";
import { Category, Playlist, Scene } from "src/Types/Interfaces";
import { addLabeledSlider } from "src/Utils/settingControls";
import { describeMissingSources, getMissingSources } from "src/Utils/sources";

/** One playlist per subfolder, named after it */
function createSubfolderPlaylists(
	subfolders: CategoryModalResult["subfolders"],
	categoryId: string
): Playlist[] {
	return subfolders.map(({ name, path }) =>
		createPlaylist(uuidv4(), name, [path], categoryId)
	);
}

/**
 * "Folders: Music/Tavern, Music/Inn (without subfolders) · Song: Audio/Fire.mp3 · Volume 80%"
 */
function describePlaylist(playlist: Playlist): string {
	const folders = cleanPaths(playlist.folders);
	const songs = cleanPaths(playlist.songs);
	const parts: string[] = [];
	if (folders.length > 0) {
		parts.push(
			`${folders.length === 1 ? "Folder" : "Folders"}: ${folders.join(", ")}${
				playlist.includeSubfolders ? "" : " (without subfolders)"
			}`
		);
	}
	if (songs.length > 0) {
		parts.push(`${songs.length === 1 ? "Song" : "Songs"}: ${songs.join(", ")}`);
	}
	if (parts.length === 0) {
		parts.push("No folders or songs");
	}
	if (playlist.volume !== 100) {
		parts.push(`Volume ${playlist.volume}%`);
	}
	return parts.join(" · ");
}

export class MinstrelSettingsTab extends PluginSettingTab {
	plugin: MinstrelPlugin;

	constructor(app: App, plugin: MinstrelPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		this.displayCategories(containerEl);
		this.displayScenes(containerEl);
		this.displayPlayback(containerEl);
		this.displayStatusBar(containerEl);
	}

	/**
	 * Every category with its playlists, and a button to add a category.
	 */
	private displayCategories(containerEl: HTMLElement) {
		new Setting(containerEl).setName("Categories").setHeading();
		containerEl.createEl("p", {
			cls: "setting-item-description",
			text: "Each category plays one playlist at a time, and all categories play together: music with rain and a busy street under it, for example. Each playlist plays folders of music, single songs, or both, from your vault.",
		});

		this.plugin.settings.categories.forEach((category) =>
			this.displayCategory(
				containerEl.createDiv({ cls: "minstrel-category" }),
				category
			)
		);

		new Setting(containerEl).addButton((component) =>
			component
				.setButtonText("Add category")
				.setCta()
				.onClick(() => this.openAddCategoryModal())
		);
	}

	private displayCategory(containerEl: HTMLElement, category: Category) {
		const { settings } = this.plugin;
		const isMusic = isMusicCategory(category);
		const playlists = settings.playlists.filter(
			(playlist) => playlist.category === category.id
		);

		const heading = new Setting(containerEl)
			.setName(category.name)
			.setHeading();
		addLabeledSlider(heading, {
			min: 0,
			max: 100,
			step: 1,
			value: category.volume,
			format: (volume) => `${volume}%`,
			onChange: (volume) =>
				this.plugin.setCategoryVolume(category.id, volume),
		});
		heading.addExtraButton((component) =>
			component
				.setIcon("pencil")
				.setTooltip("Rename category")
				.onClick(() => this.openRenameCategoryModal(category))
		);
		if (!isMusic) {
			heading.addExtraButton((component) =>
				component
					.setIcon("trash-2")
					.setTooltip("Remove category")
					.onClick(() =>
						this.confirmRemoveCategory(category, playlists.length)
					)
			);
		}

		playlists.forEach((playlist) =>
			this.displayPlaylist(containerEl, category, playlist)
		);

		new Setting(containerEl)
			.setDesc(playlists.length === 0 ? "No playlists yet." : "")
			.addButton((component) =>
				component
					.setButtonText("Add playlist")
					.onClick(() =>
						this.openPlaylistModal(
							createPlaylist(uuidv4(), "", [], category.id),
							true
						)
					)
			)
			.addButton((component) =>
				component
					.setButtonText("Add from folder")
					.onClick(() => this.openFillCategoryModal(category, playlists))
			);
	}

	/**
	 * One playlist, with buttons to play, edit, move and remove it.
	 */
	private displayPlaylist(
		containerEl: HTMLElement,
		category: Category,
		playlist: Playlist
	) {
		const isSelected = playlist.id === category.playlist;
		const setting = new Setting(containerEl)
			.setName(isSelected ? `${playlist.name} (selected)` : playlist.name)
			.setDesc(describePlaylist(playlist))
			.addButton((component) =>
				this.setupPlayButton(component, category, playlist)
			)
			.addButton((component) =>
				component
					.setButtonText("Edit")
					.onClick(() => this.openPlaylistModal(playlist, false))
			);

		const missing = getMissingSources(this.app, playlist);
		if (missing.length > 0) {
			setting.descEl.createDiv({
				cls: "minstrel-folder-status minstrel-folder-status--error",
				text: describeMissingSources(missing),
			});
		}

		if (this.plugin.settings.categories.length > 1) {
			setting.addExtraButton((component) =>
				component
					.setIcon("folder-input")
					.setTooltip("Move to another category")
					.onClick(() => this.showMoveMenu(component, playlist))
			);
		}
		setting.addExtraButton((component) =>
			component
				.setIcon("trash-2")
				.setTooltip("Remove playlist")
				.onClick(() => {
					new ConfirmModal(
						this.app,
						() => this.apply(removePlaylist(this.plugin, playlist.id)),
						"Remove playlist",
						`This will remove your playlist "${playlist.name}". The music files stay in your vault. Are you sure?`,
						"Remove"
					).open();
				})
		);
	}

	/**
	 * "Play", or "Turn off" for the playlist that's playing in a category other than the music.
	 */
	private setupPlayButton(
		component: ButtonComponent,
		category: Category,
		playlist: Playlist
	) {
		const isOn =
			!isMusicCategory(category) &&
			playlist.id === category.playlist &&
			this.plugin.mixer.playing.get().includes(category.id);
		component
			.setButtonText(isOn ? "Turn off" : "Play")
			// A playlist without folders and songs (from an older version) has nothing to play until edited
			.setDisabled(!hasSources(playlist))
			.onClick(() =>
				this.apply(
					this.plugin.selectPlaylist(category.id, isOn ? "" : playlist.id)
				)
			);
	}

	/**
	 * The other categories, in a menu under the button that was clicked.
	 */
	private showMoveMenu(button: ExtraButtonComponent, playlist: Playlist) {
		const menu = new Menu();
		this.plugin.settings.categories
			.filter(({ id }) => id !== playlist.category)
			.forEach(({ id, name }) =>
				menu.addItem((item) =>
					item
						.setTitle(`Move to ${name}`)
						.onClick(() =>
							this.apply(
								savePlaylist(this.plugin, { ...playlist, category: id })
							)
						)
				)
			);
		const { left, bottom } = button.extraSettingsEl.getBoundingClientRect();
		menu.showAtPosition({ x: left, y: bottom });
	}

	private openPlaylistModal(playlist: Playlist, isNew: boolean) {
		const { categories, playlists } = this.plugin.settings;
		new EditPlaylistModal(this.app, {
			playlist,
			isNew,
			categories,
			otherPlaylists: playlists.filter(({ id }) => id !== playlist.id),
			getSongTitle: (song) => this.plugin.getSongTitle(song),
			onSave: (edited) =>
				this.apply(
					isNew
						? addPlaylists(this.plugin, [edited])
						: savePlaylist(this.plugin, edited)
				),
		}).open();
	}

	private openAddCategoryModal() {
		new CategoryModal(this.app, {
			title: "Add category",
			saveText: "Add category",
			name: "",
			getNameProblem: (name) =>
				getCategoryNameProblem(this.plugin.settings, name),
			folder: { isRequired: false, playlists: [] },
			onSave: ({ name, subfolders }) =>
				this.apply(
					addCategory(this.plugin, name, (categoryId) =>
						createSubfolderPlaylists(subfolders, categoryId)
					)
				),
		}).open();
	}

	private openRenameCategoryModal(category: Category) {
		new CategoryModal(this.app, {
			title: "Rename category",
			saveText: "Save",
			name: category.name,
			getNameProblem: (name) =>
				getCategoryNameProblem(this.plugin.settings, name, category.id),
			onSave: ({ name }) =>
				this.apply(renameCategory(this.plugin, category.id, name)),
		}).open();
	}

	private openFillCategoryModal(category: Category, playlists: Playlist[]) {
		new CategoryModal(this.app, {
			title: `Add playlists to ${category.name}`,
			saveText: "Add playlists",
			folder: { isRequired: true, playlists },
			onSave: ({ subfolders }) =>
				this.apply(
					addPlaylists(
						this.plugin,
						createSubfolderPlaylists(subfolders, category.id)
					)
				),
		}).open();
	}

	private confirmRemoveCategory(category: Category, playlistCount: number) {
		let playlists = "";
		if (playlistCount > 0) {
			playlists =
				playlistCount === 1
					? " and its playlist"
					: ` and its ${playlistCount} playlists`;
		}
		new ConfirmModal(
			this.app,
			() => this.apply(removeCategory(this.plugin, category.id)),
			"Remove category",
			`This will remove the category "${category.name}"${playlists}. The music files stay in your vault. Are you sure?`,
			"Remove"
		).open();
	}

	/**
	 * The saved scenes, with buttons to play, edit and remove them.
	 */
	private displayScenes(containerEl: HTMLElement) {
		const { settings, mixer } = this.plugin;
		new Setting(containerEl).setName("Scenes").setHeading();
		containerEl.createEl("p", {
			cls: "setting-item-description",
			text: "A scene sets every category at once. The easiest way to make one is in the mixer: play what you want to hear, then save it as a scene.",
		});

		settings.scenes.forEach((scene) => this.displayScene(containerEl, scene));

		new Setting(containerEl).addButton((component) =>
			component
				.setButtonText("Add scene")
				.setCta()
				.onClick(() =>
					this.openSceneModal(
						{
							id: uuidv4(),
							name: "",
							categories: captureCategories(settings, mixer.playing.get()),
						},
						true
					)
				)
		);
	}

	private displayScene(containerEl: HTMLElement, scene: Scene) {
		new Setting(containerEl)
			.setName(scene.name)
			.setDesc(describeSceneCategories(this.plugin.settings, scene))
			.addButton((component) =>
				component.setButtonText("Play").onClick(() => {
					this.plugin.playScene(scene.id);
					this.display();
				})
			)
			.addButton((component) =>
				component
					.setButtonText("Edit")
					.onClick(() => this.openSceneModal(scene, false))
			)
			.addExtraButton((component) =>
				component
					.setIcon("trash-2")
					.setTooltip("Remove scene")
					.onClick(() =>
						new ConfirmModal(
							this.app,
							() => this.apply(removeScene(this.plugin, scene.id)),
							"Remove scene",
							`This will remove the scene "${scene.name}". Its playlists stay. Are you sure?`,
							"Remove"
						).open()
					)
			);
	}

	private openSceneModal(scene: Scene, isNew: boolean) {
		new EditSceneModal(this.plugin, {
			scene,
			isNew,
			onSaved: () => this.display(),
		}).open();
	}

	/**
	 * Show the settings again once a change is made.
	 */
	private async apply(change: Promise<void> | undefined) {
		await change;
		this.display();
	}

	/**
	 * Shuffle, autoplay, fades and re-indexing.
	 */
	private displayPlayback(containerEl: HTMLElement) {
		const { settings } = this.plugin;

		new Setting(containerEl).setName("Playback").setHeading();

		new Setting(containerEl)
			.setName("Shuffle")
			.setDesc(
				"Play songs in random order. Every song plays once before any repeats."
			)
			.addToggle((component) => {
				component.setValue(settings.shuffle);
				component.onChange((value) => this.plugin.setShuffle(value));
			});

		new Setting(containerEl)
			.setName("Autoplay")
			.setDesc("When Obsidian starts, go on with what was playing.")
			.addToggle((component) => {
				component.setValue(settings.autoplay);
				component.onChange((value) => {
					settings.autoplay = value;
					this.plugin.saveSettings();
				});
			});

		addLabeledSlider(
			new Setting(containerEl)
				.setName("Fade")
				.setDesc(
					"How long the old and new sounds overlap when skipping, switching playlists or changing scenes, and how long pausing and playing take to fade. Set to 0 to turn fading off."
				),
			{
				min: 0,
				max: MAX_FADE_DURATION,
				step: 100,
				value: settings.fadeDuration,
				format: (duration) =>
					duration === 0 ? "Off" : `${(duration / 1000).toFixed(1)} s`,
				onChange: (duration) => {
					settings.fadeDuration = duration;
					// Dragging the slider changes it many times a second
					this.plugin.requestSaveSettings();
				},
			}
		);

		new Setting(containerEl)
			.setName("Re-index playlist")
			.setDesc(
				"Playlists update automatically when their music files are added, removed or moved. Use this if the selected playlist seems out of date: it reads the title, artist and album of every song again."
			)
			.addExtraButton((component) => {
				component.setIcon("folder-sync");
				component.setTooltip("Re-index now");
				component.onClick(() => {
					this.plugin.reindexNow();
				});
			});
	}

	private displayStatusBar(containerEl: HTMLElement) {
		new Setting(containerEl).setName("Status bar").setHeading();

		this.addStatusBarToggle(
			containerEl,
			"compactStatusBar",
			"Compact",
			"Show only the buttons. Hover the mixer button to see what's playing."
		);
		this.addStatusBarToggle(
			containerEl,
			"scrollSongTitle",
			"Scroll song title",
			"Save space by scrolling the song title."
		);
	}

	/**
	 * A toggle for a status bar layout setting, applied to the status bar right away.
	 */
	private addStatusBarToggle(
		containerEl: HTMLElement,
		key: "compactStatusBar" | "scrollSongTitle",
		name: string,
		description: string
	) {
		const { settings } = this.plugin;
		new Setting(containerEl)
			.setName(name)
			.setDesc(description)
			.addToggle((component) => {
				component.setValue(settings[key]);
				component.onChange((value) => {
					settings[key] = value;
					this.plugin.statusBar.updateLayout();
					this.plugin.saveSettings();
				});
			});
	}
}
