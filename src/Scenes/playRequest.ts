import {
	CategorySettings,
	findCategoryByName,
	getBackgroundCategories,
} from "src/Categories";
import {
	PlaylistSettings,
	findPlaylistByName,
	getPlayablePlaylists,
	getPlayablePlaylistsIn,
} from "src/Playlists";
import { SceneSettings, findSceneByName } from "src/Scenes/scenes";
import { Category, Playlist, Scene } from "src/Types/Interfaces";

/**
 * What a note button or an obsidian://minstrel link asks for: a saved scene, or a playlist for one or more
 * categories, or a scene with some categories different.
 */
export interface PlayRequest {
	/** Name of a saved scene */
	scene?: string;
	picks: CategoryPick[];
	/** Text of the note button */
	label?: string;
}

/** One line of a note button, or one parameter of a link, as it was typed */
export interface CategoryPick {
	/** A category's name, PLAYLIST_KEY or AMBIENCE_KEY, in lower case */
	key: string;
	/** A playlist's name (or id), or one of OFF_VALUES */
	value: string;
}

export interface ParsedRequest {
	request: PlayRequest;
	/** Lines that couldn't be understood, to show in the note */
	errors: string[];
}

/** What a request does with the current settings */
export interface ResolvedRequest {
	scene?: Scene;
	/** The playlist each category switches to, by category id, whatever the scene says. "" turns it off. */
	selection: Map<string, string>;
	/** Names that don't match a scene, category or playlist, in words for the user */
	problems: string[];
}

const SCENE_KEY = "scene";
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
 * Any category can be used by name, and "scene: Tavern at night" plays a saved scene. Whether the names exist
 * is checked by resolveRequest().
 */
export function parseButtonBlock(source: string): ParsedRequest {
	const request: PlayRequest = { picks: [] };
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
			setValue(request, key, value);
		} else if (value) {
			request.label = value;
		}
	});

	if (isEmptyRequest(request) && errors.length === 0) {
		errors.push(
			'Add a line with a scene, such as "scene: Tavern at night", or with a category and a playlist, such as "music: Tavern".'
		);
	}

	return { request, errors };
}

/**
 * Reads the parameters of an obsidian://minstrel link, such as obsidian://minstrel?music=Tavern&weather=off
 */
export function requestFromParams(params: Record<string, string>): PlayRequest {
	const request: PlayRequest = { picks: [] };
	Object.entries(params).forEach(([name, value]) => {
		const key = name.trim().toLowerCase();
		if (!OTHER_LINK_PARAMS.includes(key)) {
			setValue(request, key, value.trim());
		}
	});
	return request;
}

/** Whether there's nothing to play in it */
export function isEmptyRequest({ scene, picks }: PlayRequest): boolean {
	return !scene && picks.length === 0;
}

/** Sets the scene or a category's pick, replacing an earlier one with the same key */
function setValue(request: PlayRequest, rawKey: string, value: string) {
	const key = KEY_ALIASES[rawKey] ?? rawKey;
	if ((key === PLAYLIST_KEY || key === SCENE_KEY) && !value) {
		return;
	}
	if (key === SCENE_KEY) {
		request.scene = value;
		return;
	}
	request.picks = [
		...request.picks.filter((pick) => pick.key !== key),
		{ key, value },
	];
}

/**
 * Looks up the scene, categories and playlists a request names.
 */
export function resolveRequest(
	settings: SceneSettings,
	request: PlayRequest
): ResolvedRequest {
	const selection = new Map<string, string>();
	const problems: string[] = [];

	const scene =
		request.scene !== undefined
			? findSceneByName(settings, request.scene)
			: undefined;
	if (request.scene !== undefined && !scene) {
		problems.push(`No scene named "${request.scene}".`);
	}

	request.picks.forEach(({ key, value }) => {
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
		// A playlist can be called "Off" too, or "None"
		const playlist = findPlaylistInCategories(settings, [category], value);
		if (!playlist && isOff(value)) {
			selection.set(category.id, "");
		} else if (playlist) {
			selection.set(category.id, playlist.id);
		} else {
			problems.push(describeMissingPlaylist(settings, value, category));
		}
	});

	return { scene, selection, problems };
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
 * 'No playlist named "Tavern".', or where the playlist is when it's in a category the request doesn't mean.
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
 * Default button text: "Tavern at night", "Tavern", "Tavern + Light rain", or "Weather off".
 */
export function describeRequest({ scene, picks, label }: PlayRequest): string {
	if (label) {
		return label;
	}
	const parts = scene ? [scene] : [];
	picks.forEach(({ key, value }) => {
		if (key === PLAYLIST_KEY || !isOff(value)) {
			parts.push(value);
		} else {
			parts.push(
				parts.length === 0
					? `${key.charAt(0).toUpperCase()}${key.slice(1)} off`
					: `no ${key}`
			);
		}
	});
	return parts.join(" + ");
}
