import { describe, expect, it } from "vitest";
import { createCategory } from "src/Categories";
import { createPlaylist } from "src/Playlists";
import {
	describeScene,
	parseSceneBlock,
	resolveScene,
	sceneFromParams,
} from "src/Scenes/scene";

const settings = {
	categories: [
		createCategory("music", "Music"),
		createCategory("ambience", "Ambience"),
		createCategory("w", "Weather"),
	],
	playlists: [
		createPlaylist("tavern", "Tavern", ["Tavern"]),
		createPlaylist("calm", "Calm", ["Calm"]),
		createPlaylist("empty", "Empty", []),
		createPlaylist("market", "Market", ["Market"], "ambience"),
		createPlaylist("windy", "Windy", ["Windy"], "w"),
		createPlaylist("calm-weather", "Calm", ["Calm weather"], "w"),
	],
};

/** What a note button with these lines does */
const resolve = (source: string) => {
	const { scene, errors } = parseSceneBlock(source);
	expect(errors).toEqual([]);
	const { selection, problems } = resolveScene(settings, scene);
	return { selection: Object.fromEntries(selection), problems };
};

describe("note buttons", () => {
	it("read a playlist per category, and a label", () => {
		const { scene, errors } = parseSceneBlock(
			"music: Tavern\nWeather:  Windy \nlabel: Enter the tavern\n"
		);
		expect(errors).toEqual([]);
		expect(scene).toEqual({
			picks: [
				{ key: "music", value: "Tavern" },
				{ key: "weather", value: "Windy" },
			],
			label: "Enter the tavern",
		});
		expect(describeScene(scene)).toBe("Enter the tavern");
	});

	it("accept names with colons, comments and aliases", () => {
		const { scene, errors } = parseSceneBlock(
			"# a comment\nmusic: Act 2: The Road\nambiance: Rain"
		);
		expect(errors).toEqual([]);
		expect(scene.picks).toEqual([
			{ key: "music", value: "Act 2: The Road" },
			{ key: "ambience", value: "Rain" },
		]);
		expect(describeScene(scene)).toBe("Act 2: The Road + Rain");
	});

	it("say what they turn off", () => {
		expect(describeScene(parseSceneBlock("weather: off").scene)).toBe(
			"Weather off"
		);
		expect(
			describeScene(parseSceneBlock("music: Calm\nweather: None").scene)
		).toBe("Calm + no weather");
	});

	it("report lines they don't understand, and empty blocks", () => {
		expect(parseSceneBlock("music: A\nTavern").errors).toHaveLength(1);
		expect(parseSceneBlock("label: Nothing").errors).toHaveLength(1);
		expect(parseSceneBlock("").errors).toEqual([
			'Add a line with a category and a playlist, such as "music: Tavern".',
		]);
	});
});

describe("links", () => {
	it("use their parameters as categories, except the ones with another meaning", () => {
		expect(
			sceneFromParams({
				action: "minstrel",
				vault: "Campaign",
				control: "next",
				volume: "40",
				music: "Tavern",
				Weather: "off",
			})
		).toEqual({
			picks: [
				{ key: "music", value: "Tavern" },
				{ key: "weather", value: "off" },
			],
		});
	});
});

describe("resolveScene", () => {
	it("finds each category's playlist by name, whatever the case", () => {
		expect(resolve("music: tavern\nWEATHER: calm")).toEqual({
			selection: { music: "tavern", w: "calm-weather" },
			problems: [],
		});
	});

	it("turns categories off, but not the music", () => {
		expect(resolve("weather: off")).toEqual({
			selection: { w: "" },
			problems: [],
		});
		expect(resolve("music: off").problems).toEqual([
			'No playlist named "off" in Music.',
		]);
	});

	describe("with buttons from before there were categories", () => {
		it("plays them in whichever category the playlists are in now", () => {
			expect(resolve("playlist: Tavern\nambience: Windy")).toEqual({
				selection: { music: "tavern", w: "windy" },
				problems: [],
			});
			expect(resolve("playlist: Windy").selection).toEqual({ w: "windy" });
			// Two playlists have this name: the music's comes first
			expect(resolve("playlist: Calm").selection).toEqual({ music: "calm" });
			expect(resolve("ambience: Calm").selection).toEqual({
				w: "calm-weather",
			});
		});

		it("turns everything but the music off", () => {
			expect(resolve("playlist: Tavern\nambience: off").selection).toEqual({
				music: "tavern",
				ambience: "",
				w: "",
			});
			// In either order
			const expected = { ambience: "", w: "windy" };
			expect(resolve("ambience: off\nweather: Windy").selection).toEqual(
				expected
			);
			expect(resolve("weather: Windy\nambience: off").selection).toEqual(
				expected
			);
		});
	});

	it("explains names that don't match, and still plays the rest", () => {
		expect(
			resolve("music: Tavern\nweather: Hail\nmood: Sad\nplaylist: Nope")
		).toEqual({
			selection: { music: "tavern" },
			problems: [
				'No playlist named "Hail" in Weather.',
				'No category named "mood".',
				'No playlist named "Nope".',
			],
		});
		// Without a folder there's nothing to play
		expect(resolve("music: Empty").problems).toHaveLength(1);
	});

	it("says where a playlist is when it's in another category", () => {
		expect(resolve("weather: Market").problems).toEqual([
			'"Market" is in the category Ambience, not Weather.',
		]);
		expect(resolve("ambience: Tavern").problems).toEqual([
			'"Tavern" is in the category Music.',
		]);
	});
});
