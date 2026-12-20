import {
	MY_MUSIC_PLAYLIST_ID,
	getFallbackPlaylistId,
	isValidPlaylistId,
} from "src/Playlists";
import { LocalMusicFile, Playlist } from "src/Types/Interfaces";

/**
 * Bump this and add a step to migrateSettings() whenever the shape of the saved settings changes.
 */
export const SETTINGS_VERSION = 1;

export interface MinstrelSettings {
	settingsVersion: number;
	/** The selected playlist: MY_MUSIC, or `CUSTOM_<id>` */
	playlist: string;
	/** Playlists created in settings */
	playlists: Playlist[];
	volume: number;
	autoplay: boolean;
	scrollSongTitle: boolean;
	myMusicFolderPath: string;
	shuffle: boolean;
	/** Path of the current track, restored on startup */
	currentTrackPath?: string;
}

export const DEFAULT_SETTINGS: MinstrelSettings = {
	settingsVersion: SETTINGS_VERSION,
	playlist: MY_MUSIC_PLAYLIST_ID,
	playlists: [],
	volume: 25,
	autoplay: false,
	scrollSongTitle: false,
	myMusicFolderPath: "",
	shuffle: true,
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
 */
export function migrateSettings(data: unknown): MigrationResult {
	const raw: RawData =
		data && typeof data === "object" ? { ...(data as RawData) } : {};
	const isNew = Object.keys(raw).length === 0;
	let legacyIndex: LocalMusicFile[] = [];
	let legacyTrackIndex: number | undefined;

	// Version 0: the Soundscapes-era format
	if (raw.settingsVersion === undefined && !isNew) {
		renameKey(raw, "soundscape", "playlist");
		renameKey(raw, "customSoundscapes", "playlists");
		renameKey(raw, "myMusicShuffle", "shuffle");

		// The index now lives in a separate cache file
		if (Array.isArray(raw.myMusicIndex)) {
			legacyIndex = raw.myMusicIndex as LocalMusicFile[];
		}
		if (
			typeof raw.currentTrackIndex === "number" &&
			typeof raw.currentTrackPath !== "string"
		) {
			legacyTrackIndex = raw.currentTrackIndex;
		}
		delete raw.myMusicIndex;
		delete raw.currentTrackIndex;
		// Replaced by vault events
		delete raw.reindexFrequency;
	}

	const settings: MinstrelSettings = {
		...DEFAULT_SETTINGS,
		...(raw as Partial<MinstrelSettings>),
		settingsVersion: SETTINGS_VERSION,
	};

	// The saved playlist may have been removed, or be a preset from Soundscapes (such as "lofi")
	if (!isValidPlaylistId(settings, settings.playlist)) {
		settings.playlist = getFallbackPlaylistId(settings);
	}

	return {
		settings,
		legacyIndex,
		legacyTrackIndex,
		changed: !isNew && raw.settingsVersion !== SETTINGS_VERSION,
	};
}

function renameKey(raw: RawData, from: string, to: string) {
	if (from in raw) {
		if (!(to in raw)) {
			raw[to] = raw[from];
		}
		delete raw[from];
	}
}
