import { MarkdownRenderChild, setIcon } from "obsidian";
import type MinstrelPlugin from "main";
import { findCategory } from "src/Categories";
import {
	describeScene,
	parseSceneBlock,
	resolveScene,
} from "src/Scenes/scene";

/**
 * Renders a ```minstrel code block as a button that starts its playlists.
 * The button is highlighted while its scene is the one selected.
 */
export default class SceneButton extends MarkdownRenderChild {
	private plugin: MinstrelPlugin;
	private source: string;

	constructor(plugin: MinstrelPlugin, containerEl: HTMLElement, source: string) {
		super(containerEl);
		this.plugin = plugin;
		this.source = source;
	}

	onload() {
		const { scene, errors } = parseSceneBlock(this.source);
		const root = this.containerEl.createDiv({ cls: "minstrel-scene" });

		if (errors.length > 0) {
			root.addClass("minstrel-scene--error");
			root.createDiv({ text: "Minstrel button", cls: "minstrel-scene-title" });
			errors.forEach((error) => root.createDiv({ text: error }));
			return;
		}

		const button = root.createEl("button", { cls: "minstrel-scene-button" });
		setIcon(button.createSpan({ cls: "minstrel-scene-icon" }), "play");
		button.createSpan({ text: describeScene(scene) });
		const problemEl = root.createDiv({ cls: "minstrel-scene-problem" });

		this.registerDomEvent(button, "click", () => this.plugin.playScene(scene));

		const update = () => {
			const { settings } = this.plugin;
			// The same lookup as playScene(), so what it can't play is reported here too
			const { selection, problems } = resolveScene(settings, scene);

			problemEl.setText(
				problems.length > 0
					? `${problems.join(" ")} Check the names in the Minstrel settings.`
					: ""
			);
			problemEl.toggle(problems.length > 0);

			// Highlight the button while what it starts is what's selected
			const isSelected = Array.from(selection).every(
				([categoryId, playlistId]) =>
					findCategory(settings, categoryId)?.playlist === playlistId
			);
			button.toggleClass("is-active", problems.length === 0 && isSelected);
		};

		this.register(this.plugin.settingsStore.subscribe(update));
		update();
	}
}
