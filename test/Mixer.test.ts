import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type MinstrelPlugin from "main";
import FakeAudio from "./fakeAudio";
import { Notice, TFile, TFolder } from "./obsidianMock";
import { createCategory } from "src/Categories";
import Mixer from "src/Mixer/Mixer";
import { ChannelContext } from "src/Mixer/Channel";
import { createPlaylist } from "src/Playlists";
import {
	addCategory,
	addPlaylists,
	removeCategory,
	removePlaylist,
	savePlaylist,
} from "src/Settings/edits";
import { DEFAULT_SETTINGS, MinstrelSettings } from "src/Settings/settingsData";

const FADE = 1000;

const wait = (duration = 10) => vi.advanceTimersByTimeAsync(duration);

/**
 * The mixer with a vault in which each playlist's folder, named after its id, has one song. Selected are the
 * playlists "tavern" (music) and "windy" (weather).
 */
const makeMixer = async (changes: Partial<MinstrelSettings> = {}) => {
	const settings: MinstrelSettings = {
		...DEFAULT_SETTINGS,
		volume: 50,
		fadeDuration: 0,
		categories: [
			{ ...createCategory("music", "Music"), playlist: "tavern" },
			{ ...createCategory("weather", "Weather"), playlist: "windy" },
			createCategory("street", "Surroundings"),
		],
		playlists: [
			createPlaylist("tavern", "Tavern", ["tavern"]),
			createPlaylist("battle", "Battle", ["battle"]),
			createPlaylist("windy", "Windy", ["windy"], "weather"),
			createPlaylist("rainy", "Rainy", ["rainy"], "weather"),
			createPlaylist("market", "Market", ["market"], "street"),
		],
		...changes,
	};
	const save = vi.fn();
	const mixer = new Mixer({
		app: {
			vault: {
				getAbstractFileByPath: (path: string) => {
					if (path.endsWith(".mp3")) {
						return new TFile(path);
					}
					const folder = new TFolder(path);
					folder.children = [new TFile(`${path}/song.mp3`)];
					return folder;
				},
				getResourcePath: (file: TFile) => file.path,
			},
		},
		settings: () => settings,
		metadataCache: {
			get: async (file: TFile) => ({ fullPath: file.path, title: file.name }),
		},
		getMasterVolume: () => settings.volume / 100,
		saveSettings: save,
		requestSaveSettings: save,
		onMusicTrackChanged: () => {},
	} as unknown as ChannelContext);
	mixer.load();
	/** Only what the settings tab's changes use */
	const plugin = {
		settings,
		mixer,
		saveSettings: async () => save(),
	} as unknown as MinstrelPlugin;
	await mixer.restore();
	await wait();

	const category = (id: string) =>
		settings.categories.find((entry) => entry.id === id);
	const audio = (id: string) =>
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		(mixer.get(id)?.player as any)?.audio as FakeAudio;
	return { mixer, settings, plugin, category, audio, save };
};

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal("Audio", FakeAudio);
	Notice.messages = [];
	FakeAudio.broken = new Set();
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe("Mixer", () => {
	it("plays one playlist of each category together", async () => {
		const { mixer, category, audio } = await makeMixer();
		expect(mixer.playing.get()).toEqual([]);

		mixer.music.select("tavern");
		mixer.get("weather")?.select("rainy");
		mixer.get("street")?.select("market");
		await wait();
		expect(mixer.playing.get()).toEqual(["music", "weather", "street"]);
		expect(audio("music").src).toBe("tavern/song.mp3");
		expect(audio("weather").src).toBe("rainy/song.mp3");
		expect(audio("street").src).toBe("market/song.mp3");
		expect(category("weather")).toMatchObject({
			playlist: "rainy",
			playing: true,
		});
		// A background of one song loops without a gap; the music goes on to its next song
		expect(audio("weather").loop).toBe(true);
		expect(audio("music").loop).toBe(false);
	});

	it("turns one category off without touching the others", async () => {
		const { mixer, category, audio } = await makeMixer({ fadeDuration: FADE });
		mixer.music.select("tavern");
		mixer.get("weather")?.select("windy");
		await wait(2 * FADE);

		mixer.get("weather")?.select("");
		expect(category("weather")?.playlist).toBe("");
		expect(mixer.playing.get()).toEqual(["music"]);
		await wait(FADE / 2);
		// Still fading out
		expect(audio("weather").volume).toBeCloseTo(0.25, 1);
		await wait(FADE);
		expect(audio("weather").paused).toBe(true);
		expect(audio("weather").src).toBe("");
		expect(audio("music").paused).toBe(false);
		expect(audio("music").volume).toBe(0.5);
	});

	it("pauses the music when it's turned off, so it can go on", async () => {
		const { mixer, category, audio } = await makeMixer();
		mixer.music.select("tavern");
		await wait();
		audio("music").currentTime = 42;

		mixer.music.select("");
		await wait();
		expect(mixer.playing.get()).toEqual([]);
		expect(category("music")?.playlist).toBe("tavern");

		mixer.music.select("tavern");
		await wait();
		expect(audio("music").paused).toBe(false);
		expect(audio("music").currentTime).toBe(42);
	});

	it("plays the playlist that was picked last, also while one fades out", async () => {
		const { mixer, audio } = await makeMixer({ fadeDuration: FADE });
		const weather = mixer.get("weather");
		weather?.select("windy");
		await wait(2 * FADE);
		weather?.select("");
		weather?.select("rainy");
		await wait(FADE / 2);
		weather?.select("");
		weather?.select("windy");
		await wait(3 * FADE);
		expect(audio("weather").src).toBe("windy/song.mp3");
		expect(audio("weather").paused).toBe(false);
	});

	it("multiplies the volumes of everything, the category and the playlist", async () => {
		const { mixer, settings, category, audio } = await makeMixer();
		settings.playlists[2].volume = 50;
		Object.assign(category("weather") ?? {}, { volume: 40 });
		mixer.updateVolume();
		expect(audio("weather").volume).toBeCloseTo(0.1);
		expect(audio("music").volume).toBe(0.5);
	});

	it("resumes what was playing, when autoplay is on", async () => {
		const settings = {
			categories: [
				{ ...createCategory("music", "Music"), playlist: "tavern" },
				{
					...createCategory("weather", "Weather"),
					playlist: "windy",
					playing: true,
				},
				{ ...createCategory("street", "Surroundings"), playlist: "market" },
			],
		};
		const on = await makeMixer({ ...settings, autoplay: true });
		expect(on.mixer.playing.get()).toEqual(["music", "weather"]);
		const off = await makeMixer({ ...settings, autoplay: false });
		expect(off.mixer.playing.get()).toEqual([]);
	});

	it("still knows what was playing after it unloads, to resume it next time", async () => {
		const { mixer, category, audio } = await makeMixer();
		mixer.get("weather")?.select("windy");
		await wait();
		mixer.unload();
		await wait();
		expect(audio("weather").paused).toBe(true);
		expect(category("weather")?.playing).toBe(true);
	});
});

