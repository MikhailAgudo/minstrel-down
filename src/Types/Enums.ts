/**
 * Playlist ids are either MY_MUSIC or `CUSTOM_<id>` for a playlist created in settings.
 * These values are stored in data.json, so they must not change.
 */
export enum PLAYLIST_TYPE {
	CUSTOM = "CUSTOM",
	MY_MUSIC = "MY_MUSIC",
}

export enum PLAYER_STATE {
	PLAYING = 1,
	PAUSED = 2,
}
