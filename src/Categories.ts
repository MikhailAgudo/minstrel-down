import { Category } from "src/Types/Interfaces";

/**
 * Helpers for categories: the music, and any number of background layers such as weather or surroundings.
 * Each category plays one of its playlists at a time, and all categories play together.
 */

/** Always there, always first. Media keys, the song list and the playback commands control it. */
export const MUSIC_CATEGORY_ID = "music";
/** The category a new install starts with next to the music. Can be renamed or removed. */
export const AMBIENCE_CATEGORY_ID = "ambience";

export const DEFAULT_CATEGORY_VOLUME = 100;

/** The part of the settings these helpers need */
export interface CategorySettings {
	categories: Category[];
}

export function createCategory(id: string, name: string): Category {
	return {
		id,
		name,
		playlist: "",
		volume: DEFAULT_CATEGORY_VOLUME,
		playing: false,
	};
}

export function createDefaultCategories(): Category[] {
	return [
		createCategory(MUSIC_CATEGORY_ID, "Music"),
		createCategory(AMBIENCE_CATEGORY_ID, "Ambience"),
	];
}

export function isMusicCategory(category: Category): boolean {
	return category.id === MUSIC_CATEGORY_ID;
}

export function findCategory(
	settings: CategorySettings,
	categoryId: string
): Category | undefined {
	return settings.categories.find((category) => category.id === categoryId);
}

/** Id of the playlist selected as music, or "" when there is none */
export function getMusicPlaylistId(settings: CategorySettings): string {
	return findCategory(settings, MUSIC_CATEGORY_ID)?.playlist ?? "";
}

/** Every category except the music */
export function getBackgroundCategories(settings: CategorySettings): Category[] {
	return settings.categories.filter((category) => !isMusicCategory(category));
}

/**
 * Finds a category by its name, ignoring case and surrounding spaces. "music" always finds the music, even
 * when it was renamed.
 */
export function findCategoryByName(
	settings: CategorySettings,
	name: string
): Category | undefined {
	const query = normalizeName(name);
	return (
		settings.categories.find(
			(category) => normalizeName(category.name) === query
		) ?? (query === MUSIC_CATEGORY_ID ? findCategory(settings, query) : undefined)
	);
}

/**
 * Names that mean something else in a note button or a link, where a category's name is used as a key.
 */
const RESERVED_NAMES = [
	"action",
	"ambiance",
	"control",
	"label",
	"name",
	"playlist",
	"scene",
	"text",
	"vault",
	"volume",
];

/**
 * Why a category can't have this name, or "" when it can.
 * @param categoryId the category being renamed, or undefined for a new one
 */
export function getCategoryNameProblem(
	settings: CategorySettings,
	name: string,
	categoryId?: string
): string {
	const normalized = normalizeName(name);
	if (RESERVED_NAMES.includes(normalized)) {
		return `"${name.trim()}" has another meaning in note buttons and links. Pick a different name.`;
	}
	if (/[:#]|^\/\//.test(normalized)) {
		return "A name can't contain a colon or #, because note buttons use the name.";
	}
	const existing = findCategoryByName(settings, name);
	if (existing && existing.id !== categoryId) {
		return `You already have a category named "${existing.name}".`;
	}
	return "";
}

function normalizeName(name: string): string {
	return name.trim().toLowerCase();
}
