import { App, TAbstractFile, TFile, TFolder } from "obsidian";
import { cleanPaths } from "src/Playlists";
import { Playlist } from "src/Types/Interfaces";
import { folderExists } from "src/Utils/folders";
import {
	comparePaths,
	findSong,
	getMusicFilesInFolder,
	isMusicFile,
} from "src/Utils/musicFiles";

/**
 * A playlist's sources: the vault folders and single songs it plays.
 */

export interface ResolvedSources {
	folders: string[];
	songs: string[];
	/** Paths that are neither a folder nor a music file, for example because it was deleted */
	missing: string[];
}

/**
 * Looks up what each path is in the vault.
 */
export function resolveSources(app: App, paths: string[]): ResolvedSources {
	const sources: ResolvedSources = { folders: [], songs: [], missing: [] };
	cleanPaths(paths).forEach((path) => {
		if (folderExists(app, path)) {
			sources.folders.push(path);
		} else if (findSong(app, path)) {
			sources.songs.push(path);
		} else {
			sources.missing.push(path);
		}
	});
	return sources;
}

/**
 * The folders and songs of a playlist that aren't in the vault.
 */
export function getMissingSources(
	app: App,
	{ folders, songs }: Pick<Playlist, "folders" | "songs">
): string[] {
	return resolveSources(app, [...folders, ...songs]).missing;
}

export function describeMissingSources(missing: string[]): string {
	const paths = missing.map((path) => `"${path}"`).join(" or ");
	return `There's no folder or music file ${paths} in your vault.`;
}

/**
 * The music files a playlist plays: those in its folders, then its single songs. Each file is in it once, even
 * when folders overlap or a song is also in one of the folders.
 */
export function getPlaylistFiles(
	app: App,
	{
		folders,
		songs,
		includeSubfolders,
	}: Pick<Playlist, "folders" | "songs" | "includeSubfolders">
): TFile[] {
	const files = new Set<TFile>();
	cleanPaths(folders).forEach((folder) =>
		getMusicFilesInFolder(app, folder, includeSubfolders).forEach((file) =>
			files.add(file)
		)
	);
	cleanPaths(songs).forEach((path) => {
		const song = findSong(app, path);
		if (song) {
			files.add(song);
		}
	});
	return Array.from(files);
}

/**
 * The folders whose path has the typed text in it, best match first, followed by the songs. A vault has far more
 * songs than folders, so songs are left out until something is typed.
 */
export function suggestSources(
	app: App,
	typed: string,
	includeSongs: boolean
): (TFolder | TFile)[] {
	const query = typed.trim().toLowerCase();
	const matches = app.vault
		.getAllLoadedFiles()
		.filter(({ path }) => path.toLowerCase().includes(query));

	const folders = matches.filter(
		(file): file is TFolder => file instanceof TFolder
	);
	const songs = includeSongs && query ? matches.filter(isMusicFile) : [];
	return [...sortByMatch(folders, query), ...sortByMatch(songs, query)];
}

function sortByMatch<T extends TAbstractFile>(files: T[], query: string): T[] {
	return files
		.map((file) => ({ file, rank: getMatchRank(file, query) }))
		.sort(
			(a, b) => a.rank - b.rank || comparePaths(a.file.path, b.file.path)
		)
		.map(({ file }) => file);
}

/**
 * How well a file or folder matches the typed text: 0 is best. Its own name counts for more than the folders
 * around it, so "tavern" finds Music/Tavern before Tavern/Extras.
 */
function getMatchRank(file: TAbstractFile, query: string): number {
	const name = file.name.toLowerCase();
	const title = file instanceof TFile ? file.basename.toLowerCase() : name;
	if ([title, name, file.path.toLowerCase()].includes(query)) {
		return 0;
	}
	if (name.startsWith(query)) {
		return 1;
	}
	return name.includes(query) ? 2 : 3;
}
