import { describe, expect, it } from "vitest";
import type { TFile } from "obsidian";
// The same module that "obsidian" resolves to in tests
import { TFile as MockFile } from "./obsidianMock";
import MetadataCache from "src/Library/MetadataCache";
import { LocalMusicFile } from "src/Types/Interfaces";

const CACHE_PATH = "plugin/metadata-cache.json";

const file = (path: string, stat?: { mtime: number; size: number; ctime: number }) =>
	new MockFile(path, stat) as unknown as TFile;

/** A vault whose files can't be parsed (they aren't real audio), so every parse falls back to the file name */
const makeApp = (existing: string[]) => {
	const files = new Map<string, string>();
	const paths = new Set(existing);
	const app = {
		workspace: { layoutReady: true },
		vault: {
			adapter: {
				exists: async (path: string) => files.has(path),
				read: async (path: string) => files.get(path) as string,
				write: async (path: string, data: string) => {
					files.set(path, data);
				},
			},
			readBinary: async () => new ArrayBuffer(8),
			getAbstractFileByPath: (path: string) =>
				paths.has(path) ? file(path) : null,
		},
	};
	return { app, files, paths };
};

const song = (fullPath: string, title: string): LocalMusicFile => ({
	fullPath,
	fileName: fullPath.split("/").pop() as string,
	title,
	artist: "Artist",
	album: undefined,
	duration: 100,
	mtime: 1,
	size: 1,
});

describe("MetadataCache", () => {
	it("falls back to the file name when a file can't be parsed", async () => {
		const { app } = makeApp(["Music/broken.mp3"]);
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const cache = new MetadataCache(app as any, CACHE_PATH);
		const result = await cache.get(file("Music/broken.mp3"));
		expect(result.title).toBe("broken");
		expect(result.fullPath).toBe("Music/broken.mp3");
	});

	it("reuses entries until the file changes", async () => {
		const { app } = makeApp(["Music/a.mp3"]);
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const cache = new MetadataCache(app as any, CACHE_PATH);
		cache.seed([song("Music/a.mp3", "Tagged title")]);

		expect((await cache.get(file("Music/a.mp3"))).title).toBe(
			"Tagged title"
		);
		const changed = file("Music/a.mp3", { mtime: 2, size: 1, ctime: 1 });
		expect((await cache.get(changed)).title).toBe("a");
	});

	it("reads the tags again when asked, even if the file didn't change", async () => {
		const { app } = makeApp(["Music/a.mp3"]);
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const cache = new MetadataCache(app as any, CACHE_PATH);
		cache.seed([song("Music/a.mp3", "Tagged title")]);
		expect((await cache.get(file("Music/a.mp3"), true)).title).toBe("a");
	});

	it("follows a renamed file's name when its tags have no title", async () => {
		const { app } = makeApp(["Music/a.mp3"]);
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const cache = new MetadataCache(app as any, CACHE_PATH);
		cache.seed([song("Music/a.mp3", "a"), song("Music/b.mp3", "Tagged")]);
		cache.rename("Music/a.mp3", "Music/Tavern theme.mp3");
		cache.rename("Music/b.mp3", "Music/Inn.mp3");

		const renamed = await cache.get(file("Music/Tavern theme.mp3"));
		expect(renamed.title).toBe("Tavern theme");
		expect((await cache.get(file("Music/Inn.mp3"))).title).toBe("Tagged");
	});

	it("follows renamed folders and saves only existing files", async () => {
		const { app, files, paths } = makeApp(["Music/Sub/a.mp3"]);
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const cache = new MetadataCache(app as any, CACHE_PATH);
		cache.seed([
			song("Music/Sub/a.mp3", "A"),
			song("Music/gone.mp3", "Gone"),
		]);

		cache.rename("Music/Sub", "Music/Moved");
		paths.delete("Music/Sub/a.mp3");
		paths.add("Music/Moved/a.mp3");

		const moved = await cache.get(file("Music/Moved/a.mp3"));
		expect(moved.title).toBe("A");

		await cache.save();
		const saved = JSON.parse(files.get(CACHE_PATH) as string);
		expect(saved.map((entry: LocalMusicFile) => entry.fullPath)).toEqual([
			"Music/Moved/a.mp3",
		]);

		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const reloaded = new MetadataCache(app as any, CACHE_PATH);
		expect(await reloaded.load()).toBe(true);
		expect((await reloaded.get(file("Music/Moved/a.mp3"))).title).toBe(
			"A"
		);
	});

	it("keeps entries for files the vault hasn't loaded yet while Obsidian starts", async () => {
		const { app, files } = makeApp([]);
		app.workspace.layoutReady = false;
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const cache = new MetadataCache(app as any, CACHE_PATH);
		cache.seed([song("Music/a.mp3", "A")]);

		await cache.save();
		const saved = JSON.parse(files.get(CACHE_PATH) as string);
		expect(saved).toHaveLength(1);
	});

	it("doesn't write the cache back after loading it", async () => {
		const { app, files } = makeApp(["Music/a.mp3"]);
		files.set(CACHE_PATH, JSON.stringify([song("Music/a.mp3", "A")]));
		let writes = 0;
		const write = app.vault.adapter.write;
		app.vault.adapter.write = async (path: string, data: string) => {
			writes++;
			return write(path, data);
		};
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const cache = new MetadataCache(app as any, CACHE_PATH);
		expect(await cache.load()).toBe(true);

		cache.flush();
		expect(writes).toBe(0);
	});

	it("reports a missing cache file", async () => {
		const { app } = makeApp([]);
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const cache = new MetadataCache(app as any, CACHE_PATH);
		expect(await cache.load()).toBe(false);
	});
});
