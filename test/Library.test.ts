import { beforeEach, describe, expect, it } from "vitest";
import { Notice, TFile, TFolder } from "./obsidianMock";
import Library, { LibraryOptions } from "src/Library/Library";
import { createPlaylist } from "src/Playlists";

const folder = (path: string, children: (TFile | TFolder)[]) => {
	const result = new TFolder(path);
	result.children = children;
	return result;
};

const makeLibrary = (folders: TFolder[]) => {
	const settings = {
		playlist: folders[0].path,
		playlists: folders.map(({ path }) => createPlaylist(path, path, [path])),
	};
	/** Files being read. Calling the function finishes reading one. */
	const reading: { path: string; reread: boolean; finish: () => void }[] = [];
	const library = new Library({
		app: {
			vault: {
				getAbstractFileByPath: (path: string) =>
					folders.find((entry) => entry.path === path) ?? null,
			},
		} as unknown as LibraryOptions["app"],
		settings: () => settings,
		metadataCache: {
			get: (file: TFile, reread: boolean) =>
				new Promise((resolve) =>
					reading.push({
						path: file.path,
						reread,
						finish: () =>
							resolve({
								fullPath: file.path,
								fileName: file.name,
								title: file.basename,
							}),
					})
				),
		} as unknown as LibraryOptions["metadataCache"],
		getPlaylistId: () => settings.playlist,
		role: "music",
	});
	const paths = () => library.tracks.get().map((track) => track.fullPath);
	return { library, settings, reading, paths };
};

describe("Library", () => {
	beforeEach(() => {
		Notice.messages = [];
	});

	it("lists the songs like a file explorer, whatever order the vault has them in", async () => {
		const { library, reading, paths } = makeLibrary([
			folder("Tavern", [
				new TFile("Tavern/10 - Brawl.mp3"),
				new TFile("Tavern/notes.md"),
				new TFile("Tavern/2 - Ale.mp3"),
				new TFile("Tavern/1 - Door.mp3"),
			]),
		]);
		const refreshed = library.refresh("switch");
		reading.forEach(({ finish }) => finish());
		await refreshed;
		expect(paths()).toEqual([
			"Tavern/1 - Door.mp3",
			"Tavern/2 - Ale.mp3",
			"Tavern/10 - Brawl.mp3",
		]);
		expect(Notice.messages).toEqual([]);
	});

	it("doesn't overwrite a playlist that was picked while indexing", async () => {
		const { library, settings, reading, paths } = makeLibrary([
			folder("Tavern", [new TFile("Tavern/a.mp3")]),
			folder("Battle", [new TFile("Battle/b.mp3")]),
		]);
		const tavern = library.refresh("switch");
		settings.playlist = "Battle";
		const battle = library.refresh("switch");
		reading[1].finish();
		await battle;
		reading[0].finish();
		await tavern;
		expect(paths()).toEqual(["Battle/b.mp3"]);
	});

	it("reports a re-index the user asked for during a background one", async () => {
		const { library, reading } = makeLibrary([
			folder("Tavern", [new TFile("Tavern/a.mp3")]),
		]);
		const background = library.refresh("background");
		const change = library.refresh("background");
		const manual = library.refresh("manual");
		expect(manual).toBe(change);

		reading[0].finish();
		await background;
		expect(reading[1].reread).toBe(true);
		reading[1].finish();
		await manual;
		expect(Notice.messages).toEqual([
			'Minstrel: Indexing "Tavern"...',
			'Minstrel: "Tavern" has 1 song.',
		]);
	});

	it("renames songs right away", async () => {
		const { library, reading, paths } = makeLibrary([
			folder("Tavern", [new TFile("Tavern/a.mp3"), new TFile("Tavern/b.mp3")]),
		]);
		const refreshed = library.refresh("background");
		reading.forEach(({ finish }) => finish());
		await refreshed;

		library.renamePath("Tavern/a.mp3", "Tavern/Ale.mp3");
		expect(paths()).toEqual(["Tavern/Ale.mp3", "Tavern/b.mp3"]);
		expect(library.tracks.get()[0].title).toBe("Ale");
	});
});
