import {
	CategorySettings,
	findCategoryByName,
	getBackgroundCategories,
	isMusicCategory,
} from "src/Categories";
import {
	PlaylistSettings,
	findPlaylistByName,
	getPlayablePlaylists,
	getPlayablePlaylistsIn,
} from "src/Playlists";
import { Category, Playlist } from "src/Types/Interfaces";

/**
 * A "scene" is what a note button or an obsidian://minstrel link starts: a playlist for one or more
 * categories, for example a tavern playlist with market noise and rain under it.
 */
export interface Scene {
	picks: ScenePick[];
	/** Text of the note button */
	label?: string;
}

/** One line of a note button, or one parameter of a link, as it was typed */
export interface ScenePick {
	/** A category's name, PLAYLIST_KEY or AMBIENCE_KEY, in lower case */
	key: string;
	/** A playlist's name (or id), or one of OFF_VALUES */
	value: string;
}

export interface ParsedScene {
	scene: Scene;
	/** Lines that couldn't be understood, to show in the note */
	errors: string[];
}

/** What a scene does with the current settings */
export interface ResolvedScene {
	/** The playlist each category switches to, by category id. "" turns the category off. */
	selection: Map<string, string>;
	/** Names that don't match a category or playlist, in words for the user */
	problems: string[];
}

/** Plays a playlist in whichever category it's in */
const PLAYLIST_KEY = "playlist";
/**
 * Stands for every category except the music: a playlist plays in whichever of them it's in, and "off" turns
 * them all off. Keeps buttons working that were written when there was only one ambience.
 */
const AMBIENCE_KEY = "ambience";

const KEY_ALIASES: Record<string, string> = { ambiance: AMBIENCE_KEY };
const LABEL_KEYS = ["label", "name", "text"];
/** Link parameters that aren't categories. Obsidian uses the first two itself. */
const OTHER_LINK_PARAMS = ["action", "vault", "control", "volume", ...LABEL_KEYS];

/** Values that turn a category off */
const OFF_VALUES = ["", "none", "off", "stop", "-"];

function isOff(value: string): boolean {
	return OFF_VALUES.includes(value.toLowerCase());
}

/**
 * Reads a ```minstrel code block:
 *
 *     music: Tavern
 *     weather: Light rain
 *     label: Enter the tavern
 *
 * Any category can be used by name. Whether the names exist is checked by resolveScene().
 */
export function parseSceneBlock(source: string): ParsedScene {
	const scene: Scene = { picks: [] };
	const errors: string[] = [];

	source.split(/\r?\n/).forEach((rawLine) => {
		const line = rawLine.trim();
		if (!line || line.startsWith("#") || line.startsWith("//")) {
			return;
		}

		const separator = line.indexOf(":");
		if (separator <= 0) {
			errors.push(
				`Didn't understand "${line}". Write a category and a playlist, such as "music: Tavern".`
			);
			return;
		}

		const key = line.slice(0, separator).trim().toLowerCase();
		const value = line.slice(separator + 1).trim();
		if (!LABEL_KEYS.includes(key)) {
			setPick(scene, key, value);
		} else if (value) {
			scene.label = value;
		}
	});

	if (scene.picks.length === 0 && errors.length === 0) {
		errors.push(
			'Add a line with a category and a playlist, such as "music: Tavern".'
		);
	}

	return { scene, errors };
}

/**
 * Reads the parameters of an obsidian://minstrel link, such as obsidian://minstrel?music=Tavern&weather=off
 */
export function sceneFromParams(params: Record<string, string>): Scene {
	const scene: Scene = { picks: [] };
	Object.entries(params).forEach(([name, value]) => {
		const key = name.trim().toLowerCase();
		if (!OTHER_LINK_PARAMS.includes(key)) {
			setPick(scene, key, value.trim());
		}
	});
	return scene;
}

/** Adds a pick, replacing an earlier one with the same key */
function setPick(scene: Scene, rawKey: string, value: string) {
	const key = KEY_ALIASES[rawKey] ?? rawKey;
	if (key === PLAYLIST_KEY && !value) {
		return;
	}
	scene.picks = [
		...scene.picks.filter((pick) => pick.key !== key),
		{ key, value },
	];
}

/**
 * Looks up the categories and playlists a scene names.
 */
export function resolveScene(
	settings: CategorySettings & PlaylistSettings,
	scene: Scene
): ResolvedScene {
	const resolved: ResolvedScene = { selection: new Map(), problems: [] };
	const { selection, problems } = resolved;

	scene.picks.forEach(({ key, value }) => {
		if (key === PLAYLIST_KEY || key === AMBIENCE_KEY) {
			const background = getBackgroundCategories(settings);
			if (key === AMBIENCE_KEY && isOff(value)) {
				// A category that also has its own line follows that one, whichever comes first
				background
					.filter(({ id }) => !selection.has(id))
					.forEach(({ id }) => selection.set(id, ""));
				return;
			}
			// The music comes first in the settings, so its playlists win when names are used twice
			const categories =
				key === AMBIENCE_KEY ? background : settings.categories;
			const playlist = findPlaylistInCategories(settings, categories, value);
			if (playlist) {
				selection.set(playlist.category, playlist.id);
			} else {
				problems.push(describeMissingPlaylist(settings, value));
			}
			return;
		}

		const category = findCategoryByName(settings, key);
		if (!category) {
			problems.push(`No category named "${key}".`);
			return;
		}
		if (!isMusicCategory(category) && isOff(value)) {
			selection.set(category.id, "");
			return;
		}
		const playlist = findPlaylistInCategories(settings, [category], value);
		if (playlist) {
			selection.set(category.id, playlist.id);
		} else {
			problems.push(describeMissingPlaylist(settings, value, category));
		}
	});

	return resolved;
}

/** The first playable playlist with this name, in the order of the categories */
function findPlaylistInCategories(
	settings: PlaylistSettings,
	categories: Category[],
	name: string
): Playlist | undefined {
	for (const category of categories) {
		const playlist = findPlaylistByName(
			getPlayablePlaylistsIn(settings, category.id),
			name
		);
		if (playlist) {
			return playlist;
		}
	}
	return undefined;
}

/**
 * 'No playlist named "Tavern".', or where the playlist is when it's in a category the scene doesn't mean.
 */
function describeMissingPlaylist(
	settings: CategorySettings & PlaylistSettings,
	name: string,
	category?: Category
): string {
	const elsewhere = findPlaylistByName(getPlayablePlaylists(settings), name);
	const actual = settings.categories.find(
		({ id }) => id === elsewhere?.category
	);
	if (elsewhere && actual) {
		return `"${elsewhere.name}" is in the category ${actual.name}${
			category ? `, not ${category.name}` : ""
		}.`;
	}
	return `No playlist named "${name}"${category ? ` in ${category.name}` : ""}.`;
}

/**
 * Default button text: "Tavern", "Tavern + Light rain", or "Weather off".
 */
export function describeScene(scene: Scene): string {
	if (scene.label) {
		return scene.label;
	}
	return scene.picks
		.map(({ key, value }, index) => {
			if (key === PLAYLIST_KEY || !isOff(value)) {
				return value;
			}
			return index === 0
				? `${key.charAt(0).toUpperCase()}${key.slice(1)} off`
				: `no ${key}`;
		})
		.join(" + ");
}
