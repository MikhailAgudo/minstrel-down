import { App, ButtonComponent, Modal, Setting, TFolder } from "obsidian";
import { cleanFolders } from "src/Playlists";
import { Playlist } from "src/Types/Interfaces";
import { FolderSuggest } from "src/Utils/FolderSuggest";
import {
	getMusicFilesInFolder,
	getMusicFilesInFolders,
} from "src/Utils/musicFiles";

/**
 * Create or edit a playlist: a name, the vault folders it plays from, and its own volume.
 */
class EditPlaylistModal extends Modal {
	private playlist: Playlist;
	private onSave: (playlist: Playlist) => void;
	private isNew: boolean;
	/** Names of the other playlists, to warn about duplicates (note buttons find playlists by name) */
	private otherNames: string[];

	private saveButton?: ButtonComponent;
	private nameWarningEl?: HTMLElement;
	private folderStatusEl?: HTMLElement;
	private foldersEl?: HTMLElement;

	/**
	 * @param playlist edited in place; pass a copy to be able to cancel
	 */
	constructor(
		app: App,
		playlist: Playlist,
		onSave: (playlist: Playlist) => void,
		isNew = false,
		otherNames: string[] = []
	) {
		super(app);
		this.playlist = { ...playlist, folders: [...playlist.folders] };
		if (this.playlist.folders.length === 0) {
			this.playlist.folders.push("");
		}
		this.onSave = onSave;
		this.isNew = isNew;
		this.otherNames = otherNames.map((name) => name.trim().toLowerCase());
	}

	onOpen() {
		this.display();
	}

	onClose() {
		this.contentEl.empty();
	}

	/**
	 * Builds the modal once. Typing only updates the validation state in place:
	 * rebuilding the modal on every change would destroy the input being typed in and drop its focus.
	 */
	display(): void {
		const { contentEl } = this;

		contentEl.empty();
		this.titleEl.setText(this.isNew ? "Add playlist" : "Edit playlist");

		new Setting(contentEl)
			.setName("Name")
			.setDesc("Shown in the playlist picker, and used by note buttons and links.")
			.addText((component) => {
				component.setValue(this.playlist.name);
				component.setPlaceholder("Tavern");
				component.onChange((value: string) => {
					this.playlist.name = value;
					this.updateValidation();
				});
				// Enter saves from the name field. Not from the folder fields, where Enter picks a suggestion.
				component.inputEl.addEventListener("keydown", (event) => {
					if (event.key === "Enter" && !event.isComposing) {
						event.preventDefault();
						this.save();
					}
				});
				window.setTimeout(() => component.inputEl.focus(), 0);
			})
			.then((setting) => {
				this.nameWarningEl = setting.descEl.createDiv({
					cls: "minstrel-folder-status minstrel-folder-status--error",
				});
			});

		const foldersSetting = new Setting(contentEl)
			.setName("Folders")
			.setDesc(
				"The music files in these folders. Start typing to pick a folder, or add more than one."
			);
		this.folderStatusEl = foldersSetting.descEl.createDiv({
			cls: "minstrel-folder-status",
		});
		this.foldersEl = contentEl.createDiv();
		this.renderFolders();

		new Setting(contentEl).addButton((component) =>
			component.setButtonText("Add another folder").onClick(() => {
				this.playlist.folders.push("");
				this.renderFolders(true);
			})
		);

		new Setting(contentEl)
			.setName("Include subfolders")
			.setDesc("Also play the music in folders inside these folders.")
			.addToggle((component) =>
				component
					.setValue(this.playlist.includeSubfolders)
					.onChange((value) => {
						this.playlist.includeSubfolders = value;
						this.updateValidation();
					})
			);

		const volumeSetting = new Setting(contentEl)
			.setName("Volume")
			.setDesc(
				"Relative to the music (or ambience) volume, to even out playlists that are louder than others."
			);
		const volumeLabel = volumeSetting.controlEl.createSpan({
			cls: "minstrel-volume-label",
		});
		const showVolume = () =>
			volumeLabel.setText(`${this.playlist.volume}%`);
		volumeSetting.addSlider((component) =>
			component
				.setLimits(0, 100, 5)
				.setValue(this.playlist.volume)
				.onChange((value) => {
					this.playlist.volume = value;
					showVolume();
				})
		);
		showVolume();

		new Setting(contentEl).addButton((component) => {
			this.saveButton = component;
			component.setButtonText("Save playlist");
			component.onClick(() => this.save());
		});

		this.updateValidation();
	}

