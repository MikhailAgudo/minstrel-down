import { PLAYER_STATE, SOUNDSCAPE_TYPE } from "./Enums";

export interface CustomSoundscape {
	id: string;
	name: string;
	folder: string;
}

export interface Soundscape {
	id: string;
	name: string;
	nowPlayingText: string;
	type: SOUNDSCAPE_TYPE;
}

export interface LocalMusicFile {
	fileName: string;
	fullPath: string;
	title: string | undefined | null;
	artist: string | undefined | null;
	album: string | undefined | null;
	duration: number | undefined | null;
	/** File modified time when the metadata was read, used to skip unchanged files on re-index */
	mtime?: number;
	/** File size when the metadata was read, used to skip unchanged files on re-index */
	size?: number;
}

export interface PlaybackTime {
	currentTime?: number | undefined;
}

export interface LocalPlayerState {
	currentTrack?: LocalMusicFile | undefined;
	playerState?: PLAYER_STATE | undefined;
	/** Duration reported by the audio element, which can differ from the duration in the file's tags */
	duration?: number | undefined;
}
