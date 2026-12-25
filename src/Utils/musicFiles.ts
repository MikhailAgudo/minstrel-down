import { App, TAbstractFile, TFile, TFolder } from "obsidian";
import { LocalMusicFile } from "src/Types/Interfaces";
import { movePath } from "src/Utils/paths";

/**
 * Audio formats Obsidian (Chromium) can play, with the MIME type used to parse their tags from memory.
 */
const MUSIC_FILE_MIME_TYPES: Record<string, string> = {
	mp3: "audio/mpeg",
	flac: "audio/flac",
	ogg: "audio/ogg",
	oga: "audio/ogg",
	opus: "audio/opus",
	m4a: "audio/mp4",
	aac: "audio/aac",
	wav: "audio/wav",
	webm: "audio/webm",
};

const MUSIC_FILE_EXTENSIONS = Object.keys(MUSIC_FILE_MIME_TYPES);

export function getMusicFileMimeType(extension: string): string | undefined {
	return MUSIC_FILE_MIME_TYPES[extension.toLowerCase()];
}

export function isMusicPath(path: string): boolean {
	const extension = path.split(".").pop() ?? "";
	return MUSIC_FILE_EXTENSIONS.includes(extension.toLowerCase());
}

export function isMusicFile(file: TAbstractFile): file is TFile {
	return file instanceof TFile && isMusicPath(file.path);
}

/** The file name without its extension: the title of songs that don't have one in their tags */
function getBaseName(fileName: string): string {
	return fileName.replace(/\.[^.]+$/, "");
}

/**
 * The song after `oldPath` (its file, or a folder around it) was renamed or moved to `newPath`.
 * Returns the same object when that doesn't affect it.
 */
export function moveSong(
	song: LocalMusicFile,
	oldPath: string,
	newPath: string
): LocalMusicFile {
	const fullPath = movePath(song.fullPath, oldPath, newPath);
	if (fullPath === song.fullPath) {
		return song;
	}
	const fileName = fullPath.split("/").pop() ?? song.fileName;
	return {
		...song,
		fullPath,
		fileName,
		title:
			song.title === getBaseName(song.fileName)
				? getBaseName(fileName)
				: song.title,
	};
}

/** Orders paths like a file explorer does, with "2 - Inn" before "10 - Battle" */
const pathCollator = new Intl.Collator(undefined, { numeric: true });

/**
 * The music files in a vault folder ("/" is the whole vault), optionally including its subfolders.
 * Sorted by path: the vault itself lists files in no particular order, with new files last.
 */
export function getMusicFilesInFolder(
	app: App,
	folderPath: string,
	includeSubfolders = true
): TFile[] {
	const folder =
		folderPath === "/"
			? app.vault.getRoot()
			: app.vault.getAbstractFileByPath(folderPath);

	if (!folder || !(folder instanceof TFolder)) {
		return [];
	}

	const files: TFile[] = [];
	const traverse = (currentFolder: TFolder) => {
		currentFolder.children.forEach((child) => {
			if (child instanceof TFolder) {
				if (includeSubfolders) {
					traverse(child);
				}
			} else if (isMusicFile(child)) {
				files.push(child);
			}
		});
	};

	traverse(folder);
	return files.sort((a, b) => pathCollator.compare(a.path, b.path));
}

/**
 * The music files of several folders, each file once even when folders overlap.
 */
export function getMusicFilesInFolders(
	app: App,
	folderPaths: string[],
	includeSubfolders = true
): TFile[] {
	const files = new Map<string, TFile>();
	folderPaths.forEach((folderPath) => {
		getMusicFilesInFolder(app, folderPath, includeSubfolders).forEach((file) =>
			files.set(file.path, file)
		);
	});
	return Array.from(files.values());
}
