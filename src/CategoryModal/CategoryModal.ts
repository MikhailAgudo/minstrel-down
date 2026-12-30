import { App, ButtonComponent, Modal, Setting } from "obsidian";
import { Playlist } from "src/Types/Interfaces";
import { SubfolderScan, folderExists, scanSubfolders } from "src/Utils/folders";
import { SourceSuggest } from "src/Utils/SourceSuggest";

/** What the user entered. `subfolders` is empty when no folder was asked for or given. */
export interface CategoryModalResult {
	name: string;
	subfolders: SubfolderScan["subfolders"];
}

export interface CategoryModalOptions {
	title: string;
	saveText: string;
	/** Asks for a name, starting with this one. Leave out to not ask. */
	name?: string;
	/** Why the category can't have this name, or "" when it can */
	getNameProblem?: (name: string) => string;
	/** Asks for a folder whose subfolders become playlists. Leave out to not ask. */
	folder?: {
		isRequired: boolean;
		/** The playlists the category already has, to not add them twice */
		playlists: Playlist[];
	};
	onSave: (result: CategoryModalResult) => void;
}

/**
 * Adds a category, renames one, or fills one with playlists from a folder, depending on what it asks for.
 */
export default class CategoryModal extends Modal {
	private options: CategoryModalOptions;
	private name: string;
	private folder = "";
	/** What's in the folder, or undefined when there's no such folder (yet) */
	private scan?: SubfolderScan;
	private nameProblemEl?: HTMLElement;
	private folderStatusEl?: HTMLElement;
	private saveButton?: ButtonComponent;

	constructor(app: App, options: CategoryModalOptions) {
		super(app);
		this.options = options;
		this.name = options.name ?? "";
	}

	onOpen() {
		const { contentEl, options } = this;
		this.titleEl.setText(options.title);

		if (options.name !== undefined) {
			this.addNameField();
		}
		if (options.folder) {
			this.addFolderField(options.name === undefined);
		}
		new Setting(contentEl).addButton((component) => {
			this.saveButton = component;
			component.setButtonText(options.saveText).onClick(() => this.save());
		});
		this.updateValidation();
	}

	onClose() {
		this.contentEl.empty();
	}

	private addNameField() {
		const setting = new Setting(this.contentEl)
			.setName("Name")
			.setDesc("Also used in note buttons and links.")
			.addText((component) => {
				component
					.setPlaceholder("Weather")
					.setValue(this.name)
					.onChange((value) => {
						this.name = value;
						this.updateValidation();
					});
				component.inputEl.addEventListener("keydown", (event) => {
					if (event.key === "Enter" && !event.isComposing) {
						event.preventDefault();
						this.save();
					}
				});
				window.setTimeout(() => component.inputEl.focus(), 0);
			});
		this.nameProblemEl = setting.descEl.createDiv({
			cls: "minstrel-folder-status minstrel-folder-status--error",
		});
	}

	private addFolderField(focus: boolean) {
		const setting = new Setting(this.contentEl)
			.setName(
				this.options.folder?.isRequired
					? "Folder"
					: "Fill from a folder (optional)"
			)
			.setDesc("Each subfolder with music in it becomes a playlist.")
			.addText((component) => {
				component.setPlaceholder("Audio/Weather").onChange((value) => {
					this.folder = value.trim();
					this.scan = this.scanFolder();
					this.updateValidation();
				});
				new SourceSuggest(this.app, component.inputEl, {
					includeSongs: false,
				});
				if (focus) {
					window.setTimeout(() => component.inputEl.focus(), 0);
				}
			});
		this.folderStatusEl = setting.descEl.createDiv({
			cls: "minstrel-folder-status",
		});
	}

	private scanFolder(): SubfolderScan | undefined {
		if (!this.folder || !folderExists(this.app, this.folder)) {
			return undefined;
		}
		const playlists = this.options.folder?.playlists ?? [];
		return scanSubfolders(this.app, this.folder, playlists);
	}

	private getNameProblem(): string {
		return this.name.trim()
			? this.options.getNameProblem?.(this.name) ?? ""
			: "";
	}

	private isValid(): boolean {
		const { name, folder } = this.options;
		if (name !== undefined && (!this.name.trim() || this.getNameProblem())) {
			return false;
		}
		if (!folder || (!folder.isRequired && !this.folder)) {
			return true;
		}
		return Boolean(this.scan?.subfolders.length);
	}

	private updateValidation() {
		this.nameProblemEl?.setText(this.getNameProblem());
		if (this.folderStatusEl) {
			this.folderStatusEl.setText(this.describeFolder());
			this.folderStatusEl.toggleClass(
				"minstrel-folder-status--error",
				Boolean(this.folder) && !this.scan?.subfolders.length
			);
		}

		const disabled = !this.isValid();
		this.saveButton?.setDisabled(disabled);
		this.saveButton?.buttonEl.toggleClass("minstrel-button-disabled", disabled);
		this.saveButton?.buttonEl.toggleClass("mod-cta", !disabled);
	}

	/**
	 * Tells the user which playlists the folder gives while they pick it.
	 */
	private describeFolder(): string {
		if (!this.folder) {
			return "";
		}
		if (!this.scan) {
			return `"${this.folder}" doesn't exist in your vault.`;
		}

		const { subfolders, existingCount, looseFileCount } = this.scan;
		const names = subfolders.map(({ name }) => name).join(", ");
		const parts = [
			subfolders.length > 0
				? `${count(subfolders.length, "playlist")}: ${names}.`
				: `No ${existingCount > 0 ? "other " : ""}subfolders with music here.`,
		];
		if (existingCount > 0) {
			parts.push(`${count(existingCount, "subfolder")} already added.`);
		}
		if (looseFileCount > 0) {
			parts.push(
				`${count(looseFileCount, "music file")} directly in this folder left out.`
			);
		}
		return parts.join(" ");
	}

	private save() {
		if (!this.isValid()) {
			return;
		}
		this.options.onSave({
			name: this.name.trim(),
			subfolders: this.scan?.subfolders ?? [],
		});
		this.close();
	}
}

/** "1 playlist", "2 playlists" */
function count(amount: number, noun: string): string {
	return `${amount} ${noun}${amount === 1 ? "" : "s"}`;
}
