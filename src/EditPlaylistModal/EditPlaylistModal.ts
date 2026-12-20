import { App, ButtonComponent, Modal, Setting, TFolder } from "obsidian";
import { Playlist } from "src/Types/Interfaces";
import { FolderSuggest } from "src/Utils/FolderSuggest";
import getVaultMusicFiles from "src/Utils/getAllMusicFiles";

/**
 * Create or edit a playlist: a name and the vault folder it plays from.
 */
class EditPlaylistModal extends Modal {
	private playlist: Playlist;
	private onSave: (playlist: Playlist) => void;
	private isNew: boolean;

	/**
	 * @param playlist edited in place; pass a copy to be able to cancel
	 */
	constructor(
		app: App,
		playlist: Playlist,
		onSave: (playlist: Playlist) => void,
		isNew = false
	) {
		super(app);
		this.playlist = playlist;
		this.onSave = onSave;
		this.isNew = isNew;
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

		let saveButton: ButtonComponent | undefined;
		// Created below, under the folder setting's description
		const folderStatus: { el?: HTMLElement } = {};

		const folderExists = () => {
			const folder = this.playlist.folder.trim();
			return (
				folder === "/" ||
				this.app.vault.getAbstractFileByPath(folder) instanceof TFolder
			);
		};

		const isValid = () =>
			this.playlist.name.trim() !== "" && folderExists();

		const updateValidation = () => {
			const folder = this.playlist.folder.trim();

			// Tell the user what the folder holds while they pick it
			const folderStatusEl = folderStatus.el;
			if (folderStatusEl) {
				let status = "";
				let isError = false;
				if (folder === "") {
					status = "Pick a folder.";
				} else if (!folderExists()) {
					status = "This folder doesn't exist in your vault.";
					isError = true;
				} else {
					const count = getVaultMusicFiles(this.app, folder).length;
					status =
						count === 0
							? "No music files in this folder yet."
							: `${count} music ${count === 1 ? "file" : "files"} in this folder.`;
					isError = count === 0;
				}
				folderStatusEl.setText(status);
				folderStatusEl.toggleClass("minstrel-folder-status--error", isError);
			}

			const disabled = !isValid();
			saveButton?.setDisabled(disabled);
			saveButton?.buttonEl.toggleClass("minstrel-button-disabled", disabled);
			saveButton?.buttonEl.toggleClass("mod-cta", !disabled);
		};

		const save = () => {
			if (!isValid()) {
				return;
			}
			this.playlist.name = this.playlist.name.trim();
			this.playlist.folder = this.playlist.folder.trim();
			this.onSave(this.playlist);
			this.close();
		};

		// Enter saves from the name field. Not from the folder field, where Enter picks a suggestion.
		const saveOnEnter = (event: KeyboardEvent) => {
			if (event.key === "Enter" && !event.isComposing) {
				event.preventDefault();
				save();
			}
		};

		new Setting(contentEl)
			.setName("Name")
			.setDesc("Shown in the playlist picker.")
			.addText((component) => {
				component.setValue(this.playlist.name);
				component.setPlaceholder("Tavern");
				component.onChange((value: string) => {
					this.playlist.name = value;
					updateValidation();
				});
				component.inputEl.addEventListener("keydown", saveOnEnter);
				window.setTimeout(() => component.inputEl.focus(), 0);
			});

		const folderSetting = new Setting(contentEl)
			.setName("Folder")
			.setDesc(
				"The music files in this folder and its subfolders. Start typing to pick a folder."
			)
			.addText((component) => {
				component.setValue(this.playlist.folder);
				new FolderSuggest(this.app, component.inputEl);
				component.onChange((value: string) => {
					this.playlist.folder = value;
					updateValidation();
				});
			});
		folderStatus.el = folderSetting.descEl.createDiv({
			cls: "minstrel-folder-status",
		});

		new Setting(contentEl).addButton((component) => {
			saveButton = component;
			component.setButtonText("Save playlist");
			component.onClick(save);
		});

		updateValidation();
	}
}

export default EditPlaylistModal;
