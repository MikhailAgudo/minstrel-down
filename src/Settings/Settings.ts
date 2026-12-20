import { App, PluginSettingTab, Setting, debounce } from "obsidian";
import { v4 as uuidv4 } from "uuid";
import type MinstrelPlugin from "main";
import ConfirmModal from "src/ConfirmModal/ConfirmModal";
import EditPlaylistModal from "src/EditPlaylistModal/EditPlaylistModal";
import {
	MY_MUSIC_PLAYLIST_ID,
	customPlaylistId,
	getFallbackPlaylistId,
} from "src/Playlists";
import { Playlist } from "src/Types/Interfaces";
import { FolderSuggest } from "src/Utils/FolderSuggest";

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

		new Setting(containerEl)
			.setName("Playlist")
			.setDesc("Which playlist would you like to listen to?")
			.addDropdown((component) => {
				settings.playlists.forEach((playlist) => {
					if (playlist.folder) {
						component.addOption(
							customPlaylistId(playlist),
							playlist.name
						);
					}
				});
				component.addOption(MY_MUSIC_PLAYLIST_ID, "My Music");
				component.setValue(settings.playlist);
				component.onChange(async (value: string) => {
					await this.plugin.changePlaylist(value);
					this.display();
				});
			});

		new Setting(containerEl)
			.setName("Autoplay")
			.setDesc("Start playing the selected playlist when Obsidian starts.")
			.addToggle((component) => {
				component.setValue(settings.autoplay);
				component.onChange((value) => {
					settings.autoplay = value;
					this.plugin.saveSettings();
				});
			});

		new Setting(containerEl)
			.setName("Scroll song title")
			.setDesc("Save space on the status bar by scrolling the song title.")
			.addToggle((component) => {
				component.setValue(settings.scrollSongTitle);
				component.onChange((value) => {
					settings.scrollSongTitle = value;
					this.plugin.statusBar.updateScroll();
					this.plugin.saveSettings();
				});
			});

		new Setting(containerEl).setName("Playlists").setHeading();
		containerEl.createEl("p", {
			text: "Each playlist plays the music files in a folder of your vault, including its subfolders.",
		});

		settings.playlists.forEach((playlist, index) => {
			new Setting(containerEl)
				.setName(playlist.name)
				.setDesc(`Folder: ${playlist.folder}`)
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
						{ id: uuidv4(), name: "", folder: "/" },
						(playlist: Playlist) => {
							settings.playlists.push(playlist);
							this.plugin.saveSettings();
							this.plugin.statusBar.refreshPlaylistOptions();
							this.display();
						}
					).open();
				});
		});

		new Setting(containerEl).setName("My Music").setHeading();
		containerEl.createEl("p", {
			text: "My Music plays the music files in one folder of your vault, and has its own view with the full song list and search.",
		});

		new Setting(containerEl)
			.setName("Music folder")
			.setDesc(
				"Folder where your music files are. Subfolders are included."
			)
			.addText((component) => {
				component.setValue(settings.myMusicFolderPath);
				new FolderSuggest(this.app, component.inputEl);

				// Wait until the user stops typing before re-indexing, and don't re-render the settings tab
				// while they type, otherwise the input loses focus after every character.
				const reindexAfterTyping = debounce(
					() => this.plugin.onMyMusicFolderChanged(),
					1000,
					true
				);

				component.onChange((value: string) => {
					settings.myMusicFolderPath = value;
					this.plugin.saveSettings();
					reindexAfterTyping();
				});
			});

		new Setting(containerEl)
			.setName("Re-index playlist")
			.setDesc(
				"Playlists update automatically when music files are added, removed or moved in their folder. Use this if a playlist seems out of date."
			)
			.addExtraButton((component) => {
				component.setIcon("folder-sync");
				component.setTooltip("Re-index now");
				component.onClick(() => {
					this.plugin.reindexNow();
				});
			});
	}

	private async saveEditedPlaylist(index: number, playlist: Playlist) {
		const { settings } = this.plugin;
		const folderChanged = settings.playlists[index].folder !== playlist.folder;
		settings.playlists[index] = playlist;
		await this.plugin.saveSettings();
		this.plugin.statusBar.refreshPlaylistOptions();
		this.display();

		// Pick up the new folder's songs if this playlist is playing
		if (folderChanged && settings.playlist === customPlaylistId(playlist)) {
			await this.plugin.library.refresh({ notify: false });
		}
	}

	private async removePlaylist(index: number) {
		const { settings } = this.plugin;
		const [removed] = settings.playlists.splice(index, 1);
		await this.plugin.saveSettings();
		this.plugin.statusBar.refreshPlaylistOptions();
		this.display();

		if (settings.playlist === customPlaylistId(removed)) {
			// Switch to another playlist, but don't start playing it unasked
			await this.plugin.changePlaylist(
				getFallbackPlaylistId(settings),
				false
			);
		}
	}
}
