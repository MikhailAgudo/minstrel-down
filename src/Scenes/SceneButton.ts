import { MarkdownRenderChild, setIcon } from "obsidian";
import type MinstrelPlugin from "main";
import { findPlayablePlaylistByName } from "src/Playlists";
import {
	describeMissingPlaylists,
	describeScene,
	parseSceneBlock,
} from "src/Scenes/scene";

/**
 * Renders a ```minstrel code block as a button that starts its playlist and ambience.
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
			// The same lookup as playScene(), so a playlist without folders is reported here too
			const playlist = scene.playlist
				? findPlayablePlaylistByName(settings, scene.playlist)
				: undefined;
			const ambience = scene.ambience
				? findPlayablePlaylistByName(settings, scene.ambience)
				: undefined;

			const missing = [
				scene.playlist && !playlist ? scene.playlist : "",
				scene.ambience && !ambience ? scene.ambience : "",
			].filter(Boolean);
			problemEl.setText(
				missing.length > 0
					? `${describeMissingPlaylists(missing)} Check the names in the Minstrel settings.`
					: ""
			);
			problemEl.toggle(missing.length > 0);

			// Highlight the button while what it starts is what's selected
			const playlistMatches =
				!scene.playlist || playlist?.id === settings.playlist;
			let ambienceMatches: boolean;
			if (scene.ambience === undefined) {
				// The button leaves the ambience alone
				ambienceMatches = true;
			} else if (scene.ambience === null) {
				// The button turns the ambience off
				ambienceMatches = !settings.ambiencePlaylist;
			} else {
				ambienceMatches = ambience?.id === settings.ambiencePlaylist;
			}
			button.toggleClass(
				"is-active",
				missing.length === 0 && playlistMatches && ambienceMatches
			);
		};

		this.register(this.plugin.settingsStore.subscribe(update));
		update();
	}
}
