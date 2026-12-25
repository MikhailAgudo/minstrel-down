import { App, PluginSettingTab, Setting } from "obsidian";
import { v4 as uuidv4 } from "uuid";
import type MinstrelPlugin from "main";
import ConfirmModal from "src/ConfirmModal/ConfirmModal";
import EditPlaylistModal from "src/EditPlaylistModal/EditPlaylistModal";
import {
	cleanFolders,
	createPlaylist,
	getFallbackPlaylistId,
	getPlayablePlaylists,
	hasFolders,
} from "src/Playlists";
import { MAX_FADE_DURATION } from "src/Settings/settingsData";
import { Playlist } from "src/Types/Interfaces";
import { addLabeledSlider } from "src/Utils/settingControls";

/**
 * "Folders: Music/Tavern, Music/Inn (top level only) · Volume 80%"
 */
function describePlaylist(playlist: Playlist): string {
	const folders = cleanFolders(playlist.folders);
	const parts = [
		`${folders.length === 1 ? "Folder" : "Folders"}: ${
			folders.join(", ") || "none"
		}${playlist.includeSubfolders ? "" : " (without subfolders)"}`,
	];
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

		this.displayPlaylists(containerEl);
		this.displayAmbience(containerEl);
		this.displayPlayback(containerEl);
		this.displayStatusBar(containerEl);
	}

	/**
	 * The playlists, each with Play, Edit and Remove buttons, and a button to add one.
	 */
	private displayPlaylists(containerEl: HTMLElement) {
		const { settings } = this.plugin;

		new Setting(containerEl).setName("Playlists").setHeading();
		containerEl.createEl("p", {
			cls: "setting-item-description",
			text: "Each playlist plays the music files in one or more folders of your vault. Switch playlists from the status bar, with the \"Switch playlist\" command, or with a \"Play playlist\" command (one per playlist, so each can have a hotkey).",
		});

		settings.playlists.forEach((playlist, index) => {
			const isSelected = playlist.id === settings.playlist;
			const isAmbience = playlist.id === settings.ambiencePlaylist;
			const status = [isSelected ? "selected" : "", isAmbience ? "ambience" : ""]
				.filter(Boolean)
				.join(", ");
			new Setting(containerEl)
				.setName(status ? `${playlist.name} (${status})` : playlist.name)
				.setDesc(describePlaylist(playlist))
				.addButton((component) => {
					component.setButtonText("Play");
					// A playlist without folders (from an older version) has nothing to play until edited
					component.setDisabled(!hasFolders(playlist));
					component.onClick(async () => {
						await this.plugin.selectPlaylist(playlist.id);
						this.display();
					});
				})
				.addButton((component) => {
					component.setButtonText("Edit");
					component.onClick(() => {
						new EditPlaylistModal(this.app, {
							playlist,
							isNew: false,
							otherNames: this.otherPlaylistNames(playlist.id),
							onSave: (editedPlaylist) =>
								this.saveEditedPlaylist(index, editedPlaylist),
						}).open();
					});
				})
				.addButton((component) => {
					component.setButtonText("Remove");
					component.setClass("mod-warning");
					component.onClick(() => {
						new ConfirmModal(
							this.app,
							() => this.removePlaylist(index),
							"Remove playlist",
							`This will remove your playlist "${playlist.name}". The music files stay in your vault. Are you sure?`,
							"Remove"
						).open();
					});
				});
		});

		new Setting(containerEl).addButton((component) => {
			component
				.setButtonText("Add playlist")
				.setCta()
				.onClick(() => {
					new EditPlaylistModal(this.app, {
						playlist: createPlaylist(uuidv4()),
						isNew: true,
						otherNames: this.otherPlaylistNames(),
						onSave: (playlist) => this.addPlaylist(playlist),
					}).open();
				});
		});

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
			.setDesc("Start playing when Obsidian starts.")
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
					"Fade the music and ambience out and in when skipping, switching playlists, pausing and playing. Set to 0 to turn fading off."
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
				"Playlists update automatically when music files are added, removed or moved in their folder. Use this if the selected playlist seems out of date: it reads the title, artist and album of every song again."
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
			"Show only the buttons. Hover the playlist button to see what's playing."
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

	/**
	 * Ambience: a second playlist that loops under the music, with its own volume.
	 */
	private displayAmbience(containerEl: HTMLElement) {
		const { settings } = this.plugin;

		new Setting(containerEl).setName("Ambience").setHeading();
		containerEl.createEl("p", {
			cls: "setting-item-description",
			text: "Play a second playlist under the music, such as rain or market noise. It loops in random order with its own volume. Switch it from the status bar, with the \"Switch ambience\" command, or with a note button.",
		});

		new Setting(containerEl)
			.setName("Ambience playlist")
			.addDropdown((component) => {
				component.addOption("", "Off");
				getPlayablePlaylists(settings).forEach((playlist) =>
					component.addOption(playlist.id, playlist.name)
				);
				component.setValue(settings.ambiencePlaylist);
				component.onChange(async (value) => {
					// Picked here, it's loaded but only plays when the user asks
					await this.plugin.changeAmbience(
						value,
						this.plugin.ambiencePlayer.isPlaying
					);
					this.display();
				});
			});

		addLabeledSlider(new Setting(containerEl).setName("Ambience volume"), {
			min: 0,
			max: 100,
			step: 1,
			value: settings.ambienceVolume,
			format: (volume) => `${volume}%`,
			onChange: (volume) => this.plugin.setAmbienceVolume(volume),
		});
	}

	private otherPlaylistNames(exceptId?: string): string[] {
		return this.plugin.settings.playlists
			.filter((playlist) => playlist.id !== exceptId)
			.map((playlist) => playlist.name);
	}

	private async addPlaylist(playlist: Playlist) {
		const { settings } = this.plugin;
		settings.playlists.push(playlist);
		await this.plugin.saveSettings();

		// The first playlist becomes the selected one, loaded but not playing
		if (!settings.playlist) {
			await this.plugin.changePlaylist(playlist.id, false);
		}
		this.display();
	}

	private async saveEditedPlaylist(index: number, playlist: Playlist) {
		const { settings } = this.plugin;
		const previous = settings.playlists[index];
		const foldersChanged =
			previous.includeSubfolders !== playlist.includeSubfolders ||
			previous.folders.join("\n") !== playlist.folders.join("\n");
		settings.playlists[index] = playlist;
		await this.plugin.saveSettings();
		this.display();

		// Pick up the new folders' songs and the new volume if this playlist is playing
		this.plugin.onPlaylistEdited(playlist.id, foldersChanged);
	}

	private async removePlaylist(index: number) {
		const { settings } = this.plugin;
		const [removed] = settings.playlists.splice(index, 1);
		await this.plugin.saveSettings();

		if (settings.playlist === removed.id) {
			// Switch to another playlist, but don't start playing it unasked
			await this.plugin.changePlaylist(
				getFallbackPlaylistId(settings),
				false
			);
		}
		if (settings.ambiencePlaylist === removed.id) {
			await this.plugin.changeAmbience("");
		}
		this.display();
	}
}
