import { PLAYER_STATE } from "./Enums";

/**
 * What a playlist is playing as: the music, or the ambience that loops under it.
 * The plugin has one library and one player for each.
 */
export type PlaylistRole = "music" | "ambience";

/** A playlist the user created from one or more vault folders */
export interface Playlist {
	id: string;
	name: string;
	/** Vault folders the playlist plays from. "/" is the whole vault. */
	folders: string[];
	/** Whether music in subfolders of those folders is included */
	includeSubfolders: boolean;
	/** 0 to 100, relative to the master (or ambience) volume */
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
