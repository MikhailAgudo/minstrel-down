import { App, TAbstractFile, TFile, TFolder } from "obsidian";

const MUSIC_FILE_EXTENSIONS = ["mp3", "flac", "ogg"];

const MUSIC_FILE_MIME_TYPES: Record<string, string> = {
	mp3: "audio/mpeg",
	flac: "audio/flac",
	ogg: "audio/ogg",
};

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
 * Whether a vault path is the given folder or anywhere inside it. "/" (or "") is the vault root.
 */
export function isPathInFolder(path: string, folderPath: string): boolean {
	const folder = folderPath.replace(/\/+$/, "");
	return folder === "" || path === folder || path.startsWith(`${folder}/`);
}

const getVaultMusicFiles = (app: App, folderPath: string): TFile[] => {
	const folder = folderPath === "/" ? app.vault.getRoot() : app.vault.getAbstractFileByPath(folderPath);
	
	if (!folder || !(folder instanceof TFolder)) {
		return [];
	}

	const files: TFile[] = [];
	const traverse = (currentFolder: TFolder) => {
		currentFolder.children.forEach((child) => {
			if (child instanceof TFolder) {
				traverse(child);
			} else if (isMusicFile(child)) {
				files.push(child);
			}
		});
	};

	traverse(folder);
	return files;
};

export default getVaultMusicFiles;
