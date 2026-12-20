import { App, PluginSettingTab, Setting } from "obsidian";
import { v4 as uuidv4 } from "uuid";
import type MinstrelPlugin from "main";
import ConfirmModal from "src/ConfirmModal/ConfirmModal";
import EditPlaylistModal from "src/EditPlaylistModal/EditPlaylistModal";
import { getFallbackPlaylistId } from "src/Playlists";
import { Playlist } from "src/Types/Interfaces";

export class MinstrelSettingsTab extends PluginSettingTab {
	plugin: MinstrelPlugin;

	constructor(app: App, plugin: MinstrelPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		const { settings } = this.plugin;

		containerEl.empty();

		new Setting(containerEl).setName("Playlists").setHeading();
		containerEl.createEl("p", {
			cls: "setting-item-description",
			text: "Each playlist plays the music files in a folder of your vault, including its subfolders. Switch playlists from the status bar or with the \"Switch playlist\" command.",
		});

		settings.playlists.forEach((playlist, index) => {
			const isPlaying = playlist.id === settings.playlist;
			new Setting(containerEl)
				.setName(isPlaying ? `${playlist.name} (playing)` : playlist.name)
				.setDesc(`Folder: ${playlist.folder}`)
				.addButton((component) => {
					component.setButtonText("Play");
					component.setDisabled(isPlaying);
					component.onClick(async () => {
						await this.plugin.changePlaylist(playlist.id);
						this.display();
					});
				})
				.addButton((component) => {
					component.setButtonText("Edit");
					component.onClick(() => {
						new EditPlaylistModal(
							this.app,
							{ ...playlist },
							(editedPlaylist: Playlist) =>
								this.saveEditedPlaylist(index, editedPlaylist)
						).open();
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
					new EditPlaylistModal(
						this.app,
						{ id: uuidv4(), name: "", folder: "" },
						(playlist: Playlist) => this.addPlaylist(playlist),
						true
					).open();
				});
		});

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

		new Setting(containerEl)
			.setName("Re-index playlist")
			.setDesc(
				"Playlists update automatically when music files are added, removed or moved in their folder. Use this if the playing playlist seems out of date."
			)
			.addExtraButton((component) => {
				component.setIcon("folder-sync");
				component.setTooltip("Re-index now");
				component.onClick(() => {
					this.plugin.reindexNow();
				});
			});

		new Setting(containerEl).setName("Status bar").setHeading();

		new Setting(containerEl)
			.setName("Compact")
			.setDesc(
				"Show only the buttons. Hover the playlist button to see what's playing."
			)
			.addToggle((component) => {
				component.setValue(settings.compactStatusBar);
				component.onChange((value) => {
					settings.compactStatusBar = value;
					this.plugin.statusBar.updateLayout();
					this.plugin.saveSettings();
				});
			});

		new Setting(containerEl)
			.setName("Scroll song title")
			.setDesc("Save space by scrolling the song title.")
			.addToggle((component) => {
				component.setValue(settings.scrollSongTitle);
				component.onChange((value) => {
					settings.scrollSongTitle = value;
					this.plugin.statusBar.updateLayout();
					this.plugin.saveSettings();
				});
			});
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
		const folderChanged = settings.playlists[index].folder !== playlist.folder;
		settings.playlists[index] = playlist;
		await this.plugin.saveSettings();
		this.display();

		// Pick up the new folder's songs if this playlist is playing
		if (folderChanged && settings.playlist === playlist.id) {
			await this.plugin.library.refresh("switch");
		}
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
		this.display();
	}
}
