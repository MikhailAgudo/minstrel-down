import { App, TFolder } from "obsidian";
import { cleanFolders } from "src/Playlists";
import { Playlist } from "src/Types/Interfaces";
import { getMusicFilesInFolder } from "src/Utils/musicFiles";

/** Orders names like a file explorer does, with "Act 2" before "Act 10" */
const nameCollator = new Intl.Collator(undefined, { numeric: true });

/** Finds a vault folder. "/" is the whole vault. */
function getFolder(app: App, path: string): TFolder | undefined {
	const folder =
		path === "/" ? app.vault.getRoot() : app.vault.getAbstractFileByPath(path);
	return folder instanceof TFolder ? folder : undefined;
}

export function folderExists(app: App, path: string): boolean {
	return getFolder(app, path) !== undefined;
}

export interface SubfolderScan {
	/** Subfolders with music in them (or in their own subfolders), which can each become a playlist */
	subfolders: { name: string; path: string }[];
	/** How many subfolders were left out because a playlist already plays them */
	existingCount: number;
	/** How many music files are directly in the folder, so in none of the subfolders */
	looseFileCount: number;
}

/**
 * Looks for subfolders to make playlists from, for a folder such as "Weather" with "Rain" and "Wind" in it.
 * @param playlists the playlists the category already has
 */
export function scanSubfolders(
	app: App,
	path: string,
	playlists: Playlist[]
): SubfolderScan {
	const withMusic = (getFolder(app, path)?.children ?? [])
		.filter((child): child is TFolder => child instanceof TFolder)
		.filter((folder) => getMusicFilesInFolder(app, folder.path).length > 0)
		.sort((a, b) => nameCollator.compare(a.name, b.name));
	const playedFolders = playlists.flatMap(({ folders }) => cleanFolders(folders));
	const subfolders = withMusic.filter(
		(folder) => !playedFolders.includes(folder.path)
	);
	return {
		subfolders: subfolders.map(({ name, path }) => ({ name, path })),
		existingCount: withMusic.length - subfolders.length,
		looseFileCount: getMusicFilesInFolder(app, path, false).length,
	};
}
