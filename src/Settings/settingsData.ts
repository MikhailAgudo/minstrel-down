import { getFallbackPlaylistId, isValidPlaylistId } from "src/Playlists";
import { LocalMusicFile, Playlist } from "src/Types/Interfaces";

/**
 * Bump this and add a step to migrateSettings() whenever the shape of the saved settings changes.
 */
export const SETTINGS_VERSION = 2;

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
};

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

	const settings: MinstrelSettings = {
		...DEFAULT_SETTINGS,
		...(raw as Partial<MinstrelSettings>),
		settingsVersion: SETTINGS_VERSION,
	};

	// The saved playlist may have been removed
	if (!isValidPlaylistId(settings, settings.playlist)) {
		settings.playlist = getFallbackPlaylistId(settings);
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
		playlists.push({
			id: MY_MUSIC_PLAYLIST_ID,
			name: "My Music",
			folder: myMusicFolder,
		});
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

function renameKey(raw: RawData, from: string, to: string) {
	if (from in raw) {
		if (!(to in raw)) {
			raw[to] = raw[from];
		}
		delete raw[from];
	}
}
