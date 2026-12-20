import { App, ButtonComponent, Modal, Setting, TextComponent } from "obsidian";
import { Playlist } from "src/Types/Interfaces";
import { FolderSuggest } from "src/Utils/FolderSuggest";

/**
 * Create or edit a playlist: a name and the vault folder it plays from.
 */
class EditPlaylistModal extends Modal {
	private playlist: Playlist;
	private onSave: (playlist: Playlist) => void;

	/**
	 * @param playlist edited in place; pass a copy to be able to cancel
	 */
	constructor(app: App, playlist: Playlist, onSave: (playlist: Playlist) => void) {
		super(app);
		this.playlist = playlist;
		this.onSave = onSave;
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
		contentEl.createEl("h2", { text: "Edit playlist" });

		let nameInput: TextComponent | undefined;
		let saveButton: ButtonComponent | undefined;

		const isValid = () =>
			this.playlist.name.trim() !== "" && this.playlist.folder.trim() !== "";

		const updateValidation = () => {
			nameInput?.inputEl.toggleClass(
				"minstrel-validation-error",
				this.playlist.name.trim() === ""
			);

			const disabled = !isValid();
			saveButton?.setDisabled(disabled);
			saveButton?.buttonEl.toggleClass("minstrel-button-disabled", disabled);
			saveButton?.buttonEl.toggleClass("mod-cta", !disabled);
		};

		new Setting(contentEl)
			.setName("Playlist name")
			.setDesc("What would you like to call the playlist?")
			.addText((component) => {
				nameInput = component;
				component.setValue(this.playlist.name);
				component.onChange((value: string) => {
					this.playlist.name = value;
					updateValidation();
				});
			});

		new Setting(contentEl)
			.setName("Folder")
			.setDesc(
				"Which folder contains the music files for this playlist? Subfolders are included."
			)
			.addText((component) => {
				component.setValue(this.playlist.folder);
				new FolderSuggest(this.app, component.inputEl);
				component.onChange((value: string) => {
					this.playlist.folder = value;
					updateValidation();
				});
			});

		new Setting(contentEl).addButton((component) => {
			saveButton = component;
			component.setButtonText("Save playlist");
			component.onClick(() => {
				if (!isValid()) {
					return;
				}
				this.onSave(this.playlist);
				this.close();
			});
		});

		updateValidation();
	}
}

export default EditPlaylistModal;
