import { ButtonComponent, Modal, Setting, TextComponent } from "obsidian";
import SoundscapesPlugin from "../../main";
import { CustomSoundscape } from "src/Types/Interfaces";
import { FolderSuggest } from "src/Utils/FolderSuggest";

class EditCustomSoundscapeModal extends Modal {
	_customSoundscape: CustomSoundscape;
	_onSave: Function;

	constructor(
		plugin: SoundscapesPlugin,
		customSoundscape: CustomSoundscape,
		onSave: Function
	) {
		super(plugin.app);
		this._customSoundscape = customSoundscape;
		this._onSave = onSave;
	}

	onOpen() {
		this.display();
	}

	onClose() {
		const { contentEl } = this;
		contentEl.empty();
	}

	/**
	 * Builds the modal once. Typing only updates the validation state in place:
	 * rebuilding the modal on every change would destroy the input being typed in and drop its focus.
	 */
	display(): void {
		const { contentEl } = this;

		contentEl.empty();

		contentEl.createEl("h2", { text: "Edit custom soundscape" });

		let nameInput: TextComponent;
		let saveButton: ButtonComponent;

		const updateValidation = () => {
			const nameMissing = this._customSoundscape.name.trim() === "";
			const folderMissing = this._customSoundscape.folder.trim() === "";

			nameInput.inputEl.toggleClass(
				"soundscapes-validation-error",
				nameMissing
			);

			const disabled = nameMissing || folderMissing;
			saveButton.setDisabled(disabled);
			saveButton.buttonEl.toggleClass(
				"soundscapes-button-disabled",
				disabled
			);
			saveButton.buttonEl.toggleClass("mod-cta", !disabled);
		};

		new Setting(contentEl)
			.setName("Soundscape name")
			.setDesc(`What would you like to call the soundscape?`)
			.addText((component) => {
				nameInput = component;
				component.setValue(this._customSoundscape.name);
				component.onChange((value: string) => {
					this._customSoundscape.name = value;
					updateValidation();
				});
			});

		new Setting(contentEl)
			.setName("Folder")
			.setDesc(`Which folder contains the music files for this soundscape?`)
			.addText((component) => {
				component.setValue(this._customSoundscape.folder);
				new FolderSuggest(this.app, component.inputEl);
				component.onChange((value: string) => {
					this._customSoundscape.folder = value;
					updateValidation();
				});
			});

		new Setting(contentEl).addButton((component) => {
			saveButton = component;
			component.setButtonText("Save custom soundscape");
			component.onClick(() => {
				if (
					this._customSoundscape.name.trim() === "" ||
					this._customSoundscape.folder.trim() === ""
				) {
					return;
				}
				this._onSave(this._customSoundscape);
				this.close();
			});
		});

		updateValidation();
	}
}

export default EditCustomSoundscapeModal;