	/**
	 * One text field per folder. Rebuilt only when a folder is added or removed, never while typing.
	 */
	private renderFolders(focusLast = false) {
		const foldersEl = this.foldersEl;
		if (!foldersEl) {
			return;
		}
		foldersEl.empty();

		this.playlist.folders.forEach((folder, index) => {
			const setting = new Setting(foldersEl)
				.setClass("minstrel-folder-row")
				.addText((component) => {
					component.setValue(folder);
					component.setPlaceholder("Music/Tavern");
					new FolderSuggest(this.app, component.inputEl);
					component.onChange((value: string) => {
						this.playlist.folders[index] = value;
						this.updateValidation();
					});
					if (focusLast && index === this.playlist.folders.length - 1) {
						window.setTimeout(() => component.inputEl.focus(), 0);
					}
				});

			if (this.playlist.folders.length > 1) {
				setting.addExtraButton((component) =>
					component
						.setIcon("x")
						.setTooltip("Remove this folder")
						.onClick(() => {
							this.playlist.folders.splice(index, 1);
							this.renderFolders();
							this.updateValidation();
						})
				);
			}
		});
	}

	private folderExists(folder: string): boolean {
		return (
			folder === "/" ||
			this.app.vault.getAbstractFileByPath(folder) instanceof TFolder
		);
	}

	private isValid(): boolean {
		const folders = cleanFolders(this.playlist.folders);
		return (
			this.playlist.name.trim() !== "" &&
			folders.length > 0 &&
			folders.every((folder) => this.folderExists(folder))
		);
	}

	private updateValidation() {
		const folders = cleanFolders(this.playlist.folders);

		// Tell the user what the folders hold while they pick them
		if (this.folderStatusEl) {
			let status = "";
			let isError = false;
			const missing = folders.filter((folder) => !this.folderExists(folder));
			if (folders.length === 0) {
				status = "Pick a folder.";
			} else if (missing.length > 0) {
				status = `${missing.map((folder) => `"${folder}"`).join(", ")} ${
					missing.length === 1 ? "doesn't" : "don't"
				} exist in your vault.`;
				isError = true;
			} else {
				const count = getMusicFilesInFolders(
					this.app,
					folders,
					this.playlist.includeSubfolders
				).length;
				const where =
					folders.length === 1 ? "this folder" : "these folders";
				status =
					count === 0
						? "No music files in these folders yet."
						: `${count} music ${count === 1 ? "file" : "files"} in ${where}.`;
				isError = count === 0;

				// A hint when the files are all in subfolders that are left out
				if (
					count === 0 &&
					!this.playlist.includeSubfolders &&
					folders.some(
						(folder) => getMusicFilesInFolder(this.app, folder, true).length > 0
					)
				) {
					status += " Turn on \"Include subfolders\" to play the music in their subfolders.";
				}
			}
			this.folderStatusEl.setText(status);
			this.folderStatusEl.toggleClass("minstrel-folder-status--error", isError);
		}

		if (this.nameWarningEl) {
			const name = this.playlist.name.trim().toLowerCase();
			this.nameWarningEl.setText(
				name && this.otherNames.includes(name)
					? "Another playlist has this name. Note buttons and links will play the first one."
					: ""
			);
		}

		const disabled = !this.isValid();
		this.saveButton?.setDisabled(disabled);
		this.saveButton?.buttonEl.toggleClass("minstrel-button-disabled", disabled);
		this.saveButton?.buttonEl.toggleClass("mod-cta", !disabled);
	}

	private save() {
		if (!this.isValid()) {
			return;
		}
		this.onSave({
			...this.playlist,
			name: this.playlist.name.trim(),
			folders: cleanFolders(this.playlist.folders),
		});
		this.close();
	}
}

export default EditPlaylistModal;
