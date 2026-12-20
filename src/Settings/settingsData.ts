import {
	DEFAULT_PLAYLIST_VOLUME,
	clampVolume,
	getFallbackPlaylistId,
	isValidPlaylistId,
} from "src/Playlists";
import { LocalMusicFile, Playlist } from "src/Types/Interfaces";

/**
 * Bump this and add a step to migrateSettings() whenever the shape of the saved settings changes.
 */
export const SETTINGS_VERSION = 3;

/** Id given to the playlist made from the old My Music folder setting */
export const MY_MUSIC_PLAYLIST_ID = "my-music";

export interface MinstrelSettings {
	settingsVersion: number;
	/** Id of the selected playlist, or "" when there is none */
	playlist: string;
	playlists: Playlist[];
	volume: number;
	autoplay: boolean;
	shuffle: boolean;
	scrollSongTitle: boolean;
	/** Show only the buttons in the status bar, without the song title and volume */
	compactStatusBar: boolean;
	/** Path of the current track, restored on startup */
	currentTrackPath?: string;
	/** Id of the playlist playing as ambience under the music, or "" for none */
	ambiencePlaylist: string;
	/** 0 to 100 */
	ambienceVolume: number;
	/** Whether the ambience was playing, so it can resume with autoplay */
	ambiencePlaying: boolean;
	/** How long the music fades out and in when skipping, switching playlists or pausing, in milliseconds. 0 turns fading off. */
	fadeDuration: number;
}

export const DEFAULT_SETTINGS: MinstrelSettings = {
	settingsVersion: SETTINGS_VERSION,
	playlist: "",
	playlists: [],
	volume: 25,
	autoplay: false,
	shuffle: true,
	scrollSongTitle: false,
	compactStatusBar: false,
	currentTrackPath: undefined,
	ambiencePlaylist: "",
	ambienceVolume: 50,
	ambiencePlaying: false,
	fadeDuration: 500,
};

/** Longest fade offered in the settings, in milliseconds */
export const MAX_FADE_DURATION = 5000;

export interface MigrationResult {
	settings: MinstrelSettings;
	/** Song metadata older versions stored in data.json. Used to fill the metadata cache. */
	legacyIndex: LocalMusicFile[];
	/** Position of the current track, saved by versions that didn't save its path */
	legacyTrackIndex?: number;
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

	const settings: MinstrelSettings = {
		...DEFAULT_SETTINGS,
		...(raw as Partial<MinstrelSettings>),
		settingsVersion: SETTINGS_VERSION,
	};

	settings.playlists = normalizePlaylists(settings.playlists);
	settings.volume = clampVolume(settings.volume, DEFAULT_SETTINGS.volume);
	settings.ambienceVolume = clampVolume(
		settings.ambienceVolume,
		DEFAULT_SETTINGS.ambienceVolume
	);
	settings.fadeDuration =
		typeof settings.fadeDuration === "number" &&
		Number.isFinite(settings.fadeDuration)
			? Math.min(Math.max(settings.fadeDuration, 0), MAX_FADE_DURATION)
			: DEFAULT_SETTINGS.fadeDuration;

	// The saved playlist may have been removed
	if (!isValidPlaylistId(settings, settings.playlist)) {
		settings.playlist = getFallbackPlaylistId(settings);
	}
	if (
		settings.ambiencePlaylist &&
		!isValidPlaylistId(settings, settings.ambiencePlaylist)
	) {
		settings.ambiencePlaylist = "";
	}
	if (!settings.ambiencePlaylist) {
		settings.ambiencePlaying = false;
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
		result.legacyTrackIndex = raw.currentTrackIndex;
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
 * Makes sure every playlist has every field, whatever is in data.json (for example after a hand edit).
 */
function normalizePlaylists(playlists: unknown): Playlist[] {
	if (!Array.isArray(playlists)) {
		return [];
	}
	return playlists
		.filter(
			(playlist): playlist is Record<string, unknown> =>
				Boolean(playlist) &&
				typeof playlist === "object" &&
				typeof (playlist as Record<string, unknown>).id === "string"
		)
		.map((playlist) => ({
			id: playlist.id as string,
			name: typeof playlist.name === "string" ? playlist.name : "",
			folders: Array.isArray(playlist.folders)
				? playlist.folders.filter(isString)
				: [],
			includeSubfolders: playlist.includeSubfolders !== false,
			volume: clampVolume(playlist.volume, DEFAULT_PLAYLIST_VOLUME),
		}));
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
