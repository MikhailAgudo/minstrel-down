import { PLAYLIST_TYPE } from "src/Types/Enums";
import { Playlist } from "src/Types/Interfaces";
import { moveFolderPath } from "src/Utils/paths";

/**
 * Helpers for playlist ids. A playlist id is MY_MUSIC, or `CUSTOM_<id>` for a playlist created in settings.
 */

/** The part of the settings these helpers need */
export interface PlaylistSettings {
	playlist: string;
	playlists: Playlist[];
	myMusicFolderPath: string;
}

export const MY_MUSIC_PLAYLIST_ID: string = PLAYLIST_TYPE.MY_MUSIC;

const CUSTOM_PREFIX = `${PLAYLIST_TYPE.CUSTOM}_`;

export function customPlaylistId(playlist: Playlist): string {
	return `${CUSTOM_PREFIX}${playlist.id}`;
}

export function isCustomPlaylistId(playlistId: string): boolean {
	return playlistId.startsWith(CUSTOM_PREFIX);
}

/**
 * The custom playlist a playlist id points at, if any.
 */
export function findPlaylist(
	settings: PlaylistSettings,
	playlistId: string = settings.playlist
): Playlist | undefined {
	if (!isCustomPlaylistId(playlistId)) {
		return undefined;
	}
	const id = playlistId.slice(CUSTOM_PREFIX.length);
	return settings.playlists.find((playlist) => playlist.id === id);
}

/**
 * Whether a playlist id still points at something the player can play:
 * My Music, or a custom playlist that exists and has a folder.
 */
export function isValidPlaylistId(
	settings: PlaylistSettings,
	playlistId: string
): boolean {
	return (
		playlistId === MY_MUSIC_PLAYLIST_ID ||
		Boolean(findPlaylist(settings, playlistId)?.folder)
	);
}

/**
 * The playlist to switch to when the selected one is gone: the first custom playlist, otherwise My Music.
 */
export function getFallbackPlaylistId(settings: PlaylistSettings): string {
	const firstPlaylist = settings.playlists.find(
		(playlist) => playlist.folder
	);
	return firstPlaylist ? customPlaylistId(firstPlaylist) : MY_MUSIC_PLAYLIST_ID;
}

/**
 * The folder a playlist plays from, or null when it has none.
 */
export function getPlaylistFolder(
	settings: PlaylistSettings,
	playlistId: string = settings.playlist
): string | null {
	if (playlistId === MY_MUSIC_PLAYLIST_ID) {
		return settings.myMusicFolderPath.trim() || null;
	}
	return findPlaylist(settings, playlistId)?.folder || null;
}

/**
 * Points every playlist folder (and the My Music path) that was `oldPath`, or inside it, at `newPath`.
 * Returns whether anything changed.
 */
export function renameFolderInPlaylists(
	settings: PlaylistSettings,
	oldPath: string,
	newPath: string
): boolean {
	let changed = false;

	settings.playlists.forEach((playlist) => {
		const folder = moveFolderPath(playlist.folder, oldPath, newPath);
		if (folder !== playlist.folder) {
			playlist.folder = folder;
			changed = true;
		}
	});

	const myMusicFolderPath = moveFolderPath(
		settings.myMusicFolderPath,
		oldPath,
		newPath
	);
	if (myMusicFolderPath !== settings.myMusicFolderPath) {
		settings.myMusicFolderPath = myMusicFolderPath;
		changed = true;
	}

	return changed;
}
