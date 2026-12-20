/**
 * A "scene" is what a note button or an obsidian://minstrel link starts: a music playlist, an ambience, or
 * both, for example a tavern playlist with market noise under it.
 */
export interface Scene {
	/** Name (or id) of the playlist to play */
	playlist?: string;
	/** Name (or id) of the ambience to play, or null to turn the ambience off */
	ambience?: string | null;
	/** Text of the note button */
	label?: string;
}

export interface ParsedScene {
	scene: Scene;
	/** Lines that couldn't be understood, to show in the note */
	errors: string[];
}

/** Values that turn the ambience off */
const OFF_VALUES = ["none", "off", "stop", "-"];

const KEY_ALIASES: Record<string, keyof Scene> = {
	playlist: "playlist",
	music: "playlist",
	ambience: "ambience",
	ambiance: "ambience",
	label: "label",
	name: "label",
	text: "label",
};

/**
 * Reads a ```minstrel code block:
 *
 *     playlist: Tavern
 *     ambience: Market
 *     label: Enter the tavern
 *
 * Every line is optional, but a scene needs a playlist or an ambience.
 */
export function parseSceneBlock(source: string): ParsedScene {
	const scene: Scene = {};
	const errors: string[] = [];

	source.split(/\r?\n/).forEach((rawLine) => {
		const line = rawLine.trim();
		if (!line || line.startsWith("#") || line.startsWith("//")) {
			return;
		}

		const separator = line.indexOf(":");
		const key =
			separator > 0
				? KEY_ALIASES[line.slice(0, separator).trim().toLowerCase()]
				: undefined;
		if (!key) {
			errors.push(
				`Didn't understand "${line}". Use "playlist:", "ambience:" or "label:".`
			);
			return;
		}

		setSceneValue(scene, key, line.slice(separator + 1));
	});

	if (scene.playlist === undefined && scene.ambience === undefined) {
		errors.push('Add a "playlist:" or "ambience:" line.');
	}

	return { scene, errors };
}

/**
 * Reads the parameters of an obsidian://minstrel link, such as obsidian://minstrel?playlist=Tavern&ambience=off
 */
export function sceneFromParams(params: Record<string, string>): Scene {
	const scene: Scene = {};
	Object.entries(params).forEach(([name, value]) => {
		const key = KEY_ALIASES[name.toLowerCase()];
		if (key && key !== "label") {
			setSceneValue(scene, key, value);
		}
	});
	return scene;
}

function setSceneValue(scene: Scene, key: keyof Scene, rawValue: string) {
	const value = rawValue.trim();
	if (key === "ambience") {
		scene.ambience = OFF_VALUES.includes(value.toLowerCase())
			? null
			: value || null;
	} else if (value) {
		scene[key] = value;
	}
}

/**
 * 'No playlist named "Tavern" or "Market".', for scenes whose names don't match a playlist.
 */
export function describeMissingPlaylists(names: string[]): string {
	return `No playlist named ${names.map((name) => `"${name}"`).join(" or ")}.`;
}

/**
 * Default button text: "Tavern", "Tavern + Market", or "Ambience off".
 */
export function describeScene(scene: Scene): string {
	if (scene.label) {
		return scene.label;
	}
	const parts: string[] = [];
	if (scene.playlist) {
		parts.push(scene.playlist);
	}
	if (scene.ambience) {
		parts.push(scene.ambience);
	} else if (scene.ambience === null) {
		parts.push(parts.length > 0 ? "no ambience" : "Ambience off");
	}
	return parts.join(" + ");
}
