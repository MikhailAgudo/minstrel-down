import {
	App,
	ButtonComponent,
	Modal,
	Setting,
	TFile,
	TextComponent,
} from "obsidian";
import { cleanPaths } from "src/Playlists";
import { Category, Playlist } from "src/Types/Interfaces";
import { findSong, getMusicFilesInFolder } from "src/Utils/musicFiles";
import { isSameName } from "src/Utils/names";
import { addLabeledSlider } from "src/Utils/settingControls";
import { SourceSuggest } from "src/Utils/SourceSuggest";
import {
	ResolvedSources,
	describeMissingSources,
	getPlaylistFiles,
	resolveSources,
} from "src/Utils/sources";

export interface EditPlaylistModalOptions {
	/** The playlist to edit. The modal edits a copy, so closing without saving changes nothing. */
	playlist: Playlist;
	/** Whether the playlist is being added, rather than edited */
	isNew: boolean;
	/** The categories the playlist can be in */
	categories: Category[];
	/** The other playlists, to warn about duplicate names (note buttons find playlists by name) */
	otherPlaylists: Playlist[];
	/** A song's title, to name a new playlist after its only song */
	getSongTitle: (song: TFile) => Promise<string>;
	/** Called with the edited playlist, trimmed, when the user saves */
	onSave: (playlist: Playlist) => void;
}

/** What the playlist will play, shown under the "Folders and songs" setting */
interface SourcesStatus {
	text: string;
	isError: boolean;
}

/**
 * Create or edit a playlist: a name, its category, the vault folders and songs it plays, and its own volume.
 */
class EditPlaylistModal extends Modal {
	private playlist: Playlist;
	/** What's in the fields for folders and songs. Which is which is looked up in the vault. */
	private sources: string[];
	/** The name that was filled in for a single song. Replaced as long as the user doesn't change it. */
	private suggestedName = "";
	private getSongTitle: (song: TFile) => Promise<string>;
	private onSave: (playlist: Playlist) => void;
	private isNew: boolean;
	private categories: Category[];
	private otherPlaylists: Playlist[];

	private saveButton?: ButtonComponent;
	private nameField?: TextComponent;
	private nameWarningEl?: HTMLElement;
	private sourcesStatusEl?: HTMLElement;
	private sourcesEl?: HTMLElement;
	private subfoldersSetting?: Setting;

