import { describe, expect, it } from "vitest";
import {
	clampVolume,
	cleanPaths,
	createPlaylist,
	findPlaylist,
	findPlaylistByName,
	getFallbackPlaylistId,
	getPlayablePlaylists,
	getPlayablePlaylistsIn,
	getPlaylistVolumeFraction,
	isSelectable,
	renamePathInPlaylists,
} from "src/Playlists";
import { isPathInFolder, movePath } from "src/Utils/paths";

const makeSettings = () => ({
	playlists: [
		createPlaylist("a", "Tavern", ["Music/Tavern"]),
		createPlaylist("b", "B", [" "]),
		{ ...createPlaylist("c", "C", ["Music", "Ambience/Rain", "Music "]), volume: 40 },
		createPlaylist("d", "Windy", ["Audio/Windy"], "weather"),
		{ ...createPlaylist("e", "Thunder", [], "weather"), songs: ["Audio/Windy/thunder.mp3"] },
	],
});

describe("playlists", () => {
	it("finds playlists, and which ones have something to play", () => {
		const settings = makeSettings();
		expect(findPlaylist(settings, "a")?.name).toBe("Tavern");
		expect(findPlaylist(settings, "missing")).toBeUndefined();
		// Trimmed, without duplicates
		expect(cleanPaths(["Music", " ", "Ambience/Rain", "Music "])).toEqual(["Music", "Ambience/Rain"]);
		// A folder or a song is enough
		expect(getPlayablePlaylists(settings).map((p) => p.id)).toEqual(["a", "c", "d", "e"]);
		expect(getPlayablePlaylistsIn(settings, "music").map((p) => p.id)).toEqual(["a", "c"]);
		expect(getPlayablePlaylistsIn(settings, "weather").map((p) => p.id)).toEqual(["d", "e"]);
	});

	it("finds playlists by name, ignoring case, or by id", () => {
		const { playlists } = makeSettings();
		expect(findPlaylistByName(playlists, " tavern ")?.id).toBe("a");
		expect(findPlaylistByName(playlists, "c")?.id).toBe("c");
		expect(findPlaylistByName(playlists, "nope")).toBeUndefined();
		expect(findPlaylistByName(playlists, "")).toBeUndefined();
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

	it("knows which playlists can be selected in a category", () => {
		const settings = makeSettings();
		expect(isSelectable(settings, "music", "a")).toBe(true);
		// No folder or song
		expect(isSelectable(settings, "music", "b")).toBe(false);
		expect(isSelectable(settings, "music", "")).toBe(false);
		// In another category
		expect(isSelectable(settings, "music", "d")).toBe(false);
		expect(isSelectable(settings, "weather", "d")).toBe(true);
		expect(isSelectable(settings, "weather", "e")).toBe(true);
	});

	it("falls back to the first music playlist with a folder, and to nothing in other categories", () => {
		const settings = makeSettings();
		expect(getFallbackPlaylistId(settings, "music")).toBe("a");
		expect(getFallbackPlaylistId({ playlists: [] }, "music")).toBe("");
		expect(getFallbackPlaylistId(settings, "weather")).toBe("");
	});
});

describe("renames", () => {
	it("moves playlists in or inside the renamed folder", () => {
		const settings = makeSettings();
		expect(renamePathInPlaylists(settings, "Music", "Audio")).toBe(true);
		expect(settings.playlists[0].folders).toEqual(["Audio/Tavern"]);
		expect(settings.playlists[2].folders).toEqual(["Audio", "Ambience/Rain", "Music "]);
	});

	it("moves single songs along, also with a folder around them", () => {
		const settings = makeSettings();
		expect(
			renamePathInPlaylists(settings, "Audio/Windy/thunder.mp3", "Audio/Windy/storm.mp3")
		).toBe(true);
		expect(settings.playlists[4].songs).toEqual(["Audio/Windy/storm.mp3"]);
		expect(renamePathInPlaylists(settings, "Audio", "Sounds")).toBe(true);
		expect(settings.playlists[4].songs).toEqual(["Sounds/Windy/storm.mp3"]);
		expect(settings.playlists[3].folders).toEqual(["Sounds/Windy"]);
	});

	it("leaves folders that only share a prefix", () => {
		const settings = makeSettings();
		expect(renamePathInPlaylists(settings, "Mus", "X")).toBe(false);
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
