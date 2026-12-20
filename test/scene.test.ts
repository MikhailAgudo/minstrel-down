import { describe, expect, it } from "vitest";
import {
	describeMissingPlaylists,
	describeScene,
	parseSceneBlock,
	sceneFromParams,
} from "src/Scenes/scene";

describe("note buttons", () => {
	it("reads the playlist, ambience and label", () => {
		const { scene, errors } = parseSceneBlock(
			"playlist: Tavern\nAmbience:  Market \nlabel: Enter the tavern\n"
		);
		expect(errors).toEqual([]);
		expect(scene).toEqual({
			playlist: "Tavern",
			ambience: "Market",
			label: "Enter the tavern",
		});
		expect(describeScene(scene)).toBe("Enter the tavern");
	});

	it("turns the ambience off", () => {
		expect(parseSceneBlock("ambience: off").scene).toEqual({ ambience: null });
		expect(parseSceneBlock("ambience: None").scene).toEqual({ ambience: null });
		expect(describeScene({ ambience: null })).toBe("Ambience off");
		expect(describeScene({ playlist: "Calm", ambience: null })).toBe(
			"Calm + no ambience"
		);
	});

	it("accepts names with colons, comments and aliases", () => {
		const { scene, errors } = parseSceneBlock(
			"# a comment\nmusic: Act 2: The Road\nambiance: Rain"
		);
		expect(errors).toEqual([]);
		expect(scene).toEqual({ playlist: "Act 2: The Road", ambience: "Rain" });
		expect(describeScene(scene)).toBe("Act 2: The Road + Rain");
	});

	it("reports lines it doesn't understand, and empty blocks", () => {
		expect(parseSceneBlock("playlist: A\nvolume: 3").errors).toHaveLength(1);
		expect(parseSceneBlock("Tavern").errors).toHaveLength(2);
		expect(parseSceneBlock("").errors).toEqual([
			'Add a "playlist:" or "ambience:" line.',
		]);
	});

	it("reads link parameters", () => {
		expect(
			sceneFromParams({
				action: "minstrel",
				playlist: "Tavern",
				ambience: "off",
				label: "ignored",
			})
		).toEqual({ playlist: "Tavern", ambience: null });
	});
});

describe("missing playlists", () => {
	it("quotes each name", () => {
		expect(describeMissingPlaylists(["Tavern"])).toBe(
			'No playlist named "Tavern".'
		);
		expect(describeMissingPlaylists(["Tavern", "Market"])).toBe(
			'No playlist named "Tavern" or "Market".'
		);
	});
});
