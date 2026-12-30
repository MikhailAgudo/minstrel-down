import {
	AMBIENCE_CATEGORY_ID,
	DEFAULT_CATEGORY_VOLUME,
	MUSIC_CATEGORY_ID,
	createCategory,
	createDefaultCategories,
	findCategory,
} from "src/Categories";
import {
	DEFAULT_PLAYLIST_VOLUME,
	clampVolume,
	getFallbackPlaylistId,
	isSelectable,
} from "src/Playlists";
import { findScene, normalizeScenes } from "src/Scenes/scenes";
import {
	Category,
	LocalMusicFile,
	Playlist,
	Scene,
} from "src/Types/Interfaces";

/**
 * Bump this and add a step to migrateSettings() whenever the shape of the saved settings changes. A new
 * setting only needs a default.
 */
export const SETTINGS_VERSION = 4;

/** Id given to the playlist made from the old My Music folder setting */
export const MY_MUSIC_PLAYLIST_ID = "my-music";

export interface MinstrelSettings {
	settingsVersion: number;
	/** The music first, then the others in the order they're shown */
	categories: Category[];
	playlists: Playlist[];
	/** In the order they were added */
	scenes: Scene[];
	/** Id of the scene that was played last, or "" */
	activeScene: string;
	/** The master volume of all categories, 0 to 100 */
	volume: number;
	autoplay: boolean;
	shuffle: boolean;
	scrollSongTitle: boolean;
	/** Show only the buttons in the status bar, without the song title and volume */
	compactStatusBar: boolean;
	/** Path of the current song of the music, restored on startup */
	currentTrackPath?: string;
	/** How long tracks cross over when skipping or switching playlists, and fade when pausing or playing, in milliseconds. 0 turns fading off. */
	fadeDuration: number;
}

export const DEFAULT_SETTINGS: MinstrelSettings = {
	settingsVersion: SETTINGS_VERSION,
	categories: createDefaultCategories(),
	playlists: [],
	scenes: [],
	activeScene: "",
	volume: 25,
	autoplay: false,
	shuffle: true,
	scrollSongTitle: false,
	compactStatusBar: false,
	currentTrackPath: undefined,
	fadeDuration: 500,
};

/** Longest fade offered in the settings, in milliseconds */
export const MAX_FADE_DURATION = 5000;

export interface MigrationResult {
	settings: MinstrelSettings;
	/** Song metadata older versions stored in data.json. Used to fill the metadata cache. */
	legacyIndex: LocalMusicFile[];
	/** Whether the data was changed and should be saved */
	changed: boolean;
}

type RawData = Record<string, unknown>;

/**
 * Turns whatever is in data.json (from any version of the plugin, or nothing) into current settings.
 * Each step upgrades the data by one version.
 */
export function migrateSettings(data: unknown): MigrationResult {
	const raw: RawData =
		data && typeof data === "object" ? { ...(data as RawData) } : {};
	const isNew = Object.keys(raw).length === 0;
	const originalVersion = isNew
		? SETTINGS_VERSION
		: typeof raw.settingsVersion === "number"
		? raw.settingsVersion
		: 0;
	const result: MigrationResult = {
		settings: DEFAULT_SETTINGS,
		legacyIndex: [],
		changed: originalVersion !== SETTINGS_VERSION,
	};

	if (originalVersion < 1) {
		migrateFromSoundscapes(raw, result);
	}
	if (originalVersion < 2) {
		migrateMyMusicToPlaylist(raw);
	}
	if (originalVersion < 3) {
		migrateToMultipleFolders(raw);
	}
	if (originalVersion < 4) {
		migrateToCategories(raw);
	}

	const settings: MinstrelSettings = {
		...DEFAULT_SETTINGS,
		...(raw as Partial<MinstrelSettings>),
		settingsVersion: SETTINGS_VERSION,
	};

	settings.categories = normalizeCategories(settings.categories);
	settings.playlists = normalizePlaylists(
		settings.playlists,
		settings.categories
	);
	settings.volume = clampVolume(settings.volume, DEFAULT_SETTINGS.volume);
	settings.fadeDuration =
		typeof settings.fadeDuration === "number" &&
		Number.isFinite(settings.fadeDuration)
			? Math.min(Math.max(settings.fadeDuration, 0), MAX_FADE_DURATION)
			: DEFAULT_SETTINGS.fadeDuration;

	settings.categories.forEach((category) => {
		// The selected playlist may have been removed
		if (!isSelectable(settings, category.id, category.playlist)) {
			category.playlist = getFallbackPlaylistId(settings, category.id);
		}
		if (!category.playlist) {
			category.playing = false;
		}
	});

	settings.scenes = normalizeScenes(
		settings,
		getRecordsWithId(settings.scenes)
	);
	if (!findScene(settings, settings.activeScene)) {
		settings.activeScene = "";
	}

	result.settings = settings;
	return result;
}

