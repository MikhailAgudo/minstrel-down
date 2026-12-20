import { PLAYER_STATE } from "./Enums";

/** A playlist the user created from a vault folder */
export interface Playlist {
	id: string;
	name: string;
	folder: string;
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
