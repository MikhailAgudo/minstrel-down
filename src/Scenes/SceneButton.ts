import { MarkdownRenderChild, setIcon } from "obsidian";
import type MinstrelPlugin from "main";
import { findCategory } from "src/Categories";
import {
	describeRequest,
	parseButtonBlock,
	resolveRequest,
} from "src/Scenes/playRequest";
import { getSceneStatus, isSetTo } from "src/Scenes/scenes";

/**
 * Renders a ```minstrel code block as a button that starts its scene or playlists.
 * The button is highlighted while what it starts is what's selected.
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
		const { request, errors } = parseButtonBlock(this.source);
		const root = this.containerEl.createDiv({ cls: "minstrel-scene" });

		if (errors.length > 0) {
			root.addClass("minstrel-scene--error");
			root.createDiv({ text: "Minstrel button", cls: "minstrel-scene-title" });
			errors.forEach((error) => root.createDiv({ text: error }));
			return;
		}

		const button = root.createEl("button", { cls: "minstrel-scene-button" });
		setIcon(button.createSpan({ cls: "minstrel-scene-icon" }), "play");
		button.createSpan({ text: describeRequest(request) });
		const problemEl = root.createDiv({ cls: "minstrel-scene-problem" });

		this.registerDomEvent(button, "click", () =>
			this.plugin.playRequest(request)
		);

		const update = () => {
			const { settings, mixer } = this.plugin;
			const playing = mixer.playing.get();
			// The same lookup as playRequest(), so what it can't play is reported here too
			const { scene, selection, problems } = resolveRequest(settings, request);

			problemEl.setText(
				problems.length > 0
					? `${problems.join(" ")} Check the names in the Minstrel settings.`
					: ""
			);
			problemEl.toggle(problems.length > 0);

			const arePicksSelected = Array.from(selection).every(
				([categoryId, playlistId]) => {
					const category = findCategory(settings, categoryId);
					return category && isSetTo(category, playlistId, playing);
				}
			);
			const isSceneSelected = !scene || scene.id === settings.activeScene;
			// Changes that the button makes itself don't count
			const isAdjusted =
				scene &&
				getSceneStatus(settings, playing, scene).changes.some(
					({ id }) => !selection.has(id)
				);
			const isSelected =
				problems.length === 0 && isSceneSelected && arePicksSelected;
			button.toggleClass("is-active", isSelected && !isAdjusted);
			button.toggleClass("is-adjusted", Boolean(isSelected && isAdjusted));
		};

		this.register(this.plugin.settingsStore.subscribe(update));
		this.register(this.plugin.mixer.playing.subscribe(update));
		update();
	}
}