/**
 * Version 0 to 1: the Soundscapes-era format.
 */
function migrateFromSoundscapes(raw: RawData, result: MigrationResult) {
	renameKey(raw, "soundscape", "playlist");
	renameKey(raw, "customSoundscapes", "playlists");
	renameKey(raw, "myMusicShuffle", "shuffle");

	// The index now lives in a separate cache file
	if (Array.isArray(raw.myMusicIndex)) {
		result.legacyIndex = raw.myMusicIndex as LocalMusicFile[];
	}
	if (
		typeof raw.currentTrackIndex === "number" &&
		typeof raw.currentTrackPath !== "string"
	) {
		// The current track used to be saved as its position in the index
		raw.currentTrackPath =
			result.legacyIndex[raw.currentTrackIndex]?.fullPath;
	}
	delete raw.myMusicIndex;
	delete raw.currentTrackIndex;
	// Replaced by vault events
	delete raw.reindexFrequency;
}

/**
 * Version 1 to 2: My Music becomes a regular playlist, and playlists are selected by their plain id
 * instead of "MY_MUSIC" or "CUSTOM_<id>".
 */
function migrateMyMusicToPlaylist(raw: RawData) {
	const playlists = Array.isArray(raw.playlists)
		? [...(raw.playlists as Playlist[])]
		: [];
	const myMusicFolder =
		typeof raw.myMusicFolderPath === "string"
			? raw.myMusicFolderPath.trim()
			: "";

	if (myMusicFolder) {
		// Still in the version 2 shape here: migrateToMultipleFolders() converts it
		playlists.push({
			id: MY_MUSIC_PLAYLIST_ID,
			name: "My Music",
			folder: myMusicFolder,
		} as unknown as Playlist);
	}
	raw.playlists = playlists;
	delete raw.myMusicFolderPath;

	const selected = typeof raw.playlist === "string" ? raw.playlist : "";
	if (selected === "MY_MUSIC") {
		raw.playlist = myMusicFolder ? MY_MUSIC_PLAYLIST_ID : "";
	} else if (selected.startsWith("CUSTOM_")) {
		raw.playlist = selected.slice("CUSTOM_".length);
	}
}

/**
 * Version 2 to 3: a playlist can have several folders, can leave out subfolders, and has its own volume.
 */
function migrateToMultipleFolders(raw: RawData) {
	if (!Array.isArray(raw.playlists)) {
		return;
	}
	raw.playlists = (raw.playlists as Record<string, unknown>[]).map(
		(playlist) => {
			const { folder, ...rest } = playlist ?? {};
			return {
				...rest,
				folders:
					typeof folder === "string" && folder.trim()
						? [folder.trim()]
						: [],
			};
		}
	);
}

/**
 * Version 3 to 4: any number of categories play together, instead of the music and one ambience.
 *
 * The playlist that was the ambience goes to the Ambience category, and all others to Music. The music volume
 * becomes the master volume of everything, with a volume per category that keeps each as loud as it was.
 */
