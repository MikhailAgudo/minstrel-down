import { describe, expect, it } from "vitest";
import {
	findPlaylist,
	getFallbackPlaylistId,
	getPlaylistFolder,
	isValidPlaylistId,
	renameFolderInPlaylists,
} from "src/Playlists";
import { isPathInFolder, moveFolderPath } from "src/Utils/paths";

const makeSettings = () => ({
	playlist: "CUSTOM_a",
	playlists: [
		{ id: "a", name: "A", folder: "Music/Tavern" },
		{ id: "b", name: "B", folder: "" },
	],
	myMusicFolderPath: "Music",
});

describe("playlist ids", () => {
	it("finds custom playlists and their folders", () => {
		const settings = makeSettings();
		expect(findPlaylist(settings)?.name).toBe("A");
		expect(getPlaylistFolder(settings)).toBe("Music/Tavern");
		expect(getPlaylistFolder(settings, "MY_MUSIC")).toBe("Music");
		expect(getPlaylistFolder(settings, "CUSTOM_b")).toBeNull();
		expect(getPlaylistFolder({ ...settings, myMusicFolderPath: " " }, "MY_MUSIC")).toBeNull();
	});

	it("knows which playlists can be played", () => {
		const settings = makeSettings();
		expect(isValidPlaylistId(settings, "MY_MUSIC")).toBe(true);
		expect(isValidPlaylistId(settings, "CUSTOM_a")).toBe(true);
		// No folder
		expect(isValidPlaylistId(settings, "CUSTOM_b")).toBe(false);
		expect(isValidPlaylistId(settings, "lofi")).toBe(false);
	});

	it("falls back to the first playlist with a folder, then My Music", () => {
		const settings = makeSettings();
		expect(getFallbackPlaylistId(settings)).toBe("CUSTOM_a");
		expect(getFallbackPlaylistId({ ...settings, playlists: [] })).toBe(
			"MY_MUSIC"
		);
	});
});

describe("folder renames", () => {
	it("moves playlists in or inside the renamed folder", () => {
		const settings = makeSettings();
		expect(renameFolderInPlaylists(settings, "Music", "Audio")).toBe(true);
		expect(settings.playlists[0].folder).toBe("Audio/Tavern");
		expect(settings.myMusicFolderPath).toBe("Audio");
	});

	it("leaves folders that only share a prefix", () => {
		const settings = makeSettings();
		expect(renameFolderInPlaylists(settings, "Mus", "X")).toBe(false);
		expect(moveFolderPath("Music/Tavernous", "Music/Tavern", "X")).toBe(
			"Music/Tavernous"
		);
	});
});

describe("isPathInFolder", () => {
	it("matches the folder and anything inside it", () => {
		expect(isPathInFolder("Music/a.mp3", "Music")).toBe(true);
		expect(isPathInFolder("Music", "Music")).toBe(true);
		expect(isPathInFolder("Music/a.mp3", "Music/")).toBe(true);
		expect(isPathInFolder("Musical/a.mp3", "Music")).toBe(false);
	});

	it("treats / as the whole vault", () => {
		expect(isPathInFolder("anything/a.mp3", "/")).toBe(true);
	});
});
