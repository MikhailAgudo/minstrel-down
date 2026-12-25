import { Playlist } from "src/Types/Interfaces";
import { movePath } from "src/Utils/paths";

/**
 * Helpers for finding playlists and their folders. Every playlist is a name and one or more vault folders.
 * The selected playlist is stored by id in `settings.playlist`, and the ambience playlist in
 * `settings.ambiencePlaylist`.
 */

/** The part of the settings these helpers need */
export interface PlaylistSettings {
	/** Id of the selected playlist, or "" when there is none */
	playlist: string;
	playlists: Playlist[];
}

export const DEFAULT_PLAYLIST_VOLUME = 100;

export function createPlaylist(
	id: string,
	name = "",
	folders: string[] = []
): Playlist {
	return {
		id,
		name,
		folders,
		includeSubfolders: true,
		volume: DEFAULT_PLAYLIST_VOLUME,
	};
}

export function findPlaylist(
	settings: PlaylistSettings,
	playlistId: string = settings.playlist
): Playlist | undefined {
	return settings.playlists.find((playlist) => playlist.id === playlistId);
}

/**
 * Finds a playlist by its name (ignoring case and surrounding spaces) or its id.
 * Used by note buttons, links and commands, where people type the name.
 */
export function findPlaylistByName(
	settings: PlaylistSettings,
	nameOrId: string
): Playlist | undefined {
	const query = nameOrId.trim().toLowerCase();
	if (!query) {
		return undefined;
	}
	return (
		settings.playlists.find(
			(playlist) => playlist.name.trim().toLowerCase() === query
		) ?? settings.playlists.find((playlist) => playlist.id === nameOrId.trim())
	);
}

/**
 * Like findPlaylistByName(), but only finds a playlist that can be played (one with a folder).
 */
export function findPlayablePlaylistByName(
	settings: PlaylistSettings,
	nameOrId: string
): Playlist | undefined {
	const playlist = findPlaylistByName(settings, nameOrId);
	return playlist && hasFolders(playlist) ? playlist : undefined;
}

/**
 * The folders a playlist plays from, trimmed, without empty entries. Empty when the playlist doesn't exist.
 */
export function getPlaylistFolders(
	settings: PlaylistSettings,
	playlistId: string = settings.playlist
): string[] {
	const playlist = findPlaylist(settings, playlistId);
	return playlist ? cleanFolders(playlist.folders) : [];
}

export function cleanFolders(folders: string[]): string[] {
	return Array.from(
		new Set(folders.map((folder) => folder.trim()).filter(Boolean))
	);
}

/**
 * Whether the playlist has at least one folder to play from.
 */
export function hasFolders(playlist: Playlist): boolean {
	return cleanFolders(playlist.folders).length > 0;
}

/**
 * Playlists that can be played: the ones with at least one folder.
 */
export function getPlayablePlaylists(settings: PlaylistSettings): Playlist[] {
	return settings.playlists.filter(hasFolders);
}

/** Orders names alphabetically whatever their case, with "Act 2" before "Act 10" */
const nameCollator = new Intl.Collator(undefined, { numeric: true });

/**
 * A copy of the playlists in alphabetical order, for menus. The settings keep the order they were added in.
 */
export function sortPlaylistsByName(playlists: Playlist[]): Playlist[] {
	return [...playlists].sort((a, b) => nameCollator.compare(a.name, b.name));
}

/**
 * Whether a playlist id points at a playlist that exists and has a folder.
 */
export function isValidPlaylistId(
	settings: PlaylistSettings,
	playlistId: string
): boolean {
	const playlist = findPlaylist(settings, playlistId);
	return playlist !== undefined && hasFolders(playlist);
}

/**
 * The playlist to switch to when the selected one is gone: the first one with a folder, or "" for none.
 */
export function getFallbackPlaylistId(settings: PlaylistSettings): string {
	return getPlayablePlaylists(settings)[0]?.id ?? "";
}

/**
 * A playlist's own volume as a fraction (0 to 1). Missing playlists play at full volume.
 */
export function getPlaylistVolumeFraction(
	settings: PlaylistSettings,
	playlistId: string
): number {
	const volume = findPlaylist(settings, playlistId)?.volume;
	return clampVolume(volume ?? DEFAULT_PLAYLIST_VOLUME) / 100;
}

/**
 * Keeps a volume between 0 and 100. Anything that isn't a number becomes the default.
 */
export function clampVolume(volume: unknown, fallback = 100): number {
	if (typeof volume !== "number" || !Number.isFinite(volume)) {
		return fallback;
	}
	return Math.min(Math.max(Math.round(volume), 0), 100);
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
		playlist.folders = playlist.folders.map((folder) => {
			const moved = movePath(folder, oldPath, newPath);
			if (moved !== folder) {
				changed = true;
			}
			return moved;
		});
	});

	return changed;
}
