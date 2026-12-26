import { MUSIC_CATEGORY_ID } from "src/Categories";
import { Playlist } from "src/Types/Interfaces";
import { movePath } from "src/Utils/paths";

/**
 * Helpers for finding playlists and their folders. Every playlist is a name and one or more vault folders,
 * and belongs to one category. Which playlist is selected is stored in its category.
 */

/** The part of the settings these helpers need */
export interface PlaylistSettings {
	playlists: Playlist[];
}

export const DEFAULT_PLAYLIST_VOLUME = 100;

export function createPlaylist(
	id: string,
	name = "",
	folders: string[] = [],
	category = MUSIC_CATEGORY_ID
): Playlist {
	return {
		id,
		name,
		category,
		folders,
		includeSubfolders: true,
		volume: DEFAULT_PLAYLIST_VOLUME,
	};
}

export function findPlaylist(
	settings: PlaylistSettings,
	playlistId: string
): Playlist | undefined {
	return settings.playlists.find((playlist) => playlist.id === playlistId);
}

/**
 * Finds a playlist by its name (ignoring case and surrounding spaces) or its id.
 * Used by note buttons and links, where people type the name.
 */
export function findPlaylistByName(
	playlists: Playlist[],
	nameOrId: string
): Playlist | undefined {
	const query = nameOrId.trim().toLowerCase();
	if (!query) {
		return undefined;
	}
	return (
		playlists.find(
			(playlist) => playlist.name.trim().toLowerCase() === query
		) ?? playlists.find((playlist) => playlist.id === nameOrId.trim())
	);
}

/**
 * The folders a playlist plays from, trimmed, without empty entries. Empty when the playlist doesn't exist.
 */
export function getPlaylistFolders(
	settings: PlaylistSettings,
	playlistId: string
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

/**
 * The playlists of a category that can be played.
 */
export function getPlayablePlaylistsIn(
	settings: PlaylistSettings,
	categoryId: string
): Playlist[] {
	return getPlayablePlaylists(settings).filter(
		(playlist) => playlist.category === categoryId
	);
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
 * Whether a playlist can be selected in a category: it exists, belongs to it, and has a folder.
 */
export function isSelectable(
	settings: PlaylistSettings,
	categoryId: string,
	playlistId: string
): boolean {
	return getPlayablePlaylistsIn(settings, categoryId).some(
		(playlist) => playlist.id === playlistId
	);
}

/**
 * What a category plays when its selected playlist is gone: its first playlist for the music, which always
 * has one selected, and nothing for the others.
 */
export function getFallbackPlaylistId(
	settings: PlaylistSettings,
	categoryId: string
): string {
	return categoryId === MUSIC_CATEGORY_ID
		? getPlayablePlaylistsIn(settings, categoryId)[0]?.id ?? ""
		: "";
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
