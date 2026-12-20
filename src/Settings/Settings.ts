import SoundscapesPlugin from "main";
import { App, PluginSettingTab, Setting, debounce } from "obsidian";
import { v4 as uuidv4 } from "uuid";
import ConfirmModal from "src/ConfirmModal/ConfirmModal";
import EditCustomSoundscapeModal from "src/EditCustomSoundscapeModal/EditCustomSoundscapeModal";
import SOUNDSCAPES from "src/Soundscapes";
import { SOUNDSCAPE_TYPE } from "src/Types/Enums";
import { CustomSoundscape, LocalMusicFile } from "src/Types/Interfaces";
import { FolderSuggest } from "src/Utils/FolderSuggest";

export interface SoundscapesPluginSettings {
	soundscape: string;
	volume: number;
	autoplay: boolean;
	scrollSongTitle: boolean;
	customSoundscapes: CustomSoundscape[];
	myMusicIndex: LocalMusicFile[];
	myMusicFolderPath: string;
	reindexFrequency: string;
	myMusicShuffle: boolean;
	currentTrackIndex: number;
	/** Path of the current track. Used to restore it, since its position in the index changes as files are added or removed. */
	currentTrackPath?: string;
}

export const DEFAULT_SETTINGS: SoundscapesPluginSettings = {
	soundscape: SOUNDSCAPE_TYPE.MY_MUSIC,
	volume: 25,
	autoplay: false,
	scrollSongTitle: false,
	customSoundscapes: [],
	myMusicIndex: [],
	myMusicFolderPath: "",
	reindexFrequency: "5",
	myMusicShuffle: true,
	currentTrackIndex: 0,
};

export class SoundscapesSettingsTab extends PluginSettingTab {
	plugin: SoundscapesPlugin;

