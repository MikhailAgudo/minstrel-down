import { Playlist } from "src/Types/Interfaces";
import { moveFolderPath } from "src/Utils/paths";

/**
 * Helpers for finding playlists and their folders. Every playlist (My Music included) is a name and a
 * vault folder, and the selected one is stored by id in `settings.playlist`.
 */

/** The part of the settings these helpers need */
export interface PlaylistSettings {
	/** Id of the selected playlist, or "" when there is none */
	playlist: string;
	playlists: Playlist[];
}

export function findPlaylist(
	settings: PlaylistSettings,
	playlistId: string = settings.playlist
): Playlist | undefined {
	return settings.playlists.find((playlist) => playlist.id === playlistId);
}

/**
 * Whether a playlist id points at a playlist that exists and has a folder.
 */
export function isValidPlaylistId(
	settings: PlaylistSettings,
	playlistId: string
): boolean {
	return Boolean(findPlaylist(settings, playlistId)?.folder);
}

/**
 * The playlist to switch to when the selected one is gone: the first one with a folder, or "" for none.
 */
export function getFallbackPlaylistId(settings: PlaylistSettings): string {
	return settings.playlists.find((playlist) => playlist.folder)?.id ?? "";
}

/**
 * The folder a playlist plays from, or null when it has none.
 */
export function getPlaylistFolder(
	settings: PlaylistSettings,
	playlistId: string = settings.playlist
): string | null {
	return findPlaylist(settings, playlistId)?.folder.trim() || null;
}

/**
 * Points every playlist folder that was `oldPath`, or inside it, at `newPath`.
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

	return changed;
}
