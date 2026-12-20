import { PLAYER_STATE } from "./Enums";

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