	constructor(app: App, options: EditPlaylistModalOptions) {
		super(app);
		const { playlist } = options;
		this.playlist = { ...playlist };
		this.sources = [...playlist.folders, ...playlist.songs];
		// Always show at least one field to type in
		if (this.sources.length === 0) {
			this.sources.push("");
		}
		this.getSongTitle = options.getSongTitle;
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
				this.nameField = component;
				component.setValue(this.playlist.name);
				component.setPlaceholder("Tavern");
				component.onChange((value: string) => {
					this.playlist.name = value;
					this.updateValidation();
				});
				// Enter saves from the name field. Not from the fields below, where Enter picks a suggestion.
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

		const sourcesSetting = new Setting(contentEl)
			.setName("Folders and songs")
			.setDesc(
				"Start typing to pick a folder, for all the music in it, or a single song. You can add more than one."
			);
		this.sourcesStatusEl = sourcesSetting.descEl.createDiv({
			cls: "minstrel-folder-status",
		});
		this.sourcesEl = contentEl.createDiv();
		this.renderSources();

		new Setting(contentEl).addButton((component) =>
			component.setButtonText("Add another folder or song").onClick(() => {
				this.sources.push("");
				this.renderSources(true);
			})
		);

		this.subfoldersSetting = new Setting(contentEl)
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
	 * One text field per folder or song. Rebuilt only when one is added or removed, never while typing.
	 */
	private renderSources(focusLast = false) {
		const sourcesEl = this.sourcesEl;
		if (!sourcesEl) {
			return;
		}
		sourcesEl.empty();

		this.sources.forEach((source, index) => {
			const setting = new Setting(sourcesEl)
				.setClass("minstrel-source-row")
				.addText((component) => {
					component.setValue(source);
					component.setPlaceholder("Music/Tavern");
					new SourceSuggest(this.app, component.inputEl, {
						includeSongs: true,
					});
					component.onChange((value: string) => {
						this.sources[index] = value;
						this.onSourcesChanged();
					});
					if (focusLast && index === this.sources.length - 1) {
						window.setTimeout(() => component.inputEl.focus(), 0);
					}
				});

			if (this.sources.length > 1) {
				setting.addExtraButton((component) =>
					component
						.setIcon("x")
						.setTooltip("Remove")
						.onClick(() => {
							this.sources.splice(index, 1);
							this.renderSources();
							this.onSourcesChanged();
						})
				);
			}
		});
	}

	private onSourcesChanged() {
		this.updateValidation();
		if (this.isNew) {
			this.suggestName();
		}
	}

	/**
	 * Names a new playlist of one song after that song, unless the user named it. When the song turns out to be
	 * the wrong pick, its name goes with it.
	 */
	private async suggestName() {
		const sources = cleanPaths(this.sources);
		if (sources.length > 1) {
			return;
		}
		const song = findSong(this.app, sources[0] ?? "");
		const name = song ? await this.getSongTitle(song) : "";

		// Reading the title takes a moment, in which the user may have gone on
		const isCurrent = cleanPaths(this.sources).join() === sources.join();
		if (isCurrent && ["", this.suggestedName].includes(this.playlist.name)) {
			this.suggestedName = name;
			this.playlist.name = name;
			this.nameField?.setValue(name);
			this.updateValidation();
		}
	}

	private isValid({ folders, songs, missing }: ResolvedSources): boolean {
		return (
			this.playlist.name.trim() !== "" &&
			folders.length + songs.length > 0 &&
			missing.length === 0
		);
	}

	/**
	 * Updates the status of the folders and songs, the duplicate name warning and the save button as the user
	 * types.
	 */
	private updateValidation() {
		const sources = resolveSources(this.app, this.sources);
		if (this.sourcesStatusEl) {
			const { text, isError } = this.getSourcesStatus(sources);
			this.sourcesStatusEl.setText(text);
			this.sourcesStatusEl.toggleClass("minstrel-folder-status--error", isError);
		}
		// Single songs have no subfolders
		const hasOnlySongs =
			sources.songs.length > 0 &&
			sources.folders.length + sources.missing.length === 0;
		this.subfoldersSetting?.settingEl.toggle(!hasOnlySongs);

		this.nameWarningEl?.setText(
			this.hasDuplicateName()
				? "Another playlist in this category has this name. Note buttons and links will play the first one."
				: ""
		);

		const disabled = !this.isValid(sources);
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
	 * Tells the user what the playlist will play while they pick its folders and songs.
	 */
	private getSourcesStatus({
		folders,
		songs,
		missing,
	}: ResolvedSources): SourcesStatus {
		if (missing.length > 0) {
			return { text: describeMissingSources(missing), isError: true };
		}
		if (folders.length === 0 && songs.length === 0) {
			return { text: "Pick a folder or a song.", isError: false };
		}
		if (folders.length === 0) {
			return {
				text:
					songs.length === 1
						? "Plays this song on repeat."
						: `${songs.length} songs.`,
				isError: false,
			};
		}

		const { includeSubfolders } = this.playlist;
		const count = getPlaylistFiles(this.app, {
			folders,
			songs,
			includeSubfolders,
		}).length;
		if (count > 0) {
			const files = `${count} music ${count === 1 ? "file" : "files"}`;
			const where = folders.length === 1 ? "in this folder" : "in these folders";
			return {
				text: `${files} ${songs.length > 0 ? "in total" : where}.`,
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
		const sources = resolveSources(this.app, this.sources);
		if (!this.isValid(sources)) {
			return;
		}
		this.onSave({
			...this.playlist,
			name: this.playlist.name.trim(),
			folders: sources.folders,
			songs: sources.songs,
		});
		this.close();
	}
}

export default EditPlaylistModal;
