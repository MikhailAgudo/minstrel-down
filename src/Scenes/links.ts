import { Notice } from "obsidian";
import type MinstrelPlugin from "main";
import { clampVolume } from "src/Playlists";
import { isEmptyRequest, requestFromParams } from "src/Scenes/playRequest";

/** What the `control` parameter of an obsidian://minstrel link can do */
const LINK_CONTROLS: Record<string, (plugin: MinstrelPlugin) => void> = {
	play: (plugin) => plugin.player.play(),
	pause: (plugin) => plugin.player.pause(),
	toggle: (plugin) => plugin.player.togglePlay(),
	next: (plugin) => plugin.player.next(),
	previous: (plugin) => plugin.player.previous(),
	mute: (plugin) => plugin.setMuted(true),
	unmute: (plugin) => plugin.setMuted(false),
};

/**
 * Handles an obsidian://minstrel link, such as obsidian://minstrel?music=Tavern&weather=Windy&volume=40
 *
 * - `scene`, categories by name, `playlist` and `ambience` work like in a note button (see playRequest.ts),
 * - `volume` sets the volume of everything (0 to 100),
 * - `control` is one of the keys of LINK_CONTROLS.
 *
 * Obsidian uses the `action` parameter itself (it's always "minstrel" here), hence `control`.
 */
export function handleMinstrelLink(
	plugin: MinstrelPlugin,
	params: Record<string, string>
) {
	const request = requestFromParams(params);
	if (!isEmptyRequest(request)) {
		plugin.playRequest(request);
	}

	const volume = params.volume?.trim();
	if (volume) {
		plugin.setVolume(clampVolume(Number(volume), plugin.settings.volume));
	}

	const control = params.control?.trim().toLowerCase();
	if (!control) {
		return;
	}
	const runControl = LINK_CONTROLS[control];
	if (runControl) {
		runControl(plugin);
	} else {
		new Notice(
			`Minstrel: Unknown control "${params.control}" in link. Use ${formatChoices(
				Object.keys(LINK_CONTROLS)
			)}.`
		);
	}
}

/** "a, b or c" */
function formatChoices(choices: string[]): string {
	return choices.length > 1
		? `${choices.slice(0, -1).join(", ")} or ${choices[choices.length - 1]}`
		: choices.join("");
}
