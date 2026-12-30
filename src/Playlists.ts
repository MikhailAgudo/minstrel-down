import { MUSIC_CATEGORY_ID } from "src/Categories";
import { Playlist } from "src/Types/Interfaces";
import { isSameName } from "src/Utils/names";
import { movePath } from "src/Utils/paths";

/**
 * Helpers for finding playlists and their sources. Every playlist is a name and one or more vault folders or
 * songs, and belongs to one category. Which playlist is selected is stored in its category.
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
		songs: [],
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
	if (!nameOrId.trim()) {
		return undefined;
	}
	return (
		playlists.find(({ name }) => isSameName(name, nameOrId)) ??
		playlists.find(({ id }) => id === nameOrId.trim())
	);
}

/**
 * The folders or songs of a playlist, trimmed, without empty entries and duplicates.
 */
export function cleanPaths(paths: string[]): string[] {
	return Array.from(new Set(paths.map((path) => path.trim()).filter(Boolean)));
}

/**
 * Whether the playlist has at least one folder or song to play.
 */
export function hasSources({ folders, songs }: Playlist): boolean {
	return cleanPaths([...folders, ...songs]).length > 0;
}

/**
 * Playlists that can be played: the ones with at least one folder or song.
 */
export function getPlayablePlaylists(settings: PlaylistSettings): Playlist[] {
	return settings.playlists.filter(hasSources);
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

/**
 * Whether a playlist can be selected in a category: it exists, belongs to it, and has a folder or song.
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
 * Points every playlist folder and song that was `oldPath`, or inside it, at `newPath`.
 * Returns whether anything changed.
 */
export function renamePathInPlaylists(
	settings: PlaylistSettings,
	oldPath: string,
	newPath: string
): boolean {
	let changed = false;
	const move = (path: string) => {
		const moved = movePath(path, oldPath, newPath);
		if (moved !== path) {
			changed = true;
		}
		return moved;
	};

	settings.playlists.forEach((playlist) => {
		playlist.folders = playlist.folders.map(move);
		playlist.songs = playlist.songs.map(move);
	});

	return changed;
}