describe("changes in the settings", () => {
	it("adds a category with playlists that can be played right away", async () => {
		const { mixer, settings, plugin } = await makeMixer();
		await addCategory(plugin, "Creatures", (id) => [
			createPlaylist("wolves", "Wolves", ["wolves"], id),
		]);
		const { id } = settings.categories[3];
		expect(settings.categories[3]).toEqual(createCategory(id, "Creatures"));

		mixer.get(id)?.select("wolves");
		await wait();
		expect(mixer.playing.get()).toEqual([id]);
	});

	it("fades out a removed category, and removes its playlists", async () => {
		const { mixer, settings, plugin, audio } = await makeMixer({
			fadeDuration: FADE,
		});
		mixer.get("weather")?.select("windy");
		await wait(2 * FADE);
		const weatherAudio = audio("weather");

		await removeCategory(plugin, "weather");
		expect(mixer.get("weather")).toBeUndefined();
		expect(mixer.playing.get()).toEqual([]);
		expect(settings.playlists.map(({ id }) => id)).toEqual([
			"tavern",
			"battle",
			"market",
		]);
		await wait(FADE / 2);
		expect(weatherAudio.paused).toBe(false);
		await wait(FADE);
		expect(weatherAudio.paused).toBe(true);
		expect(weatherAudio.src).toBe("");
	});

	it("turns a category off when its playlist moves to another", async () => {
		const { mixer, settings, plugin, category } = await makeMixer();
		mixer.get("weather")?.select("windy");
		await wait();
		await savePlaylist(plugin, {
			...settings.playlists[2],
			category: "street",
		});
		await wait();
		expect(category("weather")?.playlist).toBe("");
		expect(category("street")?.playlist).toBe("");
		expect(mixer.playing.get()).toEqual([]);

		mixer.get("street")?.select("windy");
		await wait();
		expect(mixer.playing.get()).toEqual(["street"]);
	});

	it("selects another music playlist when the selected one is removed, without playing it", async () => {
		const { mixer, plugin, category, audio } = await makeMixer();
		mixer.music.select("tavern");
		await wait();
		await removePlaylist(plugin, "tavern");
		await wait();
		expect(category("music")?.playlist).toBe("battle");
		expect(audio("music").src).toBe("battle/song.mp3");
		expect(audio("music").paused).toBe(true);
	});

	it("selects the first music playlist, but leaves other categories off", async () => {
		const { plugin, category } = await makeMixer({ playlists: [] });
		await addPlaylists(plugin, [
			createPlaylist("rainy", "Rainy", ["rainy"], "weather"),
			createPlaylist("tavern", "Tavern", ["tavern"]),
		]);
		expect(category("music")?.playlist).toBe("tavern");
		expect(category("weather")?.playlist).toBe("");
		expect(Notice.messages).toEqual([]);
	});

	it("applies an edited folder and volume to a playlist that's playing", async () => {
		const { mixer, settings, plugin, audio } = await makeMixer();
		mixer.get("weather")?.select("windy");
		await wait();
		await savePlaylist(plugin, {
			...settings.playlists[2],
			folders: ["windy", "gusts"],
			volume: 40,
		});
		await wait();
		expect(audio("weather").volume).toBeCloseTo(0.2);
		expect(audio("weather").src).toBe("windy/song.mp3");
		expect(audio("weather").paused).toBe(false);
		expect(
			mixer
				.get("weather")
				?.library.tracks.get()
				.map(({ fullPath }) => fullPath)
		).toEqual(["windy/song.mp3", "gusts/song.mp3"]);
	});
});