function migrateToCategories(raw: RawData) {
	const musicPlaylist = isString(raw.playlist) ? raw.playlist : "";
	const ambiencePlaylist =
		isString(raw.ambiencePlaylist) && raw.ambiencePlaylist !== musicPlaylist
			? raw.ambiencePlaylist
			: "";

	// The defaults are those of version 3
	const musicVolume = clampVolume(raw.volume, 25);
	const ambienceVolume = clampVolume(raw.ambienceVolume, 50);
	const masterVolume = ambiencePlaylist
		? Math.max(musicVolume, ambienceVolume)
		: musicVolume;
	const relativeVolume = (volume: number) =>
		masterVolume > 0
			? clampVolume((volume / masterVolume) * 100)
			: DEFAULT_CATEGORY_VOLUME;

	const music: Category = {
		...createCategory(MUSIC_CATEGORY_ID, "Music"),
		playlist: musicPlaylist,
		volume: relativeVolume(musicVolume),
		// Version 3 didn't keep track: with autoplay, the music always played
		playing: true,
	};
	const ambience: Category = {
		...createCategory(AMBIENCE_CATEGORY_ID, "Ambience"),
		playlist: ambiencePlaylist,
		volume: relativeVolume(ambienceVolume),
		playing: raw.ambiencePlaying === true,
	};
	raw.categories = [music, ambience];
	raw.volume = masterVolume;

	if (Array.isArray(raw.playlists)) {
		raw.playlists = (raw.playlists as (Playlist | null)[]).map(
			(playlist) =>
				playlist && {
					...playlist,
					category:
						ambiencePlaylist && playlist.id === ambiencePlaylist
							? AMBIENCE_CATEGORY_ID
							: MUSIC_CATEGORY_ID,
				}
		);
	}

	delete raw.playlist;
	delete raw.ambiencePlaylist;
	delete raw.ambienceVolume;
	delete raw.ambiencePlaying;
}

/**
 * Makes sure every category has every field and its own id, with the music first, whatever is in data.json.
 */
function normalizeCategories(categories: unknown): Category[] {
	const normalized = new Map<string, Category>();
	getRecordsWithId(categories).forEach((category) => {
		if (!normalized.has(category.id)) {
			normalized.set(category.id, {
				id: category.id,
				name: isString(category.name) ? category.name : "",
				playlist: isString(category.playlist) ? category.playlist : "",
				volume: clampVolume(category.volume, DEFAULT_CATEGORY_VOLUME),
				playing: category.playing === true,
			});
		}
	});

	const music =
		normalized.get(MUSIC_CATEGORY_ID) ??
		createCategory(MUSIC_CATEGORY_ID, "Music");
	normalized.delete(MUSIC_CATEGORY_ID);
	return [music, ...normalized.values()];
}

/**
 * Makes sure every playlist has every field, whatever is in data.json (for example after a hand edit).
 */
function normalizePlaylists(
	playlists: unknown,
	categories: Category[]
): Playlist[] {
	return getRecordsWithId(playlists).map((playlist) => ({
		id: playlist.id,
		name: isString(playlist.name) ? playlist.name : "",
		category:
			isString(playlist.category) &&
			findCategory({ categories }, playlist.category)
				? playlist.category
				: MUSIC_CATEGORY_ID,
		folders: getStrings(playlist.folders),
		songs: getStrings(playlist.songs),
		includeSubfolders: playlist.includeSubfolders !== false,
		volume: clampVolume(playlist.volume, DEFAULT_PLAYLIST_VOLUME),
	}));
}

/**
 * The entries of a saved list that are objects with an id. Anything else in it is dropped.
 */
function getRecordsWithId(list: unknown): (RawData & { id: string })[] {
	const entries: unknown[] = Array.isArray(list) ? list : [];
	return entries.filter(
		(entry): entry is RawData & { id: string } =>
			Boolean(entry) &&
			typeof entry === "object" &&
			isString((entry as RawData).id)
	);
}

/** The entries of a saved list that are text */
function getStrings(list: unknown): string[] {
	return Array.isArray(list) ? list.filter(isString) : [];
}

function isString(value: unknown): value is string {
	return typeof value === "string";
}

function renameKey(raw: RawData, from: string, to: string) {
	if (from in raw) {
		if (!(to in raw)) {
			raw[to] = raw[from];
		}
		delete raw[from];
	}
}
