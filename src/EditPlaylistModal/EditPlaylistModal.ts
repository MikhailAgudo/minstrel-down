import { App, ButtonComponent, Modal, Setting } from "obsidian";
import { cleanFolders } from "src/Playlists";
import { Category, Playlist } from "src/Types/Interfaces";
import { FolderSuggest } from "src/Utils/FolderSuggest";
import { folderExists } from "src/Utils/folders";
import { isSameName } from "src/Utils/names";
import { addLabeledSlider } from "src/Utils/settingControls";
import {
	getMusicFilesInFolder,
	getMusicFilesInFolders,
} from "src/Utils/musicFiles";

export interface EditPlaylistModalOptions {
	/** The playlist to edit. The modal edits a copy, so closing without saving changes nothing. */
	playlist: Playlist;
	/** Whether the playlist is being added, rather than edited */
	isNew: boolean;
	/** The categories the playlist can be in */
	categories: Category[];
	/** The other playlists, to warn about duplicate names (note buttons find playlists by name) */
	otherPlaylists: Playlist[];
	/** Called with the edited playlist, trimmed, when the user saves */
	onSave: (playlist: Playlist) => void;
}

/** What the folders hold, shown under the "Folders" setting */
interface FolderStatus {
	text: string;
	isError: boolean;
}

/**
 * Create or edit a playlist: a name, its category, the vault folders it plays from, and its own volume.
 */
class EditPlaylistModal extends Modal {
	private playlist: Playlist;
	private onSave: (playlist: Playlist) => void;
	private isNew: boolean;
	private categories: Category[];
	private otherPlaylists: Playlist[];

	private saveButton?: ButtonComponent;
	private nameWarningEl?: HTMLElement;
	private folderStatusEl?: HTMLElement;
	private foldersEl?: HTMLElement;

	constructor(app: App, options: EditPlaylistModalOptions) {
		super(app);
		const { playlist } = options;
		this.playlist = { ...playlist, folders: [...playlist.folders] };
		// Always show at least one folder field to type in
		if (this.playlist.folders.length === 0) {
			this.playlist.folders.push("");
		}
		this.onSave = options.onSave;
		this.isNew = options.isNew;
		this.categories = options.categories;
		this.otherPlaylists = options.otherPlaylists;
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

		new Setting(contentEl)
			.setName("Category")
			.setDesc("One playlist of each category plays at a time.")
			.addDropdown((component) => {
				this.categories.forEach(({ id, name }) =>
					component.addOption(id, name)
				);
				component.setValue(this.playlist.category).onChange((value) => {
					this.playlist.category = value;
					this.updateValidation();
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

		addLabeledSlider(
			new Setting(contentEl)
				.setName("Volume")
				.setDesc(
					"Relative to its category's volume, to even out playlists that are louder than others."
				),
			{
				min: 0,
				max: 100,
				step: 5,
				value: this.playlist.volume,
				format: (volume) => `${volume}%`,
				onChange: (volume) => {
					this.playlist.volume = volume;
				},
			}
		);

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

	private isValid(): boolean {
		const folders = cleanFolders(this.playlist.folders);
		return (
			this.playlist.name.trim() !== "" &&
			folders.length > 0 &&
			folders.every((folder) => folderExists(this.app, folder))
		);
	}

	/**
	 * Updates the folder status, the duplicate name warning and the save button as the user types.
	 */
	private updateValidation() {
		if (this.folderStatusEl) {
			const { text, isError } = this.getFolderStatus(
				cleanFolders(this.playlist.folders)
			);
			this.folderStatusEl.setText(text);
			this.folderStatusEl.toggleClass("minstrel-folder-status--error", isError);
		}

		this.nameWarningEl?.setText(
			this.hasDuplicateName()
				? "Another playlist in this category has this name. Note buttons and links will play the first one."
				: ""
		);

		const disabled = !this.isValid();
		this.saveButton?.setDisabled(disabled);
		this.saveButton?.buttonEl.toggleClass("minstrel-button-disabled", disabled);
		this.saveButton?.buttonEl.toggleClass("mod-cta", !disabled);
	}

	private hasDuplicateName(): boolean {
		const { name, category } = this.playlist;
		return (
			name.trim() !== "" &&
			this.otherPlaylists.some(
				(other) =>
					other.category === category && isSameName(other.name, name)
			)
		);
	}

	/**
	 * Tells the user what the folders hold while they pick them: missing folders, or how many music files.
	 */
	private getFolderStatus(folders: string[]): FolderStatus {
		if (folders.length === 0) {
			return { text: "Pick a folder.", isError: false };
		}

		const missing = folders.filter((folder) => !folderExists(this.app, folder));
		if (missing.length > 0) {
			return {
				text: `${missing.map((folder) => `"${folder}"`).join(", ")} ${
					missing.length === 1 ? "doesn't" : "don't"
				} exist in your vault.`,
				isError: true,
			};
		}

		const { includeSubfolders } = this.playlist;
		const count = getMusicFilesInFolders(
			this.app,
			folders,
			includeSubfolders
		).length;
		if (count > 0) {
			const where = folders.length === 1 ? "this folder" : "these folders";
			return {
				text: `${count} music ${count === 1 ? "file" : "files"} in ${where}.`,
				isError: false,
			};
		}

		// A hint when the files are all in subfolders that are left out
		const hasMusicInSubfolders =
			!includeSubfolders &&
			folders.some(
				(folder) => getMusicFilesInFolder(this.app, folder, true).length > 0
			);
		return {
			text: hasMusicInSubfolders
				? 'No music files in these folders yet. Turn on "Include subfolders" to play the music in their subfolders.'
				: "No music files in these folders yet.",
			isError: true,
		};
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
