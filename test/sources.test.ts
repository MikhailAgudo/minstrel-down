import { describe, expect, it } from "vitest";
import { makeApp } from "./fakeVault";
import {
	describeMissingSources,
	getMissingSources,
	getPlaylistFiles,
	resolveSources,
	suggestSources,
} from "src/Utils/sources";

const app = makeApp(
	"Tavern songs/Extras/bells.mp3",
	"Music/Old tavern/fiddle.mp3",
	"Music/Tavern/2 - Ale.mp3",
	"Music/Tavern/10 - Brawl.mp3",
	"Music/Tavern/notes.md",
	"Music/tavern.mp3",
	"Music/Battle/The burning tavern.mp3",
	"Weather/thunder.mp3"
);

const suggest = (typed: string, includeSongs = true) =>
	suggestSources(app, typed, includeSongs).map(({ path }) => path);

const getFiles = (
	folders: string[],
	songs: string[],
	includeSubfolders = true
) =>
	getPlaylistFiles(app, { folders, songs, includeSubfolders }).map(
		({ path }) => path
	);

describe("suggestSources", () => {
	it("puts the folder with the typed name first, and songs below all folders", () => {
		expect(suggest("Tavern")).toEqual([
			"Music/Tavern",
			"Tavern songs",
			"Music/Old tavern",
			"Tavern songs/Extras",
			// The song with that name, one with it in its name, and those in such a folder
			"Music/tavern.mp3",
			"Music/Battle/The burning tavern.mp3",
			"Music/Old tavern/fiddle.mp3",
			"Music/Tavern/2 - Ale.mp3",
			"Music/Tavern/10 - Brawl.mp3",
			"Tavern songs/Extras/bells.mp3",
		]);
	});

	it("finds songs by name or path, and only music files", () => {
		expect(suggest(" thunder ")).toEqual(["Weather/thunder.mp3"]);
		expect(suggest("music/tavern/")).toEqual([
			"Music/Tavern/2 - Ale.mp3",
			"Music/Tavern/10 - Brawl.mp3",
		]);
		expect(suggest("notes")).toEqual([]);
	});

	it("suggests only folders until something is typed", () => {
		expect(suggest("")).toEqual([
			"/",
			"Music",
			"Music/Battle",
			"Music/Old tavern",
			"Music/Tavern",
			"Tavern songs",
			"Tavern songs/Extras",
			"Weather",
		]);
		expect(suggest("thunder", false)).toEqual([]);
	});
});

describe("playlist sources", () => {
	it("tells folders, songs and missing paths apart", () => {
		expect(
			resolveSources(app, [
				"Weather/thunder.mp3",
				" Music/Tavern ",
				"",
				"Weather/hail.mp3",
				"Music/Tavern/notes.md",
				"/",
			])
		).toEqual({
			folders: ["Music/Tavern", "/"],
			songs: ["Weather/thunder.mp3"],
			missing: ["Weather/hail.mp3", "Music/Tavern/notes.md"],
		});
	});

	it("knows what was deleted", () => {
		const missing = getMissingSources(app, {
			folders: ["Music", "Caves"],
			songs: ["Weather/thunder.mp3", "Weather/hail.mp3"],
		});
		expect(describeMissingSources(missing)).toBe(
			'There\'s no folder or music file "Caves" or "Weather/hail.mp3" in your vault.'
		);
	});

	it("plays folders and songs together, each song once", () => {
		expect(
			getFiles(
				["Music/Tavern"],
				["Weather/thunder.mp3", "Music/Tavern/2 - Ale.mp3", "gone.mp3"]
			)
		).toEqual([
			"Music/Tavern/2 - Ale.mp3",
			"Music/Tavern/10 - Brawl.mp3",
			"Weather/thunder.mp3",
		]);
		// A song in a subfolder that's left out
		expect(
			getFiles(["Music"], ["Music/Old tavern/fiddle.mp3"], false)
		).toEqual(["Music/tavern.mp3", "Music/Old tavern/fiddle.mp3"]);
		expect(getFiles([], ["Weather/thunder.mp3"])).toEqual([
			"Weather/thunder.mp3",
		]);
	});
});
