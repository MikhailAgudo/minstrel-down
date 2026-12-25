import { describe, expect, it } from "vitest";
import {
	clampVolume,
	createPlaylist,
	findPlaylist,
	findPlayablePlaylistByName,
	findPlaylistByName,
	getFallbackPlaylistId,
	getPlayablePlaylists,
	getPlaylistFolders,
	getPlaylistVolumeFraction,
	isValidPlaylistId,
	renameFolderInPlaylists,
	sortPlaylistsByName,
} from "src/Playlists";
import { isPathInFolder, movePath } from "src/Utils/paths";

const makeSettings = () => ({
	playlist: "a",
	playlists: [
		createPlaylist("a", "Tavern", ["Music/Tavern"]),
		createPlaylist("b", "B", [" "]),
		{ ...createPlaylist("c", "C", ["Music", "Ambience/Rain", "Music "]), volume: 40 },
	],
});

describe("playlists", () => {
	it("finds playlists and their folders", () => {
		const settings = makeSettings();
		expect(findPlaylist(settings)?.name).toBe("Tavern");
		expect(getPlaylistFolders(settings)).toEqual(["Music/Tavern"]);
		// Trimmed, without duplicates
		expect(getPlaylistFolders(settings, "c")).toEqual(["Music", "Ambience/Rain"]);
		expect(getPlaylistFolders(settings, "b")).toEqual([]);
		expect(getPlaylistFolders(settings, "missing")).toEqual([]);
		expect(getPlayablePlaylists(settings).map((p) => p.id)).toEqual(["a", "c"]);
	});

	it("finds playlists by name, ignoring case, or by id", () => {
		const settings = makeSettings();
		expect(findPlaylistByName(settings, " tavern ")?.id).toBe("a");
		expect(findPlaylistByName(settings, "c")?.id).toBe("c");
		expect(findPlaylistByName(settings, "nope")).toBeUndefined();
		expect(findPlaylistByName(settings, "")).toBeUndefined();
	});

	it("only finds playable playlists by name for scenes", () => {
		const settings = makeSettings();
		expect(findPlayablePlaylistByName(settings, "Tavern")?.id).toBe("a");
		// "B" has no folder
		expect(findPlaylistByName(settings, "B")?.id).toBe("b");
		expect(findPlayablePlaylistByName(settings, "B")).toBeUndefined();
	});

	it("knows each playlist's volume", () => {
		const settings = makeSettings();
		expect(getPlaylistVolumeFraction(settings, "c")).toBe(0.4);
		expect(getPlaylistVolumeFraction(settings, "a")).toBe(1);
		expect(getPlaylistVolumeFraction(settings, "")).toBe(1);
		expect(clampVolume(140)).toBe(100);
		expect(clampVolume(-1)).toBe(0);
		expect(clampVolume(NaN, 25)).toBe(25);
	});

	it("knows which playlists can be played", () => {
		const settings = makeSettings();
		expect(isValidPlaylistId(settings, "a")).toBe(true);
		// No folder
		expect(isValidPlaylistId(settings, "b")).toBe(false);
		expect(isValidPlaylistId(settings, "")).toBe(false);
	});

	it("sorts playlists by name for menus, without changing the original order", () => {
		const names = ["tavern", "Battle", "Act 10", "Éclair", "Act 2", "Zoo", "ambush"];
		const playlists = names.map((name) => createPlaylist(name, name, ["Music"]));
		expect(sortPlaylistsByName(playlists).map((p) => p.name)).toEqual([
			"Act 2",
			"Act 10",
			"ambush",
			"Battle",
			"Éclair",
			"tavern",
			"Zoo",
		]);
		expect(playlists.map((p) => p.name)).toEqual(names);
	});

	it("falls back to the first playlist with a folder, or none", () => {
		const settings = makeSettings();
		expect(getFallbackPlaylistId(settings)).toBe("a");
		expect(getFallbackPlaylistId({ ...settings, playlists: [] })).toBe("");
	});
});

describe("folder renames", () => {
	it("moves playlists in or inside the renamed folder", () => {
		const settings = makeSettings();
		expect(renameFolderInPlaylists(settings, "Music", "Audio")).toBe(true);
		expect(settings.playlists[0].folders).toEqual(["Audio/Tavern"]);
		expect(settings.playlists[2].folders).toEqual(["Audio", "Ambience/Rain", "Music "]);
	});

	it("leaves folders that only share a prefix", () => {
		const settings = makeSettings();
		expect(renameFolderInPlaylists(settings, "Mus", "X")).toBe(false);
		expect(movePath("Music/Tavernous", "Music/Tavern", "X")).toBe(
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
