import { App, TAbstractFile, TFile, TFolder } from "obsidian";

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

export const MUSIC_FILE_EXTENSIONS = Object.keys(MUSIC_FILE_MIME_TYPES);

export function getMusicFileMimeType(extension: string): string | undefined {
	return MUSIC_FILE_MIME_TYPES[extension.toLowerCase()];
}

export function isMusicFile(file: TAbstractFile): file is TFile {
	return (
		file instanceof TFile &&
		MUSIC_FILE_EXTENSIONS.includes(file.extension.toLowerCase())
	);
}

/**
 * The music files in a vault folder ("/" is the whole vault), optionally including its subfolders.
 */
const getVaultMusicFiles = (
	app: App,
	folderPath: string,
	includeSubfolders = true
): TFile[] => {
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
	return files;
};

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
		getVaultMusicFiles(app, folderPath, includeSubfolders).forEach((file) =>
			files.set(file.path, file)
		);
	});
	return Array.from(files.values());
}

export default getVaultMusicFiles;
