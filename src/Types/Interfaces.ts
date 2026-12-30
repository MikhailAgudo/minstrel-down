import { PLAYER_STATE } from "./Enums";

/**
 * A group of playlists of which one plays at a time, such as the music, the weather or the surroundings.
 * All categories play together. The one with the id "music" always exists (see src/Categories.ts).
 */
export interface Category {
	id: string;
	name: string;
	/** Id of the selected playlist, or "" when the category is off */
	playlist: string;
	/** 0 to 100, relative to the master volume */
	volume: number;
	/** Whether it was playing, so it can resume with autoplay */
	playing: boolean;
}

/** A saved setup of the categories, played with one click */
export interface Scene {
	id: string;
	name: string;
	/** What each category does, by category id. One that's missing, because it was made later, is off. */
	categories: Record<string, SceneCategory>;
}

export interface SceneCategory {
	/** Id of the playlist to play, "" to turn the category off, or null to leave it as it is */
	playlist: string | null;
	/** The category's volume (0 to 100) while the playlist plays */
	volume: number;
}

/** A playlist the user created from vault folders, single songs, or both */
export interface Playlist {
	id: string;
	name: string;
	/** Id of the category it belongs to */
	category: string;
	/** Vault folders the playlist plays from. "/" is the whole vault. */
	folders: string[];
	/** Vault paths of single songs the playlist also plays */
	songs: string[];
	/** Whether music in subfolders of those folders is included */
	includeSubfolders: boolean;
	/** 0 to 100, relative to its category's volume */
	volume: number;
}

export interface LocalMusicFile {
	fileName: string;
	fullPath: string;
	title: string | undefined | null;
	artist: string | undefined | null;
	album: string | undefined | null;
	duration: number | undefined | null;
	/** File modified time when the metadata was read. Used to tell whether the cached metadata is stale. */
	mtime?: number;
	/** File size when the metadata was read. Used to tell whether the cached metadata is stale. */
	size?: number;
}

export interface PlayerStatus {
	currentTrack?: LocalMusicFile;
	playerState: PLAYER_STATE;
	/** Duration reported by the audio element, which can differ from the duration in the file's tags */
	duration?: number;
}

export interface PlaybackTime {
	currentTime: number;
}
