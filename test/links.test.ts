import { beforeEach, describe, expect, it, vi } from "vitest";
import { Notice } from "obsidian";
import type MinstrelPlugin from "main";
import { handleMinstrelLink } from "src/Scenes/links";

/** Only the parts of the plugin that links use */
function makePlugin() {
	return {
		settings: { volume: 50 },
		player: {
			play: vi.fn(),
			pause: vi.fn(),
			togglePlay: vi.fn(),
			next: vi.fn(),
			previous: vi.fn(),
		},
		playRequest: vi.fn(),
		setVolume: vi.fn(),
		setMuted: vi.fn(),
	};
}

const messages = () => (Notice as unknown as { messages: string[] }).messages;

describe("obsidian://minstrel links", () => {
	beforeEach(() => {
		messages().length = 0;
	});

	it("plays the categories it names", () => {
		const plugin = makePlugin();
		handleMinstrelLink(plugin as unknown as MinstrelPlugin, {
			action: "minstrel",
			music: "Tavern",
			Weather: "off",
		});
		expect(plugin.playRequest).toHaveBeenCalledWith({
			picks: [
				{ key: "music", value: "Tavern" },
				{ key: "weather", value: "off" },
			],
		});
	});

	it("plays a saved scene", () => {
		const plugin = makePlugin();
		handleMinstrelLink(plugin as unknown as MinstrelPlugin, {
			action: "minstrel",
			scene: "Tavern at night",
		});
		expect(plugin.playRequest).toHaveBeenCalledWith({
			scene: "Tavern at night",
			picks: [],
		});
	});

	it("runs a control, ignoring case and spaces", () => {
		const plugin = makePlugin();
		handleMinstrelLink(plugin as unknown as MinstrelPlugin, {
			control: " Next ",
		});
		expect(plugin.player.next).toHaveBeenCalled();
		expect(plugin.playRequest).not.toHaveBeenCalled();

		handleMinstrelLink(plugin as unknown as MinstrelPlugin, {
			control: "mute",
		});
		expect(plugin.setMuted).toHaveBeenCalledWith(true);
	});

	it("sets the volume, keeping it between 0 and 100", () => {
		const plugin = makePlugin();
		handleMinstrelLink(plugin as unknown as MinstrelPlugin, { volume: "140" });
		expect(plugin.setVolume).toHaveBeenCalledWith(100);
	});

	it("ignores an empty volume", () => {
		const plugin = makePlugin();
		handleMinstrelLink(plugin as unknown as MinstrelPlugin, { volume: " " });
		expect(plugin.setVolume).not.toHaveBeenCalled();
	});

	it("lists the known controls when the control is unknown", () => {
		const plugin = makePlugin();
		handleMinstrelLink(plugin as unknown as MinstrelPlugin, {
			control: "rewind",
		});
		expect(messages()).toEqual([
			'Minstrel: Unknown control "rewind" in link. Use play, pause, toggle, next, previous, mute or unmute.',
		]);
	});
});
