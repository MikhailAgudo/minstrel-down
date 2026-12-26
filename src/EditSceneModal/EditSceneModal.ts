import { ButtonComponent, Modal, Setting } from "obsidian";
import type MinstrelPlugin from "main";
import { getPlayablePlaylistsIn } from "src/Playlists";
import {
	captureCategories,
	getSceneCategory,
	getSceneNameProblem,
} from "src/Scenes/scenes";
import { saveScene } from "src/Settings/edits";
import { Category, Scene, SceneCategory } from "src/Types/Interfaces";
import { sortByName } from "src/Utils/names";
import { addLabeledSlider } from "src/Utils/settingControls";

/** The dropdown's values that aren't a playlist's id */
const OFF = "off";
const LEAVE_AS_IS = "leave";

export interface EditSceneModalOptions {
	/** The scene to edit. The modal edits a copy, so closing without saving changes nothing. */
	scene: Scene;
	/** Whether the scene is being added, rather than edited */
	isNew: boolean;
	/** Called once the scene is saved */
	onSaved?: () => void;
}

/**
 * Create or edit a scene: a name, and for each category a playlist and volume, "Off" or "Leave as it is".
 */
export default class EditSceneModal extends Modal {
	private plugin: MinstrelPlugin;
	private options: EditSceneModalOptions;
	private name: string;
	private categories: Scene["categories"] = {};
	private nameProblemEl?: HTMLElement;
	private categoriesEl?: HTMLElement;
	private saveButton?: ButtonComponent;

	constructor(plugin: MinstrelPlugin, options: EditSceneModalOptions) {
		super(plugin.app);
		this.plugin = plugin;
		this.options = options;
		this.name = options.scene.name;
		plugin.settings.categories.forEach((category) => {
			this.categories[category.id] = {
				...getSceneCategory(options.scene, category),
			};
		});
	}

	onOpen() {
		const { contentEl } = this;
		this.titleEl.setText(this.options.isNew ? "Add scene" : "Edit scene");

		const nameSetting = new Setting(contentEl)
			.setName("Name")
			.setDesc("Also used in commands, note buttons and links.")
			.addText((component) => {
				component
					.setPlaceholder("Tavern at night")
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
		this.nameProblemEl = nameSetting.descEl.createDiv({
			cls: "minstrel-folder-status minstrel-folder-status--error",
		});

		this.categoriesEl = contentEl.createDiv();
		this.renderCategories();

		new Setting(contentEl)
			.addButton((component) =>
				component
					.setButtonText("Listen")
					.setTooltip("Play these playlists without saving the scene")
					.onClick(() => this.plugin.playCategories(this.categories))
			)
			.addButton((component) =>
				component.setButtonText("Use what's playing now").onClick(() => {
					this.categories = captureCategories(
						this.plugin.settings,
						this.plugin.mixer.playing.get()
					);
					this.renderCategories();
				})
			)
			.addButton((component) => {
				this.saveButton = component;
				component.setButtonText("Save scene").onClick(() => this.save());
			});
		this.updateValidation();
	}

	onClose() {
		this.contentEl.empty();
	}

	private renderCategories() {
		const { categoriesEl } = this;
		if (!categoriesEl) {
			return;
		}
		categoriesEl.empty();
		this.plugin.settings.categories.forEach((category) =>
			this.renderCategory(categoriesEl, category, this.categories[category.id])
		);
	}

	private renderCategory(
		categoriesEl: HTMLElement,
		category: Category,
		entry: SceneCategory
	) {
		const setting = new Setting(categoriesEl)
			.setName(category.name)
			.setClass("minstrel-scene-category");
		// The volume only means something with a playlist
		const updateVolume = () =>
			setting.settingEl.toggleClass(
				"minstrel-scene-category--silent",
				!entry.playlist
			);

		setting.addDropdown((component) => {
			sortByName(
				getPlayablePlaylistsIn(this.plugin.settings, category.id)
			).forEach(({ id, name }) => component.addOption(id, name));
			component
				.addOption(OFF, "Off")
				.addOption(LEAVE_AS_IS, "Leave as it is")
				.setValue(entry.playlist === null ? LEAVE_AS_IS : entry.playlist || OFF)
				.onChange((value) => {
					if (value === LEAVE_AS_IS) {
						entry.playlist = null;
					} else {
						entry.playlist = value === OFF ? "" : value;
					}
					updateVolume();
				});
		});
		addLabeledSlider(setting, {
			min: 0,
			max: 100,
			step: 1,
			value: entry.volume,
			format: (volume) => `${volume}%`,
			onChange: (volume) => {
				entry.volume = volume;
			},
		});
		updateVolume();
	}

	private get nameProblem(): string {
		return getSceneNameProblem(
			this.plugin.settings,
			this.name,
			this.options.scene.id
		);
	}

	private isValid(): boolean {
		return this.name.trim() !== "" && !this.nameProblem;
	}

	private updateValidation() {
		this.nameProblemEl?.setText(this.nameProblem);
		const disabled = !this.isValid();
		this.saveButton?.setDisabled(disabled);
		this.saveButton?.buttonEl.toggleClass("minstrel-button-disabled", disabled);
		this.saveButton?.buttonEl.toggleClass("mod-cta", !disabled);
	}

	private async save() {
		if (!this.isValid()) {
			return;
		}
		this.close();
		await saveScene(this.plugin, {
			id: this.options.scene.id,
			name: this.name.trim(),
			categories: this.categories,
		});
		this.options.onSaved?.();
	}
}
