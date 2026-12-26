import { describe, expect, it } from "vitest";
import type { App } from "obsidian";
import { TAbstractFile, TFile, TFolder } from "./obsidianMock";
import { createPlaylist } from "src/Playlists";
import { folderExists, scanSubfolders } from "src/Utils/folders";

/** A vault with these files, and the folders they're in */
const makeApp = (...paths: string[]) => {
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
		},
	} as unknown as App;
};

const app = makeApp(
	"Weather/Wind 10/howl.mp3",
	"Weather/Wind 2/breeze.ogg",
	"Weather/Rain/Heavy/storm.flac",
	"Weather/Notes/ideas.md",
	"Weather/thunder.mp3"
);

describe("scanSubfolders", () => {
	it("finds the subfolders with music in them, at any depth", () => {
		expect(scanSubfolders(app, "Weather", [])).toEqual({
			subfolders: [
				{ name: "Rain", path: "Weather/Rain" },
				{ name: "Wind 2", path: "Weather/Wind 2" },
				{ name: "Wind 10", path: "Weather/Wind 10" },
			],
			existingCount: 0,
			looseFileCount: 1,
		});
	});

	it("leaves out folders that already have a playlist", () => {
		const { subfolders, existingCount } = scanSubfolders(app, "Weather", [
			createPlaylist("a", "Rain", [" Weather/Rain "]),
			createPlaylist("b", "All weather", ["Weather"]),
		]);
		expect(subfolders.map(({ name }) => name)).toEqual(["Wind 2", "Wind 10"]);
		expect(existingCount).toBe(1);
	});

	it("knows the whole vault, and which folders exist", () => {
		expect(scanSubfolders(app, "/", []).subfolders).toEqual([
			{ name: "Weather", path: "Weather" },
		]);
		expect(folderExists(app, "/")).toBe(true);
		expect(folderExists(app, "Weather/Rain")).toBe(true);
		expect(folderExists(app, "Weather/thunder.mp3")).toBe(false);
		expect(folderExists(app, "Nope")).toBe(false);
	});
});
