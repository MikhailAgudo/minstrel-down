import { describe, expect, it } from "vitest";
import { createCategory } from "src/Categories";
import { createPlaylist } from "src/Playlists";
import {
	captureCategories,
	describeSceneCategories,
	getSceneNameProblem,
	getSceneStatus,
} from "src/Scenes/scenes";
import { Scene } from "src/Types/Interfaces";

const makeSettings = (selected: { music?: string; weather?: string } = {}) => ({
	categories: [
		{
			...createCategory("music", "Music"),
			playlist: selected.music ?? "tavern",
			volume: 60,
		},
		{
			...createCategory("weather", "Weather"),
			playlist: selected.weather ?? "windy",
			volume: 40,
		},
		createCategory("street", "Surroundings"),
	],
	playlists: [
		createPlaylist("tavern", "Tavern songs", ["Tavern"]),
		createPlaylist("windy", "Windy", ["Windy"], "weather"),
	],
});

const scene: Scene = {
	id: "s",
	name: "Tavern at night",
	categories: {
		music: { playlist: "tavern", volume: 60 },
		weather: { playlist: "windy", volume: 40 },
	},
};

const makeScene = (categories: Scene["categories"]): Scene => ({
	...scene,
	categories: { ...scene.categories, ...categories },
});

/** Names of the changed categories, and whether the scene is paused */
const getStatus = (
	settings: ReturnType<typeof makeSettings>,
	playing: string[],
	other = scene
) => {
	const { changes, isPaused } = getSceneStatus(settings, playing, other);
	return { changes: changes.map(({ id }) => id), isPaused };
};

const BOTH = ["music", "weather"];

describe("a scene that was played", () => {
	it("is unchanged while everything plays the way it says", () => {
		expect(getStatus(makeSettings(), BOTH)).toEqual({
			changes: [],
			isPaused: false,
		});
	});

	it("knows which categories were switched, turned off or set to another volume", () => {
		expect(
			getStatus(makeSettings({ weather: "storm" }), BOTH).changes
		).toEqual(["weather"]);
		expect(
			getStatus(makeSettings({ weather: "" }), ["music"]).changes
		).toEqual(["weather"]);
		const settings = makeSettings();
		settings.categories[0].volume = 10;
		expect(getStatus(settings, BOTH).changes).toEqual(["music"]);
	});

	it("notices categories that should be off, also ones made after it", () => {
		const settings = makeSettings();
		settings.categories[2].playlist = "market";
		expect(getStatus(settings, [...BOTH, "street"]).changes).toEqual([
			"street",
		]);
	});

	it("counts paused music as off", () => {
		expect(getStatus(makeSettings(), ["weather"]).changes).toEqual(["music"]);
		const silent = makeScene({ music: { playlist: "", volume: 60 } });
		expect(getStatus(makeSettings(), ["weather"], silent).changes).toEqual([]);
		expect(getStatus(makeSettings(), BOTH, silent).changes).toEqual(["music"]);
	});

	it("doesn't mind what it leaves as it is, or the volume of what's off", () => {
		const other = makeScene({
			music: { playlist: null, volume: 0 },
			street: { playlist: "", volume: 5 },
		});
		expect(getStatus(makeSettings({ music: "battle" }), BOTH, other)).toEqual({
			changes: [],
			isPaused: false,
		});
	});

	it("is paused rather than changed when nothing plays, like when Obsidian starts", () => {
		expect(getStatus(makeSettings(), [])).toEqual({
			changes: [],
			isPaused: true,
		});
		const silence = makeScene({
			music: { playlist: "", volume: 1 },
			weather: { playlist: "", volume: 1 },
		});
		expect(getStatus(makeSettings({ weather: "" }), [], silence)).toEqual({
			changes: [],
			isPaused: false,
		});
	});
});

describe("saving what's playing", () => {
	it("takes every category, with the ones that don't play as off", () => {
		expect(captureCategories(makeSettings(), ["weather"])).toEqual({
			music: { playlist: "", volume: 60 },
			weather: { playlist: "windy", volume: 40 },
			street: { playlist: "", volume: 100 },
		});
	});

	it("gives a scene without changes", () => {
		const settings = makeSettings();
		[BOTH, ["music"], ["weather"]].forEach((playing) => {
			const saved = {
				...scene,
				categories: captureCategories(settings, playing),
			};
			expect(getStatus(settings, playing, saved).changes).toEqual([]);
		});
	});

	it("keeps what an updated scene leaves as it is", () => {
		const other = makeScene({ weather: { playlist: null, volume: 7 } });
		expect(captureCategories(makeSettings(), BOTH, other).weather).toEqual({
			playlist: null,
			volume: 7,
		});
	});
});

describe("a scene", () => {
	it("is described by what it plays", () => {
		expect(describeSceneCategories(makeSettings(), scene)).toBe(
			"Tavern songs, Windy"
		);
		expect(
			describeSceneCategories(
				makeSettings(),
				makeScene({
					music: { playlist: "", volume: 1 },
					weather: { playlist: null, volume: 1 },
				})
			)
		).toBe("No music, Weather left as it is");
	});

	it("needs a name of its own", () => {
		const settings = { scenes: [scene] };
		expect(getSceneNameProblem(settings, "Ambush")).toBe("");
		expect(getSceneNameProblem(settings, "tavern at night ")).toBe(
			'You already have a scene named "Tavern at night".'
		);
		expect(getSceneNameProblem(settings, "Tavern at night", "s")).toBe("");
	});
});