	constructor(app: App, plugin: SoundscapesPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;

		containerEl.empty();

		new Setting(containerEl)
			.setName("Soundscape")
			.setDesc(`Which soundscape would you like to listen to?`)
			.addDropdown((component) => {
				Object.values(SOUNDSCAPES).forEach((soundscape) => {
					component.addOption(soundscape.id, soundscape.name);
				});

				this.plugin.settings.customSoundscapes.forEach(
					(customSoundscape) => {
						if (customSoundscape.folder) {
							component.addOption(
								`${SOUNDSCAPE_TYPE.CUSTOM}_${customSoundscape.id}`,
								customSoundscape.name
							);
						}
					}
				);

				component.addOption(SOUNDSCAPE_TYPE.MY_MUSIC, "My Music");

				component.setValue(this.plugin.settings.soundscape);

				component.onChange((value: string) => {
					this.plugin.changeSoundscape(value);
					this.display();
				});
			});

		new Setting(containerEl)
			.setName("Autoplay soundscape")
			.setDesc(`Automatically play chosen soundscape on startup?`)
			.addToggle((component) => {
				component.setValue(this.plugin.settings.autoplay);
				component.onChange((value) => {
					this.plugin.settings.autoplay = value;
					this.plugin.saveSettings();
				});
			});

		new Setting(containerEl)
			.setName("Scroll song title")
			.setDesc(`Save space on the status bar by scrolling song title?`)
			.addToggle((component) => {
				component.setValue(this.plugin.settings.scrollSongTitle);
				component.onChange((value) => {
					this.plugin.settings.scrollSongTitle = value;
					this.plugin.toggleNowPlayingScroll();
					this.plugin.saveSettings();
				});
			});

		containerEl.createEl("h1", { text: "Custom soundscapes" });
		containerEl.createEl("p", {
			text: "Custom soundscapes allow you to create your own playlists by selecting a folder in your Obsidian Vault.",
		});

		this.plugin.settings.customSoundscapes.forEach(
			(customSoundscape, index) => {
				new Setting(containerEl)
					.setName(customSoundscape.name)
					.setDesc(`Folder: ${customSoundscape.folder}`)
					.addButton((component) => {
						component.setButtonText("Edit");

						component.onClick(() => {
							new EditCustomSoundscapeModal(
								this.plugin,
								// Gross way to deep clone the object
								JSON.parse(JSON.stringify(customSoundscape)),
								(
									modifiedCustomSoundscape: CustomSoundscape
								) => {
									this.plugin.settings.customSoundscapes[
										index
									] = modifiedCustomSoundscape;
									this.plugin.saveSettings();
									this.display();
									this.plugin.populateChangeSoundscapeButton();
								}
							).open();
						});
					})
					.addButton((component) => {
						component.setButtonText("Remove");
						component.setClass("mod-warning");

						component.onClick(() => {
							new ConfirmModal(
								this.plugin.app,
								() => {
									this.plugin.settings.customSoundscapes.splice(
										index,
										1
									);
									this.plugin.populateChangeSoundscapeButton();

									if (
										this.plugin.settings.soundscape ===
										`${SOUNDSCAPE_TYPE.CUSTOM}_${customSoundscape.id}`
									) {
										// Switch to another playlist, but don't start playing it unasked
										this.plugin.changeSoundscape(
											this.plugin.getFallbackSoundscape(),
											false
										);
									}

									this.plugin.saveSettings();
									this.display();
								},
								"Remove custom soundscape",
								`This will remove your custom soundscape "${customSoundscape.name}". Are you sure?`,
								"Remove"
							).open();
						});
					});
			}
		);

		new Setting(containerEl).addButton((component) => {
			component
				.setButtonText("Add custom soundscape")
				.setCta()
				.onClick(() => {
					new EditCustomSoundscapeModal(
						this.plugin,
						{ id: uuidv4(), name: "", folder: "/" },
						(customSoundscape: CustomSoundscape) => {
							this.plugin.settings.customSoundscapes.push(
								customSoundscape
							);
							this.plugin.saveSettings();
							this.display();
							this.plugin.populateChangeSoundscapeButton();
						}
					).open();
				});
		});

		containerEl.createEl("h1", { text: "My Music" });
		containerEl.createEl("p", {
			text: "The My Music Soundscape plays music files from your local computer. It includes a dedicated view for managing your music in addition to the mini-player on the statusbar.",
		});

		new Setting(containerEl)
			.setName("Music path")
			.setDesc(
				`Path to where your music files are located. Plugin will also search through all subfolders of the provided folder.`
			)
			.addText((component) => {
				component.setValue(this.plugin.settings.myMusicFolderPath);
				new FolderSuggest(this.plugin.app, component.inputEl);

				// Wait until the user stops typing before re-indexing, and don't re-render the settings tab
				// while they type, otherwise the input loses focus after every character.
				const reindexAfterTyping = debounce(
					async () => {
						if (
							this.plugin.settings.soundscape !==
							SOUNDSCAPE_TYPE.MY_MUSIC
						) {
							return;
						}
						this.plugin.settings.myMusicIndex = [];
						await this.plugin.indexMusicLibrary();
						this.plugin.currentTrackIndex = 0;
						this.plugin.onSoundscapeChange(false);
					},
					1000,
					true
				);

				component.onChange((value: string) => {
					this.plugin.settings.myMusicFolderPath = value;
					this.plugin.debouncedSaveSettings();
					reindexAfterTyping();
				});
			});

		new Setting(containerEl)
			.setName("Periodic re-index")
			.setDesc(
				"To keep your music library up to date, the plugin needs to occasionally re-index from your music folder. You can disable this if you would prefer to manually trigger re-indexes. Re-indexes will also be triggered on startup of Obsidian or when the Soundscape or music folder path are changed."
			)
			.addDropdown((component) => {
				component.addOption("never", "Never");
				component.addOption("5", "5 Minutes (default)");
				component.addOption("15", "15 Minutes");
				component.addOption("30", "30 Minutes");
				component.addOption("60", "60 Minutes");
				component.addOption("1440", "Daily");

				component.setValue(this.plugin.settings.reindexFrequency);

				component.onChange((value) => {
					this.plugin.settings.reindexFrequency = value;
					this.plugin.saveSettings();
					this.display();
				});
			})
			.addExtraButton((component) => {
				component.setIcon("folder-sync");
				component.setTooltip("Re-index now");

				component.onClick(() => {
					this.plugin.indexMusicLibrary();
				});
			});
	}
}
