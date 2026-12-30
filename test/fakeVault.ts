import type { App } from "obsidian";
import { TAbstractFile, TFile, TFolder } from "./obsidianMock";

/** A vault with these files, and the folders they're in */
export const makeApp = (...paths: string[]) => {
	const root = new TFolder("/");
	const entries = new Map<string, TAbstractFile>();
	const getFolder = (path: string): TFolder => {
		if (!path) {
			return root;
		}
		if (!entries.has(path)) {
			addTo(path, new TFolder(path));
		}
		return entries.get(path) as TFolder;
	};
	const addTo = (path: string, entry: TAbstractFile) => {
		entries.set(path, entry);
		getFolder(path.split("/").slice(0, -1).join("/")).children.push(entry);
	};
	paths.forEach((path) => addTo(path, new TFile(path)));
	return {
		vault: {
			getRoot: () => root,
			getAbstractFileByPath: (path: string) => entries.get(path) ?? null,
			getAllLoadedFiles: () => [root, ...entries.values()],
		},
	} as unknown as App;
};
